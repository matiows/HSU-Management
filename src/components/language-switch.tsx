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
      className="rounded border border-border px-3 py-1.5 text-sm hover:bg-gray-50"
    >
      {label}
    </a>
  );
}
