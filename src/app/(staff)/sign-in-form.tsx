"use client";

import { useActionState } from "react";
import { Field, FormError, SubmitButton, inputClassFor } from "@/components/form-parts";
import { PasswordField } from "@/components/password-field";
import { signIn } from "./actions";

export function SignInForm({ next }: { next: string | null }) {
  const [state, action] = useActionState(signIn, undefined);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="next" value={next ?? ""} />
      <Field label="Email">
        <input
          name="email"
          type="email"
          autoComplete="username"
          required
          defaultValue={state?.email}
          className={inputClassFor("lg")}
        />
      </Field>
      <PasswordField name="password" label="Password" autoComplete="current-password" size="lg" />
      {/* The button is full width, so its error goes right under it. */}
      <div className="space-y-2 pt-1">
        <SubmitButton pendingText="Signing in…" size="lg" className="w-full">
          Sign in
        </SubmitButton>
        <FormError message={state?.error} />
      </div>
    </form>
  );
}
