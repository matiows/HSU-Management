import { describe, expect, it } from "vitest";
import { windowState } from "@/lib/catalog-rules";
import { termState } from "@/lib/term-rules";
import { sampleTermDates, sampleTerms } from "../../prisma/seed-data";

const days = (label: string) => {
  const { startsOn, endsOn } = sampleTermDates(label);
  return [startsOn, endsOn].map((date) => date.toISOString().slice(0, 10));
};
import { CLOSED } from "./window-helpers";

describe("sample term dates", () => {
  it("run from the first Wednesday of the first month to the last Wednesday of the last month", () => {
    expect(days("2026-2027: Fall 3 (11-12/2026)")).toEqual(["2026-11-04", "2026-12-30"]);
    expect(days("2026-2027: Spring 1 (1-2/2027)")).toEqual(["2027-01-06", "2027-02-24"]);
  });

  it("work when the month starts or ends on a Wednesday", () => {
    expect(days("2025-2026: Spring 3 (4-9/2026)")).toEqual(["2026-04-01", "2026-09-30"]);
  });

  it("open a term whose halfway day is still ahead, whatever day the sample is loaded", () => {
    const labels = (iso: string) => sampleTerms(new Date(iso)).map((term) => term.label);
    expect(labels("2026-12-26T09:00:00Z")).toEqual([
      "2025-2026: Fall 3 (11-12/2025)",
      "2025-2026: Spring 1 (1-2/2026)",
      "2026-2027: Fall 3 (11-12/2026)",
      "2026-2027: Spring 1 (1-2/2027)",
    ]);
    // Spring 1 2027 (6 Jan – 24 Feb) takes registrations until 31 Jan.
    expect(labels("2027-01-30T09:00:00Z")[3]).toBe("2026-2027: Spring 1 (1-2/2027)");
    expect(labels("2027-01-31T09:00:00Z")[3]).toBe("2026-2027: Spring 3 (3-4/2027)");

    for (let day = 0; day < 730; day += 1) {
      const now = new Date(Date.UTC(2026, 11, 26 + day, 9));
      const [past, mid, recent, open] = sampleTerms(now);
      const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
      const opened = { ...CLOSED, ...open, opensAt: now };
      expect(windowState(opened, "existing", tomorrow).state, now.toISOString()).toBe("open");
      const closed = [past, mid].map((term) => termState({ ...CLOSED, ...term }, now));
      expect(closed, now.toISOString()).toEqual(["past", "past"]);
      expect(recent.endsOn < open.startsOn).toBe(true);
    }
  });

  it("refuse a label without months", () => {
    expect(() => sampleTermDates("2026-2027: Fall 3 (test)")).toThrow("No months");
  });
});
