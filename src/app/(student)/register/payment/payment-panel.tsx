"use client";

import { useState, useTransition } from "react";
import { FormActions } from "@/components/form-parts";
import { studentButtonClass } from "@/components/styles";
import { SupportContacts } from "@/components/support-contacts";
import type { Lang, Messages } from "@/i18n";
import { formatFeeAmount } from "@/lib/payment-display-rules";
import type { PaymentPageView } from "@/lib/payment-page";
import { useFocusFirstError, useTopOnChange } from "../shared/form-errors";
import { PaymentBlock, receiptToSave, useReceiptUpload, type SavedReceipt, type WizardBank } from "../shared/payment-parts";
import { useSavedForm, useSaveOnLanguageSwitch } from "../shared/saved-form";
import { termNote } from "../shared/term-options";
import { SummaryRow, ThanksStatusBlock } from "../shared/thanks-parts";
import { sendPaymentReceiptAction } from "./actions";

type PanelProps = {
  lang: Lang;
  t: Messages;
  token: string;
  view: PaymentPageView;
  banks: WizardBank[];
  paymentNote: string | null;
};

/** The student's own payment page: what they pay for, and the receipt upload while it is still due. */
export function PaymentPanel(props: PanelProps) {
  const { lang, t, view } = props;
  const copy = t.newForm;
  /** A receipt was refused because none is taken any more. */
  const [closed, setClosed] = useState(false);
  // The page that came with that refusal can still ask for one (`statusForStudent`): then it says
  // nothing about the payment any more, like a page that takes none.
  const status = closed && (view.status === "upload" || view.status === "declined") ? "received" : view.status;
  useTopOnChange(status);

  if (view.status === "missing") {
    return (
      <section className="space-y-4" data-testid="payment-page">
        <h1 className="text-2xl font-semibold text-brand">{t.paymentPage.title}</h1>
        <p className="text-15 text-muted" data-testid="payment-status">
          {copy.thanks.missing}
        </p>
        <SupportContacts contacts={view.contacts} t={t.support} />
      </section>
    );
  }

  const { summary, termStart } = view;
  return (
    <section className="space-y-5" data-testid="payment-page">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold text-brand">{t.paymentPage.title}</h1>
        {status === "received" && (
          <p className="text-15 text-muted" data-testid="payment-status">
            {copy.thanks.received}
          </p>
        )}
      </header>

      {status === "review" && <ThanksStatusBlock lines={["receipt"]} t={t} />}
      {status === "declined" && <ThanksStatusBlock lines={["declined"]} t={t} />}
      {status === "paid" && <ThanksStatusBlock lines={["confirmed"]} t={t} />}

      <dl className="space-y-2 rounded-md border border-line p-3 text-14" data-testid="payment-summary">
        <SummaryRow label={copy.thanks.summary.name} value={summary.fullName} />
        <SummaryRow
          label={copy.thanks.summary.term}
          value={summary.termLabel}
          note={termStart && termNote(termStart, copy.courseStep)}
        />
        <SummaryRow label={copy.thanks.summary.course} value={lang === "am" ? summary.courseNameAm : summary.courseNameEn} />
      </dl>

      {(status === "upload" || status === "declined") && (
        <ReceiptForm {...props} amountDue={view.amountDue} onClosed={() => setClosed(true)} />
      )}

      <SupportContacts contacts={view.contacts} t={t.support} />
    </section>
  );
}

type SavedPayment = { bankAccountId: string; receipt: SavedReceipt };
type FormProps = Omit<PanelProps, "view"> & { amountDue: number; onClosed: () => void };

function ReceiptForm(props: FormProps) {
  const saved = useSavedForm<SavedPayment>("payment");
  return <Form key={saved ? "restored" : "empty"} {...props} saved={saved} />;
}

function Form({ lang, t, token, banks, paymentNote, amountDue, onClosed, saved }: FormProps & { saved: SavedPayment | null }) {
  const [bankAccountId, setBankAccountId] = useState(banks.find((bank) => bank.id === saved?.bankAccountId)?.id ?? "");
  /** Send was clicked without a receipt: say so under the field until there is one. */
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const receipt = useReceiptUpload(t.newForm.errors, saved?.receipt);
  const { scope, focusFirstError } = useFocusFirstError<HTMLDivElement>();

  useSaveOnLanguageSwitch<SavedPayment>("payment", () =>
    pending ? null : { bankAccountId, receipt: receiptToSave(receipt) },
  );

  function send() {
    if (pending || receipt.uploading) return;
    setError(null);
    if (!receipt.ready) {
      setAttempted(true);
      focusFirstError();
      return;
    }
    startTransition(async () => {
      try {
        const result = await sendPaymentReceiptAction(token, {
          bankAccountId: bankAccountId || null,
          tempReceiptPath: receipt.tempPath,
          originalReceiptName: receipt.receiptName,
          receiptMimeType: receipt.receiptMimeType,
        });
        // Sent, or no longer possible: the page that came with the answer says how it stands.
        if (result.ok) return;
        if (result.code === "CLOSED") onClosed();
        else setError(t.newForm.errors.generic);
      } catch {
        setError(t.newForm.errors.generic);
      }
    });
  }

  return (
    <div ref={scope} className="space-y-4" data-testid="payment-form">
      <PaymentBlock
        copy={t.newForm.courseStep}
        feeText={formatFeeAmount(amountDue, lang)}
        paymentNote={paymentNote}
        banks={banks}
        bankAccountId={bankAccountId}
        onBankChange={setBankAccountId}
        receipt={receipt}
        receiptMissing={attempted && !receipt.ready ? t.existingForm.errors.receiptRequired : null}
      />
      <FormActions size="student" error={error} errorTestId="payment-error">
        <button
          type="button"
          className={studentButtonClass("primary")}
          onClick={send}
          disabled={pending || receipt.uploading}
          data-testid="send-receipt"
        >
          {pending ? t.newForm.actions.submitting : t.paymentPage.send}
        </button>
      </FormActions>
    </div>
  );
}
