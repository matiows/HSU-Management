import { TabbedHeader } from "@/components/page-header";

const TABS = [
  { key: "terms", label: "Terms", href: "/terms-courses" },
  { key: "courses", label: "Courses", href: "/terms-courses/courses" },
  { key: "payment", label: "Payment", href: "/terms-courses/payment" },
  { key: "contacts", label: "Contacts", href: "/terms-courses/contacts" },
] as const;

export type Tab = (typeof TABS)[number]["key"];

/** "Terms and courses" title with its four tabs. */
export function SectionHeader({ current, actions }: { current: Tab; actions?: React.ReactNode }) {
  return (
    <TabbedHeader
      title="Terms and courses"
      description="Course catalog, terms and registration windows, payment details and contacts."
      tabs={TABS}
      current={current}
      actions={actions}
    />
  );
}
