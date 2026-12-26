"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { MessageSlot, useShowMessage } from "@/components/action-messages";
import { BringOnScreen } from "@/components/form-parts";
import { StatusBadge } from "@/components/page-header";
import { PaymentBadge } from "@/components/payment-badge";
import { StaffLink } from "@/components/staff-link";
import { StudentMessageBox } from "@/components/student-message-box";
import { buttonClass, checkboxClass } from "@/components/styles";
import type { EnrolledRow, EnrollmentRow } from "@/lib/enrollment";
import { enrollmentHref } from "@/lib/enrollment-rules";
import { contactOrNotOnFile, formatCourseResult } from "@/lib/student-directory-rules";
import { NOT_TOLD, type ReadyMessage } from "@/lib/student-message-rules";
import { markEnrolledAction, markNotEnrolledAction, type MarkResult } from "./actions";

type Address = { term?: string; page: number };

const SLOT = "enrollment";
const students = (count: number) => `${count} student${count === 1 ? "" : "s"}`;

/** Who still has to be enrolled on HSU. One marked: their message opens; several: each has one in "Enrolled". */
export function WaitingList({ rows, address, canMark }: { rows: EnrollmentRow[]; address: Address; canMark: boolean }) {
  const router = useRouter();
  return (
    <MarkableList
      label="Not enrolled"
      rows={rows}
      canMark={canMark}
      columns={COLUMNS.waiting}
      heads={["Student", "Phone and email", "Course", "Payment"]}
      empty="Nobody in this term is waiting to be enrolled."
      action={{
        label: "Mark as enrolled",
        run: markEnrolledAction,
        variant: "primary",
        done: (marked) => (marked.length === 1 ? undefined : `${students(marked.length)} marked as enrolled. Each has a message to send in “Enrolled”.`),
        after: (marked) =>
          router.replace(
            enrollmentHref("waiting", { ...address, message: marked.length === 1 ? marked[0].registrationId : undefined }),
            { scroll: false },
          ),
      }}
      cells={(row) => (
        <>
          <Who row={row} />
          <Contact row={row} />
          <span className="min-w-0 break-words">{row.courseNameEn}</span>
          <Payment row={row} />
        </>
      )}
    />
  );
}

/** Who is enrolled, by whom, and whether they were told. `open`: the message shown under its row. */
export function EnrolledList({
  rows,
  address,
  canMark,
  open,
}: {
  rows: EnrolledRow[];
  address: Address;
  canMark: boolean;
  open: ReadyMessage | null;
}) {
  return (
    <MarkableList
      label="Enrolled"
      rows={rows}
      canMark={canMark}
      // A finished course keeps its mark.
      canPick={(row) => row.result === "UNSET"}
      columns={COLUMNS.enrolled}
      heads={["Student", "Phone and email", "Course and payment", "Enrolled"]}
      empty="Nobody is marked as enrolled in this term yet."
      action={{
        label: "Mark as not enrolled",
        run: markNotEnrolledAction,
        variant: "secondary",
        done: (marked) => `${students(marked.length)} marked as not enrolled.`,
      }}
      cells={(row) => {
        const isOpen = open?.about.registrationId === row.registrationId;
        return (
          <>
            <Who row={row} />
            <Contact row={row} />
            <span className="flex min-w-0 flex-col items-start gap-1">
              <span className="max-w-full break-words">{row.courseNameEn}</span>
              <Payment row={row} />
            </span>
            <span className="min-w-0 break-words text-12 text-muted">
              <span className="block">{row.marked}</span>
              {row.told ? (
                <span className={`block ${row.told === NOT_TOLD ? "font-medium text-foreground" : ""}`} data-testid="enrollment-told">
                  {row.told}
                </span>
              ) : null}
              {row.result !== "UNSET" ? <span className="block">Result: {formatCourseResult(row.result)}</span> : null}
              {canMark && row.result === "UNSET" ? (
                <StaffLink
                  href={enrollmentHref("enrolled", { ...address, message: isOpen ? undefined : row.registrationId })}
                  scroll={false}
                  aria-label={`${isOpen ? "Close" : "Open"} the message for ${row.name}`}
                  className="inline-block font-medium text-brand underline underline-offset-2 hover:decoration-2 max-lg:py-2"
                >
                  {isOpen ? "Close message" : "Open message"}
                </StaffLink>
              ) : null}
            </span>
          </>
        );
      }}
      below={(row) =>
        open?.about.registrationId === row.registrationId ? (
          <BringOnScreen className="max-w-lg pb-3 pt-1">
            <StudentMessageBox key={open.texts.en.body} message={open} />
          </BringOnScreen>
        ) : null
      }
    />
  );
}

// Beside the sidebar a row has room for all four cells from 1280px on, and for two by two from 1024px.
const COLUMNS = {
  waiting: "lg:grid-cols-2 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1.3fr)_minmax(0,1fr)_10.5rem]",
  enrolled: "lg:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.1fr)]",
};

function Who({ row }: { row: EnrollmentRow }) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <StaffLink
        href={`/students/${row.studentId}`}
        className="min-w-0 break-words font-medium text-brand underline-offset-2 hover:underline max-lg:py-1"
        data-testid="enrollment-name"
      >
        {row.name}
      </StaffLink>
      {row.newToHsu ? (
        <span data-testid="new-to-hsu" className="flex">
          <StatusBadge tone="warning">New to HSU</StatusBadge>
        </span>
      ) : null}
    </span>
  );
}

/** Never cut short: staff copy the email address to HSU. */
function Contact({ row }: { row: EnrollmentRow }) {
  return (
    <span className="min-w-0 text-12 text-muted">
      {[
        ["Phone", row.phone],
        ["Email", row.email],
      ].map(([label, value]) => (
        <span key={label} className="block [overflow-wrap:anywhere]">
          {/* A missing one is named: "Not on file" alone doesn't say what. */}
          {value?.trim() ? null : `${label}: `}
          {contactOrNotOnFile(value)}
        </span>
      ))}
    </span>
  );
}

function Payment({ row }: { row: EnrollmentRow }) {
  return (
    <span className="flex" data-testid="enrollment-payment">
      <PaymentBadge state={row.paymentState} />
    </span>
  );
}

/** Rows with a tick box each and one button for all that are ticked. Without `canMark` only the rows. */
function MarkableList<Row extends EnrollmentRow>({
  label,
  rows,
  canMark,
  canPick = () => true,
  columns,
  heads,
  empty,
  action,
  cells,
  below,
}: {
  label: string;
  rows: Row[];
  canMark: boolean;
  canPick?: (row: Row) => boolean;
  columns: string;
  heads: string[];
  empty: string;
  action: {
    label: string;
    run: (picked: Pick<EnrollmentRow, "registrationId" | "termCourseId" | "name">[]) => Promise<MarkResult>;
    variant: "primary" | "secondary";
    /** The success message, if any. */
    done: (marked: Row[]) => string | undefined;
    after?: (marked: Row[]) => void;
  };
  cells: (row: Row) => React.ReactNode;
  below?: (row: Row) => React.ReactNode;
}) {
  const show = useShowMessage();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [refused, setRefused] = useState(false);
  const [pending, startSaving] = useTransition();
  const pickable = rows.filter(canPick);
  // Only students still in the list count: a colleague can mark one meanwhile.
  const picked = pickable.filter((row) => selected.has(row.registrationId));

  function select(ids: Iterable<string>) {
    setSelected(new Set(ids));
    // A success is about the last selection, not this one. A refusal stays until the next try.
    if (!refused) show(SLOT, undefined);
  }

  function toggle(id: string, checked: boolean) {
    const next = new Set(picked.map((row) => row.registrationId));
    if (checked) next.add(id);
    else next.delete(id);
    select(next);
  }

  function save() {
    startSaving(async () => {
      const result = await action.run(picked.map(({ registrationId, termCourseId, name }) => ({ registrationId, termCourseId, name })));
      setRefused("error" in result);
      if ("error" in result) {
        // Whoever is still in the list stays ticked, so the rest is one press away.
        show(SLOT, result);
        return;
      }
      show(SLOT, { message: action.done(picked) });
      setSelected(new Set());
      action.after?.(picked);
    });
  }

  const withBox = canMark ? "grid grid-cols-[2.5rem_minmax(0,1fr)] lg:gap-x-2" : "";
  const grid = `grid gap-x-4 gap-y-1 ${columns}`;
  return (
    <div className="space-y-3">
      {canMark ? (
        <div className="space-y-3 rounded-lg border border-line bg-canvas p-3 md:p-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <label className="flex h-8 items-center gap-2 text-13 text-brand">
              <input
                type="checkbox"
                checked={pickable.length > 0 && picked.length === pickable.length}
                disabled={pickable.length === 0 || pending}
                onChange={(event) => select(event.target.checked ? pickable.map((row) => row.registrationId) : [])}
                className={checkboxClass}
              />
              Select all on this page ({pickable.length})
            </label>
            <button
              type="button"
              onClick={save}
              disabled={picked.length === 0 || pending}
              className={buttonClass(action.variant)}
            >
              {pending ? "Saving…" : picked.length === 0 ? action.label : `${action.label} (${picked.length})`}
            </button>
          </div>
          {/* Right under the button; the list below can be long. */}
          <MessageSlot slot={SLOT} testId="enrollment-message" />
        </div>
      ) : null}

      <div className="overflow-hidden rounded-lg border border-line">
        <div
          aria-hidden
          className={`hidden border-b border-line bg-canvas px-4 py-2 text-12 font-medium text-muted xl:block ${canMark ? "lg:pl-2" : ""}`}
        >
          <div className={withBox}>
            <div className={`${grid} ${canMark ? "col-start-2" : ""}`}>
              {heads.map((head) => (
                <span key={head}>{head}</span>
              ))}
            </div>
          </div>
        </div>
        <ul className="divide-y divide-line" aria-label={label}>
          {rows.map((row) => (
            <li key={row.registrationId} data-testid="enrollment-row" className={canMark ? "pr-4 lg:pl-2" : "px-4"}>
              <div className={withBox}>
                {canMark && canPick(row) ? (
                  // The label makes the whole left side of the row press the box.
                  <label className="flex cursor-pointer justify-center py-3 xl:items-center">
                    <input
                      type="checkbox"
                      checked={selected.has(row.registrationId)}
                      disabled={pending}
                      onChange={(event) => toggle(row.registrationId, event.target.checked)}
                      className={`${checkboxClass} max-xl:mt-1`}
                      aria-label={`Select ${row.name}`}
                    />
                  </label>
                ) : null}
                <div className={`min-w-0 py-2.5 ${grid} items-start xl:items-center ${canMark ? "col-start-2" : ""}`}>{cells(row)}</div>
                {/* On a line of its own, so the tick box stays beside the name. */}
                {below ? <div className={`min-w-0 ${canMark ? "col-start-2" : ""}`}>{below(row)}</div> : null}
              </div>
            </li>
          ))}
        </ul>
        {rows.length === 0 && <p className="px-4 py-6 text-center text-muted">{empty}</p>}
      </div>
    </div>
  );
}
