import { getLangAndMessages } from "@/i18n/server";

/** Stub thank-you until ticket 04 fills in summary, edit, and cancel. */
export default async function NewFormThanksStubPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const { t } = await getLangAndMessages();

  return (
    <section className="space-y-3" data-testid="new-form-thanks">
      <h1 className="text-2xl font-semibold text-brand">{t.newForm.thanks.title}</h1>
      <p className="text-muted">{t.newForm.thanks.stub}</p>
      <p className="sr-only" data-testid="thanks-token">
        {token}
      </p>
    </section>
  );
}
