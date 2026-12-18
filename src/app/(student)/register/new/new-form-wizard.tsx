"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import { Field } from "@/components/form-parts";
import { SupportContacts, type SupportContactValues } from "@/components/support-contacts";
import { studentButtonClass, studentInputClass, studentLinkClass } from "@/components/styles";
import type { Lang, Messages } from "@/i18n";
import {
  isValidEmailShape,
  isValidNewStudentPhone,
  parseNewStudentBasicInfo,
} from "@/lib/new-student-rules";
import { formatFeeAmount } from "@/lib/payment-display-rules";
import {
  EMPTY_SCHOLARSHIP_ANSWERS,
  parseScholarshipAnswers,
  type ScholarshipAnswersDraft,
} from "@/lib/scholarship-rules";
import {
  PaymentBlock,
  ScholarshipQuestions,
  TickBox,
  TickConfirmDialog,
  useReceiptUpload,
  type WizardBank,
} from "../shared/payment-parts";
import { checkNewFormDuplicateAction, submitNewFormAction } from "./actions";

export type WizardTerm = { id: string; label: string; fee: number };
export type WizardCourse = { id: string; nameAm: string; nameEn: string };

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
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState(false);
  const [shownContacts, setShownContacts] = useState(contacts);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [submitted, setSubmitted] = useState(false);

  const courseName = lang === "am" ? course.nameAm : course.nameEn;
  const copy = t.newForm;
  const receipt = useReceiptUpload(copy.errors);
  const { tempPath, receiptName, receiptMimeType, uploading } = receipt;
  const selectedTerm = terms.find((term) => term.id === termId) ?? (terms.length === 1 ? terms[0] : null);
  const paymentNote = lang === "am" ? paymentNoteAm : paymentNoteEn;
  const receiptReady = receipt.ready;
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

  function onScholarshipCheckboxChange(checked: boolean) {
    setSubmitError(null);
    if (checked) {
      scholarshipDialog.current?.showModal();
      return;
    }
    setWantsScholarship(false);
    if (step === 3) setStep(2);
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

  return (
    <section className="space-y-5" data-testid="new-form-wizard">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold text-brand">{t.pages.registerNew.title}</h1>
        <p className="text-14 text-muted">{stepLabel}</p>
      </header>

      {duplicate && (
        <div className="space-y-3 rounded-md border border-danger/30 bg-red-50 p-3" data-testid="duplicate-block">
          <p className="text-14 text-danger">{copy.duplicate.message}</p>
          <Link
            href="/register/existing"
            className={`inline-flex min-h-11 items-center text-14 font-medium sm:min-h-10 ${studentLinkClass}`}
            data-testid="existing-form-link"
          >
            {copy.duplicate.existingLink}
          </Link>
          <SupportContacts contacts={shownContacts} t={t.support} />
        </div>
      )}

      {step === 1 && (
        <div className="space-y-3">
          <Field size="student" label={copy.fields.firstName}>
            <input
              className={studentInputClass}
              name="firstName"
              autoComplete="given-name"
              value={fields.firstName}
              onChange={(e) => setField("firstName", e.target.value)}
              data-testid="field-first-name"
            />
          </Field>
          <Field size="student" label={copy.fields.middleName} hint={copy.fields.middleOrLastHint}>
            <input
              className={studentInputClass}
              name="middleName"
              autoComplete="additional-name"
              value={fields.middleName}
              onChange={(e) => setField("middleName", e.target.value)}
              data-testid="field-middle-name"
            />
          </Field>
          <Field size="student" label={copy.fields.lastName}>
            <input
              className={studentInputClass}
              name="lastName"
              autoComplete="family-name"
              value={fields.lastName}
              onChange={(e) => setField("lastName", e.target.value)}
              data-testid="field-last-name"
            />
          </Field>
          <Field size="student" label={copy.fields.phone}>
            <input
              className={studentInputClass}
              name="phone"
              type="tel"
              autoComplete="tel"
              value={fields.phone}
              onChange={(e) => setField("phone", e.target.value)}
              onBlur={() => void onContactBlur("phone")}
              data-testid="field-phone"
            />
          </Field>
          <Field size="student" label={copy.fields.email}>
            <input
              className={studentInputClass}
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
            <p role="alert" className="text-14 text-danger" data-testid="field-error">
              {fieldError}
            </p>
          )}

          <button
            type="button"
            className={studentButtonClass("primary")}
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
            <p className="text-14 font-medium text-brand">{copy.courseStep.courseLabel}</p>
            <p className="text-15 text-foreground">{courseName}</p>
          </div>

          {terms.length === 1 ? (
            <div className="space-y-1" data-testid="term-confirm">
              <p className="text-14 font-medium text-brand">{copy.courseStep.termLabel}</p>
              <p className="text-15 text-foreground">{terms[0].label}</p>
              <p className="text-14 text-muted">{copy.courseStep.termConfirm}</p>
            </div>
          ) : (
            <Field size="student" label={copy.courseStep.pickTerm}>
              <select
                className={studentInputClass}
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
          <PaymentBlock
            copy={copy.courseStep}
            feeText={feeText}
            paymentNote={paymentNote}
            banks={banks}
            bankAccountId={bankAccountId}
            onBankChange={setBankAccountId}
            receipt={receipt}
          />

          <TickBox
            label={copy.courseStep.scholarshipLabel}
            hint={copy.courseStep.scholarshipHint}
            checked={wantsScholarship}
            onChange={onScholarshipCheckboxChange}
            testId="scholarship-checkbox"
          />

          {submitError && (
            <p role="alert" className="text-14 text-danger" data-testid="submit-error">
              {submitError}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={studentButtonClass("secondary")}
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
              className={studentButtonClass("primary")}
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
          <ScholarshipQuestions copy={copy.scholarshipStep} answers={scholarshipAnswers} onChange={setAnswer} />

          {submitError && (
            <p role="alert" className="text-14 text-danger" data-testid="submit-error">
              {submitError}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={studentButtonClass("secondary")}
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
              className={studentButtonClass("primary")}
              onClick={onSubmitFromScholarship}
              disabled={pending || submitted}
              data-testid="submit-new-form"
            >
              {pending || submitted ? copy.actions.submitting : copy.actions.submit}
            </button>
          </div>
        </div>
      )}

      <TickConfirmDialog
        dialogRef={scholarshipDialog}
        title={copy.courseStep.scholarshipConfirmTitle}
        body={copy.courseStep.scholarshipConfirmBody}
        confirmLabel={copy.courseStep.scholarshipConfirm}
        cancelLabel={copy.courseStep.scholarshipConfirmCancel}
        onConfirm={() => setWantsScholarship(true)}
        onCancel={() => setWantsScholarship(false)}
        testIdPrefix="scholarship-confirm"
      />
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
