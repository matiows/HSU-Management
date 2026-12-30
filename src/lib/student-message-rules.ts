import type { Lang } from "@/i18n";
import type { StaffMessages } from "@/i18n/am";
import { formatAddisDayMonth } from "@/lib/catalog-rules";
import type { ReviewedReceipt } from "@/lib/payment-rules";

/**
 * Messages staff send to a student themselves, by copying the text or opening it in their email app
 * (Slice 7), and whether somebody did. The texts are in `staff-message-texts.ts`. Pure: safe in
 * client components.
 */

export type StudentMessageKind = keyof StaffMessages["texts"];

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

/** Every message that asks a student to pay. "Not paid" shows the last of them, whichever it was. */
export const ASKED_TO_PAY: readonly StudentMessageKind[] = ["notPaidYet", "noScholarship", "scholarshipDoesntCover", "paymentDeclined", "scholarshipDeclined"];

/** Both say that a scholarship application wasn't approved: the first asks to pay, the second is for who sent a receipt. */
export const SCHOLARSHIP_DECLINED = ["scholarshipDeclined", "scholarshipDeclinedWithReceipt"] as const satisfies readonly StudentMessageKind[];

/** The last message of this kind, or of any of these; `since` leaves out those about an earlier review of the same receipt. */
export function lastTold(
  messages: { kind: string; createdAt: Date; staffUser: { name: string } }[],
  kind: StudentMessageKind | readonly StudentMessageKind[],
  since: Date | null = null,
): Told | null {
  const kinds: readonly string[] = [kind].flat();
  return messages
    .filter((message) => kinds.includes(message.kind) && (!since || message.createdAt >= since))
    .map(({ createdAt, staffUser }) => ({ at: createdAt, by: staffUser.name }))
    .reduce<Told | null>((last, told) => (last && last.at >= told.at ? last : told), null);
}

export const NOT_TOLD = "Not told yet";

export function toldText(told: Told | null): string {
  return told ? `Message: ${formatAddisDayMonth(told.at)} by ${told.by}` : NOT_TOLD;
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

type Messages = Parameters<typeof lastTold>[0];

/** The last time they were told no; null once they were told yes: that is what they know now, also when it was undone. */
function toldNo(messages: Messages, no: StudentMessageKind | readonly StudentMessageKind[], yes: StudentMessageKind): Told | null {
  const declined = lastTold(messages, no);
  const approved = lastTold(messages, yes);
  return declined && approved && approved.at >= declined.at ? null : declined;
}

/** When the student was told that this receipt wasn't accepted; null once they were told that the payment is confirmed. */
export function toldOfDecline(messages: Messages): Told | null {
  return toldNo(messages, "paymentDeclined", "paymentApproved");
}

/** When the student was told that their scholarship application wasn't approved, with either message. */
export function toldOfDeclinedApplication(messages: Messages): Told | null {
  return toldNo(messages, SCHOLARSHIP_DECLINED, "scholarshipApproved");
}

const WHAT_THEY_READ = {
  receipt: "this receipt wasn't accepted",
  application: "this application wasn't approved",
  scholarship: "a scholarship covers this course",
};

/** Beside "Back to review", once it waits again, and in the popup of "Undo": the student then needs to hear it was a mistake. */
export function alreadyToldText({ at, by }: Told, about: keyof typeof WHAT_THEY_READ = "receipt"): string {
  return `The student was already told on ${formatAddisDayMonth(at)}, by ${by}, that ${WHAT_THEY_READ[about]}.`;
}

/** Opens a new email with the address, subject and text filled in (RFC 6068: UTF-8, lines end in CRLF). */
export function mailtoHref(email: string, { subject, body }: MessageText): string {
  const to = encodeURIComponent(email.trim()).replace(/%40/g, "@");
  const text = body.replace(/\r?\n/g, "\r\n");
  return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
}
