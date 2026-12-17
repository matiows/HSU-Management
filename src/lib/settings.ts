import type { BankAccount } from "@prisma/client";
import { type Direction, termsCoursesActor } from "@/lib/admin-actor";
import { auditedChange } from "@/lib/audit";
import { db } from "@/lib/db";
import { fail, ok, type Result } from "@/lib/result";
import {
  cleanBank,
  cleanContacts,
  cleanPaymentNote,
  type BankInput,
  type Contacts,
  type ContactsInput,
  type PaymentNote,
} from "@/lib/settings-rules";

const SETTINGS_ID = "global";

export type SiteSettings = PaymentNote & Contacts;

const EMPTY_SETTINGS: SiteSettings = {
  paymentNoteAm: null,
  paymentNoteEn: null,
  supportEmail: null,
  supportPhone: null,
  supportTelegram: null,
  lateMediaTelegram: null,
};

/** The one settings row; empty values until an Admin first saves. */
export async function getSettings(): Promise<SiteSettings> {
  const row = await db.settings.findUnique({ where: { id: SETTINGS_ID } });
  if (!row) return EMPTY_SETTINGS;
  const { paymentNoteAm, paymentNoteEn, supportEmail, supportPhone, supportTelegram, lateMediaTelegram } = row;
  return { paymentNoteAm, paymentNoteEn, supportEmail, supportPhone, supportTelegram, lateMediaTelegram };
}

async function saveSettings<K extends keyof SiteSettings>(
  actorId: string,
  action: string,
  values: Pick<SiteSettings, K>,
): Promise<Result> {
  const current = await getSettings();
  const keys = Object.keys(values) as K[];
  if (keys.every((key) => current[key] === values[key])) return ok(undefined);
  const before = Object.fromEntries(keys.map((key) => [key, current[key]]));

  await auditedChange({ staffUserId: actorId, action, entityType: "Settings", entityId: SETTINGS_ID }, async (tx) => {
    await tx.settings.upsert({
      where: { id: SETTINGS_ID },
      update: values,
      create: { id: SETTINGS_ID, ...values },
    });
    return { before, after: values, result: undefined };
  });
  return ok(undefined);
}

export async function updatePaymentNote(
  actorId: string,
  input: { paymentNoteAm: string; paymentNoteEn: string },
): Promise<Result> {
  const actor = await termsCoursesActor(actorId);
  if (!actor.ok) return actor;
  const clean = cleanPaymentNote(input);
  if (!clean.ok) return clean;
  return saveSettings(actor.value.id, "settings.payment_note", clean.value);
}

export async function updateContacts(actorId: string, input: ContactsInput): Promise<Result> {
  const actor = await termsCoursesActor(actorId);
  if (!actor.ok) return actor;
  const clean = cleanContacts(input);
  if (!clean.ok) return clean;
  return saveSettings(actor.value.id, "settings.contacts", clean.value);
}

// ---------- Bank accounts ----------

function bankSnapshot(bank: BankAccount) {
  return {
    bankName: bank.bankName,
    accountName: bank.accountName,
    accountNumber: bank.accountNumber,
    active: bank.active,
    sortOrder: bank.sortOrder,
  };
}

export function listBankAccounts() {
  return db.bankAccount.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }] });
}

/** Active banks for student forms (no staff role check). */
export function listActiveBankAccounts() {
  return db.bankAccount.findMany({
    where: { active: true },
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    select: { id: true, bankName: true, accountName: true, accountNumber: true },
  });
}

export async function createBankAccount(actorId: string, input: BankInput): Promise<Result<{ bankAccountId: string }>> {
  const actor = await termsCoursesActor(actorId);
  if (!actor.ok) return actor;
  const clean = cleanBank(input);
  if (!clean.ok) return clean;

  const bank = await auditedChange(
    { staffUserId: actor.value.id, action: "bank.create", entityType: "BankAccount" },
    async (tx) => {
      const last = await tx.bankAccount.aggregate({ _max: { sortOrder: true } });
      const created = await tx.bankAccount.create({
        data: { ...clean.value, sortOrder: (last._max.sortOrder ?? -1) + 1 },
      });
      return { before: null, after: bankSnapshot(created), result: created, entityId: created.id };
    },
  );
  return ok({ bankAccountId: bank.id });
}

export async function updateBankAccount(actorId: string, bankAccountId: string, input: BankInput): Promise<Result> {
  const actor = await termsCoursesActor(actorId);
  if (!actor.ok) return actor;
  const bank = await db.bankAccount.findUnique({ where: { id: bankAccountId } });
  if (!bank) return fail("That bank account doesn't exist.");
  const clean = cleanBank(input);
  if (!clean.ok) return clean;
  const { bankName, accountName, accountNumber } = clean.value;
  if (bankName === bank.bankName && accountName === bank.accountName && accountNumber === bank.accountNumber) {
    return ok(undefined);
  }

  await auditedChange(
    { staffUserId: actor.value.id, action: "bank.update", entityType: "BankAccount", entityId: bank.id },
    async (tx) => {
      const updated = await tx.bankAccount.update({ where: { id: bank.id }, data: clean.value });
      return { before: bankSnapshot(bank), after: bankSnapshot(updated), result: undefined };
    },
  );
  return ok(undefined);
}

/** Moves a bank account one place up or down, renumbering the list. */
export async function moveBankAccount(actorId: string, bankAccountId: string, direction: Direction): Promise<Result> {
  const actor = await termsCoursesActor(actorId);
  if (!actor.ok) return actor;
  const banks = await listBankAccounts();
  const from = banks.findIndex((bank) => bank.id === bankAccountId);
  if (from === -1) return fail("That bank account doesn't exist.");
  const to = direction === "up" ? from - 1 : from + 1;
  if (to < 0 || to >= banks.length) return ok(undefined);

  const order = [...banks];
  [order[from], order[to]] = [order[to], order[from]];
  await auditedChange(
    { staffUserId: actor.value.id, action: "bank.move", entityType: "BankAccount", entityId: bankAccountId },
    async (tx) => {
      for (const [index, bank] of order.entries()) {
        if (bank.sortOrder !== index) await tx.bankAccount.update({ where: { id: bank.id }, data: { sortOrder: index } });
      }
      return { before: { position: from + 1 }, after: { position: to + 1 }, result: undefined };
    },
  );
  return ok(undefined);
}

/** Turn a bank account off (hidden from students) or back on. */
export async function setBankAccountActive(actorId: string, bankAccountId: string, active: boolean): Promise<Result> {
  const actor = await termsCoursesActor(actorId);
  if (!actor.ok) return actor;
  const bank = await db.bankAccount.findUnique({ where: { id: bankAccountId } });
  if (!bank) return fail("That bank account doesn't exist.");
  if (bank.active === active) return ok(undefined);

  await auditedChange(
    {
      staffUserId: actor.value.id,
      action: active ? "bank.activate" : "bank.deactivate",
      entityType: "BankAccount",
      entityId: bank.id,
    },
    async (tx) => {
      const updated = await tx.bankAccount.update({ where: { id: bank.id }, data: { active } });
      return { before: bankSnapshot(bank), after: bankSnapshot(updated), result: undefined };
    },
  );
  return ok(undefined);
}
