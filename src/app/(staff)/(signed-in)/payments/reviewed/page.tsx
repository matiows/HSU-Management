import { NoAccess } from "@/components/no-access";
import { Pager } from "@/components/pager";
import { reviewedText } from "@/lib/payment-rules";
import { listReviewedReceipts } from "@/lib/payments";
import { canAccess } from "@/lib/permissions";
import { reasonText } from "@/lib/staff-message-texts";
import { requireStaff } from "@/lib/staff-session";
import { asPage } from "@/lib/student-directory-rules";
import { NOT_TOLD } from "@/lib/student-message-rules";
import { PaymentsHeader } from "../payments-header";
import { ReceiptList } from "../receipt-list";

export default async function ReviewedReceiptsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "paymentReview")) return <NoAccess />;
  const { page } = await searchParams;
  const list = await listReviewedReceipts(asPage(Array.isArray(page) ? page[0] : page));

  return (
    <div className="space-y-5">
      <PaymentsHeader current="reviewed" />
      <ReceiptList
        label="Reviewed receipts"
        rows={list.rows}
        empty="No receipts reviewed yet."
        lastColumn="Reviewed"
        columns="md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_0.875rem]"
        cell={(row) => {
          const reason = reasonText(row);
          return (
            <>
              <span className="block">{reviewedText(row)}</span>
              {reason && <span className="block whitespace-pre-line">{reason}</span>}
              {row.told && (
                <span className={`block ${row.told === NOT_TOLD ? "font-medium text-foreground" : ""}`} data-testid="receipt-told">
                  {row.told}
                </span>
              )}
            </>
          );
        }}
      />
      <Pager list={list} href={(to) => (to > 1 ? `/payments/reviewed?page=${to}` : "/payments/reviewed")} />
    </div>
  );
}
