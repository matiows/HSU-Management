import type { Metadata } from "next";
import { FormPlaceholder } from "@/components/form-placeholder";
import { getLangAndMessages } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getLangAndMessages();
  return { title: t.pages.lateSubmission.title };
}

export default async function LateSubmissionPage() {
  const { t } = await getLangAndMessages();
  return <FormPlaceholder title={t.pages.lateSubmission.title} note={t.forms.notOpenYet} />;
}
