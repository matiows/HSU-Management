import { randomUUID } from "node:crypto";
import { ChevronRight } from "lucide-react";
import { Message } from "@/components/form-parts";
import { FreshOnReturn } from "@/components/fresh-on-return";
import { PageHeader } from "@/components/page-header";
import { StaffLink } from "@/components/staff-link";
import { homeNumbers, type HomeNumbers } from "@/lib/home";
import { HOME_COUNTING_FAILED, lineSentence, NOTHING_WAITS } from "@/lib/home-rules";
import { ROLE_LABELS } from "@/lib/permissions";
import { requireStaff } from "@/lib/staff-session";

export default async function StaffHomePage() {
  const staff = await requireStaff();
  // Home opens also when the numbers can't be counted. Nothing in there redirects.
  const numbers = await homeNumbers(staff.role).catch((error: { name?: string; code?: string }) => {
    console.error("Home: the numbers couldn't be counted.", error.name, error.code);
    return null;
  });

  return (
    <div className="space-y-6" data-testid="home-page">
      <FreshOnReturn copy={randomUUID()} />
      <PageHeader
        title={`Welcome, ${staff.name.split(" ")[0]}`}
        description={`You're signed in as ${ROLE_LABELS[staff.role]}.`}
      />
      {numbers ? (
        <Numbers numbers={numbers} />
      ) : (
        <Message type="warning" testId="home-failed">
          {HOME_COUNTING_FAILED}
        </Message>
      )}
    </div>
  );
}

function Numbers({ numbers: { terms, waiting } }: { numbers: HomeNumbers }) {
  return (
    <>
      <section aria-labelledby="registered" className="space-y-2" data-testid="home-registered">
        <h2 id="registered" className="font-semibold">
          Registered
        </h2>
        {terms.length > 0 ? (
          <Lines>
            {terms.map(({ name, day, count, href }) => (
              <Line key={href} href={href} says={`${count} registered in ${name}, ${day[0].toLowerCase()}${day.slice(1)}`} count={count} text={name} note={day} />
            ))}
          </Lines>
        ) : (
          <p className="text-muted">There are no terms yet.</p>
        )}
      </section>

      <section aria-labelledby="waiting" className="space-y-2" data-testid="home-waiting">
        <h2 id="waiting" className="font-semibold">
          Waiting
        </h2>
        {waiting.length > 0 ? (
          <Lines>
            {waiting.map((line) => (
              <Line key={line.href} {...line} says={lineSentence(line)} />
            ))}
          </Lines>
        ) : (
          <p className="text-muted">{NOTHING_WAITS}</p>
        )}
      </section>
    </>
  );
}

function Lines({ children }: { children: React.ReactNode }) {
  return <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">{children}</ul>;
}

/** The number, what it is, and since when: next to it on a computer, under it on a phone. `says`: all of it as one sentence. */
function Line({ href, says, count, text, note }: { href: string; says: string; count: number; text: string; note: string | null }) {
  return (
    <li>
      <StaffLink
        href={href}
        aria-label={says}
        className="group grid grid-cols-[2rem_minmax(0,1fr)] items-baseline gap-x-3 px-4 py-2.5 transition-colors hover:bg-canvas md:grid-cols-[2rem_minmax(0,1fr)_auto_0.875rem]"
      >
        <span className="tabular text-right text-15 font-semibold" data-testid="line-count">
          {count}
        </span>
        <span className="min-w-0 break-words" data-testid="line-text">
          {text}
        </span>
        {note && (
          <span className="text-12 text-muted max-md:col-start-2" data-testid="line-note">
            {note}
          </span>
        )}
        <ChevronRight aria-hidden className="hidden size-3.5 self-center text-faint group-hover:text-brand md:col-start-4 md:block" />
      </StaffLink>
    </li>
  );
}
