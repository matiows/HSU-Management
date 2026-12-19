import Link from "next/link";
import { SupportContacts, type SupportContactValues } from "@/components/support-contacts";
import { studentLinkClass } from "@/components/styles";
import type { Messages } from "@/i18n";

// Pieces shared by the New and Existing thank-you pages.

/** The highlighted block that says where the registration stands. */
export function ThanksStatusBlock({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="space-y-1 rounded-md border border-gold bg-[#fffbea] px-3 py-2 text-15 font-medium text-brand"
      data-testid="thanks-status-block"
    >
      {children}
    </div>
  );
}

/** After cancelling: the cancelled line as the heading, a link back to the same form, contacts. */
export function CancelledPage({
  t,
  form,
  contacts,
  testId,
}: {
  t: Messages;
  form: "new" | "existing";
  contacts: SupportContactValues;
  testId: string;
}) {
  const back =
    form === "new"
      ? { href: "/register/new", label: t.existingForm.search.newFormLink }
      : { href: "/register/existing", label: t.newForm.duplicate.existingLink };
  return (
    <section className="space-y-4" data-testid={testId}>
      <h1 className="text-2xl font-semibold text-brand" data-testid="thanks-cancelled">
        {t.newForm.thanks.cancelled}
      </h1>
      <Link
        href={back.href}
        className={`inline-flex min-h-11 items-center text-15 font-medium sm:min-h-10 ${studentLinkClass}`}
        data-testid="back-to-form"
      >
        {back.label}
      </Link>
      <SupportContacts contacts={contacts} t={t.support} />
    </section>
  );
}
