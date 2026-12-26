import { StatusBadge } from "@/components/page-header";
import {
  STUDENT_FORMS,
  describeClosing,
  describeOpening,
  describeRegistration,
  isClosed,
  isOpen,
  type StudentForm,
  type TermWindow,
} from "@/lib/catalog-rules";

/** Whether a term is open, for whom and until when. Long texts break onto more lines. */
export function TermStatus({ term, now }: { term: TermWindow; now: Date }) {
  const tone = isOpen(term, now) ? "success" : isClosed(term, now) ? "neutral" : "warning";
  return (
    <span data-testid="term-status">
      <StatusBadge tone={tone} wrap>
        {describeRegistration(term, now)}
      </StatusBadge>
    </span>
  );
}

const OPENS: Record<StudentForm, string> = { new: "Opens for new students", existing: "Opens for existing students" };

/** The saved opening time of each form and the closing time, each with who or what decided it. */
export function RegistrationTimes({ term }: { term: TermWindow }) {
  const rows = [
    ...STUDENT_FORMS.map((form) => ({ id: form as string, name: OPENS[form], ...describeOpening(term, form) })),
    { id: "closes", name: "Closes for both", ...describeClosing(term) },
  ];
  return (
    <dl className="mb-4 divide-y divide-line rounded-md border border-line">
      {rows.map(({ id, name, time, how }) => (
        <div key={id} data-testid={`registration-times-${id}`} className="flex flex-wrap items-baseline justify-between gap-x-4 px-3 py-2">
          <dt className="text-12 text-muted">{name}</dt>
          <dd className="sm:text-right">
            <span className="tabular font-medium">{time}</span>
            <span className="block text-12 text-muted">{how}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}
