import { fail, ok, type Result } from "@/lib/result";

const collapse = (text: string) => text.trim().replace(/\s+/g, " ");
const blankToNull = (text: string) => text || null;

// ---------- Bank accounts ----------

export type BankInput = { bankName: string; accountName: string; accountNumber: string };

export function cleanBank(input: BankInput): Result<BankInput> {
  const bankName = collapse(input.bankName);
  const accountName = collapse(input.accountName);
  const accountNumber = collapse(input.accountNumber);
  if (!bankName) return fail("Enter the bank name.");
  if (bankName.length > 100) return fail("Keep the bank name under 100 characters.");
  if (!accountName) return fail("Enter the account holder's name.");
  if (accountName.length > 100) return fail("Keep the account holder's name under 100 characters.");
  if (!accountNumber) return fail("Enter the account number.");
  if (accountNumber.length > 50) return fail("Keep the account number under 50 characters.");
  return ok({ bankName, accountName, accountNumber });
}

// ---------- "Why we charge" note ----------

export type PaymentNote = { paymentNoteAm: string | null; paymentNoteEn: string | null };

const MAX_NOTE = 1000;

export function cleanPaymentNote(input: { paymentNoteAm: string; paymentNoteEn: string }): Result<PaymentNote> {
  const am = input.paymentNoteAm.trim();
  const en = input.paymentNoteEn.trim();
  if (am.length > MAX_NOTE) return fail(`Keep the Amharic note under ${MAX_NOTE} characters.`);
  if (en.length > MAX_NOTE) return fail(`Keep the English note under ${MAX_NOTE} characters.`);
  return ok({ paymentNoteAm: blankToNull(am), paymentNoteEn: blankToNull(en) });
}

// ---------- Contacts ----------

export type Contacts = {
  supportEmail: string | null;
  supportPhone: string | null;
  supportTelegram: string | null;
  lateMediaTelegram: string | null;
};

export type ContactsInput = { [K in keyof Contacts]: string };

const TELEGRAM_SHAPE = /^[A-Za-z0-9_]{5,32}$/;

/** Telegram usernames are stored without "@" and shown with it. */
export function cleanTelegram(raw: string, what: string): Result<string | null> {
  const name = raw.trim().replace(/^@/, "");
  if (!name) return ok(null);
  if (!TELEGRAM_SHAPE.test(name)) return fail(`${what}: Telegram usernames are 5–32 letters, digits or underscores.`);
  return ok(name);
}

export function cleanContacts(input: ContactsInput): Result<Contacts> {
  const email = input.supportEmail.trim().toLowerCase();
  if (email && (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    return fail("Enter a valid support email address.");
  }
  const phone = collapse(input.supportPhone);
  if (phone && (phone.length > 30 || !/^[0-9+ ]+$/.test(phone) || !/\d/.test(phone))) {
    return fail('The support phone may contain only digits, spaces and "+".');
  }
  const supportTelegram = cleanTelegram(input.supportTelegram, "Support Telegram");
  if (!supportTelegram.ok) return supportTelegram;
  const lateMediaTelegram = cleanTelegram(input.lateMediaTelegram, "Late-work Telegram");
  if (!lateMediaTelegram.ok) return lateMediaTelegram;
  return ok({
    supportEmail: blankToNull(email),
    supportPhone: blankToNull(phone),
    supportTelegram: supportTelegram.value,
    lateMediaTelegram: lateMediaTelegram.value,
  });
}
