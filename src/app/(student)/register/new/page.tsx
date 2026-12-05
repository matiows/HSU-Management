import { FormPlaceholder } from "@/components/form-placeholder";
import { getLangAndMessages } from "@/i18n/server";

export default async function NewStudentRegistrationPage() {
  const { t } = await getLangAndMessages();
  return <FormPlaceholder title={t.pages.registerNew.title} note={t.forms.notOpenYet} />;
}
