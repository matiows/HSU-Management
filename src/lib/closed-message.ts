import { fillText, type Messages } from "@/i18n";
import { formatDay } from "@/lib/catalog-rules";
import type { NextOpening } from "@/lib/term-rules";

/**
 * What a closed student form says: which term opens next and when, or the form's `usual` closed
 * message when no opening is planned (also for a form saved before openings were named).
 */
export function closedText(usual: string, next: NextOpening | null | undefined, t: Messages): string {
  if (!next) return usual;
  return fillText(t.newForm.closed.opensOn, { term: next.label, date: formatDay(new Date(next.opensOn)) });
}
