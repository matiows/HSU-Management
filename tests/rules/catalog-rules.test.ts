import { describe, expect, it } from "vitest";
import {
  addisInputs,
  cleanCourse,
  closeNowWindow,
  defaultClock,
  describeWindow,
  formatAddis,
  formatDay,
  minuteChoices,
  openNowWindow,
  parseAddisTime,
  parseDate,
  parseFee,
  parseTermLabel,
  termDatesProblem,
  windowProblem,
  windowState,
  windowsOverlap,
} from "@/lib/catalog-rules";

const at = (iso: string) => new Date(iso);

describe("term label pasted from Populi", () => {
  it("reads the year, season and number from the real label", () => {
    expect(parseTermLabel("2026-2027: Fall 3 (11-12/2026)")).toEqual({
      ok: true,
      value: { label: "2026-2027: Fall 3 (11-12/2026)", academicYear: "2026-2027", season: "Fall", seasonNumber: 3 },
    });
  });

  it("trims and tidies spaces from a paste", () => {
    const result = parseTermLabel("  2026-2027:  Spring 1 (1-2/2027)\n");
    expect(result).toMatchObject({ ok: true, value: { label: "2026-2027: Spring 1 (1-2/2027)", season: "Spring" } });
  });

  it("accepts any season word, so a real Populi label is never refused", () => {
    expect(parseTermLabel("2026-2027: Winter 2 (12/2026-1/2027)")).toMatchObject({
      ok: true,
      value: { season: "Winter", seasonNumber: 2 },
    });
  });

  it("refuses labels that aren't the Populi shape", () => {
    for (const bad of ["Fall 3", "Backup", "2026-2027 Fall 3 (11-12/2026)", "2026-2027: Fall (11-12/2026)", "2026-2027: Fall 3"]) {
      expect(parseTermLabel(bad)).toEqual({ ok: false, error: expect.stringMatching(/doesn't look like a Populi term label/) });
    }
    expect(parseTermLabel("   ")).toEqual({ ok: false, error: "Paste the term label from Populi." });
  });

  it("refuses years that don't follow each other, and number 0", () => {
    expect(parseTermLabel("2026-2028: Fall 3 (11-12/2026)")).toMatchObject({ ok: false, error: expect.stringMatching(/follow each other/) });
    expect(parseTermLabel("2026-2027: Fall 0 (11-12/2026)")).toMatchObject({ ok: false, error: expect.stringMatching(/1 or more/) });
  });
});

describe("course details", () => {
  it("keeps codes of capital letters, digits and hyphens, and tidies names", () => {
    expect(cleanCourse({ code: " HMA-ETHM-504 ", nameAm: " ሥነ  ምግባር ", nameEn: "Ethics " })).toEqual({
      ok: true,
      value: { code: "HMA-ETHM-504", nameAm: "ሥነ ምግባር", nameEn: "Ethics" },
    });
  });

  it("writes a lowercase code in capitals", () => {
    expect(cleanCourse({ code: "hma-ethm-504", nameAm: "ሀ", nameEn: "A" })).toMatchObject({ ok: true, value: { code: "HMA-ETHM-504" } });
  });

  it("refuses other characters in the code, and empty names", () => {
    for (const code of ["HMA ETHM 504", "HMA_504", "-HMA", "HMA--504", "ሀ-504"]) {
      expect(cleanCourse({ code, nameAm: "ሀ", nameEn: "A" })).toMatchObject({ ok: false, error: expect.stringMatching(/capital letters, digits and hyphens/) });
    }
    expect(cleanCourse({ code: "", nameAm: "ሀ", nameEn: "A" })).toEqual({ ok: false, error: "Enter the course code." });
    expect(cleanCourse({ code: "X-1", nameAm: " ", nameEn: "A" })).toEqual({ ok: false, error: "Enter the Amharic name." });
    expect(cleanCourse({ code: "X-1", nameAm: "ሀ", nameEn: "" })).toEqual({ ok: false, error: "Enter the English name." });
  });
});

describe("fee", () => {
  it("takes whole birr above 0", () => {
    expect(parseFee(" 1600 ")).toEqual({ ok: true, value: 1600 });
    expect(parseFee("1")).toEqual({ ok: true, value: 1 });
  });

  it("refuses 0, decimals, negatives and text", () => {
    expect(parseFee("0")).toMatchObject({ ok: false, error: expect.stringMatching(/above 0/) });
    for (const bad of ["1600.50", "-5", "", "abc", "1,600"]) {
      expect(parseFee(bad)).toMatchObject({ ok: false, error: expect.stringMatching(/whole birr/) });
    }
  });
});

describe("term dates", () => {
  it("reads calendar dates and allows blanks", () => {
    expect(parseDate("2026-11-02", "start date")).toEqual({ ok: true, value: at("2026-11-02T00:00:00Z") });
    expect(parseDate("", "start date")).toEqual({ ok: true, value: null });
    expect(parseDate("2026-02-30", "start date")).toEqual({ ok: false, error: "Enter a valid start date." });
  });

  it("refuses an end date before the start date", () => {
    expect(termDatesProblem(at("2026-11-10T00:00:00Z"), at("2026-11-09T00:00:00Z"))).toMatch(/can't be before/);
    expect(termDatesProblem(at("2026-11-10T00:00:00Z"), at("2026-11-10T00:00:00Z"))).toBeNull();
    expect(termDatesProblem(null, at("2026-11-10T00:00:00Z"))).toBeNull();
  });
});

describe("opening and closing times (Addis Ababa, 12-hour clock)", () => {
  const time = (date: string, hour = "", minute = "", period = "") => ({ date, hour, minute, period });

  it("turns an Addis Ababa date and 12-hour time into the right moment", () => {
    expect(parseAddisTime(time("2026-12-15", "9", "00", "AM"), "opening")).toEqual({ ok: true, value: at("2026-12-15T06:00:00Z") });
    expect(parseAddisTime(time("2026-12-15", "6", "30", "PM"), "opening")).toEqual({ ok: true, value: at("2026-12-15T15:30:00Z") });
    expect(parseAddisTime(time("2026-12-15", "12", "15", "AM"), "opening")).toEqual({ ok: true, value: at("2026-12-14T21:15:00Z") });
    expect(parseAddisTime(time("2026-12-15", "12", "00", "PM"), "opening")).toEqual({ ok: true, value: at("2026-12-15T09:00:00Z") });
    expect(parseAddisTime(time(""), "closing")).toEqual({ ok: true, value: null });
  });

  it("a date without a time means the start of the day to open, the end of the day to close", () => {
    expect(parseAddisTime(time("2026-12-15"), "opening")).toEqual({ ok: true, value: at("2026-12-14T21:00:00Z") });
    expect(parseAddisTime(time("2026-12-15"), "closing")).toEqual({ ok: true, value: at("2026-12-15T20:59:00Z") });
    expect(defaultClock("opening")).toEqual({ hour: "12", minute: "00", period: "AM" });
    expect(defaultClock("closing")).toEqual({ hour: "11", minute: "59", period: "PM" });
  });

  it("needs a real date, and all three time parts once any is chosen", () => {
    expect(parseAddisTime(time("", "9", "00", "AM"), "opening")).toEqual({ ok: false, error: "Choose a date for the opening time." });
    expect(parseAddisTime(time("2026-13-01", "9", "00", "AM"), "opening")).toEqual({ ok: false, error: "Enter a valid opening date." });
    for (const bad of [time("2026-12-15", "9"), time("2026-12-15", "13", "00", "AM"), time("2026-12-15", "0", "00", "AM"), time("2026-12-15", "9", "60", "PM"), time("2026-12-15", "9", "00", "XM")]) {
      expect(parseAddisTime(bad, "closing")).toEqual({ ok: false, error: "Choose the hour, minutes and AM or PM for the closing time." });
    }
  });

  it("offers minutes in 15-minute steps, plus a saved minute that isn't one of them", () => {
    expect(minuteChoices("")).toEqual(["00", "15", "30", "45"]);
    expect(minuteChoices("30")).toEqual(["00", "15", "30", "45"]);
    expect(minuteChoices("37")).toEqual(["00", "15", "30", "37", "45"]);
    expect(minuteChoices("59")).toEqual(["00", "15", "30", "45", "59"]);
  });

  it("shows moments back in Addis Ababa time on the 12-hour clock", () => {
    expect(formatAddis(at("2026-12-15T15:30:00Z"))).toBe("15 Dec 2026, 6:30 PM");
    expect(formatAddis(at("2026-12-14T21:05:00Z"))).toBe("15 Dec 2026, 12:05 AM");
    expect(formatAddis(at("2026-12-15T09:00:00Z"))).toBe("15 Dec 2026, 12:00 PM");
    expect(addisInputs(at("2026-12-14T21:30:00Z"))).toEqual({ date: "2026-12-15", hour: "12", minute: "30", period: "AM" });
    expect(addisInputs(at("2026-12-15T15:37:42Z"))).toEqual({ date: "2026-12-15", hour: "6", minute: "37", period: "PM" });
    expect(addisInputs(null)).toEqual({ date: "", hour: "", minute: "", period: "" });
    expect(formatDay(at("2026-11-02T00:00:00Z"))).toBe("2 Nov 2026");
  });

  it("refuses a closing time without an opening time, or before it", () => {
    expect(windowProblem({ opensAt: null, closesAt: at("2026-12-20T00:00:00Z") })).toMatch(/opening time before/);
    expect(windowProblem({ opensAt: at("2026-12-20T00:00:00Z"), closesAt: at("2026-12-20T00:00:00Z") })).toMatch(/after the opening/);
    expect(windowProblem({ opensAt: at("2026-12-20T00:00:00Z"), closesAt: null })).toBeNull();
    expect(windowProblem({ opensAt: null, closesAt: null })).toBeNull();
  });
});

describe("whether a term is open", () => {
  const now = at("2026-12-11T10:00:00Z");

  it("is open while now is inside the window, and with no closing time stays open", () => {
    expect(windowState({ opensAt: at("2026-12-01T00:00:00Z"), closesAt: at("2026-12-20T00:00:00Z") }, now)).toEqual({
      state: "open",
      closesAt: at("2026-12-20T00:00:00Z"),
    });
    expect(windowState({ opensAt: now, closesAt: null }, now)).toEqual({ state: "open", closesAt: null });
  });

  it("is scheduled before the opening time and closed after the closing time", () => {
    expect(windowState({ opensAt: at("2026-12-12T00:00:00Z"), closesAt: null }, now)).toMatchObject({ state: "scheduled" });
    expect(windowState({ opensAt: at("2026-12-01T00:00:00Z"), closesAt: now }, now)).toEqual({ state: "closed" });
    expect(windowState({ opensAt: null, closesAt: null }, now)).toEqual({ state: "closed" });
  });

  it("describes the state for staff", () => {
    expect(describeWindow({ state: "open", closesAt: at("2026-12-20T15:00:00Z") })).toBe("Open until 20 Dec 2026, 6:00 PM");
    expect(describeWindow({ state: "open", closesAt: null })).toBe("Open");
    expect(describeWindow({ state: "scheduled", opensAt: at("2026-12-15T06:00:00Z"), closesAt: null })).toBe(
      "Opens on 15 Dec 2026, 9:00 AM",
    );
    expect(describeWindow({ state: "closed" })).toBe("Closed");
  });

  it("Open now opens at this moment and keeps a closing time that's still ahead", () => {
    expect(openNowWindow({ opensAt: null, closesAt: null }, now)).toEqual({ opensAt: now, closesAt: null });
    const later = at("2026-12-20T00:00:00Z");
    expect(openNowWindow({ opensAt: at("2026-12-15T00:00:00Z"), closesAt: later }, now)).toEqual({ opensAt: now, closesAt: later });
    expect(openNowWindow({ opensAt: at("2026-12-01T00:00:00Z"), closesAt: at("2026-12-05T00:00:00Z") }, now)).toEqual({
      opensAt: now,
      closesAt: null,
    });
  });

  it("Close now sets the closing time to this moment", () => {
    const opened = at("2026-12-01T00:00:00Z");
    expect(closeNowWindow({ opensAt: opened, closesAt: null }, now)).toEqual({ opensAt: opened, closesAt: now });
  });
});

describe("overlapping windows (warning only)", () => {
  const w = (opens: string | null, closes: string | null) => ({
    opensAt: opens ? at(opens) : null,
    closesAt: closes ? at(closes) : null,
  });

  it("finds windows that share any moment, including open-ended ones", () => {
    expect(windowsOverlap(w("2026-12-01", "2026-12-10"), w("2026-12-09", "2026-12-20"))).toBe(true);
    expect(windowsOverlap(w("2026-12-01", null), w("2027-02-01", "2027-02-10"))).toBe(true);
  });

  it("ignores windows that only touch, or terms with no window", () => {
    expect(windowsOverlap(w("2026-12-01", "2026-12-10"), w("2026-12-10", "2026-12-20"))).toBe(false);
    expect(windowsOverlap(w(null, null), w("2026-12-01", null))).toBe(false);
  });
});
