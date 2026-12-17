import { describe, expect, it } from "vitest";
import {
  EMPTY_SCHOLARSHIP_ANSWERS,
  SCHOLARSHIP_PARAGRAPH_MAX,
  parseScholarshipAnswers,
  scholarshipCounterVisible,
} from "@/lib/scholarship-rules";

const valid = {
  situation: "employed" as const,
  canPay: "no" as const,
  needReason: "Need help with the fee.",
  courseHelp: "I want to study Scripture carefully.",
  other: "Nothing else.",
};

describe("parseScholarshipAnswers", () => {
  it("accepts complete answers with the submit keys", () => {
    expect(parseScholarshipAnswers(valid)).toEqual({
      ok: true,
      value: valid,
    });
  });

  it("requires every field when step 3 is shown", () => {
    expect(parseScholarshipAnswers({ ...EMPTY_SCHOLARSHIP_ANSWERS })).toMatchObject({
      ok: false,
      error: "SITUATION",
    });
    expect(parseScholarshipAnswers({ ...valid, canPay: "" })).toMatchObject({ ok: false, error: "CAN_PAY" });
    expect(parseScholarshipAnswers({ ...valid, needReason: "  " })).toMatchObject({
      ok: false,
      error: "NEED_REASON",
    });
  });

  it("hard-blocks paragraphs over 1000 characters", () => {
    const long = "x".repeat(SCHOLARSHIP_PARAGRAPH_MAX + 1);
    expect(parseScholarshipAnswers({ ...valid, other: long })).toMatchObject({
      ok: false,
      error: "OTHER_LONG",
    });
  });
});

describe("scholarshipCounterVisible", () => {
  it("shows only near the end (~last 100)", () => {
    expect(scholarshipCounterVisible(0)).toBe(false);
    expect(scholarshipCounterVisible(899)).toBe(false);
    expect(scholarshipCounterVisible(900)).toBe(true);
    expect(scholarshipCounterVisible(1000)).toBe(true);
  });
});
