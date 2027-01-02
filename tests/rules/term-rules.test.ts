import { describe, expect, it } from "vitest";
import {
  TERM_CHOICES,
  academicYears,
  checkTermRows,
  currentAndNext,
  followingTerm,
  hasStarted,
  latestRegistration,
  newestTermFirst,
  pastHistoryTerms,
  pickedTerm,
  registeredTermStart,
  soonestFirst,
  suggestedTerm,
  termFilterOrder,
  termState,
  termsTabOrder,
  type SavedTerm,
  type TermRowInput,
} from "@/lib/term-rules";
import { CLOSED } from "./window-helpers";

const DEC_26 = new Date("2026-12-26T09:00:00Z");
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const label = (academicYear: string, term: string) => pickedTerm({ academicYear, term })!.label;

describe("the label the site writes", () => {
  it("matches Populi exactly for each of the six terms", () => {
    const labels = TERM_CHOICES.map((choice) => label("2026-2027", choice.value));
    expect(labels).toEqual([
      "2026-2027: Fall 1 (9-10/2026)",
      "2026-2027: Fall 3 (11-12/2026)",
      "2026-2027: Spring 1 (1-2/2027)",
      "2026-2027: Spring 3 (3-4/2027)",
      "2026-2027: Summer 1 (5-6/2027)",
      "2026-2027: Summer 3 (7-8/2027)",
    ]);
  });

  it("comes with the year, season, number and the months it stands for", () => {
    expect(pickedTerm({ academicYear: "2027-2028", term: "Spring 1" })).toEqual({
      label: "2027-2028: Spring 1 (1-2/2028)",
      academicYear: "2027-2028",
      season: "Spring",
      seasonNumber: 1,
      firstDay: day("2028-01-01"),
      lastDay: day("2028-02-29"),
    });
  });

  it("exists only for the six terms and two years that follow each other", () => {
    for (const pick of [
      { academicYear: "2026-2027", term: "Winter 1" },
      { academicYear: "2026-2027", term: "" },
      { academicYear: "2026-2028", term: "Fall 1" },
      { academicYear: "", term: "Fall 1" },
      { academicYear: "2026", term: "Fall 1" },
    ]) {
      expect(pickedTerm(pick), JSON.stringify(pick)).toBeNull();
    }
  });

  it("shows the months next to each term in the list", () => {
    expect(TERM_CHOICES.map((choice) => choice.label)).toEqual([
      "Fall 1 (9-10)",
      "Fall 3 (11-12)",
      "Spring 1 (1-2)",
      "Spring 3 (3-4)",
      "Summer 1 (5-6)",
      "Summer 3 (7-8)",
    ]);
  });
});

describe("academic years offered", () => {
  it("run from 2024-2025 to the one starting next year", () => {
    expect(academicYears(DEC_26)).toEqual(["2024-2025", "2025-2026", "2026-2027", "2027-2028"]);
  });

  it("grow by one in January, counted in Addis Ababa", () => {
    const years2027 = ["2024-2025", "2025-2026", "2026-2027", "2027-2028", "2028-2029"];
    expect(academicYears(new Date("2027-01-15T09:00:00Z"))).toEqual(years2027);
    expect(academicYears(new Date("2026-12-31T21:00:00Z"))).toEqual(years2027);
    expect(academicYears(new Date("2026-12-31T20:59:00Z"))).toHaveLength(4);
  });

  it("keep a saved year that isn't offered", () => {
    expect(academicYears(DEC_26, "3100-3101")).toEqual(["2024-2025", "2025-2026", "2026-2027", "2027-2028", "3100-3101"]);
    expect(academicYears(DEC_26, "2026-2027")).toHaveLength(4);
  });
});

describe("the term New term opens with", () => {
  it("is the next missing term after the newest one, whatever order they were added in", () => {
    const taken = [label("2026-2027", "Fall 3"), label("2025-2026", "Summer 3"), label("2026-2027", "Fall 1")];
    expect(suggestedTerm(taken, DEC_26)).toEqual({ academicYear: "2026-2027", term: "Spring 1" });
    expect(suggestedTerm([...taken].reverse(), DEC_26)).toEqual({ academicYear: "2026-2027", term: "Spring 1" });
  });

  it("goes on in the next academic year after Summer 3", () => {
    expect(suggestedTerm([label("2026-2027", "Summer 3")], DEC_26)).toEqual({ academicYear: "2027-2028", term: "Fall 1" });
  });

  it("doesn't go back to a gap before the newest term", () => {
    const taken = [label("2026-2027", "Fall 1"), label("2026-2027", "Spring 1")];
    expect(suggestedTerm(taken, DEC_26)).toEqual({ academicYear: "2026-2027", term: "Spring 3" });
  });

  it("is nothing once the last term offered exists", () => {
    expect(suggestedTerm([label("2027-2028", "Summer 3")], DEC_26)).toBeNull();
  });

  it("with no terms: the term running now, or the one after it past the halfway day of its months", () => {
    const onEmptySite = (iso: string) => {
      const pick = suggestedTerm([], new Date(iso))!;
      return label(pick.academicYear, pick.term);
    };
    expect(onEmptySite("2026-12-26T09:00:00Z")).toBe("2026-2027: Spring 1 (1-2/2027)");
    // Halfway of 1 Nov – 31 Dec is 1 Dec, which still counts.
    expect(onEmptySite("2026-11-01T09:00:00Z")).toBe("2026-2027: Fall 3 (11-12/2026)");
    expect(onEmptySite("2026-12-01T09:00:00Z")).toBe("2026-2027: Fall 3 (11-12/2026)");
    expect(onEmptySite("2026-12-02T09:00:00Z")).toBe("2026-2027: Spring 1 (1-2/2027)");
    // 2 Dec has already begun in Addis Ababa.
    expect(onEmptySite("2026-12-01T21:00:00Z")).toBe("2026-2027: Spring 1 (1-2/2027)");
    expect(onEmptySite("2027-01-10T09:00:00Z")).toBe("2026-2027: Spring 1 (1-2/2027)");
    expect(onEmptySite("2027-08-20T09:00:00Z")).toBe("2027-2028: Fall 1 (9-10/2027)");
    expect(onEmptySite("2027-09-01T09:00:00Z")).toBe("2027-2028: Fall 1 (9-10/2027)");
  });
});

describe('"Add another term"', () => {
  const years = academicYears(DEC_26);

  it("follows the row above, across academic years, and skips terms that are taken", () => {
    expect(followingTerm({ academicYear: "2026-2027", term: "Spring 1" }, [], years)).toEqual({
      academicYear: "2026-2027",
      term: "Spring 3",
    });
    expect(followingTerm({ academicYear: "2024-2025", term: "Summer 3" }, [], years)).toEqual({
      academicYear: "2025-2026",
      term: "Fall 1",
    });
    const taken = [label("2026-2027", "Spring 3"), label("2026-2027", "Summer 1")];
    expect(followingTerm({ academicYear: "2026-2027", term: "Spring 1" }, taken, years)).toEqual({
      academicYear: "2026-2027",
      term: "Summer 3",
    });
  });

  it("is nothing after the last term offered", () => {
    expect(followingTerm({ academicYear: "2027-2028", term: "Summer 3" }, [], years)).toBeNull();
  });
});

describe("checking the terms on the page", () => {
  const years = academicYears(DEC_26);
  const row = (term: string, startsOn: string, endsOn: string, over: Partial<TermRowInput> = {}): TermRowInput => ({
    academicYear: "2026-2027",
    term,
    startsOn,
    endsOn,
    fee: "1600",
    courseIds: [],
    ...over,
  });
  const saved = (term: string, startsOn: string, endsOn: string): SavedTerm => ({
    label: label("2026-2027", term),
    startsOn: day(startsOn),
    endsOn: day(endsOn),
  });
  const FALL_3 = saved("Fall 3", "2026-11-04", "2026-12-30");
  const problems = (rows: TermRowInput[], terms: SavedTerm[] = [FALL_3]) => checkTermRows(rows, terms, years).problems;

  it("gives back the label, dates and fee of rows without a problem", () => {
    const { problems: none, terms } = checkTermRows([row("Spring 1", "2027-01-04", "2027-02-28", { fee: "1700" })], [FALL_3], years);
    expect(none).toEqual([null]);
    expect(terms).toEqual([
      {
        label: "2026-2027: Spring 1 (1-2/2027)",
        academicYear: "2026-2027",
        season: "Spring",
        seasonNumber: 1,
        startsOn: day("2027-01-04"),
        endsOn: day("2027-02-28"),
        fee: 1700,
      },
    ]);
  });

  it("puts each message on its own row", () => {
    expect(
      problems([
        row("Spring 1", "2027-01-04", "2027-02-28"),
        row("Spring 3", "", "2027-04-25"),
        row("Summer 1", "2027-05-03", ""),
        row("Summer 3", "2027-08-20", "2027-07-05"),
      ]),
    ).toEqual([null, "Enter the start date.", "Enter the end date.", "The end date can't be before the start date."]);
  });

  it("refuses a date that doesn't exist, a bad fee and a missing year or term", () => {
    expect(problems([row("Spring 1", "2027-02-30", "2027-03-01")])).toEqual(["Enter a valid start date."]);
    expect(problems([row("Spring 1", "2027-01-04", "2027-02-28", { fee: "0" })])).toEqual(["The fee must be above 0 birr."]);
    expect(problems([row("", "2027-01-04", "2027-02-28")])).toEqual(["Choose the academic year and the term."]);
    expect(problems([row("Spring 1", "2030-01-04", "2030-02-28", { academicYear: "2029-2030" })])).toEqual([
      "Choose the academic year and the term.",
    ]);
  });

  it("refuses dates that include none of the label's months, and allows dates that only touch them", () => {
    const wrongYear = "These dates are outside this term's months (Jan–Feb 2027). Check the month and the year.";
    expect(problems([row("Spring 1", "2026-01-04", "2026-02-28")])).toEqual([wrongYear]);
    expect(problems([row("Spring 1", "2027-03-01", "2027-04-20")])).toEqual([wrongYear]);
    expect(problems([row("Spring 1", "2027-02-28", "2027-04-20")])).toEqual([null]);
    expect(problems([row("Spring 1", "2026-12-31", "2027-01-01")], [])).toEqual([null]);
  });

  it("refuses an overlap with a saved term and names it; sharing one day overlaps, a gap doesn't", () => {
    const message = "These dates overlap 2026-2027: Fall 3 (11-12/2026), which runs 4 Nov 2026 – 30 Dec 2026.";
    expect(problems([row("Spring 1", "2026-12-28", "2027-02-20")])).toEqual([message]);
    expect(problems([row("Spring 1", "2026-12-30", "2027-02-20")])).toEqual([message]);
    expect(problems([row("Spring 1", "2026-12-31", "2027-02-20")])).toEqual([null]);
    // A term around the saved one overlaps too.
    expect(problems([row("Spring 1", "2026-10-01", "2027-02-20")])).toEqual([message]);
  });

  it("refuses an overlap with a row above and names it, on the lower row", () => {
    expect(problems([row("Spring 1", "2027-01-04", "2027-03-01"), row("Spring 3", "2027-03-01", "2027-04-25")])).toEqual([
      null,
      "These dates overlap 2026-2027: Spring 1 (1-2/2027), which runs 4 Jan 2027 – 1 Mar 2027.",
    ]);
  });

  it("refuses a term that exists already, or is on the page twice", () => {
    expect(problems([row("Fall 3", "2026-11-04", "2026-12-30")])).toEqual(["This term already exists."]);
    expect(problems([row("Spring 1", "2027-01-04", "2027-01-20"), row("Spring 1", "2027-02-01", "2027-02-20")])).toEqual([
      null,
      "This term is on the page twice.",
    ]);
  });
});

describe("which term is open, current, upcoming or past", () => {
  /** Registration is closed unless `opensAt` is given. */
  const term = (startsOn: string, endsOn: string, opensAt?: string, closesAt?: string) => ({
    ...CLOSED,
    startsOn: day(startsOn),
    endsOn: day(endsOn),
    opensAt: opensAt ? new Date(opensAt) : null,
    closesAt: closesAt ? new Date(closesAt) : null,
  });
  const fall3 = term("2026-11-04", "2026-12-30");
  const spring1 = term("2027-01-06", "2027-02-24");

  it("counts the first and the last day, by the date in Addis Ababa", () => {
    // Addis Ababa is UTC+3: its midnight is 21:00 UTC the day before.
    expect(termState(fall3, new Date("2026-11-03T20:59:59Z"))).toBe("upcoming");
    expect(termState(fall3, new Date("2026-11-03T21:00:00Z"))).toBe("current");
    expect(termState(fall3, new Date("2026-12-30T20:59:59Z"))).toBe("current");
    expect(termState(fall3, new Date("2026-12-30T21:00:00Z"))).toBe("past");
  });

  it("has no current term in the gap between two terms", () => {
    const gap = new Date("2027-01-02T09:00:00Z");
    expect([fall3, spring1].map((t) => termState(t, gap))).toEqual(["past", "upcoming"]);
  });

  it("is open while registration is open, whether the term is current or upcoming", () => {
    const now = new Date("2026-12-26T09:00:00Z");
    const open = "2026-12-01T00:00:00Z";
    expect(termState(term("2026-12-16", "2027-01-20", open), now)).toBe("open");
    expect(termState(term("2027-01-06", "2027-02-24", open), now)).toBe("open");
    // Not open yet, or closed again: the dates decide.
    expect(termState(term("2027-01-06", "2027-02-24", "2027-01-01T00:00:00Z"), now)).toBe("upcoming");
    expect(termState(term("2026-12-16", "2027-01-20", open, "2026-12-20T00:00:00Z"), now)).toBe("current");
  });

  it("stops being open after its halfway day, though nobody closed it", () => {
    // 4 Nov – 30 Dec: the last day to register is 2 Dec.
    const opened = term("2026-11-04", "2026-12-30", "2026-10-20T00:00:00Z");
    expect(termState(opened, new Date("2026-12-02T20:59:59Z"))).toBe("open");
    expect(termState(opened, new Date("2026-12-02T21:00:00Z"))).toBe("current");
    expect(termState(opened, new Date("2026-12-31T09:00:00Z"))).toBe("past");
  });

  it("has started from its first day on, open or not", () => {
    expect(hasStarted(fall3, new Date("2026-11-03T20:59:59Z"))).toBe(false);
    expect(hasStarted(fall3, new Date("2026-11-03T21:00:00Z"))).toBe(true);
    expect(hasStarted(fall3, new Date("2030-01-01T00:00:00Z"))).toBe(true);
    expect(hasStarted(term("2027-01-06", "2027-02-24", "2026-12-01T00:00:00Z"), DEC_26)).toBe(false);
  });

  it("the start note of a student's own term goes once the term is over, never saying a past term is current", () => {
    const note = (now: string) => registeredTermStart(fall3, new Date(now));
    expect(note("2026-11-03T20:59:59Z")).toEqual({ startsOn: "2026-11-04", started: false });
    expect(note("2026-12-30T20:59:59Z")).toEqual({ startsOn: "2026-11-04", started: true });
    expect(note("2026-12-30T21:00:00Z")).toBeNull();
  });
});

describe("the order of terms in each list", () => {
  const OPEN = "2026-12-01T00:00:00Z";
  const listed = (name: string, startsOn: string, endsOn: string, opensAt?: string) => ({
    ...CLOSED,
    name,
    startsOn: day(startsOn),
    endsOn: day(endsOn),
    opensAt: opensAt ? new Date(opensAt) : null,
    closesAt: null,
  });
  type Listed = ReturnType<typeof listed>;
  // Halfway on 3 Jan 2027, so it can still be open on 26 Dec.
  const current = listed("current", "2026-12-16", "2027-01-20");
  const terms = [
    listed("past, older", "2026-05-06", "2026-06-24"),
    listed("upcoming, later", "2027-06-02", "2027-07-21"),
    listed("open, upcoming", "2027-01-27", "2027-03-17", OPEN),
    // A scheduled opening doesn't move a term: it is upcoming like any other.
    listed("upcoming, sooner", "2027-03-31", "2027-05-19", "2027-02-01T00:00:00Z"),
    current,
    listed("past, newer", "2026-09-02", "2026-10-28"),
  ];
  const withCurrentOpen = terms.map((t) => (t === current ? listed("open, current", "2026-12-16", "2027-01-20", OPEN) : t));
  /** The names in order, checking that the order they come in doesn't matter. */
  const names = (sort: (terms: Listed[], now: Date) => Listed[], input = terms) => {
    const sorted = sort(input, DEC_26).map((t) => t.name);
    expect(sort([...input].reverse(), DEC_26).map((t) => t.name)).toEqual(sorted);
    return sorted;
  };

  it("Terms tab: open, current, upcoming (soonest first), past (newest first)", () => {
    expect(names(termsTabOrder)).toEqual([
      "open, upcoming", "current", "upcoming, sooner", "upcoming, later", "past, newer", "past, older",
    ]);
  });

  it("directory Term filter: open, current, past (newest first), upcoming (soonest first)", () => {
    expect(names(termFilterOrder)).toEqual([
      "open, upcoming", "current", "past, newer", "past, older", "upcoming, sooner", "upcoming, later",
    ]);
  });

  it("shows a term that is open and current once, under open; several open ones soonest first", () => {
    expect(names(termsTabOrder, withCurrentOpen)).toEqual([
      "open, current", "open, upcoming", "upcoming, sooner", "upcoming, later", "past, newer", "past, older",
    ]);
    expect(names(termFilterOrder, withCurrentOpen).slice(0, 3)).toEqual(["open, current", "open, upcoming", "past, newer"]);
  });

  it("past course history: only terms that have started, the current one first, then past newest first", () => {
    expect(names(pastHistoryTerms)).toEqual(["current", "past, newer", "past, older"]);
    expect(names(pastHistoryTerms, withCurrentOpen)).toEqual(["open, current", "past, newer", "past, older"]);
    expect(pastHistoryTerms(terms, new Date("2026-01-01T00:00:00Z"))).toEqual([]);
  });

  it("student forms: soonest start first", () => {
    expect(names((list) => soonestFirst(list))[0]).toBe("past, older");
    expect(soonestFirst(withCurrentOpen.filter((t) => t.name.startsWith("open"))).map((t) => t.name)).toEqual([
      "open, current", "open, upcoming",
    ]);
  });
});

describe("a student's registrations by term", () => {
  const registration = (id: string, startsOn: string) => ({ id, term: { startsOn: day(startsOn) } });
  const a = registration("a", "2026-01-07");
  const b = registration("b", "2026-09-02");
  const c = registration("c", "2025-09-03");

  it("go newest term first, whatever order they come in", () => {
    expect(newestTermFirst([a, b, c]).map((r) => r.id)).toEqual(["b", "a", "c"]);
    expect(newestTermFirst([c, b, a]).map((r) => r.id)).toEqual(["b", "a", "c"]);
  });

  it("the latest one is in the newest term; none without registrations", () => {
    expect(latestRegistration([a, b, c])?.id).toBe("b");
    expect(latestRegistration([])).toBeNull();
  });
});

describe("the two terms on Home: the last one that has started, and the one after it", () => {
  const term = (name: string, startsOn: string, endsOn: string) => ({ name, startsOn: day(startsOn), endsOn: day(endsOn) });
  const summer3 = term("Summer 3", "2026-07-06", "2026-08-22");
  const fall1 = term("Fall 1", "2026-09-07", "2026-10-31");
  const fall3 = term("Fall 3", "2026-11-09", "2027-01-03");
  const spring1 = term("Spring 1", "2027-01-04", "2027-02-28");
  const spring3 = term("Spring 3", "2027-03-08", "2027-05-02");
  const every = [spring1, summer3, spring3, fall3, fall1]; // in any order

  // Addis Ababa is UTC+3: its midnight is 21:00 UTC the day before.
  it.each<[string, { name: string }[], string, string[]]>([
    ["the first day of a term", every, "2026-11-08T21:00:00Z", ["Fall 3", "Spring 1"]],
    ["the last moment before it", every, "2026-11-08T20:59:59.999Z", ["Fall 1", "Fall 3"]],
    ["after the halfway day, when HSU enrollment goes on to the next one", every, "2026-12-26T09:00:00Z", ["Fall 3", "Spring 1"]],
    ["the last day of a term, until midnight", every, "2027-01-03T20:59:59.999Z", ["Fall 3", "Spring 1"]],
    ["the next term starts the day after", every, "2027-01-03T21:00:00Z", ["Spring 1", "Spring 3"]],
    ["the day after the last day, with days between", every, "2027-02-28T21:00:00Z", ["Spring 1", "Spring 3"]],
    ["the last moment between two terms", every, "2027-03-07T20:59:59.999Z", ["Spring 1", "Spring 3"]],
    ["the end of the days between two terms", every, "2027-03-07T21:00:00Z", ["Spring 3"]],
    ["before the first term ever", every, "2026-07-05T20:59:59.999Z", ["Summer 3"]],
    ["no next term", [fall1, fall3], "2026-12-01T09:00:00Z", ["Fall 3"]],
    ["no next term, and the last one is over", [fall1, fall3], "2027-06-01T09:00:00Z", ["Fall 3"]],
    ["one term that hasn't started", [fall3], "2026-11-08T20:59:59.999Z", ["Fall 3"]],
    ["one term that runs", [fall3], "2026-11-08T21:00:00Z", ["Fall 3"]],
    ["one term that is over", [fall3], "2027-01-03T21:00:00Z", ["Fall 3"]],
    ["no terms at all", [], "2027-01-02T09:00:00Z", []],
  ])("%s", (_, terms, now, expected) => {
    expect(currentAndNext(terms as typeof every, new Date(now)).map(({ name }) => name)).toEqual(expected);
  });

  it("leaves the list it was given as it was", () => {
    const given = [spring1, fall3];
    currentAndNext(given, DEC_26);
    expect(given).toEqual([spring1, fall3]);
  });
});
