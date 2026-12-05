import { redirect } from "next/navigation";
import { Wordmark } from "@/components/brand";
import { PASSWORD_RULE } from "@/lib/password";
import { requireStaff } from "@/lib/staff-session";
import { signOut } from "../actions";
import { PasswordForm } from "../password-form";

export default async function SetPasswordPage() {
  const staff = await requireStaff({ allowTemporaryPassword: true });
  if (!staff.mustChangePassword) redirect("/home");

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10 text-brand">
      <div className="w-full max-w-sm space-y-5">
        <div className="flex items-end justify-between gap-4 px-1">
          <Wordmark size="sm" tone="dark" />
          <form action={signOut}>
            <button type="submit" className="text-12 text-muted hover:text-brand">
              Sign out
            </button>
          </form>
        </div>
        <div className="space-y-4 rounded-lg border border-line bg-white p-5">
          <div className="space-y-1">
            <h1 className="text-15 font-semibold">Choose a new password</h1>
            <p className="text-muted">
              You signed in with a temporary password. Choose your own password to continue.
            </p>
          </div>
          <PasswordForm mode="first" rule={PASSWORD_RULE} />
        </div>
      </div>
    </main>
  );
}
