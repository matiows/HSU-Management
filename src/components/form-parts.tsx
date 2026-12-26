"use client";

import { Check, CircleAlert, CircleCheck, Copy, Info, TriangleAlert } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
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
      {error && <FieldErrorText id={errorId} message={error} size={size} testId={errorTestId} />}
      {hint && <p className={student ? "text-13 text-muted" : "text-12 text-faint"}>{hint}</p>}
    </div>
  );
}

export type MessageSize = "staff" | "student";

/**
 * The message under one field, with the error icon. Give the control `aria-describedby={id}` (see
 * `fieldErrorProps`). `role="alert"` unless the control announces it some other way.
 */
export function FieldErrorText({
  id,
  message,
  size = "staff",
  testId = "field-error",
  role = "alert",
}: {
  id: string;
  message: string;
  size?: MessageSize;
  testId?: string;
  role?: "alert" | null;
}) {
  const student = size === "student";
  return (
    <p
      id={id}
      role={role ?? undefined}
      className={`flex items-start gap-1.5 text-danger ${student ? "text-14" : "text-12"}`}
      data-testid={testId}
    >
      <CircleAlert
        aria-hidden
        data-icon="error"
        className={`shrink-0 ${student ? "mt-[3px] size-4" : "mt-[2px] size-3.5"}`}
        strokeWidth={2.25}
      />
      <span className="min-w-0">{message}</span>
    </p>
  );
}

export function SubmitButton({
  children,
  pendingText,
  variant = "primary",
  size = "md",
  className = "",
  name,
  value,
  disabled = false,
}: {
  children: React.ReactNode;
  pendingText?: string;
  variant?: Variant;
  size?: Size;
  className?: string;
  /** Sent with the form, for a form with several buttons; only the clicked one shows `pendingText`. */
  name?: string;
  value?: string;
  disabled?: boolean;
}) {
  const { pending, data } = useFormStatus();
  const clicked = pending && (!name || data.get(name) === value);
  return (
    <button type="submit" name={name} value={value} disabled={disabled || pending} className={buttonClass(variant, className, size)}>
      {clicked && pendingText ? pendingText : children}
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
      className={`m-auto w-[calc(100%-2rem)] ${width} overscroll-contain rounded-lg border border-line p-0 ${size === "student" ? "text-15" : "text-13"} text-foreground shadow-xl backdrop:bg-brand/40`}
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
  body: React.ReactNode;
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
        <div className="text-muted">{body}</div>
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

export type MessageType = "info" | "success" | "warning" | "error";

// Each type has its own icon as well as its own colour, so colour is never the only signal.
const MESSAGE_LOOK: Record<MessageType, { Icon: typeof Info; box: string; icon: string }> = {
  info: { Icon: Info, box: "border-[#c9d3e6] bg-[#f2f5fb] text-brand", icon: "text-brand" },
  success: { Icon: CircleCheck, box: "border-[#b9dcc6] bg-[#eff8f2] text-brand", icon: "text-success" },
  warning: { Icon: TriangleAlert, box: "border-[#ecd77a] bg-[#fffbea] text-brand", icon: "text-[#8a6a00]" },
  error: { Icon: CircleAlert, box: "border-red-200 bg-red-50 text-danger", icon: "text-danger" },
};

/**
 * One of the four messages used across the site. It has no live role of its own:
 * `FormError` / `FormWarning` announce at once, `FormSuccess` / `FormInfo` politely.
 */
export function Message({
  type,
  title,
  children,
  testId,
  role,
  size = "staff",
}: {
  type: MessageType;
  title?: string;
  children?: React.ReactNode;
  testId?: string;
  role?: "alert";
  /** `student`: the student forms' text size, a little roomier. */
  size?: MessageSize;
}) {
  const { Icon, box, icon } = MESSAGE_LOOK[type];
  const student = size === "student";
  return (
    <div
      role={role}
      data-type={type}
      data-testid={testId}
      className={`flex min-w-0 items-start gap-2 rounded-md border ${student ? "px-3 py-2 text-14" : "px-3 py-1.5 text-13"} ${box}`}
    >
      <Icon
        aria-hidden
        data-icon={type}
        className={`shrink-0 ${student ? "mt-[3px] size-4" : "mt-[3px] size-3.5"} ${icon}`}
        strokeWidth={2.25}
      />
      <div className="min-w-0 space-y-2">
        {title && <p className="font-medium">{title}</p>}
        {children}
      </div>
    </div>
  );
}

/**
 * Brings a message that just appeared on screen if it isn't (e.g. on a phone it wraps below a
 * button at the bottom edge), keeping clear of the fixed top bar. Pass what changes per message.
 */
export function useBringOnScreen<T extends HTMLElement>(shown: unknown) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const element = ref.current;
    if (!shown || !element || !element.firstElementChild) return;
    const box = element.getBoundingClientRect();
    if (box.top < 64 || box.bottom > window.innerHeight) element.scrollIntoView({ block: "nearest" });
  }, [shown]);
  return ref;
}

export const ON_SCREEN_MARGINS = "scroll-mt-20 scroll-mb-4";

/** Something that opens in the middle of a page, e.g. a message under its row: scrolls to it if it isn't on screen. */
export function BringOnScreen({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const ref = useBringOnScreen<HTMLDivElement>(true);
  return (
    <div ref={ref} className={`${ON_SCREEN_MARGINS} ${className}`}>
      {children}
    </div>
  );
}

/** A whole-form error. Screen readers read it out at once; it stays until the next try. */
export function FormError({
  message,
  size,
  testId = "form-error",
}: {
  message?: string | null;
  size?: MessageSize;
  testId?: string;
}) {
  const ref = useBringOnScreen<HTMLDivElement>(message);
  if (!message) return null;
  return (
    <div ref={ref} className={`min-w-0 ${ON_SCREEN_MARGINS}`}>
      <Message type="error" role="alert" testId={testId} size={size}>
        {message}
      </Message>
    </div>
  );
}

/** A caution the person can read and still continue past. */
export function FormWarning({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Message type="warning" role="alert" title={title} testId="form-warning">
      {children}
    </Message>
  );
}

/**
 * A polite live region that is always there (screen readers only announce changes to a region they
 * already know), holding the message when there is one. Empty, it takes no room.
 */
export function PoliteRegion({
  children,
  shown,
  testId,
  className = "",
}: {
  children: React.ReactNode;
  /** What changes per message, so a new one is brought on screen. */
  shown?: unknown;
  testId?: string;
  className?: string;
}) {
  const ref = useBringOnScreen<HTMLDivElement>(shown);
  return (
    <div ref={ref} role="status" data-testid={testId} className={`min-w-0 empty:absolute ${ON_SCREEN_MARGINS} ${className}`}>
      {children}
    </div>
  );
}

export function FormSuccess({
  message,
  size,
  testId = "form-success",
}: {
  message?: string | null;
  size?: MessageSize;
  testId?: string;
}) {
  return (
    <PoliteRegion shown={message}>
      {message ? (
        <Message type="success" testId={testId} size={size}>
          {message}
        </Message>
      ) : null}
    </PoliteRegion>
  );
}

export function FormInfo({ message }: { message?: string }) {
  return (
    <PoliteRegion shown={message}>
      {message ? (
        <Message type="info" testId="form-info">
          {message}
        </Message>
      ) : null}
    </PoliteRegion>
  );
}

/**
 * The buttons at the end of a form with the form's result right beside them (below them on narrow
 * screens or for long text), so the person sees it where they clicked.
 */
export function FormActions({
  children,
  error,
  success,
  className = "",
  size,
  errorTestId,
  successTestId,
}: {
  children: React.ReactNode;
  error?: string | null;
  success?: string | null;
  className?: string;
  size?: MessageSize;
  errorTestId?: string;
  successTestId?: string;
}) {
  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 ${className}`}>
      <div className={`flex flex-wrap items-center ${size === "student" ? "gap-3" : "gap-2"}`}>{children}</div>
      <FormError message={error} size={size} testId={errorTestId} />
      <FormSuccess message={success} size={size} testId={successTestId} />
    </div>
  );
}

/**
 * A success shows until something in its form changes. Put `onChange` on the `<form>`; changes in
 * any field bubble up to it. Errors are not hidden: they stay until the next try.
 */
export function useSuccessUntilChange(state: { message?: string } | undefined) {
  const [hiddenFor, setHiddenFor] = useState<unknown>(undefined);
  const success = state?.message && hiddenFor !== state ? state.message : undefined;
  return { success, onChange: () => setHiddenFor(state) };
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
    <PoliteRegion shown={password}>
      <Message type="success" testId="form-success">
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
      </Message>
    </PoliteRegion>
  );
}
