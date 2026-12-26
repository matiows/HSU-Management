import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { describeOpening } from "@/lib/catalog-rules";
import { getNewFormEligibility } from "@/lib/new-student";
import { questionKey, type SaveQuestion } from "@/lib/save-question-rules";
import type { TermRowInput } from "@/lib/term-rules";
import { closeTermNow, createTerms, deleteTerm, getTerm, openTermNow, setTermWindow, updateTerm, type WindowInput } from "@/lib/terms";
import { createCatalog } from "./existing-helpers";
import { createStaff, db, makeTerm, resetDatabase, termRow } from "./helpers";

// Auto-opening ticket 03: a save that opens registration by its automatic time, or moves another
// term's opening, is stored only after the Admin has confirmed exactly that.

const SPRING_1 = "2026-2027: Spring 1 (1-2/2027)";
const SPRING_3 = "2026-2027: Spring 3 (3-4/2027)";
const SUMMER_1 = "2026-2027: Summer 1 (5-6/2027)";
const DATES: Record<string, { startsOn: string; endsOn: string }> = {
  [SPRING_1]: { startsOn: "2027-01-04", endsOn: "2027-02-28" },
  [SPRING_3]: { startsOn: "2027-03-01", endsOn: "2027-04-25" },
  [SUMMER_1]: { startsOn: "2027-05-03", endsOn: "2027-06-27" },
};
const at = (iso: string) => new Date(iso);
/** 12:00 AM in Addis Ababa on a day. */
const midnight = (day: string) => new Date(at(day).getTime() - 3 * 3_600_000);
const JAN_10 = at("2027-01-10T09:00:00Z");
const FEB_10 = at("2027-02-10T09:00:00Z");

let adminId: string;
let courseIds: string[];

const term = (label: string, overrides: Partial<TermRowInput> & { automatic?: boolean } = {}) =>
  makeTerm(adminId, label, { courseIds, automatic: true, ...DATES[label], ...overrides });
const row = (label: string, overrides: Partial<TermRowInput> = {}) => termRow(label, { courseIds, ...DATES[label], ...overrides });
const schedule = (window: Partial<Record<"new" | "existing" | "closes", string>> & { automatic?: boolean }): WindowInput => {
  const time = (date = "") => ({ date, hour: "", minute: "", period: "" });
  return {
    automatic: window.automatic ?? true,
    opens: { new: time(window.new), existing: time(window.existing) },
    closes: time(window.closes),
  };
};

type Saved = { ok: true; value: { saved: true } | { saved: false; question: SaveQuestion } } | { ok: false; error: string };
/** The question a save came back with; fails when it was saved or refused. */
function asked(result: Saved): SaveQuestion {
  if (!result.ok) throw new Error(result.error);
  if (result.value.saved) throw new Error("Saved without a question");
  return result.value.question;
}
const saved = { ok: true, value: { saved: true } };

const everything = () => Promise.all([db.term.findMany({ include: { termCourses: true }, orderBy: { startsOn: "asc" } }), db.auditEntry.count()]);
const opensForNew = async (termId: string) => describeOpening((await getTerm(termId))!, "new").time;
const offered = async (now: Date) => (await getNewFormEligibility(now)).eligibleTerms.map(({ label }) => label);

beforeEach(async () => {
  await resetDatabase();
  adminId = (await createStaff("ADMIN")).id;
  courseIds = Object.values(await createCatalog()).map(({ id }) => id);
});

// Terms that open by themselves must not stay behind for the browser tests.
afterAll(resetDatabase);

describe("new dates that move the next term's opening", () => {
  const shorten = (termId: string, confirmed: string | false, now: Date) =>
    updateTerm(adminId, termId, row(SPRING_3, { endsOn: "2027-04-11" }), confirmed, now);

  it("ask with its old and new date and save nothing; confirmed, they are saved", async () => {
    await term(SPRING_1, { automatic: false });
    const spring3 = await term(SPRING_3);
    const summer1 = await term(SUMMER_1);
    const before = await everything();
    const question = asked(await shorten(spring3, false, JAN_10));
    expect(question).toMatchObject({
      closing: { effect: "moves" },
      openings: [{ label: SUMMER_1, form: "new", effect: "moves", from: midnight("2027-03-30"), to: midnight("2027-03-23") }],
    });
    expect(await everything()).toEqual(before);

    expect(await shorten(spring3, questionKey(question), JAN_10)).toEqual(saved);
    expect(await opensForNew(summer1)).toBe("23 Mar 2027, 12:00 AM");
  });

  it("another question by then: that one is asked, and nothing is saved", async () => {
    await term(SPRING_1, { automatic: false });
    const spring3 = await term(SPRING_3);
    await term(SUMMER_1);
    const first = asked(await shorten(spring3, false, JAN_10));
    const before = await everything();
    // The page stayed open until 24 Mar: by now Summer 1 would open as soon as it is saved.
    const later = at("2027-03-24T09:00:00Z");
    const second = asked(await shorten(spring3, questionKey(first), later));
    expect(second.openings).toMatchObject([{ label: SUMMER_1, effect: "opens" }]);
    expect(await everything()).toEqual(before);
    expect(await shorten(spring3, questionKey(second), later)).toEqual(saved);
    expect(await offered(later)).toEqual([SUMMER_1]);
  });

  it("no question for a time an Admin set, with automatic opening off, or past the halfway day", async () => {
    const spring1 = await term(SPRING_1, { automatic: false });
    const spring3 = await term(SPRING_3);
    const save = (endsOn: string, now: Date) => updateTerm(adminId, spring1, row(SPRING_1, { endsOn }), false, now);
    asked(await save("2027-02-14", JAN_10));
    expect(await save("2027-02-21", at("2027-04-05T09:00:00Z"))).toEqual(saved);
    await setTermWindow(adminId, spring3, schedule({ new: "2027-02-05" }), false, JAN_10);
    expect(await save("2027-02-14", JAN_10)).toEqual(saved);
    await setTermWindow(adminId, spring3, schedule({ automatic: false }), false, JAN_10);
    expect(await save("2027-02-28", JAN_10)).toEqual(saved);
  });
});

describe("a new term", () => {
  it("that opens right away asks first; none of the page is stored until it is confirmed", async () => {
    await term(SPRING_1, { automatic: false });
    const before = await everything();
    const rows = [row(SPRING_3), row(SUMMER_1)];
    const question = asked(await createTerms(adminId, rows, false, FEB_10));
    expect(question.openings).toEqual([{ label: SPRING_3, form: "new", effect: "opens", from: null, to: midnight("2027-02-02") }]);
    expect(await everything()).toEqual(before);
    expect(await offered(FEB_10)).toEqual([]);

    const result = await createTerms(adminId, rows, questionKey(question), FEB_10);
    expect(result).toMatchObject({ ok: true, value: { saved: true, termIds: [expect.any(String), expect.any(String)] } });
    expect(await offered(FEB_10)).toEqual([SPRING_3]);
  });

  it("before a term that is open: that one closes", async () => {
    await term(SPRING_1, { automatic: false });
    await term(SUMMER_1);
    expect(await offered(FEB_10)).toEqual([SUMMER_1]);
    const question = asked(await createTerms(adminId, [row(SPRING_3)], false, FEB_10));
    expect(question.openings.map(({ label, effect }) => [label, effect])).toEqual([[SPRING_3, "opens"], [SUMMER_1, "closes"]]);
    expect(await createTerms(adminId, [row(SPRING_3)], questionKey(question), FEB_10)).toMatchObject({ value: { saved: true } });
    expect(await offered(FEB_10)).toEqual([SPRING_3]);
  });

  it("that opens later is stored without a question; a problem in a row comes before any question", async () => {
    await term(SPRING_1, { automatic: false });
    expect(await createTerms(adminId, [row(SPRING_3), row(SUMMER_1, { startsOn: "" })], false, FEB_10)).toMatchObject({
      ok: false,
      problems: [null, "Enter the start date."],
    });
    expect(await createTerms(adminId, [row(SPRING_3)], false, JAN_10)).toMatchObject({ ok: true, value: { saved: true } });
  });
});

describe("the term's own page", () => {
  it("the first course asks when it opens the term right away", async () => {
    await term(SPRING_1, { automatic: false });
    const spring3 = await term(SPRING_3, { courseIds: [] });
    const question = asked(await updateTerm(adminId, spring3, row(SPRING_3), false, FEB_10));
    expect(question.openings).toMatchObject([{ label: null, form: "new", effect: "opens" }, { label: null, form: "existing", effect: "starts" }]);
    expect(await offered(FEB_10)).toEqual([]);
    expect(await updateTerm(adminId, spring3, row(SPRING_3), questionKey(question), FEB_10)).toEqual(saved);
    expect(await offered(FEB_10)).toEqual([SPRING_3]);
  });

  it("automatic opening turned back on asks when its time has passed", async () => {
    await term(SPRING_1, { automatic: false });
    const spring3 = await term(SPRING_3, { automatic: false });
    const on = schedule({});
    const question = asked(await setTermWindow(adminId, spring3, on, false, FEB_10));
    expect(question).toEqual({
      closing: null,
      openings: [{ label: null, form: "new", effect: "opens", from: null, to: midnight("2027-02-02") }],
      overlaps: [],
    });
    expect((await getTerm(spring3))!.opensAutomatically).toBe(false);
    expect(await setTermWindow(adminId, spring3, on, questionKey(question), FEB_10)).toEqual(saved);
    expect(await offered(FEB_10)).toEqual([SPRING_3]);
  });

  it("automatic opening turned off asks while the term is open by itself, and closes it once confirmed", async () => {
    await term(SPRING_1, { automatic: false });
    const spring3 = await term(SPRING_3);
    const off = schedule({ automatic: false });
    const before = await everything();
    const question = asked(await setTermWindow(adminId, spring3, off, false, FEB_10));
    expect(question.openings).toMatchObject([{ label: null, form: "new", effect: "closes", to: null }]);
    expect(await everything()).toEqual(before);
    expect(await offered(FEB_10)).toEqual([SPRING_3]);
    expect(await setTermWindow(adminId, spring3, off, questionKey(question), FEB_10)).toEqual(saved);
    expect(await offered(FEB_10)).toEqual([]);
  });

  it("a term that opened between the question and the confirmation is no reason to ask again", async () => {
    const spring1 = await term(SPRING_1, { automatic: false });
    const spring3 = await term(SPRING_3, { automatic: false });
    const summer1 = await term(SUMMER_1, { automatic: false });
    await openTermNow(adminId, spring1, true, JAN_10);
    const times = schedule({ automatic: false, new: "2027-01-20", existing: "2027-01-20" });
    const question = asked(await setTermWindow(adminId, spring3, times, false, JAN_10));
    expect(question.overlaps.map(({ label }) => label)).toEqual([SPRING_1]);
    await openTermNow(adminId, summer1, true, JAN_10);
    expect(await setTermWindow(adminId, spring3, times, questionKey(question), JAN_10)).toEqual(saved);
  });

  it("a cleared closing time after Close now asks before it opens again", async () => {
    await term(SPRING_1, { automatic: false });
    const spring3 = await term(SPRING_3);
    await closeTermNow(adminId, spring3, FEB_10);
    const later = at("2027-02-11T09:00:00Z");
    expect(asked(await setTermWindow(adminId, spring3, schedule({}), false, later)).openings).toMatchObject([{ effect: "opens" }]);
    // Open now is what it says: nothing new to ask.
    expect(await openTermNow(adminId, spring3, false, later)).toEqual(saved);
  });
});

describe("deleting a term", () => {
  it("always asks, and says when the next term opens as soon as it is gone", async () => {
    await term(SPRING_1, { automatic: false });
    const spring3 = await term(SPRING_3);
    const summer1 = await term(SUMMER_1);
    const before = await everything();
    expect(asked(await deleteTerm(adminId, summer1, false, FEB_10))).toEqual({ closing: null, openings: [], overlaps: [] });
    const question = asked(await deleteTerm(adminId, spring3, false, FEB_10));
    expect(question.openings).toEqual([
      { label: SUMMER_1, form: "new", effect: "opens", from: midnight("2027-03-30"), to: midnight("2027-02-02") },
    ]);
    expect(await everything()).toEqual(before);
    expect(await deleteTerm(adminId, spring3, questionKey(question), FEB_10)).toEqual(saved);
    expect(await offered(FEB_10)).toEqual([SUMMER_1]);
  });
});
