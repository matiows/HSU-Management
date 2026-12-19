import { describe, expect, it } from "vitest";
import { sampleTermDates } from "../../prisma/seed-data";

const days = (label: string) => {
  const { startsOn, endsOn } = sampleTermDates(label);
  return [startsOn, endsOn].map((date) => date.toISOString().slice(0, 10));
};

describe("sample term dates", () => {
  it("run from the first Wednesday of the first month to the last Wednesday of the last month", () => {
    expect(days("2026-2027: Fall 3 (11-12/2026)")).toEqual(["2026-11-04", "2026-12-30"]);
    expect(days("2026-2027: Spring 1 (1-2/2027)")).toEqual(["2027-01-06", "2027-02-24"]);
  });

  it("work when the month starts or ends on a Wednesday", () => {
    expect(days("2025-2026: Spring 3 (4-9/2026)")).toEqual(["2026-04-01", "2026-09-30"]);
  });

  it("refuse a label without months", () => {
    expect(() => sampleTermDates("2026-2027: Fall 3 (test)")).toThrow("No months");
  });
});
