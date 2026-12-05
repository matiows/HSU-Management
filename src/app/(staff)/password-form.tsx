"use client";

import { useActionState } from "react";
import { Field, FormError, FormSuccess, SubmitButton, inputClass } from "@/components/form-parts";
import { changePassword, setFirstPassword } from "./actions";

export function PasswordForm({ mode, rule }: { mode: "first" | "change"; rule: string }) {
  const [state, action] = useActionState(mode === "first" ? setFirstPassword : changePassword, undefined);
  return (
    <form action={action} className="space-y-4" key={state?.message}>
      <FormError message={state?.error} />
      <FormSuccess message={state?.message} />
      {mode === "change" && (
        <Field label="Current password">
          <input name="current" type="password" autoComplete="current-password" required className={inputClass} />
        </Field>
      )}
      <Field label="New password" hint={rule}>
        <input name="password" type="password" autoComplete="new-password" required className={inputClass} />
      </Field>
      <Field label="New password again">
        <input name="confirm" type="password" autoComplete="new-password" required className={inputClass} />
      </Field>
      <SubmitButton pendingText="Saving…">{mode === "first" ? "Save and continue" : "Change password"}</SubmitButton>
    </form>
  );
}
