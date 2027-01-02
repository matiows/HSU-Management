import { randomUUID } from "node:crypto";
import { FreshOnReturn } from "@/components/fresh-on-return";
import { NoAccess } from "@/components/no-access";
import { PageHeader, StatusBadge } from "@/components/page-header";
import { Pager } from "@/components/pager";
import { ReviewList } from "@/components/review-list";
import { listLateResults } from "@/lib/late-results";
import { waitedText } from "@/lib/payment-rules";
import { canAccess } from "@/lib/permissions";
import { CHECK_CONFLICT } from "@/lib/result-conflict-rules";
import { requireStaff } from "@/lib/staff-session";
import { asPage, formatCourseResult } from "@/lib/student-directory-rules";

const TITLE = "Warnings about late results";
const RESULT_TONES = { PASSED: "success", FAILED: "danger", UNSET: "neutral" } as const;

/** Opened from Home. Each warning is checked on the student's own page. */
export default async function LateResultsPage({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "resultsStatus")) return <NoAccess />;
  const { page } = await searchParams;
  const now = new Date();
  const list = await listLateResults(asPage([page].flat()[0]));

  return (
    <div className="space-y-5">
      <FreshOnReturn copy={randomUUID()} />
      <PageHeader title={TITLE} description={CHECK_CONFLICT} />
      <ReviewList
        label={TITLE}
        rows={list.rows}
        href={({ studentId }) => `/students/${studentId}`}
        empty="No warnings about late results."
        columns="md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,1.4fr)_5rem_0.875rem]"
        cells={[
          {
            title: "Result",
            cell: ({ result, contradicts }) => (
              <>
                <span className="flex pb-0.5 max-md:pt-0.5">
                  <StatusBadge tone={RESULT_TONES[result]}>{formatCourseResult(result)}</StatusBadge>
                </span>
                {contradicts}
              </>
            ),
          },
          {
            title: "Waiting",
            cell: ({ since }) => (
              <>
                <span className="md:sr-only">Waiting </span>
                {waitedText(since, now)}
              </>
            ),
          },
        ]}
        testId="late-result"
      />
      <Pager list={list} href={(to) => (to > 1 ? `/students/late-results?page=${to}` : "/students/late-results")} />
    </div>
  );
}
