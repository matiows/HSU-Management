"use client";

import type { Lang, Messages } from "@/i18n";
import type { ExistingCardOption } from "@/lib/existing-student";

/** Course cards for one term, with neutral wording (never a result). */
export function CourseCards({
  lang,
  copy,
  cards,
  selectedCourseId,
  onSelect,
}: {
  lang: Lang;
  copy: Messages["existingForm"]["courseStep"];
  cards: ExistingCardOption[];
  selectedCourseId: string | null;
  onSelect: (courseId: string) => void;
}) {
  function cardText(option: ExistingCardOption) {
    if (option.kind === "next") return copy.cardNext;
    if (option.kind === "again") return copy.cardAgain;
    return copy.cardStarter;
  }

  return (
    <div className="space-y-2">
      <p className="text-14 font-medium text-brand">{copy.pickCourse}</p>
      <div role="radiogroup" aria-label={copy.pickCourse} className="space-y-2">
        {cards.map((option) => {
          const selected = option.courseId === selectedCourseId;
          return (
            <button
              key={option.courseId}
              type="button"
              role="radio"
              aria-checked={selected}
              className={`w-full rounded-md border px-3 py-2 text-left transition-colors ${
                selected ? "border-brand bg-canvas ring-2 ring-gold/60" : "border-field bg-white hover:border-brand"
              }`}
              onClick={() => onSelect(option.courseId)}
              data-testid="course-card"
              data-course-id={option.courseId}
            >
              <span className="block break-words text-15 font-medium text-foreground">
                {lang === "am" ? option.nameAm : option.nameEn}
              </span>
              <span className="block text-13 text-muted">{cardText(option)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
