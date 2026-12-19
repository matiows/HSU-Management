"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import type { FormState } from "./actions";

function RowButton({ label, disabled, className, children }: { label: string; disabled?: boolean; className: string; children: React.ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" aria-label={label} title={label} disabled={disabled || pending} className={className}>
      {children}
    </button>
  );
}

/** A one-click action in a list row (move, turn off …), with its error shown underneath. */
export function RowAction({
  action,
  label,
  disabled,
  children,
  className = "flex size-8 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-brand md:size-7 disabled:pointer-events-none disabled:opacity-30",
}: {
  action: () => Promise<FormState>;
  label: string;
  disabled?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  const [state, formAction] = useActionState<FormState, FormData>(() => action(), undefined);
  return (
    <form action={formAction} className="relative">
      <RowButton label={label} disabled={disabled} className={className}>
        {children}
      </RowButton>
      {state?.error && (
        <p role="alert" className="absolute right-0 top-full z-10 mt-1 w-56 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-12 text-danger">
          {state.error}
        </p>
      )}
    </form>
  );
}
