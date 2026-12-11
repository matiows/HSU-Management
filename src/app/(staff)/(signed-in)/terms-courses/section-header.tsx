import { StaffLink } from "@/components/staff-link";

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
    <div className="border-b border-line">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 pb-3">
        <div className="min-w-0 space-y-0.5">
          <h1 className="text-15 font-semibold text-brand">Terms and courses</h1>
          <p className="text-muted">Course catalog, terms and registration windows, payment details and contacts.</p>
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
      <nav aria-label="Terms and courses" className="-mb-px flex gap-5 overflow-x-auto">
        {TABS.map((tab) => {
          const isCurrent = tab.key === current;
          return (
            <StaffLink
              key={tab.key}
              href={tab.href}
              aria-current={isCurrent ? "page" : undefined}
              className={`whitespace-nowrap border-b-2 pb-2 pt-1 transition-colors ${
                isCurrent ? "border-gold font-medium text-brand" : "border-transparent text-muted hover:text-brand"
              }`}
            >
              {tab.label}
            </StaffLink>
          );
        })}
      </nav>
    </div>
  );
}
