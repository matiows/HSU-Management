import { ActionMessages } from "@/components/action-messages";
import { Message } from "@/components/form-parts";
import { NoAccess } from "@/components/no-access";
import { SettingsSection, TabbedHeader } from "@/components/page-header";
import { Pager } from "@/components/pager";
import { StaffLink } from "@/components/staff-link";
import { StudentMessageBox } from "@/components/student-message-box";
import { countWaiting, enrollmentMessage, enrollmentView, listEnrolled, listWaiting } from "@/lib/enrollment";
import { enrollmentHref, type EnrollmentTab } from "@/lib/enrollment-rules";
import { canAccess, canMarkEnrolled } from "@/lib/permissions";
import { requireStaff } from "@/lib/staff-session";
import { asPage } from "@/lib/student-directory-rules";
import { ArriveHere } from "../students/arrive-here";
import { EnrolledList, WaitingList } from "./enrollment-lists";
import { TermPicker } from "./term-picker";

/** `term`: the picked one; without it the term the page opens on. `message`: whose message is open. */
export type EnrollmentSearch = Promise<Record<string, string | string[] | undefined>>;

/** "HSU enrollment": both tabs, one term at a time. */
export async function EnrollmentPage({ tab, searchParams }: { tab: EnrollmentTab; searchParams: EnrollmentSearch }) {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "hsuEnrollment")) return <NoAccess />;
  const canMark = canMarkEnrolled(staff.role);
  const params = await searchParams;
  const one = (key: string) => [params[key]].flat()[0];

  const { terms, term, waitingBefore } = await enrollmentView(one("term"));
  // Only what was picked: without it the page keeps following the date.
  const picked = term && one("term") === term.id ? term.id : undefined;
  const page = asPage(one("page"));
  const [waiting, message] = await Promise.all([
    term ? countWaiting(term.id) : 0,
    canMark && one("message") ? enrollmentMessage(staff.id, one("message")!) : null,
  ]);
  const address = { term: picked, page };

  return (
    <div className="space-y-5" data-testid="enrollment-page">
      <TabbedHeader
        title="HSU enrollment"
        description={
          canMark
            ? "Enroll each student on HSU yourself, paid or not, then tick them off here. The site changes nothing on HSU."
            : "Who is enrolled on HSU and who still has to be. A Teacher or Admin enrolls them there and ticks them off here."
        }
        tabs={[
          { key: "waiting", label: "Not enrolled", href: enrollmentHref("waiting", { term: picked }), count: waiting },
          { key: "enrolled", label: "Enrolled", href: enrollmentHref("enrolled", { term: picked }) },
        ]}
        current={tab}
      />

      {tab === "waiting" && message ? (
        // Starts over with every student.
        <ArriveHere key={message.about.registrationId + message.texts.en.body}>
          <div className="-mt-5" data-testid="enrolled-message">
            <SettingsSection
              roomy
              title="Tell the student"
              description={`${message.studentName} is marked as enrolled. The site doesn't send anything itself: copy this message or open it in your email app, and send it to the student.`}
            >
              <StudentMessageBox message={message} />
            </SettingsSection>
          </div>
        </ArriveHere>
      ) : null}

      {waitingBefore ? (
        <Message type="warning" testId="waiting-before">
          <StaffLink
            href={enrollmentHref("waiting", { term: waitingBefore.termId })}
            className="font-medium text-brand underline underline-offset-2 hover:decoration-2 max-md:-my-1.5 max-md:block max-md:py-1.5"
          >
            {waitingBefore.text}
          </StaffLink>
        </Message>
      ) : null}

      {!term ? (
        <p className="text-muted">There are no terms yet. An Admin adds them in Terms and courses.</p>
      ) : (
        <>
          <TermPicker tab={tab} termId={term.id} terms={terms} />
          {/* Starts over per term and page, so nobody stays ticked out of sight. */}
          <ActionMessages key={`${term.id}-${page}`}>
            {tab === "waiting" ? (
              <Waiting termId={term.id} address={address} canMark={canMark} />
            ) : (
              <Enrolled termId={term.id} address={address} canMark={canMark} open={message} />
            )}
          </ActionMessages>
        </>
      )}
    </div>
  );
}

type ListProps = { termId: string; address: { term?: string; page: number }; canMark: boolean };

async function Waiting({ termId, address, canMark }: ListProps) {
  const list = await listWaiting(termId, address.page);
  return (
    <div className="space-y-5">
      <WaitingList rows={list.rows} address={address} canMark={canMark} />
      <Pager list={list} href={(page) => enrollmentHref("waiting", { ...address, page })} />
    </div>
  );
}

async function Enrolled({
  termId,
  address,
  canMark,
  open,
}: ListProps & { open: Awaited<ReturnType<typeof enrollmentMessage>> }) {
  const list = await listEnrolled(termId, address.page);
  return (
    <div className="space-y-5">
      <EnrolledList rows={list.rows} address={address} canMark={canMark} open={open} />
      <Pager list={list} href={(page) => enrollmentHref("enrolled", { ...address, page })} />
    </div>
  );
}
