"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { NO_ACCESS } from "@/lib/auth-messages";
import { changeCourse, type ChangeInput } from "@/lib/course-change";
import { canAccess, canChangeCourse, canEditStudentProfile, canResolveScholarshipClaim } from "@/lib/permissions";
import { sendPaymentLink } from "@/lib/payment-link";
import { givenText } from "@/lib/scholarship-give-rules";
import { giveScholarship, type GiveInput } from "@/lib/scholarship-giving";
import { seenFromBrowser } from "@/lib/scholarship-review-rules";
import { endScholarship, type EndScholarshipInput } from "@/lib/scholarship-undo";
import { ENDED_TEXT } from "@/lib/scholarship-undo-rules";
import { requireStaff } from "@/lib/staff-session";
import {
  addPastHistory,
  batchSetRegistrationResults,
  deleteStaffHistory,
  listStudentChangeHistory,
  resolveResultConflict,
  resolveScholarshipClaim,
  saveStudentResults,
  setStudentStatus,
  updateStudentProfile,
  type StudentChangeEntry,
} from "@/lib/students";
import { PROFILE_FIELDS, type DuplicateContact, type ProfileInput } from "@/lib/student-profile-rules";

export type FormState =
  | {
      error?: string;
      message?: string;
      values?: Record<string, string>;
      duplicates?: DuplicateContact[];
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

/** Changes the course or term of a registration, on what the popup said (`ChangeInput`). */
export async function changeCourseAction(registrationId: string, { termCourseId, amountDue, seen }: ChangeInput): Promise<FormState> {
  const staff = await requireStaff();
  if (!canChangeCourse(staff.role)) return { error: NO_ACCESS };
  const result = await changeCourse(staff.id, String(registrationId), {
    termCourseId: String(termCourseId),
    amountDue: Number(amountDue),
    seen: {
      termCourseId: String(seen.termCourseId),
      enrolled: Boolean(seen.enrolled),
      paid: Boolean(seen.paid),
      covered: Boolean(seen.covered),
      amountDue: Number(seen.amountDue),
    },
  });
  // Also when refused: the registration isn't as the page showed it.
  for (const section of ["/students", "/payments", "/enrollment", "/scholarships"]) revalidatePath(section, "layout");
  if (!result.ok) return { error: result.error };
  const { courseNameEn, termLabel, tickRemoved } = result.value;
  const enrolled = tickRemoved ? " The student is in “Not enrolled” again. Take them out of the old course on HSU." : "";
  return { message: `Changed to ${courseNameEn} · ${termLabel}.${enrolled}` };
}

/** Course history → Save results: `registrationId`, `termCourseId` and `result`, once per changed row. */
export async function saveResultsAction(studentId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireResultsEditor();
  if (!actor) return { error: NO_ACCESS };
  const results = formData.getAll("result").map(String);
  const termCourseIds = formData.getAll("termCourseId").map(String);
  const changes = formData.getAll("registrationId").map((id, index) => ({
    registrationId: String(id),
    termCourseId: termCourseIds[index], // not sent by a page from before this check
    result: results[index] ?? "",
  }));
  const result = await saveStudentResults(actor.id, studentId, changes);
  if (!result.ok) return { error: result.error };
  refreshStudent(studentId);
  const { saved } = result.value;
  return { message: `${saved} result${saved === 1 ? "" : "s"} saved.` };
}

export async function resolveConflictAction(studentId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireResultsEditor();
  if (!actor) return { error: NO_ACCESS };
  const flagId = text(formData, "flagId");
  const note = text(formData, "resolveNote");
  const result = await resolveResultConflict(actor.id, flagId, note);
  if (!result.ok) return { error: result.error, values: { resolveNote: note } };
  refreshStudent(studentId);
  return { message: "Result conflict marked as checked." };
}

export async function resolveScholarshipClaimAction(
  studentId: string,
  _state: FormState,
  formData: FormData,
): Promise<FormState> {
  const staff = await requireStaff();
  if (!canResolveScholarshipClaim(staff.role)) return { error: NO_ACCESS };
  const flagId = text(formData, "flagId");
  const note = text(formData, "resolveNote");
  const result = await resolveScholarshipClaim(staff.id, flagId, note);
  if (!result.ok) return { error: result.error, values: { resolveNote: note } };
  refreshStudent(studentId);
  return { message: "Scholarship claim marked as checked." };
}

/** Answers a scholarship claim with a payment link, then opens the page with the message to send (`?message=`). */
export async function sendPaymentLinkAction(studentId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const staff = await requireStaff();
  if (!canResolveScholarshipClaim(staff.role)) return { error: NO_ACCESS };
  const result = await sendPaymentLink(staff.id, text(formData, "flagId"));
  // Also when refused: the claim changed since the page was opened.
  refreshStudent(studentId);
  if (!result.ok) return { error: result.error };
  redirect(`/students/${studentId}?message=${result.value.registrationId}`);
}

/** Gives a scholarship, or covers a course with the one they have, on what the popup said. The page then opens its message. */
export async function giveScholarshipAction({ studentId, note, course }: GiveInput): Promise<{ error?: string; message?: string }> {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "scholarshipReview")) return { error: NO_ACCESS };
  const result = await giveScholarship(staff.id, {
    studentId: String(studentId),
    note: String(note),
    course:
      "registrationId" in course
        ? {
            registrationId: String(course.registrationId),
            seen: seenFromBrowser(course.seen),
            claimId: course.claimId === null ? null : String(course.claimId),
          }
        : { courseId: String(course.courseId) },
  });
  // Also when refused: things aren't as the page showed them.
  for (const section of ["/students", "/payments", "/enrollment", "/scholarships"]) revalidatePath(section, "layout");
  if (!result.ok) return { error: result.error };
  return { message: givenText(result.value.courseNameEn, result.value.registrationId !== null) };
}

/** Ends the scholarship the popup was about. */
export async function endScholarshipAction(
  studentId: string,
  { reason, firstId }: EndScholarshipInput,
): Promise<{ error?: string; message?: string }> {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "scholarshipReview")) return { error: NO_ACCESS };
  const result = await endScholarship(staff.id, String(studentId), { reason: String(reason), firstId: String(firstId) });
  // Also when refused: things aren't as the page showed them.
  for (const section of ["/students", "/payments", "/enrollment", "/scholarships"]) revalidatePath(section, "layout");
  return result.ok ? { message: ENDED_TEXT } : { error: result.error };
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

export async function updateProfileAction(studentId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const staff = await requireStaff();
  if (!canEditStudentProfile(staff.role)) return { error: NO_ACCESS };
  const input = Object.fromEntries(PROFILE_FIELDS.map((field) => [field, text(formData, field)])) as ProfileInput;
  const result = await updateStudentProfile(staff.id, studentId, input, formData.get("confirmDuplicate") === "1");
  if (!result.ok) return { error: result.error, values: input };
  if (!result.value.saved) return { duplicates: result.value.duplicates, values: input };
  refreshStudent(studentId);
  return { message: "Profile saved.", values: input };
}

export async function addHistoryAction(studentId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireResultsEditor();
  if (!actor) return { error: NO_ACCESS };
  const values = { termId: text(formData, "termId"), courseId: text(formData, "courseId"), result: text(formData, "result") };
  const result = await addPastHistory(actor.id, studentId, values);
  if (!result.ok) return { error: result.error, values };
  refreshStudent(studentId);
  return {
    message: result.value.termCourseAdded
      ? "History added. The course was added to that term."
      : "History added.",
  };
}

export async function deleteHistoryAction(studentId: string, _state: FormState, formData: FormData): Promise<FormState> {
  const actor = await requireResultsEditor();
  if (!actor) return { error: NO_ACCESS };
  const result = await deleteStaffHistory(actor.id, text(formData, "registrationId"));
  if (!result.ok) return { error: result.error };
  refreshStudent(studentId);
  return { message: "History row deleted." };
}

export async function loadMoreChangeHistoryAction(
  studentId: string,
  page: number,
): Promise<{ ok: true; entries: StudentChangeEntry[]; hasMore: boolean } | { ok: false; error: string }> {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "studentDirectory")) return { ok: false, error: NO_ACCESS };
  const result = await listStudentChangeHistory(studentId, page);
  return { ok: true, entries: result.entries, hasMore: result.hasMore };
}
