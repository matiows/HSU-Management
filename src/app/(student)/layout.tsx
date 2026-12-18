import type { Metadata } from "next";
import { Noto_Sans_Ethiopic } from "next/font/google";
import "../globals.css";
import { BrandBar } from "@/components/brand";
import { LanguageSwitch } from "@/components/language-switch";
import { getLangAndMessages } from "@/i18n/server";

const ethiopic = Noto_Sans_Ethiopic({
  subsets: ["ethiopic", "latin"],
  display: "swap",
});

/** Tab title: "{page title} · {college name}", in the page's language. */
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getLangAndMessages();
  return { title: { template: `%s · ${t.site.name}`, default: t.site.name } };
}

export default async function StudentLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const { lang, t } = await getLangAndMessages();

  return (
    <html lang={lang}>
      <body className={`${ethiopic.className} antialiased`}>
        <BrandBar name={t.site.name} parent={t.site.parent}>
          <LanguageSwitch lang={lang} label={t.languageSwitch} />
        </BrandBar>
        <main className="mx-auto max-w-xl px-4 py-6">{children}</main>
      </body>
    </html>
  );
}
