"use client";

import { useId } from "react";
import { FieldErrorText, fieldErrorProps } from "@/components/form-parts";
import type { Lang, Messages } from "@/i18n";
import type { ExistingCardOption } from "@/lib/existing-student";

/** Course cards for one term, with neutral wording (never a result). */
export function CourseCards({
  lang,
  copy,
  cards,
  selectedCourseId,
  onSelect,
  error,
}: {
  lang: Lang;
  copy: Messages["existingForm"]["courseStep"];
  cards: ExistingCardOption[];
  selectedCourseId: string | null;
  onSelect: (courseId: string) => void;
  error?: string | null;
}) {
  const errorId = useId();

  function cardText(option: ExistingCardOption) {
    if (option.kind === "next") return copy.cardNext;
    if (option.kind === "again") return copy.cardAgain;
    if (option.kind === "starter") return copy.cardStarter;
    return null;
  }

  return (
    <div className="space-y-2">
      <p className="text-14 font-medium text-brand">{copy.pickCourse}</p>
      <div
        role="radiogroup"
        aria-label={copy.pickCourse}
        className="space-y-2"
        {...fieldErrorProps(error, errorId)}
      >
        {cards.map((option) => {
          const selected = option.courseId === selectedCourseId;
          const text = cardText(option);
          return (
            <button
              key={option.courseId}
              type="button"
              role="radio"
              aria-checked={selected}
              className={`flex w-full items-start gap-3 rounded-md border px-3 py-2 text-left transition-colors ${
                selected
                  ? "border-brand bg-canvas ring-2 ring-gold/60"
                  : `${error ? "border-danger" : "border-field"} bg-white hover:border-brand`
              }`}
              onClick={() => onSelect(option.courseId)}
              data-testid="course-card"
              data-course-id={option.courseId}
            >
              <span
                aria-hidden="true"
                className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border-2 bg-white ${
                  selected ? "border-brand" : "border-field"
                }`}
                data-testid="course-card-mark"
              >
                {selected && <span className="size-2.5 rounded-full bg-brand" data-testid="course-card-mark-fill" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block break-words text-15 font-medium text-foreground">
                  {lang === "am" ? option.nameAm : option.nameEn}
                </span>
                {text && <span className="block text-13 text-muted">{text}</span>}
              </span>
            </button>
          );
        })}
      </div>
      {error && <FieldErrorText id={errorId} message={error} size="student" />}
    </div>
  );
}
