"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { reviewWait, type ReviewWait } from "@/lib/payment-rules";

/**
 * Keeps the review buttons off until the reviewer has had the receipt in front of them; `reviewWait`
 * decides. A help against careless clicks, not a security check: the server doesn't know about it.
 * Give it a `key` per receipt, so the next one starts over; `startOver` does it for the same one.
 */
type Picture = "loading" | "loaded" | "failed";
type Gate = { wait: ReviewWait; picture: Picture; setPicture: (picture: Picture) => void; opened: () => void; startOver: () => void };

const GateContext = createContext<Gate | null>(null);

const TICK = 200;

export function ReceiptGate({ isPdf, children }: { isPdf: boolean; children: React.ReactNode }) {
  const [now, setNow] = useState(0);
  const [shownAt, setShownAt] = useState<number | null>(null);
  const [openedAt, setOpenedAt] = useState<number | null>(null);
  const [picture, setPicture] = useState<Picture>("loading");

  const wait = reviewWait({
    isPdf,
    shownAt,
    loaded: picture === "loaded",
    failed: picture === "failed",
    openedAt,
    now,
  });
  // A PDF nobody opened has nothing to count.
  const counting = !wait.ready && (!isPdf || openedAt !== null);

  useEffect(() => {
    setNow(Date.now());
    setShownAt(Date.now());
  }, []);
  useEffect(() => {
    if (!counting) return;
    const timer = setInterval(() => setNow(Date.now()), TICK);
    return () => clearInterval(timer);
  }, [counting]);

  const gate: Gate = {
    wait,
    picture,
    setPicture,
    opened: () => {
      setNow(Date.now());
      // Opening it again doesn't start the countdown over.
      setOpenedAt((earlier) => earlier ?? Date.now());
    },
    startOver: () => {
      setNow(Date.now());
      setShownAt(Date.now());
      setOpenedAt(null);
    },
  };
  return <GateContext.Provider value={gate}>{children}</GateContext.Provider>;
}

export function useReceiptGate(): Gate {
  const gate = useContext(GateContext);
  if (!gate) throw new Error("useReceiptGate needs a ReceiptGate around it.");
  return gate;
}

/** Opens the receipt's file in a new tab, and counts as having seen it. */
export function OpenReceipt({ href, className, children }: { href: string; className: string; children: React.ReactNode }) {
  const { opened } = useReceiptGate();
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
      onClick={opened}
      // The middle mouse button opens a tab too, but isn't a click.
      onAuxClick={(event) => event.button === 1 && opened()}
    >
      {children}
    </a>
  );
}

/** The seconds left, on a review button. Read out to nobody: the button is off until it is gone. */
export function ReviewCountdown() {
  const { countdown } = useReceiptGate().wait;
  if (countdown === null) return null;
  return (
    <span aria-hidden data-testid="review-countdown" className="min-w-4 rounded bg-black/10 px-1 text-center tabular-nums">
      {countdown}
    </span>
  );
}

/** Why the review buttons don't work yet. */
export function ReviewHint() {
  const { hint } = useReceiptGate().wait;
  return hint ? (
    <p className="text-12 text-muted" data-testid="review-hint">
      {hint}
    </p>
  ) : null;
}
