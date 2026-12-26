// Class names shared by server and client components.
// "student" is the size of every control on student pages: at least 44px tall
// on phones (40px from 640px up), 16px field text so iPhones don't zoom in.

type Variant = "primary" | "secondary" | "danger";
type Size = "sm" | "md" | "lg" | "student";

const STAFF_BUTTON = "whitespace-nowrap text-13";

const BUTTON_SIZES: Record<Size, string> = {
  sm: `h-7 px-2 ${STAFF_BUTTON}`,
  md: `h-8 px-3 ${STAFF_BUTTON}`,
  lg: `h-9 px-3 ${STAFF_BUTTON}`,
  student: "min-h-11 px-4 py-1.5 text-center text-15 sm:min-h-10",
};

export function buttonClass(variant: Variant, extra = "", size: Size = "md") {
  const styles = {
    primary: "bg-gold text-brand hover:bg-gold-deep",
    secondary: `border ${size === "student" ? "border-field" : "border-line"} bg-white text-brand hover:bg-canvas`,
    danger: "border border-danger/30 bg-white text-danger hover:bg-red-50",
  }[variant];
  return `inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors disabled:opacity-60 ${BUTTON_SIZES[size]} ${styles} ${extra}`;
}

export function studentButtonClass(variant: Variant, extra = "") {
  return buttonClass(variant, extra, "student");
}

// The navy focus outline comes from globals.css; here it sits right on the border.
const FIELD_BASE =
  "w-full rounded-md border bg-white text-foreground placeholder:text-faint focus:border-brand focus:outline-offset-0 disabled:bg-canvas disabled:text-faint";
const STAFF_FIELD = `${FIELD_BASE} border-line px-2.5 text-13 hover:border-border aria-[invalid=true]:border-danger`;
const STUDENT_FIELD = `${FIELD_BASE} border-field px-3 text-base hover:border-muted aria-[invalid=true]:border-danger`;

export function inputClassFor(size: "md" | "lg" | "student") {
  if (size === "student") return `min-h-11 sm:min-h-10 ${STUDENT_FIELD}`;
  return `${size === "lg" ? "h-9" : "h-8"} ${STAFF_FIELD}`;
}

export const inputClass = inputClassFor("md");
export const studentInputClass = inputClassFor("student");

export const textareaClass = `min-h-24 py-1.5 ${STAFF_FIELD}`;
export const studentTextareaClass = `min-h-28 py-2 ${STUDENT_FIELD}`;

export const checkboxClass = "size-3.5 shrink-0 accent-brand disabled:opacity-60";
export const studentCheckboxClass = "size-5 shrink-0 accent-brand disabled:opacity-60";

/** A link inside student text: underlined without hover. */
export const studentLinkClass = "text-brand underline underline-offset-2 hover:decoration-2";

export type ButtonVariant = Variant;
export type ButtonSize = Size;
