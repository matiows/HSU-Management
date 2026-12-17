"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import { Dialog, Field } from "@/components/form-parts";
import { SupportContacts, type SupportContactValues } from "@/components/support-contacts";
import { buttonClass, checkboxClass, inputClass, textareaClass } from "@/components/styles";
import type { Lang, Messages } from "@/i18n";
import {
  isValidEmailShape,
  isValidNewStudentPhone,
  parseNewStudentBasicInfo,
} from "@/lib/new-student-rules";
import { formatFeeAmount, validateReceiptFile } from "@/lib/payment-display-rules";
import {
  CAN_PAY_VALUES,
  EMPTY_SCHOLARSHIP_ANSWERS,
  SCHOLARSHIP_PARAGRAPH_MAX,
  SITUATION_VALUES,
  parseScholarshipAnswers,
  scholarshipCounterVisible,
  type ScholarshipAnswersDraft,
} from "@/lib/scholarship-rules";
import {
  checkNewFormDuplicateAction,
  createReceiptTempUploadAction,
  removeReceiptTempAction,
  submitNewFormAction,
} from "./actions";

export type WizardTerm = { id: string; label: string; fee: number };
export type WizardCourse = { id: string; nameAm: string; nameEn: string };
export type WizardBank = {
  id: string;
  bankName: string;
  accountName: string;
  accountNumber: string;
};

type BasicFields = {
  firstName: string;
  middleName: string;
  lastName: string;
  phone: string;
  email: string;
};

const EMPTY: BasicFields = {
  firstName: "",
  middleName: "",
  lastName: "",
  phone: "",
  email: "",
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

export function NewFormWizard({
  lang,
  t,
  course,
  terms,
  contacts,
  banks,
  paymentNoteAm,
  paymentNoteEn,
}: {
  lang: Lang;
  t: Messages;
  course: WizardCourse;
  terms: WizardTerm[];
  contacts: SupportContactValues;
  banks: WizardBank[];
  paymentNoteAm: string | null;
  paymentNoteEn: string | null;
}) {
  const router = useRouter();
  const scholarshipDialog = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [fields, setFields] = useState<BasicFields>(EMPTY);
  const [termId, setTermId] = useState(terms.length === 1 ? terms[0].id : "");
  const [bankAccountId, setBankAccountId] = useState("");
  const [wantsScholarship, setWantsScholarship] = useState(false);
  const [scholarshipAnswers, setScholarshipAnswers] = useState<ScholarshipAnswersDraft>(EMPTY_SCHOLARSHIP_ANSWERS);
  const [tempPath, setTempPath] = useState<string | null>(null);
  const [receiptName, setReceiptName] = useState<string | null>(null);
  const [receiptMimeType, setReceiptMimeType] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState(false);
  const [shownContacts, setShownContacts] = useState(contacts);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [submitted, setSubmitted] = useState(false);

  const courseName = lang === "am" ? course.nameAm : course.nameEn;
  const copy = t.newForm;
  const scholarshipCopy = copy.scholarshipStep;
  const selectedTerm = terms.find((term) => term.id === termId) ?? (terms.length === 1 ? terms[0] : null);
  const paymentNote = lang === "am" ? paymentNoteAm : paymentNoteEn;
  const receiptReady = Boolean(tempPath);
  const canLeaveStep2 =
    Boolean(termId) && !uploading && (wantsScholarship || receiptReady) && !pending && !submitted;
  const stepLabel =
    step === 1 ? copy.steps.basic : step === 2 ? copy.steps.course : copy.steps.scholarship;

  const feeText = useMemo(() => {
    if (!selectedTerm) return null;
    return formatFeeAmount(selectedTerm.fee, lang);
  }, [selectedTerm, lang]);

  function setField<K extends keyof BasicFields>(key: K, value: string) {
    setFields((prev) => ({ ...prev, [key]: value }));
    setFieldError(null);
    setDuplicate(false);
    setSubmitError(null);
  }

  async function onContactBlur(kind: "phone" | "email") {
    const value = fields[kind].trim();
    if (!value) return;
    if (kind === "phone" && !isValidNewStudentPhone(value)) {
      setFieldError(copy.errors.phone);
      return;
    }
    if (kind === "email" && !isValidEmailShape(value)) {
      setFieldError(copy.errors.email);
      return;
    }

    const result = await checkNewFormDuplicateAction(
      kind === "phone" ? { phone: value } : { email: value },
    );
    if (!result.ok) {
      setFieldError(kind === "phone" ? copy.errors.phone : copy.errors.email);
      return;
    }
    if (result.duplicate) {
      setDuplicate(true);
      setShownContacts(result.contacts);
      setFieldError(null);
    }
  }

  async function goToCourseStep() {
    const parsed = parseNewStudentBasicInfo(fields);
    if (!parsed.ok) {
      setFieldError(mapValidation(parsed.error, copy));
      return;
    }
    if (duplicate) return;

    const phoneCheck = await checkNewFormDuplicateAction({ phone: fields.phone });
    if (phoneCheck.ok && phoneCheck.duplicate) {
      setDuplicate(true);
      setShownContacts(phoneCheck.contacts);
      return;
    }
    const emailCheck = await checkNewFormDuplicateAction({ email: fields.email });
    if (emailCheck.ok && emailCheck.duplicate) {
      setDuplicate(true);
      setShownContacts(emailCheck.contacts);
      return;
    }

    setStep(2);
  }

  async function clearReceipt() {
    const previous = tempPath;
    setTempPath(null);
    setReceiptName(null);
    setReceiptMimeType(null);
    setReceiptError(null);
    if (previous) {
      void removeReceiptTempAction(previous);
    }
  }

  async function uploadReceipt(file: File) {
    setReceiptError(null);
    const mimeType = mimeFromFile(file);
    const validated = validateReceiptFile({ mimeType, sizeBytes: file.size });
    if (!validated.ok) {
      setReceiptError(
        validated.error === "FILE_TOO_LARGE" ? copy.errors.receiptTooLarge : copy.errors.receiptType,
      );
      return;
    }

    setUploading(true);
    try {
      if (tempPath) {
        void removeReceiptTempAction(tempPath);
        setTempPath(null);
        setReceiptName(null);
        setReceiptMimeType(null);
      }

      const signed = await createReceiptTempUploadAction({
        fileName: file.name,
        mimeType: validated.value.mimeType,
        sizeBytes: validated.value.sizeBytes,
      });
      if (!signed.ok) {
        setReceiptError(
          signed.error === "FILE_TOO_LARGE"
            ? copy.errors.receiptTooLarge
            : signed.error === "FILE_TYPE"
              ? copy.errors.receiptType
              : copy.errors.receiptUploadFailed,
        );
        return;
      }

      const put = await fetch(signed.value.signedUrl, {
        method: "PUT",
        headers: { "Content-Type": validated.value.mimeType },
        body: file,
      });
      if (!put.ok) {
        setReceiptError(copy.errors.receiptUploadFailed);
        return;
      }

      setTempPath(signed.value.path);
      setReceiptName(file.name);
      setReceiptMimeType(validated.value.mimeType);
    } catch {
      setReceiptError(copy.errors.receiptUploadFailed);
    } finally {
      setUploading(false);
    }
  }

  function onScholarshipCheckboxChange(checked: boolean) {
    setSubmitError(null);
    if (checked) {
      scholarshipDialog.current?.showModal();
      return;
    }
    setWantsScholarship(false);
    if (step === 3) setStep(2);
  }

  function confirmScholarship() {
    setWantsScholarship(true);
    scholarshipDialog.current?.close();
  }

  function cancelScholarshipConfirm() {
    setWantsScholarship(false);
    scholarshipDialog.current?.close();
  }

  function goToScholarshipStep() {
    if (!canLeaveStep2) {
      if (!termId) setSubmitError(copy.errors.term);
      else if (!wantsScholarship && !receiptReady) setSubmitError(copy.errors.receiptRequired);
      return;
    }
    if (!wantsScholarship) {
      onSubmitFromPayment();
      return;
    }
    setSubmitError(null);
    setStep(3);
  }

  function onSubmitFromPayment() {
    if (submitted || pending || uploading) return;
    if (!termId) {
      setSubmitError(copy.errors.term);
      return;
    }
    if (!wantsScholarship && !receiptReady) {
      setSubmitError(copy.errors.receiptRequired);
      return;
    }
    runSubmit(null);
  }

  function onSubmitFromScholarship() {
    if (submitted || pending) return;
    const parsed = parseScholarshipAnswers(scholarshipAnswers);
    if (!parsed.ok) {
      setSubmitError(
        parsed.error.endsWith("_LONG") ? copy.errors.scholarshipTooLong : copy.errors.scholarshipIncomplete,
      );
      return;
    }
    runSubmit(parsed.value);
  }

  function runSubmit(answers: import("@/lib/scholarship-rules").ScholarshipAnswers | null) {
    setSubmitted(true);
    startTransition(async () => {
      const result = await submitNewFormAction({
        ...fields,
        termId,
        wantsScholarship,
        bankAccountId: bankAccountId || null,
        tempReceiptPath: tempPath,
        originalReceiptName: receiptName,
        receiptMimeType,
        scholarshipAnswers: answers,
      });
      if (!result.ok) {
        setSubmitted(false);
        if (result.code === "DUPLICATE") {
          setDuplicate(true);
          setShownContacts(result.contacts);
          setStep(1);
          setSubmitError(null);
          return;
        }
        setSubmitError(result.code === "VALIDATION" ? mapValidation(result.error, copy) : result.error);
        setShownContacts(result.contacts);
        return;
      }
      router.push(result.thankYouPath);
    });
  }

  function setAnswer<K extends keyof ScholarshipAnswersDraft>(key: K, value: ScholarshipAnswersDraft[K]) {
    setScholarshipAnswers((prev) => ({ ...prev, [key]: value }));
    setSubmitError(null);
  }

  function paragraphField(
    key: "needReason" | "courseHelp" | "other",
    label: string,
    testId: string,
  ) {
    const value = scholarshipAnswers[key];
    const remaining = SCHOLARSHIP_PARAGRAPH_MAX - value.length;
    return (
      <Field label={label}>
        <textarea
          className={textareaClass}
          rows={4}
          maxLength={SCHOLARSHIP_PARAGRAPH_MAX}
          value={value}
          onChange={(e) => setAnswer(key, e.target.value)}
          data-testid={testId}
        />
        {scholarshipCounterVisible(value.length) && (
          <p className="text-12 text-muted" data-testid={`${testId}-counter`}>
            {remaining} {scholarshipCopy.charsLeft}
          </p>
        )}
      </Field>
    );
  }

  return (
    <section className="space-y-5" data-testid="new-form-wizard">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold text-brand">{t.pages.registerNew.title}</h1>
        <p className="text-13 text-muted">{stepLabel}</p>
      </header>

      {duplicate && (
        <div className="space-y-3 rounded-md border border-danger/30 bg-red-50 p-3" data-testid="duplicate-block">
          <p className="text-13 text-danger">{copy.duplicate.message}</p>
          <Link
            href="/register/existing"
            className="inline-block text-13 font-medium text-brand underline-offset-2 hover:underline"
            data-testid="existing-form-link"
          >
            {copy.duplicate.existingLink}
          </Link>
          <SupportContacts contacts={shownContacts} t={t.support} />
        </div>
      )}

      {step === 1 && (
        <div className="space-y-3">
          <Field label={copy.fields.firstName}>
            <input
              className={inputClass}
              name="firstName"
              autoComplete="given-name"
              value={fields.firstName}
              onChange={(e) => setField("firstName", e.target.value)}
              data-testid="field-first-name"
            />
          </Field>
          <Field label={copy.fields.middleName} hint={copy.fields.middleOrLastHint}>
            <input
              className={inputClass}
              name="middleName"
              autoComplete="additional-name"
              value={fields.middleName}
              onChange={(e) => setField("middleName", e.target.value)}
              data-testid="field-middle-name"
            />
          </Field>
          <Field label={copy.fields.lastName}>
            <input
              className={inputClass}
              name="lastName"
              autoComplete="family-name"
              value={fields.lastName}
              onChange={(e) => setField("lastName", e.target.value)}
              data-testid="field-last-name"
            />
          </Field>
          <Field label={copy.fields.phone}>
            <input
              className={inputClass}
              name="phone"
              type="tel"
              autoComplete="tel"
              value={fields.phone}
              onChange={(e) => setField("phone", e.target.value)}
              onBlur={() => void onContactBlur("phone")}
              data-testid="field-phone"
            />
          </Field>
          <Field label={copy.fields.email}>
            <input
              className={inputClass}
              name="email"
              type="email"
              autoComplete="email"
              value={fields.email}
              onChange={(e) => setField("email", e.target.value)}
              onBlur={() => void onContactBlur("email")}
              data-testid="field-email"
            />
          </Field>

          {fieldError && (
            <p role="alert" className="text-13 text-danger" data-testid="field-error">
              {fieldError}
            </p>
          )}

          <button
            type="button"
            className={buttonClass("primary")}
            onClick={() => void goToCourseStep()}
            disabled={duplicate}
            data-testid="continue-basic"
          >
            {copy.actions.continue}
          </button>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          <div className="space-y-1" data-testid="course-confirm">
            <p className="text-12 font-medium text-brand">{copy.courseStep.courseLabel}</p>
            <p className="text-15 text-foreground">{courseName}</p>
          </div>

          {terms.length === 1 ? (
            <div className="space-y-1" data-testid="term-confirm">
              <p className="text-12 font-medium text-brand">{copy.courseStep.termLabel}</p>
              <p className="text-15 text-foreground">{terms[0].label}</p>
              <p className="text-13 text-muted">{copy.courseStep.termConfirm}</p>
            </div>
          ) : (
            <Field label={copy.courseStep.pickTerm}>
              <select
                className={inputClass}
                name="termId"
                value={termId}
                onChange={(e) => {
                  setTermId(e.target.value);
                  setSubmitError(null);
                }}
                data-testid="term-picker"
              >
                <option value="">—</option>
                {terms.map((term) => (
                  <option key={term.id} value={term.id}>
                    {term.label}
                  </option>
                ))}
              </select>
            </Field>
          )}

          {/* Order: fee → note → banks → receipt → scholarship */}
          {feeText && (
            <div className="space-y-1" data-testid="fee-display">
              <p className="text-12 font-medium text-brand">{copy.courseStep.feeLabel}</p>
              <p className="text-15 text-foreground">{feeText}</p>
            </div>
          )}

          {paymentNote && (
            <p className="text-13 text-muted" data-testid="payment-note">
              {paymentNote}
            </p>
          )}

          <div className="space-y-2" data-testid="banks-block">
            <p className="text-12 font-medium text-brand">{copy.courseStep.banksHeading}</p>
            {banks.length === 0 ? (
              <p className="text-13 text-muted" data-testid="banks-empty">
                {copy.courseStep.banksEmpty}
              </p>
            ) : (
              <>
                <p className="text-13 text-muted">{copy.courseStep.banksHint}</p>
                <ul className="space-y-2" data-testid="banks-list">
                  {banks.map((bank) => (
                    <li key={bank.id} className="text-13 text-foreground" data-testid={`bank-${bank.id}`}>
                      <span className="font-medium">{bank.bankName}</span>
                      {" · "}
                      {bank.accountName}
                      {" · "}
                      {bank.accountNumber}
                    </li>
                  ))}
                </ul>
                <Field label={copy.courseStep.bankOptional}>
                  <select
                    className={inputClass}
                    name="bankAccountId"
                    value={bankAccountId}
                    onChange={(e) => setBankAccountId(e.target.value)}
                    data-testid="bank-picker"
                  >
                    <option value="">{copy.courseStep.bankNone}</option>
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
            <Field label={copy.courseStep.receiptLabel} hint={copy.courseStep.receiptHint}>
              <input
                className={inputClass}
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf,image/heic,image/heif,.heic,.heif"
                disabled={uploading}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void uploadReceipt(file);
                }}
                data-testid="receipt-input"
              />
            </Field>
            {uploading && (
              <p className="text-13 text-muted" data-testid="receipt-uploading">
                {copy.courseStep.receiptUploading}
              </p>
            )}
            {receiptReady && !uploading && (
              <div className="flex flex-wrap items-center gap-2" data-testid="receipt-ready">
                <p className="text-13 text-foreground">
                  {copy.courseStep.receiptReady}
                  {receiptName ? ` (${receiptName})` : ""}
                </p>
                <button
                  type="button"
                  className={buttonClass("secondary")}
                  onClick={() => document.querySelector<HTMLInputElement>('[data-testid="receipt-input"]')?.click()}
                  data-testid="receipt-replace"
                >
                  {copy.courseStep.receiptReplace}
                </button>
                <button
                  type="button"
                  className={buttonClass("secondary")}
                  onClick={() => void clearReceipt()}
                  data-testid="receipt-remove"
                >
                  {copy.courseStep.receiptRemove}
                </button>
              </div>
            )}
            {receiptError && (
              <p role="alert" className="text-13 text-danger" data-testid="receipt-error">
                {receiptError}
              </p>
            )}
          </div>

          <label className="flex items-start gap-2 text-13 text-foreground" data-testid="scholarship-tick">
            <input
              type="checkbox"
              className={checkboxClass}
              checked={wantsScholarship}
              onChange={(e) => onScholarshipCheckboxChange(e.target.checked)}
              data-testid="scholarship-checkbox"
            />
            <span>
              <span className="font-medium">{copy.courseStep.scholarshipLabel}</span>
              <span className="mt-0.5 block text-12 text-muted">{copy.courseStep.scholarshipHint}</span>
            </span>
          </label>

          {submitError && (
            <p role="alert" className="text-13 text-danger" data-testid="submit-error">
              {submitError}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={buttonClass("secondary")}
              onClick={() => {
                setStep(1);
                setSubmitError(null);
              }}
              data-testid="back-to-basic"
            >
              {copy.actions.back}
            </button>
            <button
              type="button"
              className={buttonClass("primary")}
              onClick={goToScholarshipStep}
              disabled={!canLeaveStep2}
              data-testid={wantsScholarship ? "continue-to-scholarship" : "submit-new-form"}
            >
              {wantsScholarship
                ? copy.actions.continue
                : pending || submitted
                  ? copy.actions.submitting
                  : copy.actions.submit}
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-4" data-testid="scholarship-step">
          <p className="text-13 text-muted" data-testid="scholarship-intro">
            {scholarshipCopy.intro}
          </p>

          <Field label={scholarshipCopy.situation}>
            <select
              className={inputClass}
              value={scholarshipAnswers.situation}
              onChange={(e) => setAnswer("situation", e.target.value as ScholarshipAnswersDraft["situation"])}
              data-testid="scholarship-situation"
            >
              <option value="">—</option>
              {SITUATION_VALUES.map((value) => (
                <option key={value} value={value}>
                  {scholarshipCopy.situationOptions[value]}
                </option>
              ))}
            </select>
          </Field>

          <Field label={scholarshipCopy.canPay}>
            <select
              className={inputClass}
              value={scholarshipAnswers.canPay}
              onChange={(e) => setAnswer("canPay", e.target.value as ScholarshipAnswersDraft["canPay"])}
              data-testid="scholarship-can-pay"
            >
              <option value="">—</option>
              {CAN_PAY_VALUES.map((value) => (
                <option key={value} value={value}>
                  {scholarshipCopy.canPayOptions[value]}
                </option>
              ))}
            </select>
          </Field>

          {paragraphField("needReason", scholarshipCopy.needReason, "scholarship-need-reason")}
          {paragraphField("courseHelp", scholarshipCopy.courseHelp, "scholarship-course-help")}
          {paragraphField("other", scholarshipCopy.other, "scholarship-other")}

          {submitError && (
            <p role="alert" className="text-13 text-danger" data-testid="submit-error">
              {submitError}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={buttonClass("secondary")}
              onClick={() => {
                setStep(2);
                setSubmitError(null);
              }}
              data-testid="back-to-payment"
            >
              {copy.actions.back}
            </button>
            <button
              type="button"
              className={buttonClass("primary")}
              onClick={onSubmitFromScholarship}
              disabled={pending || submitted}
              data-testid="submit-new-form"
            >
              {pending || submitted ? copy.actions.submitting : copy.actions.submit}
            </button>
          </div>
        </div>
      )}

      <Dialog
        dialogRef={scholarshipDialog}
        title={copy.courseStep.scholarshipConfirmTitle}
        onClose={() => {
          if (!wantsScholarship) setWantsScholarship(false);
        }}
      >
        <p className="text-muted" data-testid="scholarship-confirm-body">
          {copy.courseStep.scholarshipConfirmBody}
        </p>
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            className={buttonClass("secondary")}
            onClick={cancelScholarshipConfirm}
            data-testid="scholarship-confirm-cancel"
          >
            {copy.courseStep.scholarshipConfirmCancel}
          </button>
          <button
            type="button"
            className={buttonClass("primary")}
            onClick={confirmScholarship}
            data-testid="scholarship-confirm-yes"
          >
            {copy.courseStep.scholarshipConfirm}
          </button>
        </div>
      </Dialog>
    </section>
  );
}

function mapValidation(error: string, copy: Messages["newForm"]): string {
  switch (error) {
    case "Enter your first name.":
      return copy.errors.firstName;
    case "Enter your middle name or last name.":
      return copy.errors.middleOrLast;
    case "Enter your phone number.":
    case "Enter a phone number with at least 9 digits.":
      return copy.errors.phone;
    case "Enter your email address.":
    case "Enter a valid email address.":
      return copy.errors.email;
    default:
      return copy.errors.generic;
  }
}
