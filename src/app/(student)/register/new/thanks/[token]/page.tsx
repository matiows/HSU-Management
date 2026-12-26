import type { Metadata } from "next";
import { getLangAndMessages } from "@/i18n/server";
import { getThankYouByToken } from "@/lib/new-student";
import { SECRET_PAGE } from "../../../shared/secret-page";
import { ThanksPanel } from "../thanks-panel";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getLangAndMessages();
  return { title: t.newForm.thanks.title, ...SECRET_PAGE };
}

export default async function NewFormThanksPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token: raw } = await params;
  const token = decodeURIComponent(raw);
  const { lang, t } = await getLangAndMessages();
  const view = await getThankYouByToken(token);

  if (view.status === "editable" || view.status === "readonly") {
    return (
      <ThanksPanel
        lang={lang}
        t={t}
        token={view.editToken}
        mode={view.status}
        summary={view.summary}
        termStart={view.termStart}
        statusLines={view.statusLines}
        paymentPath={view.paymentPath}
        contacts={view.contacts}
        eligibleTerms={view.eligibleTerms}
        currentTermId={view.currentTermId}
        termCourseId={view.termCourseId}
      />
    );
  }

  return (
    <ThanksPanel
      lang={lang}
      t={t}
      token={token}
      mode={view.status}
      summary={null}
      termStart={null}
      contacts={view.contacts}
      eligibleTerms={[]}
      currentTermId=""
      termCourseId=""
    />
  );
}
