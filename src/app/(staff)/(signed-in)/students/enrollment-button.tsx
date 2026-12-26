"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { useShowMessage } from "@/components/action-messages";
import { buttonClass } from "@/components/styles";
import type { PickedStudent } from "@/lib/enrollment-rules";
import { markEnrolledAction, markNotEnrolledAction } from "../enrollment/actions";

/**
 * Course history: marks this course as enrolled on HSU, or takes the mark away. A new mark opens the
 * page at `openHref`, with the message to send; messages show in `slot`.
 */
export function EnrollmentButton({
  registration,
  isMarked,
  courseName,
  slot,
  openHref,
  closedHref,
}: {
  registration: PickedStudent;
  isMarked: boolean;
  courseName: string;
  slot: string;
  openHref: string;
  closedHref: string;
}) {
  const router = useRouter();
  const show = useShowMessage();
  const [pending, startSaving] = useTransition();
  const label = isMarked ? "Mark as not enrolled" : "Mark as enrolled";

  function save() {
    startSaving(async () => {
      const result = await (isMarked ? markNotEnrolledAction : markEnrolledAction)([registration]);
      if ("error" in result) {
        show(slot, result);
        return;
      }
      show(slot, { message: isMarked ? "Marked as not enrolled." : undefined });
      router.replace(isMarked ? closedHref : openHref, { scroll: false });
    });
  }

  return (
    <button
      type="button"
      onClick={save}
      disabled={pending}
      aria-label={`${label}: ${courseName}`}
      className={buttonClass("secondary", "max-md:h-8", "sm")}
    >
      {pending ? "Saving…" : label}
    </button>
  );
}
