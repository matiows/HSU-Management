"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { Message, PoliteRegion } from "@/components/form-parts";

/**
 * For actions whose button can't hold the message: buttons in list rows, popups that close on
 * save, and items that disappear once handled (a resolved flag, a deleted row). The action shows
 * its result in a named slot nearby; the slot stays put while the rows around it change.
 * Only the latest action inside one `ActionMessages` keeps its message.
 */
type Shown = { slot: string; error?: string; message?: string } | null;
type Show = (slot: string, result: { error?: string; message?: string } | undefined) => void;

const ShowContext = createContext<Show>(() => {});
const ShownContext = createContext<Shown>(null);

export function ActionMessages({ children }: { children: React.ReactNode }) {
  const [shown, setShown] = useState<Shown>(null);
  const show = useCallback<Show>((slot, result) => {
    setShown(result?.error || result?.message ? { slot, error: result.error, message: result.message } : null);
  }, []);
  return (
    <ShowContext.Provider value={show}>
      <ShownContext.Provider value={shown}>{children}</ShownContext.Provider>
    </ShowContext.Provider>
  );
}

/** Shows an action's result in a slot: `show(slot, state)`. Safe to call after the caller is gone. */
export function useShowMessage() {
  return useContext(ShowContext);
}

/**
 * Where a slot's message appears. Success is read out politely, errors at once. Empty, it takes no
 * room (the live region stays, so screen readers notice when a message arrives).
 */
export function MessageSlot({ slot, className = "", testId }: { slot: string; className?: string; testId?: string }) {
  const shown = useContext(ShownContext);
  const mine = useMemo(() => (shown?.slot === slot ? shown : null), [shown, slot]);
  return (
    <PoliteRegion shown={mine} testId={testId} className={className}>
      {mine?.error ? (
        <Message type="error" role="alert" testId="form-error">
          {mine.error}
        </Message>
      ) : mine?.message ? (
        <Message type="success" testId="form-success">
          {mine.message}
        </Message>
      ) : null}
    </PoliteRegion>
  );
}
