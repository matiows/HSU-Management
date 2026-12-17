import { NoAccess } from "@/components/no-access";
import { PageHeader } from "@/components/page-header";
import { db } from "@/lib/db";
import { canAccess } from "@/lib/permissions";
import { requireStaff } from "@/lib/staff-session";
import { formatStudentName } from "@/lib/student-directory-rules";

/** Stub until ticket 02 wires the full student page. */
export default async function StudentStubPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "studentDirectory")) return <NoAccess />;

  const { id } = await params;
  const student = await db.student.findUnique({ where: { id } });

  if (!student) {
    return (
      <div className="space-y-5">
        <PageHeader title="Student not found" description="That student is not in the directory." />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title={formatStudentName(student)}
        description="Full profile and course history come in the next ticket."
      />
    </div>
  );
}
