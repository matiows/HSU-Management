import { headers } from "next/headers";
import { siteAddressFrom } from "@/lib/paths";

/** Where this site is, for full links in messages (`siteAddressFrom`). Only while answering a request. */
export async function siteAddress(): Promise<string> {
  return siteAddressFrom({
    productionHost: process.env.VERCEL_PROJECT_PRODUCTION_URL,
    requestHost: (await headers()).get("host"),
  });
}
