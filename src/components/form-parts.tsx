"use client";

import { Check, Copy } from "lucide-react";
import { useId, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { buttonClass, type ButtonSize as Size, type ButtonVariant as Variant } from "@/components/styles";

// Server components import these from "@/components/styles" directly.
export { buttonClass, checkboxClass, inputClass, inputClassFor, textareaClass } from "@/components/styles";

/** Marks a control as wrong and links it to its message; spread it on the input. */
export type FieldErrorProps = { "aria-invalid"?: true; "aria-describedby"?: string };

export function fieldErrorProps(error: string | null | undefined, errorId: string): FieldErrorProps {
  return error ? { "aria-invalid": true, "aria-describedby": errorId } : {};
}

/**
 * A label, its control and a hint. To show an error under the control, pass
 * `error` and give the control as a function: `{(field) => <input {...field} />}`.
 */
export function Field({
  label,
  hint,
  children,
  size = "staff",
  error,
  errorTestId = "field-error",
}: {
  label: string;
  hint?: string;
  children: React.ReactNode | ((field: FieldErrorProps) => React.ReactNode);
  size?: "staff" | "student";
  error?: string | null;
  errorTestId?: string;
}) {
  const student = size === "student";
  const errorId = useId();
  return (
    <div className="space-y-1">
      <label className="block space-y-1">
        <span className={`block font-medium text-brand ${student ? "text-14" : "text-12"}`}>{label}</span>
        {typeof children === "function" ? children(fieldErrorProps(error, errorId)) : children}
      </label>
      {error && (
        <p
          id={errorId}
          role="alert"
          className={`${student ? "text-14" : "text-12"} text-danger`}
          data-testid={errorTestId}
        >
          {error}
        </p>
      )}
      {hint && <p className={student ? "text-13 text-muted" : "text-12 text-faint"}>{hint}</p>}
    </div>
  );
}

export function SubmitButton({
  children,
  pendingText,
  variant = "primary",
  size = "md",
  className = "",
}: {
  children: React.ReactNode;
  pendingText?: string;
  variant?: Variant;
  size?: Size;
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={buttonClass(variant, className, size)}>
      {pending && pendingText ? pendingText : children}
    </button>
  );
}

/** Native modal dialog, centred, with a title. Open it with `ref.current.showModal()`. */
export function Dialog({
  dialogRef,
  title,
  children,
  onClose,
  width = "max-w-sm",
  size = "staff",
}: {
  dialogRef: React.RefObject<HTMLDialogElement | null>;
  title: string;
  children: React.ReactNode;
  onClose?: () => void;
  width?: string;
  size?: "staff" | "student";
}) {
  const titleId = useId();
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      className={`m-auto w-[calc(100%-2rem)] ${width} rounded-lg border border-line p-0 ${size === "student" ? "text-15" : "text-13"} text-foreground shadow-xl backdrop:bg-brand/40`}
    >
      <div className="space-y-3 p-4">
        <h2 id={titleId} className="text-15 font-semibold">
          {title}
        </h2>
        {children}
      </div>
    </dialog>
  );
}

/** A submit button that asks "are you sure?" in a dialog before submitting its form. */
export function ConfirmSubmit({
  children,
  title,
  body,
  confirmText,
  variant = "secondary",
  disabled = false,
}: {
  children: React.ReactNode;
  title: string;
  body: string;
  confirmText: string;
  variant?: Variant;
  disabled?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { pending } = useFormStatus();
  return (
    // Own wrapper: parent `space-y-*` margins would otherwise override the dialog's centring.
    <div>
      <button
        type="button"
        disabled={pending || disabled}
        onClick={() => dialog.current?.showModal()}
        className={buttonClass(variant)}
      >
        {pending ? "Saving…" : children}
      </button>
      <Dialog dialogRef={dialog} title={title}>
        <p className="text-muted">{body}</p>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={() => dialog.current?.close()} className={buttonClass("secondary")}>
            Cancel
          </button>
          <button
            type="submit"
            onClick={() => dialog.current?.close()}
            className={buttonClass(variant === "danger" ? "danger" : "primary")}
          >
            {confirmText}
          </button>
        </div>
      </Dialog>
    </div>
  );
}

export function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" data-testid="form-error" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-13 text-danger">
      {message}
    </p>
  );
}

/** A caution the person can read and still continue past. */
export function FormWarning({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div role="alert" data-testid="form-warning" className="space-y-2 rounded-md border border-[#ecd77a] bg-[#fffbea] px-3 py-2 text-13 text-brand">
      <p className="font-medium">{title}</p>
      {children}
    </div>
  );
}

export function FormSuccess({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="status" data-testid="form-success" className="rounded-md border border-line bg-canvas px-3 py-2 text-13 text-brand">
      <Check aria-hidden className="mr-1.5 inline size-3.5 -translate-y-px text-success" strokeWidth={2.5} />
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
      className={buttonClass("secondary", "", "sm")}
    >
      {copied ? <Check aria-hidden className="size-3.5 text-success" /> : <Copy aria-hidden className="size-3.5" />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

/** Shows a temporary password once; it is never stored or shown again. */
export function TemporaryPassword({ intro, password }: { intro: string; password: string }) {
  return (
    <div role="status" className="space-y-2 rounded-md border border-gold/70 bg-gold/10 p-3">
      <p>{intro}</p>
      <div className="flex flex-wrap items-center gap-2">
        <code
          data-testid="temporary-password"
          className="rounded-md border border-line bg-white px-2.5 py-1 font-mono text-15 tracking-wide text-brand"
        >
          {password}
        </code>
        <CopyButton value={password} />
      </div>
      <p className="text-12 text-muted">
        This password won&apos;t be shown again. They&apos;ll choose their own password when they first sign in.
      </p>
    </div>
  );
}
