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
}) {
  return editNewFormByToken(input.token, input);
}

export async function cancelThanksAction(token: string) {
  return cancelNewFormByToken(token);
}
