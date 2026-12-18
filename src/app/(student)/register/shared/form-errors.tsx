"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Messages } from "@/i18n";
import { scholarshipAnswerErrors, type ScholarshipAnswersDraft } from "@/lib/scholarship-rules";

// Error behaviour shared by the New and Existing student forms.

/**
 * Moves focus to the first field marked `aria-invalid` inside `scope`, once
 * the messages are on the page. Call `focusFirstError` when a click on
 * Continue / Submit / Save finds something missing.
 */
export function useFocusFirstError<T extends HTMLElement>() {
  const scope = useRef<T>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (attempt === 0) return;
    const field = scope.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    const target = field?.getAttribute("role") === "radiogroup" ? field.querySelector<HTMLElement>("button") : field;
    target?.focus();
  }, [attempt]);

  return { scope, focusFirstError: () => setAttempt((n) => n + 1) };
}

/** Opens each new step at the top of the page. */
export function useTopOnChange(step: string | number | null) {
  const previous = useRef(step);
  // A layout effect, so a `FormErrorLine` that appears with the new step can still scroll to itself after it.
  useLayoutEffect(() => {
    if (previous.current === step) return;
    previous.current = step;
    window.scrollTo(0, 0);
  }, [step]);
}

/** Scrolls the element into view when it appears, as little as needed. */
export function useShowOnAppear<T extends HTMLElement>(shown: unknown) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (shown) ref.current?.scrollIntoView({ block: "nearest" });
  }, [shown]);
  return ref;
}

/** An error about the whole form (not one field), next to its buttons. */
export function FormErrorLine({ message, testId }: { message: string | null; testId: string }) {
  const ref = useShowOnAppear<HTMLParagraphElement>(message);
  if (!message) return null;
  return (
    <p ref={ref} role="alert" className="text-14 text-danger" data-testid={testId}>
      {message}
    </p>
  );
}

export type ScholarshipErrorTexts = Partial<Record<keyof ScholarshipAnswersDraft, string>>;

/** A message for each scholarship question that still needs an answer. */
export function scholarshipErrorTexts(
  answers: ScholarshipAnswersDraft,
  errors: Messages["newForm"]["errors"],
): ScholarshipErrorTexts {
  return Object.fromEntries(
    Object.entries(scholarshipAnswerErrors(answers)).map(([key, problem]) => [
      key,
      problem === "too_long" ? errors.scholarshipTooLong : errors.answerQuestion,
    ]),
  );
}
