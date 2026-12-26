"use client";

import { useRouter } from "next/navigation";
import { startTransition, useOptimistic } from "react";
import { Dropdown } from "@/components/dropdown";
import { enrollmentHref, type EnrollmentTab } from "@/lib/enrollment-rules";

/** Opens the picked term straight away; the address keeps it. */
export function TermPicker({ tab, termId, terms }: { tab: EnrollmentTab; termId: string; terms: { id: string; label: string }[] }) {
  const router = useRouter();
  // Shows the new choice while the list loads, then follows the address (also on Back).
  const [shown, setShown] = useOptimistic(termId);
  return (
    <div className="max-w-xs">
      <Dropdown
        name="term"
        label="Term"
        options={terms.map(({ id, label }) => ({ value: id, label }))}
        value={shown}
        onChange={(term) =>
          startTransition(() => {
            setShown(term);
            router.push(enrollmentHref(tab, { term }), { scroll: false });
          })
        }
      />
    </div>
  );
}
