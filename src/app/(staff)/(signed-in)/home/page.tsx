import { StaffLink } from "@/components/staff-link";
import { ROLE_LABELS, sectionsFor } from "@/lib/permissions";
import { requireStaff } from "@/lib/staff-session";

export default async function StaffHomePage() {
  const staff = await requireStaff();
  const sections = sectionsFor(staff.role);

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Welcome, {staff.name.split(" ")[0]}</h1>
        <p className="text-muted">You&apos;re signed in as {ROLE_LABELS[staff.role]}.</p>
      </div>

      <ul className="divide-y divide-border border-y border-border" aria-label="Your sections">
        {sections.map((section) => (
          <li key={section.section} data-testid={`section-${section.section}`}>
            {section.href ? (
              <StaffLink
                href={section.href}
                className="group flex items-center justify-between gap-4 py-4 hover:bg-gray-50"
              >
                <SectionText label={section.label} description={section.description} />
                <span className="shrink-0 rounded bg-gold px-3 py-1 text-sm font-semibold text-brand">Open</span>
              </StaffLink>
            ) : (
              <div className="flex items-center justify-between gap-4 py-4">
                <SectionText label={section.label} description={section.description} />
                <span className="shrink-0 rounded border border-border px-3 py-1 text-sm text-muted">Coming soon</span>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function SectionText({ label, description }: { label: string; description: string }) {
  return (
    <span className="space-y-0.5">
      <span className="block font-medium">{label}</span>
      <span className="block text-sm text-muted">{description}</span>
    </span>
  );
}
