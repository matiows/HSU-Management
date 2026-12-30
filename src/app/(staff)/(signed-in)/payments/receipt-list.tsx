import { ReviewList } from "@/components/review-list";
import type { ReceiptRow } from "@/lib/payments";

/** Receipts as rows that open the receipt; `cell` fills the last column. */
export function ReceiptList<Row extends ReceiptRow>({
  lastColumn,
  cell,
  ...list
}: {
  label: string;
  rows: Row[];
  empty: string;
  lastColumn: string;
  /** Grid columns from 768px: student, term and course, last column, arrow. */
  columns: string;
  cell: (row: Row) => React.ReactNode;
}) {
  return <ReviewList {...list} href={(row) => `/payments/receipts/${row.id}`} cells={[{ title: lastColumn, cell }]} testId="receipt" />;
}
