// Class names shared by server and client components.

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

export const textareaClass =
  "min-h-24 w-full rounded-md border border-line bg-white px-2.5 py-1.5 text-13 text-foreground placeholder:text-faint hover:border-border focus:border-brand focus:outline-none focus-visible:outline-none focus:ring-2 focus:ring-gold/60";

export const checkboxClass = "size-3.5 shrink-0 accent-brand disabled:opacity-60";

export type ButtonVariant = Variant;
export type ButtonSize = Size;
