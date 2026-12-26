import type { Metadata } from "next";
import { Message } from "@/components/form-parts";
import { SupportContacts } from "@/components/support-contacts";
import { getLangAndMessages } from "@/i18n/server";
import { closedText } from "@/lib/closed-message";
import { getNewFormEligibility } from "@/lib/new-student";
import { getSettings, listActiveBankAccounts } from "@/lib/settings";
import { NewFormWizard } from "./new-form-wizard";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getLangAndMessages();
  return { title: t.pages.registerNew.title };
}

export default async function NewStudentRegistrationPage() {
  const { lang, t } = await getLangAndMessages();
  const settings = await getSettings();
  const contacts = {
    supportEmail: settings.supportEmail,
    supportPhone: settings.supportPhone,
    supportTelegram: settings.supportTelegram,
  };

  const [{ starter, eligibleTerms, nextOpening }, banks] = await Promise.all([
    getNewFormEligibility(),
    listActiveBankAccounts(),
  ]);

  if (!starter || eligibleTerms.length === 0) {
    return (
      <section className="space-y-4" data-testid="new-form-closed">
        <h1 className="text-2xl font-semibold text-brand">{t.pages.registerNew.title}</h1>
        <Message type="info" size="student" testId="new-form-closed-message">
          {closedText(t.newForm.closed.body, nextOpening, t)}
        </Message>
        <SupportContacts contacts={contacts} t={t.support} />
      </section>
    );
  }

  return (
    <NewFormWizard
      lang={lang}
      t={t}
      course={{ id: starter.id, nameAm: starter.nameAm, nameEn: starter.nameEn }}
      terms={eligibleTerms.map(({ id, label, fee, startsOn, started }) => ({ id, label, fee, startsOn, started }))}
      contacts={contacts}
      banks={banks}
      paymentNoteAm={settings.paymentNoteAm}
      paymentNoteEn={settings.paymentNoteEn}
    />
  );
}
