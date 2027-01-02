import { Prisma, type StudentStatus } from "@prisma/client";
import { auditedLabeledChangeIn } from "@/lib/audit";
import { windowState } from "@/lib/catalog-rules";
import { db, readAtOnce } from "@/lib/db";
import {
  loadExistingContext,
  pickStateFromContext,
  type ExistingContext,
  type ExistingTermOption,
} from "@/lib/existing-student";
import {
  EXISTING_FORM_ACTOR_LABEL,
  fullStudentName,
  parseExistingEdit,
  type ExistingChoice,
} from "@/lib/existing-student-rules";
import { correctFlagsAbout } from "@/lib/course-change";
import { feesAfterChange } from "@/lib/course-change-rules";
import { isEditTokenActive } from "@/lib/new-student-rules";
import { claimOpenForStudent, countsAsReceipt, statusForStudent, thanksLines, type ThanksLine } from "@/lib/payment-rules";
import {
  activeBankExists,
  createReceiptRows,
  deleteRegistrationRows,
  lockForStudent,
  lockStudentRegistrations,
  lockStudentStatus,
  moveRegistrationRows,
  openPaymentPath,
  receiptRows,
  receiptUploadError,
  removeStoredObjects,
  supportContacts,
  type SupportContacts,
} from "@/lib/registration-submit";
import { coverBySite, scholarshipFor } from "@/lib/scholarship-next-course";
import { statusWithoutCover, uncoverRegistration } from "@/lib/scholarships";
import { promoteTempReceipt, type StoredFileMetadata } from "@/lib/storage";
import { registeredTermStart, type TermStartInfo } from "@/lib/term-rules";
import { withWindow } from "@/lib/term-window";

// Existing-form thank-you page, edit link and cancel (Slice 6 ticket 05).
// Edits and cancel are audited with the actor "Existing student form". A course that the site covered with
// a scholarship by itself is edited and cancelled like any other: its owner must not notice a difference.

const AUTO_RESOLVE_NOTE = "Unticked by the student on the Existing student form.";

async function loadByToken(token: string) {
  if (!token) return null;
  const registration = await readAtOnce((tx) =>
    tx.registration.findUnique({
      where: { editToken: token },
      // Students never learn who enrolled them.
      omit: { enrolledOnHsuById: true },
      include: {
        student: true,
        term: { include: { termCourses: { select: { id: true } } } },
        termCourse: { include: { course: true } },
        // Never the reasons for a decline: students don't read them.
        payments: { select: { status: true } },
        // Never the answers: they are private, and only staff who decide read them.
        scholarshipApplications: { select: { id: true, status: true } },
        grant: { select: { paymentStatusBefore: true, createdAt: true, grantedById: true } },
        flags: true,
      },
    }),
  );
  return registration && { ...registration, term: await withWindow(registration.term) };
}

type TokenRegistration = NonNullable<Awaited<ReturnType<typeof loadByToken>>>;

/** A declined receipt is no receipt any more: the student still has to pay. */
const hasReceipt = ({ payments }: Pick<TokenRegistration, "payments">) => payments.some(({ status }) => countsAsReceipt(status));

/** Editable: within 48 hours, receipt not approved, and the registration's term still open for existing students (owner, 18 Dec 2026). */
function canEdit(registration: TokenRegistration, now: Date): boolean {
  return isEditTokenActive(registration, now) && windowState(registration.term, "existing", now).state === "open";
}

/** The open terms and cards the student could choose, as if this registration didn't exist yet. */
async function choicesWithout(registration: TokenRegistration, now: Date): Promise<ExistingTermOption[]> {
  const context = await loadExistingContext(registration.studentId);
  if (!context) return [];
  const without: ExistingContext = {
    ...context,
    student: { ...context.student, registrations: context.student.registrations.filter((r) => r.id !== registration.id) },
    history: context.history.filter((r) => r.id !== registration.id),
  };
  const state = pickStateFromContext(without, now);
  return state.kind === "ok" ? state.terms : [];
}

/**
 * With the course they are registered in among the cards of its term. Staff may have put them in one
 * that the form wouldn't offer; without it, they would have to leave it to edit anything else.
 */
function withCurrentCourse(terms: ExistingTermOption[], registration: TokenRegistration): ExistingTermOption[] {
  const { termId, termCourseId, termCourse } = registration;
  const { id: courseId, code, nameAm, nameEn } = termCourse.course;
  const choice = registration.choice as ExistingChoice; // only what came through a form has an edit link
  return terms.map((term) =>
    term.id !== termId || term.cards.some((card) => card.courseId === courseId)
      ? term
      : { ...term, cards: [...term.cards, { courseId, termCourseId, code, nameAm, nameEn, kind: "choose", choice }] },
  );
}

// ---------- Thank-you ----------

export type ExistingThanksSummary = {
  fullName: string;
  email: string;
  termLabel: string;
  courseNameAm: string;
  courseNameEn: string;
};

export type ExistingEditChoices = {
  terms: ExistingTermOption[];
  termId: string;
  courseId: string;
  /** Goes back with an edit or a cancel (`seenTermCourseId`): staff may change the registration meanwhile. */
  termCourseId: string;
  fee: number;
  hasScholarship: boolean;
  hasApplication: boolean;
  /** One that waits for review; a declined one doesn't count. */
  hasReceipt: boolean;
};

export type ExistingThankYouView =
  | {
      status: "editable" | "readonly";
      summary: ExistingThanksSummary;
      /** When their term starts or started; null once it is over. */
      termStart: TermStartInfo | null;
      statusLines: ThanksLine[];
      /** Their payment page, once staff sent the link and while it still takes a receipt. */
      paymentPath: string | null;
      contacts: SupportContacts;
      /** `null` when read-only. */
      edit: ExistingEditChoices | null;
    }
  | { status: "missing"; contacts: SupportContacts };

export async function getExistingThankYouByToken(token: string, now = new Date()): Promise<ExistingThankYouView> {
  const contacts = await supportContacts();
  const registration = await loadByToken(token);
  if (!registration) return { status: "missing", contacts };

  const summary: ExistingThanksSummary = {
    fullName: fullStudentName(registration.student),
    email: registration.student.email ?? "",
    termLabel: registration.term.label,
    courseNameAm: registration.termCourse.course.nameAm,
    courseNameEn: registration.termCourse.course.nameEn,
  };
  const seen = { ...registration, paymentStatus: statusForStudent(registration) };
  const shown = {
    summary,
    termStart: registeredTermStart(registration.term, now),
    statusLines: thanksLines({ ...seen, claimOpen: claimOpenForStudent(registration) }),
    paymentPath: openPaymentPath(seen),
    contacts,
  };

  if (!canEdit(registration, now)) return { status: "readonly", ...shown, edit: null };

  return {
    status: "editable",
    ...shown,
    edit: {
      terms: withCurrentCourse(await choicesWithout(registration, now), registration),
      termId: registration.termId,
      courseId: registration.termCourse.courseId,
      termCourseId: registration.termCourseId,
      fee: registration.feeAmount,
      hasScholarship: registration.claimsSponsorship,
      hasApplication: registration.wantsScholarship,
      hasReceipt: hasReceipt(registration),
    },
  };
}

// ---------- Edit ----------

export type ExistingEditInput = {
  termId: string;
  courseId: string;
  /** The course in a term that the page showed as theirs. */
  seenTermCourseId?: string;
  /** "I already have a scholarship" after the edit. */
  hasScholarship: boolean;
  bankAccountId?: string | null;
  /** Only to untick without a receipt on file. */
  tempReceiptPath?: string | null;
  originalReceiptName?: string | null;
  receiptMimeType?: string | null;
};

/**
 * `RECEIPT_SENT`: a receipt came in while this edit brought one too. `RECEIPT_DECLINED`: the one this
 * edit counted on was just declined. `MOVED`: staff changed the course or term since the page was opened.
 */
export type ExistingEditErrorCode =
  | "EXPIRED"
  | "INELIGIBLE_TERM"
  | "INELIGIBLE_COURSE"
  | "VALIDATION"
  | "RECEIPT_SENT"
  | "RECEIPT_DECLINED"
  | "MOVED";

const MOVED = "The course or term of this registration was changed.";

export type ExistingEditResult =
  | { ok: true }
  | { ok: false; code: ExistingEditErrorCode; error: string; contacts: SupportContacts };

/**
 * Change term, course or the scholarship tick. Feedback, scholarship answers
 * and an uploaded receipt are not editable. Writes one audit row per saved
 * change; an edit that changes nothing writes nothing.
 *
 * With a scholarship on file every change is checked again. Another term keeps a covered course covered,
 * also once the scholarship has ended. Another course stays covered when the scholarship covers that one by
 * itself too (`scholarshipFor`); if not, or without the tick, the registration is first put back to how it
 * was before the scholarship, and then edited like any other. And a course that wasn't covered may be now.
 */
export async function editExistingFormByToken(
  token: string,
  input: ExistingEditInput,
  now = new Date(),
): Promise<ExistingEditResult> {
  const contacts = await supportContacts();
  const failEdit = (code: ExistingEditErrorCode, error: string): ExistingEditResult => ({ ok: false, code, error, contacts });

  const expired = failEdit("EXPIRED", "This response can no longer be edited.");
  const registration = await loadByToken(token);
  if (!registration || !canEdit(registration, now)) return expired;
  const moved = failEdit("MOVED", MOVED);
  const { seenTermCourseId = registration.termCourseId } = input;
  if (seenTermCourseId !== registration.termCourseId) return moved;

  const tempReceiptPath = input.tempReceiptPath?.trim() || null;
  const paymentAfter = (current: Pick<TokenRegistration, "claimsSponsorship" | "payments">) =>
    parseExistingEdit({
      current: {
        wantsScholarship: registration.wantsScholarship,
        claimsSponsorship: current.claimsSponsorship,
        hasReceipt: hasReceipt(current),
      },
      hasScholarship: Boolean(input.hasScholarship),
      newReceipt: Boolean(tempReceiptPath),
    });
  const asked = paymentAfter(registration);
  if (!asked.ok) return failEdit("VALIDATION", asked.error);

  const receiptError = receiptUploadError({ ...input, tempReceiptPath });
  if (receiptError) return failEdit("VALIDATION", receiptError);
  const bankAccountId = input.bankAccountId || null;
  if (bankAccountId && !(await activeBankExists(bankAccountId))) {
    return failEdit("VALIDATION", "That bank account is not available.");
  }

  const currentCourseId = registration.termCourse.courseId;
  const termChanging = input.termId !== registration.termId;
  const courseChanging = input.courseId !== currentCourseId;

  let target = {
    termId: registration.termId,
    termLabel: registration.term.label,
    termCourseId: registration.termCourseId,
    courseId: currentCourseId,
    courseCode: registration.termCourse.course.code,
    courseNameEn: registration.termCourse.course.nameEn,
    choice: registration.choice,
    /** Only asked for in another term. */
    fee: registration.feeAmount,
  };
  if (termChanging || courseChanging) {
    const terms = await choicesWithout(registration, now);
    const term = terms.find((t) => t.id === input.termId);
    if (!term) return failEdit("INELIGIBLE_TERM", "That term is not open for this student.");
    const card = term.cards.find((c) => c.courseId === input.courseId);
    if (!card) return failEdit("INELIGIBLE_COURSE", "That course is not offered to this student.");
    target = {
      termId: term.id,
      termLabel: term.label,
      termCourseId: card.termCourseId,
      courseId: card.courseId,
      courseCode: card.code,
      courseNameEn: card.nameEn,
      choice: card.choice,
      fee: term.fee,
    };
  }

  const nothingChanges = !termChanging && !courseChanging && asked.value.flag === "none" && !tempReceiptPath;
  if (nothingChanges) return { ok: true };

  let promoted: StoredFileMetadata | null = null;
  if (tempReceiptPath) {
    const result = await promoteTempReceipt({
      tempPath: tempReceiptPath,
      originalName: input.originalReceiptName!.trim(),
      mimeType: input.receiptMimeType!.trim(),
      studentId: registration.studentId,
      firstName: registration.student.firstName,
      middleName: registration.student.middleName,
      lastName: registration.student.lastName,
      termLabel: target.termLabel,
      courseCode: target.courseCode,
      at: now,
    });
    if (!result.ok) return failEdit("VALIDATION", result.error);
    promoted = result.value;
  }

  const snapshot = (r: {
    termId: string;
    courseId: string;
    course: string;
    term: string;
    choice: string;
    feeAmount: number;
    amountDue: number;
    claimsSponsorship: boolean;
    paymentStatus: string;
    hasReceipt: boolean;
    /** Only where a scholarship can have to do with it. */
    studentStatus: StudentStatus | undefined;
  }) => ({ studentId: registration.studentId, ...r });

  try {
    const refused = await db.$transaction(async (tx) => {
      // All of them, before the one: a result of another course may be saved at the same moment.
      if (termChanging || courseChanging) await lockStudentRegistrations(tx, registration.studentId);
      const state = await lockForStudent(tx, registration, now);
      if (state !== "editable") return state === "moved" ? moved : expired;
      // Read again under the lock: a receipt may have come in through the payment page or another tab, or been reviewed.
      const current = await tx.registration.findUniqueOrThrow({
        where: { id: registration.id },
        select: { paymentStatus: true, claimsSponsorship: true, feeAmount: true, amountDue: true, payments: { select: { status: true } } },
      });
      const payment = paymentAfter(current);
      if (!payment.ok) {
        return payment.error === "RECEIPT_REQUIRED"
          ? failEdit("RECEIPT_DECLINED", "The receipt for this registration was declined.")
          : failEdit("RECEIPT_SENT", "A receipt was already sent for this registration.");
      }
      const { studentId } = registration;
      const hadReceipt = hasReceipt(current);
      const ticked = payment.value.claimsSponsorship;
      // After the registration, as everywhere. Without the tick no scholarship has to do with this.
      const statusBefore = current.claimsSponsorship || ticked ? await lockStudentStatus(tx, studentId) : undefined;
      const covered = current.paymentStatus === "COVERED_BY_SCHOLARSHIP";
      const goesOnFrom =
        covered && !courseChanging
          ? null
          : await scholarshipFor(tx, {
              studentId,
              courseId: target.courseId,
              ticked,
              hasReceipt: hadReceipt || Boolean(promoted),
              except: registration.id,
            });
      const staysCovered = covered && ticked && (!courseChanging || goesOnFrom !== null);
      await auditedLabeledChangeIn(
        tx,
        {
          actorLabel: EXISTING_FORM_ACTOR_LABEL,
          action: "registration.existingForm.edit",
          entityType: "Registration",
          entityId: registration.id,
        },
        async (inner) => {
          const uncovered =
            covered && !staysCovered ? await uncoverRegistration(inner, { registrationId: registration.id, studentId, now: statusBefore! }) : null;
          const fees = feesAfterChange({ termId: registration.termId, ...current, ...uncovered }, { id: target.termId, fee: target.fee });
          const updated = await inner.registration.update({
            where: { id: registration.id },
            data: {
              termId: target.termId,
              termCourseId: target.termCourseId,
              choice: target.choice,
              ...fees,
              claimsSponsorship: payment.value.claimsSponsorship,
              ...(payment.value.paymentStatus ? { paymentStatus: payment.value.paymentStatus } : {}),
            },
          });
          if (termChanging || courseChanging) {
            await moveRegistrationRows(inner, {
              registrationId: registration.id,
              fromCourseId: currentCourseId,
              toCourseId: target.courseId,
              amountDue: fees.amountDue,
            });
            await correctFlagsAbout(inner, registration);
          }
          if (promoted) {
            await createReceiptRows(inner, {
              file: promoted,
              studentId: registration.studentId,
              registrationId: registration.id,
              bankAccountId,
              amountExpected: fees.amountDue,
            });
          }
          if (payment.value.flag === "raise") {
            const open = await inner.staffFlag.count({
              where: { registrationId: registration.id, type: "SPONSORSHIP_CLAIM_MISMATCH", resolved: false },
            });
            if (open === 0) {
              await inner.staffFlag.create({ data: { type: "SPONSORSHIP_CLAIM_MISMATCH", registrationId: registration.id } });
            }
          }
          if (payment.value.flag === "resolve") {
            await inner.staffFlag.updateMany({
              where: { registrationId: registration.id, type: "SPONSORSHIP_CLAIM_MISMATCH", resolved: false },
              data: { resolved: true, resolvedAt: now, note: AUTO_RESOLVE_NOTE },
            });
          }
          return {
            before: snapshot({
              termId: registration.termId,
              courseId: currentCourseId,
              course: registration.termCourse.course.nameEn,
              term: registration.term.label,
              choice: registration.choice,
              feeAmount: current.feeAmount,
              amountDue: current.amountDue,
              claimsSponsorship: current.claimsSponsorship,
              paymentStatus: current.paymentStatus,
              hasReceipt: hadReceipt,
              studentStatus: statusBefore,
            }),
            after: snapshot({
              termId: updated.termId,
              courseId: target.courseId,
              course: target.courseNameEn,
              term: target.termLabel,
              choice: updated.choice,
              feeAmount: updated.feeAmount,
              amountDue: updated.amountDue,
              claimsSponsorship: updated.claimsSponsorship,
              paymentStatus: updated.paymentStatus,
              hasReceipt: hadReceipt || Boolean(promoted),
              studentStatus: uncovered?.studentStatus ?? statusBefore,
            }),
            result: undefined,
          };
        },
      );
      if (goesOnFrom && !staysCovered) await coverBySite(tx, registration.id, goesOnFrom);
      return null;
    });
    if (refused) {
      if (promoted) await removeStoredObjects([promoted.path]);
      return refused;
    }
  } catch (error) {
    if (promoted) await removeStoredObjects([promoted.path]);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return failEdit("INELIGIBLE_TERM", "Already registered for that term.");
    }
    throw error;
  }
  return { ok: true };
}

// ---------- Cancel ----------

export type ExistingCancelResult =
  | { ok: true }
  | { ok: false; code: "EXPIRED" | "MISSING" | "MOVED"; error: string; contacts: SupportContacts };

/**
 * Deletes the registration with its feedback, pending payment / file /
 * scholarship rows, flags and the receipt in Storage. Never the student.
 * A scholarship that covered the course stays with them, and their status goes back to what it was before
 * (`statusWithoutCover`). The audit row keeps the student id so it stays in their change history. `seenTermCourseId`: the course
 * in a term that the page showed; another one by now isn't cancelled before they have seen it.
 */
export async function cancelExistingFormByToken(
  token: string,
  now = new Date(),
  seenTermCourseId?: string,
): Promise<ExistingCancelResult> {
  const contacts = await supportContacts();
  const missing = {
    ok: false,
    code: "MISSING",
    error: "This registration was already cancelled.",
    contacts,
  } satisfies ExistingCancelResult;
  const expired = {
    ok: false,
    code: "EXPIRED",
    error: "This response can no longer be cancelled.",
    contacts,
  } satisfies ExistingCancelResult;
  const registration = await loadByToken(token);
  if (!registration) return missing;
  if (!canEdit(registration, now)) return expired;

  let storagePaths: string[] = [];
  const state = await db.$transaction(async (tx) => {
    const locked = await lockForStudent(tx, registration, now, seenTermCourseId);
    if (locked !== "editable") return locked;
    const current = await tx.registration.findUniqueOrThrow({
      where: { id: registration.id },
      select: { paymentStatus: true, claimsSponsorship: true },
    });
    const covered = current.paymentStatus === "COVERED_BY_SCHOLARSHIP";
    const statusBefore = covered ? await lockStudentStatus(tx, registration.studentId) : undefined;
    const receipts = await receiptRows(tx, registration.id);
    storagePaths = receipts.storagePaths;
    await auditedLabeledChangeIn(
      tx,
      {
        actorLabel: EXISTING_FORM_ACTOR_LABEL,
        action: "registration.existingForm.cancel",
        entityType: "Registration",
        entityId: registration.id,
      },
      async (inner) => {
        const { id: registrationId, studentId } = registration;
        const studentStatus = statusBefore && (await statusWithoutCover(inner, { registrationId, studentId, now: statusBefore }));
        await deleteRegistrationRows(inner, {
          registrationId: registration.id,
          paymentIds: receipts.paymentIds,
          fileIds: receipts.fileIds,
          scholarshipIds: registration.scholarshipApplications.map((a) => a.id),
        });
        await inner.registration.delete({ where: { id: registration.id } });
        return {
          before: {
            studentId: registration.studentId,
            termId: registration.termId,
            courseId: registration.termCourse.courseId,
            course: registration.termCourse.course.nameEn,
            term: registration.term.label,
            choice: registration.choice,
            ...current,
            receipts: receipts.paymentIds.length,
            wantsScholarship: registration.wantsScholarship,
            feedbackAnswers: registration.feedbackAnswers ?? null,
            studentStatus: statusBefore,
          },
          after: { cancelled: true, studentStatus },
          result: undefined,
        };
      },
    );
    return locked;
  });
  if (state === "moved") return { ok: false, code: "MOVED", error: MOVED, contacts };
  if (state !== "editable") return state === "gone" ? missing : expired;
  await removeStoredObjects(storagePaths);
  return { ok: true };
}
