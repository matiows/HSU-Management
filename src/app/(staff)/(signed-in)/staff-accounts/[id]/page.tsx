import { notFound } from "next/navigation";
import { NoAccess } from "@/components/no-access";
import { PageHeader, SettingsSection, StatusBadge } from "@/components/page-header";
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
    <div>
      <PageHeader title={account.name}>
        <div className="flex flex-wrap items-center gap-2 pt-1 text-muted">
          <span>{ROLE_LABELS[account.role]}</span>
          {!account.active ? (
            <StatusBadge tone="danger">Deactivated</StatusBadge>
          ) : account.mustChangePassword ? (
            <StatusBadge tone="warning">Temporary password</StatusBadge>
          ) : (
            <StatusBadge tone="success">Active</StatusBadge>
          )}
          {isSelf && <span className="text-faint">This is you</span>}
        </div>
      </PageHeader>

      <SettingsSection title="Details" description="Name, sign-in email and role. Every change is kept in the history.">
        <EditStaffForm
          staffId={account.id}
          initial={{ name: account.name, email: account.email, role: account.role }}
          roles={roles}
          isSelf={isSelf}
        />
      </SettingsSection>

      <SettingsSection
        title="Password"
        description="Gives them a new temporary password. They'll choose their own at their next sign-in."
      >
        <ResetPasswordForm staffId={account.id} name={account.name} />
      </SettingsSection>

      <SettingsSection
        title="Access"
        description={
          account.active
            ? "A deactivated account can't sign in. Its history is kept, and you can reactivate it later."
            : "This account is deactivated and can't sign in."
        }
      >
        {isSelf ? (
          <p className="text-muted">You can&apos;t deactivate yourself. Ask another Super Admin.</p>
        ) : (
          <ActiveSwitch staffId={account.id} name={account.name} active={account.active} />
        )}
      </SettingsSection>
    </div>
  );
}
