import { am, type Messages } from "./am";
import { en } from "./en";

export type Lang = "am" | "en";

export const DEFAULT_LANG: Lang = "am";
export const LANG_COOKIE = "lang";
export const LANG_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function parseLang(value: string | null | undefined): Lang | null {
  return value === "am" || value === "en" ? value : null;
}

export function otherLang(lang: Lang): Lang {
  return lang === "am" ? "en" : "am";
}

export function getMessages(lang: Lang): Messages {
  return lang === "en" ? en : am;
}

export type { Messages };
