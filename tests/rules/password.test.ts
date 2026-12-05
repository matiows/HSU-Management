import { describe, expect, it } from "vitest";
import { generateTemporaryPassword, passwordProblem } from "@/lib/password";

describe("new password rule: at least 8 characters with a letter and a number", () => {
  it.each(["abcdefg1", "Selam2026", "ሰላም1234ab", "pass word 9"])("accepts %s", (password) => {
    expect(passwordProblem(password)).toBeNull();
  });

  it("rejects fewer than 8 characters", () => {
    expect(passwordProblem("abc1234")).toMatch(/at least 8/);
  });

  it("rejects a password without a letter", () => {
    expect(passwordProblem("12345678")).toMatch(/letter/);
  });

  it("rejects a password without a number", () => {
    expect(passwordProblem("abcdefgh")).toMatch(/number/);
  });
});

describe("temporary passwords", () => {
  it("always satisfy the rule and avoid look-alike characters", () => {
    for (let i = 0; i < 500; i++) {
      const password = generateTemporaryPassword();
      expect(passwordProblem(password)).toBeNull();
      expect(password).toMatch(/^[a-km-zA-HJ-NP-Z2-9]{14}$/);
    }
  });

  it("are different every time", () => {
    const passwords = new Set(Array.from({ length: 200 }, generateTemporaryPassword));
    expect(passwords.size).toBe(200);
  });
});
