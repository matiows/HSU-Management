import { describe, expect, it } from "vitest";
import { am } from "@/i18n/am";
import { en } from "@/i18n/en";
import type { Messages } from "@/i18n";
import { newFormErrorText, type NewFormAnyErrorCode } from "@/lib/new-form-messages";
import { RECEIPT_MISSING_MESSAGE } from "@/lib/registration-submit";

/** UI/UX pass ticket 02 (O4): what a student sees for each error the New-form server actions return. */
describe("newFormErrorText", () => {
  const byCode: [NewFormAnyErrorCode, (t: Messages) => string][] = [
    ["DUPLICATE", (t) => t.newForm.duplicate.message],
    ["EXPIRED", (t) => t.existingForm.thanks.expired],
    ["MISSING", (t) => t.newForm.thanks.missing],
    ["UNAVAILABLE", (t) => t.newForm.closed.body],
    ["INELIGIBLE_TERM", (t) => t.existingForm.errors.choiceChanged],
    ["VALIDATION", (t) => t.newForm.errors.generic],
  ];
  it.each(byCode)("%s shows existing copy in both languages", (code, expected) => {
    for (const t of [am, en]) expect(newFormErrorText({ code, error: "Server text." }, t)).toBe(expected(t));
  });

  it("UNAVAILABLE names the next opening when one is planned", () => {
    const refused = { code: "UNAVAILABLE" as const, error: "Server text.", nextOpening: { label: "2026-2027: Spring 3 (3-4/2027)", opensOn: "2027-02-02" } };
    expect(newFormErrorText(refused, en)).toBe(
      "Registration for 2026-2027: Spring 3 (3-4/2027) opens on 2 Feb 2027. If you need help, use the contacts below.",
    );
    expect(newFormErrorText(refused, am)).toMatch(/^የ2026-2027: Spring 3 \(3-4\/2027\) ምዝገባ በ2 Feb 2027 ይከፈታል። /);
    expect(newFormErrorText({ ...refused, nextOpening: null }, en)).toBe(en.newForm.closed.body);
  });

  const byValidation: [string, keyof Messages["newForm"]["errors"]][] = [
    ["Enter your first name.", "firstName"],
    ["Enter your middle name or last name.", "middleOrLast"],
    ["Enter your phone number.", "phone"],
    ["Enter a phone number with at least 9 digits.", "phone"],
    ["Enter your email address.", "email"],
    ["Enter a valid email address.", "email"],
    ["Upload a receipt, or apply for a scholarship.", "receiptRequired"],
    ["Please answer all scholarship questions.", "scholarshipIncomplete"],
    [RECEIPT_MISSING_MESSAGE, "receiptUploadFailed"],
    ["That bank account is not available.", "generic"],
  ];
  it.each(byValidation)("VALIDATION: %s", (error, key) => {
    for (const t of [am, en]) {
      expect(newFormErrorText({ code: "VALIDATION", error }, t)).toBe(t.newForm.errors[key]);
    }
  });

  it("falls back to the generic line for an unknown code", () => {
    const unknown = { code: "SOMETHING_NEW" as NewFormAnyErrorCode, error: "Server text." };
    expect(newFormErrorText(unknown, am)).toBe(am.newForm.errors.generic);
  });
});
