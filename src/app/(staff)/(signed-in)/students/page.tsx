import { ChevronRight } from "lucide-react";
import { NoAccess } from "@/components/no-access";
import { PageHeader, StatusBadge } from "@/components/page-header";
import { StaffLink } from "@/components/staff-link";
import { buttonClass, inputClass } from "@/components/styles";
import { canAccess } from "@/lib/permissions";
import { requireStaff } from "@/lib/staff-session";
import {
  COURSE_RESULT_OPTIONS,
  STUDENT_STATUS_OPTIONS,
  parseDirectoryParams,
} from "@/lib/student-directory-rules";
import { directoryFilterOptions, listDirectory } from "@/lib/students";
import { BatchStudentList } from "./batch-results";

const columns = "md:grid-cols-[minmax(0,1.3fr)_minmax(0,0.9fr)_minmax(0,1.1fr)_7rem_minmax(0,1.6fr)_1rem]";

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

  const queryFor = (page: number) => {
    const query = new URLSearchParams();
    if (params.q) query.set("q", params.q);
    if (params.status) query.set("status", params.status);
    if (params.courseId) query.set("courseId", params.courseId);
    if (params.termId) query.set("termId", params.termId);
    if (params.result) query.set("result", params.result);
    if (page > 1) query.set("page", String(page));
    const text = query.toString();
    return text ? `/students?${text}` : "/students";
  };

  const from = list.total === 0 ? 0 : (list.page - 1) * list.pageSize + 1;
  const to = Math.min(list.page * list.pageSize, list.total);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Student directory"
        description="Search and filter students. Open a row for the full record."
      />

      <form method="get" className="space-y-3 rounded-lg border border-line bg-canvas p-3 md:p-4">
        <div className="grid gap-3 md:grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(0,1fr))]">
          <label className="block space-y-1 md:col-span-1">
            <span className="block text-12 font-medium text-brand">Search</span>
            <input
              name="q"
              type="search"
              defaultValue={params.q}
              placeholder="Name, email or phone"
              className={inputClass}
            />
          </label>
          <label className="block space-y-1">
            <span className="block text-12 font-medium text-brand">Status</span>
            <select name="status" defaultValue={params.status ?? ""} className={inputClass}>
              <option value="">Any status</option>
              {STUDENT_STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="block text-12 font-medium text-brand">Course</span>
            <select name="courseId" defaultValue={params.courseId ?? ""} className={inputClass}>
              <option value="">Any course</option>
              {options.courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.nameEn}
                  {!course.active ? " (retired)" : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="block text-12 font-medium text-brand">Term</span>
            <select name="termId" defaultValue={params.termId ?? ""} className={inputClass}>
              <option value="">Any term</option>
              {options.terms.map((term) => (
                <option key={term.id} value={term.id}>
                  {term.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="block text-12 font-medium text-brand">Result</span>
            <select name="result" defaultValue={params.result ?? ""} className={inputClass}>
              <option value="">Any result</option>
              {COURSE_RESULT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" className={buttonClass("primary")}>
            Apply
          </button>
          <StaffLink href="/students" className={buttonClass("secondary")}>
            Clear
          </StaffLink>
        </div>
      </form>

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
          <div
            aria-hidden
            className={`hidden gap-4 border-b border-line bg-canvas px-4 py-2 text-12 font-medium text-muted md:grid ${columns}`}
          >
            <span>Name</span>
            <span>Phone</span>
            <span>Email</span>
            <span>Status</span>
            <span>Latest course</span>
            <span />
          </div>
          <ul className="divide-y divide-line" aria-label="Students">
            {list.rows.map((row) => (
              <li key={row.id} data-testid="student-row">
                <StaffLink
                  href={`/students/${row.id}`}
                  className={`group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-0.5 px-4 py-2.5 transition-colors hover:bg-canvas ${columns}`}
                >
                  <span className="truncate font-medium">{row.name}</span>
                  <span className="col-start-1 truncate text-12 text-muted md:col-start-auto md:text-13">
                    {row.phone ?? "—"}
                  </span>
                  <span className="col-start-1 truncate text-12 text-muted md:col-start-auto md:text-13">
                    {row.email ?? "—"}
                  </span>
                  <span className="col-start-2 row-start-1 justify-self-end md:col-start-auto md:row-start-auto md:justify-self-start">
                    <StatusBadge tone="neutral">{row.statusLabel}</StatusBadge>
                  </span>
                  <span className="col-span-2 truncate text-12 text-muted md:col-span-1 md:text-13 md:text-brand">
                    {row.latestCourseLabel}
                  </span>
                  <ChevronRight aria-hidden className="hidden size-3.5 text-faint group-hover:text-brand md:block" />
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
              <StaffLink href={queryFor(list.page - 1)} className={pageButton}>
                Previous
              </StaffLink>
            ) : (
              <span className={`${pageButton} pointer-events-none opacity-40`}>Previous</span>
            )}
            <span>
              Page {list.page} of {list.pageCount}
            </span>
            {list.page < list.pageCount ? (
              <StaffLink href={queryFor(list.page + 1)} className={pageButton}>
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
