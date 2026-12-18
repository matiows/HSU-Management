"use client";

import { useState } from "react";
import { Dialog, Field } from "@/components/form-parts";
import { studentButtonClass, studentCheckboxClass, studentInputClass, studentTextareaClass } from "@/components/styles";
import type { Messages } from "@/i18n";
import { validateReceiptFile } from "@/lib/payment-display-rules";
import {
  CAN_PAY_VALUES,
  SCHOLARSHIP_PARAGRAPH_MAX,
  SITUATION_VALUES,
  scholarshipCounterVisible,
  type ScholarshipAnswersDraft,
} from "@/lib/scholarship-rules";
import type { ScholarshipErrorTexts } from "./form-errors";
import { createReceiptTempUploadAction, removeReceiptTempAction } from "./receipt-actions";

// Payment block, confirm popups and scholarship questions shared by the New
// and Existing student forms.

export type WizardBank = {
  id: string;
  bankName: string;
  accountName: string;
  accountNumber: string;
};

function mimeFromFile(file: File): string {
  if (file.type) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".heic") || lower.endsWith(".heif")) return "image/heic";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  return "";
}

export type ReceiptUpload = ReturnType<typeof useReceiptUpload>;

/** An uploaded receipt, as kept through a language switch. */
export type SavedReceipt = {
  tempPath: string | null;
  receiptName: string | null;
  receiptMimeType: string | null;
};

export function receiptToSave({ tempPath, receiptName, receiptMimeType }: ReceiptUpload): SavedReceipt {
  return { tempPath, receiptName, receiptMimeType };
}

/** One receipt in private Storage `tmp/`: upload, replace, remove. */
export function useReceiptUpload(errors: Messages["newForm"]["errors"], saved?: SavedReceipt) {
  const [tempPath, setTempPath] = useState<string | null>(saved?.tempPath ?? null);
  const [receiptName, setReceiptName] = useState<string | null>(saved?.receiptName ?? null);
  const [receiptMimeType, setReceiptMimeType] = useState<string | null>(saved?.receiptMimeType ?? null);
  const [uploading, setUploading] = useState(false);
  const [receiptError, setReceiptError] = useState<string | null>(null);

  function forget() {
    setTempPath(null);
    setReceiptName(null);
    setReceiptMimeType(null);
  }

  function clear() {
    const previous = tempPath;
    forget();
    setReceiptError(null);
    if (previous) void removeReceiptTempAction(previous);
  }

  async function upload(file: File) {
    setReceiptError(null);
    const mimeType = mimeFromFile(file);
    const validated = validateReceiptFile({ mimeType, sizeBytes: file.size });
    if (!validated.ok) {
      setReceiptError(validated.error === "FILE_TOO_LARGE" ? errors.receiptTooLarge : errors.receiptType);
      return;
    }

    setUploading(true);
    try {
      if (tempPath) {
        void removeReceiptTempAction(tempPath);
        forget();
      }

      const signed = await createReceiptTempUploadAction({
        fileName: file.name,
        mimeType: validated.value.mimeType,
        sizeBytes: validated.value.sizeBytes,
      });
      if (!signed.ok) {
        setReceiptError(
          signed.error === "FILE_TOO_LARGE"
            ? errors.receiptTooLarge
            : signed.error === "FILE_TYPE"
              ? errors.receiptType
              : errors.receiptUploadFailed,
        );
        return;
      }

      const put = await fetch(signed.value.signedUrl, {
        method: "PUT",
        headers: { "Content-Type": validated.value.mimeType },
        body: file,
      });
      if (!put.ok) {
        setReceiptError(errors.receiptUploadFailed);
        return;
      }

      setTempPath(signed.value.path);
      setReceiptName(file.name);
      setReceiptMimeType(validated.value.mimeType);
    } catch {
      setReceiptError(errors.receiptUploadFailed);
    } finally {
      setUploading(false);
    }
  }

  return {
    tempPath,
    receiptName,
    receiptMimeType,
    uploading,
    receiptError,
    ready: Boolean(tempPath),
    upload,
    clear,
  };
}

/** Fee → why-we-charge note → banks → receipt upload (order decided for the New form). */
export function PaymentBlock({
  copy,
  feeText,
  paymentNote,
  banks,
  bankAccountId,
  onBankChange,
  receipt,
  receiptMissing,
}: {
  copy: Messages["newForm"]["courseStep"];
  feeText: string | null;
  paymentNote: string | null;
  banks: WizardBank[];
  bankAccountId: string;
  onBankChange: (id: string) => void;
  receipt: ReceiptUpload;
  /** Shown under the receipt field after a submit that still needs one. */
  receiptMissing?: string | null;
}) {
  return (
    <>
      {feeText && (
        <div className="space-y-1" data-testid="fee-display">
          <p className="text-14 font-medium text-brand">{copy.feeLabel}</p>
          <p className="text-15 text-foreground">{feeText}</p>
        </div>
      )}

      {paymentNote && (
        <p className="text-14 text-muted" data-testid="payment-note">
          {paymentNote}
        </p>
      )}

      <div className="space-y-2" data-testid="banks-block">
        <p className="text-14 font-medium text-brand">{copy.banksHeading}</p>
        {banks.length === 0 ? (
          <p className="text-14 text-muted" data-testid="banks-empty">
            {copy.banksEmpty}
          </p>
        ) : (
          <>
            <p className="text-14 text-muted">{copy.banksHint}</p>
            <ul className="space-y-2" data-testid="banks-list">
              {banks.map((bank) => (
                <li key={bank.id} className="text-14 text-foreground" data-testid={`bank-${bank.id}`}>
                  <span className="font-medium">{bank.bankName}</span>
                  {" · "}
                  {bank.accountName}
                  {" · "}
                  {bank.accountNumber}
                </li>
              ))}
            </ul>
            <Field size="student" label={copy.bankOptional}>
              <select
                className={studentInputClass}
                name="bankAccountId"
                value={bankAccountId}
                onChange={(e) => onBankChange(e.target.value)}
                data-testid="bank-picker"
              >
                <option value="">{copy.bankNone}</option>
                {banks.map((bank) => (
                  <option key={bank.id} value={bank.id}>
                    {bank.bankName}
                  </option>
                ))}
              </select>
            </Field>
          </>
        )}
      </div>

      <div className="space-y-2" data-testid="receipt-block">
        <Field
          size="student"
          label={copy.receiptLabel}
          hint={copy.receiptHint}
          error={receipt.receiptError ?? receiptMissing}
          errorTestId="receipt-error"
        >
          {(field) => (
            <input
              {...field}
              className={`${studentInputClass} py-2 sm:py-1.5`}
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf,image/heic,image/heif,.heic,.heif"
              disabled={receipt.uploading}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void receipt.upload(file);
              }}
              data-testid="receipt-input"
            />
          )}
        </Field>
        {receipt.uploading && (
          <p className="text-14 text-muted" data-testid="receipt-uploading">
            {copy.receiptUploading}
          </p>
        )}
        {receipt.ready && !receipt.uploading && (
          <div className="flex flex-wrap items-center gap-2" data-testid="receipt-ready">
            <p className="text-14 text-foreground">
              {copy.receiptReady}
              {receipt.receiptName ? ` (${receipt.receiptName})` : ""}
            </p>
            <button
              type="button"
              className={studentButtonClass("secondary")}
              onClick={() => document.querySelector<HTMLInputElement>('[data-testid="receipt-input"]')?.click()}
              data-testid="receipt-replace"
            >
              {copy.receiptReplace}
            </button>
            <button
              type="button"
              className={studentButtonClass("secondary")}
              onClick={receipt.clear}
              data-testid="receipt-remove"
            >
              {copy.receiptRemove}
            </button>
          </div>
        )}
      </div>
    </>
  );
}

/** A tick with a label and a short line under it. */
export function TickBox({
  label,
  hint,
  checked,
  disabled = false,
  onChange,
  testId,
  hintTestId,
}: {
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  testId: string;
  hintTestId?: string;
}) {
  return (
    <label
      className={`flex min-h-11 items-start gap-2.5 py-1 text-14 ${disabled ? "text-faint" : "text-foreground"}`}
      data-testid={testId.replace(/-checkbox$/, "-tick")}
    >
      <input
        type="checkbox"
        className={studentCheckboxClass}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        data-testid={testId}
      />
      <span>
        <span className="font-medium">{label}</span>
        <span className="mt-0.5 block text-13 text-muted" data-testid={hintTestId}>
          {hint}
        </span>
      </span>
    </label>
  );
}

/** Confirm popup for a tick: it stays ticked only after Confirm. */
export function TickConfirmDialog({
  dialogRef,
  title,
  body,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  testIdPrefix,
}: {
  dialogRef: React.RefObject<HTMLDialogElement | null>;
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  testIdPrefix: string;
}) {
  return (
    <Dialog size="student" dialogRef={dialogRef} title={title}>
      <p className="text-muted" data-testid={`${testIdPrefix}-body`}>
        {body}
      </p>
      <div className="flex justify-end gap-2 pt-1">
        <button
          type="button"
          className={studentButtonClass("secondary")}
          onClick={() => {
            onCancel();
            dialogRef.current?.close();
          }}
          data-testid={`${testIdPrefix}-cancel`}
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          className={studentButtonClass("primary")}
          onClick={() => {
            onConfirm();
            dialogRef.current?.close();
          }}
          data-testid={`${testIdPrefix}-yes`}
        >
          {confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}

/** The five scholarship questions (intro, two choices, three paragraphs). */
export function ScholarshipQuestions({
  copy,
  answers,
  onChange,
  errors = {},
}: {
  copy: Messages["newForm"]["scholarshipStep"];
  answers: ScholarshipAnswersDraft;
  onChange: <K extends keyof ScholarshipAnswersDraft>(key: K, value: ScholarshipAnswersDraft[K]) => void;
  errors?: ScholarshipErrorTexts;
}) {
  function paragraphField(key: "needReason" | "courseHelp" | "other", label: string, testId: string) {
    const value = answers[key];
    return (
      <Field size="student" label={label} error={errors[key]}>
        {(field) => (
          <>
            <textarea
              {...field}
              className={studentTextareaClass}
              rows={4}
              maxLength={SCHOLARSHIP_PARAGRAPH_MAX}
              value={value}
              onChange={(e) => onChange(key, e.target.value)}
              data-testid={testId}
            />
            {scholarshipCounterVisible(value.length) && (
              <p className="text-13 text-muted" data-testid={`${testId}-counter`}>
                {SCHOLARSHIP_PARAGRAPH_MAX - value.length} {copy.charsLeft}
              </p>
            )}
          </>
        )}
      </Field>
    );
  }

  return (
    <>
      <p className="text-14 text-muted" data-testid="scholarship-intro">
        {copy.intro}
      </p>

      <Field size="student" label={copy.situation} error={errors.situation}>
        {(field) => (
          <select
            {...field}
            className={studentInputClass}
            value={answers.situation}
            onChange={(e) => onChange("situation", e.target.value as ScholarshipAnswersDraft["situation"])}
            data-testid="scholarship-situation"
          >
            <option value="">—</option>
            {SITUATION_VALUES.map((value) => (
              <option key={value} value={value}>
                {copy.situationOptions[value]}
              </option>
            ))}
          </select>
        )}
      </Field>

      <Field size="student" label={copy.canPay} error={errors.canPay}>
        {(field) => (
          <select
            {...field}
            className={studentInputClass}
            value={answers.canPay}
            onChange={(e) => onChange("canPay", e.target.value as ScholarshipAnswersDraft["canPay"])}
            data-testid="scholarship-can-pay"
          >
            <option value="">—</option>
            {CAN_PAY_VALUES.map((value) => (
              <option key={value} value={value}>
                {copy.canPayOptions[value]}
              </option>
            ))}
          </select>
        )}
      </Field>

      {paragraphField("needReason", copy.needReason, "scholarship-need-reason")}
      {paragraphField("courseHelp", copy.courseHelp, "scholarship-course-help")}
      {paragraphField("other", copy.other, "scholarship-other")}
    </>
  );
}
