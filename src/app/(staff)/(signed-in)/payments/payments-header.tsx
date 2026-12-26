import { TabbedHeader } from "@/components/page-header";
import { countNotPaid } from "@/lib/not-paid";
import { countReceiptsToReview } from "@/lib/payments";

/** "Payment review" title with its tabs, how many receipts wait, and how many students still have to pay. */
export async function PaymentsHeader({ current }: { current: "review" | "not-paid" | "reviewed" }) {
  const [toReview, notPaid] = await Promise.all([countReceiptsToReview(), countNotPaid()]);
  return (
    <TabbedHeader
      title="Payment review"
      description="Receipts from students. A registration counts as paid once its receipt is approved."
      tabs={[
        { key: "review", label: "To review", href: "/payments", count: toReview },
        { key: "not-paid", label: "Not paid", href: "/payments/not-paid", count: notPaid },
        { key: "reviewed", label: "Reviewed", href: "/payments/reviewed" },
      ]}
      current={current}
    />
  );
}
