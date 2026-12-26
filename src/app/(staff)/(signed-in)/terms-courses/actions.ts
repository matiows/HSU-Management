"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Direction } from "@/lib/admin-actor";
import { NO_ACCESS } from "@/lib/auth-messages";
import { createCourse, moveCourse, setCourseActive, updateCourse } from "@/lib/courses";
import { canAccess } from "@/lib/permissions";
import {
  createBankAccount,
  moveBankAccount,
  setBankAccountActive,
  updateBankAccount,
  updateContacts,
  updatePaymentNote,
} from "@/lib/settings";
import type { Overlap, SaveQuestion } from "@/lib/save-question-rules";
import { requireStaff } from "@/lib/staff-session";
import {
  closeTermNow,
  createTerms,
  deleteTerm,
  openTermNow,
  setTermWindow,
  updateTerm,
  type Confirmed,
  type WindowInput,
} from "@/lib/terms";
import type { TermRowInput } from "@/lib/term-rules";

export type FormState =
  | {
      error?: string;
      message?: string;
      /** Open now: other terms open at the same time; the form offers to open anyway. */
      overlaps?: Overlap[];
      /** What saving would do to registration; nothing is saved until the Admin confirms it. */
      question?: SaveQuestion;
      values?: Record<string, string>;
      /** What the Admin entered for a term, shown again after a refusal or a question. */
      term?: TermRowInput;
      /** What the Admin picked in the schedule form, shown again after a refusal or warning. */
      window?: WindowInput;
    }
  | undefined;

/** A term on the New term page, with its message after a refusal. */
export type NewTermRow = TermRowInput & { problem: string | null };
/** `rows`: what the Admin entered, shown again after a refusal or a question. */
export type NewTermsState = { error?: string; question?: SaveQuestion; rows?: NewTermRow[] } | undefined;

async function requireAdmin() {
  const staff = await requireStaff();
  return canAccess(staff.role, "termsCourses") ? staff : null;
}

const text = (formData: FormData, name: string) => String(formData.get(name) ?? "");

/** The question the Admin confirmed (`ConfirmButton`), or false for a first try. */
const confirmedIn = (formData: FormData): Confirmed => text(formData, "confirmed") || false;

function refresh() {
  revalidatePath("/terms-courses", "layout");
}

// ---------- Terms ----------

/** `prefix` tells the terms on the New term page apart: "0.", "1.", … */
function readTerm(formData: FormData, prefix = ""): TermRowInput {
  return {
    academicYear: text(formData, `${prefix}academicYear`),
    term: text(formData, `${prefix}term`),
    startsOn: text(formData, `${prefix}startsOn`),
    endsOn: text(formData, `${prefix}endsOn`),
    fee: text(formData, `${prefix}fee`),
    courseIds: formData.getAll(`${prefix}courseIds`).map(String),
  };
}

/** Saves every term on the page, or none. One term opens its own page, several go back to the list. */
export async function createTermsAction(formData: FormData): Promise<NewTermsState> {
  const actor = await requireAdmin();
  if (!actor) return { error: NO_ACCESS };
  const rows: TermRowInput[] = [];
  while (formData.has(`${rows.length}.academicYear`)) rows.push(readTerm(formData, `${rows.length}.`));
  const result = await createTerms(actor.id, rows, confirmedIn(formData));
  if (!result.ok) {
    return { error: result.error, rows: rows.map((row, index) => ({ ...row, problem: result.problems?.[index] ?? null })) };
  }
  if (!result.value.saved) return { question: result.value.question, rows: rows.map((row) => ({ ...row, problem: null })) };
  refresh();
  const { termIds } = result.value;
  redirect(termIds.length === 1 ? `/terms-courses/terms/${termIds[0]}?done=created` : `/terms-courses?done=created-${termIds.length}`);
}

export async function updateTermAction(termId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: NO_ACCESS };
  const term = readTerm(formData);
  const result = await updateTerm(actor.id, termId, term, confirmedIn(formData));
  if (!result.ok) return { error: result.error, term };
  if (!result.value.saved) return { question: result.value.question, term };
  refresh();
  return { message: "Changes saved." };
}

export async function deleteTermAction(termId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: NO_ACCESS };
  const result = await deleteTerm(actor.id, termId, confirmedIn(formData));
  if (!result.ok) return { error: result.error };
  if (!result.value.saved) return { question: result.value.question };
  refresh();
  redirect("/terms-courses?done=deleted");
}

export async function openNowAction(termId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: NO_ACCESS };
  const result = await openTermNow(actor.id, termId, formData.get("confirmed") === "1");
  if (!result.ok) return { error: result.error };
  if (!result.value.saved) return { overlaps: result.value.overlaps };
  refresh();
  return { message: "Registration is open." };
}

export async function closeNowAction(termId: string): Promise<FormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: NO_ACCESS };
  const result = await closeTermNow(actor.id, termId);
  if (!result.ok) return { error: result.error };
  refresh();
  return { message: "Registration is closed." };
}

export async function scheduleAction(termId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: NO_ACCESS };
  const time = (prefix: string) => ({
    date: text(formData, `${prefix}Date`),
    hour: text(formData, `${prefix}Hour`),
    minute: text(formData, `${prefix}Minute`),
    period: text(formData, `${prefix}Period`),
  });
  const input: WindowInput = {
    automatic: formData.get("automatic") === "1",
    opens: { new: time("newOpens"), existing: time("existingOpens") },
    closes: time("closes"),
  };
  const result = await setTermWindow(actor.id, termId, input, confirmedIn(formData));
  if (!result.ok) return { error: result.error, window: input };
  if (!result.value.saved) return { question: result.value.question, window: input };
  refresh();
  return { message: "Schedule saved." };
}

// ---------- Courses ----------

function readCourse(formData: FormData) {
  return { code: text(formData, "code"), nameAm: text(formData, "nameAm"), nameEn: text(formData, "nameEn") };
}

export async function createCourseAction(_state: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: NO_ACCESS };
  const input = readCourse(formData);
  const result = await createCourse(actor.id, input);
  if (!result.ok) return { error: result.error, values: input };
  refresh();
  return { message: "Course added." };
}

export async function updateCourseAction(courseId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: NO_ACCESS };
  const input = readCourse(formData);
  const result = await updateCourse(actor.id, courseId, input);
  if (!result.ok) return { error: result.error, values: input };
  refresh();
  return { message: "Changes saved." };
}

export async function moveCourseAction(courseId: string, direction: Direction): Promise<FormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: NO_ACCESS };
  const result = await moveCourse(actor.id, courseId, direction);
  if (!result.ok) return { error: result.error };
  refresh();
  return { message: direction === "up" ? "Moved up." : "Moved down." };
}

export async function courseActiveAction(courseId: string, active: boolean): Promise<FormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: NO_ACCESS };
  const result = await setCourseActive(actor.id, courseId, active);
  if (!result.ok) return { error: result.error };
  refresh();
  return { message: active ? "Course brought back." : "Course retired." };
}

// ---------- Payment ----------

function readBank(formData: FormData) {
  return {
    bankName: text(formData, "bankName"),
    accountName: text(formData, "accountName"),
    accountNumber: text(formData, "accountNumber"),
  };
}

export async function createBankAction(_state: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: NO_ACCESS };
  const input = readBank(formData);
  const result = await createBankAccount(actor.id, input);
  if (!result.ok) return { error: result.error, values: input };
  refresh();
  return { message: "Bank account added." };
}

export async function updateBankAction(bankAccountId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: NO_ACCESS };
  const input = readBank(formData);
  const result = await updateBankAccount(actor.id, bankAccountId, input);
  if (!result.ok) return { error: result.error, values: input };
  refresh();
  return { message: "Changes saved." };
}

export async function moveBankAction(bankAccountId: string, direction: Direction): Promise<FormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: NO_ACCESS };
  const result = await moveBankAccount(actor.id, bankAccountId, direction);
  if (!result.ok) return { error: result.error };
  refresh();
  return { message: direction === "up" ? "Moved up." : "Moved down." };
}

export async function bankActiveAction(bankAccountId: string, active: boolean): Promise<FormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: NO_ACCESS };
  const result = await setBankAccountActive(actor.id, bankAccountId, active);
  if (!result.ok) return { error: result.error };
  refresh();
  return { message: active ? "Bank account turned on." : "Bank account turned off." };
}

export async function paymentNoteAction(_state: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: NO_ACCESS };
  const input = { paymentNoteAm: text(formData, "paymentNoteAm"), paymentNoteEn: text(formData, "paymentNoteEn") };
  const result = await updatePaymentNote(actor.id, input);
  if (!result.ok) return { error: result.error, values: input };
  refresh();
  return { message: "Note saved." };
}

// ---------- Contacts ----------

export async function contactsAction(_state: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: NO_ACCESS };
  const input = {
    supportEmail: text(formData, "supportEmail"),
    supportPhone: text(formData, "supportPhone"),
    supportTelegram: text(formData, "supportTelegram"),
    lateMediaTelegram: text(formData, "lateMediaTelegram"),
  };
  const result = await updateContacts(actor.id, input);
  if (!result.ok) return { error: result.error, values: input };
  refresh();
  return { message: "Contacts saved." };
}
