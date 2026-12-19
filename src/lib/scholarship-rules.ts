import { fail, ok, type Result } from "@/lib/result";

export const SCHOLARSHIP_PARAGRAPH_MAX = 1000;
/** Show the character counter only in the last N characters of the limit. */
export const SCHOLARSHIP_COUNTER_NEAR = 100;

export const SITUATION_VALUES = [
  "employed",
  "self_employed",
  "studying_other",
  "not_employed",
  "other",
] as const;

export const CAN_PAY_VALUES = ["no", "part", "hardship"] as const;

export type SituationValue = (typeof SITUATION_VALUES)[number];
export type CanPayValue = (typeof CAN_PAY_VALUES)[number];

/** JSON keys stored on ScholarshipApplication.answers (ticket 08). */
export type ScholarshipAnswers = {
  situation: SituationValue;
  canPay: CanPayValue;
  needReason: string;
  courseHelp: string;
  other: string;
};

export type ScholarshipAnswersDraft = {
  situation: SituationValue | "";
  canPay: CanPayValue | "";
  needReason: string;
  courseHelp: string;
  other: string;
};

export const EMPTY_SCHOLARSHIP_ANSWERS: ScholarshipAnswersDraft = {
  situation: "",
  canPay: "",
  needReason: "",
  courseHelp: "",
  other: "",
};

export function scholarshipCounterVisible(length: number): boolean {
  return length >= SCHOLARSHIP_PARAGRAPH_MAX - SCHOLARSHIP_COUNTER_NEAR;
}

export function parseScholarshipAnswers(input: ScholarshipAnswersDraft): Result<ScholarshipAnswers> {
  if (!SITUATION_VALUES.includes(input.situation as SituationValue)) {
    return fail("SITUATION");
  }
  if (!CAN_PAY_VALUES.includes(input.canPay as CanPayValue)) {
    return fail("CAN_PAY");
  }
  const needReason = input.needReason.trim();
  const courseHelp = input.courseHelp.trim();
  const other = input.other.trim();
  if (!needReason) return fail("NEED_REASON");
  if (!courseHelp) return fail("COURSE_HELP");
  if (!other) return fail("OTHER");
  if (needReason.length > SCHOLARSHIP_PARAGRAPH_MAX) return fail("NEED_REASON_LONG");
  if (courseHelp.length > SCHOLARSHIP_PARAGRAPH_MAX) return fail("COURSE_HELP_LONG");
  if (other.length > SCHOLARSHIP_PARAGRAPH_MAX) return fail("OTHER_LONG");

  return ok({
    situation: input.situation as SituationValue,
    canPay: input.canPay as CanPayValue,
    needReason,
    courseHelp,
    other,
  });
}

/** Every question with a problem (same rules as `parseScholarshipAnswers`). */
export function scholarshipAnswerErrors(
  input: ScholarshipAnswersDraft,
): Partial<Record<keyof ScholarshipAnswersDraft, "missing" | "too_long">> {
  const errors: Partial<Record<keyof ScholarshipAnswersDraft, "missing" | "too_long">> = {};
  if (!SITUATION_VALUES.includes(input.situation as SituationValue)) errors.situation = "missing";
  if (!CAN_PAY_VALUES.includes(input.canPay as CanPayValue)) errors.canPay = "missing";
  for (const key of ["needReason", "courseHelp", "other"] as const) {
    const length = input[key].trim().length;
    if (length === 0) errors[key] = "missing";
    else if (length > SCHOLARSHIP_PARAGRAPH_MAX) errors[key] = "too_long";
  }
  return errors;
}
