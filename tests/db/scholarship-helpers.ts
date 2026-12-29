import type { Prisma } from "@prisma/client";
import type { CancelSeen } from "@/lib/cancel-rules";
import { cancelRegistration } from "@/lib/registration-cancel";
import { giveScholarship, studentScholarship, type GiveInput } from "@/lib/scholarship-giving";
import type { ApplicationSeen } from "@/lib/scholarship-review-rules";
import { lockRegistration, lockStudentWhole } from "@/lib/registration-submit";
import { approveApplication, declineApplication, getApplication, putApplicationBack } from "@/lib/scholarships";
import { createStaff, db } from "./helpers";
import { existingForm, forms, load, nextNow, type FORMS, type Made, type Place, type Ticks } from "./registered-helpers";

/** Slice 8 tickets 01 to 03: applications, made through the real forms, and what an Admin does with them. */

export type Applied = Made & { applicationId: string };

/** The application a registration came with. */
export async function applicationOf(registrationId: string) {
  return (await db.scholarshipApplication.findFirstOrThrow({ where: { registrationId } })).id;
}

/** A student who ticked "Consider me for a scholarship", without a receipt unless asked for. */
export async function applied(place: Place, form: (typeof FORMS)[number] = "existing", ticks: Ticks = {}): Promise<Applied> {
  const made = await forms[form](place, { withReceipt: false, ...ticks, applied: true });
  return { ...made, applicationId: await applicationOf(made.registrationId) };
}

/** The same for a student who is on file already. */
export async function appliedToo(place: Place, studentId: string, courseId: string, ticks: Ticks = {}): Promise<Applied> {
  const made = await existingForm(place, { withReceipt: false, ...ticks, applied: true }, studentId, courseId);
  return { ...made, applicationId: await applicationOf(made.registrationId) };
}

/** What the page showed, read now. */
export async function pageSeen(actorId: string, applicationId: string): Promise<ApplicationSeen> {
  const page = await getApplication(actorId, applicationId);
  if (!page) throw new Error("no application page");
  return page.seen;
}

/** As the page sends it: read now unless given. */
export async function approve(actorId: string, applicationId: string, seen?: ApplicationSeen, now = nextNow()) {
  return approveApplication(actorId, applicationId, seen ?? (await pageSeen(actorId, applicationId)), now);
}

/** Approved by an Admin; throws when refused. */
export async function covered(made: Applied, actorId?: string) {
  const result = await approve(actorId ?? (await createStaff("ADMIN")).id, made.applicationId);
  if (!result.ok) throw new Error(result.error);
  return made;
}

/** As the popup sends it: read now unless given. */
export async function declineIt(actorId: string, applicationId: string, seen?: ApplicationSeen, now = nextNow()) {
  return declineApplication(actorId, applicationId, seen ?? (await pageSeen(actorId, applicationId)), now);
}

/** Declined by an Admin; throws when refused. */
export async function turnedDown<T extends Applied>(made: T, actorId?: string, now?: Date): Promise<T> {
  const result = await declineIt(actorId ?? (await createStaff("ADMIN")).id, made.applicationId, undefined, now);
  if (!result.ok) throw new Error(result.error);
  return made;
}

/** What "Back to review" sends, read now. */
export async function backSeen(actorId: string, applicationId: string) {
  const page = await getApplication(actorId, applicationId);
  if (!page) throw new Error("no application page");
  return { seen: page.seen, decidedAt: page.reviewedAt?.toISOString() ?? null };
}

/** "Back to review", read now unless given. */
export async function putBack(actorId: string, applicationId: string, page?: Awaited<ReturnType<typeof backSeen>>) {
  const { seen, decidedAt } = page ?? (await backSeen(actorId, applicationId));
  return putApplicationBack(actorId, applicationId, seen, decidedAt);
}

/** Waits for review again; throws when refused. */
export async function backAgain<T extends Applied>(made: T, actorId?: string): Promise<T> {
  const result = await putBack(actorId ?? (await createStaff("ADMIN")).id, made.applicationId);
  if (!result.ok) throw new Error(result.error);
  return made;
}

/** Both wait for the registration while somebody else holds it, `first` in front: so `first` counts. */
export const queued = <A, B>(registrationId: string, first: () => Promise<A>, second: () => Promise<B>) =>
  queuedBehind((tx) => lockRegistration(tx, registrationId), first, second);

/** The same for the student, for whatever isn't about one registration that both have. */
export const queuedAtStudent = <A, B>(studentId: string, first: () => Promise<A>, second: () => Promise<B>) =>
  queuedBehind((tx) => lockStudentWhole(tx, studentId), first, second);

async function queuedBehind<A, B>(
  hold: (tx: Prisma.TransactionClient) => Promise<unknown>,
  first: () => Promise<A>,
  second: () => Promise<B>,
): Promise<[A, B]> {
  let both: Promise<[A, B]> | undefined;
  const pause = () => new Promise((resolve) => setTimeout(resolve, 400));
  await db.$transaction(async (tx) => {
    await hold(tx);
    const one = first();
    await pause();
    const two = second();
    both = Promise.all([one, two]);
    both.catch(() => {});
    await pause();
  });
  return both!;
}

export const grantsOf = (studentId: string) => db.scholarshipGrant.findMany({ where: { studentId }, orderBy: { createdAt: "asc" } });

export const statusOf = async (studentId: string) => (await db.student.findUniqueOrThrow({ where: { id: studentId } })).status;

/** What the cancel popup says, read now. */
export async function cancelSeen(registrationId: string): Promise<CancelSeen> {
  const registration = (await load(registrationId))!;
  return {
    termCourseId: registration.termCourseId,
    enrolled: registration.enrolledOnHsuAt !== null,
    declinedReceipts: registration.payments.filter(({ status }) => status === "DECLINED").length,
    moneyReceipts: registration.payments.filter(({ status }) => status !== "DECLINED").length,
    hasApplication: registration.scholarshipApplications.length > 0,
    covered: registration.paymentStatus === "COVERED_BY_SCHOLARSHIP",
  };
}

export async function staffCancel(actorId: string, registrationId: string, seen?: CancelSeen, deleteStudent = false) {
  return cancelRegistration(actorId, registrationId, { reason: "Moved away.", deleteStudent, seen: seen ?? (await cancelSeen(registrationId)) });
}

// ---------- Given directly (ticket 03) ----------

export const NOTE = "Had one before this site.";

/** What the section and the claims box offer an Admin, read now. */
export async function offeredTo(actorId: string, studentId: string) {
  const section = await studentScholarship(actorId, studentId);
  if (!section?.give) throw new Error("nothing is offered to this person");
  return section.give;
}

/** `registrationId`: covered at once. `courseId`: waits until they register. `claimId`: from the claims box. */
export type For = { registrationId: string; claimId?: string } | { courseId: string };

/** As the popup sends it, with what it says now: also for a course it doesn't offer (any more). */
export async function giveInput(actorId: string, studentId: string, course: For, note = NOTE): Promise<GiveInput> {
  if ("courseId" in course) return { studentId, note, course };
  const { registrationId, claimId = null } = course;
  const option = (await offeredTo(actorId, studentId)).options.find(({ id }) => id === registrationId);
  if (!option?.registered) throw new Error("this registration isn't offered");
  return { studentId, note, course: { registrationId, claimId, seen: option.registered.seen } };
}

export async function give(actorId: string, studentId: string, course: For, note?: string) {
  return giveScholarship(actorId, await giveInput(actorId, studentId, course, note));
}

/** Given by an Admin; throws when refused. */
export async function given<T extends { studentId: string; registrationId: string }>(made: T, course: For = made, note?: string): Promise<T> {
  const result = await give((await createStaff("ADMIN")).id, made.studentId, course, note);
  if (!result.ok) throw new Error(result.error);
  return made;
}

export const claimOf = async (registrationId: string) =>
  db.staffFlag.findFirstOrThrow({ where: { registrationId, type: "SPONSORSHIP_CLAIM_MISMATCH" }, orderBy: { createdAt: "desc" } });
