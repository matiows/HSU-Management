import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { readAtOnce } from "@/lib/db";
import { submitExistingStudentForm } from "@/lib/existing-student";
import { submitNewStudentForm } from "@/lib/new-student";
import { sendPaymentLink } from "@/lib/payment-link";
import { submitPaymentReceipt } from "@/lib/payment-page";
import { declineReceipt } from "@/lib/payments";
import { lockRegistration } from "@/lib/registration-submit";
import { storageBucket } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase";
import { NOW, addHistory, createStudent, createTermWith, receipt, type Courses, type Upload } from "./existing-helpers";
import { createStaff, db } from "./helpers";

/** Students registered through the real forms, with real files in local Storage (Slice 7 ticket 05). */

let at = NOW;
/** One second per step, so receipt names (Addis timestamp) stay unique and rows have an order. */
export const nextNow = () => (at = new Date(at.getTime() + 1000));

export const answers = {
  situation: "employed" as const,
  canPay: "no" as const,
  needReason: "Need help with the fee.",
  courseHelp: "Want to study carefully.",
  other: "Nothing else.",
};

export type Term = Awaited<ReturnType<typeof createTermWith>>;
export type Place = { term: Term; courses: Courses };
/** `applied`: "Consider me for a scholarship". `claims`: "I already have a scholarship" (Existing form). `upload`: which file. */
export type Ticks = { applied?: boolean; claims?: boolean; withReceipt?: boolean; upload?: Upload };

export const load = (id: string) =>
  readAtOnce((tx) =>
    tx.registration.findUnique({
      where: { id },
      include: {
        payments: { include: { receiptFile: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
        flags: { orderBy: { createdAt: "asc" } },
        messages: { orderBy: { createdAt: "asc" } },
        scholarshipApplications: true,
      },
    }),
  );

/** 12 characters: local Storage keeps the files of earlier runs, and with 8 a new student once had the name of an old one. */
const unique = () => randomUUID().slice(-12);

export async function newForm({ term }: Place, { applied = false, withReceipt = true, upload }: Ticks = {}) {
  const firstName = `Mulu${unique()}`;
  const basic = {
    firstName,
    middleName: "Bekele",
    lastName: "Ayele",
    phone: `09${Math.floor(10_000_000 + Math.random() * 89_999_999)}`,
    email: `${firstName}@example.com`,
  };
  const result = await submitNewStudentForm(
    { ...basic, termId: term.id, wantsScholarship: applied, scholarshipAnswers: applied ? answers : null, ...(withReceipt ? await receipt(upload) : {}) },
    nextNow(),
  );
  if (!result.ok) throw new Error(result.error);
  return made(result.value, basic);
}

/** Registers a student for a course. Without `studentId`: a new one, who passed Bible Study, for the next course. */
export async function existingForm(
  { term, courses }: Place,
  { applied = false, claims = false, withReceipt = true, upload }: Ticks = {},
  studentId?: string,
  courseId = courses.science.id,
) {
  const basic = { firstName: `Sara${unique()}`, middleName: "Tadesse", lastName: "Wolde", phone: "0911223344", email: "sara@example.com" };
  let id = studentId;
  if (!id) {
    id = (await createStudent(basic)).id;
    await addHistory(id, courses.bible.id, "PASSED", "2026-01-01");
  }
  const result = await submitExistingStudentForm(
    {
      studentId: id,
      termId: term.id,
      courseId,
      considerMe: applied,
      hasScholarship: claims,
      bankAccountId: null,
      scholarshipAnswers: applied ? answers : null,
      feedback: null,
      ...(withReceipt ? await receipt(upload) : {}),
    },
    nextNow(),
  );
  if (!result.ok) throw new Error(`${result.code} ${result.error}`);
  return made(result.value, basic);
}

type Basic = { firstName: string; middleName: string; lastName: string; phone: string; email: string };

async function made({ registrationId, editToken }: { registrationId: string; editToken: string }, basic: Basic) {
  const registration = (await load(registrationId))!;
  return { registrationId, editToken, basic, studentId: registration.studentId, termCourseId: registration.termCourseId };
}
export type Made = Awaited<ReturnType<typeof newForm>>;

export const forms = { new: newForm, existing: existingForm };
export const FORMS = ["new", "existing"] as const;

export const UNREADABLE = { reason: "unreadable", ownWords: "" };

/** Declines the receipt that waits. */
export async function decline(registrationId: string, reason = UNREADABLE, now = nextNow()) {
  const staff = await createStaff("ASSISTANT");
  const registration = (await load(registrationId))!;
  const waiting = registration.payments.find((payment) => payment.status === "PENDING")!;
  const result = await declineReceipt(staff.id, waiting.id, registration.amountDue, reason, now);
  if (!result.ok) throw new Error(result.error);
  return waiting.id;
}

/** A student whose receipt was declined, with their payment link. */
export async function declined(place: Place, form: (typeof FORMS)[number] = "existing", ticks: Ticks = {}) {
  const student = await forms[form](place, ticks);
  await decline(student.registrationId);
  return { ...student, paymentToken: await tokenOf(student.registrationId) };
}

/** "I already have a scholarship" without a receipt, none found: the payment link was sent. */
export async function linkSent(place: Place) {
  const student = await existingForm(place, { claims: true, withReceipt: false });
  const { flags } = (await load(student.registrationId))!;
  const result = await sendPaymentLink((await createStaff("ADMIN")).id, flags[0].id, nextNow());
  if (!result.ok) throw new Error(result.error);
  return { ...student, paymentToken: await tokenOf(student.registrationId) };
}

const tokenOf = async (registrationId: string) => (await load(registrationId))!.paymentToken!;

export const sendReceipt = async (paymentToken: string, upload?: Upload) =>
  submitPaymentReceipt(paymentToken, await receipt(upload), nextNow());

/** Every receipt of this student that is really in Storage. */
export async function storedReceipts(firstName: string) {
  const bucket = createAdminClient().storage.from(storageBucket());
  const found: string[] = [];
  for (const { label } of await db.term.findMany({ select: { label: true } })) {
    for (const code of ["HMA-ETHM-501", "HMA-ETHM-502", "HMA-ETHM-503"]) {
      const folder = `HSU/${/^(\S+): (\w+) (\d+)/.exec(label)!.slice(1).join("_")}/${code}/receipt`;
      const { data } = await bucket.list(folder, { search: firstName });
      found.push(...(data ?? []).map((file) => `${folder}/${file.name}`));
    }
  }
  return found.sort();
}

/** Holds the registration while `action` has already started, runs `first`, then lets go. */
export async function meanwhile<T>(
  registrationId: string,
  action: () => Promise<T>,
  first: (tx: Prisma.TransactionClient) => Promise<unknown>,
): Promise<T> {
  let started: Promise<T> | undefined;
  await db.$transaction(async (tx) => {
    await lockRegistration(tx, registrationId);
    started = action();
    started.catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, 800));
    await first(tx);
  });
  return started!;
}
