import { ActionMessages, MessageSlot } from "@/components/action-messages";
import { DoneNotice } from "@/components/done-notice";
import { NoAccess } from "@/components/no-access";
import { Pager } from "@/components/pager";
import { listNotPaid, notPaidMessage } from "@/lib/not-paid";
import { canAccess, canDeleteStudent } from "@/lib/permissions";
import { siteAddress } from "@/lib/site-address";
import { requireStaff } from "@/lib/staff-session";
import { asPage } from "@/lib/student-directory-rules";
import { PaymentsHeader } from "../payments-header";
import { NotPaidList } from "./not-paid-list";

const SLOT = "not-paid";

/** This page of the list, with one student's message open under their row. */
function hrefTo(page: number, message?: string): string {
  const query = new URLSearchParams({ ...(page > 1 && { page: String(page) }), ...(message && { message }) });
  return `/payments/not-paid${query.size ? `?${query}` : ""}`;
}

export default async function NotPaidPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "paymentReview")) return <NoAccess />;
  const params = await searchParams;
  const one = (key: string) => [params[key]].flat()[0];
  const page = asPage(one("page"));
  const [messageFor, done] = [one("message"), one("done")];
  const [list, open] = await Promise.all([
    listNotPaid(page, { withDelete: canDeleteStudent(staff.role) }),
    messageFor ? notPaidMessage(staff.id, messageFor, await siteAddress()) : null,
  ]);

  return (
    <div className="space-y-5">
      <PaymentsHeader current="not-paid" />
      {/* Each one deleted has its own `done`, so the next one says so again. */}
      <DoneNotice key={done} message={done?.startsWith("deleted-") ? "Registration cancelled. The student was deleted too." : undefined} />
      <ActionMessages key={page}>
        <div className="space-y-3">
          <p className="text-muted">
            Students whose receipt or scholarship application was declined, or who were sent a payment link. They leave this list when
            they send a receipt.
          </p>
          {/* Above the list: a refused cancel can mean that its row is gone. */}
          <MessageSlot slot={SLOT} testId="not-paid-message" />
          <NotPaidList rows={list.rows} slot={SLOT} open={open} href={(message) => hrefTo(list.page, message)} />
        </div>
      </ActionMessages>
      <Pager list={list} href={(to) => hrefTo(to)} />
    </div>
  );
}
