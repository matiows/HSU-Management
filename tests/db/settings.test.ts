import { beforeEach, describe, expect, it } from "vitest";
import {
  createBankAccount,
  getSettings,
  listBankAccounts,
  moveBankAccount,
  setBankAccountActive,
  updateBankAccount,
  updateContacts,
  updatePaymentNote,
} from "@/lib/settings";
import { createStaff, db, resetDatabase } from "./helpers";

const bank = (bankName: string) => ({ bankName, accountName: "St. Philip College", accountNumber: "1000123456789" });
const noContacts = { supportEmail: "", supportPhone: "", supportTelegram: "", lateMediaTelegram: "" };

let adminId: string;

async function addBank(name: string) {
  const result = await createBankAccount(adminId, bank(name));
  if (!result.ok) throw new Error(result.error);
  return result.value.bankAccountId;
}

const bankNames = async () => (await listBankAccounts()).map((b) => b.bankName);

beforeEach(async () => {
  await resetDatabase();
  adminId = (await createStaff("ADMIN")).id;
});

describe("bank accounts", () => {
  it("adds accounts in order and edits them, recording each change", async () => {
    const cbe = await addBank("Commercial Bank of Ethiopia");
    await addBank("Awash Bank");
    expect(await bankNames()).toEqual(["Commercial Bank of Ethiopia", "Awash Bank"]);

    expect(await updateBankAccount(adminId, cbe, { ...bank("Commercial Bank of Ethiopia"), accountNumber: "1000999" })).toMatchObject({ ok: true });
    expect((await db.bankAccount.findUniqueOrThrow({ where: { id: cbe } })).accountNumber).toBe("1000999");
    const entries = await db.auditEntry.findMany({ where: { entityId: cbe }, orderBy: { createdAt: "asc" } });
    expect(entries.map((e) => e.action)).toEqual(["bank.create", "bank.update"]);
    expect(entries[1].before).toMatchObject({ accountNumber: "1000123456789" });
  });

  it("moves accounts up and down", async () => {
    await addBank("A");
    await addBank("B");
    const c = await addBank("C");
    await moveBankAccount(adminId, c, "up");
    expect(await bankNames()).toEqual(["A", "C", "B"]);
    await moveBankAccount(adminId, c, "up");
    await moveBankAccount(adminId, c, "up");
    expect(await bankNames()).toEqual(["C", "A", "B"]);
    expect(await db.auditEntry.count({ where: { action: "bank.move" } })).toBe(2);
  });

  it("turns an account off and on; nothing is deleted", async () => {
    const id = await addBank("A");
    await setBankAccountActive(adminId, id, false);
    expect((await db.bankAccount.findUniqueOrThrow({ where: { id } })).active).toBe(false);
    await setBankAccountActive(adminId, id, true);
    expect((await db.bankAccount.findUniqueOrThrow({ where: { id } })).active).toBe(true);
    const actions = (await db.auditEntry.findMany({ where: { entityId: id }, orderBy: { createdAt: "asc" } })).map((e) => e.action);
    expect(actions).toEqual(["bank.create", "bank.deactivate", "bank.activate"]);
  });

  it("only Admins and Super Admins can change bank accounts", async () => {
    const assistant = await createStaff("ASSISTANT");
    expect(await createBankAccount(assistant.id, bank("A"))).toMatchObject({ ok: false, error: expect.stringMatching(/Only Admins/) });
  });
});

describe("why-we-charge note and contacts", () => {
  it("starts empty when nothing has been saved", async () => {
    expect(await getSettings()).toEqual({
      paymentNoteAm: null,
      paymentNoteEn: null,
      supportEmail: null,
      supportPhone: null,
      supportTelegram: null,
      lateMediaTelegram: null,
    });
  });

  it("saves the note in both languages and records it", async () => {
    expect(await updatePaymentNote(adminId, { paymentNoteAm: "ክፍያው ለ…", paymentNoteEn: "The fee covers…" })).toMatchObject({ ok: true });
    expect(await getSettings()).toMatchObject({ paymentNoteAm: "ክፍያው ለ…", paymentNoteEn: "The fee covers…" });
    const entry = await db.auditEntry.findFirstOrThrow({ where: { action: "settings.payment_note" } });
    expect(entry).toMatchObject({ entityType: "Settings", entityId: "global", before: { paymentNoteAm: null } });
  });

  it("saves contacts, Telegram usernames without @, and blanks as empty", async () => {
    const result = await updateContacts(adminId, {
      supportEmail: "help@stphilip.org",
      supportPhone: "+251 911 234 567",
      supportTelegram: "@stphilip_help",
      lateMediaTelegram: "stphilip_late",
    });
    expect(result).toMatchObject({ ok: true });
    expect(await getSettings()).toMatchObject({ supportTelegram: "stphilip_help", lateMediaTelegram: "stphilip_late" });

    await updateContacts(adminId, noContacts);
    expect(await getSettings()).toMatchObject({ supportEmail: null, supportPhone: null, supportTelegram: null, lateMediaTelegram: null });
    expect(await db.auditEntry.count({ where: { action: "settings.contacts" } })).toBe(2);
  });

  it("saving the same values again records nothing; bad values are refused", async () => {
    await updateContacts(adminId, { ...noContacts, supportEmail: "help@stphilip.org" });
    await updateContacts(adminId, { ...noContacts, supportEmail: "help@stphilip.org" });
    expect(await db.auditEntry.count({ where: { action: "settings.contacts" } })).toBe(1);
    expect(await updateContacts(adminId, { ...noContacts, supportTelegram: "abc" })).toMatchObject({ ok: false });
  });

  it("only Admins and Super Admins can change them", async () => {
    const teacher = await createStaff("TEACHER");
    expect(await updateContacts(teacher.id, noContacts)).toMatchObject({ ok: false, error: expect.stringMatching(/Only Admins/) });
    expect(await updatePaymentNote(teacher.id, { paymentNoteAm: "", paymentNoteEn: "" })).toMatchObject({ ok: false });
  });
});
