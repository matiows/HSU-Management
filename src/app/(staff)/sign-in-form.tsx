"use client";

import { useActionState } from "react";
import { Field, FormError, SubmitButton, inputClassFor } from "@/components/form-parts";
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
      <Field label="Password">
        <input name="password" type="password" autoComplete="current-password" required className={inputClassFor("lg")} />
      </Field>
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
