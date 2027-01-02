"use client";

import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Contact,
  GraduationCap,
  House,
  KeyRound,
  ListChecks,
  LogOut,
  Menu,
  Receipt,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { signOut } from "@/app/(staff)/actions";
import { Wordmark } from "@/components/brand";
import { useMenuNumbers } from "@/components/menu-numbers";
import { StaffLink } from "@/components/staff-link";
import { menuNumber } from "@/lib/menu-rules";
import type { Section } from "@/lib/permissions";

export type NavItem = { key: "home" | Section; label: string; href: string };
export type ShellStaff = { name: string; email: string; role: string };

const ICONS: Record<NavItem["key"], LucideIcon> = {
  home: House,
  studentDirectory: Contact,
  hsuEnrollment: ListChecks,
  termsCourses: BookOpen,
  resultsStatus: Contact,
  paymentReview: Receipt,
  scholarshipReview: GraduationCap,
  staffAccounts: Users,
};

function isCurrent(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

/** College name and seal in the navy bar; leads to staff home. */
export function BarWordmark() {
  return (
    <StaffLink href="/home" className="block rounded-md px-1 py-1" aria-label="St. Philip College staff home">
      <Wordmark size="sm" />
    </StaffLink>
  );
}

function SidebarContent({
  items,
  onNavigate,
  withWordmark = false,
}: {
  items: NavItem[];
  onNavigate?: () => void;
  withWordmark?: boolean;
}) {
  const pathname = usePathname();
  const numbers = useMenuNumbers();
  return (
    <div className="flex h-full flex-col gap-6">
      {withWordmark && (
        <div className="px-2 pt-1">
          <Wordmark size="sm" tone="dark" />
        </div>
      )}
      <nav aria-label="Sections">
        <ul className="space-y-px">
          {items.map((item) => {
            const Icon = ICONS[item.key];
            const current = isCurrent(pathname, item.href);
            const number = menuNumber(numbers, item.key, item.label);
            return (
              <li key={item.key} data-testid={`nav-${item.key}`}>
                <StaffLink
                  href={item.href}
                  onClick={onNavigate}
                  aria-label={number?.says}
                  aria-current={current ? "page" : undefined}
                  className={`relative flex h-8 items-center gap-2.5 rounded-md px-2 transition-colors ${
                    current ? "bg-white font-medium text-brand shadow-sm ring-1 ring-line" : "text-muted hover:bg-hover hover:text-brand"
                  }`}
                >
                  {current && <span aria-hidden className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-gold" />}
                  <Icon aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
                  <span className="truncate" data-testid="menu-name">
                    {item.label}
                  </span>
                  {number && (
                    <span
                      className={`tabular ml-auto shrink-0 rounded px-1.5 text-12 font-medium text-brand ${current ? "bg-hover" : "bg-line"}`}
                      data-testid="menu-number"
                    >
                      {number.count}
                    </span>
                  )}
                </StaffLink>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}

/** Left sidebar on wide screens, below the navy bar. */
export function Sidebar({ items }: { items: NavItem[] }) {
  return (
    <aside className="fixed bottom-0 left-0 top-14 hidden w-60 overflow-y-auto overscroll-contain px-3 py-4 md:block">
      <SidebarContent items={items} />
    </aside>
  );
}

/** Menu button and slide-in sidebar on phones. */
export function MobileNav({ items }: { items: NavItem[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();
  useEffect(() => dialog.current?.close(), [pathname]);
  return (
    <div className="md:hidden">
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        className="flex size-8 items-center justify-center rounded-md text-white/80 hover:bg-white/10 hover:text-white"
        aria-label="Open menu"
      >
        <Menu aria-hidden className="size-4" />
      </button>
      <dialog
        ref={dialog}
        aria-label="Menu"
        onClick={(event) => event.target === dialog.current && dialog.current.close()}
        className="on-light m-0 h-full max-h-none w-64 max-w-[85vw] overflow-y-auto overscroll-contain bg-canvas p-0 text-13 text-brand backdrop:bg-brand/40"
      >
        <div className="relative h-full px-3 py-4">
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            className="absolute right-2 top-3 flex size-8 items-center justify-center rounded-md text-muted hover:bg-hover"
            aria-label="Close menu"
          >
            <X aria-hidden className="size-4" />
          </button>
          <SidebarContent items={items} onNavigate={() => dialog.current?.close()} withWordmark />
        </div>
      </dialog>
    </div>
  );
}

/** Pages one level below a section, with the way back. First match wins. */
const TRAILS: { under: string; parent: string; href: string; page: string }[] = [
  // Staff come from Home; the menu has no entry for it.
  { under: "/students/late-results", parent: "Home", href: "/home", page: "Warnings about late results" },
  { under: "/students/", parent: "Student directory", href: "/students", page: "Student" },
  { under: "/payments/receipts/", parent: "Payment review", href: "/payments", page: "Receipt" },
  { under: "/scholarships/applications/", parent: "Scholarship review", href: "/scholarships", page: "Application" },
  { under: "/staff-accounts/", parent: "Staff accounts", href: "/staff-accounts", page: "Account details" },
  { under: "/terms-courses/terms/new", parent: "Terms and courses", href: "/terms-courses", page: "New term" },
  { under: "/terms-courses/terms/", parent: "Terms and courses", href: "/terms-courses", page: "Term details" },
];

/** Breadcrumb above the page title on pages below a section. */
export function PageTrail() {
  const pathname = usePathname();
  const trail = TRAILS.find((t) => pathname.startsWith(t.under));
  if (!trail) return null;
  return (
    <nav aria-label="Breadcrumb" className="mb-3 min-w-0 max-md:-mt-2 max-md:mb-1">
      <ol className="flex items-center gap-1 text-12">
        <li className="truncate">
          <StaffLink href={trail.href} className="text-muted hover:text-brand max-md:block max-md:truncate max-md:py-2">
            {trail.parent}
          </StaffLink>
        </li>
        <ChevronRight aria-hidden className="size-3 shrink-0 text-faint" />
        <li aria-current="page" className="truncate text-brand">
          {trail.page}
        </li>
      </ol>
    </nav>
  );
}

/** Avatar button at the top right with the signed-in person, Change password and Sign out. */
export function AccountMenu({ staff }: { staff: ShellStaff }) {
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onPointer = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function moveFocus(event: React.KeyboardEvent) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const index = items.indexOf(document.activeElement as HTMLElement);
    const next = event.key === "ArrowDown" ? index + 1 : index - 1;
    items[(next + items.length) % items.length]?.focus();
  }

  const itemClass =
    "flex h-8 w-full items-center gap-2 rounded px-2 text-left text-13 text-brand hover:bg-canvas focus:bg-canvas focus:-outline-offset-2";

  return (
    <div ref={wrapper} className="relative">
      <button
        ref={button}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account menu for ${staff.name}`}
        className="flex h-8 items-center gap-2 rounded-md pl-1 pr-1.5 hover:bg-white/10 sm:pr-2"
      >
        <span aria-hidden className="flex size-6 items-center justify-center rounded-full bg-gold text-11 font-semibold text-brand">
          {initials(staff.name)}
        </span>
        <span className="hidden max-w-40 truncate font-medium text-white sm:block">{staff.name}</span>
        <ChevronDown aria-hidden className="size-3.5 text-white/60" />
      </button>

      {open && (
        <div
          ref={menu}
          role="menu"
          aria-label="Account"
          onKeyDown={moveFocus}
          className="on-light absolute right-0 top-full z-30 mt-1 w-64 rounded-lg border border-line bg-white p-1 shadow-lg"
        >
          <div data-testid="signed-in-as" className="px-2 py-2">
            <p className="truncate font-medium text-brand">{staff.name}</p>
            <p className="truncate text-12 text-muted">{staff.email}</p>
            <p className="mt-1.5 inline-block rounded border border-line px-1.5 text-11 text-muted">{staff.role}</p>
          </div>
          <div className="my-1 h-px bg-line" />
          <StaffLink href="/account/password" role="menuitem" className={itemClass} onClick={() => setOpen(false)}>
            <KeyRound aria-hidden className="size-4 text-muted" strokeWidth={1.75} />
            Change password
          </StaffLink>
          <form action={signOut}>
            <button type="submit" role="menuitem" className={itemClass}>
              <LogOut aria-hidden className="size-4 text-muted" strokeWidth={1.75} />
              Sign out
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
