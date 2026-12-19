"use client";

import { useRouter } from "next/navigation";
import { startTransition, useEffect, useId, useOptimistic, useRef, useState } from "react";
import { StaffLink } from "@/components/staff-link";
import { buttonClass, inputClass } from "@/components/styles";
import {
  COURSE_RESULT_OPTIONS,
  STUDENT_STATUS_OPTIONS,
  directoryHref,
  parseDirectoryParams,
  type DirectoryParams,
} from "@/lib/student-directory-rules";

type FilterName = "status" | "courseId" | "termId" | "result";
type Option = { value: string; label: string };

/** Dropdowns apply as soon as they change; the search box waits for Enter or Apply. */
export function DirectoryFilters({
  params,
  courses,
  terms,
}: {
  params: DirectoryParams;
  courses: Option[];
  terms: Option[];
}) {
  const router = useRouter();
  // Shows the new choice while the list loads, then follows the address (also on Back).
  const [shown, setShown] = useOptimistic(params);
  const [open, setOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const lastSearch = useRef(params.q);
  const panelId = useId();

  // The search box follows the address (e.g. on Back), but keeps text typed since the last search.
  useEffect(() => {
    const input = searchRef.current;
    if (input && input.value.trim() === lastSearch.current) input.value = params.q;
    lastSearch.current = params.q;
  }, [params.q]);

  function apply(next: DirectoryParams) {
    startTransition(() => {
      setShown(next);
      router.push(directoryHref(next), { scroll: false });
    });
  }

  function dropdown(name: FilterName, label: string, anyLabel: string, options: readonly Option[]) {
    return (
      <label className="block space-y-1">
        <span className="block text-12 font-medium text-brand">{label}</span>
        <select
          name={name}
          value={shown[name] ?? ""}
          onChange={(event) => apply({ ...shown, [name]: event.target.value || undefined, page: 1 })}
          className={inputClass}
        >
          <option value="">{anyLabel}</option>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    );
  }

  const count = [shown.status, shown.courseId, shown.termId, shown.result].filter(Boolean).length;

  return (
    <form
      method="get"
      onSubmit={(event) => {
        event.preventDefault();
        const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
        const next = parseDirectoryParams(values);
        lastSearch.current = next.q;
        apply(next);
      }}
      className="space-y-3 rounded-lg border border-line bg-canvas p-3 md:p-4"
    >
      <div className="grid gap-3 md:grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(0,1fr))]">
        <label className="block space-y-1">
          <span className="block text-12 font-medium text-brand">Search</span>
          <input
            ref={searchRef}
            name="q"
            type="search"
            defaultValue={params.q}
            placeholder="Name, email or phone"
            className={inputClass}
          />
        </label>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen(!open)}
          className={buttonClass("secondary", "md:hidden")}
        >
          {count > 0 ? `Filters (${count})` : "Filters"}
        </button>
        <div id={panelId} className={`${open ? "grid" : "hidden"} gap-3 md:contents`}>
          {dropdown("status", "Status", "Any status", STUDENT_STATUS_OPTIONS)}
          {dropdown("courseId", "Course", "Any course", courses)}
          {dropdown("termId", "Term", "Any term", terms)}
          {dropdown("result", "Result", "Any result", COURSE_RESULT_OPTIONS)}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className={buttonClass("primary")}>
          Apply
        </button>
        <StaffLink
          href="/students"
          onClick={() => {
            // Text typed but never applied isn't in the address, so clear it here.
            if (searchRef.current) searchRef.current.value = "";
            lastSearch.current = "";
          }}
          className={buttonClass("secondary")}
        >
          Clear
        </StaffLink>
      </div>
    </form>
  );
}
