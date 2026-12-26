"use client";

import { useState, useTransition } from "react";
import { FormActions } from "@/components/form-parts";
import { buttonClass } from "@/components/styles";
import type { StudentChangeEntry } from "@/lib/students";
import { loadMoreChangeHistoryAction } from "./actions";

export function ChangeHistoryPanel({
  studentId,
  initialEntries,
  initialHasMore,
}: {
  studentId: string;
  initialEntries: StudentChangeEntry[];
  initialHasMore: boolean;
}) {
  const [entries, setEntries] = useState(initialEntries);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [error, setError] = useState<string | undefined>();
  const [pending, startTransition] = useTransition();

  function showMore() {
    startTransition(async () => {
      const nextPage = page + 1;
      const result = await loadMoreChangeHistoryAction(studentId, nextPage);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setError(undefined);
      setEntries((prev) => [...prev, ...result.entries]);
      setPage(nextPage);
      setHasMore(result.hasMore);
    });
  }

  return (
    <div className="space-y-3" data-testid="change-history">
      {entries.length === 0 ? (
        <p className="text-muted">No staff changes recorded yet.</p>
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line">
          {entries.map((entry) => (
            <li key={entry.id} className="px-3 py-2.5" data-testid="change-history-entry">
              <p className="font-medium text-brand">{entry.summary}</p>
              {entry.detail && <p className="whitespace-pre-line break-words text-foreground">{entry.detail}</p>}
              <p className="text-12 text-muted">
                {entry.staffName} · {entry.whenLabel}
              </p>
            </li>
          ))}
        </ul>
      )}
      {hasMore || error ? (
        <FormActions error={error}>
          {hasMore ? (
            <button
              type="button"
              className={buttonClass("secondary")}
              disabled={pending}
              onClick={showMore}
              data-testid="change-history-more"
            >
              {pending ? "Loading…" : "Show more"}
            </button>
          ) : null}
        </FormActions>
      ) : null}
    </div>
  );
}
