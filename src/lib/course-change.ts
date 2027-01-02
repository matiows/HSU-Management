import type { Prisma } from "@prisma/client";
import { courseChangeActor, isMissingParent, isUniqueViolation } from "@/lib/admin-actor";
import { auditedChangeIn } from "@/lib/audit";
import {
  changedSince,
  choiceAfterChange,
  COURSE_CHANGE,
  feesAfterChange,
  offeredTerms,
  whyNotChanged,
  whyNotInto,
  type ChangeSeen,
  type OfferedTerm,
} from "@/lib/course-change-rules";
import { addisToday } from "@/lib/date-rules";
import { db, readAtOnce } from "@/lib/db";
import { setEnrolledIn } from "@/lib/enrollment";
import { birr, isPastCourse } from "@/lib/payment-rules";
import { ALREADY_CANCELLED } from "@/lib/registration-cancel";
import { lockStudentRegistrations, moveRegistrationRows } from "@/lib/registration-submit";
import { fail, ok, type Result } from "@/lib/result";
import {
  conflictNoteFor,
  conflictNoteStart,
  findResultConflicts,
  type LaterRegistrationForConflict,
} from "@/lib/result-conflict-rules";
import { compareTerms, type TermStart } from "@/lib/term-rules";

// Staff change the course or term of a registration (Slice 7), on the student page: what the popup
// offers, and the change itself. The rules are in `course-change-rules.ts`. The student's own change,
// within 48 hours, is in `new-student.ts` and `existing-student-edit.ts`.

const NOTHING_CHANGED = "Nothing was changed.";
const NOT_IN_TERM = `That course isn't in that term any more. ${NOTHING_CHANGED}`;

const changeSelect = {
  id: true,
  studentId: true,
  termId: true,
  termCourseId: true,
  choice: true,
  result: true,
  paymentStatus: true,
  feeAmount: true,
  amountDue: true,
  enrolledOnHsuAt: true,
  enrolledOnHsuById: true,
  _count: { select: { lateSubmissions: true, payments: true } },
  term: { select: { label: true, startsOn: true } },
  termCourse: { select: { courseId: true, course: { select: { nameEn: true } } } },
} satisfies Prisma.RegistrationSelect;

type Changeable = Prisma.RegistrationGetPayload<{ select: typeof changeSelect }>;

const refusal = ({ choice, result, _count }: Changeable) => whyNotChanged({ choice, result, lateSubmissions: _count.lateSubmissions });

const seenNow = ({ termCourseId, enrolledOnHsuAt, paymentStatus, amountDue }: Changeable): ChangeSeen => ({
  termCourseId,
  enrolled: enrolledOnHsuAt !== null,
  paid: paymentStatus === "APPROVED",
  covered: paymentStatus === "COVERED_BY_SCHOLARSHIP",
  amountDue,
});

/** The student's other registrations, as the rules read them. */
const othersOf = (registrations: readonly Changeable[], id: string) =>
  registrations
    .filter((registration) => registration.id !== id)
    .map(({ id, termId, term, termCourse: { courseId }, result }) => ({ id, termId, term, courseId, result }));

// ---------- The popup ----------

/** Everything the popup says and offers, built from the registration as it is now. */
export type ChangeOffer = {
  registrationId: string;
  courseId: string;
  courseNameEn: string;
  termId: string;
  termLabel: string;
  /** Why it can't be changed; null when it can. */
  refused: string | null;
  /** Goes back to the server with the change: only what staff read is done. */
  seen: ChangeSeen;
  hasReceipt: boolean;
  terms: OfferedTerm[];
};

/**
 * By registration id, for all staff. Not in it: past and finished courses, which have no "Change course
 * or term" at all.
 */
export async function courseChangeOffers(actorId: string, studentId: string, now = new Date()): Promise<Map<string, ChangeOffer>> {
  if (!(await courseChangeActor(actorId)).ok) return new Map();
  const { registrations, terms } = await readAtOnce(async (tx) => ({
    registrations: await tx.registration.findMany({ where: { studentId }, select: changeSelect }),
    terms: await tx.term.findMany({
      where: { endsOn: { gte: addisToday(now) } },
      include: { termCourses: { include: { course: true } } },
    }),
  }));
  const changeable = registrations.filter(({ choice, result }) => !isPastCourse(choice) && result === "UNSET");
  return new Map(
    changeable.map((registration) => {
      const { id, termId, termCourseId, term, termCourse, _count } = registration;
      return [
        id,
        {
          registrationId: id,
          courseId: termCourse.courseId,
          courseNameEn: termCourse.course.nameEn,
          termId,
          termLabel: term.label,
          refused: refusal(registration),
          seen: seenNow(registration),
          hasReceipt: _count.payments > 0,
          terms: offeredTerms({ currentTermCourseId: termCourseId, others: othersOf(registrations, id), terms, now }),
        },
      ];
    }),
  );
}

// ---------- The change ----------

export type ChangeInput = {
  /** The course in a term that was picked. */
  termCourseId: string;
  /** The amount due after the change, as the popup said it. */
  amountDue: number;
  /** What the popup's sentences were built from (`ChangeOffer.seen`). */
  seen: ChangeSeen;
};

/**
 * Any staff member changes the course or term of a registration. Receipts, payment, messages and both
 * of the student's links stay with it, and stored files keep their names. What was worked out from the
 * course or term is worked out again: the amount due, unless it was paid or a scholarship covers it; the
 * choice on record, with the result flags on the student's other courses; the course a scholarship
 * application, or the scholarship that covers it, is for. The mark "enrolled on HSU" goes, because it was
 * about the old course. All of it or nothing, under the lock on all of the student's courses, so of
 * everything that happens at the same moment one thing counts.
 */
export async function changeCourse(
  actorId: string,
  registrationId: string,
  { termCourseId, amountDue, seen }: ChangeInput,
  now = new Date(),
): Promise<Result<{ studentId: string; courseNameEn: string; termLabel: string; tickRemoved: boolean }>> {
  const actor = await courseChangeActor(actorId);
  if (!actor.ok) return actor;
  const found = await db.registration.findUnique({ where: { id: registrationId }, select: { studentId: true } });
  if (!found) return fail(ALREADY_CANCELLED);
  const { studentId } = found;

  let newTermLabel = "";
  try {
    return await db.$transaction(async (tx) => {
      await lockStudentRegistrations(tx, studentId);
      const registrations = await tx.registration.findMany({ where: { studentId }, select: changeSelect });
      const registration = registrations.find(({ id }) => id === registrationId);
      if (!registration) return fail(ALREADY_CANCELLED);
      const refused = refusal(registration);
      if (refused) return fail(`${refused} ${NOTHING_CHANGED}`);
      const { term: oldTerm, termCourse: oldTermCourse } = registration;
      const oldCourse = { id: oldTermCourse.courseId, nameEn: oldTermCourse.course.nameEn };
      const changed = changedSince(seen, { ...seenNow(registration), courseNameEn: oldCourse.nameEn, termLabel: oldTerm.label });
      if (changed) return fail(`${changed} ${NOTHING_CHANGED} Check it again.`);

      const target = await tx.termCourse.findUnique({ where: { id: termCourseId }, include: { term: true, course: true } });
      if (!target) return fail(NOT_IN_TERM);
      const { term, course } = target;
      newTermLabel = term.label;
      const others = othersOf(registrations, registrationId);
      const why = whyNotInto({ term, termCourse: target }, { currentTermCourseId: registration.termCourseId, others, now });
      if (why) return fail(`${why} ${NOTHING_CHANGED}`);
      const fees = feesAfterChange(registration, term);
      if (fees.amountDue !== amountDue) return fail(`The amount due would be ${birr(fees.amountDue)} now. ${NOTHING_CHANGED} Check it again.`);

      const catalog = await tx.course.findMany({ select: { id: true, sequence: true, active: true } });
      const choice = choiceAfterChange({ catalog, registrations: others }, { courseId: oldCourse.id, choice: registration.choice }, course.id);
      const tickRemoved = registration.enrolledOnHsuAt !== null;
      // First, so its line in the history names the course they were enrolled in.
      if (tickRemoved) await setEnrolledIn(tx, actor.value.id, registration, null);
      await auditedChangeIn(
        tx,
        { staffUserId: actor.value.id, action: COURSE_CHANGE, entityType: "Registration", entityId: registrationId },
        async () => {
          await tx.registration.update({
            where: { id: registrationId },
            data: { termId: term.id, termCourseId: target.id, choice, ...fees },
          });
          await moveRegistrationRows(tx, { registrationId, fromCourseId: oldCourse.id, toCourseId: course.id, amountDue: fees.amountDue });
          await syncFlagsAbout(tx, actor.value.id, others, {
            id: registrationId,
            was: { choice: registration.choice, courseNameEn: oldCourse.nameEn, term: oldTerm },
            is: { choice, courseNameEn: course.nameEn, term },
          });
          const { termId, termCourseId, feeAmount, enrolledOnHsuAt } = registration;
          return {
            before: {
              studentId,
              termId,
              termCourseId,
              courseId: oldCourse.id,
              course: oldCourse.nameEn,
              term: oldTerm.label,
              choice: registration.choice,
              feeAmount,
              amountDue: registration.amountDue,
              enrolledOnHsuAt,
            },
            after: {
              studentId,
              termId: term.id,
              termCourseId: target.id,
              courseId: course.id,
              course: course.nameEn,
              term: term.label,
              choice,
              ...fees,
              enrolledOnHsuAt: null,
            },
            result: undefined,
          };
        },
      );
      return ok({ studentId, courseNameEn: course.nameEn, termLabel: term.label, tickRemoved });
    });
  } catch (error) {
    // The lock doesn't hold back a new registration: of two for one term, the first one saved counts.
    if (isUniqueViolation(error)) return fail(`The student already has a course in ${newTermLabel}. ${NOTHING_CHANGED}`);
    // An Admin took the course out of the term while this was being saved.
    if (isMissingParent(error)) return fail(NOT_IN_TERM);
    throw error;
  }
}

type Place = Pick<LaterRegistrationForConflict, "choice" | "courseNameEn"> & { term: TermStart & { label: string } };

/**
 * Brings the RESULT_CONFLICT flags that name this registration, on the student's other courses, in line
 * with what it is now. One that still holds gets the new names; one that doesn't is resolved. A new one
 * is raised only for a conflict that the change itself made: an older one is either flagged already, or
 * staff checked it. Without `was` nothing new is raised. Only pairs with this registration are looked at.
 */
async function syncFlagsAbout(
  tx: Prisma.TransactionClient,
  actorId: string | null,
  others: ReturnType<typeof othersOf>,
  { id, was, is }: { id: string; was: Place | null; is: Place },
) {
  const conflict = (other: (typeof others)[number], { choice, courseNameEn, term }: Place) =>
    compareTerms(term, other.term) > 0 ? findResultConflicts(other.result, [{ id, choice, courseNameEn, termLabel: term.label }])[0] : undefined;
  const open = await tx.staffFlag.findMany({
    where: { type: "RESULT_CONFLICT", resolved: false, note: { startsWith: conflictNoteStart(id) } },
    select: { id: true, registrationId: true },
  });
  for (const other of others) {
    const needed = conflict(other, is);
    const flags = open.filter(({ registrationId }) => registrationId === other.id).map((flag) => flag.id);
    if (flags.length > 0) {
      await tx.staffFlag.updateMany({
        where: { id: { in: flags } },
        data: needed ? { note: conflictNoteFor(needed) } : { resolved: true, resolvedById: actorId, resolvedAt: new Date() },
      });
    } else if (needed && was && !conflict(other, was)) {
      await tx.staffFlag.create({ data: { type: "RESULT_CONFLICT", registrationId: other.id, note: conflictNoteFor(needed) } });
    }
  }
}

/**
 * The same after the student changed their own registration, with the link of 48 hours: a warning that
 * waits gets the new names, or is closed. Nothing new is raised: they chose with the results as they are,
 * so no result came late. Call `lockStudentRegistrations` at the start of the transaction.
 */
export async function correctFlagsAbout(tx: Prisma.TransactionClient, { id, studentId }: { id: string; studentId: string }): Promise<void> {
  const registrations = await tx.registration.findMany({ where: { studentId }, select: changeSelect });
  const { choice, term, termCourse } = registrations.find((registration) => registration.id === id)!;
  await syncFlagsAbout(tx, null, othersOf(registrations, id), { id, was: null, is: { choice, courseNameEn: termCourse.course.nameEn, term } });
}
