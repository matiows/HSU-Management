import { notFound } from "next/navigation";
import { DoneNotice } from "@/components/done-notice";
import { NoAccess } from "@/components/no-access";
import { PageHeader, SettingsSection } from "@/components/page-header";
import {
  STUDENT_FORMS,
  addisInputs,
  adminOpening,
  automaticOpening,
  dayInput,
  formatAddis,
  halfwayClosing,
  whyNotText,
  windowState,
  type StudentForm,
} from "@/lib/catalog-rules";
import { db } from "@/lib/db";
import { canAccess } from "@/lib/permissions";
import { requireStaff } from "@/lib/staff-session";
import { academicYears, termName } from "@/lib/term-rules";
import { getTerm, otherTermLabels } from "@/lib/terms";
import type { TermCourseOption } from "../../term-fields";
import { DeleteTermForm, TermForm, WindowPanel } from "../../term-forms";
import { RegistrationTimes, TermStatus } from "../../term-status";

export default async function TermPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ done?: string }>;
}) {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "termsCourses")) return <NoAccess />;
  const { id } = await params;
  const { done } = await searchParams;
  const term = await getTerm(id);
  if (!term) notFound();

  const now = new Date();
  const openForms = STUDENT_FORMS.filter((form) => windowState(term, form, now).state === "open");
  const automaticText = (form: StudentForm) => {
    const at = automaticOpening(term, form);
    return at && formatAddis(at);
  };
  const registered = term._count.registrations;
  const locked = registered > 0;

  // Courses already in the term (retired ones too) plus active courses that could be added.
  const registrations = new Map(term.termCourses.map((tc) => [tc.courseId, tc._count.registrations]));
  const [allCourses, otherLabels] = await Promise.all([
    db.course.findMany({ orderBy: { sequence: "asc" } }),
    otherTermLabels(term.id),
  ]);
  const options: TermCourseOption[] = allCourses
    .filter((course) => course.active || registrations.has(course.id))
    .map((course) => ({
      id: course.id,
      code: course.code,
      nameEn: course.nameEn,
      active: course.active,
      registrations: registrations.get(course.id) ?? 0,
    }));
  const inTermIds = [...registrations.keys()];

  return (
    <div>
      <PageHeader title={term.label}>
        <div className="flex flex-wrap items-center gap-2 pt-1 text-muted">
          <TermStatus term={term} now={now} />
          <span>
            {registered} registered · Fee {term.fee.toLocaleString("en-US")} birr
          </span>
        </div>
      </PageHeader>
      <DoneNotice message={done === "created" ? "Term created." : undefined} className="pt-4" />

      <SettingsSection
        title="Registration" roomy
        description="Students can register while the term is open. Several terms may be open at once; students then choose."
      >
        <RegistrationTimes term={term} />
        <WindowPanel
          termId={term.id}
          canOpen={openForms.length < STUDENT_FORMS.length}
          canClose={openForms.length > 0}
          hasCourses={term.hasCourses}
          latestClosing={formatAddis(halfwayClosing(term))}
          automaticTimes={{ new: automaticText("new"), existing: automaticText("existing") }}
          whyNotAutomatic={whyNotText(term)}
          initial={{
            automatic: term.opensAutomatically,
            opens: { new: addisInputs(adminOpening(term, "new")), existing: addisInputs(adminOpening(term, "existing")) },
            closes: addisInputs(term.closesAt),
          }}
        />
      </SettingsSection>

      <SettingsSection
        title="Details" roomy
        description={
          locked
            ? "Students have registered, so the year and term are locked. Dates, fee and adding courses still work."
            : "Everything can change until the first student registers."
        }
      >
        <TermForm
          termId={term.id}
          label={term.label}
          pick={{ academicYear: term.academicYear, term: termName(term) }}
          initial={{
            startsOn: dayInput(term.startsOn),
            endsOn: dayInput(term.endsOn),
            fee: String(term.fee),
            courseIds: inTermIds,
          }}
          years={academicYears(now, term.academicYear)}
          existing={otherLabels}
          courses={options}
          locked={locked}
        />
      </SettingsSection>

      <SettingsSection
        title="Delete"
        description={locked ? undefined : "Only possible while nobody has registered in this term."}
      >
        {locked ? (
          <p className="text-muted">This term can&apos;t be deleted: students have registered in it.</p>
        ) : (
          <DeleteTermForm termId={term.id} label={term.label} />
        )}
      </SettingsSection>
    </div>
  );
}
