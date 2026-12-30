import { randomUUID } from "node:crypto";
import { changeCourse, courseChangeOffers, type ChangeInput } from "@/lib/course-change";
import { markEnrolled } from "@/lib/enrollment";
import { approveReceipt } from "@/lib/payments";
import { createStudent } from "./existing-helpers";
import { createStaff, db } from "./helpers";
import { load, nextNow, type Made, type Term } from "./registered-helpers";

/** Slice 7 ticket 08: staff change the course or term of a registration. */

export const CHANGE = "registration.changeCourse";

/** A student with nothing on file, and a name of their own: files from an earlier run stay in Storage, named after the student. */
export const somebody = () => createStudent({ firstName: `Abebe${randomUUID().slice(0, 8)}` });

/** What the popup is built from, read now. */
export async function offerFor(registrationId: string, now = nextNow()) {
  const registration = await db.registration.findUniqueOrThrow({ where: { id: registrationId } });
  const staff = await createStaff("ASSISTANT");
  return (await courseChangeOffers(staff.id, registration.studentId, now)).get(registrationId) ?? null;
}

/** The course of a term, as `TermCourse` id. */
export const placeOf = (term: Term, course: { id: string }) => term.termCourses.find(({ courseId }) => courseId === course.id)!.id;

/** What the popup would send for this course and term, as things are now: also for one it doesn't offer. */
export async function inputFor(registrationId: string, term: Term, course: { id: string }): Promise<ChangeInput> {
  const offer = await offerFor(registrationId);
  if (!offer) throw new Error("nothing offered");
  const { fee } = await db.term.findUniqueOrThrow({ where: { id: term.id } });
  const keepsAmount = offer.seen.paid || offer.seen.covered || offer.termId === term.id;
  return { termCourseId: placeOf(term, course), amountDue: keepsAmount ? offer.seen.amountDue : fee, seen: offer.seen };
}

/** As the popup sends it: read now unless given. */
export async function change(actorId: string, registrationId: string, term: Term, course: { id: string }, over: Partial<ChangeInput> = {}) {
  return changeCourse(actorId, registrationId, { ...(await inputFor(registrationId, term, course)), ...over }, nextNow());
}

/** Moves it, by a Teacher unless given; throws when refused. */
export async function moved(registrationId: string, term: Term, course: { id: string }, actorId?: string) {
  const result = await change(actorId ?? (await createStaff("TEACHER")).id, registrationId, term, course);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

export const changeEntries = (registrationId: string) =>
  db.auditEntry.findMany({ where: { action: CHANGE, entityId: registrationId }, orderBy: { createdAt: "asc" } });

export async function tick(made: Pick<Made, "registrationId">, now = nextNow()) {
  const { termCourseId } = (await load(made.registrationId))!;
  const result = await markEnrolled((await createStaff("TEACHER")).id, [{ registrationId: made.registrationId, termCourseId, name: "x" }], now);
  if (!result.ok) throw new Error(result.error);
}

export async function approve(made: Pick<Made, "registrationId">) {
  const registration = (await load(made.registrationId))!;
  const receiptId = registration.payments.at(-1)!.id;
  const result = await approveReceipt((await createStaff("ASSISTANT")).id, receiptId, registration.amountDue, nextNow());
  if (!result.ok) throw new Error(result.error);
  return receiptId;
}
