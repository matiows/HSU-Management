import { describe, expect, it } from "vitest";
import { afterFailure, lockedMessage, minutesLocked, type LimitState } from "@/lib/sign-in-limit";

const t0 = new Date("2026-12-05T08:00:00Z");
const minutes = (n: number) => new Date(t0.getTime() + n * 60_000);

function failTimes(times: number[]): LimitState | null {
  let state: LimitState | null = null;
  for (const at of times) state = afterFailure(state, minutes(at));
  return state;
}

describe("per-email wrong-password limit", () => {
  it("allows four wrong tries", () => {
    const state = failTimes([0, 1, 2, 3]);
    expect(state?.failures).toBe(4);
    expect(minutesLocked(state, minutes(3))).toBeNull();
  });

  it("locks for 15 minutes on the 5th wrong try within 15 minutes", () => {
    const state = failTimes([0, 1, 2, 3, 4]);
    expect(minutesLocked(state, minutes(4))).toBe(15);
    expect(minutesLocked(state, minutes(18.5))).toBe(1);
    expect(minutesLocked(state, minutes(19))).toBeNull();
  });

  it("starts counting again once 15 minutes have passed since the first wrong try", () => {
    const state = failTimes([0, 1, 2, 3, 15]);
    expect(state?.failures).toBe(1);
    expect(minutesLocked(state, minutes(15))).toBeNull();
  });

  it("gives a fresh count after the wait is over", () => {
    const state = failTimes([0, 1, 2, 3, 4, 20]);
    expect(state?.failures).toBe(1);
    expect(minutesLocked(state, minutes(20))).toBeNull();
  });

  it("says how long to wait", () => {
    expect(lockedMessage(15)).toBe("Too many wrong passwords for this email. Try again in 15 minutes.");
    expect(lockedMessage(1)).toBe("Too many wrong passwords for this email. Try again in 1 minute.");
  });
});
