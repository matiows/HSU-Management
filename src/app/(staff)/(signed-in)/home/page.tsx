import { ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { StaffLink } from "@/components/staff-link";
import { db } from "@/lib/db";
import { ROLE_LABELS, canAccess, sectionsFor } from "@/lib/permissions";
import { requireStaff } from "@/lib/staff-session";

export default async function StaffHomePage() {
  const staff = await requireStaff();
  const sections = sectionsFor(staff.role);
  const counts = canAccess(staff.role, "staffAccounts") ? await staffCounts() : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome, ${staff.name.split(" ")[0]}`}
        description={`You're signed in as ${ROLE_LABELS[staff.role]}.`}
      />

      {counts && (
        <section aria-labelledby="staff-summary" className="space-y-2">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="staff-summary" className="font-semibold">
              Staff accounts
            </h2>
            <StaffLink href="/staff-accounts" className="text-12 text-muted hover:text-brand max-md:-my-2 max-md:py-2">
              Manage
            </StaffLink>
          </div>
          <dl className="grid grid-cols-3 divide-x divide-line rounded-lg border border-line">
            <Stat label="Active" value={counts.active} />
            <Stat label="Temporary password" value={counts.temporary} />
            <Stat label="Deactivated" value={counts.deactivated} />
          </dl>
        </section>
      )}

      <section aria-labelledby="your-sections" className="space-y-2">
        <h2 id="your-sections" className="font-semibold">
          Your sections
        </h2>
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line" aria-label="Your sections">
          {sections.map((section) => (
            <li key={section.section} data-testid={`section-${section.section}`}>
              {section.href ? (
                <StaffLink
                  href={section.href}
                  className="group flex items-center gap-4 px-4 py-2.5 transition-colors hover:bg-canvas"
                >
                  <SectionText label={section.label} description={section.description} />
                  <span className="ml-auto flex shrink-0 items-center gap-0.5 text-12 font-medium text-brand">
                    Open
                    <ChevronRight aria-hidden className="size-3.5 text-faint group-hover:text-brand" />
                  </span>
                </StaffLink>
              ) : (
                <div className="flex items-center gap-4 px-4 py-2.5">
                  <SectionText label={section.label} description={section.description} />
                  <span className="ml-auto shrink-0 rounded border border-line px-1.5 text-12 text-faint">Coming soon</span>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

async function staffCounts() {
  const [active, temporary, deactivated] = await Promise.all([
    db.staffUser.count({ where: { active: true } }),
    db.staffUser.count({ where: { active: true, mustChangePassword: true } }),
    db.staffUser.count({ where: { active: false } }),
  ]);
  return { active, temporary, deactivated };
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col justify-end px-4 py-3">
      <dt className="text-12 text-muted">{label}</dt>
      <dd className="tabular text-20 font-semibold">{value}</dd>
    </div>
  );
}

function SectionText({ label, description }: { label: string; description: string }) {
  return (
    <span className="grid min-w-0 gap-x-6 sm:grid-cols-[11rem_minmax(0,1fr)] sm:items-baseline">
      <span className="font-medium">{label}</span>
      <span className="truncate text-12 text-muted">{description}</span>
    </span>
  );
}
