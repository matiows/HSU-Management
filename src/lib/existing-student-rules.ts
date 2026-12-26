import { windowState, type TermWindow } from "@/lib/catalog-rules";
import { findStarterCourse, type CatalogCourseRef } from "@/lib/new-student-rules";
import { fail, ok, type Result } from "@/lib/result";
import { digitsOnly } from "@/lib/student-directory-rules";
import { hasStarted, latestRegistration, nextOpening, nextToOpen, type NextOpening, type TermStart } from "@/lib/term-rules";

/** Existing-form rules (Slice 6). Pure: safe in client components. */

export const EXISTING_SEARCH_MIN_CHARS = 3;
export const EXISTING_PHONE_MIN_DIGITS = 9;
/** Phones match when their last 9 digits are equal (`09…` and `+2519…`). */
export const PHONE_MATCH_DIGITS = 9;
export const EXISTING_SEARCH_LIMIT = 10;
export const FEEDBACK_COMMENT_MAX = 1000;

/** Actor label stored on audit rows for Existing-form token edits and cancel. */
export const EXISTING_FORM_ACTOR_LABEL = "Existing student form";

// ---------- Search ----------

export type SearchQuery =
  | { kind: "too_short"; phone?: true }
  | { kind: "phone"; digits: string }
  | { kind: "text"; text: string };

const PHONE_SHAPE = /^[\d\s\-()+.]+$/;

export function parseSearchQuery(raw: string): SearchQuery {
  const trimmed = raw.trim().replace(/\s+/g, " ");
  if (trimmed.length < EXISTING_SEARCH_MIN_CHARS) return { kind: "too_short" };
  if (PHONE_SHAPE.test(trimmed) && /\d/.test(trimmed)) {
    const digits = digitsOnly(trimmed);
    if (digits.length < EXISTING_PHONE_MIN_DIGITS) return { kind: "too_short", phone: true };
    return { kind: "phone", digits };
  }
  return { kind: "text", text: trimmed.toLowerCase() };
}

export type ExistingSearchFields = {
  firstName: string;
  middleName: string | null;
  lastName: string;
  email: string | null;
  secondaryEmail: string | null;
  phone: string | null;
  secondaryPhone: string | null;
};

function lastPhoneDigits(value: string | null | undefined): string | null {
  const digits = digitsOnly(value ?? "");
  if (digits.length < PHONE_MATCH_DIGITS) return null;
  return digits.slice(-PHONE_MATCH_DIGITS);
}

export function fullStudentName(student: {
  firstName: string;
  middleName: string | null;
  lastName: string;
}): string {
  return [student.firstName, student.middleName, student.lastName]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" ");
}

export function matchesExistingSearch(student: ExistingSearchFields, query: SearchQuery): boolean {
  if (query.kind === "too_short") return false;
  if (query.kind === "phone") {
    const wanted = lastPhoneDigits(query.digits);
    if (!wanted) return false;
    return lastPhoneDigits(student.phone) === wanted || lastPhoneDigits(student.secondaryPhone) === wanted;
  }
  const haystacks = [
    student.firstName,
    student.middleName,
    student.lastName,
    fullStudentName(student),
    student.email,
    student.secondaryEmail,
  ];
  return haystacks.some((value) => Boolean(value) && value!.toLowerCase().includes(query.text));
}

export function capSearchResults<T>(rows: T[]): { results: T[]; more: boolean } {
  return { results: rows.slice(0, EXISTING_SEARCH_LIMIT), more: rows.length > EXISTING_SEARCH_LIMIT };
}

// ---------- Course cards ----------

export type CourseResultValue = "UNSET" | "PASSED" | "FAILED";
export type ExistingChoice = "NEW_STUDENT" | "NEXT_COURSE" | "CONTINUE_AFTER_FAIL" | "RETAKE";
/** Neutral card wording: never states a result. */
export type CourseCardKind = "starter" | "next" | "again" | "choose";

export type CardRegistration = {
  id: string;
  courseId: string;
  result: CourseResultValue;
  termId: string;
  term: TermStart;
};

export type CourseCard = {
  courseId: string;
  kind: CourseCardKind;
  choice: ExistingChoice;
};

type CardsInput = {
  catalog: CatalogCourseRef[];
  registrations: CardRegistration[];
};

/**
 * The furthest course (catalog order) the student has taken and where they
 * stand in it. The order of the courses decides, never which term came last:
 * retaking an earlier course doesn't move a student back. Terms that haven't
 * started count too.
 */
function furthestCourse({ catalog, registrations }: CardsInput) {
  const taken = new Set(registrations.map((r) => r.courseId));
  const course = catalog
    .filter((c) => taken.has(c.id))
    .reduce<CatalogCourseRef | null>((far, c) => (!far || c.sequence > far.sequence ? c : far), null);
  if (!course) return null;
  const attempts = registrations.filter((r) => r.courseId === course.id);
  const passed = attempts.some((r) => r.result === "PASSED");
  return { course, result: passed ? ("PASSED" as const) : latestRegistration(attempts)!.result };
}

/** Cards before the term filter: only active courses, never passed, no duplicates. */
function candidateCards({ catalog, registrations }: CardsInput): CourseCard[] {
  // Nothing on file says nothing about what they took: they choose from every course (owner, 26 Dec 2026).
  if (registrations.length === 0) {
    const starter = findStarterCourse(catalog);
    return catalog
      .filter((c) => c.active)
      .sort((a, b) => a.sequence - b.sequence)
      .map((c) =>
        c.id === starter?.id
          ? { courseId: c.id, kind: "starter", choice: "NEW_STUDENT" }
          : { courseId: c.id, kind: "choose", choice: "NEXT_COURSE" },
      );
  }

  const furthest = furthestCourse({ catalog, registrations });
  const passed = new Set(registrations.filter((r) => r.result === "PASSED").map((r) => r.courseId));
  const failed = new Set(registrations.filter((r) => r.result === "FAILED").map((r) => r.courseId));
  const bySequence = [...catalog].sort((a, b) => a.sequence - b.sequence);

  const cards: CourseCard[] = [];
  const add = (card: CourseCard) => {
    if (passed.has(card.courseId)) return;
    if (cards.some((c) => c.courseId === card.courseId)) return;
    cards.push(card);
  };

  if (furthest) {
    const next = bySequence.find((c) => c.sequence > furthest.course.sequence);
    if (next) {
      add({
        courseId: next.id,
        kind: "next",
        choice: furthest.result === "FAILED" ? "CONTINUE_AFTER_FAIL" : "NEXT_COURSE",
      });
    }
    add({ courseId: furthest.course.id, kind: "again", choice: "RETAKE" });
  }
  for (const course of bySequence) {
    if (failed.has(course.id)) add({ courseId: course.id, kind: "again", choice: "RETAKE" });
  }

  const active = new Set(catalog.filter((c) => c.active).map((c) => c.id));
  return cards.filter((card) => active.has(card.courseId));
}

export function courseCardsForTerm(input: CardsInput & { termCourseIds: string[] }): CourseCard[] {
  const inTerm = new Set(input.termCourseIds);
  return candidateCards(input).filter((card) => inTerm.has(card.courseId));
}

// ---------- Block state after picking ----------

export type ExistingTermRef = TermWindow & { id: string; courseIds: string[] };

export type ExistingBlock =
  | { state: "FINISHED" }
  | { state: "NO_OPEN_TERM" }
  /** No term is open for them, and they are registered in this one, which is going to open. */
  | { state: "REGISTERED_AHEAD"; termId: string; courseId: string }
  | { state: "ALREADY_REGISTERED"; registered: Array<{ termId: string; courseId: string }> }
  | { state: "NOTHING_RUNNING" }
  | { state: "OK"; termIds: string[] };

export function isFinishedProgram(input: CardsInput): boolean {
  const furthest = furthestCourse(input);
  if (furthest?.result !== "PASSED") return false;
  if (input.catalog.some((c) => c.sequence > furthest.course.sequence)) return false;
  // Nothing left to retake in the catalog (a retired course can't be retaken).
  return candidateCards(input).length === 0;
}

/** What the student sees right after picking themselves. Terms keep their input order. */
export function existingRegistrationBlock(
  input: CardsInput & { terms: ExistingTermRef[]; now: Date },
): ExistingBlock {
  if (isFinishedProgram(input)) return { state: "FINISHED" };

  const open = input.terms.filter(
    (t) => t.courseIds.length > 0 && windowState(t, "existing", input.now).state === "open",
  );
  const registeredByTerm = new Map(input.registrations.map((r) => [r.termId, r.courseId]));
  if (open.length === 0) {
    const ahead = nextToOpen(input.terms.filter((t) => registeredByTerm.has(t.id)), "existing", input.now)?.term;
    if (!ahead) return { state: "NO_OPEN_TERM" };
    return { state: "REGISTERED_AHEAD", termId: ahead.id, courseId: registeredByTerm.get(ahead.id)! };
  }

  const remaining = open.filter((t) => !registeredByTerm.has(t.id));
  if (remaining.length === 0) {
    return {
      state: "ALREADY_REGISTERED",
      registered: open.map((t) => ({ termId: t.id, courseId: registeredByTerm.get(t.id)! })),
    };
  }

  const withCards = remaining.filter(
    (t) => courseCardsForTerm({ ...input, termCourseIds: t.courseIds }).length > 0,
  );
  if (withCards.length === 0) return { state: "NOTHING_RUNNING" };
  return { state: "OK", termIds: withCards.map((t) => t.id) };
}

/**
 * The next term to open for existing students that this student could register for, for the
 * closed message: it has a course card for them and they aren't registered in it yet.
 */
export function nextExistingOpening(
  input: CardsInput & { terms: (ExistingTermRef & { label: string })[]; now: Date },
): NextOpening | null {
  const registered = new Set(input.registrations.map((r) => r.termId));
  const possible = input.terms.filter(
    (t) => !registered.has(t.id) && courseCardsForTerm({ ...input, termCourseIds: t.courseIds }).length > 0,
  );
  return nextOpening(possible, "existing", input.now);
}

// ---------- Payment step ----------

export type ExistingPaymentInput = {
  considerMe: boolean;
  /** "I already have a scholarship from St. Philip College". */
  hasScholarship: boolean;
  hasReceipt: boolean;
};

export type ExistingPaymentOutcome = {
  paymentStatus: "PENDING_REVIEW" | "AWAITING_SCHOLARSHIP";
  wantsScholarship: boolean;
  claimsSponsorship: boolean;
  /** Slice 6: no grants exist yet, so a claim always raises the staff flag. */
  raisesSponsorshipFlag: boolean;
};

export function parseExistingPayment(
  input: ExistingPaymentInput,
): Result<ExistingPaymentOutcome> {
  if (input.considerMe && input.hasScholarship) return fail("BOTH_TICKED");
  if (!input.considerMe && !input.hasScholarship && !input.hasReceipt) return fail("RECEIPT_REQUIRED");
  return ok({
    paymentStatus: input.hasReceipt ? "PENDING_REVIEW" : "AWAITING_SCHOLARSHIP",
    wantsScholarship: input.considerMe,
    claimsSponsorship: input.hasScholarship,
    raisesSponsorshipFlag: input.hasScholarship,
  });
}

// ---------- Feedback on the previous course ----------

/**
 * The registration the feedback question is about: the newest term that has
 * already started, so never a course that hasn't begun. `null`: no feedback step.
 */
export function feedbackRegistration<T extends { term: TermStart }>(registrations: readonly T[], now: Date): T | null {
  return latestRegistration(registrations.filter((registration) => hasStarted(registration.term, now)));
}

export type FeedbackInput = {
  rating: string | number | null | undefined;
  comment: string | null | undefined;
};

export type Feedback = { rating: number | null; comment: string | null };

/** Both empty → `null` (no feedback stored). */
export function parseFeedback(input: FeedbackInput): Result<Feedback | null> {
  const rawRating = input.rating === null || input.rating === undefined ? "" : String(input.rating).trim();
  const comment = (input.comment ?? "").trim();

  let rating: number | null = null;
  if (rawRating) {
    if (!/^[1-5]$/.test(rawRating)) return fail("RATING");
    rating = Number(rawRating);
  }
  if (comment.length > FEEDBACK_COMMENT_MAX) return fail("COMMENT_LONG");
  if (rating === null && !comment) return ok(null);
  return ok({ rating, comment: comment || null });
}

/** Counter under the comment only near the limit (last 100 characters), as on the scholarship paragraphs. */
export function feedbackCounterVisible(length: number): boolean {
  return length >= FEEDBACK_COMMENT_MAX - 100;
}

// ---------- Course step ----------

/**
 * The card selected after the term's cards appear: the only card; else the
 * course the student already tapped, if this term offers it; else none.
 */
export function selectedCardAfterTermChange(
  cards: { courseId: string }[],
  currentCourseId: string | null,
): string | null {
  if (cards.length === 1) return cards[0].courseId;
  if (currentCourseId && cards.some((c) => c.courseId === currentCourseId)) return currentCourseId;
  return null;
}

// ---------- Thank-you and edit link ----------

export type ExistingThanksLine = "receipt" | "scholarship" | "both" | "claim";

/** Status lines on the thank-you page; the tick with a receipt shows both (owner, 18 Dec 2026). */
export function existingThanksStatus(input: {
  wantsScholarship: boolean;
  claimsSponsorship: boolean;
  hasReceipt: boolean;
}): ExistingThanksLine[] {
  if (input.wantsScholarship) return [input.hasReceipt ? "both" : "scholarship"];
  if (input.claimsSponsorship) return input.hasReceipt ? ["receipt", "claim"] : ["claim"];
  return ["receipt"];
}

export type ExistingEditPaymentInput = {
  current: { wantsScholarship: boolean; claimsSponsorship: boolean; hasReceipt: boolean };
  /** "I already have a scholarship" after the edit. */
  hasScholarship: boolean;
  /** A receipt uploaded with this edit. */
  newReceipt: boolean;
};

export type ExistingEditPayment = {
  claimsSponsorship: boolean;
  /** `null` when the tick doesn't change (status left alone). */
  paymentStatus: "PENDING_REVIEW" | "AWAITING_SCHOLARSHIP" | null;
  flag: "raise" | "resolve" | "none";
};

/**
 * The scholarship tick on the edit link. Exclusive with an application; a
 * receipt can only be added to untick without one (uploaded receipts are
 * never replaced).
 */
export function parseExistingEdit(input: ExistingEditPaymentInput): Result<ExistingEditPayment> {
  const { current, hasScholarship, newReceipt } = input;
  if (hasScholarship && current.wantsScholarship) return fail("BOTH_TICKED");
  const needsReceipt = !hasScholarship && !current.wantsScholarship && !current.hasReceipt;
  if (newReceipt && !needsReceipt) return fail("RECEIPT_NOT_ALLOWED");
  if (needsReceipt && !newReceipt) return fail("RECEIPT_REQUIRED");

  if (hasScholarship === current.claimsSponsorship) {
    return ok({ claimsSponsorship: hasScholarship, paymentStatus: null, flag: "none" });
  }
  const hasReceipt = current.hasReceipt || newReceipt;
  return ok({
    claimsSponsorship: hasScholarship,
    paymentStatus: hasReceipt ? "PENDING_REVIEW" : "AWAITING_SCHOLARSHIP",
    flag: hasScholarship ? "raise" : "resolve",
  });
}
