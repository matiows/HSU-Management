import { redirect } from "next/navigation";
import { StaffBar, Wordmark } from "@/components/brand";
import { PASSWORD_RULE } from "@/lib/password";
import { requireStaff } from "@/lib/staff-session";
import { signOut } from "../actions";
import { PasswordForm } from "../password-form";

export default async function SetPasswordPage() {
  const staff = await requireStaff({ allowTemporaryPassword: true });
  if (!staff.mustChangePassword) redirect("/home");

  return (
    <div className="min-h-screen bg-canvas text-brand">
      <StaffBar
        start={
          <div className="px-1">
            <Wordmark size="sm" />
          </div>
        }
        end={
          <form action={signOut}>
            <button type="submit" className="rounded-md px-2 py-1 text-white/80 hover:bg-white/10 hover:text-white">
              Sign out
            </button>
          </form>
        }
      />
      <main className="flex justify-center px-4 py-12">
        <div className="w-full max-w-sm space-y-4 rounded-lg border border-line bg-white p-5">
          <div className="space-y-1">
            <h1 className="text-15 font-semibold">Choose a new password</h1>
            <p className="text-muted">
              You signed in with a temporary password. Choose your own password to continue.
            </p>
          </div>
          <PasswordForm mode="first" rule={PASSWORD_RULE} />
        </div>
      </main>
    </div>
  );
}
