import { NoAccess } from "@/components/no-access";
import { SettingsSection } from "@/components/page-header";
import { canAccess } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";
import { requireStaff } from "@/lib/staff-session";
import { SectionHeader } from "../section-header";
import { ContactsForm } from "../settings-forms";

export default async function ContactsPage() {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "termsCourses")) return <NoAccess />;
  const settings = await getSettings();

  return (
    <div>
      <SectionHeader current="contacts" />
      <SettingsSection title="Contacts" description="How students reach the college from the forms.">
        <ContactsForm
          initial={{
            supportEmail: settings.supportEmail ?? "",
            supportPhone: settings.supportPhone ?? "",
            supportTelegram: settings.supportTelegram ?? "",
            lateMediaTelegram: settings.lateMediaTelegram ?? "",
          }}
        />
      </SettingsSection>
    </div>
  );
}
