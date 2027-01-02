"use client";

import { useRouter } from "next/navigation";
import { startTransition, useEffect, useId, useOptimistic, useRef, useState } from "react";
import { Dropdown, type DropdownOption } from "@/components/dropdown";
import { StaffLink } from "@/components/staff-link";
import { buttonClass, inputClass } from "@/components/styles";
import {
  RESULT_FILTER_OPTIONS,
  STUDENT_STATUS_OPTIONS,
  directoryHref,
  parseDirectoryParams,
  type DirectoryParams,
} from "@/lib/student-directory-rules";

type FilterName = "status" | "courseId" | "termId" | "result";

/** Dropdowns apply as soon as they change; the search box waits for Enter or Apply. */
export function DirectoryFilters({
  params,
  courses,
  terms,
}: {
  params: DirectoryParams;
  courses: DropdownOption[];
  terms: DropdownOption[];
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

  function dropdown(name: FilterName, label: string, anyLabel: string, options: readonly DropdownOption[]) {
    return (
      <Dropdown
        name={name}
        label={label}
        options={[{ value: "", label: anyLabel }, ...options]}
        value={shown[name] ?? ""}
        onChange={(value) => apply({ ...shown, [name]: value || undefined, page: 1 })}
      />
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
      {/* Next to the menu there is no room for all five in one row. 12rem: a term up to its number ("2026-2027:
          Summer 3"). 13rem: the longest result in full, also where letters are drawn wider than on a Mac. */}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[repeat(3,minmax(0,1fr))_12rem_13rem]">
        <label className="block space-y-1 md:col-span-full xl:col-span-1">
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
          {dropdown("result", "Result", "Any result", RESULT_FILTER_OPTIONS)}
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
