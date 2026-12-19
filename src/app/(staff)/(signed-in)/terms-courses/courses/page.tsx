import { ArrowDown, ArrowUp, Lock } from "lucide-react";
import { ActionMessages, MessageSlot } from "@/components/action-messages";
import { NoAccess } from "@/components/no-access";
import { StatusBadge } from "@/components/page-header";
import { listCourses } from "@/lib/courses";
import { canAccess } from "@/lib/permissions";
import { requireStaff } from "@/lib/staff-session";
import { courseActiveAction, moveCourseAction } from "../actions";
import { CourseButton } from "../course-forms";
import { RowAction } from "../row-action";
import { SectionHeader } from "../section-header";

const columns = "md:grid-cols-[1.5rem_9rem_minmax(0,1fr)_minmax(0,1fr)_5rem_12.5rem]";

export default async function CoursesPage() {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "termsCourses")) return <NoAccess />;
  const courses = await listCourses();

  return (
    <ActionMessages>
      <div className="space-y-5">
        <SectionHeader current="courses" actions={<CourseButton />} />

        <p className="text-muted">
          The order decides which course comes next for a student who passed. A retired course can&apos;t be added to
          terms; terms that already have it keep it.
        </p>

        <div className="rounded-lg border border-line">
          <div
            aria-hidden
            className={`hidden gap-4 rounded-t-lg border-b border-line bg-canvas px-4 py-2 text-12 font-medium text-muted md:grid ${columns}`}
          >
            <span>#</span>
            <span>Code</span>
            <span>Amharic name</span>
            <span>English name</span>
            <span>Status</span>
            <span />
          </div>
          <ol className="divide-y divide-line" aria-label="Courses">
            {courses.map((course, index) => (
              <li
                key={course.id}
                data-testid="course-row"
                className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-2.5 ${columns}`}
              >
                <span className="tabular hidden text-muted md:block">{index + 1}</span>
                <span className="flex items-center gap-1.5 font-medium">
                  <span className="tabular text-faint md:hidden">{index + 1}.</span>
                  {course.code}
                  {course.used && (
                    <Lock aria-label="Code locked: students have registered" className="size-3 text-faint" strokeWidth={2} />
                  )}
                </span>
                <span lang="am" className="col-start-1 truncate md:col-start-auto">
                  {course.nameAm}
                </span>
                <span className="col-start-1 truncate text-muted md:col-start-auto md:text-brand">{course.nameEn}</span>
                <span className="col-start-2 row-start-1 justify-self-end md:col-start-auto md:row-start-auto md:justify-self-start">
                  {course.active ? <StatusBadge tone="success">Active</StatusBadge> : <StatusBadge tone="neutral">Retired</StatusBadge>}
                </span>
                <div className="col-span-2 flex items-center gap-1 md:col-span-1 md:justify-end">
                  <RowAction
                    action={moveCourseAction.bind(null, course.id, "up")}
                    slot={course.id}
                    label={`Move ${course.nameEn} up`}
                    disabled={index === 0}
                  >
                    <ArrowUp aria-hidden className="size-3.5" />
                  </RowAction>
                  <RowAction
                    action={moveCourseAction.bind(null, course.id, "down")}
                    slot={course.id}
                    label={`Move ${course.nameEn} down`}
                    disabled={index === courses.length - 1}
                  >
                    <ArrowDown aria-hidden className="size-3.5" />
                  </RowAction>
                  <CourseButton
                    course={{ id: course.id, code: course.code, nameAm: course.nameAm, nameEn: course.nameEn, used: course.used }}
                  />
                  <RowAction
                    action={courseActiveAction.bind(null, course.id, !course.active)}
                    slot={course.id}
                    label={course.active ? `Retire ${course.nameEn}` : `Bring back ${course.nameEn}`}
                    className="inline-flex h-8 w-[5.5rem] items-center justify-center rounded-md border border-line bg-white px-2 text-13 font-medium text-brand hover:bg-canvas disabled:opacity-60 md:h-7"
                  >
                    {course.active ? "Retire" : "Bring back"}
                  </RowAction>
                </div>
                <MessageSlot slot={course.id} className="col-span-full md:justify-self-end" />
              </li>
            ))}
          </ol>
          {courses.length === 0 && <p className="px-4 py-6 text-center text-muted">No courses yet. Add the first one.</p>}
        </div>
      </div>
    </ActionMessages>
  );
}
