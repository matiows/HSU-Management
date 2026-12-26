import { DoneNotice } from "@/components/done-notice";
import { NoAccess } from "@/components/no-access";
import { waitedText } from "@/lib/payment-rules";
import { listReceiptsToReview } from "@/lib/payments";
import { canAccess } from "@/lib/permissions";
import { requireStaff } from "@/lib/staff-session";
import { PaymentsHeader } from "./payments-header";
import { ReceiptList } from "./receipt-list";

export default async function ReceiptsToReviewPage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "paymentReview")) return <NoAccess />;
  const now = new Date();
  const rows = await listReceiptsToReview();
  const { done } = await searchParams;

  return (
    <div className="space-y-5">
      <PaymentsHeader current="review" />
      <DoneNotice message={done === "all-reviewed" ? "All receipts are reviewed." : undefined} />
      <ReceiptList
        label="Receipts to review"
        rows={rows}
        empty="No receipts to review."
        lastColumn="Waiting"
        columns="md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_8rem_0.875rem]"
        cell={(row) => (
          <>
            <span className="md:sr-only">Waiting </span>
            {waitedText(row.receivedAt, now)}
          </>
        )}
      />
    </div>
  );
}
