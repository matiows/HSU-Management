import type { TermWindow } from "@/lib/catalog-rules";

/** A term with courses that nobody opened and that doesn't open by itself; add dates and what the test is about. */
export const CLOSED: Omit<TermWindow, "startsOn" | "endsOn"> = {
  opensAt: null,
  newOpensAt: null,
  existingOpensAt: null,
  closesAt: null,
  opensAutomatically: false,
  previous: null,
  hasCourses: true,
};
