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
import { requireStaff } from "@/lib/staff-session";
import {
  closeTermNow,
  createTerm,
  deleteTerm,
  openTermNow,
  setTermWindow,
  updateTerm,
  type Overlap,
  type TermInput,
  type WindowInput,
} from "@/lib/terms";

export type FormState =
  | {
      error?: string;
      message?: string;
      /** Other terms open at the same time; the form offers to save anyway. */
      overlaps?: Overlap[];
      values?: Record<string, string>;
      courseIds?: string[];
      /** What the Admin picked in the schedule form, shown again after a refusal or warning. */
      window?: WindowInput;
    }
  | undefined;

async function requireAdmin() {
  const staff = await requireStaff();
  return canAccess(staff.role, "termsCourses") ? staff : null;
}

const text = (formData: FormData, name: string) => String(formData.get(name) ?? "");

function refresh() {
  revalidatePath("/terms-courses", "layout");
}

// ---------- Terms ----------

function readTerm(formData: FormData): TermInput {
  return {
    label: text(formData, "label"),
    startsOn: text(formData, "startsOn"),
    endsOn: text(formData, "endsOn"),
    fee: text(formData, "fee"),
    courseIds: formData.getAll("courseIds").map(String),
  };
}

function termValues(input: TermInput) {
  const { courseIds, ...values } = input;
  return { values, courseIds };
}

export async function createTermAction(_state: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: NO_ACCESS };
  const input = readTerm(formData);
  const result = await createTerm(actor.id, input);
  if (!result.ok) return { error: result.error, ...termValues(input) };
  refresh();
  redirect(`/terms-courses/terms/${result.value.termId}?done=created`);
}

export async function updateTermAction(termId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: NO_ACCESS };
  const input = readTerm(formData);
  const result = await updateTerm(actor.id, termId, input);
  if (!result.ok) return { error: result.error, ...termValues(input) };
  refresh();
  return { message: "Changes saved." };
}

export async function deleteTermAction(termId: string): Promise<FormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: NO_ACCESS };
  const result = await deleteTerm(actor.id, termId);
  if (!result.ok) return { error: result.error };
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
  const time = (prefix: "opens" | "closes") => ({
    date: text(formData, `${prefix}Date`),
    hour: text(formData, `${prefix}Hour`),
    minute: text(formData, `${prefix}Minute`),
    period: text(formData, `${prefix}Period`),
  });
  const input: WindowInput = { opens: time("opens"), closes: time("closes") };
  const result = await setTermWindow(actor.id, termId, input, formData.get("confirmed") === "1");
  if (!result.ok) return { error: result.error, window: input };
  if (!result.value.saved) return { overlaps: result.value.overlaps, window: input };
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
