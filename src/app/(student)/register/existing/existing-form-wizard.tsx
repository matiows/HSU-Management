"use client";

import { useState } from "react";
import { SupportContacts, type SupportContactValues } from "@/components/support-contacts";
import { buttonClass } from "@/components/styles";
import { fillText, type Lang, type Messages } from "@/i18n";
import type { ExistingPickState } from "@/lib/existing-student";
import { FindYourself } from "./find-yourself";

type Picked = Exclude<ExistingPickState, { kind: "missing" }>;

export function ExistingFormWizard({
  lang,
  t,
  contacts,
}: {
  lang: Lang;
  t: Messages;
  contacts: SupportContactValues;
}) {
  const [picked, setPicked] = useState<Picked | null>(null);
  const copy = t.existingForm;

  return (
    <section className="space-y-5" data-testid="existing-form-wizard">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold text-brand">{t.pages.registerExisting.title}</h1>
      </header>

      {!picked && <FindYourself t={t} contacts={contacts} onPicked={setPicked} />}

      {picked && (
        <div className="space-y-4">
          <div className="space-y-1 rounded-md border border-line bg-canvas p-3" data-testid="registering-as">
            <p className="break-words text-13 font-medium text-foreground">
              {fillText(copy.picked.registeringAs, {
                name: picked.student.fullName,
                email: picked.student.email ?? "—",
              })}
            </p>
            <button
              type="button"
              className="text-12 font-medium text-brand underline-offset-2 hover:underline"
              onClick={() => setPicked(null)}
              data-testid="search-again"
            >
              {copy.picked.searchAgain}
            </button>
          </div>

          {picked.kind === "blocked" ? (
            <div className="space-y-3" data-testid={`block-${picked.reason.toLowerCase().replace(/_/g, "-")}`}>
              <p className="text-13 text-foreground" data-testid="block-message">
                {blockMessage(picked, lang, copy.blocks)}
              </p>
              <SupportContacts contacts={contacts} t={t.support} />
            </div>
          ) : (
            <div className="space-y-3" data-testid="existing-ok">
              <button type="button" className={buttonClass("primary")} data-testid="continue-picked">
                {t.newForm.actions.continue}
              </button>
            </div>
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
