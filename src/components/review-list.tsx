import { ChevronRight } from "lucide-react";
import { StaffLink } from "@/components/staff-link";

type ReviewListRow = { id: string; studentName: string; courseNameEn: string; termLabel: string };

/**
 * Something that staff review, as rows that open it: the student, the course and term, and what
 * `cells` add. Phones have no column headers: there the cells go under each other.
 */
export function ReviewList<Row extends ReviewListRow>({
  label,
  rows,
  href,
  empty,
  cells,
  columns,
  testId,
}: {
  label: string;
  rows: Row[];
  href: (row: Row) => string;
  empty: string;
  cells: { title: string; cell: (row: Row) => React.ReactNode }[];
  /** Grid columns from 768px: student, term and course, each of `cells`, arrow. */
  columns: string;
  /** `{testId}-list` and `{testId}-row`. */
  testId: string;
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-line" data-testid={`${testId}-list`}>
      <div
        aria-hidden
        className={`hidden gap-4 border-b border-line bg-canvas px-4 py-2 text-12 font-medium text-muted md:grid ${columns}`}
      >
        <span>Student</span>
        <span>Course and term</span>
        {cells.map(({ title }) => (
          <span key={title}>{title}</span>
        ))}
        <span />
      </div>
      <ul className="divide-y divide-line" aria-label={label}>
        {rows.map((row) => (
          <li key={row.id} data-testid={`${testId}-row`}>
            <StaffLink
              href={href(row)}
              className={`group grid items-center gap-x-4 gap-y-0.5 px-4 py-2.5 transition-colors hover:bg-canvas ${columns}`}
            >
              <span className="min-w-0 break-words font-medium">{row.studentName}</span>
              <span className="min-w-0">
                <span className="block break-words max-md:text-12 max-md:text-muted">{row.courseNameEn}</span>
                <span className="block break-words text-12 text-muted">{row.termLabel}</span>
              </span>
              {cells.map(({ title, cell }) => (
                <span key={title} className="min-w-0 break-words text-12 text-muted">
                  {cell(row)}
                </span>
              ))}
              <ChevronRight aria-hidden className="hidden size-3.5 text-faint group-hover:text-brand md:block" />
            </StaffLink>
          </li>
        ))}
      </ul>
      {rows.length === 0 && <p className="px-4 py-6 text-center text-muted">{empty}</p>}
    </div>
  );
}
