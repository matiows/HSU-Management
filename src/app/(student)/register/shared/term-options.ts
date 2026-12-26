import type { DropdownOption } from "@/components/dropdown";
import { fillText, type Messages } from "@/i18n";
import { formatDay } from "@/lib/catalog-rules";
import type { TermStartInfo } from "@/lib/term-rules";

type TermChoice = TermStartInfo & { id: string; label: string };

/**
 * The open terms as dropdown choices. With several to choose from, each says whether it is
 * current or upcoming and when it started or starts; with one there is nothing extra to say.
 */
export function termOptions(terms: readonly TermChoice[], copy: Messages["newForm"]["courseStep"]): DropdownOption[] {
  return terms.map(({ id, label, startsOn, started }) => {
    const note = fillText(started ? copy.termCurrent : copy.termUpcoming, { date: formatDay(new Date(startsOn)) });
    return { value: id, label, ...(terms.length > 1 ? { note } : {}) };
  });
}
