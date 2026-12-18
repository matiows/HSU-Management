"use client";

import { useState } from "react";
import { studentLinkClass } from "@/components/styles";
import { SupportContacts, type SupportContactValues } from "@/components/support-contacts";
import { fillText, type Lang, type Messages } from "@/i18n";
import type { ExistingPickState } from "@/lib/existing-student";
import type { WizardBank } from "../shared/payment-parts";
import { useTopOnChange } from "../shared/form-errors";
import { ExistingSteps } from "./existing-steps";
import { FindYourself } from "./find-yourself";

type Picked = Exclude<ExistingPickState, { kind: "missing" }>;

export function ExistingFormWizard({
  lang,
  t,
  contacts,
  banks,
  paymentNoteAm,
  paymentNoteEn,
}: {
  lang: Lang;
  t: Messages;
  contacts: SupportContactValues;
  banks: WizardBank[];
  paymentNoteAm: string | null;
  paymentNoteEn: string | null;
}) {
  const [picked, setPicked] = useState<Picked | null>(null);
  const copy = t.existingForm;
  useTopOnChange(picked ? `${picked.student.id}:${picked.kind}` : null);

  return (
    <section className="space-y-5" data-testid="existing-form-wizard">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold text-brand">{t.pages.registerExisting.title}</h1>
      </header>

      {!picked && <FindYourself t={t} contacts={contacts} onPicked={setPicked} />}

      {picked && (
        <div className="space-y-4">
          <div className="space-y-1 rounded-md border border-line bg-canvas p-3" data-testid="registering-as">
            <p className="break-words text-14 font-medium text-foreground">
              {fillText(copy.picked.registeringAs, {
                name: picked.student.fullName,
                email: picked.student.email ?? "—",
              })}
            </p>
            <button
              type="button"
              className={`inline-flex min-h-11 items-center text-14 font-medium sm:min-h-10 ${studentLinkClass}`}
              onClick={() => setPicked(null)}
              data-testid="search-again"
            >
              {copy.picked.searchAgain}
            </button>
            <p className="text-13 text-muted" data-testid="contact-to-change">
              {copy.picked.contactToChange}
            </p>
            {picked.kind === "ok" && <SupportContacts contacts={contacts} t={t.support} />}
          </div>

          {picked.kind === "blocked" ? (
            <div className="space-y-3" data-testid={`block-${picked.reason.toLowerCase().replace(/_/g, "-")}`}>
              <p className="text-14 text-foreground" data-testid="block-message">
                {blockMessage(picked, lang, copy.blocks)}
              </p>
              <SupportContacts contacts={contacts} t={t.support} />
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
              onRefreshed={(fresh) => setPicked(fresh.kind === "missing" ? null : fresh)}
            />
          )}
        </div>
      )}
    </section>
  );
}

function blockMessage(
  picked: Extract<Picked, { kind: "blocked" }>,
  lang: Lang,
  copy: Messages["existingForm"]["blocks"],
): string {
  switch (picked.reason) {
    case "FINISHED":
      return copy.finished;
    case "ALREADY_REGISTERED":
      return fillText(copy.alreadyRegistered, {
        course: picked.courses.map((c) => (lang === "am" ? c.nameAm : c.nameEn)).join(", "),
      });
    default:
      return copy.closed;
  }
}
