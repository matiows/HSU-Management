"use client";

import type { MouseEvent } from "react";
import { otherLang, type Lang } from "@/i18n";

/** Sent on `window` just before this tab reloads in the other language, so an open form can save itself. */
export const LANGUAGE_SWITCH_EVENT = "language-switch";

function announce(event: MouseEvent) {
  // Opening the link in a new tab or window leaves this page as it is.
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  window.dispatchEvent(new Event(LANGUAGE_SWITCH_EVENT));
}

// A plain link (not next/link) so the request always passes through the
// middleware that stores the choice.
export function LanguageSwitch({ lang, label }: { lang: Lang; label: string }) {
  const target = otherLang(lang);
  return (
    <a
      href={`?lang=${target}`}
      lang={target}
      onClick={announce}
      data-testid="language-switch"
      className="inline-flex min-h-11 items-center rounded border border-white/40 px-3 text-14 sm:min-h-10 text-brand-foreground hover:border-gold hover:text-gold"
    >
      {label}
    </a>
  );
}
