"use client";

import Link from "next/link";
import { useImperativeHandle, useState, useTransition, type Ref } from "react";
import { Field, FormActions, Message } from "@/components/form-parts";
import { SupportContacts, type SupportContactValues } from "@/components/support-contacts";
import { studentButtonClass, studentInputClass, studentLinkClass } from "@/components/styles";
import type { Messages } from "@/i18n";
import type { ExistingPickState, ExistingSearchOutcome } from "@/lib/existing-student";
import { parseSearchQuery } from "@/lib/existing-student-rules";
import { pickExistingAction, searchExistingAction } from "./actions";

/** What a language switch keeps of the search. */
export type SavedSearch = { query: string; outcome: ExistingSearchOutcome | null };

/** Step 1: search by name / email / phone, then click your name. */
export function FindYourself({
  t,
  contacts,
  saved,
  snapshotRef,
  onPicked,
}: {
  t: Messages;
  contacts: SupportContactValues;
  saved: SavedSearch | null;
  /** Gives the wizard the current search, to save on a language switch. */
  snapshotRef: Ref<() => SavedSearch>;
  onPicked: (state: Exclude<ExistingPickState, { kind: "missing" }>) => void;
}) {
  const copy = t.existingForm.search;
  const [query, setQuery] = useState(saved?.query ?? "");
  const [tooShort, setTooShort] = useState(false);
  const [outcome, setOutcome] = useState<ExistingSearchOutcome | null>(saved?.outcome ?? null);
  const [error, setError] = useState(false);
  const [pending, startTransition] = useTransition();
  useImperativeHandle(snapshotRef, () => () => ({ query, outcome }));

  function runSearch(event: React.FormEvent) {
    event.preventDefault();
    setError(false);
    if (parseSearchQuery(query).kind === "too_short") {
      setTooShort(true);
      setOutcome(null);
      return;
    }
    setTooShort(false);
    startTransition(async () => {
      try {
        setOutcome(await searchExistingAction(query));
      } catch {
        setError(true);
      }
    });
  }

  function pick(studentId: string) {
    setError(false);
    startTransition(async () => {
      try {
        const state = await pickExistingAction(studentId);
        if (state.kind === "missing") {
          setOutcome({ kind: "results", results: [], more: false });
          return;
        }
        onPicked(state);
      } catch {
        setError(true);
      }
    });
  }

  const notFound = outcome?.kind === "results" && outcome.results.length === 0;

  return (
    <div className="space-y-4" data-testid="find-yourself">
      <form className="space-y-3" onSubmit={runSearch}>
        <Field
          size="student"
          label={copy.label}
          hint={tooShort ? undefined : copy.hint}
          error={tooShort ? copy.tooShort : null}
          errorTestId="search-hint"
        >
          {(field) => (
            <input
              {...field}
              className={studentInputClass}
              type="search"
              name="query"
              autoComplete="off"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setTooShort(false);
              }}
              data-testid="existing-search-input"
            />
          )}
        </Field>
        <FormActions size="student" error={error ? copy.error : null} errorTestId="search-error">
          <button type="submit" className={studentButtonClass("primary")} disabled={pending} data-testid="existing-search-button">
            {pending ? copy.searching : copy.button}
          </button>
        </FormActions>
      </form>

      {outcome?.kind === "limited" && (
        <div className="space-y-3" data-testid="search-limited">
          <Message type="error" size="student" role="alert" testId="search-limited-message">
            {copy.tooMany}
          </Message>
          <SupportContacts contacts={contacts} t={t.support} />
        </div>
      )}

      {notFound && (
        <div className="space-y-3" data-testid="search-not-found">
          <Message type="info" size="student" testId="search-not-found-message">
            {copy.notFound}
          </Message>
          <Link
            href="/register/new"
            className={`inline-flex min-h-11 items-center text-14 font-medium sm:min-h-10 ${studentLinkClass}`}
            data-testid="new-form-link"
          >
            {copy.newFormLink}
          </Link>
          <SupportContacts contacts={contacts} t={t.support} />
        </div>
      )}

      {outcome?.kind === "results" && outcome.results.length > 0 && (
        <div className="space-y-2" data-testid="search-results">
          <p className="text-14 text-muted">{copy.resultsHeading}</p>
          <ul className="space-y-2">
            {outcome.results.map((hit) => (
              <li key={hit.id}>
                <button
                  type="button"
                  className="min-h-11 w-full rounded-md border border-field bg-white px-3 py-2 text-left hover:border-brand disabled:opacity-60"
                  onClick={() => pick(hit.id)}
                  disabled={pending}
                  data-testid="search-result"
                >
                  <span className="block text-15 font-medium text-foreground">{hit.fullName}</span>
                  {hit.email && <span className="block break-all text-13 text-muted">{hit.email}</span>}
                </button>
              </li>
            ))}
          </ul>
          {outcome.more && (
            <Message type="info" size="student" testId="search-refine">
              {copy.refine}
            </Message>
          )}
        </div>
      )}
    </div>
  );
}
