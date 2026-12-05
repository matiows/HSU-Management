import { cookies } from "next/headers";
import { DEFAULT_LANG, LANG_COOKIE, getMessages, parseLang, type Lang } from ".";

export async function getLang(): Promise<Lang> {
  const store = await cookies();
  return parseLang(store.get(LANG_COOKIE)?.value) ?? DEFAULT_LANG;
}

export async function getLangAndMessages() {
  const lang = await getLang();
  return { lang, t: getMessages(lang) };
}
