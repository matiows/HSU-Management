import { randomInt } from "node:crypto";

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_RULE = `At least ${PASSWORD_MIN_LENGTH} characters, including a letter and a number.`;

/** Returns what's wrong with a new password, or null if it's acceptable. */
export function passwordProblem(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Use at least ${PASSWORD_MIN_LENGTH} characters.`;
  }
  if (!/\p{L}/u.test(password)) return "Include at least one letter.";
  if (!/\p{N}/u.test(password)) return "Include at least one number.";
  return null;
}

// No look-alikes (0/O, 1/l/I) so it can be read out or typed from a phone.
const LETTERS = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS = "23456789";
const ALPHABET = LETTERS + DIGITS;
const TEMPORARY_LENGTH = 14;

export function generateTemporaryPassword(): string {
  for (;;) {
    let password = "";
    for (let i = 0; i < TEMPORARY_LENGTH; i++) password += ALPHABET[randomInt(ALPHABET.length)];
    if (passwordProblem(password) === null) return password;
  }
}
