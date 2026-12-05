import type { StaffRole } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { canAccess, sectionsFor, type Section } from "@/lib/permissions";

// Exactly the role table in docs/decisions.md.
const EXPECTED: Record<string, Section[]> = {
  TEACHER: ["resultsStatus"],
  ASSISTANT: ["paymentReview"],
  ADMIN: ["termsCourses", "resultsStatus", "paymentReview", "scholarshipReview", "csvImport"],
  SUPER_ADMIN: [
    "termsCourses",
    "resultsStatus",
    "paymentReview",
    "scholarshipReview",
    "csvImport",
    "staffAccounts",
  ],
};

describe("role permissions", () => {
  for (const [role, sections] of Object.entries(EXPECTED)) {
    it(`${role} sees exactly its sections on the staff home`, () => {
      expect(sectionsFor(role as StaffRole).map((s) => s.section)).toEqual(sections);
    });
  }

  it("only Super Admins can open Staff accounts", () => {
    expect(canAccess("SUPER_ADMIN", "staffAccounts")).toBe(true);
    expect(canAccess("ADMIN", "staffAccounts")).toBe(false);
    expect(canAccess("ASSISTANT", "staffAccounts")).toBe(false);
    expect(canAccess("TEACHER", "staffAccounts")).toBe(false);
  });

  it("Teachers can't review payments or scholarships", () => {
    expect(canAccess("TEACHER", "paymentReview")).toBe(false);
    expect(canAccess("TEACHER", "scholarshipReview")).toBe(false);
  });

  it("Assistants can't set results or manage terms", () => {
    expect(canAccess("ASSISTANT", "resultsStatus")).toBe(false);
    expect(canAccess("ASSISTANT", "termsCourses")).toBe(false);
  });
});
