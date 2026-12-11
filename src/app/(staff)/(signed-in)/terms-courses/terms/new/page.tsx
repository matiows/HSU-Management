import { NoAccess } from "@/components/no-access";
import { PageHeader } from "@/components/page-header";
import { canAccess } from "@/lib/permissions";
import { requireStaff } from "@/lib/staff-session";
import { newTermDefaults } from "@/lib/terms";
import { TermForm } from "../../term-forms";

export default async function NewTermPage() {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "termsCourses")) return <NoAccess />;
  const { fee, courses } = await newTermDefaults();

  return (
    <div className="space-y-5">
      <PageHeader
        title="New term"
        description="Paste the term label from Populi. You can open registration or set a schedule after creating it."
      />
      <div className="max-w-xl">
        <TermForm
          initial={{ label: "", startsOn: "", endsOn: "", fee: String(fee) }}
          courses={courses.map((course) => ({
            id: course.id,
            code: course.code,
            nameEn: course.nameEn,
            active: course.active,
            registrations: 0,
          }))}
          initialCourseIds={courses.map((course) => course.id)}
        />
      </div>
    </div>
  );
}
