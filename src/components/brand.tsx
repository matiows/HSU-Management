import Image from "next/image";

export const COLLEGE_NAME = "St. Philip College";
export const PARENT_NAME = "Holy Sophia University";

/**
 * St. Philip College name with its parent university underneath. The HSU
 * seal appears only beside the parent line: we are not HSU.
 */
export function Wordmark({
  name = COLLEGE_NAME,
  parent = PARENT_NAME,
  size = "md",
}: {
  name?: string;
  parent?: string;
  size?: "md" | "lg";
}) {
  const large = size === "lg";
  return (
    <div className="inline-flex flex-col text-brand-foreground" data-testid="wordmark">
      <span className={large ? "text-3xl font-semibold leading-tight sm:text-4xl" : "text-lg font-semibold leading-tight"}>
        {name}
      </span>
      <span
        className={`mt-1.5 flex items-center gap-2 border-t border-gold pt-1.5 text-white/85 ${
          large ? "text-base" : "text-xs"
        }`}
      >
        <Image
          src="/brand/hsu-seal.png"
          alt=""
          width={large ? 28 : 18}
          height={large ? 28 : 18}
          className="shrink-0"
        />
        {parent}
      </span>
    </div>
  );
}

/** Navy top bar with a gold rule, shared by staff and student pages. */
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
    <header className="border-b-[3px] border-gold bg-brand">
      <div className={`mx-auto flex ${width} flex-wrap items-center justify-between gap-3 px-4 py-3`}>
        <Wordmark name={name} parent={parent} />
        {children}
      </div>
    </header>
  );
}
