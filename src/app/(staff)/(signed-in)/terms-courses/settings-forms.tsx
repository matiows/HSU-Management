"use client";

import { Plus } from "lucide-react";
import { useActionState, useEffect, useRef, useState } from "react";
import { Dialog, Field, FormError, FormSuccess, SubmitButton, buttonClass, inputClass, textareaClass } from "@/components/form-parts";
import type { Contacts } from "@/lib/settings-rules";
import { contactsAction, createBankAction, paymentNoteAction, updateBankAction } from "./actions";

export type BankRow = { id: string; bankName: string; accountName: string; accountNumber: string };

/** "Add bank account" (no `bank`) or "Edit" button that opens the bank form in a dialog. */
export function BankButton({ bank }: { bank?: BankRow }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [round, setRound] = useState(0);
  return (
    <div>
      {bank ? (
        <button
          type="button"
          onClick={() => dialog.current?.showModal()}
          aria-label={`Edit ${bank.bankName}`}
          className={buttonClass("secondary", "", "sm")}
        >
          Edit
        </button>
      ) : (
        <button type="button" onClick={() => dialog.current?.showModal()} className={buttonClass("secondary")}>
          <Plus aria-hidden className="size-3.5" strokeWidth={2.5} />
          Add bank account
        </button>
      )}
      <Dialog
        dialogRef={dialog}
        title={bank ? `Edit ${bank.bankName}` : "Add bank account"}
        width="max-w-md"
        onClose={() => setRound((n) => n + 1)}
      >
        <BankForm key={round} bank={bank} onDone={() => dialog.current?.close()} />
      </Dialog>
    </div>
  );
}

function BankForm({ bank, onDone }: { bank?: BankRow; onDone: () => void }) {
  const [state, action] = useActionState(bank ? updateBankAction.bind(null, bank.id) : createBankAction, undefined);
  useEffect(() => {
    if (state?.message) onDone();
  }, [state, onDone]);
  const values = state?.values ?? bank;
  return (
    <form action={action} className="space-y-3">
      <FormError message={state?.error} />
      <Field label="Bank name">
        <input name="bankName" required defaultValue={values?.bankName} placeholder="Commercial Bank of Ethiopia" className={inputClass} />
      </Field>
      <Field label="Account holder">
        <input name="accountName" required defaultValue={values?.accountName} className={inputClass} />
      </Field>
      <Field label="Account number">
        <input
          name="accountNumber"
          required
          defaultValue={values?.accountNumber}
          spellCheck={false}
          autoComplete="off"
          className={`${inputClass} tabular`}
        />
      </Field>
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" onClick={onDone} className={buttonClass("secondary")}>
          Cancel
        </button>
        <SubmitButton pendingText="Saving…">{bank ? "Save changes" : "Add bank account"}</SubmitButton>
      </div>
    </form>
  );
}

export function PaymentNoteForm({ initial }: { initial: { paymentNoteAm: string; paymentNoteEn: string } }) {
  const [state, action] = useActionState(paymentNoteAction, undefined);
  const values = state?.values ?? initial;
  return (
    <form action={action} className="space-y-3">
      <FormError message={state?.error} />
      <FormSuccess message={state?.message} />
      <Field label="Amharic">
        <textarea name="paymentNoteAm" lang="am" rows={4} defaultValue={values.paymentNoteAm} className={textareaClass} />
      </Field>
      <Field label="English">
        <textarea name="paymentNoteEn" rows={4} defaultValue={values.paymentNoteEn} className={textareaClass} />
      </Field>
      <SubmitButton pendingText="Saving…">Save note</SubmitButton>
    </form>
  );
}

function TelegramInput({ name, label, defaultValue }: { name: string; label: string; defaultValue: string }) {
  return (
    <div className="flex">
      <span aria-hidden className="flex h-8 items-center rounded-l-md border border-r-0 border-line bg-canvas px-2 text-muted">
        @
      </span>
      <input
        name={name}
        aria-label={label}
        defaultValue={defaultValue}
        placeholder="username"
        spellCheck={false}
        autoComplete="off"
        className={`${inputClass} rounded-l-none`}
      />
    </div>
  );
}

type ContactValues = { [K in keyof Contacts]: string };

export function ContactsForm({ initial }: { initial: ContactValues }) {
  const [state, action] = useActionState(contactsAction, undefined);
  const values = (state?.values as ContactValues | undefined) ?? initial;
  return (
    <form action={action} className="space-y-3">
      <FormError message={state?.error} />
      <FormSuccess message={state?.message} />
      <fieldset className="space-y-3">
        <legend className="mb-1 font-medium">Support</legend>
        <p className="text-12 text-muted">Shown to students who can&apos;t find themselves on the form.</p>
        <Field label="Email">
          <input name="supportEmail" type="email" defaultValue={values.supportEmail} className={inputClass} />
        </Field>
        <Field label="Phone">
          <input name="supportPhone" type="tel" defaultValue={values.supportPhone} placeholder="+251 …" className={inputClass} />
        </Field>
        <Field label="Telegram">
          <TelegramInput name="supportTelegram" label="Telegram" defaultValue={values.supportTelegram} />
        </Field>
      </fieldset>
      <fieldset className="space-y-3 border-t border-line pt-4">
        <legend className="sr-only">Late work</legend>
        <p className="font-medium">Late work</p>
        <p className="text-12 text-muted">Students send late audio, video and large files to this Telegram username.</p>
        <Field label="Telegram for late audio and video">
          <TelegramInput name="lateMediaTelegram" label="Telegram for late audio and video" defaultValue={values.lateMediaTelegram} />
        </Field>
      </fieldset>
      <p className="text-12 text-faint">All contacts are optional. Telegram usernames are 5–32 letters, digits or underscores.</p>
      <SubmitButton pendingText="Saving…">Save contacts</SubmitButton>
    </form>
  );
}
