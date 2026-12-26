import { StatusBadge } from "@/components/page-header";
import {
  STUDENT_FORMS,
  describeClosing,
  describeOpening,
  describeRegistration,
  describeRegistrationShort,
  isClosed,
  isOpen,
  type StudentForm,
  type TermWindow,
} from "@/lib/catalog-rules";

/** Whether a term is open, for whom and until when. Long texts break onto more lines. */
export function TermStatus({ term, now }: { term: TermWindow; now: Date }) {
  return (
    <span data-testid="term-status">
      <StatusBadge tone={toneOf(term, now)} wrap>
        {describeRegistration(term, now)}
      </StatusBadge>
    </span>
  );
}

/** The same for the list of terms: who can register, or the opening dates. Breaks only between the two forms. */
export function TermListStatus({ term, now }: { term: TermWindow; now: Date }) {
  const [first, second] = describeRegistrationShort(term, now).split(" · ");
  return (
    <span data-testid="term-status">
      <StatusBadge tone={toneOf(term, now)} wrap>
        <span className="tabular">
          <span className="whitespace-nowrap">{second ? `${first} ·` : first}</span>
          {second && " "}
          {second && <span className="whitespace-nowrap">{second}</span>}
        </span>
      </StatusBadge>
    </span>
  );
}

function toneOf(term: TermWindow, now: Date) {
  if (isOpen(term, now)) return "success";
  return isClosed(term, now) ? "neutral" : "warning";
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
