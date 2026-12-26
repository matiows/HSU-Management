import { TabbedHeader } from "@/components/page-header";
import { countReceiptsToReview } from "@/lib/payments";

/** "Payment review" title with its tabs, and how many receipts wait. */
export async function PaymentsHeader({ current }: { current: "review" | "reviewed" }) {
  return (
    <TabbedHeader
      title="Payment review"
      description="Receipts from students. A registration counts as paid once its receipt is approved."
      tabs={[
        { key: "review", label: "To review", href: "/payments", count: await countReceiptsToReview() },
        { key: "reviewed", label: "Reviewed", href: "/payments/reviewed" },
      ]}
      current={current}
    />
  );
}
