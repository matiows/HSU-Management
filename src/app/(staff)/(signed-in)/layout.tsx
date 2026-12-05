import { AccountMenu, MobileNav, PageTrail, Sidebar, type NavItem } from "@/components/staff-shell";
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

  return (
    <div className="min-h-screen bg-canvas text-brand">
      {staff && <Sidebar items={items} />}
      <div className={staff ? "md:pl-60" : undefined}>
        <header className="sticky top-0 z-20 flex h-12 items-center gap-2 bg-canvas px-3 md:pl-10 md:pr-2">
          {staff && <MobileNav items={items} />}
          <PageTrail />
          {staff && (
            <div className="ml-auto">
              <AccountMenu staff={{ name: staff.name, email: staff.email, role: ROLE_LABELS[staff.role] }} />
            </div>
          )}
        </header>
        <main className="md:px-2 md:pb-2">
          <div className="min-h-[calc(100vh-3rem)] border-t border-line bg-white md:min-h-[calc(100vh-3.5rem)] md:rounded-lg md:border">
            <div className="max-w-5xl px-4 py-5 md:px-8 md:py-6">{children}</div>
          </div>
        </main>
      </div>
    </div>
  );
}
