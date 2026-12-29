import "server-only";
import { fillText, type Lang } from "@/i18n";
import { amStaffMessages, type StaffMessages } from "@/i18n/am";
import { enStaffMessages } from "@/i18n/en";
import { READY_REASONS, readyReason, type DeclineReason, type StoredReason } from "@/lib/decline-rules";
import type { MessageText, StudentMessageKind } from "@/lib/student-message-rules";

/**
 * Everything that reads the staff messages and the ready reasons for a decline. On the server only
 * (the build fails otherwise): scripts are shared between pages, so a text that staff's browser code
 * imports can end up in a script students load. Staff components get what they show as props.
 */

const TEXTS: Record<Lang, StaffMessages> = { am: amStaffMessages, en: enStaffMessages };

export type ReasonOption = { value: DeclineReason; label: string };

/** The ready reasons to choose from, as staff read them. */
export function declineReasonOptions(): ReasonOption[] {
  return READY_REASONS.map((value) => ({ value, label: TEXTS.en.declineReasons[value] }));
}

/** "Reason: …" for staff; null when none is stored (not declined). */
export function reasonText({ reviewReason, reviewMessage }: StoredReason): string | null {
  const ready = readyReason(reviewReason);
  const reason = ready ? TEXTS.en.declineReasons[ready] : reviewMessage;
  return reason && `Reason: ${reason}`;
}

export function isMessageKind(kind: string): kind is StudentMessageKind {
  return Object.hasOwn(TEXTS.en.texts, kind);
}

export type MessageFacts = {
  name: string;
  courseNameAm: string;
  courseNameEn: string;
  termLabel: string;
  amountDue: number;
  /** The student's payment page, as a full address. */
  link: string;
  /** `paymentDeclined` only: a ready reason, or null when staff wrote their own words, which are never sent. */
  reason: DeclineReason | null;
  /** `enrolledOnHsu` only: the term's first day as text, or null once the term has started. */
  startDate?: string | null;
  /** `enrolledOnHsu` only: HSU emails them their username, so they get the longer message. */
  newToHsu?: boolean;
};

/** Not (only) about a payment, so their subject is the course. */
const ABOUT_THE_COURSE: readonly StudentMessageKind[] = [
  "enrolledOnHsu",
  "registrationCancelled",
  "scholarshipApproved",
  "scholarshipCovers",
  "scholarshipDeclined",
  "scholarshipDeclinedWithReceipt",
];

/** A message in both languages, filled in. */
export function messageTexts(kind: StudentMessageKind, facts: MessageFacts): Record<Lang, MessageText> {
  const text = (lang: Lang): MessageText => {
    const texts = TEXTS[lang];
    const course = lang === "am" ? facts.courseNameAm : facts.courseNameEn;
    // Sentences that don't fit this student go before anything is filled in.
    let body = texts.texts[kind];
    if (!facts.reason) body = body.replace(` ${texts.reasonSentence}`, "");
    if (!facts.startDate) body = body.replace(` ${texts.startSentence}`, "");
    if (facts.newToHsu) body = body.replace(texts.signInSentence, texts.signInSentenceNewToHsu);
    return {
      subject: ABOUT_THE_COURSE.includes(kind) ? fillText(texts.courseSubject, { course }) : texts.subject,
      body: fillText(body, {
        name: facts.name,
        course,
        term: facts.termLabel,
        amount: facts.amountDue.toLocaleString("en-US"),
        link: facts.link,
        ...(facts.reason && { reason: texts.declineReasons[facts.reason] }),
        ...(facts.startDate && { date: facts.startDate }),
      }),
    };
  };
  return { am: text("am"), en: text("en") };
}
