import { ExternalLink } from "lucide-react";
import { ActionMessages, MessageSlot } from "@/components/action-messages";
import { DoneNotice } from "@/components/done-notice";
import { Message } from "@/components/form-parts";
import { NoAccess } from "@/components/no-access";
import { PageHeader, StatusBadge } from "@/components/page-header";
import { StaffLink } from "@/components/staff-link";
import { StudentMessageBox } from "@/components/student-message-box";
import { buttonClass } from "@/components/styles";
import { formatAddis } from "@/lib/catalog-rules";
import { openScholarshipText } from "@/lib/decline-rules";
import { formatFeeAmount } from "@/lib/payment-display-rules";
import { bankText, coveredReceiptText, reviewedText } from "@/lib/payment-rules";
import { getReceipt } from "@/lib/payments";
import { canAccess } from "@/lib/permissions";
import { CHECK_COURSE } from "@/lib/receipt-warning-rules";
import { RECEIPT_WITH_SCHOLARSHIP } from "@/lib/scholarship-cover-rules";
import { siteAddress } from "@/lib/site-address";
import { declineReasonOptions, reasonText } from "@/lib/staff-message-texts";
import { requireStaff } from "@/lib/staff-session";
import { contactOrNotOnFile } from "@/lib/student-directory-rules";
import { alreadyToldText } from "@/lib/student-message-rules";
import { receiptMessage } from "@/lib/student-messages";
import { undoOffer } from "@/lib/undo-approval";
import { OpenReceipt, ReceiptGate } from "./receipt-gate";
import { ReceiptPicture } from "./receipt-picture";
import { BackToReviewButton, ReviewForm } from "./review-form";
import { UndoApproval } from "./undo-approval";
import { UsedBefore } from "./used-before";

const STATUS_TONES = { PENDING: "warning", APPROVED: "success", DECLINED: "danger" } as const;

const NEXT_ONE = {
  approved: "Receipt approved. This is the next one.",
  declined: "Receipt declined. This is the next one.",
};

const textLink = "font-medium underline decoration-line underline-offset-4 hover:decoration-brand";

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 border-b border-line py-2 last:border-b-0">
      <dt className="text-12 leading-5 text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-brand">{children}</dd>
    </div>
  );
}

export default async function ReceiptPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ done?: string }>;
}) {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "paymentReview")) return <NoAccess />;
  const receipt = await getReceipt((await params).id);
  if (!receipt) {
    return <PageHeader title="Receipt not found" description="The student may have cancelled this registration." />;
  }

  const { done } = await searchParams;
  const { student } = receipt;
  const file = `/payments/receipts/${receipt.id}/file`;
  const review = reviewedText(receipt);
  const reason = reasonText(receipt);
  const scholarship = openScholarshipText(receipt.openScholarship);
  const message = await receiptMessage(staff.id, receipt.id, await siteAddress());
  const undo = await undoOffer(staff.id, receipt.id);

  return (
    <ActionMessages>
      <ReceiptGate key={receipt.id} isPdf={receipt.isPdf}>
        <div className="space-y-5" data-testid="receipt-page">
          <PageHeader title={`Receipt from ${student.name}`}>
            <div className="pt-1" data-testid="receipt-status">
              <StatusBadge tone={receipt.covered && !review ? "success" : STATUS_TONES[receipt.status]}>{receipt.statusLabel}</StatusBadge>
            </div>
          </PageHeader>
          <DoneNotice message={done === "approved" || done === "declined" ? NEXT_ONE[done] : undefined} />
          <UsedBefore receipts={receipt.usedBefore} linkClass={textLink} />

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
            <section aria-label="Receipt" className="min-w-0 space-y-3">
              {receipt.isPdf ? (
                <p className="text-muted">This receipt is a PDF.</p>
              ) : (
                <div className="rounded-lg border border-line bg-canvas p-2">
                  <ReceiptPicture src={file} alt={`Receipt from ${student.name}`} />
                </div>
              )}
              <OpenReceipt href={file} className={buttonClass("secondary")}>
                <ExternalLink aria-hidden className="size-3.5" />
                {receipt.isPdf ? "Open the PDF in a new tab" : "Open in a new tab"}
              </OpenReceipt>
            </section>

            {/* Stays beside a tall receipt while the page scrolls. Once reviewed it can be taller than the screen, so it scrolls along. */}
            <div className={`min-w-0 space-y-4 lg:self-start ${review || receipt.covered ? "" : "lg:sticky lg:top-[calc(var(--bar-height)+1rem)]"}`}>
              <dl className="rounded-lg border border-line px-3 py-1" data-testid="receipt-details">
                <Detail label="Amount due">
                  <span className="text-15 font-semibold">{formatFeeAmount(receipt.amountDue, "en")}</span>
                </Detail>
                <Detail label="Student">
                  <StaffLink href={`/students/${student.id}`} className={textLink}>
                    {student.name}
                  </StaffLink>
                </Detail>
                <Detail label="Phone">{contactOrNotOnFile(student.phone)}</Detail>
                <Detail label="Email">{contactOrNotOnFile(student.email)}</Detail>
                <Detail label="Term">{receipt.termLabel}</Detail>
                <Detail label="Course">{receipt.courseNameEn}</Detail>
                <Detail label="Bank">{bankText(receipt.bank)}</Detail>
                <Detail label="Came in">{formatAddis(receipt.receivedAt)}</Detail>
              </dl>

              {receipt.checkCourse && (
                <Message type="warning" testId="check-course">
                  {CHECK_COURSE}
                </Message>
              )}
              {receipt.covered && (
                <Message type="warning" testId="covered-receipt">
                  {coveredReceiptText(receipt.status)}
                </Message>
              )}
              {receipt.needsAdmin && (
                <Message type="warning" testId="receipt-needs-admin">
                  <p>{RECEIPT_WITH_SCHOLARSHIP}</p>
                  {canAccess(staff.role, "scholarshipReview") && (
                    <StaffLink href={`/students/${student.id}#scholarship`} className={`inline-block ${textLink} max-md:py-1.5`}>
                      Open the student&apos;s scholarship
                    </StaffLink>
                  )}
                </Message>
              )}
              {scholarship && !receipt.covered && (
                <Message type="info" testId="open-scholarship">
                  {scholarship}
                </Message>
              )}

              <div className="space-y-2">
                {review && (
                  <div className="space-y-0.5" data-testid="receipt-review">
                    <p>{review}</p>
                    {reason && <p className="whitespace-pre-line break-words">{reason}</p>}
                  </div>
                )}
                {!review && !receipt.covered && (
                  <ReviewForm
                    receiptId={receipt.id}
                    seen={{ amountDue: receipt.amountDue, termCourseId: receipt.termCourseId }}
                    reasons={declineReasonOptions()}
                  />
                )}
                {receipt.canGoBack && <BackToReviewButton receiptId={receipt.id} />}
                {review && undo && (
                  <UndoApproval
                    receiptId={receipt.id}
                    offer={undo}
                    studentName={student.name}
                    courseNameEn={receipt.courseNameEn}
                    termLabel={receipt.termLabel}
                  />
                )}
                {/* Also once it waits again: whoever reviews it next may have to tell them it was a mistake. */}
                {receipt.toldDeclined && !receipt.covered && (receipt.canGoBack || !review) && (
                  <Message type="warning" testId="already-told">
                    {alreadyToldText(receipt.toldDeclined)}
                  </Message>
                )}
                <MessageSlot slot="receipt" testId="receipt-message" />
              </div>

              {message && (
                <section aria-labelledby="student-message" className="space-y-2">
                  <h2 id="student-message" className="font-semibold">
                    Message to the student
                  </h2>
                  <p className="text-12 text-muted">The site doesn&apos;t send it. Copy it or open it in your email app.</p>
                  {/* Starts over when the review or the student's details changed, so nobody sends an old text. */}
                  <StudentMessageBox key={message.texts.en.body} message={message} />
                </section>
              )}

              {receipt.earlier.length > 0 && (
                <section aria-labelledby="earlier-receipts" className="space-y-1">
                  <h2 id="earlier-receipts" className="font-semibold">
                    Earlier receipts
                  </h2>
                  <ul className="divide-y divide-line rounded-lg border border-line" data-testid="earlier-receipts">
                    {receipt.earlier.map((earlier) => (
                      <li key={earlier.id} className="px-3 py-2">
                        <StaffLink href={`/payments/receipts/${earlier.id}`} className={textLink}>
                          {formatAddis(earlier.receivedAt)}
                        </StaffLink>
                        <p className="break-words text-12 text-muted">{reviewedText(earlier) ?? earlier.statusLabel}</p>
                        {earlier.status === "DECLINED" && (
                          <p className="whitespace-pre-line break-words text-12 text-muted">{reasonText(earlier)}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          </div>
        </div>
      </ReceiptGate>
    </ActionMessages>
  );
}
