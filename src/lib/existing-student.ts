import { Prisma } from "@prisma/client";
import { isMissingParent, isUniqueViolation } from "@/lib/admin-actor";
import { db } from "@/lib/db";
import {
  capSearchResults,
  courseCardsForTerm,
  existingRegistrationBlock,
  feedbackRegistration,
  fullStudentName,
  matchesExistingSearch,
  nextExistingOpening,
  parseExistingPayment,
  parseFeedback,
  parseSearchQuery,
  type CardRegistration,
  type CourseCardKind,
  type ExistingChoice,
} from "@/lib/existing-student-rules";
import { editTokenExpiry, feeSnapshot } from "@/lib/new-student-rules";
import {
  activeBankExists,
  createReceiptRows,
  createScholarshipRows,
  lockStudentWhole,
  newEditToken,
  receiptUploadError,
  removeStoredObjects,
  supportContacts,
  type SupportContacts,
} from "@/lib/registration-submit";
import {
  parseScholarshipAnswers,
  type ScholarshipAnswers,
  type ScholarshipAnswersDraft,
} from "@/lib/scholarship-rules";
import { coverBySite, scholarshipFor } from "@/lib/scholarship-next-course";
import { takeSearch } from "@/lib/search-limit";
import { promoteTempReceipt, type StoredFileMetadata } from "@/lib/storage";
import { soonestFirst, termStartInfo, withWindows, type NextOpening, type TermStartInfo } from "@/lib/term-rules";

// ---------- Search ----------

export type ExistingSearchHit = { id: string; fullName: string; email: string | null };

export type ExistingSearchOutcome =
  | { kind: "too_short" }
  | { kind: "limited" }
  | { kind: "results"; results: ExistingSearchHit[]; more: boolean };

/** Find-yourself search. Counts against the network's limit; never returns a phone. */
export async function searchExistingStudents(
  rawQuery: string,
  address: string,
  now = new Date(),
): Promise<ExistingSearchOutcome> {
  const query = parseSearchQuery(rawQuery);
  if (query.kind === "too_short") return { kind: "too_short" };
  if (!(await takeSearch(address, now))) return { kind: "limited" };

  const students = await db.student.findMany({
    select: {
      id: true,
      firstName: true,
      middleName: true,
      lastName: true,
      email: true,
      secondaryEmail: true,
      phone: true,
      secondaryPhone: true,
    },
    orderBy: [{ firstName: "asc" }, { middleName: "asc" }, { lastName: "asc" }, { id: "asc" }],
  });
  const matches = students.filter((student) => matchesExistingSearch(student, query));
  const { results, more } = capSearchResults(matches);
  return {
    kind: "results",
    more,
    results: results.map((s) => ({ id: s.id, fullName: fullStudentName(s), email: s.email })),
  };
}

// ---------- Picking a student ----------

export type CourseNames = { nameAm: string; nameEn: string };

export type ExistingCardOption = CourseNames & {
  courseId: string;
  termCourseId: string;
  code: string;
  kind: CourseCardKind;
  choice: ExistingChoice;
};

export type ExistingTermOption = TermStartInfo & { id: string; label: string; fee: number; cards: ExistingCardOption[] };

export type PickedStudent = { id: string; fullName: string; email: string | null };

export type ExistingPickState =
  | { kind: "missing" }
  | {
      kind: "blocked";
      student: PickedStudent;
      reason: "FINISHED" | "NO_OPEN_TERM" | "REGISTERED_AHEAD" | "ALREADY_REGISTERED" | "NOTHING_RUNNING";
      /** The courses they're already registered for (ALREADY_REGISTERED, and the one of REGISTERED_AHEAD). */
      courses: CourseNames[];
      /** The label of the term they're registered in that isn't open for them yet (REGISTERED_AHEAD only). */
      registeredTerm: string | null;
      /** The next term they can register for, if an opening is planned (NO_OPEN_TERM only). */
      nextOpening: NextOpening | null;
    }
  | {
      kind: "ok";
      student: PickedStudent;
      /** The newest course that has started, which the optional feedback is about (`feedbackRegistration`). */
      previous: (CourseNames & { registrationId: string }) | null;
      terms: ExistingTermOption[];
    };

/** Everything the course step needs about one student: history, catalog, and terms by start date, soonest first. */
export async function loadExistingContext(studentId: string) {
  const student = await db.student.findUnique({
    where: { id: studentId },
    include: {
      registrations: { include: { term: true, termCourse: { include: { course: true } } } },
    },
  });
  if (!student) return null;

  const [catalog, terms] = await Promise.all([
    db.course.findMany({ orderBy: { sequence: "asc" } }),
    // Every term: one that opens by itself has no saved opening time, and needs the dates of the term before it.
    db.term.findMany({ include: { termCourses: { include: { course: true } } } }),
  ]);

  const history: CardRegistration[] = student.registrations.map((r) => ({
    id: r.id,
    courseId: r.termCourse.courseId,
    result: r.result,
    termId: r.termId,
    term: r.term,
  }));

  return { student, catalog, terms: soonestFirst(withWindows(terms)), history };
}

export type ExistingContext = NonNullable<Awaited<ReturnType<typeof loadExistingContext>>>;

/** Cards for one term with the names and term-course ids the form needs. */
export function cardOptionsFor(
  context: Pick<ExistingContext, "catalog" | "history">,
  term: ExistingContext["terms"][number],
): ExistingCardOption[] {
  const cards = courseCardsForTerm({
    catalog: context.catalog,
    registrations: context.history,
    termCourseIds: term.termCourses.map((tc) => tc.courseId),
  });
  return cards.map((card) => {
    const termCourse = term.termCourses.find((tc) => tc.courseId === card.courseId)!;
    return {
      ...card,
      termCourseId: termCourse.id,
      code: termCourse.course.code,
      nameAm: termCourse.course.nameAm,
      nameEn: termCourse.course.nameEn,
    };
  });
}

export async function getExistingPickState(studentId: string, now = new Date()): Promise<ExistingPickState> {
  const context = await loadExistingContext(studentId);
  if (!context) return { kind: "missing" };
  return pickStateFromContext(context, now);
}

export function pickStateFromContext(
  context: ExistingContext,
  now: Date,
): Exclude<ExistingPickState, { kind: "missing" }> {
  const { student, catalog, terms, history } = context;
  const picked: PickedStudent = { id: student.id, fullName: fullStudentName(student), email: student.email };

  const input = {
    catalog,
    registrations: history,
    terms: terms.map((t) => ({ ...t, courseIds: t.termCourses.map((tc) => tc.courseId) })),
    now,
  };
  const block = existingRegistrationBlock(input);

  if (block.state !== "OK") {
    const registered =
      block.state === "ALREADY_REGISTERED" ? block.registered : block.state === "REGISTERED_AHEAD" ? [block] : [];
    const courses = registered.map(({ courseId }) => {
      const course = catalog.find((c) => c.id === courseId)!;
      return { nameAm: course.nameAm, nameEn: course.nameEn };
    });
    return {
      kind: "blocked",
      student: picked,
      reason: block.state,
      courses,
      registeredTerm: block.state === "REGISTERED_AHEAD" ? terms.find((t) => t.id === block.termId)!.label : null,
      nextOpening: block.state === "NO_OPEN_TERM" ? nextExistingOpening(input) : null,
    };
  }

  const previous = feedbackRegistration(student.registrations, now);
  return {
    kind: "ok",
    student: picked,
    previous: previous
      ? {
          registrationId: previous.id,
          nameAm: previous.termCourse.course.nameAm,
          nameEn: previous.termCourse.course.nameEn,
        }
      : null,
    terms: block.termIds.map((id) => {
      const term = terms.find((t) => t.id === id)!;
      return { id: term.id, label: term.label, fee: term.fee, ...termStartInfo(term, now), cards: cardOptionsFor(context, term) };
    }),
  };
}

// ---------- Submit ----------

export type ExistingFormSubmitInput = {
  studentId: string;
  termId: string;
  courseId: string;
  feedback?: { rating: string | number | null; comment: string | null } | null;
  /** "Consider me for a scholarship" (questions follow). */
  considerMe?: boolean;
  /** "I already have a scholarship from St. Philip College". */
  hasScholarship?: boolean;
  bankAccountId?: string | null;
  tempReceiptPath?: string | null;
  originalReceiptName?: string | null;
  receiptMimeType?: string | null;
  scholarshipAnswers?: ScholarshipAnswersDraft | null;
};

export type ExistingFormErrorCode =
  | "MISSING"
  | "UNAVAILABLE"
  | "ALREADY_REGISTERED"
  | "INELIGIBLE_TERM"
  | "INELIGIBLE_COURSE"
  | "VALIDATION";

export type ExistingFormSubmitResult =
  | { ok: true; value: { registrationId: string; editToken: string; thankYouPath: string } }
  | { ok: false; code: ExistingFormErrorCode; error: string; contacts: SupportContacts };

export function existingThankYouPath(token: string): string {
  return `/register/existing/thanks/${encodeURIComponent(token)}`;
}

function failExisting(code: ExistingFormErrorCode, error: string, contacts: SupportContacts): ExistingFormSubmitResult {
  return { ok: false, code, error, contacts };
}

/**
 * Existing-form submit: re-checks the student, term, course card, payment
 * choice, scholarship answers and feedback, then writes the registration with
 * its receipt / scholarship / flag rows in one transaction. A student
 * submission, so no audit row; the student's status is never changed. Only a
 * scholarship on file does both, when it covers the course at once
 * (`coverBySite`); the answer says nothing about it.
 */
export async function submitExistingStudentForm(
  input: ExistingFormSubmitInput,
  now = new Date(),
): Promise<ExistingFormSubmitResult> {
  const contacts = await supportContacts();
  const tempReceiptPath = input.tempReceiptPath?.trim() || null;

  const payment = parseExistingPayment({
    considerMe: Boolean(input.considerMe),
    hasScholarship: Boolean(input.hasScholarship),
    hasReceipt: Boolean(tempReceiptPath),
  });
  if (!payment.ok) return failExisting("VALIDATION", payment.error, contacts);

  let answers: ScholarshipAnswers | null = null;
  if (payment.value.wantsScholarship) {
    const parsed = input.scholarshipAnswers ? parseScholarshipAnswers(input.scholarshipAnswers) : null;
    if (!parsed?.ok) return failExisting("VALIDATION", "SCHOLARSHIP_ANSWERS", contacts);
    answers = parsed.value;
  }

  const feedback = parseFeedback(input.feedback ?? { rating: null, comment: null });
  if (!feedback.ok) return failExisting("VALIDATION", `FEEDBACK_${feedback.error}`, contacts);

  const receiptError = receiptUploadError({ ...input, tempReceiptPath });
  if (receiptError) return failExisting("VALIDATION", receiptError, contacts);

  const context = await loadExistingContext(input.studentId);
  if (!context) return failExisting("MISSING", "Student not found.", contacts);

  if (context.student.registrations.some((r) => r.termId === input.termId)) {
    return failExisting("ALREADY_REGISTERED", "Already registered for this term.", contacts);
  }

  const state = pickStateFromContext(context, now);
  if (state.kind !== "ok") return failExisting("UNAVAILABLE", "Registration is not open for this student.", contacts);
  const term = state.terms.find((t) => t.id === input.termId);
  if (!term) return failExisting("INELIGIBLE_TERM", "That term is not open for this student.", contacts);
  const card = term.cards.find((c) => c.courseId === input.courseId);
  if (!card) return failExisting("INELIGIBLE_COURSE", "That course is not offered to this student.", contacts);

  const bankAccountId = input.bankAccountId || null;
  if (bankAccountId && !(await activeBankExists(bankAccountId))) {
    return failExisting("VALIDATION", "That bank account is not available.", contacts);
  }

  const termRow = context.terms.find((t) => t.id === term.id)!;
  const fees = feeSnapshot(term.fee);
  const editToken = newEditToken();
  const feedbackAnswers =
    feedback.value && state.previous
      ? { aboutRegistrationId: state.previous.registrationId, ...feedback.value }
      : null;

  const alreadyRegistered = async () =>
    (await db.registration.count({ where: { studentId: input.studentId, termId: term.id } })) > 0;

  let promoted: StoredFileMetadata | null = null;
  if (tempReceiptPath) {
    const result = await promoteTempReceipt({
      tempPath: tempReceiptPath,
      originalName: input.originalReceiptName!.trim(),
      mimeType: input.receiptMimeType!.trim(),
      studentId: context.student.id,
      firstName: context.student.firstName,
      middleName: context.student.middleName,
      lastName: context.student.lastName,
      termLabel: termRow.label,
      courseCode: card.code,
      at: now,
    });
    if (!result.ok) {
      // A double submit's twin may have promoted (and removed) the same temp file first.
      if (await alreadyRegistered()) {
        return failExisting("ALREADY_REGISTERED", "Already registered for this term.", contacts);
      }
      return failExisting("VALIDATION", result.error, contacts);
    }
    promoted = result.value;
  }

  try {
    const registration = await db.$transaction(async (tx) => {
      // "I already have a scholarship", and no receipt: the student is locked before anything is read or
      // written, so of a scholarship that is given or ended at this moment one thing counts.
      const looksForOne = payment.value.claimsSponsorship && !promoted;
      if (looksForOne && !(await lockStudentWhole(tx, context.student.id))) return null;
      const goesOnFrom = await scholarshipFor(tx, {
        studentId: context.student.id,
        courseId: card.courseId,
        ticked: looksForOne,
        hasReceipt: false,
      });
      const created = await tx.registration.create({
        data: {
          studentId: context.student.id,
          termId: term.id,
          termCourseId: card.termCourseId,
          choice: card.choice,
          feeAmount: fees.feeAmount,
          amountDue: fees.amountDue,
          scholarshipPercent: 0,
          paymentStatus: payment.value.paymentStatus,
          wantsScholarship: payment.value.wantsScholarship,
          claimsSponsorship: payment.value.claimsSponsorship,
          feedbackAnswers: feedbackAnswers ?? Prisma.DbNull,
          editToken,
          editTokenExpiresAt: editTokenExpiry(now),
        },
      });
      if (promoted) {
        await createReceiptRows(tx, {
          file: promoted,
          studentId: context.student.id,
          registrationId: created.id,
          bankAccountId,
          amountExpected: fees.amountDue,
        });
      }
      if (answers) {
        await createScholarshipRows(tx, {
          studentId: context.student.id,
          registrationId: created.id,
          courseId: card.courseId,
          answers,
        });
      }
      if (payment.value.raisesSponsorshipFlag) {
        await tx.staffFlag.create({ data: { type: "SPONSORSHIP_CLAIM_MISMATCH", registrationId: created.id } });
      }
      if (goesOnFrom) await coverBySite(tx, created.id, goesOnFrom);
      return created;
    });
    if (!registration) return failExisting("MISSING", "Student not found.", contacts);
    return {
      ok: true,
      value: { registrationId: registration.id, editToken, thankYouPath: existingThankYouPath(editToken) },
    };
  } catch (error) {
    if (promoted) await removeStoredObjects([promoted.path]);
    if (isUniqueViolation(error)) return failExisting("ALREADY_REGISTERED", "Already registered for this term.", contacts);
    // Staff deleted this student (a fake or test entry) while this was being sent.
    if (isMissingParent(error)) return failExisting("MISSING", "Student not found.", contacts);
    throw error;
  }
}
