import type { Course, CourseResult, Prisma, Term } from "@prisma/client";
import { enrollmentActor } from "@/lib/admin-actor";
import { auditedChangeIn } from "@/lib/audit";
import { endedHsuMarks } from "@/lib/cancelled-registrations";
import { formatDay } from "@/lib/catalog-rules";
import { db, readAtOnce } from "@/lib/db";
import {
  enrollmentTerm,
  isNewToHsu,
  markedText,
  refusalText,
  termBefore,
  waitingBeforeText,
  whyNotMarked,
  whyNotUnmarked,
  type MarkStanding,
  type PickedStudent,
} from "@/lib/enrollment-rules";
import type { Waiting } from "@/lib/home-rules";
import { PAST_COURSE, paymentState, type PaymentState } from "@/lib/payment-rules";
import { lockRegistrations } from "@/lib/registration-submit";
import { fail, ok, type Result } from "@/lib/result";
import { formatStudentName } from "@/lib/student-directory-rules";
import { lastTold, toldText, type ReadyMessage } from "@/lib/student-message-rules";
import { messageRegistrationSelect, readyMessage, toldMessageSelect } from "@/lib/student-messages";
import { hasStarted, termFilterOrder, withWindows } from "@/lib/term-rules";

// The page "HSU enrollment" (Slice 7): who still has to be enrolled on HSU, marking them, and telling
// them. Staff do the enrolling on HSU itself; the site only keeps the mark (`Registration.enrolledOnHsuAt`).

export const ENROLLMENT_PAGE_SIZE = 50;

const NOBODY_PICKED = "Select at least one student.";

/** "Not enrolled": registered through a student form, not marked, and the course isn't finished. */
const waitingIn = (termId: string) =>
  ({ termId, enrolledOnHsuAt: null, result: "UNSET", choice: { notIn: [...PAST_COURSE] } }) satisfies Prisma.RegistrationWhereInput;

const enrolledIn = (termId: string) => ({ termId, enrolledOnHsuAt: { not: null } }) satisfies Prisma.RegistrationWhereInput;

// ---------- Which term ----------

export type EnrollmentView = {
  /** Every term, for the dropdown. */
  terms: { id: string; label: string }[];
  /** The term on screen: the picked one, or the one the page opens on. null when there are no terms. */
  term: { id: string; label: string } | null;
  /** Students still waiting in the term right before the one the page opens on; null while that term is on screen. */
  waitingBefore: { termId: string; text: string } | null;
};

export async function enrollmentView(pickedTermId: string | undefined, now = new Date()): Promise<EnrollmentView> {
  const terms = withWindows(await db.term.findMany({ include: { termCourses: { select: { id: true } } } }));
  const opensOn = enrollmentTerm(terms, now);
  const shown = terms.find((term) => term.id === pickedTermId) ?? opensOn;
  const before = opensOn && termBefore(terms, opensOn);
  const waiting = before && before.id !== shown?.id ? await countWaiting(before.id) : 0;
  const option = ({ id, label }: { id: string; label: string }) => ({ id, label });
  return {
    terms: termFilterOrder(terms, now).map(option),
    term: shown && option(shown),
    waitingBefore: before && waiting > 0 ? { termId: before.id, text: waitingBeforeText(waiting, before) } : null,
  };
}

// ---------- The two lists ----------

const rowSelect = {
  id: true,
  studentId: true,
  termCourseId: true,
  paymentStatus: true,
  choice: true,
  result: true,
  enrolledOnHsuAt: true,
  enrolledOnHsuBy: { select: { name: true } },
  term: { select: { startsOn: true } },
  termCourse: { select: { course: { select: { nameEn: true } } } },
  student: {
    select: { title: true, firstName: true, middleName: true, lastName: true, phone: true, email: true, source: true },
  },
} satisfies Prisma.RegistrationSelect;

/** The student's registrations, this one included, for `newToHsu`. */
const historySelect = {
  id: true,
  choice: true,
  result: true,
  enrolledOnHsuAt: true,
  term: { select: { startsOn: true } },
} satisfies Prisma.RegistrationSelect;

const withHistory = {
  ...rowSelect,
  student: { select: { ...rowSelect.student.select, registrations: { select: historySelect } } },
} satisfies Prisma.RegistrationSelect;

/**
 * Reads the student's other registrations out of what `historySelect` loaded. `ended`: their marks that
 * ended with a cancel or another course (`endedHsuMarks`), read in the same go.
 */
function newToHsu(
  registration: Prisma.RegistrationGetPayload<{ select: typeof historySelect }>,
  student: Prisma.StudentGetPayload<{ select: { source: true; registrations: { select: typeof historySelect } } }>,
  ended: Date[] | undefined,
): boolean {
  return isNewToHsu(student.source, registration, student.registrations.filter(({ id }) => id !== registration.id), ended);
}

export type EnrollmentRow = PickedStudent & {
  studentId: string;
  courseNameEn: string;
  paymentState: PaymentState;
  phone: string | null;
  email: string | null;
  /** They need an account on HSU first. */
  newToHsu: boolean;
};

export type EnrolledRow = EnrollmentRow & {
  /** "Marked by …" */
  marked: string;
  /** Once there is one, the mark can't be taken away any more. */
  result: CourseResult;
  /** "Not told yet" or "Message: 3 Jan by …"; null when there is nothing (left) to tell. */
  told: string | null;
};

function toRow(
  registration: Prisma.RegistrationGetPayload<{ select: typeof withHistory }>,
  ended: Awaited<ReturnType<typeof endedHsuMarks>>,
): EnrollmentRow {
  const { student, termCourse } = registration;
  return {
    registrationId: registration.id,
    termCourseId: registration.termCourseId,
    studentId: registration.studentId,
    name: formatStudentName(student),
    courseNameEn: termCourse.course.nameEn,
    paymentState: paymentState(registration.paymentStatus),
    phone: student.phone,
    email: student.email,
    newToHsu: newToHsu(registration, student, ended.get(registration.studentId)),
  };
}

const studentIdsOf = (registrations: { studentId: string }[]) => registrations.map(({ studentId }) => studentId);

export type EnrollmentList<Row> = { rows: Row[]; total: number; page: number; pageSize: number; pageCount: number };

/** The numbers of a page that exists: past the last page is the last page. */
async function pageOf(tx: Prisma.TransactionClient, where: Prisma.RegistrationWhereInput, page: number) {
  const total = await tx.registration.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / ENROLLMENT_PAGE_SIZE));
  return { total, page: Math.min(Math.max(1, page), pageCount), pageSize: ENROLLMENT_PAGE_SIZE, pageCount };
}

const slice = ({ page, pageSize }: { page: number; pageSize: number }) => ({ skip: (page - 1) * pageSize, take: pageSize });

/** Exactly whom `listWaiting` lists: how many, and since when the oldest registration is there. */
export async function studentsToEnroll(tx: Prisma.TransactionClient, termId: string): Promise<Waiting> {
  const { _count, _min } = await tx.registration.aggregate({ where: waitingIn(termId), _count: true, _min: { createdAt: true } });
  return { count: _count, oldest: _min.createdAt };
}

export async function countWaiting(termId: string): Promise<number> {
  return (await studentsToEnroll(db, termId)).count;
}

/** Who still has to be enrolled on HSU in this term, the oldest registration first. */
export async function listWaiting(termId: string, page = 1): Promise<EnrollmentList<EnrollmentRow>> {
  const where = waitingIn(termId);
  return readAtOnce(async (tx) => {
    const numbers = await pageOf(tx, where, page);
    const registrations = await tx.registration.findMany({
      where,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      ...slice(numbers),
      select: withHistory,
    });
    const ended = await endedHsuMarks(tx, studentIdsOf(registrations));
    return { ...numbers, rows: registrations.map((registration) => toRow(registration, ended)) };
  });
}

/** `lastTold` for the message about HSU, since this mark was made. null when there is nothing (left) to tell. */
function enrolledTold(registration: Prisma.RegistrationGetPayload<{ select: typeof enrolledToldSelect }>): string | null {
  const told = lastTold(registration.messages, "enrolledOnHsu", registration.enrolledOnHsuAt);
  return registration.enrolledOnHsuAt && (told || registration.result === "UNSET") ? toldText(told) : null;
}

const enrolledToldSelect = {
  enrolledOnHsuAt: true,
  result: true,
  messages: { where: { kind: "enrolledOnHsu" }, select: toldMessageSelect },
} satisfies Prisma.RegistrationSelect;

/** Who is marked in this term, the last mark first; of those marked together, the oldest registration first. */
export async function listEnrolled(termId: string, page = 1): Promise<EnrollmentList<EnrolledRow>> {
  const where = enrolledIn(termId);
  return readAtOnce(async (tx) => {
    const numbers = await pageOf(tx, where, page);
    const registrations = await tx.registration.findMany({
      where,
      orderBy: [{ enrolledOnHsuAt: "desc" }, { createdAt: "asc" }, { id: "asc" }],
      ...slice(numbers),
      select: { ...withHistory, ...enrolledToldSelect },
    });
    const ended = await endedHsuMarks(tx, studentIdsOf(registrations));
    return {
      ...numbers,
      rows: registrations.map((registration) => ({
        ...toRow(registration, ended),
        marked: markedText({ by: registration.enrolledOnHsuBy, at: registration.enrolledOnHsuAt! }),
        result: registration.result,
        told: enrolledTold(registration),
      })),
    };
  });
}

// ---------- The student page ----------

/** What `courseEnrollment` needs. */
export const courseEnrollmentSelect = {
  ...enrolledToldSelect,
  termCourseId: true,
  choice: true,
  enrolledOnHsuBy: { select: { name: true } },
} satisfies Prisma.RegistrationSelect;

export type CourseEnrollment = {
  termCourseId: string;
  /** "Marked by …"; null when they aren't enrolled yet. */
  marked: string | null;
  told: string | null;
};

/**
 * The mark on one course of the student page. null when there is none to show: past courses, which
 * were never enrolled through this site, and finished courses nobody marked.
 */
export function courseEnrollment(
  registration: Prisma.RegistrationGetPayload<{ select: typeof courseEnrollmentSelect }>,
): CourseEnrollment | null {
  const { termCourseId, enrolledOnHsuAt: at, enrolledOnHsuBy: by } = registration;
  if (PAST_COURSE.includes(registration.choice) || (!at && registration.result !== "UNSET")) return null;
  return { termCourseId, marked: at && markedText({ by, at }), told: enrolledTold(registration) };
}

// ---------- Marking ----------

type MarkedRegistration = {
  id: string;
  studentId: string;
  enrolledOnHsuAt: Date | null;
  enrolledOnHsuById: string | null;
  term: Pick<Term, "label">;
  termCourse: { course: Pick<Course, "nameEn"> };
};

/**
 * Sets the mark (`at`) or takes it away (null) inside an open transaction, with its own entry in the
 * student's change history. Lock the registration first. Every way of changing the mark goes through here.
 */
export async function setEnrolledIn(tx: Prisma.TransactionClient, actorId: string, registration: MarkedRegistration, at: Date | null) {
  const { id, studentId, enrolledOnHsuAt, enrolledOnHsuById, term, termCourse } = registration;
  await auditedChangeIn(
    tx,
    {
      staffUserId: actorId,
      action: at ? "registration.markEnrolled" : "registration.markNotEnrolled",
      entityType: "Registration",
      entityId: id,
    },
    async () => {
      const mark = { enrolledOnHsuAt: at, enrolledOnHsuById: at && actorId };
      await tx.registration.update({ where: { id }, data: mark });
      const about = { studentId, course: termCourse.course.nameEn, term: term.label };
      return { before: { ...about, enrolledOnHsuAt, enrolledOnHsuById }, after: { ...about, ...mark }, result: undefined };
    },
  );
}

/** Marks everyone who was picked, or nobody. */
async function changeMarks(
  actorId: string,
  picked: readonly PickedStudent[],
  at: Date | null,
  whyNot: (name: string, now: MarkStanding | null, seen: string) => string | null,
): Promise<Result<{ studentIds: string[] }>> {
  const actor = await enrollmentActor(actorId);
  if (!actor.ok) return actor;
  const students = [...new Map(picked.map((student) => [student.registrationId, student])).values()];
  if (students.length === 0) return fail(NOBODY_PICKED);
  const ids = students.map((student) => student.registrationId);

  return db.$transaction(
    async (tx) => {
      await lockRegistrations(tx, ids);
      const found = await tx.registration.findMany({
        where: { id: { in: ids } },
        select: { ...rowSelect, enrolledOnHsuById: true, term: { select: { label: true } } },
      });
      const now = new Map(found.map((registration) => [registration.id, registration]));
      const reasons = students.flatMap(({ registrationId, termCourseId, name }) => {
        const registration = now.get(registrationId);
        const reason = registration
          ? whyNot(
              formatStudentName(registration.student),
              { ...registration, courseNameEn: registration.termCourse.course.nameEn, termLabel: registration.term.label },
              termCourseId,
            )
          : whyNot(name, null, termCourseId);
        return reason ? [reason] : [];
      });
      if (reasons.length > 0) return fail(refusalText(reasons));
      const registrations = ids.map((id) => now.get(id)!);
      for (const registration of registrations) await setEnrolledIn(tx, actor.value.id, registration, at);
      return ok({ studentIds: registrations.map((registration) => registration.studentId) });
    },
    // A whole page at once, perhaps after waiting for a colleague's.
    { timeout: 20_000 },
  );
}

/** Staff enrolled these students on HSU in the course they saw on the page. */
export async function markEnrolled(actorId: string, picked: readonly PickedStudent[], now = new Date()) {
  return changeMarks(actorId, picked, now, whyNotMarked);
}

/** Back to "Not enrolled". The student's 48-hour edit link works again if there is time left. */
export async function markNotEnrolled(actorId: string, picked: readonly PickedStudent[]) {
  return changeMarks(actorId, picked, null, whyNotUnmarked);
}

// ---------- Telling the student ----------

/**
 * Message 5 for a student who is marked, with their name as staff know it, for staff who may mark;
 * null otherwise and once the course has a result.
 */
export async function enrollmentMessage(
  actorId: string,
  registrationId: string,
  now = new Date(),
): Promise<(ReadyMessage & { studentName: string }) | null> {
  if (!(await enrollmentActor(actorId)).ok) return null;
  const { registration, ended } = await readAtOnce(async (tx) => {
    const registration = await tx.registration.findUnique({
      where: { id: registrationId },
      select: {
        ...messageRegistrationSelect,
        ...historySelect,
        ...enrolledToldSelect,
        studentId: true,
        term: { select: { label: true, startsOn: true } },
        student: {
          select: { ...messageRegistrationSelect.student.select, title: true, source: true, registrations: { select: historySelect } },
        },
      },
    });
    return { registration, ended: await endedHsuMarks(tx, registration ? [registration.studentId] : []) };
  });
  if (!registration?.enrolledOnHsuAt || registration.result !== "UNSET") return null;
  const { term, student } = registration;
  const message = readyMessage({
    about: { registrationId, receiptId: null, kind: "enrolledOnHsu" },
    registration,
    address: null,
    startDate: hasStarted(term, now) ? null : formatDay(term.startsOn),
    newToHsu: newToHsu(registration, student, ended.get(registration.studentId)),
    told: lastTold(registration.messages, "enrolledOnHsu", registration.enrolledOnHsuAt),
  });
  return { ...message, studentName: formatStudentName(student) };
}
