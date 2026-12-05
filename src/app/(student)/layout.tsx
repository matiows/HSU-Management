import type { Metadata } from "next";
import { Noto_Sans_Ethiopic } from "next/font/google";
import "../globals.css";
import { BrandMark } from "@/components/brand";
import { LanguageSwitch } from "@/components/language-switch";
import { getLangAndMessages } from "@/i18n/server";

const ethiopic = Noto_Sans_Ethiopic({
  subsets: ["ethiopic", "latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "HSU",
};

export default async function StudentLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const { lang, t } = await getLangAndMessages();

  return (
    <html lang={lang}>
      <body className={`${ethiopic.className} antialiased`}>
        <header className="border-b border-border">
          <div className="mx-auto flex max-w-xl items-center justify-between px-4 py-3">
            <BrandMark name={t.site.name} />
            <LanguageSwitch lang={lang} label={t.languageSwitch} />
          </div>
        </header>
        <main className="mx-auto max-w-xl px-4 py-6">{children}</main>
      </body>
    </html>
  );
}
