"use client";

import { useRef, useState } from "react";
import { Message } from "@/components/form-parts";
import { studentLinkClass } from "@/components/styles";
import { SupportContacts, type SupportContactValues } from "@/components/support-contacts";
import { fillText, type Lang, type Messages } from "@/i18n";
import { closedText } from "@/lib/closed-message";
import type { ExistingPickState } from "@/lib/existing-student";
import type { WizardBank } from "../shared/payment-parts";
import { useTopOnChange } from "../shared/form-errors";
import { clearSavedForm, useSavedForm, useSaveOnLanguageSwitch } from "../shared/saved-form";
import { ExistingSteps, type SavedSteps } from "./existing-steps";
import { FindYourself, type SavedSearch } from "./find-yourself";

type Picked = Exclude<ExistingPickState, { kind: "missing" }>;

type WizardProps = {
  lang: Lang;
  t: Messages;
  contacts: SupportContactValues;
  banks: WizardBank[];
  paymentNoteAm: string | null;
  paymentNoteEn: string | null;
};

/** What a language switch keeps: the search, or the picked student and their answers. */
type SavedExistingForm = { picked: Picked | null; search: SavedSearch | null; steps: SavedSteps | null };

export function ExistingFormWizard(props: WizardProps) {
  const saved = useSavedForm<SavedExistingForm>("existing");
  return <Wizard key={saved ? "restored" : "empty"} {...props} saved={saved} />;
}

function Wizard({
  lang,
  t,
  contacts,
  banks,
  paymentNoteAm,
  paymentNoteEn,
  saved,
}: WizardProps & { saved: SavedExistingForm | null }) {
  const [picked, setPicked] = useState<Picked | null>(saved?.picked ?? null);
  /** Used by the part on screen after a switch; dropped as soon as the student moves on from it. */
  const [restored, setRestored] = useState(saved);
  const searchSnapshot = useRef<() => SavedSearch>(null);
  const stepsSnapshot = useRef<() => SavedSteps | null>(null);
  const copy = t.existingForm;
  useTopOnChange(picked ? `${picked.student.id}:${picked.kind}` : null);

  useSaveOnLanguageSwitch<SavedExistingForm>("existing", () => {
    if (!picked) return { picked, search: searchSnapshot.current?.() ?? null, steps: null };
    if (picked.kind === "blocked") return { picked, search: null, steps: null };
    const steps = stepsSnapshot.current?.();
    return steps ? { picked, search: null, steps } : null;
  });

  function changePicked(next: Picked | null) {
    setRestored(null);
    setPicked(next);
  }

  return (
    <section className="space-y-5" data-testid="existing-form-wizard">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold text-brand">{t.pages.registerExisting.title}</h1>
      </header>

      {!picked && (
        <FindYourself
          t={t}
          contacts={contacts}
          saved={restored?.search ?? null}
          snapshotRef={searchSnapshot}
          onPicked={changePicked}
        />
      )}

      {picked && (
        <div className="space-y-4">
          <div className="space-y-1 rounded-md border border-line bg-canvas p-3" data-testid="registering-as">
            <p className="break-words text-14 font-medium text-foreground">
              {fillText(copy.picked.registeringAs, {
                student: [picked.student.fullName, picked.student.email?.trim()].filter(Boolean).join(" · "),
              })}
            </p>
            <button
              type="button"
              className={`inline-flex min-h-11 items-center text-14 font-medium sm:min-h-10 ${studentLinkClass}`}
              onClick={() => {
                clearSavedForm("existing");
                changePicked(null);
              }}
              data-testid="search-again"
            >
              {copy.picked.searchAgain}
            </button>
            <p className="text-13 text-muted" data-testid="contact-to-change">
              {copy.picked.contactToChange}
            </p>
          </div>

          {picked.kind === "blocked" ? (
            <div data-testid={`block-${picked.reason.toLowerCase().replace(/_/g, "-")}`}>
              <Message type="info" size="student" testId="block-message">
                {blockMessage(picked, lang, t)}
              </Message>
            </div>
          ) : (
            <ExistingSteps
              key={picked.student.id}
              lang={lang}
              t={t}
              state={picked}
              banks={banks}
              paymentNoteAm={paymentNoteAm}
              paymentNoteEn={paymentNoteEn}
              saved={restored?.steps ?? null}
              snapshotRef={stepsSnapshot}
              onRefreshed={(fresh) => changePicked(fresh.kind === "missing" ? null : fresh)}
            />
          )}

          <SupportContacts contacts={contacts} t={t.support} />
        </div>
      )}
    </section>
  );
}

function blockMessage(
  picked: Extract<Picked, { kind: "blocked" }>,
  lang: Lang,
  t: Messages,
): string {
  const copy = t.existingForm.blocks;
  const course = picked.courses.map((c) => (lang === "am" ? c.nameAm : c.nameEn)).join(", ");
  switch (picked.reason) {
    case "FINISHED":
      return copy.finished;
    case "ALREADY_REGISTERED":
      return fillText(copy.alreadyRegistered, { course });
    case "REGISTERED_AHEAD":
      return fillText(copy.registeredAhead, { term: picked.registeredTerm ?? "", course });
    default:
      return closedText(copy.closed, picked.nextOpening, t);
  }
}
