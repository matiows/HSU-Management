import { describe, expect, it } from "vitest";
import {
  EMPTY_DATE,
  MONTH_NAMES,
  addisToday,
  addisYear,
  dateProblem,
  halfwayDay,
  isRealDate,
  joinDate,
  pickDatePart,
  splitDate,
  yearChoices,
} from "@/lib/date-rules";

const parts = (day: string, month: string, year: string) => ({ day, month, year });

describe("building and parsing YYYY-MM-DD from day, month and year", () => {
  it("joins the three parts into the date the server reads", () => {
    expect(joinDate(parts("02", "11", "2026"))).toBe("2026-11-02");
  });

  it("splits a saved date back into its three parts", () => {
    expect(splitDate("2026-11-02")).toEqual(parts("02", "11", "2026"));
  });

  it("no date is three blanks, and three blanks are no date", () => {
    expect(splitDate("")).toEqual(EMPTY_DATE);
    expect(joinDate(EMPTY_DATE)).toBe("");
  });

  it("keeps a half-picked date as it is, so the server refuses it", () => {
    const half = parts("02", "", "2026");
    expect(joinDate(half)).toBe("2026--02");
    expect(splitDate("2026--02")).toEqual(half);
    expect(isRealDate(joinDate(half))).toBe(false);
  });

  it("anything else is no date", () => {
    expect(splitDate("11/02/2026")).toEqual(EMPTY_DATE);
  });

  it("months are named Jan … Dec", () => {
    expect(MONTH_NAMES).toEqual(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]);
  });
});

describe("what is wrong with a picked date", () => {
  it("a real date is fine", () => {
    expect(dateProblem(parts("29", "02", "2028"), { required: true })).toBeNull();
    expect(isRealDate("2028-02-29")).toBe(true);
  });

  it("refuses a day the month doesn't have, naming it", () => {
    expect(dateProblem(parts("31", "02", "2027"), { required: false })).toBe("31 Feb 2027 isn't a real date.");
    expect(dateProblem(parts("29", "02", "2027"), { required: false })).toBe("29 Feb 2027 isn't a real date.");
    expect(dateProblem(parts("31", "04", "2026"), { required: false })).toBe("31 Apr 2026 isn't a real date.");
    expect(isRealDate("2027-02-31")).toBe(false);
  });

  it("asks for all three parts when only some are picked", () => {
    expect(dateProblem(parts("02", "11", ""), { required: false })).toBe("Pick the day, month and year.");
  });

  it("an optional date may stay empty; a required one may not", () => {
    expect(dateProblem(EMPTY_DATE, { required: false })).toBeNull();
    expect(dateProblem(EMPTY_DATE, { required: true })).toBe("Pick the day, month and year.");
  });
});

describe("picking a part", () => {
  const picked = parts("02", "11", "2026");

  it("changes only that part", () => {
    expect(pickDatePart(picked, "month", "12", { required: false })).toEqual(parts("02", "12", "2026"));
  });

  it("the blank choice in any part clears the whole optional date", () => {
    for (const part of ["day", "month", "year"] as const) {
      expect(pickDatePart(picked, part, "", { required: false })).toEqual(EMPTY_DATE);
    }
  });

  it("a required date keeps its other parts", () => {
    expect(pickDatePart(picked, "day", "", { required: true })).toEqual(parts("", "11", "2026"));
  });
});

describe("years offered", () => {
  it("term dates: 2024 to this year + 2, oldest first", () => {
    expect(yearChoices("term", 2026)).toEqual(["2024", "2025", "2026", "2027", "2028"]);
    expect(yearChoices("term", 2030)).toEqual(["2024", "2025", "2026", "2027", "2028", "2029", "2030", "2031", "2032"]);
  });

  it("date of birth: 15 to 100 years ago, newest first", () => {
    const years = yearChoices("birth", 2026);
    expect(years[0]).toBe("2011");
    expect(years.at(-1)).toBe("1926");
    expect(years).toHaveLength(86);
  });

  it("a saved year outside the range is still offered, in order", () => {
    expect(yearChoices("term", 2026, "2102")).toEqual(["2024", "2025", "2026", "2027", "2028", "2102"]);
    expect(yearChoices("term", 2026, "2020")[0]).toBe("2020");
    const birth = yearChoices("birth", 2026, "1920");
    expect(birth.at(-1)).toBe("1920");
    expect(yearChoices("birth", 2026, "2015")[0]).toBe("2015");
    expect(yearChoices("term", 2026, "2026")).toHaveLength(5);
  });

  it("the current year is the year in Addis Ababa", () => {
    // 31 Dec 2026, 22:00 UTC is already 1 Jan 2027 in Addis Ababa (UTC+3).
    expect(addisYear(new Date("2026-12-31T22:00:00Z"))).toBe(2027);
    expect(addisYear(new Date("2026-12-31T20:00:00Z"))).toBe(2026);
  });
});

describe("calendar days", () => {
  const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

  it("today is the date in Addis Ababa", () => {
    expect(addisToday(new Date("2026-12-26T09:00:00Z"))).toEqual(day("2026-12-26"));
    expect(addisToday(new Date("2026-12-25T21:00:00Z"))).toEqual(day("2026-12-26"));
    expect(addisToday(new Date("2026-12-25T20:59:00Z"))).toEqual(day("2026-12-25"));
  });

  it("halfway is the start plus half the days, rounded down, counting both the first and the last day", () => {
    expect(halfwayDay(day("2026-11-01"), day("2026-12-31"))).toEqual(day("2026-12-01"));
    expect(halfwayDay(day("2027-01-04"), day("2027-02-28"))).toEqual(day("2027-02-01"));
    expect(halfwayDay(day("2027-01-04"), day("2027-01-04"))).toEqual(day("2027-01-04"));
  });
});
