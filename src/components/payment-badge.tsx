import { StatusBadge } from "@/components/page-header";
import { PAYMENT_STATE_LABELS, type PaymentState } from "@/lib/payment-rules";

const TONES: Record<PaymentState, React.ComponentProps<typeof StatusBadge>["tone"]> = {
  PAID: "success",
  COVERED: "success",
  TO_REVIEW: "warning",
  DECLINED: "danger",
  NOT_PAID: "danger",
  WAITING_FOR_SCHOLARSHIP: "neutral",
};

/** Where a payment stands, in the words and colours used everywhere for staff. */
export function PaymentBadge({ state }: { state: PaymentState }) {
  return <StatusBadge tone={TONES[state]}>{PAYMENT_STATE_LABELS[state]}</StatusBadge>;
}
