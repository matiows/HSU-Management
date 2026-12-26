import { StaffLink } from "@/components/staff-link";
import { buttonClass } from "@/components/styles";

// 32px tall on phones, 28px on wide screens.
const pageButton = buttonClass("secondary", "max-md:h-8", "sm");

/** Below a list in pages: which rows show, and Previous / Next when there is more than one page. */
export function Pager({
  list,
  empty,
  href,
  testId = "page-info",
}: {
  list: { total: number; page: number; pageSize: number; pageCount: number };
  /** Shown instead of "Showing …" when the list has no rows. */
  empty?: string;
  href: (page: number) => string;
  testId?: string;
}) {
  const { total, page, pageSize, pageCount } = list;
  if (total === 0 && !empty) return null;
  const link = (label: string, to: number) =>
    to >= 1 && to <= pageCount ? (
      <StaffLink href={href(to)} className={pageButton}>
        {label}
      </StaffLink>
    ) : (
      <span className={`${pageButton} pointer-events-none opacity-40`}>{label}</span>
    );
  return (
    <div data-testid={testId} className="flex flex-wrap items-center justify-between gap-3 text-12 text-muted">
      <p>{total === 0 ? empty : `Showing ${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} of ${total}`}</p>
      {pageCount > 1 && (
        <nav aria-label="Pagination" className="flex items-center gap-2">
          {link("Previous", page - 1)}
          <span>
            Page {page} of {pageCount}
          </span>
          {link("Next", page + 1)}
        </nav>
      )}
    </div>
  );
}
