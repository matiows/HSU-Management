"use server";

import { cancelNewFormByToken, editNewFormByToken } from "@/lib/new-student";

export async function editThanksAction(input: {
  token: string;
  firstName: string;
  middleName: string;
  lastName: string;
  phone: string;
  email: string;
  termId: string;
  seenTermCourseId: string;
}) {
  return editNewFormByToken(input.token, input);
}

export async function cancelThanksAction(token: string, seenTermCourseId: string) {
  const result = await cancelNewFormByToken(token, undefined, seenTermCourseId);
  // Never `deletedStudent`: somebody who stays on file may have a scholarship.
  return result.ok ? { ok: true as const } : result;
}
