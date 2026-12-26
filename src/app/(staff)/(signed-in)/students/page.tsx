import { NoAccess } from "@/components/no-access";
import { PageHeader } from "@/components/page-header";
import { Pager } from "@/components/pager";
import { StaffLink } from "@/components/staff-link";
import { canAccess } from "@/lib/permissions";
import { requireStaff } from "@/lib/staff-session";
import { directoryHref, parseDirectoryParams } from "@/lib/student-directory-rules";
import { directoryFilterOptions, listDirectory } from "@/lib/students";
import { BatchStudentList } from "./batch-results";
import { DirectoryFilters } from "./directory-filters";
import { DirectoryColumns, StudentRowCells, studentRowClass } from "./student-row";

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

      <Pager
        list={list}
        empty="No students"
        href={(page) => directoryHref({ ...params, page })}
        testId="directory-page-info"
      />
    </div>
  );
}
