import "server-only";
import type { Prisma } from "@prisma/client";
import { en } from "@/i18n/en";
import type { ScholarshipAnswers } from "@/lib/scholarship-rules";

/**
 * A student's private scholarship answers, for Admins and Super Admins only (Slice 8). On the server
 * only, so no script of any page can hold them; `getApplication` in `scholarships.ts` checks the role.
 */

const { situation, situationOptions, canPay, canPayOptions, needReason, courseHelp, other } = en.newForm.scholarshipStep;

const QUESTIONS: { key: keyof ScholarshipAnswers; question: string; options?: Record<string, string> }[] = [
  { key: "situation", question: situation, options: situationOptions },
  { key: "canPay", question: canPay, options: canPayOptions },
  { key: "needReason", question: needReason },
  { key: "courseHelp", question: courseHelp },
  { key: "other", question: other },
];

export type AnswerRow = { question: string; answer: string };

/** Every question with its answer, in the order of the form. The questions in English, as staff read everything. */
export function answerRows(stored: Prisma.JsonValue): AnswerRow[] {
  const answers = stored && typeof stored === "object" ? (stored as Record<string, unknown>) : {};
  return QUESTIONS.map(({ key, question, options }) => {
    const written = answers[key];
    const known = typeof written === "string" && (!options || Object.hasOwn(options, written)) ? written.trim() : "";
    return { question, answer: (options && known ? options[known] : known) || "No answer" };
  });
}
