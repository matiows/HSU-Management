"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** The copies of pages that were on screen since this tab was loaded. */
const shown = new Set<string>();

/**
 * For a page with numbers that change while staff are elsewhere. After the Back button the browser shows the
 * copy it kept, without asking the server; this reads it again. `copy`: new each time the server makes the page,
 * so one that was on screen before is a kept one.
 */
export function FreshOnReturn({ copy }: { copy: string }) {
  const router = useRouter();

  useEffect(() => {
    if (shown.has(copy)) router.refresh();
    shown.add(copy);
  }, [copy, router]);

  // A whole page the browser kept, as after Back from another site: nothing is built again then.
  useEffect(() => {
    const onShow = ({ persisted }: PageTransitionEvent) => {
      // After Next.js put its own state back, or that would throw this away.
      if (persisted) setTimeout(() => router.refresh());
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, [router]);

  return null;
}
