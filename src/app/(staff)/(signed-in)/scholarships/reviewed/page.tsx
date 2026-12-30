import { NoAccess } from "@/components/no-access";
import { Pager } from "@/components/pager";
import { ReviewList } from "@/components/review-list";
import { canAccess } from "@/lib/permissions";
import { decidedText } from "@/lib/scholarship-review-rules";
import { listReviewed } from "@/lib/scholarships";
import { requireStaff } from "@/lib/staff-session";
import { asPage } from "@/lib/student-directory-rules";
import { NOT_TOLD } from "@/lib/student-message-rules";
import { ScholarshipsHeader } from "../scholarships-header";

export default async function ReviewedApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "scholarshipReview")) return <NoAccess />;
  const { page } = await searchParams;
  const list = await listReviewed(asPage(Array.isArray(page) ? page[0] : page));

  return (
    <div className="space-y-5">
      <ScholarshipsHeader current="reviewed" />
      <ReviewList
        label="Reviewed applications"
        rows={list.rows}
        href={({ id }) => `/scholarships/applications/${id}`}
        empty="No applications reviewed yet."
        columns="md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_0.875rem]"
        cells={[
          {
            title: "Reviewed",
            cell: (row) => (
              <>
                <span className="block">{decidedText(row)}</span>
                {row.told && (
                  <span className={`block ${row.told === NOT_TOLD ? "font-medium text-foreground" : ""}`} data-testid="application-told">
                    {row.told}
                  </span>
                )}
              </>
            ),
          },
        ]}
        testId="scholarship"
      />
      <Pager list={list} href={(to) => (to > 1 ? `/scholarships/reviewed?page=${to}` : "/scholarships/reviewed")} />
    </div>
  );
}
