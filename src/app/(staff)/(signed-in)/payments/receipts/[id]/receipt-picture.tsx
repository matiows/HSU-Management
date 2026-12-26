"use client";

import { useEffect, useRef } from "react";
import { Message } from "@/components/form-parts";
import { OpenReceipt, useReceiptGate } from "./receipt-gate";

/** The receipt as large as the page allows; a click opens it in full in a new tab. */
export function ReceiptPicture({ src, alt }: { src: string; alt: string }) {
  const image = useRef<HTMLImageElement>(null);
  const { picture, setPicture } = useReceiptGate();
  // It may have loaded or failed before the page became interactive, when nothing was listening yet.
  // Runs on every render, so while the gate counts, a missed event is noticed within one tick.
  useEffect(() => {
    if (picture === "loading" && image.current?.complete) setPicture(image.current.naturalWidth > 0 ? "loaded" : "failed");
  });

  if (picture === "failed") {
    return (
      <Message type="error" role="alert" testId="receipt-file-error">
        The receipt can&apos;t be shown here. Open it in a new tab, or reload the page.
      </Message>
    );
  }
  return (
    <OpenReceipt href={src} className="block w-fit max-w-full">
      {/* A plain <img>: next/image would keep copies of a private file. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={image}
        src={src}
        alt={alt}
        onLoad={() => setPicture("loaded")}
        onError={() => setPicture("failed")}
        className="block h-auto max-w-full rounded"
      />
    </OpenReceipt>
  );
}
