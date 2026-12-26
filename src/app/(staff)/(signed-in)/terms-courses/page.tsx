import { ChevronRight, Plus } from "lucide-react";
import { buttonClass } from "@/components/styles";
import { DoneNotice } from "@/components/done-notice";
import { NoAccess } from "@/components/no-access";
import { StaffLink } from "@/components/staff-link";
import { formatDay } from "@/lib/catalog-rules";
import { canAccess } from "@/lib/permissions";
import { requireStaff } from "@/lib/staff-session";
import { listTerms } from "@/lib/terms";
import { SectionHeader } from "./section-header";
import { TermListStatus } from "./term-status";

/** Columns from 1024px. Registration is as wide as its longest text, so that stays on one line. */
const columns = "lg:grid-cols-[minmax(0,1fr)_2.75rem_3.25rem_4.25rem_15.5rem_0.875rem]";

/** The message after an action that ended on this page: "deleted", or "created-3" for several new terms. */
function doneMessage(done?: string) {
  if (done === "deleted") return "Term deleted.";
  const created = /^created-(\d{1,2})$/.exec(done ?? "");
  return created ? `${created[1]} terms created.` : undefined;
}

export default async function TermsPage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "termsCourses")) return <NoAccess />;
  const now = new Date();
  const terms = await listTerms(now);
  const { done } = await searchParams;

  return (
    <div className="space-y-5">
      <SectionHeader
        current="terms"
        actions={
          <StaffLink href="/terms-courses/terms/new" className={buttonClass("primary")}>
            <Plus aria-hidden className="size-3.5" strokeWidth={2.5} />
            New term
          </StaffLink>
        }
      />
      <DoneNotice message={doneMessage(done)} />

      <div className="overflow-hidden rounded-lg border border-line">
        <div
          aria-hidden
          className={`hidden gap-4 border-b border-line bg-canvas px-4 py-2 text-12 font-medium text-muted lg:grid ${columns}`}
        >
          <span>Term</span>
          <span className="text-right">Fee</span>
          <span className="text-right">Courses</span>
          <span className="text-right">Registered</span>
          <span>Registration</span>
          <span />
        </div>
        <ul className="divide-y divide-line" aria-label="Terms">
          {terms.map((term) => (
            <li key={term.id} data-testid="term-row">
              <StaffLink
                href={`/terms-courses/terms/${term.id}`}
                className={`group grid items-center gap-x-4 gap-y-1 px-4 py-2.5 transition-colors hover:bg-canvas ${columns}`}
              >
                <span className="min-w-0">
                  <span className="block font-medium lg:truncate">{term.label}</span>
                  <span data-testid="term-dates" className="tabular block text-12 text-muted lg:truncate">
                    {formatDay(term.startsOn)} – {formatDay(term.endsOn)}
                  </span>
                </span>
                <span className="tabular text-12 text-muted lg:text-right lg:text-13 lg:text-brand">
                  <span className="lg:hidden">Fee </span>
                  {term.fee.toLocaleString("en-US")}
                  <span className="lg:hidden"> birr · {term.termCourses.length} courses · {term._count.registrations} registered</span>
                </span>
                <span className="tabular hidden text-right lg:block">{term.termCourses.length}</span>
                <span className="tabular hidden text-right lg:block">{term._count.registrations}</span>
                <span className="pt-0.5 lg:pt-0">
                  <TermListStatus term={term} now={now} />
                </span>
                <ChevronRight aria-hidden className="hidden size-3.5 text-faint group-hover:text-brand lg:block" />
              </StaffLink>
            </li>
          ))}
        </ul>
        {terms.length === 0 && (
          <p className="px-4 py-6 text-center text-muted">No terms yet. Use New term to add one.</p>
        )}
      </div>
    </div>
  );
}
