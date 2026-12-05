import { ChevronRight } from "lucide-react";
import { NoAccess } from "@/components/no-access";
import { PageHeader, StatusBadge } from "@/components/page-header";
import { StaffLink } from "@/components/staff-link";
import { db } from "@/lib/db";
import { ROLES, ROLE_LABELS, canAccess } from "@/lib/permissions";
import { requireStaff } from "@/lib/staff-session";
import { NewAccountButton } from "./forms";

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Africa/Addis_Ababa",
});

const columns = "md:grid-cols-[minmax(0,1.2fr)_minmax(0,1.6fr)_7rem_10rem_6.5rem_1rem]";

export default async function StaffAccountsPage() {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "staffAccounts")) return <NoAccess />;

  const accounts = await db.staffUser.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }] });
  const roles = ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] }));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Staff accounts"
        description="People who can sign in to this site, and what their role lets them do."
        actions={<NewAccountButton roles={roles} />}
      />

      <div className="overflow-hidden rounded-lg border border-line">
        <div
          aria-hidden
          className={`hidden gap-4 border-b border-line bg-canvas px-4 py-2 text-12 font-medium text-muted md:grid ${columns}`}
        >
          <span>Name</span>
          <span>Email</span>
          <span>Role</span>
          <span>Status</span>
          <span>Added</span>
          <span />
        </div>
        <ul className="divide-y divide-line" aria-label="Staff list">
          {accounts.map((account) => (
            <li key={account.id} data-testid="staff-row">
              <StaffLink
                href={`/staff-accounts/${account.id}`}
                className={`group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-0.5 px-4 py-2.5 transition-colors hover:bg-canvas ${columns}`}
              >
                <span className="truncate font-medium">
                  {account.name}
                  {account.id === staff.id && <span className="font-normal text-faint"> (you)</span>}
                </span>
                <span className="col-start-1 truncate text-12 text-muted md:col-start-auto md:text-13">{account.email}</span>
                <span className="col-start-2 row-start-1 text-right text-12 md:col-start-auto md:row-start-auto md:text-left md:text-13">
                  {ROLE_LABELS[account.role]}
                </span>
                <span className="col-start-2 row-start-2 justify-self-end md:col-start-auto md:row-start-auto md:justify-self-start">
                  {!account.active ? (
                    <StatusBadge tone="danger">Deactivated</StatusBadge>
                  ) : account.mustChangePassword ? (
                    <StatusBadge tone="warning">Temporary password</StatusBadge>
                  ) : (
                    <StatusBadge tone="success">Active</StatusBadge>
                  )}
                </span>
                <span className="tabular hidden text-muted md:block">{dateFormat.format(account.createdAt)}</span>
                <ChevronRight aria-hidden className="hidden size-3.5 text-faint group-hover:text-brand md:block" />
              </StaffLink>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
