"use client";

import { useEffect, useRef } from "react";

/**
 * Something a button brought up at the top of the page while that button went away: moves there, for
 * the eye (a redirect can keep the old scroll position) and for the keyboard and screen readers.
 */
export function ArriveHere({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, []);
  return (
    <div ref={ref} tabIndex={-1} className="outline-none">
      {children}
    </div>
  );
}
