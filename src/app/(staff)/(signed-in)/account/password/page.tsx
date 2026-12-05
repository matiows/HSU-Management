import { PageHeader, SettingsSection } from "@/components/page-header";
import { PASSWORD_RULE } from "@/lib/password";
import { requireStaff } from "@/lib/staff-session";
import { PasswordForm } from "../../../password-form";

export default async function ChangePasswordPage() {
  await requireStaff();
  return (
    <div>
      <PageHeader title="Change password" />
      <SettingsSection title="Your password" description="Enter your current password, then choose a new one.">
        <PasswordForm mode="change" rule={PASSWORD_RULE} />
      </SettingsSection>
    </div>
  );
}
