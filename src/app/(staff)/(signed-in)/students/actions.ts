"use server";

import { revalidatePath } from "next/cache";
import { NO_ACCESS } from "@/lib/auth-messages";
import { canAccess } from "@/lib/permissions";
import { requireStaff } from "@/lib/staff-session";
import {
  batchSetRegistrationResults,
  resolveResultConflict,
  setRegistrationResult,
  setStudentStatus,
} from "@/lib/students";

export type FormState =
  | {
      error?: string;
      message?: string;
      values?: Record<string, string>;
      updated?: number;
      skipped?: number;
    }
  | undefined;

const text = (formData: FormData, name: string) => String(formData.get(name) ?? "");

function refreshStudent(studentId: string) {
  revalidatePath(`/students/${studentId}`);
  revalidatePath("/students");
}

async function requireResultsEditor() {
  const staff = await requireStaff();
  return canAccess(staff.role, "resultsStatus") ? staff : null;
}

export async function setStatusAction(
  studentId: string,
  _state: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await requireResultsEditor();
  if (!actor) return { error: NO_ACCESS };
  const status = text(formData, "status");
  const result = await setStudentStatus(actor.id, studentId, status);
  if (!result.ok) return { error: result.error, values: { status } };
  refreshStudent(studentId);
  return { message: "Status updated." };
}

export async function setResultAction(studentId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireResultsEditor();
  if (!actor) return { error: NO_ACCESS };
  const registrationId = text(formData, "registrationId");
  const resultValue = text(formData, "result");
  const result = await setRegistrationResult(actor.id, registrationId, resultValue);
  if (!result.ok) return { error: result.error, values: { result: resultValue } };
  refreshStudent(studentId);
  return { message: "Result updated." };
}

export async function resolveConflictAction(studentId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireResultsEditor();
  if (!actor) return { error: NO_ACCESS };
  const flagId = text(formData, "flagId");
  const note = text(formData, "resolveNote");
  const result = await resolveResultConflict(actor.id, flagId, note);
  if (!result.ok) return { error: result.error, values: { resolveNote: note } };
  refreshStudent(studentId);
  return { message: "Conflict resolved." };
}

export async function batchSetResultsAction(_state: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireResultsEditor();
  if (!actor) return { error: NO_ACCESS };
  const courseId = text(formData, "courseId");
  const termId = text(formData, "termId");
  const resultValue = text(formData, "result");
  const studentIds = formData.getAll("studentIds").map(String);
  const result = await batchSetRegistrationResults(actor.id, {
    courseId,
    termId,
    studentIds,
    result: resultValue,
  });
  if (!result.ok) {
    return { error: result.error, values: { courseId, termId, result: resultValue } };
  }
  revalidatePath("/students");
  const { updated, skipped } = result.value;
  const message =
    skipped === 0
      ? `Updated ${updated} student${updated === 1 ? "" : "s"}.`
      : `Updated ${updated}, skipped ${skipped} without a matching registration.`;
  return { message, updated, skipped };
}
