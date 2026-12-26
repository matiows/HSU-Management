import type { StaffMessages } from "@/i18n/am";
import { fail, ok, type Result } from "@/lib/result";

/**
 * Why a receipt is declined (Slice 7). For staff only: students never read a reason on the site. The
 * reasons' words are in `staff-message-texts.ts`, on the server. Pure: safe in client components.
 */

/** A ready reason, stored by its key. Written for students, so it goes into the message staff send. */
export type DeclineReason = keyof StaffMessages["declineReasons"];

/** In the order staff see them. */
export const READY_REASONS: readonly DeclineReason[] = ["lessThanFee", "unreadable", "notAReceipt", "notArrived"];

/** Picked instead of a ready reason: staff write their own words, which only staff ever see. */
export const OWN_WORDS = "own";
export const OWN_WORDS_MAX = 500;

/** The ready reason behind a stored key; null for own words. */
export function readyReason(key: string | null): DeclineReason | null {
  return READY_REASONS.find((reason) => reason === key) ?? null;
}

/** As stored on the receipt: exactly one of the two is filled in once it was declined. */
export type StoredReason = { reviewReason: string | null; reviewMessage: string | null };

/** `reason`: a ready one or `OWN_WORDS`. */
export type DeclineInput = { reason: string; ownWords: string };

export function parseDeclineReason({ reason, ownWords }: DeclineInput): Result<StoredReason> {
  const ready = readyReason(reason);
  if (ready) return ok({ reviewReason: ready, reviewMessage: null });
  if (reason !== OWN_WORDS) return fail("Pick a reason.");
  const words = ownWords.trim();
  if (!words) return fail("Write the reason.");
  if (words.length > OWN_WORDS_MAX) return fail(`Keep the reason under ${OWN_WORDS_MAX} characters.`);
  return ok({ reviewReason: null, reviewMessage: words });
}

/** For the reviewer, who may want to hold a message back: a scholarship could still cover the course. */
export function openScholarshipText(open: { applied: boolean; claims: boolean }): string | null {
  if (open.applied) return "Scholarship: applied, not decided yet";
  return open.claims ? "Scholarship: says they have one, not checked yet" : null;
}
