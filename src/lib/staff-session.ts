import type { StaffUser } from "@prisma/client";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/lib/db";
import { PATHNAME_HEADER, safeNextPath } from "@/lib/paths";
import { createSessionClient, isAuthConfigured } from "@/lib/supabase";

export async function sessionClient() {
  const store = await cookies();
  return createSessionClient({
    getAll: () => store.getAll(),
    setAll: (list) => {
      try {
        for (const { name, value, options } of list) store.set(name, value, options);
      } catch {
        // Server Components can't write cookies; the middleware renews the session instead.
      }
    },
  });
}

export type SessionState =
  | { status: "signed-out" }
  | { status: "deactivated" }
  | { status: "signed-in"; staff: StaffUser };

export const getSession = cache(async (): Promise<SessionState> => {
  if (!isAuthConfigured()) return { status: "signed-out" };
  const supabase = await sessionClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { status: "signed-out" };

  const staff = await db.staffUser.findUnique({ where: { authUserId: data.user.id } });
  if (!staff) return { status: "signed-out" };
  if (!staff.active) return { status: "deactivated" };
  return { status: "signed-in", staff };
});

/**
 * The signed-in staff member, or a redirect: to sign-in when signed out,
 * out of the site when deactivated, and to "Choose a new password" while
 * the temporary password is still in use.
 */
export async function requireStaff(options: { allowTemporaryPassword?: boolean } = {}): Promise<StaffUser> {
  const session = await getSession();
  if (session.status === "deactivated") redirect("/sign-out?reason=deactivated");
  if (session.status === "signed-out") {
    const here = safeNextPath((await headers()).get(PATHNAME_HEADER));
    redirect(here && here !== "/" ? `/?next=${encodeURIComponent(here)}` : "/");
  }
  const { staff } = session;
  if (staff.mustChangePassword && !options.allowTemporaryPassword) redirect("/set-password");
  return staff;
}
