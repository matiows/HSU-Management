import { getLangAndMessages } from "@/i18n/server";
import { getSettings, listActiveBankAccounts } from "@/lib/settings";
import { ExistingFormWizard } from "./existing-form-wizard";

export default async function ExistingStudentRegistrationPage() {
  const { lang, t } = await getLangAndMessages();
  const [settings, banks] = await Promise.all([getSettings(), listActiveBankAccounts()]);
  const contacts = {
    supportEmail: settings.supportEmail,
    supportPhone: settings.supportPhone,
    supportTelegram: settings.supportTelegram,
  };
  return (
    <ExistingFormWizard
      lang={lang}
      t={t}
      contacts={contacts}
      banks={banks}
      paymentNoteAm={settings.paymentNoteAm}
      paymentNoteEn={settings.paymentNoteEn}
    />
  );
}
