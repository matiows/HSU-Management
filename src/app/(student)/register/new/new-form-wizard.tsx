"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Field } from "@/components/form-parts";
import { SupportContacts, type SupportContactValues } from "@/components/support-contacts";
import { buttonClass, inputClass } from "@/components/styles";
import type { Lang, Messages } from "@/i18n";
import {
  isValidEmailShape,
  isValidNewStudentPhone,
  parseNewStudentBasicInfo,
} from "@/lib/new-student-rules";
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
}: {
  lang: Lang;
  t: Messages;
  course: WizardCourse;
  terms: WizardTerm[];
  contacts: SupportContactValues;
}) {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2>(1);
  const [fields, setFields] = useState<BasicFields>(EMPTY);
  const [termId, setTermId] = useState(terms.length === 1 ? terms[0].id : "");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState(false);
  const [shownContacts, setShownContacts] = useState(contacts);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [submitted, setSubmitted] = useState(false);

  const courseName = lang === "am" ? course.nameAm : course.nameEn;
  const copy = t.newForm;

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

  function onSubmit() {
    if (submitted || pending) return;
    if (!termId) {
      setSubmitError(copy.errors.term);
      return;
    }
    setSubmitted(true);
    startTransition(async () => {
      const result = await submitNewFormAction({ ...fields, termId });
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

  return (
    <section className="space-y-5" data-testid="new-form-wizard">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold text-brand">{t.pages.registerNew.title}</h1>
        <p className="text-13 text-muted">
          {step === 1 ? copy.steps.basic : copy.steps.course}
        </p>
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
              onClick={onSubmit}
              disabled={pending || submitted}
              data-testid="submit-new-form"
            >
              {pending || submitted ? copy.actions.submitting : copy.actions.submit}
            </button>
          </div>
        </div>
      )}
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
