import Link from "next/link";
import { FormActions, FormError } from "@/components/form-parts";
import { SupportContacts, type SupportContactValues } from "@/components/support-contacts";
import { studentLinkClass } from "@/components/styles";
import type { Messages } from "@/i18n";
import type { ThanksLine } from "@/lib/payment-rules";

// Pieces shared by the New and Existing thank-you pages.

/**
 * The result of Save or Cancel, kept by the page rather than the edit block: saving closes the
 * form and reloads the summary, and a link that ran out turns the page read-only, so the block
 * holding the buttons may be gone or rebuilt by the time the result shows.
 */
export type ThanksNotice = { type: "success" | "error"; text: string; testId: "edit-saved" | "edit-error" | "cancel-error" };

/** The Edit response / Cancel registration buttons, with the latest result beside them. */
export function ThanksButtons({ notice, children }: { notice: ThanksNotice | null; children: React.ReactNode }) {
  return (
    <FormActions
      size="student"
      error={notice?.type === "error" ? notice.text : null}
      errorTestId={notice?.testId}
      success={notice?.type === "success" ? notice.text : null}
      successTestId={notice?.testId}
    >
      {children}
    </FormActions>
  );
}

/** Once the page is read-only the buttons are gone: an error from them shows where they were. */
export function ThanksLeftoverError({ notice }: { notice: ThanksNotice | null }) {
  if (notice?.type !== "error") return null;
  return <FormError size="student" message={notice.text} testId={notice.testId} />;
}

/**
 * The highlighted block that says where the payment and the scholarship stand (`thanksLines`), with
 * the link to the payment page while that still takes a receipt.
 */
export function ThanksStatusBlock({
  lines,
  paymentPath = null,
  t,
}: {
  lines: ThanksLine[];
  paymentPath?: string | null;
  t: Messages;
}) {
  if (lines.length === 0) return null;
  const copy = t.newForm.thanks;
  const text: Record<ThanksLine, string> = {
    confirmed: copy.statusConfirmed,
    receipt: copy.statusReceipt,
    scholarship: copy.statusScholarship,
    both: copy.statusBoth,
    claim: t.existingForm.thanks.statusClaim,
    unpaid: copy.statusUnpaid,
    declined: copy.statusDeclined,
  };
  return (
    <div
      className="space-y-1 rounded-md border border-gold bg-[#fffbea] px-3 py-2 text-15 font-medium text-brand"
      data-testid="thanks-status-block"
    >
      {lines.map((line) => (
        <p key={line} data-testid="thanks-status-line">
          {text[line]}
        </p>
      ))}
      {paymentPath && (
        <Link
          href={paymentPath}
          prefetch={false}
          className={`inline-flex min-h-11 items-center sm:min-h-10 ${studentLinkClass}`}
          data-testid="payment-page-link"
        >
          {copy.uploadReceipt}
        </Link>
      )}
    </div>
  );
}

/** One line of the summary: name, term, course, … */
export function SummaryRow({ label, value, note }: { label: string; value: string; note?: string | null }) {
  return (
    <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
      <dt className="shrink-0 font-medium text-brand sm:w-28">{label}</dt>
      <dd className="min-w-0 break-words text-foreground">
        {value}
        {note && (
          <span className="block text-13 text-muted" data-testid="term-note">
            {note}
          </span>
        )}
      </dd>
    </div>
  );
}

/** After cancelling: the cancelled line as the heading, a link back to the same form, contacts. */
export function CancelledPage({
  t,
  form,
  contacts,
  testId,
}: {
  t: Messages;
  form: "new" | "existing";
  contacts: SupportContactValues;
  testId: string;
}) {
  const back =
    form === "new"
      ? { href: "/register/new", label: t.existingForm.search.newFormLink }
      : { href: "/register/existing", label: t.newForm.duplicate.existingLink };
  return (
    <section className="space-y-4" data-testid={testId}>
      <h1 className="text-2xl font-semibold text-brand" data-testid="thanks-cancelled">
        {t.newForm.thanks.cancelled}
      </h1>
      <Link
        href={back.href}
        className={`inline-flex min-h-11 items-center text-15 font-medium sm:min-h-10 ${studentLinkClass}`}
        data-testid="back-to-form"
      >
        {back.label}
      </Link>
      <SupportContacts contacts={contacts} t={t.support} />
    </section>
  );
}
