import { ChevronRight } from "lucide-react";
import { StatusBadge } from "@/components/page-header";
import { contactOrNotOnFile, formatCourseResult } from "@/lib/student-directory-rules";
import type { StudentDirectoryRow } from "@/lib/students";

// One grid for the header and every row, in the normal list and in batch mode.
const columns =
  "md:grid-cols-[minmax(0,1.1fr)_minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.7fr)_1rem] xl:grid-cols-[minmax(0,1fr)_7.5rem_minmax(0,1fr)_9.5rem_minmax(0,1.8fr)_1rem]";

export const studentRowClass = `group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-0.5 transition-colors hover:bg-canvas md:gap-4 ${columns}`;

export function DirectoryColumns({ last, className = "" }: { last: string; className?: string }) {
  return (
    <div
      aria-hidden
      data-testid="directory-columns"
      className={`hidden gap-4 text-12 font-medium text-muted md:grid ${columns} ${className}`}
    >
      <span>Name</span>
      <span>Phone</span>
      <span>Email</span>
      <span>Status</span>
      <span>{last}</span>
      <span />
    </div>
  );
}

function ContactCell({ testId, label, value }: { testId: string; label: string; value: string | null }) {
  return (
    <span data-testid={testId} className="col-start-1 truncate text-12 text-muted md:col-start-auto md:text-13">
      {/* Phones have no column headers, so a missing one is named. */}
      {value?.trim() ? null : <span className="md:sr-only">{label}: </span>}
      {contactOrNotOnFile(value)}
    </span>
  );
}

/** The cells of one student; `batch` shows the result in the filtered course and term instead of the latest course. */
export function StudentRowCells({ row, batch = false }: { row: StudentDirectoryRow; batch?: boolean }) {
  return (
    <>
      <span className="truncate font-medium">{row.name}</span>
      <ContactCell testId="row-phone" label="Phone" value={row.phone} />
      <ContactCell testId="row-email" label="Email" value={row.email} />
      <span className="col-start-2 row-start-1 justify-self-end md:col-start-auto md:row-start-auto md:justify-self-start">
        <StatusBadge tone="neutral" wrap>
          {row.statusLabel}
        </StatusBadge>
      </span>
      {batch ? (
        <span data-testid="row-result" className="col-span-2 text-12 text-muted md:col-span-1 md:text-13 md:text-brand">
          {/* Phones have no column headers. */}
          <span className="md:sr-only">Result: </span>
          {row.filteredResult ? formatCourseResult(row.filteredResult) : "—"}
        </span>
      ) : (
        <span
          data-testid="latest-course"
          className="col-span-2 min-w-0 text-12 text-muted md:col-span-1 md:text-13 md:text-brand"
        >
          {row.latestCourse ? (
            <>
              <span data-testid="latest-course-name" title={row.latestCourse.course} className="block truncate">
                {row.latestCourse.course}
              </span>
              <span data-testid="latest-course-term" className="block break-words text-12 text-muted">
                {row.latestCourse.termResult}
              </span>
            </>
          ) : (
            row.latestCourseLabel
          )}
        </span>
      )}
      <ChevronRight aria-hidden className="hidden size-3.5 text-faint group-hover:text-brand md:block" />
    </>
  );
}
