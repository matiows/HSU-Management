import { randomUUID } from "node:crypto";
import { StaffBar } from "@/components/brand";
import { MenuNumbersProvider } from "@/components/menu-numbers";
import { AccountMenu, BarWordmark, MobileNav, PageTrail, Sidebar, type NavItem } from "@/components/staff-shell";
import { ROLE_LABELS, sectionsFor } from "@/lib/permissions";
import { getSession } from "@/lib/staff-session";

// Each page checks access itself; this layout only draws the frame.
export default async function SignedInLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  const staff = session.status === "signed-in" ? session.staff : null;

  const items: NavItem[] = staff
    ? [
        { key: "home", label: "Home", href: "/home" },
        ...sectionsFor(staff.role).map(({ section, label, href }) => ({ key: section, label, href })),
      ]
    : [];

  const frame = (
    <div className="min-h-screen bg-canvas text-brand">
      <StaffBar
        start={
          <>
            {staff && <MobileNav items={items} />}
            <BarWordmark />
          </>
        }
        end={
          staff && <AccountMenu staff={{ name: staff.name, email: staff.email, role: ROLE_LABELS[staff.role] }} />
        }
      />
      {staff && <Sidebar items={items} />}
      <div className={staff ? "md:pl-60" : undefined}>
        <main className="md:p-2">
          <div className="min-h-[calc(100vh-3.5rem)] bg-white md:min-h-[calc(100vh-4.5rem)] md:rounded-lg md:border md:border-line">
            <div className="max-w-5xl px-4 py-5 md:px-8 md:py-6">
              <PageTrail />
              {children}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
  // Somebody else, or another role, never starts with the numbers of the one before.
  return staff ? (
    <MenuNumbersProvider key={`${staff.id} ${staff.role}`} made={randomUUID()}>
      {frame}
    </MenuNumbersProvider>
  ) : (
    frame
  );
}
