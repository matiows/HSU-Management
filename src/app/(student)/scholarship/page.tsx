import type { Metadata } from "next";
import { FormPlaceholder } from "@/components/form-placeholder";
import { getLangAndMessages } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getLangAndMessages();
  return { title: t.pages.scholarship.title };
}

export default async function ScholarshipPage() {
  const { t } = await getLangAndMessages();
  return <FormPlaceholder title={t.pages.scholarship.title} note={t.forms.notOpenYet} />;
}
