import { NextResponse, type NextRequest } from "next/server";
import { LANG_COOKIE, LANG_COOKIE_MAX_AGE, parseLang } from "@/i18n";
import { PATHNAME_HEADER } from "@/lib/paths";
import { createSessionClient, isAuthConfigured } from "@/lib/supabase";

const STUDENT_PATHS = ["/register", "/scholarship", "/late-submission"];

function isStudentPath(pathname: string) {
  return STUDENT_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

// ?lang=en / ?lang=am on a student page: remember the choice and drop the
// parameter, so the address students see and share stays clean.
function rememberLanguage(request: NextRequest) {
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

// Staff pages: renew the sign-in session (Server Components can't write
// cookies) and tell the page its own address for the after-sign-in redirect.
async function renewStaffSession(request: NextRequest) {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(PATHNAME_HEADER, request.nextUrl.pathname + request.nextUrl.search);
  let response = NextResponse.next({ request: { headers: requestHeaders } });

  if (!isAuthConfigured() || !request.cookies.getAll().some(({ name }) => name.startsWith("sb-"))) {
    return response;
  }

  const supabase = createSessionClient({
    getAll: () => request.cookies.getAll(),
    setAll: (list) => {
      for (const { name, value } of list) request.cookies.set(name, value);
      requestHeaders.set("cookie", request.headers.get("cookie") ?? "");
      response = NextResponse.next({ request: { headers: requestHeaders } });
      for (const { name, value, options } of list) response.cookies.set(name, value, options);
    },
  });
  await supabase.auth.getUser();
  return response;
}

export async function middleware(request: NextRequest) {
  if (isStudentPath(request.nextUrl.pathname)) return rememberLanguage(request);
  return renewStaffSession(request);
}

export const config = {
  runtime: "nodejs",
  matcher: ["/((?!_next/static|_next/image|favicon.ico|brand/).*)"],
};
