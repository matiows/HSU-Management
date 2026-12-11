import type { StaffRole } from "@prisma/client";

export type Section =
  | "termsCourses"
  | "resultsStatus"
  | "paymentReview"
  | "scholarshipReview"
  | "csvImport"
  | "staffAccounts";

export const SECTION_ROLES: Record<Section, readonly StaffRole[]> = {
  termsCourses: ["ADMIN", "SUPER_ADMIN"],
  resultsStatus: ["TEACHER", "ADMIN", "SUPER_ADMIN"],
  paymentReview: ["ASSISTANT", "ADMIN", "SUPER_ADMIN"],
  scholarshipReview: ["ADMIN", "SUPER_ADMIN"],
  csvImport: ["ADMIN", "SUPER_ADMIN"],
  staffAccounts: ["SUPER_ADMIN"],
};

export type SectionLink = {
  section: Section;
  label: string;
  description: string;
  /** Address of the built page; null until its slice ships. */
  href: string | null;
};

/** Staff home order. */
export const SECTION_LINKS: readonly SectionLink[] = [
  {
    section: "termsCourses",
    label: "Terms and courses",
    description: "Course catalog, terms, registration windows, fee and bank accounts.",
    href: "/terms-courses",
  },
  {
    section: "resultsStatus",
    label: "Pass/fail and status",
    description: "Record results and student status.",
    href: null,
  },
  {
    section: "paymentReview",
    label: "Payment review",
    description: "Approve or decline uploaded receipts.",
    href: null,
  },
  {
    section: "scholarshipReview",
    label: "Scholarship review",
    description: "Review applications and manage grants.",
    href: null,
  },
  {
    section: "csvImport",
    label: "CSV import",
    description: "Bring in students from a Populi export.",
    href: null,
  },
  {
    section: "staffAccounts",
    label: "Staff accounts",
    description: "Create accounts, change roles, reset passwords.",
    href: "/staff-accounts",
  },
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

export function sectionsFor(role: StaffRole): SectionLink[] {
  return SECTION_LINKS.filter((link) => canAccess(role, link.section));
}
