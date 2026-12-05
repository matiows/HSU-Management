import { PASSWORD_RULE } from "@/lib/password";
import { requireStaff } from "@/lib/staff-session";
import { PasswordForm } from "../../../password-form";

export default async function ChangePasswordPage() {
  await requireStaff();
  return (
    <div className="max-w-sm space-y-6">
      <h1 className="text-2xl font-semibold">Change password</h1>
      <PasswordForm mode="change" rule={PASSWORD_RULE} />
    </div>
  );
}
