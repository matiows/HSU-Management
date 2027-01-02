import { menuNumbers } from "@/lib/menu-numbers";
import { getSession } from "@/lib/staff-session";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store" };
const nothing = (status: number) => new Response(null, { status, headers });

/**
 * The numbers in the menu of whoever is signed in; `src/components/menu-numbers.tsx` asks for them. Only numbers,
 * and only those of their role. Never sends anybody to another page: the menu then just has no numbers.
 */
export async function GET(): Promise<Response> {
  try {
    const session = await getSession();
    if (session.status !== "signed-in" || session.staff.mustChangePassword) return nothing(401);
    return Response.json(await menuNumbers(session.staff.role), { headers });
  } catch (error) {
    const { name, code } = error as { name?: string; code?: string };
    console.error("Menu: the numbers couldn't be counted.", name, code);
    return nothing(503);
  }
}
