import { BringOnScreen } from "@/components/form-parts";
import { StaffLink } from "@/components/staff-link";
import { StudentMessageBox } from "@/components/student-message-box";
import { buttonClass } from "@/components/styles";
import { formatAddisDay } from "@/lib/catalog-rules";
import type { CoveredRow } from "@/lib/scholarships";
import { NOT_TOLD, type ReadyMessage } from "@/lib/student-message-rules";

// As in "Not paid": beside the sidebar there is room for all four cells from 1280px on.
const COLUMNS = "grid gap-x-4 gap-y-1.5 lg:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)_8.5rem_14rem]";

/** Whose course the site covered. `open`: the message shown under its row; `href`: the page with a row's message open, or none. */
export function CoveredList({
  rows,
  open,
  href,
}: {
  rows: CoveredRow[];
  open: ReadyMessage | null;
  href: (row?: { registrationId: string; told: boolean }) => string;
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-line">
      <div aria-hidden className="hidden border-b border-line bg-canvas px-4 py-2 text-12 font-medium text-muted xl:block">
        <div className={COLUMNS}>
          {["Student", "Course and term", "Covered", "Last message"].map((head) => (
            <span key={head}>{head}</span>
          ))}
        </div>
      </div>
      <ul className="divide-y divide-line" aria-label="Covered automatically">
        {rows.map((row) => {
          const { registrationId } = row;
          const notTold = row.told === NOT_TOLD;
          const isOpen = open?.about.registrationId === registrationId;
          return (
            <li key={registrationId} data-testid="covered-row" className="px-4">
              <div className={`${COLUMNS} items-start py-2.5`}>
                <span className="min-w-0">
                  <StaffLink
                    href={`/students/${row.studentId}`}
                    className="inline-block max-w-full break-words font-medium text-brand underline-offset-2 hover:underline max-lg:py-1"
                    data-testid="covered-name"
                  >
                    {row.studentName}
                  </StaffLink>
                </span>
                <span className="min-w-0">
                  <span className="block break-words">{row.courseNameEn}</span>
                  <span className="block break-words text-12 text-muted">{row.termLabel}</span>
                </span>
                <span className="min-w-0 break-words text-12 text-muted" data-testid="covered-when">
                  <span className="xl:sr-only">Covered </span>
                  {formatAddisDay(row.coveredAt)}
                </span>
                <div className="min-w-0 space-y-1.5">
                  <p className={`break-words text-12 ${notTold ? "font-medium text-foreground" : "text-muted"}`} data-testid="covered-told">
                    {row.told}
                  </p>
                  <StaffLink
                    href={href(isOpen ? undefined : { registrationId, told: !notTold })}
                    scroll={false}
                    aria-label={`${isOpen ? "Close message" : "Open message"}: ${row.studentName}`}
                    className={buttonClass("secondary", "max-md:h-8", "sm")}
                  >
                    {isOpen ? "Close message" : "Open message"}
                  </StaffLink>
                </div>
              </div>
              {isOpen && open ? (
                <BringOnScreen className="max-w-lg pb-3 pt-1">
                  <StudentMessageBox key={open.texts.en.body} message={open} />
                </BringOnScreen>
              ) : null}
            </li>
          );
        })}
      </ul>
      {rows.length === 0 && <p className="px-4 py-6 text-center text-muted">No courses covered automatically at the moment.</p>}
    </div>
  );
}
