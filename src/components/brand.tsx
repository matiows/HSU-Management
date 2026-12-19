import Image from "next/image";

export const COLLEGE_NAME = "St. Philip College";
export const PARENT_NAME = "Holy Sophia University";

const SIZES = {
  sm: { name: "text-13 font-semibold", parent: "text-11", seal: 14 },
  md: { name: "text-lg font-semibold leading-tight", parent: "text-xs", seal: 18 },
  lg: { name: "text-xl font-semibold leading-tight", parent: "text-12", seal: 18 },
};

/**
 * St. Philip College name with its parent university underneath. The HSU
 * seal appears only beside the parent line: we are not HSU.
 */
export function Wordmark({
  name = COLLEGE_NAME,
  parent = PARENT_NAME,
  size = "md",
  tone = "light",
}: {
  name?: string;
  parent?: string;
  size?: keyof typeof SIZES;
  /** "light" text for navy backgrounds, "dark" for white or grey ones. */
  tone?: "light" | "dark";
}) {
  const s = SIZES[size];
  const dark = tone === "dark";
  return (
    <div className={`inline-flex flex-col ${dark ? "text-brand" : "text-brand-foreground"}`} data-testid="wordmark">
      <span className={s.name}>{name}</span>
      <span
        className={`mt-1 flex items-center gap-1.5 border-t border-gold pt-1 ${s.parent} ${
          dark ? "text-muted" : "text-white/80"
        }`}
      >
        <Image src="/brand/hsu-seal.png" alt="" width={s.seal} height={s.seal} className="shrink-0" priority />
        {parent}
      </span>
    </div>
  );
}

/**
 * Full-width navy bar with a gold rule along its bottom edge, across the top of staff pages.
 * Stays at the top while the page scrolls; `globals.css` keeps scrolled-to fields clear of it.
 */
export function StaffBar({ start, end }: { start?: React.ReactNode; end?: React.ReactNode }) {
  return (
    <header className="staff-bar on-navy sticky top-0 z-30 flex h-14 items-center gap-2 border-b-[3px] border-gold bg-brand px-3 md:px-4">
      {start}
      {end && <div className="ml-auto flex items-center">{end}</div>}
    </header>
  );
}

/**
 * Navy top bar with a gold rule, used by the student pages. Stays at the top while the page
 * scrolls; `globals.css` keeps scrolled-to fields clear of it.
 */
export function BrandBar({
  name,
  parent,
  children,
  width = "max-w-xl",
}: {
  name?: string;
  parent?: string;
  children?: React.ReactNode;
  width?: string;
}) {
  return (
    <header className="brand-bar on-navy sticky top-0 z-30 border-b-[3px] border-gold bg-brand">
      <div className={`mx-auto flex ${width} flex-wrap items-center justify-between gap-3 px-4 py-3`}>
        <Wordmark name={name} parent={parent} />
        {children}
      </div>
    </header>
  );
}
