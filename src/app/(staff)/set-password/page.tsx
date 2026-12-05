import { redirect } from "next/navigation";
import { BrandBar } from "@/components/brand";
import { PASSWORD_RULE } from "@/lib/password";
import { requireStaff } from "@/lib/staff-session";
import { signOut } from "../actions";
import { PasswordForm } from "../password-form";

export default async function SetPasswordPage() {
  const staff = await requireStaff({ allowTemporaryPassword: true });
  if (!staff.mustChangePassword) redirect("/home");

  return (
    <>
      <BrandBar>
        <form action={signOut}>
          <button type="submit" className="text-sm text-brand-foreground underline-offset-4 hover:text-gold hover:underline">
            Sign out
          </button>
        </form>
      </BrandBar>
      <main className="mx-auto max-w-sm space-y-6 px-4 py-10">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold">Choose a new password</h1>
          <p className="text-muted">
            You signed in with a temporary password. Choose your own password to continue.
          </p>
        </div>
        <PasswordForm mode="first" rule={PASSWORD_RULE} />
      </main>
    </>
  );
}
