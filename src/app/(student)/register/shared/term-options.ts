import type { DropdownOption } from "@/components/dropdown";
import { fillText, type Messages } from "@/i18n";
import { formatDay } from "@/lib/catalog-rules";
import type { TermStartInfo } from "@/lib/term-rules";

type TermChoice = TermStartInfo & { id: string; label: string };

/** Whether a term is current or upcoming, and when it started or starts. Shown with every term, also a single one. */
export function termNote({ startsOn, started }: TermStartInfo, copy: Messages["newForm"]["courseStep"]): string {
  return fillText(started ? copy.termCurrent : copy.termUpcoming, { date: formatDay(new Date(startsOn)) });
}

/** The open terms as dropdown choices, each with its note. */
export function termOptions(terms: readonly TermChoice[], copy: Messages["newForm"]["courseStep"]): DropdownOption[] {
  return terms.map((term) => ({ value: term.id, label: term.label, note: termNote(term, copy) }));
}
