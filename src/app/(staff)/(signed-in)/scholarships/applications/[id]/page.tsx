import { ActionMessages, MessageSlot } from "@/components/action-messages";
import { Message } from "@/components/form-parts";
import { NoAccess } from "@/components/no-access";
import { PageHeader, StatusBadge } from "@/components/page-header";
import { PaymentBadge } from "@/components/payment-badge";
import { StaffLink } from "@/components/staff-link";
import { StudentMessageBox } from "@/components/student-message-box";
import { formatAddis } from "@/lib/catalog-rules";
import { formatFeeAmount } from "@/lib/payment-display-rules";
import { canAccess } from "@/lib/permissions";
import { APPLICATION_STATUS_LABELS, decidedText } from "@/lib/scholarship-review-rules";
import { undoScholarshipOffers } from "@/lib/scholarship-undo";
import { applicationMessage, getApplication } from "@/lib/scholarships";
import { siteAddress } from "@/lib/site-address";
import { requireStaff } from "@/lib/staff-session";
import { contactOrNotOnFile } from "@/lib/student-directory-rules";
import { alreadyToldText } from "@/lib/student-message-rules";
import { UndoScholarship } from "../../../undo-scholarship";
import { ApproveApplication } from "./approve-application";
import { ApplicationBackToReview, DeclineApplication } from "./decline-application";

const STATUS_TONES = { PENDING: "warning", APPROVED: "success", DECLINED: "danger", ARCHIVED: "neutral" } as const;
const RESULT_TONES = { PASSED: "success", FAILED: "danger", UNSET: "neutral" } as const;

const textLink = "font-medium underline decoration-line underline-offset-4 hover:decoration-brand";

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 border-b border-line py-2 last:border-b-0">
      <dt className="text-12 leading-5 text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-brand">{children}</dd>
    </div>
  );
}

export default async function ApplicationPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "scholarshipReview")) return <NoAccess />;
  const { id } = await params;
  const application = await getApplication(staff.id, id);
  if (!application) {
    return <PageHeader title="Application not found" description="The student may have cancelled this registration." />;
  }

  const { student, receipt, scholarship } = application;
  const decided = decidedText(application);
  const fitsTheScreen = !decided && [receipt, scholarship, application.toldDeclined].filter(Boolean).length < 2;
  const message = await applicationMessage(staff.id, id, await siteAddress());
  const undo = application.status === "APPROVED" ? (await undoScholarshipOffers(staff.id, student.id)).get(application.registrationId) : undefined;

  return (
    <ActionMessages>
      <div className="space-y-5" data-testid="application-page">
        <PageHeader title={`Application from ${student.name}`} description={`${application.courseNameEn} · ${application.termLabel}`}>
          <div className="pt-1" data-testid="application-status">
            <StatusBadge tone={STATUS_TONES[application.status]}>{APPLICATION_STATUS_LABELS[application.status]}</StatusBadge>
          </div>
        </PageHeader>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="min-w-0 space-y-6">
            <section aria-labelledby="answers" className="space-y-2">
              <h2 id="answers" className="font-semibold">
                Answers
              </h2>
              <dl className="divide-y divide-line rounded-lg border border-line" data-testid="application-answers">
                {application.answers.map(({ question, answer }) => (
                  <div key={question} className="space-y-1 px-4 py-3">
                    <dt className="text-12 text-muted">{question}</dt>
                    <dd className="max-w-prose whitespace-pre-line break-words text-brand">{answer}</dd>
                  </div>
                ))}
              </dl>
            </section>

            <section aria-labelledby="courses" className="space-y-2">
              <h2 id="courses" className="font-semibold">
                Their courses
              </h2>
              <ul className="divide-y divide-line rounded-lg border border-line" data-testid="application-courses">
                {application.courses.map((course) => (
                  <li key={course.registrationId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-4 py-2.5">
                    <div className="min-w-0 flex-[1_1_14rem]">
                      <p className="break-words font-medium text-brand">{course.courseNameEn}</p>
                      <p className="break-words text-12 text-muted">
                        {course.termLabel}
                        {course.current && " · This application"}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge tone={RESULT_TONES[course.result]}>{course.resultLabel}</StatusBadge>
                      {course.paymentState && <PaymentBadge state={course.paymentState} />}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          {/* Stays beside long answers while the page scrolls. Where it can be taller than the screen it scrolls along, or its buttons would come last. */}
          <div className={`min-w-0 space-y-4 lg:self-start ${fitsTheScreen ? "lg:sticky lg:top-[calc(var(--bar-height)+1rem)]" : ""}`}>
            <dl className="rounded-lg border border-line px-3 py-1" data-testid="application-details">
              <Detail label="Student">
                <StaffLink href={`/students/${student.id}`} className={textLink}>
                  {student.name}
                </StaffLink>
              </Detail>
              <Detail label="Phone">{contactOrNotOnFile(student.phone)}</Detail>
              <Detail label="Email">{contactOrNotOnFile(student.email)}</Detail>
              <Detail label="Term">{application.termLabel}</Detail>
              <Detail label="Course">{application.courseNameEn}</Detail>
              <Detail label="Fee">{formatFeeAmount(application.fee, "en")}</Detail>
              <Detail label="Payment">
                <PaymentBadge state={application.paymentState} />
              </Detail>
              <Detail label="Came in">{formatAddis(application.cameIn)}</Detail>
            </dl>

            {receipt && (
              <Message type="warning" title="This student already sent a receipt" testId="application-receipt">
                <p>
                  {receipt.statusLabel} ·{" "}
                  <StaffLink href={`/payments/receipts/${receipt.id}`} className={textLink}>
                    Open receipt
                  </StaffLink>
                </p>
                {receipt.note && <p>{receipt.note}</p>}
              </Message>
            )}
            {scholarship && (
              <Message type="warning" title="This student already has a scholarship" testId="application-scholarship">
                For {scholarship.courseNameEn}. If you approve, the same scholarship covers this course too.
              </Message>
            )}

            <div className="space-y-2">
              {decided ? (
                <p data-testid="application-decision">{decided}</p>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <ApproveApplication applicationId={application.id} seen={application.seen} />
                  {application.declineText && (
                    <DeclineApplication
                      applicationId={application.id}
                      seen={application.seen}
                      studentName={student.name}
                      course={`${application.courseNameEn} · ${application.termLabel}`}
                      whatHappens={application.declineText}
                    />
                  )}
                </div>
              )}
              {undo && <UndoScholarship offer={undo} studentName={student.name} slot="application" />}
              {application.afterDecline && <p data-testid="application-after">{application.afterDecline}</p>}
              {application.canGoBack && (
                <ApplicationBackToReview
                  applicationId={application.id}
                  seen={application.seen}
                  decidedAt={application.reviewedAt?.toISOString() ?? null}
                />
              )}
              {/* Also once it waits again: whoever decides next may have to tell them it was a mistake. */}
              {application.toldDeclined && (application.canGoBack || !decided) && (
                <Message type="warning" testId="already-told">
                  {alreadyToldText(application.toldDeclined, "application")}
                </Message>
              )}
              <MessageSlot slot="application" testId="application-message" />
            </div>

            {message && (
              <section aria-labelledby="student-message" className="space-y-2">
                <h2 id="student-message" className="font-semibold">
                  Message to the student
                </h2>
                <p className="text-12 text-muted">The site doesn&apos;t send it. Copy it or open it in your email app.</p>
                {/* Starts over when the course or the student's details changed, so nobody sends an old text. */}
                <StudentMessageBox key={message.texts.en.body} message={message} />
              </section>
            )}
          </div>
        </div>
      </div>
    </ActionMessages>
  );
}
