import { otherLang, type Lang } from "@/i18n";

// A plain link (not next/link) so the request always passes through the
// middleware that stores the choice.
export function LanguageSwitch({ lang, label }: { lang: Lang; label: string }) {
  const target = otherLang(lang);
  return (
    <a
      href={`?lang=${target}`}
      lang={target}
      data-testid="language-switch"
      className="inline-flex min-h-11 items-center rounded border border-white/40 px-3 text-14 sm:min-h-10 text-brand-foreground hover:border-gold hover:text-gold"
    >
      {label}
    </a>
  );
}
