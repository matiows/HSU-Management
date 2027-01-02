"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";
import type { MenuNumbers } from "@/lib/menu-rules";

const NONE: MenuNumbers = {};
/** After this long an answer counts as failed: an old number that stays would say that something still waits. */
const LONGEST_WAIT = 15_000;

const Numbers = createContext(NONE);
export const useMenuNumbers = () => useContext(Numbers);

/**
 * Asks for the numbers in the menu, for both menus (sidebar and phone) at once. The frame around the staff pages
 * isn't made again when staff go from page to page, so a number counted there would stay old until a reload.
 * Instead this asks again
 * - whenever the address changes: any link, another term or page of a list, Back and Forward;
 * - whenever the server made the frame anew, which it does after every action that changes something. `made` is
 *   new each time then;
 * - when a link to the page that is open already is clicked, and when the browser shows a whole page it had kept.
 * Nothing waits for the answer. Until it comes the numbers stay as they are; only the last question counts.
 * `who`: the person and their role. Somebody else, or another role, never sees the numbers of the one before. Not
 * as a `key`: that would build the whole page again, and a message on it would be gone.
 */
export function MenuNumbersProvider({ who, made, children }: { who: string; made: string; children: React.ReactNode }) {
  const [known, setKnown] = useState({ who, numbers: NONE });
  const [asked, setAsked] = useState(0);
  const address = `${usePathname()}?${useSearchParams()}`;

  useEffect(() => {
    let isLast = true;
    const question = new AbortController();
    const limit = setTimeout(() => question.abort(), LONGEST_WAIT);
    fetch("/api/menu-numbers", { cache: "no-store", signal: question.signal })
      .then((answer) => (answer.ok ? (answer.json() as Promise<MenuNumbers>) : NONE))
      .catch(() => NONE)
      .then((answer) => {
        clearTimeout(limit);
        if (isLast) setKnown({ who, numbers: answer });
      });
    return () => {
      isLast = false;
      clearTimeout(limit);
      question.abort();
    };
  }, [who, address, made, asked]);

  useEffect(() => {
    const askAgain = () => setAsked((count) => count + 1);
    const onClick = ({ target }: MouseEvent) => {
      if (target instanceof Element && target.closest("a")?.href === window.location.href) askAgain();
    };
    const onShow = ({ persisted }: PageTransitionEvent) => {
      if (persisted) askAgain();
    };
    document.addEventListener("click", onClick);
    window.addEventListener("pageshow", onShow);
    return () => {
      document.removeEventListener("click", onClick);
      window.removeEventListener("pageshow", onShow);
    };
  }, []);

  return <Numbers value={known.who === who ? known.numbers : NONE}>{children}</Numbers>;
}
