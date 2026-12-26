/** Request header the middleware uses to tell staff pages their own address. */
export const PATHNAME_HEADER = "x-pathname";

/** Only same-site paths, so a crafted link can't send staff elsewhere after sign-in. */
export function safeNextPath(value: string | null | undefined): string | null {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return null;
  return value;
}

/** The student's payment page. `token` is `Registration.paymentToken`: only for the student and the staff who send it. */
export function paymentPagePath(token: string): string {
  return `/register/payment/${token}`;
}

/** The live site, for when Vercel doesn't say. */
const LIVE_SITE = "https://st-philip-college.vercel.app";
const THIS_COMPUTER = /^(localhost|127\.0\.0\.1)(:\d+)?$/;

/**
 * The start of a full link in a message to a student, e.g. "https://college.example". The request's
 * Host header can be forged, which would put another site's address in the message, so it only counts
 * when it names this computer (development and tests).
 */
export function siteAddressFrom(from: {
  /** `VERCEL_PROJECT_PRODUCTION_URL`: the project's own domain, without https://. */
  productionHost: string | undefined;
  requestHost: string | null;
}): string {
  if (from.productionHost) return `https://${from.productionHost}`;
  if (from.requestHost && THIS_COMPUTER.test(from.requestHost)) return `http://${from.requestHost}`;
  return LIVE_SITE;
}
