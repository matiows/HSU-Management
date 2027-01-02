import type { StaffRole } from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  canAccess,
  canCancelRegistration,
  canChangeCourse,
  canDeleteStudent,
  canEditStudentProfile,
  canMarkEnrolled,
  canResolveScholarshipClaim,
  canUndoApproval,
  sectionsFor,
  type Section,
} from "@/lib/permissions";

// Exactly the role table in docs/decisions.md (links in the menu only).
const EXPECTED: Record<string, Section[]> = {
  TEACHER: ["studentDirectory", "hsuEnrollment"],
  ASSISTANT: ["studentDirectory", "hsuEnrollment", "paymentReview"],
  ADMIN: ["studentDirectory", "hsuEnrollment", "termsCourses", "paymentReview", "scholarshipReview"],
  SUPER_ADMIN: [
    "studentDirectory",
    "hsuEnrollment",
    "termsCourses",
    "paymentReview",
    "scholarshipReview",
    "staffAccounts",
  ],
};

describe("role permissions", () => {
  for (const [role, sections] of Object.entries(EXPECTED)) {
    it(`${role} sees exactly its sections in the menu`, () => {
      expect(sectionsFor(role as StaffRole).map((s) => s.section)).toEqual(sections);
    });
  }

  it("every section in the menu has its page: nothing is announced before it is there", () => {
    expect(sectionsFor("SUPER_ADMIN")).toEqual([
      { section: "studentDirectory", label: "Student directory", href: "/students" },
      { section: "hsuEnrollment", label: "HSU enrollment", href: "/enrollment" },
      { section: "termsCourses", label: "Terms and courses", href: "/terms-courses" },
      { section: "paymentReview", label: "Payment review", href: "/payments" },
      { section: "scholarshipReview", label: "Scholarship review", href: "/scholarships" },
      { section: "staffAccounts", label: "Staff accounts", href: "/staff-accounts" },
    ]);
  });

  it("every role can open the student directory", () => {
    for (const role of ["TEACHER", "ASSISTANT", "ADMIN", "SUPER_ADMIN"] as const) {
      expect(canAccess(role, "studentDirectory")).toBe(true);
    }
  });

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

  it("links Payment review for the roles that may review payments (Slice 7)", () => {
    for (const role of ["ASSISTANT", "ADMIN", "SUPER_ADMIN"] as const) {
      expect(sectionsFor(role).find((s) => s.section === "paymentReview")?.href).toBe("/payments");
    }
  });

  it("every role opens HSU enrollment; Assistants only look (Slice 7 ticket 04)", () => {
    for (const role of ["TEACHER", "ASSISTANT", "ADMIN", "SUPER_ADMIN"] as const) {
      expect(sectionsFor(role).find((s) => s.section === "hsuEnrollment")).toMatchObject({ label: "HSU enrollment", href: "/enrollment" });
      expect(canMarkEnrolled(role)).toBe(role !== "ASSISTANT");
    }
  });

  it("Admins and Super Admins open Scholarship review (Slice 8 ticket 01)", () => {
    for (const role of ["ADMIN", "SUPER_ADMIN"] as const) {
      expect(sectionsFor(role).find((s) => s.section === "scholarshipReview")).toMatchObject({ label: "Scholarship review", href: "/scholarships" });
    }
    for (const role of ["TEACHER", "ASSISTANT"] as const) {
      expect(sectionsFor(role).some((s) => s.section === "scholarshipReview")).toBe(false);
    }
  });

  it("Assistants can't set results or manage terms", () => {
    expect(canAccess("ASSISTANT", "resultsStatus")).toBe(false);
    expect(canAccess("ASSISTANT", "termsCourses")).toBe(false);
  });

  it("Teacher+ keep resultsStatus for later edit checks", () => {
    expect(canAccess("TEACHER", "resultsStatus")).toBe(true);
    expect(canAccess("ADMIN", "resultsStatus")).toBe(true);
    expect(canAccess("SUPER_ADMIN", "resultsStatus")).toBe(true);
  });

  it("only Super Admins can edit student profiles", () => {
    expect(canEditStudentProfile("SUPER_ADMIN")).toBe(true);
    for (const role of ["TEACHER", "ASSISTANT", "ADMIN"] as const) {
      expect(canEditStudentProfile(role)).toBe(false);
    }
  });

  it("only Admins and Super Admins resolve \"I already have a scholarship\" flags", () => {
    expect(canResolveScholarshipClaim("ADMIN")).toBe(true);
    expect(canResolveScholarshipClaim("SUPER_ADMIN")).toBe(true);
    expect(canResolveScholarshipClaim("TEACHER")).toBe(false);
    expect(canResolveScholarshipClaim("ASSISTANT")).toBe(false);
  });

  it("whoever reviews payments cancels registrations; only Admins and Super Admins delete a student with it", () => {
    for (const role of ["ASSISTANT", "ADMIN", "SUPER_ADMIN"] as const) expect(canCancelRegistration(role)).toBe(true);
    expect(canCancelRegistration("TEACHER")).toBe(false);
    for (const role of ["ADMIN", "SUPER_ADMIN"] as const) expect(canDeleteStudent(role)).toBe(true);
    for (const role of ["TEACHER", "ASSISTANT"] as const) expect(canDeleteStudent(role)).toBe(false);
  });

  it("only Admins and Super Admins undo an approval (Slice 7 ticket 06)", () => {
    for (const role of ["ADMIN", "SUPER_ADMIN"] as const) expect(canUndoApproval(role)).toBe(true);
    for (const role of ["TEACHER", "ASSISTANT"] as const) expect(canUndoApproval(role)).toBe(false);
  });

  it("all staff change the course or term of a registration (Slice 7 ticket 08)", () => {
    for (const role of ["TEACHER", "ASSISTANT", "ADMIN", "SUPER_ADMIN"] as const) expect(canChangeCourse(role)).toBe(true);
  });
});
