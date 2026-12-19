"use client";

import { useActionState } from "react";
import { FormActions, SubmitButton } from "@/components/form-parts";
import { PasswordField } from "@/components/password-field";
import { changePassword, setFirstPassword } from "./actions";

export function PasswordForm({ mode, rule }: { mode: "first" | "change"; rule: string }) {
  const [state, action] = useActionState(mode === "first" ? setFirstPassword : changePassword, undefined);
  return (
    <form action={action} className="space-y-3" key={state?.message}>
      {mode === "change" && <PasswordField name="current" label="Current password" autoComplete="current-password" />}
      <PasswordField name="password" label="New password" hint={rule} autoComplete="new-password" />
      <PasswordField name="confirm" label="New password again" autoComplete="new-password" />
      <FormActions error={state?.error} success={state?.message} className={mode === "first" ? "pt-1 [&>div:first-child]:w-full" : "pt-1"}>
        <SubmitButton pendingText="Saving…" className={mode === "first" ? "w-full" : ""}>
          {mode === "first" ? "Save and continue" : "Change password"}
        </SubmitButton>
      </FormActions>
    </form>
  );
}
