"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { LANGUAGE_SWITCH_EVENT } from "@/components/language-switch";

// Keeps a half-filled form when the student switches language, which reloads
// the page. The copy lives in this tab's sessionStorage only between the click
// and the next page, which takes it out again; nothing goes to the server.

type FormName = "new" | "existing" | "payment";

const storageKey = (form: FormName) => `form:${form}`;

/** Drops the saved copy (submitted, cancelled, or starting over). */
export function clearSavedForm(form: FormName) {
  try {
    sessionStorage.removeItem(storageKey(form));
  } catch {
    // Storage is blocked in this browser: nothing was saved either.
  }
}

function takeSavedForm<T>(form: FormName): T | null {
  try {
    const text = sessionStorage.getItem(storageKey(form));
    return text ? (JSON.parse(text) as T) : null;
  } catch {
    return null;
  } finally {
    clearSavedForm(form);
  }
}

/**
 * What was saved before a language switch, else null. The server can't know
 * it, so it arrives right after the first render: give the form a `key` that
 * changes with it and use it for the initial state.
 */
export function useSavedForm<T>(form: FormName): T | null {
  const [saved, setSaved] = useState<T | null>(null);
  useLayoutEffect(() => {
    const found = takeSavedForm<T>(form);
    if (found) setSaved(found);
  }, [form]);
  return saved;
}

/** Saves the form on a language switch. `snapshot` returns null when there is nothing to keep (e.g. already sending). */
export function useSaveOnLanguageSwitch<T>(form: FormName, snapshot: () => T | null) {
  const latest = useRef(snapshot);
  useLayoutEffect(() => {
    latest.current = snapshot;
  });
  useEffect(() => {
    function save() {
      clearSavedForm(form);
      const value = latest.current();
      if (!value) return;
      try {
        sessionStorage.setItem(storageKey(form), JSON.stringify(value));
      } catch {
        // Storage is blocked or full: the switch still works, the form starts empty.
      }
    }
    window.addEventListener(LANGUAGE_SWITCH_EVENT, save);
    return () => window.removeEventListener(LANGUAGE_SWITCH_EVENT, save);
  }, [form]);
}
