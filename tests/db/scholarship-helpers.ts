import { randomUUID } from "node:crypto";
import type { CourseResult, Prisma, StudentStatus } from "@prisma/client";
import type { CancelSeen } from "@/lib/cancel-rules";
import { cancelRegistration } from "@/lib/registration-cancel";
import { giveScholarship, studentScholarship, type GiveInput } from "@/lib/scholarship-giving";
import type { ApplicationSeen } from "@/lib/scholarship-review-rules";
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

/** As ticket 05 will end one: under the student's lock, all of it. */
export async function endIt(studentId: string) {
  return db.$transaction(async (tx) => {
    await lockStudentWhole(tx, studentId);
    const { count } = await tx.scholarshipGrant.updateMany({ where: { studentId, status: "ACTIVE" }, data: { status: "REVOKED", revokedAt: new Date() } });
    return { ok: count > 0 };
  });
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
