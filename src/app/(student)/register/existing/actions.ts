"use server";

import { headers } from "next/headers";
import {
  getExistingPickState,
  searchExistingStudents,
  type ExistingPickState,
  type ExistingSearchOutcome,
} from "@/lib/existing-student";
import { clientAddressFrom } from "@/lib/search-limit";

/** Find-yourself search, limited per device / network. */
export async function searchExistingAction(query: string): Promise<ExistingSearchOutcome> {
  const address = clientAddressFrom(await headers());
  return searchExistingStudents(String(query ?? ""), address);
}

/** The student clicked their name: who they are, and whether they can register. */
export async function pickExistingAction(studentId: string): Promise<ExistingPickState> {
  return getExistingPickState(String(studentId ?? ""));
}
