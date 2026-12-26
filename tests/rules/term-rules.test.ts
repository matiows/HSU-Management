import { describe, expect, it } from "vitest";
import {
  TERM_CHOICES,
  academicYears,
  checkTermRows,
  followingTerm,
  pickedTerm,
  suggestedTerm,
  type SavedTerm,
  type TermRowInput,
} from "@/lib/term-rules";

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
