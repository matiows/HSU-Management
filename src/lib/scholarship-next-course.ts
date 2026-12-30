import type { Prisma } from "@prisma/client";
import { courseCardsForTerm, EXISTING_FORM_ACTOR_LABEL } from "@/lib/existing-student-rules";
import { coverageFor } from "@/lib/scholarship-cover-rules";
import { coverRegistration } from "@/lib/scholarships";

// A student with a scholarship ticks "I already have a scholarship", and the site covers the course itself
// (Slice 8 ticket 04). Runs for students: nothing here reads the note, or who gave the scholarship by name,
// and nothing it finds may show on their pages. The rule is `coverageFor` in `scholarship-cover-rules.ts`.

type Tx = Prisma.TransactionClient;

/**
 * The scholarship that covers this course by itself: the row it goes on from, or null. Under the student's
 * lock, or one could be given or ended meanwhile. What the course is to them is worked out again here: the
 * page may be older than their last registration or result. `except`: the registration that is being
 * changed to this course.
 */
export async function scholarshipFor(
  tx: Tx,
  { studentId, courseId, except, ...sent }: { studentId: string; courseId: string; ticked: boolean; hasReceipt: boolean; except?: string },
): Promise<string | null> {
  if (!sent.ticked || sent.hasReceipt) return null;
  const grants = await tx.scholarshipGrant.findMany({
    // Also what an Admin took back: the site doesn't cover that course again.
    where: { studentId, OR: [{ status: "ACTIVE" }, { undoneAt: { not: null } }] },
    select: { id: true, courseId: true, status: true, createdAt: true, registrationId: true, carriedFromId: true, grantedById: true, undoneAt: true },
  });
  if (!grants.some(({ status }) => status === "ACTIVE")) return null;
  const catalog = await tx.course.findMany({ select: { id: true, sequence: true, active: true } });
  const registrations = await tx.registration.findMany({
    where: { studentId, id: { not: except } },
    select: { id: true, result: true, termId: true, term: { select: { startsOn: true } }, termCourse: { select: { courseId: true } } },
  });
  const [card] = courseCardsForTerm({
    catalog,
    registrations: registrations.map(({ termCourse, ...registration }) => ({ ...registration, courseId: termCourse.courseId })),
    termCourseIds: [courseId],
  });
  return coverageFor({ ...sent, courseId, kind: card?.kind ?? null, grants });
}

/**
 * Covers it in the name of the form. The claim that the tick raised is closed with it, so nobody ever sees
 * it open; on the student's pages it still reads as open, as for anybody else (`claimOpenForStudent`).
 */
export async function coverBySite(tx: Tx, registrationId: string, carriedFromId: string): Promise<void> {
  const covered = await coverRegistration(tx, {
    registrationId,
    actor: { actorLabel: EXISTING_FORM_ACTOR_LABEL },
    why: "ticked",
    carriedFromId,
  });
  // Can't be, under the locks of the caller; if it is, nothing at all is saved.
  if (!covered.ok) throw new Error(covered.error);
}
