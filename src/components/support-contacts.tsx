import { studentLinkClass } from "@/components/styles";
import type { Messages } from "@/i18n";

export type SupportContactValues = {
  supportEmail: string | null;
  supportPhone: string | null;
  supportTelegram: string | null;
};

export function SupportContacts({
  contacts,
  t,
}: {
  contacts: SupportContactValues;
  t: Messages["support"];
}) {
  const rows = [
    contacts.supportEmail ? { label: t.email, value: contacts.supportEmail, href: `mailto:${contacts.supportEmail}` } : null,
    contacts.supportPhone ? { label: t.phone, value: contacts.supportPhone, href: `tel:${contacts.supportPhone}` } : null,
    contacts.supportTelegram
      ? {
          label: t.telegram,
          value: `@${contacts.supportTelegram.replace(/^@/, "")}`,
          href: `https://t.me/${contacts.supportTelegram.replace(/^@/, "")}`,
        }
      : null,
  ].filter((row): row is NonNullable<typeof row> => Boolean(row));

  if (rows.length === 0) return null;

  return (
    <div className="space-y-2 rounded-md border border-line bg-canvas p-3" data-testid="support-contacts">
      <p className="text-14 font-medium text-brand">{t.heading}</p>
      <ul className="space-y-1 text-14 text-muted">
        {rows.map((row) => (
          <li key={row.label}>
            <span className="text-faint">{row.label}: </span>
            <a href={row.href} className={studentLinkClass}>
              {row.value}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
