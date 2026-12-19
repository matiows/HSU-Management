"use client";

import { Eye, EyeOff } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { inputClassFor } from "./styles";

/**
 * A password with an eye that shows or hides what was typed. Hidden at first,
 * and again when its form is sent (so browsers still offer to save it).
 */
export function PasswordField({
  name,
  label,
  hint,
  autoComplete,
  size = "md",
}: {
  name: string;
  label: string;
  hint?: string;
  autoComplete: "current-password" | "new-password";
  size?: "md" | "lg";
}) {
  const [shown, setShown] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const Icon = shown ? EyeOff : Eye;

  useEffect(() => {
    const form = input.current?.form;
    if (!form) return;
    const hide = () => setShown(false);
    form.addEventListener("submit", hide);
    return () => form.removeEventListener("submit", hide);
  }, []);

  return (
    <div className="space-y-1">
      {/* Not around the button, or "Show password" would become part of the field's name. */}
      <label htmlFor={inputId} className="block text-12 font-medium text-brand">
        {label}
      </label>
      <div className="relative" data-testid="password-box">
        <input
          ref={input}
          id={inputId}
          name={name}
          type={shown ? "text" : "password"}
          autoComplete={autoComplete}
          // While shown it is a text box: no capitals, corrections or spell check on a password.
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          required
          className={`${inputClassFor(size)} pr-11`}
        />
        <button
          type="button"
          aria-label={shown ? "Hide password" : "Show password"}
          aria-controls={inputId}
          // Keeps the cursor (and a phone's keyboard) in the field.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setShown(!shown)}
          // On phones an invisible edge above and below makes it 44px tall.
          className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-md text-muted before:absolute before:inset-x-0 before:-inset-y-1.5 hover:text-brand focus-visible:-outline-offset-2 sm:before:hidden"
        >
          <Icon aria-hidden className="size-4" />
        </button>
      </div>
      {hint && <p className="text-12 text-faint">{hint}</p>}
    </div>
  );
}
