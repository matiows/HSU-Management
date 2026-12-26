import { BringOnScreen } from "@/components/form-parts";
import { StatusBadge } from "@/components/page-header";
import { PaymentBadge } from "@/components/payment-badge";
import { StaffLink } from "@/components/staff-link";
import { StudentMessageBox } from "@/components/student-message-box";
import { buttonClass } from "@/components/styles";
import type { NotPaidRow } from "@/lib/not-paid";
import { waitedText } from "@/lib/payment-rules";
import { formatCourseResult } from "@/lib/student-directory-rules";
import { NOT_TOLD, type ReadyMessage } from "@/lib/student-message-rules";
import { CancelRegistration } from "../../cancel-registration";

// As on "HSU enrollment": beside the sidebar there is room for all four cells from 1280px on.
const COLUMNS = "grid gap-x-4 gap-y-1.5 lg:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)_8.5rem_17rem]";

/** Who still has to pay. `open`: the message shown under its row; `href`: the page with a row's message open, or none. */
export function NotPaidList({
  rows,
  slot,
  open,
  href,
}: {
  rows: NotPaidRow[];
  slot: string;
  open: ReadyMessage | null;
  href: (message?: string) => string;
}) {
  const now = new Date();
  return (
    <div className="overflow-hidden rounded-lg border border-line">
      <div aria-hidden className="hidden border-b border-line bg-canvas px-4 py-2 text-12 font-medium text-muted xl:block">
        <div className={COLUMNS}>
          {["Student", "Course and term", "Payment", "Last message"].map((head) => (
            <span key={head}>{head}</span>
          ))}
        </div>
      </div>
      <ul className="divide-y divide-line" aria-label="Not paid">
        {rows.map((row) => {
          const isOpen = open?.about.registrationId === row.registrationId;
          return (
            <li key={row.registrationId} data-testid="not-paid-row" className="px-4">
              <div className={`${COLUMNS} items-start py-2.5`}>
                <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  <StaffLink
                    href={`/students/${row.studentId}`}
                    className="max-w-full break-words font-medium text-brand underline-offset-2 hover:underline max-lg:py-1"
                    data-testid="not-paid-name"
                  >
                    {row.studentName}
                  </StaffLink>
                  {row.enrolled ? <StatusBadge tone="success">Enrolled on HSU</StatusBadge> : null}
                  {row.result !== "UNSET" ? (
                    <StatusBadge tone="neutral">Course finished: {formatCourseResult(row.result)}</StatusBadge>
                  ) : null}
                </span>
                <span className="min-w-0">
                  <span className="block break-words">{row.courseNameEn}</span>
                  <span className="block break-words text-12 text-muted">{row.termLabel}</span>
                </span>
                <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="flex" data-testid="not-paid-payment">
                    <PaymentBadge state={row.paymentState} />
                  </span>
                  <span className="text-12 text-muted" data-testid="not-paid-waiting">
                    Waiting {waitedText(row.waitingSince, now)}
                  </span>
                </span>
                <div className="min-w-0 space-y-1.5">
                  <p
                    className={`break-words text-12 ${row.told === NOT_TOLD ? "font-medium text-foreground" : "text-muted"}`}
                    data-testid="not-paid-told"
                  >
                    {row.told}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <StaffLink
                      href={href(isOpen ? undefined : row.registrationId)}
                      scroll={false}
                      aria-label={`${isOpen ? "Close message" : "Send payment link"}: ${row.studentName}`}
                      className={buttonClass("secondary", "max-md:h-8", "sm")}
                    >
                      {isOpen ? "Close message" : "Send payment link"}
                    </StaffLink>
                    {row.cancel ? <CancelRegistration offer={row.cancel} studentName={row.studentName} slot={slot} inList /> : null}
                  </div>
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
      {rows.length === 0 && <p className="px-4 py-6 text-center text-muted">Nobody has to pay at the moment.</p>}
    </div>
  );
}
