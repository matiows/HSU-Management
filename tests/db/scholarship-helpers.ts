import { randomUUID } from "node:crypto";
import type { CourseResult, Prisma, StudentStatus } from "@prisma/client";
import { expect } from "vitest";
import type { CancelSeen } from "@/lib/cancel-rules";
import { cancelRegistration } from "@/lib/registration-cancel";
import { giveScholarship, studentScholarship, type GiveInput } from "@/lib/scholarship-giving";
import { COVER, type ApplicationSeen } from "@/lib/scholarship-review-rules";
import type { CoverUndoSeen } from "@/lib/scholarship-undo-rules";
import { endScholarship, undoScholarship, undoScholarshipOffers } from "@/lib/scholarship-undo";
import { lockRegistration, lockStudentWhole } from "@/lib/registration-submit";
import { approveApplication, declineApplication, getApplication, putApplicationBack } from "@/lib/scholarships";
import { listStudentChangeHistory } from "@/lib/students";
import { createStudent, createTermWith, registerIn } from "./existing-helpers";
import { createStaff, db } from "./helpers";
import { existingForm, forms, load, nextNow, type FORMS, type Made, type Place, type Ticks } from "./registered-helpers";

/** Slice 8: applications, made through the real forms, what an Admin does with them, and courses covered by the site itself. */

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

/** Really at once, taking turns at who starts. */
export const atOnce = async <A, B>(round: number, one: () => Promise<A>, other: () => Promise<B>): Promise<[A, B]> => {
  if (round % 2) return Promise.all([one(), other()]);
  const second = other();
  return Promise.all([one(), second]);
};

/**
 * Nothing about a student is half done: every covered course has its one row and nothing due; every other one
 * has the full fee, its claim, and an application that isn't approved; what was undone covers nothing; and they
 * have one scholarship at most. `termIds`: only the covered courses in these terms are returned.
 */
export async function expectWholeIn(termIds: string[], studentId: string) {
  const grants = await grantsOf(studentId);
  const registrations = await db.registration.findMany({
    where: { studentId },
    include: { flags: true, payments: true, termCourse: true, scholarshipApplications: { select: { status: true, reviewedById: true, courses: true } } },
  });
  expect(grants.filter(({ carriedFromId, status }) => carriedFromId === null && status === "ACTIVE").length).toBeLessThanOrEqual(1);
  for (const { undoneAt, status, registrationId } of grants) if (undoneAt) expect([status, registrationId]).toEqual(["REVOKED", null]);
  const covered = registrations.filter(({ paymentStatus }) => paymentStatus === "COVERED_BY_SCHOLARSHIP");
  expect(covered.map(({ id }) => id).sort()).toEqual(grants.flatMap(({ registrationId }) => registrationId ?? []).sort());
  for (const { id, termCourse, amountDue, scholarshipPercent, flags } of covered) {
    expect([amountDue, scholarshipPercent, flags.filter(({ resolved }) => !resolved)]).toEqual([0, 100, []]);
    const row = grants.find(({ registrationId }) => registrationId === id)!;
    expect(row.courseId).toBe(termCourse.courseId);
    // The line in the history that covered it is the one of this row.
    const entry = await db.auditEntry.findFirstOrThrow({ where: { action: COVER, entityId: id }, orderBy: { createdAt: "desc" } });
    expect((entry.after as { grantId: string }).grantId).toBe(row.id);
  }
  for (const registration of registrations.filter((one) => !covered.includes(one))) {
    const { amountDue, feeAmount, scholarshipPercent, claimsSponsorship, paymentStatus, flags, payments, scholarshipApplications, termCourse } = registration;
    expect([amountDue, scholarshipPercent]).toEqual([feeAmount, 0]);
    if (claimsSponsorship && paymentStatus === "AWAITING_SCHOLARSHIP") expect(flags.filter(({ resolved }) => !resolved)).toHaveLength(1);
    for (const { status, amountExpected } of payments) if (status === "PENDING") expect([paymentStatus, amountExpected]).toEqual(["PENDING_REVIEW", amountDue]);
    for (const { status, reviewedById, courses } of scholarshipApplications) {
      expect(status).not.toBe("APPROVED");
      if (status === "PENDING") expect([reviewedById, courses.map(({ courseId }) => courseId)]).toEqual([null, [termCourse.courseId]]);
    }
  }
  return {
    covered: covered.filter(({ termId }) => termIds.includes(termId)).map(({ id }) => id),
    registrations: registrations.map(({ id }) => id),
    running: grants.some(({ status }) => status === "ACTIVE"),
  };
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

// ---------- Covered by the site itself (ticket 04) ----------

/**
 * A student whose scholarship covered a course in a term that is over, by default Bible Study, which they
 * passed. `status`: set since, without a line in the history, as from before this site. `has`: false for
 * somebody who is just the same, but never had a scholarship.
 */
export async function onScholarship(
  course: { id: string },
  { result = "PASSED", status = "ACTIVE", has = true }: { result?: CourseResult; status?: StudentStatus; has?: boolean } = {},
) {
  const student = await createStudent({ firstName: `Marta${randomUUID().slice(0, 8)}` });
  const over = await createTermWith([course.id], { startsOn: "2026-01-05" });
  const { id: registrationId } = await registerIn(student.id, over, course.id);
  if (has) await given({ studentId: student.id, registrationId });
  await db.registration.update({ where: { id: registrationId }, data: { result } });
  await db.student.update({ where: { id: student.id }, data: { status } });
  const [grant] = await grantsOf(student.id);
  return { studentId: student.id, name: student.firstName, grantId: grant?.id ?? null, registrationId };
}

/** Ticks "I already have a scholarship" and sends no receipt, unless asked for. */
export const ticked = (place: Place, studentId: string, course: { id: string }, ticks: Ticks = {}) =>
  existingForm(place, { claims: true, withReceipt: false, ...ticks }, studentId, course.id);

// ---------- Ended and undone (ticket 05) ----------

export const UNDO_REASON = "Zebra-Quilt: clicked the wrong student.";
export const END_REASON = "Quilt-Zebra: left the college.";

/** Which scholarship the popup of "End scholarship" is about, read now. */
export async function endOffer(actorId: string, studentId: string) {
  const section = await studentScholarship(actorId, studentId);
  if (!section?.end) throw new Error("nothing to end is offered");
  return section.end;
}

/** An Admin with the popup open and the reason written: the last click, for tests of the same moment. */
export async function ending(studentId: string, { actorId, reason = END_REASON }: { actorId?: string; reason?: string } = {}) {
  const by = actorId ?? (await createStaff("ADMIN")).id;
  const { firstId } = await endOffer(by, studentId);
  return () => endScholarship(by, studentId, { reason, firstId });
}

/** Ended by an Admin; throws when refused. */
export async function hasEnded(studentId: string, actorId?: string) {
  const result = await (await ending(studentId, { actorId }))();
  if (!result.ok) throw new Error(result.error);
}

/** The popup of "Undo" on this course, read now; null when there is no button. */
export async function undoOfferFor(actorId: string, registrationId: string) {
  const { studentId } = await db.registration.findUniqueOrThrow({ where: { id: registrationId } });
  return (await undoScholarshipOffers(actorId, studentId)).get(registrationId) ?? null;
}

/** What it sends back; throws when it can't be undone. */
export async function undoSeen(actorId: string, registrationId: string): Promise<CoverUndoSeen> {
  const offer = await undoOfferFor(actorId, registrationId);
  if (!offer?.seen) throw new Error(offer ? offer.refused : "no undo offered");
  return offer.seen;
}

/** The same with the popup of "Undo"; `seen`: read now unless given. */
export async function undoing(registrationId: string, { actorId, seen, reason = UNDO_REASON }: { actorId?: string; seen?: CoverUndoSeen; reason?: string } = {}) {
  const by = actorId ?? (await createStaff("ADMIN")).id;
  const input = { reason, seen: seen ?? (await undoSeen(by, registrationId)) };
  return () => undoScholarship(by, registrationId, input);
}

export const undoIt = async (...of: Parameters<typeof undoing>) => (await undoing(...of))();

/** Undone by an Admin; throws when refused. */
export async function takenBack(registrationId: string, actorId?: string) {
  const result = await undoIt(registrationId, { actorId });
  if (!result.ok) throw new Error(result.error);
}

/** How a registration stands for the money; null when it was cancelled. */
export async function standsAt(registrationId: string) {
  const registration = await load(registrationId);
  if (!registration) return null;
  const { paymentStatus, amountDue, feeAmount, scholarshipPercent, choice, claimsSponsorship, flags } = registration;
  return { paymentStatus, amountDue, feeAmount, scholarshipPercent, choice, claimsSponsorship, openClaims: flags.filter(({ resolved }) => !resolved).length };
}

/** The student's change history as staff read it, the newest first. */
export async function historyOf(studentId: string) {
  const { entries } = await listStudentChangeHistory(studentId);
  return entries.map(({ summary, detail, staffName }) => [staffName, summary, detail]);
}
