import type { Section } from "@/lib/permissions";

/** The numbers in the staff menu: work for whoever reads them (dashboard, ticket 03). Pure. */

/** What the number is, after the entry's name, for a screen reader. An entry that isn't here never has one. */
const MEANS = {
  hsuEnrollment: "still to enroll",
  paymentReview: "to review",
  scholarshipReview: "to decide or tell",
} as const satisfies Partial<Record<Section, string>>;

/** Only what the role may have is in there. */
export type MenuNumbers = Partial<Record<keyof typeof MEANS, number>>;

/** The number next to an entry, with the entry's whole name: "Payment review, 3 to review". null when nothing waits. */
export function menuNumber(numbers: MenuNumbers, key: string, label: string): { count: number; says: string } | null {
  if (!(key in MEANS)) return null;
  const numbered = key as keyof typeof MEANS;
  const count = numbers[numbered];
  return count ? { count, says: `${label}, ${count} ${MEANS[numbered]}` } : null;
}
