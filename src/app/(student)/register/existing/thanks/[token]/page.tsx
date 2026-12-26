import type { Metadata } from "next";
import { getLangAndMessages } from "@/i18n/server";
import { getExistingThankYouByToken } from "@/lib/existing-student-edit";
import { getSettings, listActiveBankAccounts } from "@/lib/settings";
import { SECRET_PAGE } from "../../../shared/secret-page";
import { ExistingThanksPanel } from "../existing-thanks-panel";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getLangAndMessages();
  return { title: t.newForm.thanks.title, ...SECRET_PAGE };
}

export default async function ExistingFormThanksPage({ params }: { params: Promise<{ token: string }> }) {
  const { token: raw } = await params;
  const token = decodeURIComponent(raw);
  const { lang, t } = await getLangAndMessages();
  const [view, settings, banks] = await Promise.all([
    getExistingThankYouByToken(token),
    getSettings(),
    listActiveBankAccounts(),
  ]);
  return (
    <ExistingThanksPanel
      lang={lang}
      t={t}
      token={token}
      view={view}
      banks={banks}
      paymentNoteAm={settings.paymentNoteAm}
      paymentNoteEn={settings.paymentNoteEn}
    />
  );
}
