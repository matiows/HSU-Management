import { describe, expect, it } from "vitest";
import { cleanBank, cleanContacts, cleanPaymentNote, cleanTelegram } from "@/lib/settings-rules";

const contacts = (overrides: Partial<Record<string, string>> = {}) => ({
  supportEmail: "",
  supportPhone: "",
  supportTelegram: "",
  lateMediaTelegram: "",
  ...overrides,
});

describe("bank account details", () => {
  it("needs a bank name, account holder and account number", () => {
    expect(cleanBank({ bankName: " Commercial  Bank of Ethiopia ", accountName: "St. Philip College", accountNumber: "1000 2345 6789" })).toEqual({
      ok: true,
      value: { bankName: "Commercial Bank of Ethiopia", accountName: "St. Philip College", accountNumber: "1000 2345 6789" },
    });
    expect(cleanBank({ bankName: "", accountName: "A", accountNumber: "1" })).toEqual({ ok: false, error: "Enter the bank name." });
    expect(cleanBank({ bankName: "B", accountName: " ", accountNumber: "1" })).toEqual({ ok: false, error: "Enter the account holder's name." });
    expect(cleanBank({ bankName: "B", accountName: "A", accountNumber: "" })).toEqual({ ok: false, error: "Enter the account number." });
  });
});

describe("why-we-charge note", () => {
  it("keeps both languages and treats blank as empty", () => {
    expect(cleanPaymentNote({ paymentNoteAm: " ክፍያው … ", paymentNoteEn: "" })).toEqual({
      ok: true,
      value: { paymentNoteAm: "ክፍያው …", paymentNoteEn: null },
    });
  });

  it("refuses very long notes", () => {
    expect(cleanPaymentNote({ paymentNoteAm: "", paymentNoteEn: "x".repeat(1001) })).toMatchObject({ ok: false });
  });
});

describe("contacts", () => {
  it("allows every contact to be blank", () => {
    expect(cleanContacts(contacts())).toEqual({
      ok: true,
      value: { supportEmail: null, supportPhone: null, supportTelegram: null, lateMediaTelegram: null },
    });
  });

  it("keeps valid contacts, storing Telegram usernames without @", () => {
    expect(
      cleanContacts(
        contacts({
          supportEmail: " Help@StPhilip.org ",
          supportPhone: "+251 911  234 567",
          supportTelegram: "@stphilip_help",
          lateMediaTelegram: "stphilip_late",
        }),
      ),
    ).toEqual({
      ok: true,
      value: {
        supportEmail: "help@stphilip.org",
        supportPhone: "+251 911 234 567",
        supportTelegram: "stphilip_help",
        lateMediaTelegram: "stphilip_late",
      },
    });
  });

  it("refuses an email that doesn't look like one", () => {
    expect(cleanContacts(contacts({ supportEmail: "help at stphilip" }))).toEqual({
      ok: false,
      error: "Enter a valid support email address.",
    });
  });

  it("refuses phone numbers with anything but digits, spaces and +", () => {
    for (const phone of ["0911-234-567", "call me", "+ +"]) {
      expect(cleanContacts(contacts({ supportPhone: phone }))).toMatchObject({ ok: false, error: expect.stringMatching(/only digits, spaces/) });
    }
  });

  it("checks Telegram usernames: 5–32 letters, digits or underscores", () => {
    expect(cleanTelegram("@abcd", "Support Telegram")).toEqual({
      ok: false,
      error: "Support Telegram: Telegram usernames are 5–32 letters, digits or underscores.",
    });
    expect(cleanTelegram("a".repeat(33), "X")).toMatchObject({ ok: false });
    expect(cleanTelegram("st.philip", "X")).toMatchObject({ ok: false });
    expect(cleanTelegram("@abcde", "X")).toEqual({ ok: true, value: "abcde" });
    expect(cleanContacts(contacts({ lateMediaTelegram: "bad name" }))).toMatchObject({ ok: false, error: expect.stringMatching(/^Late-work Telegram/) });
  });
});
