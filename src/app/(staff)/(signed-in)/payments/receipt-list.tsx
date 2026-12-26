import { ChevronRight } from "lucide-react";
import { StaffLink } from "@/components/staff-link";
import type { ReceiptRow } from "@/lib/payments";

/**
 * Receipts as rows that open the receipt; `cell` fills the last column. Phones have no column
 * headers: there the cells go under each other.
 */
export function ReceiptList<Row extends ReceiptRow>({
  label,
  rows,
  empty,
  lastColumn,
  columns,
  cell,
}: {
  label: string;
  rows: Row[];
  empty: string;
  lastColumn: string;
  /** Grid columns from 768px: student, term and course, last column, arrow. */
  columns: string;
  cell: (row: Row) => React.ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-line" data-testid="receipt-list">
      <div
        aria-hidden
        className={`hidden gap-4 border-b border-line bg-canvas px-4 py-2 text-12 font-medium text-muted md:grid ${columns}`}
      >
        <span>Student</span>
        <span>Course and term</span>
        <span>{lastColumn}</span>
        <span />
      </div>
      <ul className="divide-y divide-line" aria-label={label}>
        {rows.map((row) => (
          <li key={row.id} data-testid="receipt-row">
            <StaffLink
              href={`/payments/receipts/${row.id}`}
              className={`group grid items-center gap-x-4 gap-y-0.5 px-4 py-2.5 transition-colors hover:bg-canvas ${columns}`}
            >
              <span className="min-w-0 break-words font-medium">{row.studentName}</span>
              <span className="min-w-0">
                <span className="block break-words max-md:text-12 max-md:text-muted">{row.courseNameEn}</span>
                <span className="block break-words text-12 text-muted">{row.termLabel}</span>
              </span>
              <span className="min-w-0 break-words text-12 text-muted">{cell(row)}</span>
              <ChevronRight aria-hidden className="hidden size-3.5 text-faint group-hover:text-brand md:block" />
            </StaffLink>
          </li>
        ))}
      </ul>
      {rows.length === 0 && <p className="px-4 py-6 text-center text-muted">{empty}</p>}
    </div>
  );
}
