import type { Metadata } from "next";

/**
 * For pages whose address is a student's secret (thank-you and payment pages): not for search
 * engines, and the address is never told to a site they go to next.
 */
export const SECRET_PAGE = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
} satisfies Metadata;
