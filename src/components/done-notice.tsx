"use client";

import { useEffect } from "react";
import { FormSuccess } from "@/components/form-parts";

/**
 * The success of an action that moved to another page (create term → its page, delete term → the
 * list). The page is opened with `?done=…`; the mark is taken off the address straight away, so a
 * reload or a copied link doesn't repeat the message. It stays until the person leaves the page.
 */
export function DoneNotice({ message, className = "" }: { message?: string; className?: string }) {
  useEffect(() => {
    if (!message) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("done");
    window.history.replaceState(window.history.state, "", url);
    // A redirect after an action can keep the old page's scroll position; the notice is at the top.
    window.scrollTo({ top: 0 });
  }, [message]);
  if (!message) return null;
  return (
    <div className={className}>
      <FormSuccess message={message} />
    </div>
  );
}
