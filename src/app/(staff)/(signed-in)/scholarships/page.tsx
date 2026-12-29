import { NoAccess } from "@/components/no-access";
import { StatusBadge } from "@/components/page-header";
import { Pager } from "@/components/pager";
import { ReviewList } from "@/components/review-list";
import { waitedText } from "@/lib/payment-rules";
import { canAccess } from "@/lib/permissions";
import { REVIEW_KIND_LABELS } from "@/lib/scholarship-review-rules";
import { listToReview } from "@/lib/scholarships";
import { requireStaff } from "@/lib/staff-session";
import { asPage } from "@/lib/student-directory-rules";
import { CLAIMS_SECTION } from "@/lib/student-page-rules";
import { ScholarshipsHeader } from "./scholarships-header";

export default async function ScholarshipsToReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "scholarshipReview")) return <NoAccess />;
  const { page } = await searchParams;
  const now = new Date();
  const list = await listToReview(asPage(Array.isArray(page) ? page[0] : page));

  return (
    <div className="space-y-5">
      <ScholarshipsHeader current="review" />
      <ReviewList
        label="Applications and claims to review"
        rows={list.rows}
        href={({ kind, id, studentId }) =>
          kind === "application" ? `/scholarships/applications/${id}` : `/students/${studentId}#${CLAIMS_SECTION}`
        }
        empty="No applications or claims to review."
        columns="md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_9rem_7rem_0.875rem]"
        cells={[
          {
            title: "What",
            cell: ({ kind }) => (
              <span className="flex max-md:pt-0.5">
                <StatusBadge tone={kind === "application" ? "neutral" : "warning"}>{REVIEW_KIND_LABELS[kind]}</StatusBadge>
              </span>
            ),
          },
          {
            title: "Waiting",
            cell: ({ cameIn }) => (
              <>
                <span className="md:sr-only">Waiting </span>
                {waitedText(cameIn, now)}
              </>
            ),
          },
        ]}
        testId="scholarship"
      />
      <Pager list={list} href={(to) => (to > 1 ? `/scholarships?page=${to}` : "/scholarships")} />
    </div>
  );
}
