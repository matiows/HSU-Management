import { NoAccess } from "@/components/no-access";
import { PageHeader } from "@/components/page-header";
import { canAccess } from "@/lib/permissions";
import { requireStaff } from "@/lib/staff-session";
import { newTermDefaults } from "@/lib/terms";
import { NewTermsForm } from "../../new-terms-form";

export default async function NewTermPage() {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "termsCourses")) return <NoAccess />;
  const { fee, courses, taken, years, suggested } = await newTermDefaults();

  return (
    <div className="space-y-5">
      <PageHeader
        title="New term"
        description="Pick the academic year and the term; the Populi label is written for you. Registration opens by itself from the terms' dates; you can change that on the term's own page."
      />
      <div className="max-w-xl">
        <NewTermsForm
          years={years}
          existing={taken}
          suggested={suggested}
          fee={String(fee)}
          courses={courses.map((course) => ({
            id: course.id,
            code: course.code,
            nameEn: course.nameEn,
            active: course.active,
            registrations: 0,
          }))}
        />
      </div>
    </div>
  );
}
