"use client";

import { Check, Copy } from "lucide-react";
import { useId, useRef, useState } from "react";
import { useFormStatus } from "react-dom";

type Variant = "primary" | "secondary" | "danger";
type Size = "sm" | "md" | "lg";

const BUTTON_SIZES: Record<Size, string> = { sm: "h-7 px-2", md: "h-8 px-3", lg: "h-9 px-3" };

export function buttonClass(variant: Variant, extra = "", size: Size = "md") {
  const styles = {
    primary: "bg-gold text-brand hover:bg-gold-deep",
    secondary: "border border-line bg-white text-brand hover:bg-canvas",
    danger: "border border-danger/30 bg-white text-danger hover:bg-red-50",
  }[variant];
  return `inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-13 font-medium transition-colors disabled:opacity-60 ${BUTTON_SIZES[size]} ${styles} ${extra}`;
}

export function inputClassFor(size: "md" | "lg") {
  return `${size === "lg" ? "h-9" : "h-8"} w-full rounded-md border border-line bg-white px-2.5 text-13 text-foreground placeholder:text-faint hover:border-border focus:border-brand focus:outline-none focus-visible:outline-none focus:ring-2 focus:ring-gold/60 disabled:bg-canvas disabled:text-faint`;
}

export const inputClass = inputClassFor("md");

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
        <span className="text-12 font-medium text-brand">{label}</span>
        {children}
      </label>
      {hint && <p className="text-12 text-faint">{hint}</p>}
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
}: {
  dialogRef: React.RefObject<HTMLDialogElement | null>;
  title: string;
  children: React.ReactNode;
  onClose?: () => void;
  width?: string;
}) {
  const titleId = useId();
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      className={`m-auto w-[calc(100%-2rem)] ${width} rounded-lg border border-line p-0 text-13 text-foreground shadow-xl backdrop:bg-brand/40`}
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
}: {
  children: React.ReactNode;
  title: string;
  body: string;
  confirmText: string;
  variant?: Variant;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { pending } = useFormStatus();
  return (
    // Own wrapper: parent `space-y-*` margins would otherwise override the dialog's centring.
    <div>
      <button
        type="button"
        disabled={pending}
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
