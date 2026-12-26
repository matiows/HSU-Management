import { Message } from "@/components/form-parts";
import { StaffLink } from "@/components/staff-link";
import { RECEIPT_STATUS_LABELS } from "@/lib/payment-rules";
import type { ReceiptDetails } from "@/lib/payments";
import { USED_BEFORE } from "@/lib/receipt-warning-rules";

/**
 * The warning that this very file came in before, with a link to each time. At the top of the page and
 * not beside the review buttons: there a longer list would push them off the screen.
 */
export function UsedBefore({ receipts, linkClass }: { receipts: ReceiptDetails["usedBefore"]; linkClass: string }) {
  if (receipts.length === 0) return null;
  return (
    <Message type="warning" title={USED_BEFORE} testId="used-before">
      <ul className="space-y-1">
        {receipts.map(({ id, studentName, termLabel, status }) => (
          <li key={id} className="gap-x-3 lg:flex lg:items-baseline">
            {/* On small screens the room to tap reaches under the line below, so each name stays with its own. */}
            <StaffLink
              href={`/payments/receipts/${id}`}
              className={`${linkClass} relative inline-block max-w-full break-words max-lg:-mb-1.5 max-lg:py-1.5`}
            >
              {studentName}
            </StaffLink>
            <span className="block min-w-0 break-words text-12 text-muted">
              {termLabel} · {RECEIPT_STATUS_LABELS[status]}
            </span>
          </li>
        ))}
      </ul>
    </Message>
  );
}
