/** Request header the middleware uses to tell staff pages their own address. */
export const PATHNAME_HEADER = "x-pathname";

/** Only same-site paths, so a crafted link can't send staff elsewhere after sign-in. */
export function safeNextPath(value: string | null | undefined): string | null {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return null;
  return value;
}
