import { NextResponse, type NextRequest } from "next/server";
import { LANG_COOKIE, LANG_COOKIE_MAX_AGE, parseLang } from "@/i18n";

// ?lang=en / ?lang=am on a student page: remember the choice and drop the
// parameter, so the address students see and share stays clean.
export function middleware(request: NextRequest) {
  const lang = parseLang(request.nextUrl.searchParams.get("lang"));
  if (!lang) return NextResponse.next();

  const url = request.nextUrl.clone();
  url.searchParams.delete("lang");
  const response = NextResponse.redirect(url);
  response.cookies.set(LANG_COOKIE, lang, {
    path: "/",
    maxAge: LANG_COOKIE_MAX_AGE,
    sameSite: "lax",
  });
  return response;
}

export const config = {
  matcher: ["/register/:path*", "/scholarship", "/late-submission"],
};
