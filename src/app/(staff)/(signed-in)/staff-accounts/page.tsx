import { StaffLink } from "@/components/staff-link";
import { NoAccess } from "@/components/no-access";
import { db } from "@/lib/db";
import { ROLES, ROLE_LABELS, canAccess } from "@/lib/permissions";
import { requireStaff } from "@/lib/staff-session";
import { CreateStaffForm } from "./forms";

export default async function StaffAccountsPage() {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "staffAccounts")) return <NoAccess />;

  const accounts = await db.staffUser.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }] });
  const roles = ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] }));

  return (
    <div className="space-y-10">
      <h1 className="text-2xl font-semibold">Staff accounts</h1>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">New account</h2>
        <CreateStaffForm roles={roles} />
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">All staff</h2>
        <ul className="divide-y divide-border border-y border-border" aria-label="Staff list">
          {accounts.map((account) => (
            <li key={account.id} data-testid="staff-row">
              <StaffLink
                href={`/staff-accounts/${account.id}`}
                className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3 hover:bg-gray-50"
              >
                <span className="min-w-0">
                  <span className="block font-medium">
                    {account.name}
                    {account.id === staff.id && <span className="font-normal text-muted"> (you)</span>}
                  </span>
                  <span className="block break-all text-sm text-muted">{account.email}</span>
                </span>
                <span className="flex flex-wrap items-center gap-2 text-sm">
                  <span>{ROLE_LABELS[account.role]}</span>
                  {!account.active && (
                    <span className="rounded border border-danger px-2 text-danger">Deactivated</span>
                  )}
                  {account.active && account.mustChangePassword && (
                    <span className="rounded border border-gold-deep px-2 text-brand">Temporary password</span>
                  )}
                </span>
              </StaffLink>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
