"use client";

import { useEffect, useRef, useState } from "react";
import { Message } from "@/components/form-parts";

/** The receipt as large as the page allows; a click opens it in full in a new tab. */
export function ReceiptPicture({ src, alt }: { src: string; alt: string }) {
  const picture = useRef<HTMLImageElement>(null);
  const [failed, setFailed] = useState(false);
  // It may have failed before the page became interactive, when nothing was listening yet.
  useEffect(() => {
    if (picture.current?.complete && picture.current.naturalWidth === 0) setFailed(true);
  }, []);

  if (failed) {
    return (
      <Message type="error" role="alert" testId="receipt-file-error">
        The receipt can&apos;t be shown. Reload the page to try again.
      </Message>
    );
  }
  return (
    <a href={src} target="_blank" rel="noopener noreferrer" className="block w-fit max-w-full">
      {/* A plain <img>: next/image would keep copies of a private file. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img ref={picture} src={src} alt={alt} onError={() => setFailed(true)} className="block h-auto max-w-full rounded" />
    </a>
  );
}
