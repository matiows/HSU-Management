"use server";

import { revalidatePath } from "next/cache";
import { NO_ACCESS } from "@/lib/auth-messages";
import { markEnrolled, markNotEnrolled } from "@/lib/enrollment";
import { pickedStudents, type PickedStudent } from "@/lib/enrollment-rules";
import { canMarkEnrolled } from "@/lib/permissions";
import { requireStaff } from "@/lib/staff-session";

export type MarkResult = { error: string } | { marked: number };

async function changeMarks(change: typeof markEnrolled | typeof markNotEnrolled, picked: PickedStudent[]): Promise<MarkResult> {
  const staff = await requireStaff();
  if (!canMarkEnrolled(staff.role)) return { error: NO_ACCESS };
  const result = await change(staff.id, pickedStudents(picked));
  // Also when refused: something changed since the page was opened.
  revalidatePath("/enrollment", "layout");
  revalidatePath("/students", "layout");
  return result.ok ? { marked: result.value.studentIds.length } : { error: result.error };
}

export async function markEnrolledAction(picked: PickedStudent[]): Promise<MarkResult> {
  return changeMarks(markEnrolled, picked);
}

export async function markNotEnrolledAction(picked: PickedStudent[]): Promise<MarkResult> {
  return changeMarks(markNotEnrolled, picked);
}
