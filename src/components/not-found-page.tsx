import { connection } from "next/server";
import { BrandBar } from "@/components/brand";
import { ethiopic } from "@/components/fonts";
import { SupportContacts } from "@/components/support-contacts";
import { getMessages } from "@/i18n";
import { getSettings } from "@/lib/settings";

const am = getMessages("am");
const en = getMessages("en");

/**
 * Wrong address, student or staff: Amharic and English at once, whatever the
 * language cookie says. College name and contacts box are English only (owner).
 */
export async function NotFoundPage() {
  // Read the contacts on each visit, not once at build time.
  await connection();
  const { supportEmail, supportPhone, supportTelegram } = await getSettings();

  return (
    <div className={`${ethiopic.className} text-base`} data-testid="not-found-page">
      <BrandBar name={en.site.name} parent={en.site.parent} />
      <main className="mx-auto max-w-xl space-y-4 px-4 py-6">
        <div>
          <h1 lang="am" className="text-2xl font-semibold text-brand">
            {am.notFoundPage.heading}
          </h1>
          <p lang="en" className="text-lg font-medium text-brand">
            {en.notFoundPage.heading}
          </p>
        </div>
        <div className="space-y-1 text-15 text-muted">
          <p lang="am">{am.notFoundPage.body}</p>
          <p lang="en">{en.notFoundPage.body}</p>
        </div>
        <div lang="en">
          <SupportContacts contacts={{ supportEmail, supportPhone, supportTelegram }} t={en.support} />
        </div>
      </main>
    </div>
  );
}
