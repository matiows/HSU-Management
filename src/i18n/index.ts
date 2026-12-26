import { am, amStaffMessages, type Messages, type StaffMessages } from "./am";
import { en, enStaffMessages } from "./en";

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

/** Messages staff send to students, with the reasons for a decline. For staff pages only. */
export function getStaffMessages(lang: Lang): StaffMessages {
  return lang === "en" ? enStaffMessages : amStaffMessages;
}

export type { Messages, StaffMessages };

/** Fills `{name}` placeholders in a message, e.g. "How was {course}?". */
export function fillText(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
}
