"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";

export const inputClass =
  "w-full rounded border border-border bg-white px-3 py-2 text-foreground focus:border-brand disabled:bg-gray-100 disabled:text-muted";

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1">
      <label className="block space-y-1">
        <span className="text-sm font-medium">{label}</span>
        {children}
      </label>
      {hint && <p className="text-sm text-muted">{hint}</p>}
    </div>
  );
}

export function SubmitButton({
  children,
  pendingText,
  variant = "primary",
  className = "",
}: {
  children: React.ReactNode;
  pendingText?: string;
  variant?: "primary" | "secondary" | "danger";
  className?: string;
}) {
  const { pending } = useFormStatus();
  const styles = {
    primary: "bg-gold text-brand hover:bg-gold-deep",
    secondary: "border border-brand text-brand hover:bg-brand hover:text-brand-foreground",
    danger: "border border-danger text-danger hover:bg-danger hover:text-white",
  }[variant];
  return (
    <button
      type="submit"
      disabled={pending}
      className={`rounded px-4 py-2 font-semibold transition-colors disabled:opacity-60 ${styles} ${className}`}
    >
      {pending && pendingText ? pendingText : children}
    </button>
  );
}

export function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" data-testid="form-error" className="rounded border-l-4 border-danger bg-red-50 px-3 py-2 text-sm text-danger">
      {message}
    </p>
  );
}

export function FormSuccess({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="status" data-testid="form-success" className="rounded border-l-4 border-success bg-green-50 px-3 py-2 text-sm text-success">
      {message}
    </p>
  );
}

export function CopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setCopied(true);
      }}
      className="rounded border border-brand px-3 py-1 text-sm font-medium text-brand hover:bg-brand hover:text-brand-foreground"
    >
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

/** Shows a temporary password once; it is never stored or shown again. */
export function TemporaryPassword({ intro, password }: { intro: string; password: string }) {
  return (
    <div role="status" className="space-y-2 rounded border-l-4 border-gold bg-amber-50 px-4 py-3">
      <p className="text-sm">{intro}</p>
      <div className="flex flex-wrap items-center gap-3">
        <code data-testid="temporary-password" className="rounded bg-white px-3 py-1 font-mono text-lg tracking-wide">
          {password}
        </code>
        <CopyButton value={password} />
      </div>
      <p className="text-sm text-muted">
        This password won&apos;t be shown again. They&apos;ll choose their own password when they first sign in.
      </p>
    </div>
  );
}
