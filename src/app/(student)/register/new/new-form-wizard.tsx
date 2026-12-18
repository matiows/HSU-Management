"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import { Field } from "@/components/form-parts";
import { SupportContacts, type SupportContactValues } from "@/components/support-contacts";
import { studentButtonClass, studentInputClass, studentLinkClass } from "@/components/styles";
import type { Lang, Messages } from "@/i18n";
import { newFormErrorText } from "@/lib/new-form-messages";
import {
  basicInfoErrors,
  isValidEmailShape,
  isValidNewStudentPhone,
  type BasicInfoField,
} from "@/lib/new-student-rules";
import { formatFeeAmount } from "@/lib/payment-display-rules";
import {
  EMPTY_SCHOLARSHIP_ANSWERS,
  parseScholarshipAnswers,
  type ScholarshipAnswers,
  type ScholarshipAnswersDraft,
} from "@/lib/scholarship-rules";
import {
  FormErrorLine,
  scholarshipErrorTexts,
  useFocusFirstError,
  useShowOnAppear,
  useTopOnChange,
} from "../shared/form-errors";
import {
  PaymentBlock,
  ScholarshipQuestions,
  TickBox,
  TickConfirmDialog,
  receiptToSave,
  useReceiptUpload,
  type SavedReceipt,
  type WizardBank,
} from "../shared/payment-parts";
import { clearSavedForm, useSavedForm, useSaveOnLanguageSwitch } from "../shared/saved-form";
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

/** Which of the basic-info checks a field belongs to. */
const ERROR_OF: Record<keyof BasicFields, BasicInfoField> = {
  firstName: "firstName",
  middleName: "middleOrLast",
  lastName: "middleOrLast",
  phone: "phone",
  email: "email",
};

type Step = 1 | 2 | 3;

const EMPTY: BasicFields = {
  firstName: "",
  middleName: "",
  lastName: "",
  phone: "",
  email: "",
};

type WizardProps = {
  lang: Lang;
  t: Messages;
  course: WizardCourse;
  terms: WizardTerm[];
  contacts: SupportContactValues;
  banks: WizardBank[];
  paymentNoteAm: string | null;
  paymentNoteEn: string | null;
};

/** What a language switch keeps. */
type SavedNewForm = {
  step: Step;
  fields: BasicFields;
  termId: string;
  bankAccountId: string;
  wantsScholarship: boolean;
  scholarshipAnswers: ScholarshipAnswersDraft;
  receipt: SavedReceipt;
};

export function NewFormWizard(props: WizardProps) {
  const saved = useSavedForm<SavedNewForm>("new");
  return <WizardSteps key={saved ? "restored" : "empty"} {...props} saved={saved} />;
}

function WizardSteps({
  lang,
  t,
  course,
  terms,
  contacts,
  banks,
  paymentNoteAm,
  paymentNoteEn,
  saved,
}: WizardProps & { saved: SavedNewForm | null }) {
  const router = useRouter();
  const scholarshipDialog = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<Step>(saved?.step ?? 1);
  const [fields, setFields] = useState<BasicFields>(saved?.fields ?? EMPTY);
  const [termId, setTermId] = useState(
    terms.length === 1 ? terms[0].id : (terms.find((term) => term.id === saved?.termId)?.id ?? ""),
  );
  const [bankAccountId, setBankAccountId] = useState(
    banks.find((bank) => bank.id === saved?.bankAccountId)?.id ?? "",
  );
  const [wantsScholarship, setWantsScholarship] = useState(saved?.wantsScholarship ?? false);
  const [scholarshipAnswers, setScholarshipAnswers] = useState<ScholarshipAnswersDraft>(
    saved?.scholarshipAnswers ?? EMPTY_SCHOLARSHIP_ANSWERS,
  );
  const [fieldErrors, setFieldErrors] = useState<BasicInfoField[]>([]);
  /** Submit was clicked on step 2 or 3 with something missing: show each field's message until it is fixed. */
  const [attempted, setAttempted] = useState(false);
  const [duplicate, setDuplicate] = useState(false);
  const [shownContacts, setShownContacts] = useState(contacts);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  const [pending, startTransition] = useTransition();
  const [submitted, setSubmitted] = useState(false);

  const courseName = lang === "am" ? course.nameAm : course.nameEn;
  const copy = t.newForm;
  const receipt = useReceiptUpload(copy.errors, saved?.receipt);
  const { tempPath, receiptName, receiptMimeType, uploading } = receipt;
  const selectedTerm = terms.find((term) => term.id === termId) ?? (terms.length === 1 ? terms[0] : null);
  const paymentNote = lang === "am" ? paymentNoteAm : paymentNoteEn;
  const paymentOk = wantsScholarship || receipt.ready;
  const busy = pending || submitted;
  useSaveOnLanguageSwitch<SavedNewForm>("new", () =>
    busy
      ? null
      : { step, fields, termId, bankAccountId, wantsScholarship, scholarshipAnswers, receipt: receiptToSave(receipt) },
  );
  const { scope, focusFirstError } = useFocusFirstError<HTMLElement>();
  useTopOnChange(step);
  const duplicateNotice = useShowOnAppear<HTMLDivElement>(duplicate);
  const stepLabel =
    step === 1 ? copy.steps.basic : step === 2 ? copy.steps.course : copy.steps.scholarship;

  const feeText = useMemo(() => {
    if (!selectedTerm) return null;
    return formatFeeAmount(selectedTerm.fee, lang);
  }, [selectedTerm, lang]);

  function errorFor(field: BasicInfoField) {
    return fieldErrors.includes(field) ? copy.errors[field] : null;
  }

  function markField(field: BasicInfoField, wrong: boolean) {
    setFieldErrors((prev) => [...prev.filter((x) => x !== field), ...(wrong ? [field] : [])]);
  }

  function goTo(next: Step) {
    setStep(next);
    setAttempted(false);
    clearSubmitError();
  }

  function clearSubmitError() {
    setSubmitError(null);
    setClosed(false);
  }

  function setField(key: keyof BasicFields, value: string) {
    setFields((prev) => ({ ...prev, [key]: value }));
    markField(ERROR_OF[key], false);
    setDuplicate(false);
  }

  async function onContactBlur(kind: "phone" | "email") {
    const value = fields[kind].trim();
    if (!value) return;
    if (kind === "phone" && !isValidNewStudentPhone(value)) {
      markField("phone", true);
      return;
    }
    if (kind === "email" && !isValidEmailShape(value)) {
      markField("email", true);
      return;
    }

    const result = await checkNewFormDuplicateAction(
      kind === "phone" ? { phone: value } : { email: value },
    );
    if (!result.ok) {
      markField(kind, true);
      return;
    }
    if (result.duplicate) {
      setDuplicate(true);
      setShownContacts(result.contacts);
    }
  }

  async function goToCourseStep() {
    const problems = basicInfoErrors(fields);
    setFieldErrors(problems);
    if (problems.length > 0) {
      focusFirstError();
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

    goTo(2);
  }

  function onScholarshipCheckboxChange(checked: boolean) {
    clearSubmitError();
    if (checked) {
      scholarshipDialog.current?.showModal();
      return;
    }
    setWantsScholarship(false);
  }

  function showFieldErrors() {
    setAttempted(true);
    clearSubmitError();
    focusFirstError();
  }

  function leaveCourseStep() {
    if (busy || uploading) return;
    if (!termId || !paymentOk) {
      showFieldErrors();
      return;
    }
    if (wantsScholarship) goTo(3);
    else runSubmit(null);
  }

  function onSubmitFromScholarship() {
    if (busy) return;
    const parsed = parseScholarshipAnswers(scholarshipAnswers);
    if (!parsed.ok) {
      showFieldErrors();
      return;
    }
    runSubmit(parsed.value);
  }

  function runSubmit(answers: ScholarshipAnswers | null) {
    clearSubmitError();
    setSubmitted(true);
    startTransition(async () => {
      try {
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
        if (result.ok) {
          clearSavedForm("new");
          router.push(result.thankYouPath);
          return;
        }
        setSubmitted(false);
        setShownContacts(result.contacts);
        if (result.code === "DUPLICATE") {
          setDuplicate(true);
          goTo(1);
          return;
        }
        setSubmitError(newFormErrorText(result, t));
        setClosed(result.code === "UNAVAILABLE");
      } catch {
        setSubmitted(false);
        setSubmitError(copy.errors.generic);
      }
    });
  }

  function setAnswer<K extends keyof ScholarshipAnswersDraft>(key: K, value: ScholarshipAnswersDraft[K]) {
    setScholarshipAnswers((prev) => ({ ...prev, [key]: value }));
    clearSubmitError();
  }

  const submitErrorBlock = submitError && (
    <div className="space-y-3">
      <FormErrorLine message={submitError} testId="submit-error" />
      {closed && <SupportContacts contacts={shownContacts} t={t.support} />}
    </div>
  );

  return (
    <section ref={scope} className="space-y-5" data-testid="new-form-wizard">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold text-brand">{t.pages.registerNew.title}</h1>
        <p className="text-14 text-muted">{stepLabel}</p>
      </header>

      {step === 1 && (
        <div className="space-y-3">
          <Field size="student" label={copy.fields.firstName} error={errorFor("firstName")}>
            {(field) => (
              <input
                {...field}
                className={studentInputClass}
                name="firstName"
                autoComplete="given-name"
                value={fields.firstName}
                onChange={(e) => setField("firstName", e.target.value)}
                data-testid="field-first-name"
              />
            )}
          </Field>
          <Field size="student" label={copy.fields.middleName} hint={copy.fields.middleOrLastHint} error={errorFor("middleOrLast")}>
            {(field) => (
              <input
                {...field}
                className={studentInputClass}
                name="middleName"
                autoComplete="additional-name"
                value={fields.middleName}
                onChange={(e) => setField("middleName", e.target.value)}
                data-testid="field-middle-name"
              />
            )}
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
          <Field size="student" label={copy.fields.phone} error={errorFor("phone")}>
            {(field) => (
              <input
                {...field}
                className={studentInputClass}
                name="phone"
                type="tel"
                autoComplete="tel"
                value={fields.phone}
                onChange={(e) => setField("phone", e.target.value)}
                onBlur={() => void onContactBlur("phone")}
                data-testid="field-phone"
              />
            )}
          </Field>
          <Field size="student" label={copy.fields.email} error={errorFor("email")}>
            {(field) => (
              <input
                {...field}
                className={studentInputClass}
                name="email"
                type="email"
                autoComplete="email"
                value={fields.email}
                onChange={(e) => setField("email", e.target.value)}
                onBlur={() => void onContactBlur("email")}
                data-testid="field-email"
              />
            )}
          </Field>

          {duplicate && (
            <div
              ref={duplicateNotice}
              className="space-y-3 rounded-md border border-danger/30 bg-red-50 p-3"
              data-testid="duplicate-block"
            >
              <p role="alert" className="text-14 text-danger">
                {copy.duplicate.message}
              </p>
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

          <button
            type="button"
            className={studentButtonClass("primary")}
            // Keep the cursor in the field while pressing: a field error appearing
            // on blur would push this button away before the click lands.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void goToCourseStep()}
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
            <Field
              size="student"
              label={copy.courseStep.pickTerm}
              error={attempted && !termId ? copy.errors.term : null}
            >
              {(field) => (
                <select
                  {...field}
                  className={studentInputClass}
                  name="termId"
                  value={termId}
                  onChange={(e) => {
                    setTermId(e.target.value);
                    clearSubmitError();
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
              )}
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
            receiptMissing={attempted && !paymentOk ? copy.errors.receiptRequired : null}
          />

          <TickBox
            label={copy.courseStep.scholarshipLabel}
            hint={copy.courseStep.scholarshipHint}
            checked={wantsScholarship}
            onChange={onScholarshipCheckboxChange}
            testId="scholarship-checkbox"
          />

          {submitErrorBlock}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={studentButtonClass("secondary")}
              onClick={() => goTo(1)}
              data-testid="back-to-basic"
            >
              {copy.actions.back}
            </button>
            <button
              type="button"
              className={studentButtonClass("primary")}
              onClick={leaveCourseStep}
              disabled={busy || uploading}
              data-testid={wantsScholarship ? "continue-to-scholarship" : "submit-new-form"}
            >
              {wantsScholarship
                ? copy.actions.continue
                : busy
                  ? copy.actions.submitting
                  : copy.actions.submit}
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-4" data-testid="scholarship-step">
          <ScholarshipQuestions
            copy={copy.scholarshipStep}
            answers={scholarshipAnswers}
            onChange={setAnswer}
            errors={attempted ? scholarshipErrorTexts(scholarshipAnswers, copy.errors) : undefined}
          />

          {submitErrorBlock}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={studentButtonClass("secondary")}
              onClick={() => goTo(2)}
              data-testid="back-to-payment"
            >
              {copy.actions.back}
            </button>
            <button
              type="button"
              className={studentButtonClass("primary")}
              onClick={onSubmitFromScholarship}
              disabled={busy}
              data-testid="submit-new-form"
            >
              {busy ? copy.actions.submitting : copy.actions.submit}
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
