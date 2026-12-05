import { StaffLink } from "@/components/staff-link";
import { notFound } from "next/navigation";
import { NoAccess } from "@/components/no-access";
import { db } from "@/lib/db";
import { ROLES, ROLE_LABELS, canAccess } from "@/lib/permissions";
import { requireStaff } from "@/lib/staff-session";
import { ActiveSwitch, EditStaffForm, ResetPasswordForm } from "../forms";

export default async function StaffAccountPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "staffAccounts")) return <NoAccess />;

  const { id } = await params;
  const account = await db.staffUser.findUnique({ where: { id } });
  if (!account) notFound();

  const isSelf = account.id === staff.id;
  const roles = ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] }));

  return (
    <div className="space-y-10">
      <div className="space-y-1">
        <StaffLink href="/staff-accounts" className="text-sm text-brand underline underline-offset-4">
          All staff accounts
        </StaffLink>
        <h1 className="text-2xl font-semibold">{account.name}</h1>
        <p className="text-muted">
          {ROLE_LABELS[account.role]}
          {!account.active && ", deactivated"}
          {account.active && account.mustChangePassword && ", still using a temporary password"}
        </p>
      </div>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Details</h2>
        <EditStaffForm
          staffId={account.id}
          initial={{ name: account.name, email: account.email, role: account.role }}
          roles={roles}
          isSelf={isSelf}
        />
      </section>

      <section className="max-w-md space-y-3">
        <h2 className="text-lg font-semibold">Password</h2>
        <ResetPasswordForm staffId={account.id} name={account.name} />
      </section>

      <section className="max-w-md space-y-3">
        <h2 className="text-lg font-semibold">Access</h2>
        {isSelf ? (
          <p className="text-sm text-muted">You can&apos;t deactivate yourself. Ask another Super Admin.</p>
        ) : (
          <ActiveSwitch staffId={account.id} name={account.name} active={account.active} />
        )}
      </section>
    </div>
  );
}
