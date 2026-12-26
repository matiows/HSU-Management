import { describe, expect, it } from "vitest";
import { amStaffMessages } from "@/i18n/am";
import {
  OWN_WORDS,
  OWN_WORDS_MAX,
  READY_REASONS,
  openScholarshipText,
  parseDeclineReason,
  readyReason,
} from "@/lib/decline-rules";
import { declineReasonOptions, reasonText } from "@/lib/staff-message-texts";

/** Slice 7 ticket 03: why a receipt is declined, in words for staff. */

describe("the reason for a decline", () => {
  it("staff choose from the four ready ones, in the approved order", () => {
    expect([...READY_REASONS].sort()).toEqual(Object.keys(amStaffMessages.declineReasons).sort());
    expect(declineReasonOptions().map(({ value, label }) => [value, label])).toEqual([
      ["lessThanFee", "The amount is less than the fee. Pay the rest and upload that receipt."],
      ["unreadable", "The receipt can't be read clearly."],
      ["notAReceipt", "The file isn't a payment receipt."],
      ["notArrived", "The payment hasn't reached our account."],
    ]);
  });

  it("a ready reason is stored by its key, never with own words", () => {
    expect(parseDeclineReason({ reason: "unreadable", ownWords: "left over" })).toEqual({
      ok: true,
      value: { reviewReason: "unreadable", reviewMessage: null },
    });
  });

  it("own words are stored as written, without the spaces around them", () => {
    expect(parseDeclineReason({ reason: OWN_WORDS, ownWords: "  Looks edited.\nAsk Sara.  " })).toEqual({
      ok: true,
      value: { reviewReason: null, reviewMessage: "Looks edited.\nAsk Sara." },
    });
  });

  it.each([
    ["", "", "Pick a reason."],
    ["", "Words without a choice", "Pick a reason."],
    ["something", "", "Pick a reason."],
    ["toString", "", "Pick a reason."],
    [OWN_WORDS, "", "Write the reason."],
    [OWN_WORDS, " \n ", "Write the reason."],
    [OWN_WORDS, "x".repeat(OWN_WORDS_MAX + 1), "Keep the reason under 500 characters."],
  ])("refuses %j with own words %j", (reason, ownWords, error) => {
    expect(parseDeclineReason({ reason, ownWords })).toEqual({ ok: false, error });
  });

  it("reads back for staff", () => {
    expect(reasonText({ reviewReason: "notArrived", reviewMessage: null })).toBe("Reason: The payment hasn't reached our account.");
    expect(reasonText({ reviewReason: null, reviewMessage: "Looks edited." })).toBe("Reason: Looks edited.");
    expect(reasonText({ reviewReason: null, reviewMessage: null })).toBeNull();
  });

  it("a stored key that isn't known any more is no ready reason", () => {
    expect(readyReason("lessThanFee")).toBe("lessThanFee");
    for (const other of [null, "", "old", "toString"]) expect(readyReason(other)).toBeNull();
  });
});

describe("a scholarship that is still open, on the receipt page", () => {
  it("says which of the two it is, and nothing for other students", () => {
    expect(openScholarshipText({ applied: true, claims: false })).toBe("Scholarship: applied, not decided yet");
    expect(openScholarshipText({ applied: false, claims: true })).toBe("Scholarship: says they have one, not checked yet");
    expect(openScholarshipText({ applied: false, claims: false })).toBeNull();
  });
});
