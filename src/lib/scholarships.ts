import type { CourseResult, PaymentReviewStatus, PaymentStatus, Prisma, StudentStatus } from "@prisma/client";
import { scholarshipsActor } from "@/lib/admin-actor";
import { answerRows, type AnswerRow } from "@/lib/application-answers";
import { auditedChangeIn, auditedLabeledChangeIn, type ChangeOutcome } from "@/lib/audit";
import { db, readAtOnce } from "@/lib/db";
import { together, type Waiting } from "@/lib/home-rules";
import { COVERED_BY_NOW, historyPaymentState, paymentState, receiptStatusLabel, statusOncePaid, type PaymentState } from "@/lib/payment-rules";
import { ensurePaymentToken } from "@/lib/payment-link";
import { NEWEST_FIRST, REGISTRATION_CANCELLED } from "@/lib/payments";
import { lockRegistration, lockStudentStatus } from "@/lib/registration-submit";
import { fail, ok, type Result } from "@/lib/result";
import { coveredOrder } from "@/lib/scholarship-cover-rules";
import {
  afterDecline,
  afterDeclineText,
  alreadyDecidedText,
  alreadyPutBackText,
  APPLICATION_BACK,
  applicationCanGoBack,
  applicationChangedSince,
  applicationToldText,
  COVER,
  DECLINE_APPLICATION,
  decidedAgainText,
  declinePopupText,
  receiptNote,
  toTell,
  type ApplicationSeen,
  type CoverWhy,
  type Decision,
  type ReviewKind,
} from "@/lib/scholarship-review-rules";
import { UNDO_SCHOLARSHIP } from "@/lib/scholarship-undo-rules";
import { statusPlan } from "@/lib/status-plan";
import { formatCourseResult, formatStudentName } from "@/lib/student-directory-rules";
import { lastTold, toldOfDeclinedApplication, toldText, type ReadyMessage, type Told } from "@/lib/student-message-rules";
import { messageRegistrationSelect, readyMessage, toldMessageSelect } from "@/lib/student-messages";
import { newestTermFirst } from "@/lib/term-rules";
import type { StatusAfterUndo } from "@/lib/undo-rules";

// Scholarship review (Slice 8), for Admins and Super Admins: who is waiting, one application with its
// private answers, approving or declining it, and covering a registration. The rules are in
// `scholarship-review-rules.ts`. Only `getApplication` ever loads the answers.

export const SCHOLARSHIP_PAGE_SIZE = 50;

const ALREADY_COVERED = "A scholarship already covers this course. Nothing was changed.";

const studentNameParts = { title: true, firstName: true, middleName: true, lastName: true } as const;

const rowSelect = {
  studentId: true,
  student: { select: studentNameParts },
  term: { select: { label: true } },
  termCourse: { select: { course: { select: { nameEn: true } } } },
} satisfies Prisma.RegistrationSelect;

const decisionSelect = {
  status: true,
  reviewedAt: true,
  reviewedBy: { select: { name: true } },
} satisfies Prisma.ScholarshipApplicationSelect;

/** The numbers of a page that exists: past the last page is the last page. */
function pageOf(total: number, page: number) {
  const pageCount = Math.max(1, Math.ceil(total / SCHOLARSHIP_PAGE_SIZE));
  const safePage = Math.min(Math.max(1, page), pageCount);
  return { total, page: safePage, pageSize: SCHOLARSHIP_PAGE_SIZE, pageCount };
}

// ---------- The lists ----------

const WAITING_APPLICATION = {
  status: "PENDING",
  registrationId: { not: null },
} satisfies Prisma.ScholarshipApplicationWhereInput;
const OPEN_CLAIM = { type: "SPONSORSHIP_CLAIM_MISMATCH", resolved: false } satisfies Prisma.StaffFlagWhereInput;

export type ScholarshipRow = {
  /** Of the application, or of the claim's flag. */
  id: string;
  studentId: string;
  studentName: string;
  courseNameEn: string;
  termLabel: string;
};

function toRow(id: string, { studentId, student, term, termCourse }: Prisma.RegistrationGetPayload<{ select: typeof rowSelect }>): ScholarshipRow {
  return { id, studentId, studentName: formatStudentName(student), courseNameEn: termCourse.course.nameEn, termLabel: term.label };
}

export type ToReviewRow = ScholarshipRow & { kind: ReviewKind; cameIn: Date };

/** Applications that wait and open "I already have a scholarship" claims: how many, and since when the oldest came in. */
export async function scholarshipsToDecide(tx: Prisma.TransactionClient): Promise<Waiting> {
  const applications = await tx.scholarshipApplication.aggregate({ where: WAITING_APPLICATION, _count: true, _min: { createdAt: true } });
  const claims = await tx.staffFlag.aggregate({ where: OPEN_CLAIM, _count: true, _min: { createdAt: true } });
  return together(...[applications, claims].map(({ _count, _min }) => ({ count: _count, oldest: _min.createdAt })));
}

export async function countToReview(): Promise<number> {
  return (await readAtOnce(scholarshipsToDecide)).count;
}

/** The same in one list, the longest wait first, 50 per page. */
export async function listToReview(page: number) {
  return readAtOnce(async (tx) => {
    const select = { id: true, createdAt: true } as const;
    const applications = await tx.scholarshipApplication.findMany({ where: WAITING_APPLICATION, select });
    const claims = await tx.staffFlag.findMany({ where: OPEN_CLAIM, select });
    const everything = [
      ...applications.map((application) => ({ ...application, kind: "application" as const })),
      ...claims.map((claim) => ({ ...claim, kind: "claim" as const })),
    ].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1));
    const numbers = pageOf(everything.length, page);
    const shown = everything.slice((numbers.page - 1) * numbers.pageSize, numbers.page * numbers.pageSize);

    const where = { id: { in: shown.map(({ id }) => id) } };
    const withRegistration = { id: true, registration: { select: rowSelect } } as const;
    const found = [
      ...(await tx.scholarshipApplication.findMany({ where, select: withRegistration })),
      ...(await tx.staffFlag.findMany({ where, select: withRegistration })),
    ];
    const byId = new Map(found.map(({ id, registration }) => [id, registration!]));
    const rows: ToReviewRow[] = shown.map(({ id, kind, createdAt }) => ({ ...toRow(id, byId.get(id)!), kind, cameIn: createdAt }));
    return { rows, ...numbers };
  });
}

export type DecidedRow = ScholarshipRow &
  Decision & {
    /** "Not told yet" or "Message: 3 Jan by …"; null when there is nothing to tell. */
    told: string | null;
  };

/** Applications that were decided, the last decision first, 50 per page. */
export async function listReviewed(page: number) {
  const where = { status: { in: ["APPROVED", "DECLINED"] }, registrationId: { not: null } } satisfies Prisma.ScholarshipApplicationWhereInput;
  return readAtOnce(async (tx) => {
    const numbers = pageOf(await tx.scholarshipApplication.count({ where }), page);
    const applications = await tx.scholarshipApplication.findMany({
      where,
      orderBy: [{ reviewedAt: "desc" }, { id: "desc" }],
      skip: (numbers.page - 1) * numbers.pageSize,
      take: numbers.pageSize,
      select: {
        id: true,
        ...decisionSelect,
        registration: { select: { ...rowSelect, paymentStatus: true, messages: { select: toldMessageSelect } } },
      },
    });
    const rows = applications.map(({ id, registration, ...decision }): DecidedRow => {
      const { paymentStatus, messages, ...row } = registration!;
      return { ...toRow(id, row), ...decision, told: applicationToldText({ ...decision, paymentStatus }, messages) };
    });
    return { rows, ...numbers };
  });
}

/** Covered now, and by the site itself: nobody gave it for this course, so nobody has told the student either. */
const COVERED_BY_SITE = {
  grantedById: null,
  registration: { paymentStatus: "COVERED_BY_SCHOLARSHIP" },
} satisfies Prisma.ScholarshipGrantWhereInput;

/** All of them, with the last message since it was covered: whether they were told decides about the order. */
async function coveredBySite(tx: Prisma.TransactionClient) {
  const grants = await tx.scholarshipGrant.findMany({
    where: COVERED_BY_SITE,
    select: { id: true, createdAt: true, registrationId: true, registration: { select: { messages: { select: toldMessageSelect } } } },
  });
  return grants.map(({ id, createdAt, registrationId, registration }) => {
    const message = lastTold(registration!.messages, "scholarshipCovers", createdAt);
    return { id, registrationId: registrationId!, coveredAt: createdAt, message, told: message !== null };
  });
}

/** Whom an Admin still has to tell that a scholarship covers their course: how many, and since when the oldest is covered. */
export async function coveredToTell(tx: Prisma.TransactionClient): Promise<Waiting> {
  const notTold = (await coveredBySite(tx)).filter(({ told }) => !told);
  return together(...notTold.map(({ coveredAt }) => ({ count: 1, oldest: coveredAt })));
}

export async function countCoveredToTell(): Promise<number> {
  return (await readAtOnce(coveredToTell)).count;
}

export type CoveredRow = ScholarshipRow & {
  registrationId: string;
  coveredAt: Date;
  /** "Not told yet" or "Message: 3 Jan by …". */
  told: string;
};

/**
 * Every course that the site covers by itself, who wasn't told yet first, then the newest first, 50 per
 * page. `open`: the registration whose message is being sent, which keeps its place (`coveredOrder`).
 */
export async function listCoveredBySite(page: number, open?: string) {
  return readAtOnce(async (tx) => {
    const everything = coveredOrder(await coveredBySite(tx), open);
    const numbers = pageOf(everything.length, page);
    const shown = everything.slice((numbers.page - 1) * numbers.pageSize, numbers.page * numbers.pageSize);
    const registrations = await tx.registration.findMany({
      where: { id: { in: shown.map(({ registrationId }) => registrationId) } },
      select: { id: true, ...rowSelect },
    });
    const byId = new Map(registrations.map((registration) => [registration.id, registration]));
    const rows = shown.map(
      ({ id, registrationId, coveredAt, message }): CoveredRow => ({
        ...toRow(id, byId.get(registrationId)!),
        registrationId,
        coveredAt,
        told: toldText(message),
      }),
    );
    return { rows, ...numbers };
  });
}

// ---------- One application ----------

export const standingSelect = {
  termCourseId: true,
  paymentStatus: true,
  amountDue: true,
  term: { select: { label: true } },
  termCourse: { select: { courseId: true, course: { select: { nameEn: true } } } },
  payments: { select: { id: true, status: true }, orderBy: NEWEST_FIRST, take: 1 },
} satisfies Prisma.RegistrationSelect;

const courseSelect = {
  id: true,
  choice: true,
  result: true,
  paymentStatus: true,
  term: { select: { label: true, startsOn: true } },
  termCourse: { select: { course: { select: { nameEn: true } } } },
} satisfies Prisma.RegistrationSelect;

/**
 * The student's running scholarship: they have one or none (spec 3). It has a row per course, each
 * carried on from the one before, so the newest that wasn't ended is where it stands.
 */
export const RUNNING = {
  where: { status: "ACTIVE" },
  orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  take: 1,
} satisfies Prisma.Student$grantsArgs;

/** Under the student's lock (`lockStudentStatus`), or another one can come in between. */
export const runningScholarship = (tx: Prisma.TransactionClient, studentId: string) =>
  tx.scholarshipGrant.findFirst({ where: { ...RUNNING.where, studentId }, orderBy: RUNNING.orderBy, select: { id: true } });

/** What says where a student's scholarship stands (`scholarshipStanding`). Never the note, which is only for Admins. */
export const grantSelect = {
  id: true,
  status: true,
  createdAt: true,
  carriedFromId: true,
  registrationId: true,
  course: { select: { id: true, nameEn: true } },
  grantedById: true,
  grantedBy: { select: { name: true } },
  revokedAt: true,
  revokedBy: { select: { name: true } },
  undoneAt: true,
} satisfies Prisma.ScholarshipGrantSelect;

/** `scholarship`: whether the student has one, which is not part of the registration. */
export function seenNow(
  { termCourseId, paymentStatus, amountDue, payments }: Prisma.RegistrationGetPayload<{ select: typeof standingSelect }>,
  scholarship: boolean,
): ApplicationSeen {
  return { termCourseId, paymentStatus, amountDue, receiptId: payments[0]?.id ?? null, hasScholarship: scholarship };
}

export type ApplicationCourse = {
  registrationId: string;
  courseNameEn: string;
  termLabel: string;
  resultLabel: string;
  result: CourseResult;
  /** null for past courses, which were never paid here. */
  paymentState: PaymentState | null;
  /** The course this application is for. */
  current: boolean;
};

export type ApplicationDetails = Decision & {
  id: string;
  cameIn: Date;
  answers: AnswerRow[];
  student: { id: string; name: string; phone: string | null; email: string | null };
  registrationId: string;
  courseNameEn: string;
  termLabel: string;
  /** What the course costs, also once nothing is due. */
  fee: number;
  paymentState: PaymentState;
  /** The last one they sent, as it was reviewed, and what that means for the money. */
  receipt: { id: string; status: PaymentReviewStatus; statusLabel: string; note: string | null } | null;
  /** The one they have already, while this application waits: approving lets it go on with this course. */
  scholarship: { courseNameEn: string } | null;
  /** What "Decline" would do, for its popup; null when it can't be declined (any more). */
  declineText: string | null;
  /** On a declined one: how it stands with the payment. */
  afterDecline: string | null;
  /** "Back to review", for a decline made by mistake. */
  canGoBack: boolean;
  /** They read that it wasn't approved, and nothing since that says otherwise. */
  toldDeclined: Told | null;
  /** All of the student's courses, the newest term first. */
  courses: ApplicationCourse[];
  /** Goes back with a decision: only what the Admin read is decided. */
  seen: ApplicationSeen;
};

/**
 * One application with the private answers: only for Admins and Super Admins, checked here for every
 * read. null for everybody else, and when it is gone with its registration.
 */
export async function getApplication(actorId: string, applicationId: string): Promise<ApplicationDetails | null> {
  if (!(await scholarshipsActor(actorId)).ok) return null;
  const found = await readAtOnce((tx) =>
    tx.scholarshipApplication.findUnique({
      where: { id: applicationId },
      select: {
        id: true,
        createdAt: true,
        answers: true,
        ...decisionSelect,
        registration: { select: { ...standingSelect, id: true, feeAmount: true, messages: { select: toldMessageSelect } } },
        student: {
          select: {
            ...studentNameParts,
            id: true,
            phone: true,
            email: true,
            registrations: { select: courseSelect },
            grants: { ...RUNNING, select: { course: { select: { nameEn: true } } } },
          },
        },
      },
    }),
  );
  if (!found?.registration) return null;
  const { id, createdAt, answers, status, reviewedAt, reviewedBy, registration, student } = found;
  const [running] = student.grants;
  const { paymentStatus, amountDue } = registration;
  const [receipt] = registration.payments;
  return {
    id,
    cameIn: createdAt,
    status,
    reviewedAt,
    reviewedBy,
    answers: answerRows(answers),
    student: { id: student.id, name: formatStudentName(student), phone: student.phone, email: student.email },
    registrationId: registration.id,
    courseNameEn: registration.termCourse.course.nameEn,
    termLabel: registration.term.label,
    fee: registration.feeAmount,
    paymentState: paymentState(paymentStatus),
    receipt: receipt
      ? { ...receipt, statusLabel: receiptStatusLabel({ status: receipt.status, paymentStatus }), note: receiptNote(receipt.status, paymentStatus, status) }
      : null,
    scholarship: running && status === "PENDING" ? { courseNameEn: running.course.nameEn } : null,
    declineText: status === "PENDING" ? declinePopupText({ paymentStatus, amountDue }) : null,
    afterDecline: afterDeclineText({ status, paymentStatus, amountDue }),
    canGoBack: applicationCanGoBack({ status, paymentStatus }),
    toldDeclined: toldOfDeclinedApplication(registration.messages),
    courses: newestTermFirst(student.registrations).map((course) => ({
      registrationId: course.id,
      courseNameEn: course.termCourse.course.nameEn,
      termLabel: course.term.label,
      result: course.result,
      resultLabel: formatCourseResult(course.result),
      paymentState: historyPaymentState(course),
      current: course.id === registration.id,
    })),
    seen: seenNow(registration, running !== undefined),
  };
}

/**
 * The message for an application that was decided (`toTell`: 1, 2 or 3 of Slice 8), for whoever may
 * decide; null while there is nothing to tell. `address` is the site's (`siteAddress()`).
 */
export async function applicationMessage(actorId: string, applicationId: string, address: string): Promise<ReadyMessage | null> {
  if (!(await scholarshipsActor(actorId)).ok) return null;
  const application = await readAtOnce((tx) =>
    tx.scholarshipApplication.findUnique({
      where: { id: applicationId },
      select: {
        status: true,
        reviewedAt: true,
        registration: { select: { ...messageRegistrationSelect, id: true, messages: { select: toldMessageSelect } } },
      },
    }),
  );
  if (!application?.registration) return null;
  const { status, reviewedAt, registration } = application;
  const ready = toTell({ status, reviewedAt, paymentStatus: registration.paymentStatus }, registration.messages);
  // A decline that asks to pay always makes the link; without one the message would lead nowhere.
  if (!ready || (ready.kind === "scholarshipDeclined" && !registration.paymentToken)) return null;
  return readyMessage({
    about: { registrationId: registration.id, receiptId: null, kind: ready.kind },
    registration,
    address,
    told: ready.told,
  });
}

// ---------- Covering a registration ----------

export type CoverInput = {
  registrationId: string;
  /** The Admin who gave it, or what the site is called when it did so itself. */
  actor: { staffUserId: string } | { actorLabel: string };
  /** Said in the change history. */
  why: CoverWhy;
  applicationId?: string;
  /** The scholarship for an earlier course that goes on with this one. */
  carriedFromId?: string;
  /** Private: only on the scholarship itself, never in the history. */
  note?: string;
};

/**
 * Covers one registration with a full scholarship: nothing is due any more, and the student becomes
 * Active, unless Graduated. An open "I already have a scholarship" is answered with it, by the same
 * person, or by nobody when the site did it. One entry in the history, which says which claims those
 * were. How things stood before is kept with the scholarship, for an undo and for the student's own
 * pages. Part of the caller's transaction, which it
 * locks in the order of `approveReceipt`: the registration, then the student. Who may do it, and
 * whether it is still what they saw, is for the caller. Refused, without writing anything, when the
 * registration is gone or covered already.
 */
export async function coverRegistration(
  tx: Prisma.TransactionClient,
  { registrationId, actor, why, applicationId, carriedFromId, note }: CoverInput,
): Promise<Result<{ studentId: string; grantId: string }>> {
  const locked = await lockRegistration(tx, registrationId);
  if (!locked) return fail(REGISTRATION_CANCELLED);
  if (locked.paymentStatus === "COVERED_BY_SCHOLARSHIP") return fail(ALREADY_COVERED);
  const { studentId, scholarshipPercent, term, termCourse } = await tx.registration.findUniqueOrThrow({
    where: { id: registrationId },
    select: {
      studentId: true,
      scholarshipPercent: true,
      term: { select: { label: true } },
      termCourse: { select: { courseId: true, course: { select: { nameEn: true } } } },
    },
  });
  const statusBefore = await lockStudentStatus(tx, studentId);
  const studentStatus = statusOncePaid(statusBefore);
  const covered = { paymentStatus: "COVERED_BY_SCHOLARSHIP", amountDue: 0, scholarshipPercent: 100 } as const;
  const staffUserId = "staffUserId" in actor ? actor.staffUserId : null;

  const apply = async (): Promise<ChangeOutcome<Result<{ studentId: string; grantId: string }>>> => {
    const grant = await tx.scholarshipGrant.create({
      data: {
        studentId,
        courseId: termCourse.courseId,
        percent: covered.scholarshipPercent,
        registrationId,
        applicationId,
        carriedFromId,
        note,
        grantedById: staffUserId,
        paymentStatusBefore: locked.paymentStatus,
        studentStatusBefore: statusBefore,
      },
      select: { id: true, createdAt: true },
    });
    await tx.registration.update({ where: { id: registrationId }, data: covered });
    if (studentStatus !== statusBefore) await tx.student.update({ where: { id: studentId }, data: { status: studentStatus } });
    const closedClaims = (await tx.staffFlag.findMany({ where: { ...OPEN_CLAIM, registrationId }, select: { id: true } })).map(({ id }) => id);
    await tx.staffFlag.updateMany({
      where: { id: { in: closedClaims } },
      // At the very same time: that is how `claimOpenForStudent` knows it was the scholarship.
      data: { resolved: true, resolvedById: staffUserId, resolvedAt: grant.createdAt },
    });
    const { paymentStatus, amountDue } = locked;
    return {
      before: { studentId, paymentStatus, amountDue, scholarshipPercent, studentStatus: statusBefore },
      after: {
        studentId,
        ...covered,
        studentStatus,
        grantId: grant.id,
        ...(applicationId && { applicationId }),
        ...(closedClaims.length > 0 && { closedClaims }),
        why,
        course: termCourse.course.nameEn,
        term: term.label,
      },
      result: ok({ studentId, grantId: grant.id }),
    };
  };
  const change = { action: COVER, entityType: "Registration", entityId: registrationId };
  return "staffUserId" in actor
    ? auditedChangeIn(tx, { ...actor, ...change }, apply)
    : auditedLabeledChangeIn(tx, { ...actor, ...change }, apply);
}

/** Where the scholarship that covers a registration is in the history. */
const coverEntry = (grantId: string) =>
  ({ action: COVER, after: { path: ["grantId"], equals: grantId } }) satisfies Prisma.AuditEntryWhereInput;

/** What the student's status becomes when nothing covers this course any more. `now`: read under the student's lock, or for a popup. */
async function statusPlanWithout(
  tx: Prisma.TransactionClient,
  grant: { id: string; studentStatusBefore: StudentStatus | null },
  { registrationId, studentId, now }: Uncovering,
): Promise<StatusAfterUndo> {
  return statusPlan(tx, { studentId, registrationId, entry: coverEntry(grant.id), before: grant.studentStatusBefore, now });
}

/** `now`: the student's status, read under their lock. */
type Uncovering = { registrationId: string; studentId: string; now: StudentStatus };

const setStatusTo = async (tx: Prisma.TransactionClient, studentId: string, { from, to }: StatusAfterUndo) => {
  if (to !== from) await tx.student.update({ where: { id: studentId }, data: { status: to }, select: { id: true } });
};

/**
 * For whoever takes a covered course away: the student's status goes back to what it was before, unless
 * somebody set it since, or another payment or scholarship keeps them Active. Returns what it is then. Part
 * of the caller's change, which says it in the history.
 */
export async function statusWithoutCover(tx: Prisma.TransactionClient, uncovering: Uncovering): Promise<StudentStatus> {
  const { registrationId, studentId, now } = uncovering;
  const grant = await tx.scholarshipGrant.findUnique({ where: { registrationId }, select: { id: true, studentStatusBefore: true } });
  if (!grant) return now;
  const status = await statusPlanWithout(tx, grant, uncovering);
  await setStatusTo(tx, studentId, status);
  return status.to;
}

/** How a registration stands once its scholarship is taken away. */
export type WithoutCover = {
  paymentStatus: PaymentStatus;
  feeAmount: number;
  amountDue: number;
  /** The claims that the scholarship answered: they wait for an Admin again. */
  claimIds: string[];
  status: StatusAfterUndo;
};

/**
 * What `uncoverRegistration` puts back, without changing anything: also for the popup of "Undo". The full
 * fee of its term is due again. What was paid before stays as it was paid, as everywhere, also when the
 * course was moved to another term since.
 */
export async function standsWithoutCover(tx: Prisma.TransactionClient, uncovering: Uncovering): Promise<WithoutCover> {
  const { registrationId, now } = uncovering;
  const { feeAmount, grant } = await tx.registration.findUniqueOrThrow({
    where: { id: registrationId },
    select: { feeAmount: true, grant: { select: { id: true, paymentStatusBefore: true, studentStatusBefore: true } } },
  });
  if (!grant) {
    return { paymentStatus: "AWAITING_SCHOLARSHIP", feeAmount, amountDue: feeAmount, claimIds: [], status: { from: now, to: now, why: "UNKNOWN" } };
  }
  const cover = await tx.auditEntry.findFirst({ where: { ...coverEntry(grant.id), entityId: registrationId }, select: { before: true, after: true } });
  const closedClaims = (cover?.after as { closedClaims?: string[] } | null)?.closedClaims ?? [];
  const claims = await tx.staffFlag.findMany({ where: { id: { in: closedClaims }, registrationId }, select: { id: true } });
  const paymentStatus = grant.paymentStatusBefore ?? "AWAITING_SCHOLARSHIP";
  const paid = paymentStatus === "APPROVED" ? (cover?.before as { amountDue?: number } | null)?.amountDue : undefined;
  const fee = paid ?? feeAmount;
  return {
    paymentStatus,
    feeAmount: fee,
    amountDue: fee,
    claimIds: claims.map(({ id }) => id),
    status: await statusPlanWithout(tx, grant, uncovering),
  };
}

/**
 * The opposite of `coverRegistration`: everything is again as it was just before (`standsWithoutCover`). The
 * scholarship stays with the student, for the course it covered, as after a cancel; an undo takes it back
 * after this (`scholarship-undo.ts`). Part of the caller's change, which says it in the history, under the
 * locks on the registration and then the student.
 */
export async function uncoverRegistration(
  tx: Prisma.TransactionClient,
  uncovering: Uncovering,
): Promise<{ paymentStatus: PaymentStatus; amountDue: number; studentStatus: StudentStatus }> {
  const { registrationId, studentId } = uncovering;
  // First: it goes by the scholarship that covers the registration.
  const { paymentStatus, feeAmount, amountDue, claimIds, status } = await standsWithoutCover(tx, uncovering);
  await setStatusTo(tx, studentId, status);
  const stands = { paymentStatus, feeAmount, amountDue, scholarshipPercent: 0 };
  await tx.registration.update({ where: { id: registrationId }, data: stands, select: { id: true } });
  // Nothing was expected any more once the course was moved while it was covered.
  await tx.paymentSubmission.updateMany({ where: { registrationId, status: "PENDING" }, data: { amountExpected: amountDue } });
  await tx.staffFlag.updateMany({ where: { id: { in: claimIds } }, data: { resolved: false, resolvedById: null, resolvedAt: null } });
  await tx.scholarshipGrant.updateMany({ where: { registrationId }, data: { registrationId: null } });
  return { paymentStatus, amountDue, studentStatus: status.to };
}

// ---------- Deciding ----------

/** An update reads the whole row back unless told otherwise, with what the student wrote. */
const WITHOUT_ANSWERS = { id: true } satisfies Prisma.ScholarshipApplicationSelect;

type Tx = Prisma.TransactionClient;
type Decided = Result<{ studentId: string; registrationId: string }>;

/** How things stand under the locks, for whoever decides. */
type Standing = {
  staffUserId: string;
  application: Decision;
  registration: Prisma.RegistrationGetPayload<{ select: typeof standingSelect }>;
  running: { id: string } | null;
  /** Why the page the Admin decided on isn't true any more, or null. */
  changed: string | null;
};

/**
 * Every decision about an application starts here: only an Admin or Super Admin, only on what the page
 * said (`seen`), all of it or nothing, and under the locks of the registration and then the student. So
 * of everything that happens at the same moment one thing counts. `decide` gets what was read after that.
 */
async function onApplication(
  actorId: string,
  applicationId: string,
  seen: ApplicationSeen,
  decide: (tx: Tx, standing: Standing, ids: { studentId: string; registrationId: string }) => Promise<Result<unknown>>,
): Promise<Decided> {
  const actor = await scholarshipsActor(actorId);
  if (!actor.ok) return actor;
  const owner = await db.scholarshipApplication.findUnique({
    where: { id: applicationId },
    select: { registrationId: true, studentId: true },
  });
  if (!owner?.registrationId) return fail(REGISTRATION_CANCELLED);
  const { registrationId, studentId } = owner;

  return db.$transaction(async (tx) => {
    if (!(await lockRegistration(tx, registrationId))) return fail(REGISTRATION_CANCELLED);
    await lockStudentStatus(tx, studentId);
    const application = await tx.scholarshipApplication.findUniqueOrThrow({ where: { id: applicationId }, select: decisionSelect });
    const registration = await tx.registration.findUniqueOrThrow({ where: { id: registrationId }, select: standingSelect });
    const running = await runningScholarship(tx, studentId);
    const changed = applicationChangedSince(seen, {
      ...seenNow(registration, running !== null),
      courseNameEn: registration.termCourse.course.nameEn,
      termLabel: registration.term.label,
    });
    const decided = await decide(tx, { staffUserId: actor.value.id, application, registration, running, changed }, { studentId, registrationId });
    return decided.ok ? ok({ studentId, registrationId }) : decided;
  });
}

/**
 * Approves an application: the scholarship covers the course. A student who has one already keeps that
 * one, and it goes on with this course.
 */
export async function approveApplication(actorId: string, applicationId: string, seen: ApplicationSeen, now = new Date()): Promise<Decided> {
  return onApplication(actorId, applicationId, seen, async (tx, { staffUserId, application, running, changed }, { registrationId }) => {
    if (application.status !== "PENDING") return fail(alreadyDecidedText(application));
    if (changed) return fail(`${changed} Nothing was approved. Check it again.`);
    const covered = await coverRegistration(tx, {
      registrationId,
      actor: { staffUserId },
      why: "application",
      applicationId,
      carriedFromId: running?.id,
    });
    if (!covered.ok) return covered;
    await tx.scholarshipApplication.update({
      where: { id: applicationId, status: "PENDING" },
      data: { status: "APPROVED", reviewedById: staffUserId, reviewedAt: now },
      select: WITHOUT_ANSWERS,
    });
    return covered;
  });
}

/**
 * Declines an application. Somebody who hasn't paid is asked to from now on, with a payment link and in
 * "Not paid"; a receipt that waits or was approved stays the payment (`afterDecline`).
 */
export async function declineApplication(actorId: string, applicationId: string, seen: ApplicationSeen, now = new Date()): Promise<Decided> {
  return onApplication(actorId, applicationId, seen, async (tx, { staffUserId, application, registration, changed }, { studentId, registrationId }) => {
    if (application.status !== "PENDING") return fail(alreadyDecidedText(application));
    if (changed) return fail(`${changed} Nothing was declined. Check it again.`);
    const { paymentStatus } = registration;
    const after = afterDecline(paymentStatus);
    if (!after) return fail(ALREADY_COVERED);
    const change = { staffUserId, action: DECLINE_APPLICATION, entityType: "Registration", entityId: registrationId };
    return auditedChangeIn(tx, change, async () => {
      if (after === "pay") await ensurePaymentToken(tx, registrationId);
      // After a declined receipt it already waits for another one.
      const nowUnpaid = after === "pay" && paymentStatus !== "DECLINED" ? "NOT_SUBMITTED" : paymentStatus;
      if (nowUnpaid !== paymentStatus) await tx.registration.update({ where: { id: registrationId }, data: { paymentStatus: nowUnpaid } });
      await tx.scholarshipApplication.update({
        where: { id: applicationId, status: "PENDING" },
        data: { status: "DECLINED", reviewedById: staffUserId, reviewedAt: now },
        select: WITHOUT_ANSWERS,
      });
      return {
        before: { studentId, applicationId, applicationStatus: "PENDING", paymentStatus },
        after: { studentId, applicationId, applicationStatus: "DECLINED", paymentStatus: nowUnpaid, ...courseOf(registration) },
        result: ok(null),
      };
    });
  });
}

/**
 * "Back to review", for a decline made by mistake: the application waits again. Without any receipt the
 * registration waits for the scholarship again; one that was sent, also since the decline, stays the
 * payment as it is. The payment link stays too, and takes nothing meanwhile. `decidedAt`: of the decline
 * the page showed.
 */
export async function putApplicationBack(
  actorId: string,
  applicationId: string,
  seen: ApplicationSeen,
  decidedAt: string | null,
): Promise<Decided> {
  return onApplication(actorId, applicationId, seen, async (tx, { staffUserId, application, registration, changed }, { studentId, registrationId }) => {
    const { status, reviewedAt } = application;
    if (status === "PENDING") return fail(alreadyPutBackText(await lastPutBack(tx, registrationId)));
    if (status !== "DECLINED") return fail(alreadyDecidedText(application));
    const { paymentStatus, payments, termCourse } = registration;
    if (!applicationCanGoBack({ status, paymentStatus })) return fail(COVERED_BY_NOW);
    if ((reviewedAt?.toISOString() ?? null) !== decidedAt) return fail(decidedAgainText(application));
    if (changed) return fail(`${changed} Nothing was changed. Check it again.`);
    const change = { staffUserId, action: APPLICATION_BACK, entityType: "Registration", entityId: registrationId };
    return auditedChangeIn(tx, change, async () => {
      const waitsAgain = paymentStatus === "NOT_SUBMITTED" && payments.length === 0 ? "AWAITING_SCHOLARSHIP" : paymentStatus;
      if (waitsAgain !== paymentStatus) await tx.registration.update({ where: { id: registrationId }, data: { paymentStatus: waitsAgain } });
      const decision = await applicationWaitsAgain(tx, { applicationId, from: "DECLINED", courseId: termCourse.courseId });
      return {
        before: { studentId, applicationId, applicationStatus: "DECLINED", paymentStatus, ...decision },
        after: { studentId, applicationId, applicationStatus: "PENDING", paymentStatus: waitsAgain, ...courseOf(registration) },
        result: ok(null),
      };
    });
  });
}

/**
 * An application that was decided waits for review again, for the course of its registration by now: staff
 * may have changed that since, and only one that waits follows along. Returns the decision, which is only in
 * the history from now on. Part of the caller's change, under the locks of the registration and the student.
 */
export async function applicationWaitsAgain(
  tx: Tx,
  { applicationId, from, courseId }: { applicationId: string; from: "APPROVED" | "DECLINED"; courseId: string },
): Promise<{ reviewedById: string | null; reviewedAt: string | null }> {
  const { reviewedById, reviewedAt } = await tx.scholarshipApplication.findUniqueOrThrow({
    where: { id: applicationId },
    select: { reviewedById: true, reviewedAt: true },
  });
  await tx.scholarshipApplication.update({
    where: { id: applicationId, status: from },
    data: { status: "PENDING", reviewedById: null, reviewedAt: null, courses: { deleteMany: {}, create: { courseId } } },
    select: WITHOUT_ANSWERS,
  });
  return { reviewedById, reviewedAt: reviewedAt?.toISOString() ?? null };
}

/** For the history: which course it was about. Never anything the student wrote. */
const courseOf = ({ term, termCourse }: Standing["registration"]) => ({ course: termCourse.course.nameEn, term: term.label });

/** Who made it wait again: with "Back to review", or by undoing the scholarship it was approved for. */
async function lastPutBack(tx: Tx, registrationId: string): Promise<{ by: string; at: Date } | null> {
  const last = await tx.auditEntry.findFirst({
    where: { entityType: "Registration", entityId: registrationId, action: { in: [APPLICATION_BACK, UNDO_SCHOLARSHIP] } },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true, staffUser: { select: { name: true } } },
  });
  return last && { by: last.staffUser?.name ?? "a staff member", at: last.createdAt };
}
