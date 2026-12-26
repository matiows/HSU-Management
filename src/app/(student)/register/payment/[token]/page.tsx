import type { Metadata } from "next";
import { getLangAndMessages } from "@/i18n/server";
import { getPaymentPage } from "@/lib/payment-page";
import { getSettings, listActiveBankAccounts } from "@/lib/settings";
import { SECRET_PAGE } from "../../shared/secret-page";
import { PaymentPanel } from "../payment-panel";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getLangAndMessages();
  return { title: t.paymentPage.title, ...SECRET_PAGE };
}

export default async function PaymentPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { lang, t } = await getLangAndMessages();
  const [view, settings, banks] = await Promise.all([getPaymentPage(token), getSettings(), listActiveBankAccounts()]);
  return (
    <PaymentPanel
      lang={lang}
      t={t}
      token={token}
      view={view}
      banks={banks}
      paymentNote={lang === "am" ? settings.paymentNoteAm : settings.paymentNoteEn}
    />
  );
}
