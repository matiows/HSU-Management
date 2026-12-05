import { createServerClient, type CookieMethodsServer } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/** Signed out after this long without using the site (each visit renews it). */
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

/** False on Vercel preview deploys, which deliberately have no Supabase settings. */
export function isAuthConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_PUBLISHABLE_KEY);
}

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}.`);
  return value;
}

/** Secret-key client for account management. Server only. */
export function createAdminClient(): SupabaseClient {
  return createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SECRET_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Client without a stored session, for one-off password checks. */
export function createStatelessClient(): SupabaseClient {
  return createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_PUBLISHABLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Client whose session lives in the staff member's cookies. */
export function createSessionClient(cookies: CookieMethodsServer): SupabaseClient {
  return createServerClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_PUBLISHABLE_KEY"), {
    cookies: {
      getAll: cookies.getAll,
      // @supabase/ssr always asks for a 400-day cookie; cap it at the staff session length.
      setAll: (list, headers) =>
        cookies.setAll?.(
          list.map((cookie) =>
            cookie.options.maxAge === 0
              ? cookie
              : { ...cookie, options: { ...cookie.options, maxAge: SESSION_MAX_AGE_SECONDS } },
          ),
          headers,
        ),
    },
    cookieOptions: {
      path: "/",
      sameSite: "lax",
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
    },
  });
}
