import { FormPlaceholder } from "@/components/form-placeholder";
import { getLangAndMessages } from "@/i18n/server";

export default async function ExistingStudentRegistrationPage() {
  const { t } = await getLangAndMessages();
  return <FormPlaceholder title={t.pages.registerExisting.title} note={t.forms.notOpenYet} />;
}
