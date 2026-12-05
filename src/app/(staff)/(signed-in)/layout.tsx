import { StaffLink } from "@/components/staff-link";
import { BrandBar } from "@/components/brand";
import { ROLE_LABELS } from "@/lib/permissions";
import { getSession } from "@/lib/staff-session";
import { signOut } from "../actions";

// Each page checks access itself; this layout only draws the header.
export default async function SignedInLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  const staff = session.status === "signed-in" ? session.staff : null;

  return (
    <>
      <BrandBar width="max-w-4xl">
        {staff && (
          <nav className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-brand-foreground">
            <span data-testid="signed-in-as">
              {staff.name} <span className="text-white/70">({ROLE_LABELS[staff.role]})</span>
            </span>
            <StaffLink href="/home" className="underline-offset-4 hover:text-gold hover:underline">
              Home
            </StaffLink>
            <StaffLink href="/account/password" className="underline-offset-4 hover:text-gold hover:underline">
              Change password
            </StaffLink>
            <form action={signOut}>
              <button type="submit" className="underline-offset-4 hover:text-gold hover:underline">
                Sign out
              </button>
            </form>
          </nav>
        )}
      </BrandBar>
      <main className="mx-auto max-w-4xl px-4 py-8">{children}</main>
    </>
  );
}
