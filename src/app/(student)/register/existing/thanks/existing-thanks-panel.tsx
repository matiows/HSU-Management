"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Dropdown } from "@/components/dropdown";
import { Dialog, FormActions, Message } from "@/components/form-parts";
import { SupportContacts } from "@/components/support-contacts";
import { studentButtonClass } from "@/components/styles";
import type { Lang, Messages } from "@/i18n";
import type { ExistingEditChoices, ExistingThankYouView } from "@/lib/existing-student-edit";
import { selectedCardAfterTermChange, type ExistingThanksLine } from "@/lib/existing-student-rules";
import { formatFeeAmount } from "@/lib/payment-display-rules";
import { useFocusFirstError } from "../../shared/form-errors";
import {
  PaymentBlock,
  TickBox,
  TickConfirmDialog,
  useReceiptUpload,
  type WizardBank,
} from "../../shared/payment-parts";
import { clearSavedForm } from "../../shared/saved-form";
import { termNote, termOptions } from "../../shared/term-options";
import {
  CancelledPage,
  ThanksButtons,
  ThanksLeftoverError,
  ThanksStatusBlock,
  type ThanksNotice,
} from "../../shared/thanks-parts";
import { CourseCards } from "../course-cards";
import { cancelExistingThanksAction, editExistingThanksAction } from "./actions";

type Shown = Extract<ExistingThankYouView, { status: "editable" | "readonly" }>;

export function ExistingThanksPanel({
  lang,
  t,
  token,
  view,
  banks,
  paymentNoteAm,
  paymentNoteEn,
}: {
  lang: Lang;
  t: Messages;
  token: string;
  view: ExistingThankYouView;
  banks: WizardBank[];
  paymentNoteAm: string | null;
  paymentNoteEn: string | null;
}) {
  const copy = t.newForm.thanks;
  const [justCancelled, setJustCancelled] = useState(false);
  const [notice, setNotice] = useState<ThanksNotice | null>(null);

  if (justCancelled) {
    return <CancelledPage t={t} form="existing" contacts={view.contacts} testId="existing-form-thanks" />;
  }

  if (view.status === "missing") {
    return (
      <section className="space-y-4" data-testid="existing-form-thanks">
        <h1 className="text-2xl font-semibold text-brand">{copy.title}</h1>
        <p className="text-15 text-muted" data-testid="thanks-status">
          {copy.missing}
        </p>
        <SupportContacts contacts={view.contacts} t={t.support} />
      </section>
    );
  }

  const { summary, termStart } = view;
  return (
    <section className="space-y-5" data-testid="existing-form-thanks">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold text-brand">{copy.title}</h1>
        <p className="text-15 text-muted" data-testid="thanks-status">
          {view.status === "editable" ? copy.received : copy.readonly}
        </p>
      </header>

      {view.statusLines.length > 0 && (
        <ThanksStatusBlock>
          {view.statusLines.map((line) => (
            <p key={line} data-testid="thanks-status-line">
              {statusLine(line, t)}
            </p>
          ))}
        </ThanksStatusBlock>
      )}

      <dl className="space-y-2 rounded-md border border-line p-3 text-14" data-testid="thanks-summary">
        <SummaryRow label={copy.summary.name} value={summary.fullName} />
        {summary.email.trim() && <SummaryRow label={copy.summary.email} value={summary.email} />}
        <SummaryRow
          label={copy.summary.term}
          value={summary.termLabel}
          note={termStart && termNote(termStart, t.newForm.courseStep)}
        />
        <SummaryRow label={copy.summary.course} value={lang === "am" ? summary.courseNameAm : summary.courseNameEn} />
      </dl>

      <SupportContacts contacts={view.contacts} t={t.support} />

      {view.status === "editable" && view.edit ? (
        <EditableBlock
          // Fresh state from the server after every save.
          key={editKey(view)}
          lang={lang}
          t={t}
          token={token}
          edit={view.edit}
          banks={banks}
          paymentNote={lang === "am" ? paymentNoteAm : paymentNoteEn}
          notice={notice}
          onNotice={setNotice}
          onCancelled={() => setJustCancelled(true)}
        />
      ) : (
        <ThanksLeftoverError notice={notice} />
      )}
    </section>
  );
}

function editKey(view: Shown) {
  const e = view.edit;
  return e ? [e.termId, e.courseId, e.hasScholarship, e.hasReceipt].join(":") : "readonly";
}

function statusLine(line: ExistingThanksLine, t: Messages) {
  switch (line) {
    case "receipt":
      return t.newForm.thanks.statusReceipt;
    case "scholarship":
      return t.newForm.thanks.statusScholarship;
    case "both":
      return t.newForm.thanks.statusBoth;
    case "claim":
      return t.existingForm.thanks.statusClaim;
  }
}

function SummaryRow({ label, value, note }: { label: string; value: string; note?: string | null }) {
  return (
    <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
      <dt className="shrink-0 font-medium text-brand sm:w-28">{label}</dt>
      <dd className="break-words text-foreground">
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

/** Edit term, course or the scholarship tick; cancel. Feedback, answers and receipt stay as sent. */
function EditableBlock({
  lang,
  t,
  token,
  edit,
  banks,
  paymentNote,
  notice,
  onNotice,
  onCancelled,
}: {
  lang: Lang;
  t: Messages;
  token: string;
  edit: ExistingEditChoices;
  banks: WizardBank[];
  paymentNote: string | null;
  notice: ThanksNotice | null;
  onNotice: (notice: ThanksNotice | null) => void;
  onCancelled: () => void;
}) {
  const router = useRouter();
  const copy = t.newForm.thanks;
  const existing = t.existingForm;
  const [editing, setEditing] = useState(false);
  const [termId, setTermId] = useState(edit.termId);
  const [courseId, setCourseId] = useState<string | null>(edit.courseId);
  const [hasScholarship, setHasScholarship] = useState(edit.hasScholarship);
  const [bankAccountId, setBankAccountId] = useState("");
  /** Save was clicked with something missing: show each field's message until it is fixed. */
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const receipt = useReceiptUpload(t.newForm.errors);
  const { scope, focusFirstError } = useFocusFirstError<HTMLDivElement>();
  const cancelDialog = useRef<HTMLDialogElement>(null);
  const tickDialog = useRef<HTMLDialogElement>(null);

  // The current term may be missing from the choices (e.g. nothing else to offer): term and course stay as they are.
  const term = edit.terms.find((x) => x.id === termId) ?? null;
  const cards = term?.cards ?? [];
  const needsReceipt = !hasScholarship && !edit.hasApplication && !edit.hasReceipt;
  const fee = term?.fee ?? edit.fee;
  const courseMissing = Boolean(term) && !cards.some((c) => c.courseId === courseId);
  const receiptMissing = needsReceipt && !receipt.ready;

  function chooseTerm(id: string) {
    setTermId(id);
    setError(null);
    setCourseId(selectedCardAfterTermChange(edit.terms.find((x) => x.id === id)?.cards ?? [], courseId));
  }

  /** Hides the form and drops everything that wasn't saved, an uploaded receipt included. */
  function closeEdit() {
    setTermId(edit.termId);
    setCourseId(edit.courseId);
    setHasScholarship(edit.hasScholarship);
    setBankAccountId("");
    receipt.clear();
    setAttempted(false);
    setError(null);
    setEditing(false);
  }

  function save() {
    if (pending || receipt.uploading) return;
    setError(null);
    if (courseMissing || receiptMissing) {
      setAttempted(true);
      focusFirstError();
      return;
    }
    startTransition(async () => {
      const result = await editExistingThanksAction(token, {
        termId: term ? termId : edit.termId,
        courseId: term && courseId ? courseId : edit.courseId,
        hasScholarship,
        bankAccountId: needsReceipt ? bankAccountId || null : null,
        tempReceiptPath: needsReceipt ? receipt.tempPath : null,
        originalReceiptName: needsReceipt ? receipt.receiptName : null,
        receiptMimeType: needsReceipt ? receipt.receiptMimeType : null,
      });
      if (!result.ok) {
        if (result.code === "EXPIRED") {
          // The page turns read-only and the form goes: the page shows the error instead.
          onNotice({ type: "error", text: editError(result.code, result.error, t), testId: "edit-error" });
          router.refresh();
          return;
        }
        setError(editError(result.code, result.error, t));
        if (result.code.startsWith("INELIGIBLE")) router.refresh();
        return;
      }
      setError(null);
      setEditing(false);
      onNotice({ type: "success", text: copy.saved, testId: "edit-saved" });
      router.refresh();
    });
  }

  function confirmCancel() {
    onNotice(null);
    startTransition(async () => {
      const result = await cancelExistingThanksAction(token);
      cancelDialog.current?.close();
      if (!result.ok) {
        // Shown beside Cancel registration (it used to go to the edit form, hidden while that was closed).
        onNotice({
          type: "error",
          text: result.code === "EXPIRED" ? existing.thanks.expired : copy.missing,
          testId: "cancel-error",
        });
        router.refresh();
        return;
      }
      clearSavedForm("existing");
      onCancelled();
    });
  }

  return (
    <div className="space-y-3">
      {editing && (
        <div ref={scope} className="space-y-4 rounded-md border border-line p-3" data-testid="edit-form">
          <h2 className="text-lg font-semibold text-brand">{copy.editHeading}</h2>
          {edit.terms.length > 1 && term ? (
            <Dropdown
              size="student"
              name="termId"
              label={t.newForm.courseStep.termLabel}
              options={termOptions(edit.terms, t.newForm.courseStep)}
              value={termId}
              onChange={chooseTerm}
              testId="edit-term"
            />
          ) : null}

          {term && (
            <CourseCards
              lang={lang}
              copy={existing.courseStep}
              cards={cards}
              selectedCourseId={courseId}
              onSelect={(id) => {
                setCourseId(id);
                setError(null);
              }}
              error={attempted && courseMissing ? existing.errors.course : null}
            />
          )}

          <TickBox
            label={existing.courseStep.hasScholarshipLabel}
            hint={existing.courseStep.hasScholarshipWarning}
            checked={hasScholarship}
            disabled={edit.hasApplication}
            onChange={(checked) => {
              setError(null);
              if (checked) tickDialog.current?.showModal();
              else setHasScholarship(false);
            }}
            testId="has-scholarship-checkbox"
            hintTestId="has-scholarship-warning"
          />

          {needsReceipt && (
            <div className="space-y-4" data-testid="untick-receipt">
              <Message type="info" size="student" testId="untick-receipt-note">
                {existing.thanks.untickNeedsReceipt}
              </Message>
              <PaymentBlock
                copy={t.newForm.courseStep}
                feeText={formatFeeAmount(fee, lang)}
                paymentNote={paymentNote}
                banks={banks}
                bankAccountId={bankAccountId}
                onBankChange={setBankAccountId}
                receipt={receipt}
                receiptMissing={attempted && receiptMissing ? existing.thanks.untickNeedsReceipt : null}
              />
            </div>
          )}

          <FormActions size="student" error={error} errorTestId="edit-error">
            <button type="button" className={studentButtonClass("primary")} disabled={pending || receipt.uploading} onClick={save} data-testid="save-edit">
              {pending ? copy.saving : copy.save}
            </button>
            <button type="button" className={studentButtonClass("secondary")} disabled={pending || receipt.uploading} onClick={closeEdit} data-testid="close-edit">
              {copy.close}
            </button>
          </FormActions>
        </div>
      )}

      <ThanksButtons notice={notice}>
        {!editing && (
          <button
            type="button"
            className={studentButtonClass("secondary")}
            onClick={() => {
              onNotice(null);
              setEditing(true);
            }}
            data-testid="edit-response"
          >
            {copy.editResponse}
          </button>
        )}
        <button
          type="button"
          className={studentButtonClass("danger")}
          disabled={pending}
          onClick={() => cancelDialog.current?.showModal()}
          data-testid="cancel-registration"
        >
          {copy.cancel}
        </button>
      </ThanksButtons>

      <Dialog size="student" dialogRef={cancelDialog} title={copy.cancelConfirmTitle}>
        <p className="text-muted">{copy.cancelConfirmBody}</p>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className={studentButtonClass("secondary")} onClick={() => cancelDialog.current?.close()}>
            {copy.cancelAbort}
          </button>
          <button type="button" className={studentButtonClass("danger")} onClick={confirmCancel} data-testid="confirm-cancel">
            {copy.cancelConfirm}
          </button>
        </div>
      </Dialog>

      <TickConfirmDialog
        dialogRef={tickDialog}
        title={existing.courseStep.hasScholarshipConfirmTitle}
        body={existing.courseStep.hasScholarshipConfirmBody}
        confirmLabel={existing.courseStep.hasScholarshipConfirm}
        cancelLabel={t.newForm.courseStep.scholarshipConfirmCancel}
        onConfirm={() => setHasScholarship(true)}
        onCancel={() => setHasScholarship(false)}
        testIdPrefix="has-scholarship-confirm"
      />
    </div>
  );
}

function editError(code: string, error: string, t: Messages): string {
  if (code === "EXPIRED") return t.existingForm.thanks.expired;
  if (code === "INELIGIBLE_TERM" || code === "INELIGIBLE_COURSE") return t.existingForm.errors.choiceChanged;
  if (error === "RECEIPT_REQUIRED") return t.existingForm.thanks.untickNeedsReceipt;
  return t.newForm.errors.generic;
}
