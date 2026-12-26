import { fillText, getStaffMessages, type Lang, type StaffMessages } from "@/i18n";
import { formatAddisDayMonth } from "@/lib/catalog-rules";
import type { DeclineReason } from "@/lib/decline-rules";
import type { ReviewedReceipt } from "@/lib/payment-rules";

/**
 * Messages staff send to a student themselves, by copying the text or opening it in their email app
 * (Slice 7), and whether somebody did. The words are for students, so they live in `src/i18n`
 * (`amStaffMessages`); this fills them in. For staff pages only. Pure: safe in client components.
 */

export type StudentMessageKind = keyof StaffMessages["texts"];

export function isMessageKind(kind: string): kind is StudentMessageKind {
  return Object.hasOwn(getStaffMessages("en").texts, kind);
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
};

export type MessageText = { subject: string; body: string };

/** Which message, and what it is about. */
export type MessageAbout = {
  registrationId: string;
  /** The receipt it answers, if any. */
  receiptId: string | null;
  kind: StudentMessageKind;
};

/** What the message box needs: the text in both languages, how to reach the student, and what to remember. */
export type ReadyMessage = {
  about: MessageAbout;
  texts: Record<Lang, MessageText>;
  email: string | null;
  phone: string | null;
  /** The last time somebody took this message to send it. */
  told: Told | null;
};

export function messageTexts(kind: StudentMessageKind, facts: MessageFacts): Record<Lang, MessageText> {
  const text = (lang: Lang): MessageText => {
    const { subject, texts, reasonSentence, declineReasons } = getStaffMessages(lang);
    return {
      subject,
      body: fillText(facts.reason ? texts[kind] : texts[kind].replace(` ${reasonSentence}`, ""), {
        name: facts.name,
        course: lang === "am" ? facts.courseNameAm : facts.courseNameEn,
        term: facts.termLabel,
        amount: facts.amountDue.toLocaleString("en-US"),
        link: facts.link,
        ...(facts.reason && { reason: declineReasons[facts.reason] }),
      }),
    };
  };
  return { am: text("am"), en: text("en") };
}

// ---------- Which message a reviewed receipt offers ----------

/**
 * The message for a receipt that was approved or declined, as long as that is still how things stand;
 * null while it waits, or once something newer happened (a new receipt, a scholarship).
 */
export function receiptMessageKind({ status, newest, paymentStatus }: ReviewedReceipt): StudentMessageKind | null {
  if (!newest) return null;
  if (status === "APPROVED" && paymentStatus === "APPROVED") return "paymentApproved";
  if (status === "DECLINED" && paymentStatus === "DECLINED") return "paymentDeclined";
  return null;
}

// ---------- Told or not told yet ----------

/** Somebody copied the message or opened it in their email app. The site can't know whether it was sent. */
export type Told = { at: Date; by: string };

/** The last message of this kind; `since` leaves out those about an earlier review of the same receipt. */
export function lastTold(
  messages: { kind: string; createdAt: Date; staffUser: { name: string } }[],
  kind: StudentMessageKind,
  since: Date | null = null,
): Told | null {
  return messages
    .filter((message) => message.kind === kind && (!since || message.createdAt >= since))
    .map(({ createdAt, staffUser }) => ({ at: createdAt, by: staffUser.name }))
    .reduce<Told | null>((last, told) => (last && last.at >= told.at ? last : told), null);
}

export function toldText(told: Told | null): string {
  return told ? `Message: ${formatAddisDayMonth(told.at)} by ${told.by}` : "Not told yet";
}

/**
 * What a reviewed receipt says about the student in "Reviewed". null when nobody told them and there
 * is nothing to tell any more, e.g. a declined receipt after a new one came in.
 */
export function receiptToldText(
  receipt: ReviewedReceipt & { reviewedAt: Date | null },
  messages: Parameters<typeof lastTold>[0],
): string | null {
  if (receipt.status === "PENDING") return null;
  const told = lastTold(messages, receipt.status === "APPROVED" ? "paymentApproved" : "paymentDeclined", receipt.reviewedAt);
  return told || receiptMessageKind(receipt) ? toldText(told) : null;
}

/** Beside "Back to review", and on the receipt once it waits again: the student then needs to hear it was a mistake. */
export function alreadyToldText({ at, by }: Told): string {
  return `The student was already told on ${formatAddisDayMonth(at)}, by ${by}, that this receipt wasn't accepted.`;
}

/** Opens a new email with the address, subject and text filled in (RFC 6068: UTF-8, lines end in CRLF). */
export function mailtoHref(email: string, { subject, body }: MessageText): string {
  const to = encodeURIComponent(email.trim()).replace(/%40/g, "@");
  const text = body.replace(/\r?\n/g, "\r\n");
  return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
}
