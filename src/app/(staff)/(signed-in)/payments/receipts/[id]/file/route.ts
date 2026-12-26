import { NO_ACCESS } from "@/lib/auth-messages";
import { receiptFileLink } from "@/lib/payments";
import { canAccess } from "@/lib/permissions";
import { requireStaff } from "@/lib/staff-session";

/**
 * The only way to a receipt's file. Checks who is asking each time it is opened, then sends them on
 * to a private address that stops working within minutes.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff();
  const headers = { "Cache-Control": "private, no-store" };
  if (!canAccess(staff.role, "paymentReview")) return new Response(NO_ACCESS, { status: 403, headers });
  const link = await receiptFileLink(staff.id, (await params).id);
  if (!link.ok) return new Response(link.error, { status: 404, headers });
  return new Response(null, { status: 302, headers: { ...headers, Location: link.value } });
}
