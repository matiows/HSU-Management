"use client";

import { useTransition } from "react";
import { useShowMessage } from "@/components/action-messages";
import { buttonClass } from "@/components/styles";
import type { ApplicationSeen } from "@/lib/scholarship-review-rules";
import { approveApplicationAction } from "../../actions";

/** One click, as for a receipt. The button goes with the decision, so the result shows in the "application" slot. */
export function ApproveApplication({ applicationId, seen }: { applicationId: string; seen: ApplicationSeen }) {
  const show = useShowMessage();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => startTransition(async () => show("application", await approveApplicationAction(applicationId, seen)))}
      className={buttonClass("primary")}
    >
      {pending ? "Approving…" : "Approve"}
    </button>
  );
}
