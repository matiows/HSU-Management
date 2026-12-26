import {
  FORM_STUDENTS,
  STUDENT_FORMS,
  adminOpening,
  closingChange,
  closingMoment,
  describeRegistration,
  formatAddis,
  opening,
  overlappingForms,
  whyNotAutomatic,
  windowState,
  type ClosingChange,
  type StudentForm,
  type TermDates,
  type TermSurroundings,
  type TermWindow,
  type Window,
} from "@/lib/catalog-rules";
import { withWindows } from "@/lib/term-rules";

/**
 * What an Admin is asked before a change to the terms is saved (decisions → Next term opens
 * automatically). No save opens or closes registration by its automatic time, and no save moves
 * another term's automatic opening, unless the Admin has confirmed it. The effect is worked out by
 * comparing every term before and after the change with the rules that decide what is open.
 */

/** A term as it is saved, or as it will be. Give the functions below every term. */
export type PlannedTerm = Window & TermDates & { id: string; label: string; termCourses: readonly unknown[] };

/** How a change moves the opening of one form of one term. */
export type OpeningChange = {
  /** Null for the term that is being changed. */
  label: string | null;
  form: StudentForm;
  /**
   * `opens` / `closes`: as soon as it is saved. `moves`: it opens later, on another day.
   * `stops`: it was going to open and no longer does. `starts`: the other way round.
   */
  effect: "opens" | "closes" | "stops" | "starts" | "moves";
  /** When it opened or was going to; null when it wasn't. */
  from: Date | null;
  /** When it opens now; null when it doesn't any more, and `why` says why. */
  to: Date | null;
  why?: string;
};

/** Another term open for the same students at the same time. */
export type Overlap = { label: string; description: string };

/** One question per save, with everything the Admin should know. */
export type SaveQuestion = {
  /** New dates move the closing date of the term being changed. */
  closing: ClosingChange | null;
  openings: OpeningChange[];
  overlaps: Overlap[];
};

/** The most important first. */
const EFFECTS: readonly OpeningChange["effect"][] = ["opens", "closes", "stops", "starts", "moves"];

type WindowedTerm = PlannedTerm & TermSurroundings;

function whyNoOpening(term: TermWindow, form: StudentForm): string {
  const next = opening(term, form);
  if (next) return `its registration ends on ${formatAddis(closingMoment(term))}, before its new opening date, ${openingDay(next.at)}`;
  const reason = whyNotAutomatic(term);
  if (reason === "no_courses") return "it has no courses";
  return reason ? "there is no term before it" : "automatic opening is off";
}

/** What happens to one form's automatic opening, or null when nothing does. */
function openingChange(
  before: TermWindow | undefined,
  after: TermWindow,
  form: StudentForm,
  now: Date,
): Omit<OpeningChange, "label" | "form"> | null {
  const [saved, planned] = [before && opening(before, form), opening(after, form)];
  // A time set by an Admin is what the Admin wants.
  if (planned ? !planned.automatic : !saved?.automatic) return null;
  const was = before ? windowState(before, form, now).state : "closed";
  const is = windowState(after, form, now);
  // Past its last day to register: the closing date says so (`closingChange`), not the opening.
  if (is.state === "closed" && closingMoment(after) <= now) return null;

  const from = was === "closed" || !saved ? null : saved.at;
  if (is.state === "closed") {
    if (was === "closed") return null;
    return { effect: was === "open" ? "closes" : "stops", from, to: null, why: whyNoOpening(after, form) };
  }
  const to = planned!.at;
  if (is.state === "open") return was === "open" ? null : { effect: "opens", from, to };
  if (was === "open") return { effect: "closes", from, to };
  if (!from) return { effect: "starts", from, to };
  return from.getTime() === to.getTime() ? null : { effect: "moves", from, to };
}

type TermChange = { id: string; change: OpeningChange };

/** Every automatic opening that changes, the most important first, else in the order of `after`. */
function openingChanges(before: readonly WindowedTerm[], after: readonly WindowedTerm[], now: Date, ownId?: string): TermChange[] {
  const changes = after.flatMap((term) => {
    const saved = before.find(({ id }) => id === term.id);
    const label = term.id === ownId ? null : term.label;
    return STUDENT_FORMS.flatMap((form) => {
      const change = openingChange(saved, term, form, now);
      return change ? [{ id: term.id, change: { label, form, ...change } }] : [];
    });
  });
  return changes.sort((a, b) => EFFECTS.indexOf(a.change.effect) - EFFECTS.indexOf(b.change.effect));
}

const opensNow = ({ change }: TermChange) => change.effect === "opens";
const closesNow = ({ change }: TermChange) => change.effect === "closes";
const changesOf = (changes: readonly TermChange[]) => changes.map(({ change }) => change);

/** The other terms open for the same form at the same time as one of `ids`. */
export function overlapsOf(terms: readonly WindowedTerm[], ids: readonly string[], now: Date): Overlap[] {
  const own = terms.filter(({ id }) => ids.includes(id));
  return terms.flatMap((other) => {
    if (ids.includes(other.id)) return [];
    const forms = STUDENT_FORMS.filter((form) => own.some((term) => overlappingForms(term, other).includes(form)));
    if (forms.length === 0) return [];
    const whom = forms.length === 1 ? ` (overlaps for ${FORM_STUDENTS[forms[0]]} only)` : "";
    return [{ label: other.label, description: `${describeRegistration(other, now)}${whom}` }];
  });
}

/** The same, without the ones that were there before the change. */
function newOverlaps(before: readonly WindowedTerm[], after: readonly WindowedTerm[], ids: readonly string[], now: Date): Overlap[] {
  const already = overlapsOf(before, ids, now).map(({ label }) => label);
  return overlapsOf(after, ids, now).filter(({ label }) => !already.includes(label));
}

/** The question about these openings, with the terms that the ones opening right away are then open together with. */
function withOverlaps(before: readonly WindowedTerm[], after: readonly WindowedTerm[], changes: readonly TermChange[], now: Date): SaveQuestion {
  const opened = changes.filter(opensNow).map(({ id }) => id);
  return { closing: null, openings: changesOf(changes), overlaps: newOverlaps(before, after, opened, now) };
}

/** New terms: those that open right away, and other terms whose opening changes. A later opening of a new term is no news. */
export function createQuestion(saved: readonly PlannedTerm[], planned: readonly PlannedTerm[], now: Date): SaveQuestion | null {
  const [before, after] = [withWindows(saved), withWindows(planned)];
  const isNew = ({ id }: { id: string }) => !before.some((term) => term.id === id);
  const changes = openingChanges(before, after, now).filter((term) => opensNow(term) || !isNew(term));
  return changes.length > 0 ? withOverlaps(before, after, changes, now) : null;
}

/** New dates or courses of a term. Its own opening moving to a later day is no reason to ask, but is said when there is one. */
export function updateQuestion(
  saved: readonly PlannedTerm[],
  planned: readonly PlannedTerm[],
  termId: string,
  now: Date,
): SaveQuestion | null {
  const [before, after] = [withWindows(saved), withWindows(planned)];
  const own = (terms: readonly WindowedTerm[]) => terms.find(({ id }) => id === termId)!;
  const openings = changesOf(openingChanges(before, after, now, termId));
  const closing = closingChange(own(before), own(after), now);
  const asks = closing || openings.some(({ label, effect }) => label !== null || effect === "opens" || effect === "closes");
  if (!asks) return null;

  // That this term opens is said once, with the students it opens for, unless an Admin's time opens the other form.
  const saysOpens = openings.some(({ label, effect }) => label === null && effect === "opens");
  const stateOf = (term: WindowedTerm, form: StudentForm) => windowState(term, form, now).state;
  const opensByAdmin = STUDENT_FORMS.some(
    (form) => adminOpening(own(after), form) && stateOf(own(before), form) !== "open" && stateOf(own(after), form) === "open",
  );
  return {
    closing: closing && saysOpens && !opensByAdmin ? { ...closing, effect: "moves" } : closing,
    openings,
    overlaps: newOverlaps(before, after, [termId], now),
  };
}

/**
 * The schedule form: a form that opens or closes right away because of its automatic time (or
 * because automatic opening is turned off), and terms open at the same time.
 */
export function scheduleQuestion(
  saved: readonly PlannedTerm[],
  planned: readonly PlannedTerm[],
  termId: string,
  now: Date,
): SaveQuestion | null {
  const [before, after] = [withWindows(saved), withWindows(planned)];
  const openings = changesOf(openingChanges(before, after, now, termId).filter((term) => opensNow(term) || closesNow(term)));
  const overlaps = overlapsOf(after, [termId], now);
  return openings.length > 0 || overlaps.length > 0 ? { closing: null, openings, overlaps } : null;
}

/** Deleting always asks. */
export function deleteQuestion(saved: readonly PlannedTerm[], planned: readonly PlannedTerm[], now: Date): SaveQuestion {
  const [before, after] = [withWindows(saved), withWindows(planned)];
  return withOverlaps(before, after, openingChanges(before, after, now), now);
}

/**
 * What the confirm button sends back, so that only what the Admin read counts as confirmed.
 * Without the overlaps: they are a warning, and saving changes nothing about the other term.
 */
export const questionKey = ({ closing, openings }: SaveQuestion): string => JSON.stringify({ closing, openings });

// ---------- In words ----------

/** An opening time; an automatic one is always 12:00 AM, so then the day is enough. */
const openingDay = (date: Date) => formatAddis(date).replace(/, 12:00 AM$/, "");

const days = (dates: readonly (Date | null)[]) => [...new Set(dates.flatMap((date) => (date ? openingDay(date) : [])))].join(" and ");

/** `term` is the label the sentence starts with, shown in bold; null when the text is a whole sentence. */
export type QuestionLine = { term: string | null; text: string };

function openingText(changes: readonly OpeningChange[], once: string): string {
  const [{ effect, why }] = changes;
  const who = changes.length === 2 ? "new and existing students" : FORM_STUDENTS[changes[0].form];
  const from = days(changes.map((change) => change.from));
  const to = days(changes.map((change) => change.to));
  const moves = `its opening date moves from ${from} to ${to}`;
  switch (effect) {
    case "opens":
      return `opens for ${who} as soon as ${once}: ${from ? moves : `its automatic opening ${to.includes(" and ") ? "dates are" : "date is"} ${to}`}.`;
    case "closes":
      return `closes for ${who} as soon as ${once}${to ? `: ${moves}` : ` and no longer opens by itself: ${why}`}.`;
    case "stops":
      return `no longer opens by itself for ${who} on ${from}: ${why}.`;
    case "starts":
      return `opens by itself for ${who} on ${to}. Until now it didn't.`;
    case "moves":
      return `opens for ${who} on ${to} instead of ${from}.`;
  }
}

/** One sentence per term and effect. `once`: when it happens, e.g. "you save". */
export function openingLines(openings: readonly OpeningChange[], once: string): QuestionLine[] {
  const sameTime = (a: Date | null, b: Date | null) => a?.getTime() === b?.getTime();
  // Both forms fit in one sentence, unless each moves from one day to another.
  const fits = (a: OpeningChange, b: OpeningChange) =>
    a.label === b.label &&
    a.effect === b.effect &&
    a.why === b.why &&
    (!a.from || !a.to ? !b.from || !b.to : sameTime(a.from, b.from) && sameTime(a.to, b.to));
  const sentences: OpeningChange[][] = [];
  for (const change of openings) {
    const last = sentences.at(-1);
    if (last && fits(last[0], change)) last.push(change);
    else sentences.push([change]);
  }
  return sentences.map((changes) => {
    const text = openingText(changes, once);
    const { label } = changes[0];
    return label ? { term: label, text } : { term: null, text: `This term ${text}` };
  });
}

function closingText({ effect, from, to }: ClosingChange): string {
  const [before, after] = [formatAddis(from), formatAddis(to)];
  switch (effect) {
    case "closes":
      return `With these dates, the closing date is ${after} instead of ${before}. That has passed, so registration closes as soon as you save.`;
    case "opens":
      return `With these dates, registration closes on ${after} instead of ${before}. It is closed now and opens again as soon as you save.`;
    case "opens_early":
      return `With these dates, registration closes on ${after} instead of ${before}. It isn't open yet and opens as soon as you save.`;
    case "stays_closed":
      return `With these dates, the closing date is ${after} instead of ${before}. Registration is closed now and stays closed.`;
    default:
      return `With these dates, registration closes on ${after} instead of ${before}.`;
  }
}

/** The question about a save, the most important effect first. `save`: the words of the form's own button. */
export function questionText(
  { closing, openings }: SaveQuestion,
  save: { verb: string; plain: string },
): { title: string; lines: QuestionLine[]; confirm: string } {
  const has = (effect: OpeningChange["effect"]) => openings.some((change) => change.effect === effect);
  const again = closing?.effect === "opens" && !has("opens");
  const opens = has("opens") || closing?.effect === "opens" || closing?.effect === "opens_early";
  const closes = has("closes") || closing?.effect === "closes";

  const now = openingLines(openings.filter(({ effect }) => effect === "opens" || effect === "closes"), "you save");
  const later = openingLines(openings.filter(({ effect }) => effect !== "opens" && effect !== "closes"), "you save");
  const closingLine = closing ? [{ term: null, text: closingText(closing) }] : [];
  const closingFirst = closing && ["closes", "opens", "opens_early"].includes(closing.effect);
  const lines = closingFirst ? [...closingLine, ...now, ...later] : [...now, ...closingLine, ...later];

  if (opens && closes) return { title: "Change registration now?", lines, confirm: save.plain };
  if (opens) return { title: again ? "Open registration again?" : "Open registration now?", lines, confirm: `${save.verb} and open registration` };
  if (closes) return { title: "Close registration now?", lines, confirm: `${save.verb} and close registration` };
  if (!closing) return { title: "Change when another term opens?", lines, confirm: save.plain };
  return { title: openings.length > 0 ? "Change the registration dates?" : "Change the closing date?", lines, confirm: save.plain };
}
