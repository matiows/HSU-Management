"use client";

import { Select } from "@base-ui/react/select";
import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { FieldErrorText } from "./form-parts";
import { inputClass, studentInputClass } from "./styles";

/**
 * A `disabled` option shows in the list but can't be picked; say why in its label. A `note` is a
 * smaller second line, in the list and in the box once picked.
 */
export type DropdownOption = { value: string; label: string; note?: string; disabled?: boolean };

// The staff box with less padding on the sides (padding classes can't be overridden by adding another).
const COMPACT_BOX = inputClass.replace("px-2.5", "tabular px-2");
const WRAPPING_BOX = `h-auto min-h-8 py-1.5 ${inputClass.replace("h-8 ", "")}`;

function OptionText({ label, note }: DropdownOption) {
  if (!note) return label;
  return (
    <>
      <span className="block">{label}</span> <span className="block text-13 font-normal text-muted">{note}</span>
    </>
  );
}

/** Sets the input as if the person had typed it, so `onChange` runs here and on the `<form>`. */
function enterValue(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

/**
 * The site's dropdown, in our own design instead of the browser's list.
 * Keyboard, type-to-find and screen reader behaviour come from Base UI.
 *
 * In a form it works like a `<select>`: it sends its value as `name`, a change
 * reaches the form's `onChange`, and `required` stops the form and explains
 * itself under the box. Uncontrolled with `defaultValue` (follows the form's
 * reset), or controlled with `value` + `onChange`. A blank choice such as "Any
 * status" is an option with the value ""; `placeholder` shows while nothing is
 * chosen and can't be picked.
 *
 * Student pages use `size="student"` (bigger text and rows, long text wraps
 * instead of being cut off) and pass their own message as `error`.
 *
 * Staff pages do the same with `wrap`, needed for a `note`.
 *
 * `compact` boxes (date and time parts) have less padding so short choices
 * such as "Sep" or "PM" fit in a narrow box; `invalid` + `describedBy` mark a
 * box wrong when the message is shown by the control around it.
 */
export function Dropdown({
  name,
  label,
  ariaLabel,
  hint,
  size = "staff",
  labelClassName = `block font-medium text-brand ${size === "student" ? "text-14" : "text-12"}`,
  layout = "stacked",
  options,
  placeholder = "Choose…",
  required = false,
  requiredMessage = "Choose one from the list.",
  error,
  disabled = false,
  compact = false,
  wrap = false,
  invalid = false,
  describedBy,
  onInvalid,
  value,
  defaultValue = "",
  onChange,
  testId,
}: {
  name: string;
  label: string;
  /** A fuller name for screen readers, when the visible label isn't enough (e.g. in table rows). */
  ariaLabel?: string;
  hint?: string;
  size?: "staff" | "student";
  labelClassName?: string;
  layout?: "stacked" | "inline";
  options: readonly DropdownOption[];
  placeholder?: string;
  required?: boolean;
  requiredMessage?: string;
  /** A message decided by the form, shown under the box (`required` has its own). */
  error?: string | null;
  disabled?: boolean;
  compact?: boolean;
  wrap?: boolean;
  invalid?: boolean;
  /** The id of a message shown outside the dropdown, e.g. under a whole date. */
  describedBy?: string;
  /** Runs when the form refuses to send because of this dropdown. */
  onInvalid?: () => void;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  testId?: string;
}) {
  const controlled = value !== undefined;
  const [own, setOwn] = useState(defaultValue);
  const [triedToSave, setTriedToSave] = useState(false);
  // A native popup shows above the rest of the page, so inside one the list must be part of it.
  const [popup, setPopup] = useState<HTMLElement>();
  const current = controlled ? value : own;
  const chosen = options.find((option) => option.value === current);
  const problem = error || (required && !current && triedToSave ? requiredMessage : null);
  const marked = !!problem || invalid;
  const student = size === "student";
  const labelId = useId();
  const problemId = useId();
  const hintId = useId();

  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const latestDefault = useRef(defaultValue);
  useLayoutEffect(() => {
    latestDefault.current = defaultValue;
  });

  // A new saved value (e.g. after Save) replaces what was picked.
  useEffect(() => {
    if (!controlled) setOwn(defaultValue);
  }, [controlled, defaultValue]);

  // React resets a form after its action; the dropdown goes back to the saved value with it.
  useEffect(() => {
    const form = input.current?.form;
    if (!form) return;
    const onReset = () =>
      queueMicrotask(() => {
        if (!controlled) setOwn(latestDefault.current);
        setTriedToSave(false);
      });
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [controlled]);

  function pick(next: string) {
    if (!controlled) setOwn(next);
    onChange?.(next);
  }

  function explainMissing(event: React.FormEvent<HTMLInputElement>) {
    // Our message replaces the browser's bubble, so moving to the first wrong field is up to us.
    event.preventDefault();
    setTriedToSave(true);
    onInvalid?.();
    const controls = [...(event.currentTarget.form?.elements ?? [])] as HTMLInputElement[];
    const firstWrong = controls.find((el) => el.tagName !== "FIELDSET" && el.willValidate && !el.validity.valid);
    if (firstWrong === event.currentTarget) trigger.current?.focus();
  }

  return (
    // A column with gaps rather than margins: a hidden label then takes no room, so boxes line up.
    <div className={layout === "inline" ? "flex items-center gap-2" : "flex min-w-0 flex-col gap-1"}>
      <Select.Root
        items={options}
        value={chosen ? chosen.value : null}
        onValueChange={(next) => next !== null && input.current && enterValue(input.current, next)}
        onOpenChange={(open) => open && setPopup(trigger.current?.closest("dialog") ?? undefined)}
        disabled={disabled}
        modal={false}
      >
        {/* Linked by hand: Base UI's own label only gets linked once the page's scripts run. */}
        <span id={labelId} aria-hidden={ariaLabel ? true : undefined} onClick={() => trigger.current?.focus()} className={labelClassName}>
          {label}
        </span>
        <Select.Trigger
          ref={trigger}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabel ? undefined : labelId}
          // Not `required` on Select.Root: its own hidden field would show a second, browser message.
          aria-required={required || undefined}
          aria-invalid={marked || undefined}
          aria-describedby={[problem && problemId, describedBy, hint && hintId].filter(Boolean).join(" ") || undefined}
          data-testid={testId}
          data-dropdown={name}
          data-value={current}
          className={`${student ? `${studentInputClass} py-2 sm:py-1.5` : compact ? COMPACT_BOX : wrap ? WRAPPING_BOX : inputClass} flex items-center justify-between text-left aria-[invalid=true]:border-danger data-[popup-open]:border-brand ${compact ? "gap-1" : "gap-2"}`}
        >
          <span className={`min-w-0 ${student || wrap ? "break-words" : "truncate"} ${chosen ? "" : "text-faint"}`}>{chosen ? <OptionText {...chosen} /> : placeholder}</span>
          {/* The icon has empty space inside it; pulling it out lines the arrow up with the padding. */}
          <ChevronDown aria-hidden className="-mr-1 size-4 shrink-0 text-muted" />
        </Select.Trigger>
        <Select.Portal container={popup}>
          <Select.Positioner
            alignItemWithTrigger={false}
            align="start"
            sideOffset={4}
            collisionPadding={8}
            positionMethod="fixed"
            className="on-light z-50 outline-none"
          >
            <Select.Popup
              data-testid="dropdown-list"
              className={`max-h-[min(20rem,var(--available-height))] min-w-[var(--anchor-width)] max-w-[min(24rem,var(--available-width))] overflow-y-auto overscroll-contain rounded-md border border-border bg-white p-1 ${student ? "text-base" : "text-13"} text-brand shadow-lg outline-none`}
            >
              <Select.List className="outline-none">
                {options.map((option) => (
                  <Select.Item
                    key={option.value}
                    value={option.value}
                    disabled={option.disabled}
                    data-value={option.value}
                    className={`flex cursor-default select-none items-center justify-between gap-3 rounded py-1 focus-visible:-outline-offset-2 data-[disabled]:text-faint data-[highlighted]:bg-hover data-[selected]:bg-[#dfe5f1] data-[selected]:font-semibold max-md:min-h-11 ${student ? "min-h-10 px-2.5" : "min-h-8 px-2"}`}
                  >
                    <Select.ItemText className="min-w-0 break-words">
                      <OptionText {...option} />
                    </Select.ItemText>
                    <span className="flex size-4 shrink-0 items-center">
                      <Select.ItemIndicator>
                        <Check aria-hidden className="size-4" strokeWidth={2.5} />
                      </Select.ItemIndicator>
                    </span>
                  </Select.Item>
                ))}
              </Select.List>
            </Select.Popup>
          </Select.Positioner>
        </Select.Portal>
      </Select.Root>
      <input
        ref={input}
        name={name}
        value={current}
        required={required}
        disabled={disabled}
        onChange={(event) => pick(event.target.value)}
        onInvalid={explainMissing}
        onFocus={() => trigger.current?.focus()}
        tabIndex={-1}
        aria-hidden
        autoComplete="off"
        className="sr-only"
      />
      {problem && <FieldErrorText id={problemId} message={problem} size={size} />}
      {hint && (
        <p id={hintId} className={student ? "text-13 text-muted" : "text-12 text-faint"}>
          {hint}
        </p>
      )}
    </div>
  );
}
