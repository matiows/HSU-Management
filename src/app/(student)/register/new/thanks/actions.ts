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
  return cancelNewFormByToken(token, undefined, seenTermCourseId);
}
