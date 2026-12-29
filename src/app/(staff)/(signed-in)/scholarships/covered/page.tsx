import { ActionMessages } from "@/components/action-messages";
import { NoAccess } from "@/components/no-access";
import { Pager } from "@/components/pager";
import { canAccess } from "@/lib/permissions";
import { coveredMessage } from "@/lib/scholarship-giving";
import { listCoveredBySite } from "@/lib/scholarships";
import { requireStaff } from "@/lib/staff-session";
import { asPage } from "@/lib/student-directory-rules";
import { ScholarshipsHeader } from "../scholarships-header";
import { CoveredList } from "./covered-list";

type Open = {
  registrationId: string;
  /** Somebody had told the student already when it was opened. */
  told: boolean;
};

/** This page of the list, with one student's message open under their row. */
function hrefTo(page: number, open?: Open): string {
  const query = new URLSearchParams({
    ...(page > 1 && { page: String(page) }),
    ...(open && { message: open.registrationId }),
    ...(open?.told && { told: "1" }),
  });
  return `/scholarships/covered${query.size ? `?${query}` : ""}`;
}

export default async function CoveredAutomaticallyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "scholarshipReview")) return <NoAccess />;
  const params = await searchParams;
  const one = (key: string) => [params[key]].flat()[0];
  const messageFor = one("message");
  const [list, open] = await Promise.all([
    // Its row stays with those who weren't told while the message is sent, unless it was sent before.
    listCoveredBySite(asPage(one("page")), one("told") ? undefined : messageFor),
    messageFor ? coveredMessage(staff.id, messageFor) : null,
  ]);

  return (
    <div className="space-y-5">
      <ScholarshipsHeader current="covered" />
      <ActionMessages key={list.page}>
        <div className="space-y-3">
          <p className="text-muted">
            Courses the site covered by itself, because the student already has a scholarship. The site doesn&apos;t tell them: open
            the message and send it.
          </p>
          <CoveredList rows={list.rows} open={open} href={(row) => hrefTo(list.page, row)} />
        </div>
      </ActionMessages>
      <Pager list={list} href={(to) => hrefTo(to)} />
    </div>
  );
}
