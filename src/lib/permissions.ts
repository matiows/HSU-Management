import type { StaffRole } from "@prisma/client";

export type Section =
  | "studentDirectory"
  | "hsuEnrollment"
  | "termsCourses"
  | "resultsStatus"
  | "paymentReview"
  | "scholarshipReview"
  | "staffAccounts";

export const SECTION_ROLES: Record<Section, readonly StaffRole[]> = {
  studentDirectory: ["TEACHER", "ASSISTANT", "ADMIN", "SUPER_ADMIN"],
  /** Everyone sees the page; `canMarkEnrolled` says who changes it. */
  hsuEnrollment: ["TEACHER", "ASSISTANT", "ADMIN", "SUPER_ADMIN"],
  termsCourses: ["ADMIN", "SUPER_ADMIN"],
  /** Teacher+ edit rights for later tickets; not a sidebar link. */
  resultsStatus: ["TEACHER", "ADMIN", "SUPER_ADMIN"],
  paymentReview: ["ASSISTANT", "ADMIN", "SUPER_ADMIN"],
  scholarshipReview: ["ADMIN", "SUPER_ADMIN"],
  staffAccounts: ["SUPER_ADMIN"],
};

export type SectionLink = { section: Section; label: string; href: string };

/** In the order of the menu. */
export const SECTION_LINKS: readonly SectionLink[] = [
  { section: "studentDirectory", label: "Student directory", href: "/students" },
  { section: "hsuEnrollment", label: "HSU enrollment", href: "/enrollment" },
  { section: "termsCourses", label: "Terms and courses", href: "/terms-courses" },
  { section: "paymentReview", label: "Payment review", href: "/payments" },
  { section: "scholarshipReview", label: "Scholarship review", href: "/scholarships" },
  { section: "staffAccounts", label: "Staff accounts", href: "/staff-accounts" },
];

export const ROLE_LABELS: Record<StaffRole, string> = {
  TEACHER: "Teacher",
  ASSISTANT: "Assistant",
  ADMIN: "Admin",
  SUPER_ADMIN: "Super Admin",
};

export const ROLES: readonly StaffRole[] = ["TEACHER", "ASSISTANT", "ADMIN", "SUPER_ADMIN"];

export function canAccess(role: StaffRole, section: Section): boolean {
  return SECTION_ROLES[section].includes(role);
}

/** Only Super Admins edit a student's profile fields. */
export function canEditStudentProfile(role: StaffRole): boolean {
  return role === "SUPER_ADMIN";
}

/** Teachers, Admins and Super Admins mark students as enrolled on HSU and tell them (Slice 7). */
export function canMarkEnrolled(role: StaffRole): boolean {
  return canAccess(role, "resultsStatus");
}

/** Only Admins and Super Admins resolve "I already have a scholarship" (SPONSORSHIP_CLAIM_MISMATCH) flags. */
export function canResolveScholarshipClaim(role: StaffRole): boolean {
  return role === "ADMIN" || role === "SUPER_ADMIN";
}

/** Approving is one click for everyone who reviews payments; only Admins and Super Admins take it back (Slice 7). */
export function canUndoApproval(role: StaffRole): boolean {
  return role === "ADMIN" || role === "SUPER_ADMIN";
}

/** Whoever reviews payments cancels a registration that is never paid (Slice 7). */
export function canCancelRegistration(role: StaffRole): boolean {
  return canAccess(role, "paymentReview");
}

/** All staff put a student in the right course or term (Slice 7; owner, 26 Dec 2026). */
export function canChangeCourse(role: StaffRole): boolean {
  return canAccess(role, "studentDirectory");
}

/** "Also delete this student (fake or test entry)", while cancelling their registration. */
export function canDeleteStudent(role: StaffRole): boolean {
  return role === "ADMIN" || role === "SUPER_ADMIN";
}

export function sectionsFor(role: StaffRole): SectionLink[] {
  return SECTION_LINKS.filter((link) => canAccess(role, link.section));
}
