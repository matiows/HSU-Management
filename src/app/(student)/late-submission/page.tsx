import { FormPlaceholder } from "@/components/form-placeholder";
import { getLangAndMessages } from "@/i18n/server";

export default async function LateSubmissionPage() {
  const { t } = await getLangAndMessages();
  return <FormPlaceholder title={t.pages.lateSubmission.title} note={t.forms.notOpenYet} />;
}
