"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { useShowMessage } from "@/components/action-messages";
import type { FormState } from "./actions";

function RowButton({ label, disabled, className, children }: { label: string; disabled?: boolean; className: string; children: React.ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" aria-label={label} title={label} disabled={disabled || pending} className={className}>
      {children}
    </button>
  );
}

/**
 * A one-click action in a list row (move, retire …). Its result shows in the row's `MessageSlot`
 * (`slot` is the row's id), so it follows the row when the row moves.
 */
export function RowAction({
  action,
  slot,
  label,
  disabled,
  children,
  className = "flex size-8 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-brand md:size-7 disabled:pointer-events-none disabled:opacity-30",
}: {
  action: () => Promise<FormState>;
  slot: string;
  label: string;
  disabled?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  const show = useShowMessage();
  const [, formAction] = useActionState<FormState, FormData>(async () => {
    const result = await action();
    show(slot, result);
    return result;
  }, undefined);
  return (
    <form action={formAction}>
      <RowButton label={label} disabled={disabled} className={className}>
        {children}
      </RowButton>
    </form>
  );
}
