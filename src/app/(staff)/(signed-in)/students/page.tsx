import { NoAccess } from "@/components/no-access";
import { PageHeader } from "@/components/page-header";
import { StaffLink } from "@/components/staff-link";
import { buttonClass } from "@/components/styles";
import { canAccess } from "@/lib/permissions";
import { requireStaff } from "@/lib/staff-session";
import { directoryHref, parseDirectoryParams } from "@/lib/student-directory-rules";
import { directoryFilterOptions, listDirectory } from "@/lib/students";
import { BatchStudentList } from "./batch-results";
import { DirectoryFilters } from "./directory-filters";
import { DirectoryColumns, StudentRowCells, studentRowClass } from "./student-row";

// 32px tall on phones, 28px on wide screens.
const pageButton = buttonClass("secondary", "max-md:h-8", "sm");

export default async function StudentDirectoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "studentDirectory")) return <NoAccess />;

  const canBatch = canAccess(staff.role, "resultsStatus");
  const params = parseDirectoryParams(await searchParams);
  const batchReady = Boolean(params.courseId && params.termId);
  const [list, options] = await Promise.all([listDirectory(params), directoryFilterOptions()]);
  const courseLabel = options.courses.find((course) => course.id === params.courseId)?.nameEn ?? "Course";
  const termLabel = options.terms.find((term) => term.id === params.termId)?.label ?? "Term";
  const showBatch = canBatch && batchReady;

  const from = list.total === 0 ? 0 : (list.page - 1) * list.pageSize + 1;
  const to = Math.min(list.page * list.pageSize, list.total);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Student directory"
        description="Search and filter students. Open a row for the full record."
      />

      <DirectoryFilters
        params={params}
        courses={options.courses.map((course) => ({
          value: course.id,
          label: `${course.nameEn}${course.active ? "" : " (retired)"}`,
        }))}
        terms={options.terms.map((term) => ({ value: term.id, label: term.label }))}
      />

      {showBatch ? (
        <BatchStudentList
          key={`${params.courseId}-${params.termId}-${list.page}`}
          courseId={params.courseId!}
          termId={params.termId!}
          courseLabel={courseLabel}
          termLabel={termLabel}
          rows={list.rows}
        />
      ) : (
        <div className="overflow-hidden rounded-lg border border-line">
          <DirectoryColumns last="Latest course" className="border-b border-line bg-canvas px-4 py-2" />
          <ul className="divide-y divide-line" aria-label="Students">
            {list.rows.map((row) => (
              <li key={row.id} data-testid="student-row">
                <StaffLink href={`/students/${row.id}`} className={`px-4 py-2.5 ${studentRowClass}`}>
                  <StudentRowCells row={row} />
                </StaffLink>
              </li>
            ))}
          </ul>
          {list.rows.length === 0 && (
            <p className="px-4 py-6 text-center text-muted">No students match these filters.</p>
          )}
        </div>
      )}

      <div
        data-testid="directory-page-info"
        className="flex flex-wrap items-center justify-between gap-3 text-12 text-muted"
      >
        <p>
          {list.total === 0
            ? "No students"
            : `Showing ${from}–${to} of ${list.total}`}
        </p>
        {list.pageCount > 1 && (
          <nav aria-label="Pagination" className="flex items-center gap-2">
            {list.page > 1 ? (
              <StaffLink href={directoryHref({ ...params, page: list.page - 1 })} className={pageButton}>
                Previous
              </StaffLink>
            ) : (
              <span className={`${pageButton} pointer-events-none opacity-40`}>Previous</span>
            )}
            <span>
              Page {list.page} of {list.pageCount}
            </span>
            {list.page < list.pageCount ? (
              <StaffLink href={directoryHref({ ...params, page: list.page + 1 })} className={pageButton}>
                Next
              </StaffLink>
            ) : (
              <span className={`${pageButton} pointer-events-none opacity-40`}>Next</span>
            )}
          </nav>
        )}
      </div>
    </div>
  );
}
