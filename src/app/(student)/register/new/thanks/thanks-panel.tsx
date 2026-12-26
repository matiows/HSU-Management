"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Dropdown } from "@/components/dropdown";
import { Dialog, Field, FormActions, Message } from "@/components/form-parts";
import { SupportContacts, type SupportContactValues } from "@/components/support-contacts";
import { studentButtonClass, studentInputClass } from "@/components/styles";
import type { Lang, Messages } from "@/i18n";
import { newFormErrorText } from "@/lib/new-form-messages";
import { basicInfoErrors, type BasicInfoField } from "@/lib/new-student-rules";
import { formatStudentName } from "@/lib/student-directory-rules";
import type { TermStartInfo } from "@/lib/term-rules";
import { useFocusFirstError } from "../../shared/form-errors";
import { clearSavedForm } from "../../shared/saved-form";
import { termNote, termOptions } from "../../shared/term-options";
import {
  CancelledPage,
  ThanksButtons,
  ThanksLeftoverError,
  ThanksStatusBlock,
  type ThanksNotice,
} from "../../shared/thanks-parts";
import { cancelThanksAction, editThanksAction } from "./actions";

export type ThanksSummary = {
  firstName: string;
  middleName: string | null;
  lastName: string;
  phone: string;
  email: string;
  termLabel: string;
  courseNameAm: string;
  courseNameEn: string;
};

export type ThanksTerm = TermStartInfo & { id: string; label: string };

export function ThanksPanel({
  lang,
  t,
  token,
  mode,
  summary,
  termStart,
  pathKind,
  contacts,
  eligibleTerms,
  currentTermId,
}: {
  lang: Lang;
  t: Messages;
  token: string;
  mode: "editable" | "readonly" | "cancelled" | "missing";
  summary: ThanksSummary | null;
  /** When the term they registered for starts or started; null once it is over. */
  termStart: TermStartInfo | null;
  pathKind?: "receipt" | "scholarship" | "both";
  contacts: SupportContactValues;
  eligibleTerms: ThanksTerm[];
  currentTermId: string;
}) {
  const copy = t.newForm.thanks;
  const courseName = summary ? (lang === "am" ? summary.courseNameAm : summary.courseNameEn) : "";
  const [justCancelled, setJustCancelled] = useState(false);
  const [notice, setNotice] = useState<ThanksNotice | null>(null);
  const pathStatus =
    pathKind === "scholarship"
      ? copy.statusScholarship
      : pathKind === "both"
        ? copy.statusBoth
        : pathKind === "receipt"
          ? copy.statusReceipt
          : null;

  if (mode === "cancelled" || justCancelled) {
    return <CancelledPage t={t} form="new" contacts={contacts} testId="new-form-thanks" />;
  }

  if (mode === "missing") {
    return (
      <section className="space-y-4" data-testid="new-form-thanks">
        <h1 className="text-2xl font-semibold text-brand">{copy.title}</h1>
        <p className="text-15 text-muted" data-testid="thanks-status">
          {copy.missing}
        </p>
        <SupportContacts contacts={contacts} t={t.support} />
      </section>
    );
  }

  if (!summary) return null;

  return (
    <section className="space-y-5" data-testid="new-form-thanks">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold text-brand">{copy.title}</h1>
        <p className="text-15 text-muted" data-testid="thanks-status">
          {mode === "editable" ? copy.received : copy.readonly}
        </p>
      </header>

      {pathStatus && (
        <ThanksStatusBlock>
          <p data-testid="thanks-path-status">{pathStatus}</p>
        </ThanksStatusBlock>
      )}

      <dl className="space-y-2 rounded-md border border-line p-3 text-14" data-testid="thanks-summary">
        <SummaryRow
          label={copy.summary.name}
          value={formatStudentName({ title: null, ...summary })}
        />
        <SummaryRow label={copy.summary.phone} value={summary.phone} />
        <SummaryRow label={copy.summary.email} value={summary.email} />
        <SummaryRow
          label={copy.summary.term}
          value={summary.termLabel}
          note={termStart && termNote(termStart, t.newForm.courseStep)}
        />
        <SummaryRow label={copy.summary.course} value={courseName} />
      </dl>

      <SupportContacts contacts={contacts} t={t.support} />

      {mode === "editable" ? (
        <EditableBlock
          t={t}
          token={token}
          summary={summary}
          eligibleTerms={eligibleTerms}
          currentTermId={currentTermId}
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

function SummaryRow({ label, value, note }: { label: string; value: string; note?: string | null }) {
  return (
    <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
      <dt className="shrink-0 font-medium text-brand sm:w-28">{label}</dt>
      <dd className="text-foreground">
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

function EditableBlock({
  t,
  token,
  summary,
  eligibleTerms,
  currentTermId,
  notice,
  onNotice,
  onCancelled,
}: {
  t: Messages;
  token: string;
  summary: ThanksSummary;
  eligibleTerms: ThanksTerm[];
  currentTermId: string;
  notice: ThanksNotice | null;
  onNotice: (notice: ThanksNotice | null) => void;
  onCancelled: () => void;
}) {
  const router = useRouter();
  const copy = t.newForm.thanks;
  const fields = t.newForm.fields;
  const [editing, setEditing] = useState(false);
  const [firstName, setFirstName] = useState(summary.firstName);
  const [middleName, setMiddleName] = useState(summary.middleName ?? "");
  const [lastName, setLastName] = useState(summary.lastName);
  const [phone, setPhone] = useState(summary.phone);
  const [email, setEmail] = useState(summary.email);
  const [termId, setTermId] = useState(currentTermId);
  const [fieldErrors, setFieldErrors] = useState<BasicInfoField[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const cancelDialog = useRef<HTMLDialogElement>(null);
  const { scope, focusFirstError } = useFocusFirstError<HTMLDivElement>();

  const termStillListed = eligibleTerms.some((term) => term.id === currentTermId);

  function errorFor(field: BasicInfoField) {
    return fieldErrors.includes(field) ? t.newForm.errors[field] : null;
  }

  function change(set: (value: string) => void, field: BasicInfoField, value: string) {
    set(value);
    setFieldErrors((prev) => prev.filter((x) => x !== field));
    setError(null);
  }

  /** Hides the form and drops everything that wasn't saved. */
  function closeEdit() {
    setFirstName(summary.firstName);
    setMiddleName(summary.middleName ?? "");
    setLastName(summary.lastName);
    setPhone(summary.phone);
    setEmail(summary.email);
    setTermId(currentTermId);
    setFieldErrors([]);
    setError(null);
    setEditing(false);
  }

  function save() {
    setError(null);
    const problems = basicInfoErrors({ firstName, middleName, lastName, phone, email });
    setFieldErrors(problems);
    if (problems.length > 0) {
      focusFirstError();
      return;
    }
    startTransition(async () => {
      const result = await editThanksAction({
        token,
        firstName,
        middleName,
        lastName,
        phone,
        email,
        termId: eligibleTerms.some((term) => term.id === termId) ? termId : currentTermId,
      });
      if (!result.ok) {
        if (result.code === "EXPIRED") {
          // The page turns read-only and the form goes: the page shows the error instead.
          onNotice({ type: "error", text: newFormErrorText(result, t), testId: "edit-error" });
          router.refresh();
          return;
        }
        setError(newFormErrorText(result, t));
        return;
      }
      setEditing(false);
      onNotice({ type: "success", text: copy.saved, testId: "edit-saved" });
      router.refresh();
    });
  }

  function confirmCancel() {
    onNotice(null);
    startTransition(async () => {
      const result = await cancelThanksAction(token);
      cancelDialog.current?.close();
      if (!result.ok) {
        onNotice({ type: "error", text: newFormErrorText(result, t), testId: "cancel-error" });
        router.refresh();
        return;
      }
      clearSavedForm("new");
      onCancelled();
    });
  }

  return (
    <div className="space-y-3">
      {editing && (
        <div ref={scope} className="space-y-3 rounded-md border border-line p-3" data-testid="edit-form">
          <h2 className="text-lg font-semibold text-brand">{copy.editHeading}</h2>
          {!termStillListed && (
            <Message type="info" size="student" testId="term-closed-hint">
              {copy.termClosedHint}
            </Message>
          )}
          <Field size="student" label={fields.firstName} error={errorFor("firstName")}>
            {(field) => (
              <input
                {...field}
                className={studentInputClass}
                value={firstName}
                onChange={(e) => change(setFirstName, "firstName", e.target.value)}
                data-testid="edit-first-name"
              />
            )}
          </Field>
          <Field size="student" label={fields.middleName} error={errorFor("middleOrLast")}>
            {(field) => (
              <input
                {...field}
                className={studentInputClass}
                value={middleName}
                onChange={(e) => change(setMiddleName, "middleOrLast", e.target.value)}
                data-testid="edit-middle-name"
              />
            )}
          </Field>
          <Field size="student" label={fields.lastName}>
            <input
              className={studentInputClass}
              value={lastName}
              onChange={(e) => change(setLastName, "middleOrLast", e.target.value)}
              data-testid="edit-last-name"
            />
          </Field>
          <Field size="student" label={fields.phone} error={errorFor("phone")}>
            {(field) => (
              <input
                {...field}
                className={studentInputClass}
                value={phone}
                onChange={(e) => change(setPhone, "phone", e.target.value)}
                data-testid="edit-phone"
              />
            )}
          </Field>
          <Field size="student" label={fields.email} error={errorFor("email")}>
            {(field) => (
              <input
                {...field}
                className={studentInputClass}
                value={email}
                onChange={(e) => change(setEmail, "email", e.target.value)}
                data-testid="edit-email"
              />
            )}
          </Field>
          {eligibleTerms.length > 0 && (
            <Dropdown
              size="student"
              name="termId"
              label={t.newForm.courseStep.termLabel}
              options={[
                ...(termStillListed ? [] : [{ value: "", label: `— ${summary.termLabel}` }]),
                ...termOptions(eligibleTerms, t.newForm.courseStep),
              ]}
              value={eligibleTerms.some((term) => term.id === termId) ? termId : ""}
              onChange={setTermId}
              testId="edit-term"
            />
          )}
          <FormActions size="student" error={error} errorTestId="edit-error">
            <button type="button" className={studentButtonClass("primary")} disabled={pending} onClick={save} data-testid="save-edit">
              {pending ? copy.saving : copy.save}
            </button>
            <button type="button" className={studentButtonClass("secondary")} disabled={pending} onClick={closeEdit} data-testid="close-edit">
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
    </div>
  );
}
