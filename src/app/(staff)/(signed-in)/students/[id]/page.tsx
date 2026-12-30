import { ActionMessages, MessageSlot } from "@/components/action-messages";
import { TriangleAlert } from "lucide-react";
import { BringOnScreen, Message } from "@/components/form-parts";
import { NoAccess } from "@/components/no-access";
import { PageHeader, SettingsSection, StatusBadge } from "@/components/page-header";
import { PaymentBadge } from "@/components/payment-badge";
import { StaffLink } from "@/components/staff-link";
import { StudentMessageBox } from "@/components/student-message-box";
import { courseChangeOffers } from "@/lib/course-change";
import { enrollmentMessage } from "@/lib/enrollment";
import {
  canAccess,
  canCancelRegistration,
  canDeleteStudent,
  canEditStudentProfile,
  canMarkEnrolled,
  canResolveScholarshipClaim,
} from "@/lib/permissions";
import { paymentLinkMessage } from "@/lib/payment-link";
import { cancelledMessage } from "@/lib/registration-cancel";
import { siteAddress } from "@/lib/site-address";
import { RECEIPT_WITH_SCHOLARSHIP } from "@/lib/scholarship-cover-rules";
import { coveredMessage, studentScholarship } from "@/lib/scholarship-giving";
import { undoScholarshipOffers } from "@/lib/scholarship-undo";
import { requireStaff } from "@/lib/staff-session";
import { contactOrNotOnFile } from "@/lib/student-directory-rules";
import { NOT_TOLD } from "@/lib/student-message-rules";
import { CLAIMS_SECTION, claimNeedsPaymentLink, claimPaymentLines } from "@/lib/student-page-rules";
import { dateToInputValue, PROFILE_FIELDS, type ProfileField } from "@/lib/student-profile-rules";
import { getStudentPage, listStudentChangeHistory, pastHistoryOptions } from "@/lib/students";
import { CancelRegistration } from "../../cancel-registration";
import { UndoScholarship } from "../../undo-scholarship";
import { ArriveHere } from "../arrive-here";
import { ChangeCourse } from "../change-course";
import { ChangeHistoryPanel } from "../change-history";
import { EndScholarship } from "../end-scholarship";
import { EnrollmentButton } from "../enrollment-button";
import { GiveScholarship } from "../give-scholarship";
import { HistoryRow, ResultChangedNote, ResultChangesProvider, ResultPicker, SaveResultsForm } from "../result-changes";
import {
  AddHistoryForm,
  DeleteHistoryForm,
  ProfileEditForm,
  ResolveConflictForm,
  ResolveScholarshipClaimForm,
  SendPaymentLinkForm,
  StatusForm,
} from "../student-forms";

function statusTone(status: string): "success" | "warning" | "danger" | "neutral" {
  if (status === "ACTIVE") return "success";
  if (status === "GRADUATED") return "neutral";
  if (status === "NOT_ACTIVE" || status === "WITHDRAWAL_SUBMITTED") return "danger";
  return "warning";
}

function resultTone(result: string): "success" | "warning" | "danger" | "neutral" {
  if (result === "PASSED") return "success";
  if (result === "FAILED") return "danger";
  return "neutral";
}

/** One known profile field; an empty one isn't shown at all. */
function ProfileField({
  label,
  value,
  readOnly = false,
}: {
  label: string;
  value: string | null;
  readOnly?: boolean;
}) {
  if (!value?.trim()) return null;
  return (
    <div className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] gap-x-3 gap-y-0.5 border-b border-line py-2 last:border-b-0">
      <dt className="text-12 text-muted">
        {label}
        {readOnly ? <span className="block text-faint">Read-only</span> : null}
      </dt>
      <dd className="min-w-0 break-words text-brand">{value}</dd>
    </div>
  );
}

function HeaderContact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 gap-1.5">
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-brand">{value}</dd>
    </div>
  );
}

/** A flag on its history row, in the warning colour of the flag boxes above. */
function FlagLine({ testId, children }: { testId: string; children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-1 text-12 font-medium text-[#8a6a00]" data-testid={testId}>
      <TriangleAlert aria-hidden className="mt-[2px] size-3 shrink-0" strokeWidth={2.25} />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

/** Opens or closes the message to the student about a course, or about the scholarship that covers it. */
function MessageLink({ href, open, about }: { href: string; open: boolean; about: string }) {
  return (
    <StaffLink
      href={href}
      scroll={false}
      aria-label={`${open ? "Close" : "Open"} the message about ${about}`}
      className={rowLinkClass}
    >
      {open ? "Close message" : "Open message"}
    </StaffLink>
  );
}

const rowLinkClass = "px-1 text-12 font-medium text-brand underline underline-offset-2 hover:decoration-2 max-md:py-2";

/** Bold as long as nobody told the student. */
function Told({ text, testId }: { text: string; testId?: string }) {
  return (
    <span className={text === NOT_TOLD ? "font-medium text-foreground" : ""} data-testid={testId}>
      {text}
    </span>
  );
}

/** What the Admin wrote when they gave a scholarship; only Admins get one. */
function ScholarshipNote({ note }: { note: string | null }) {
  if (!note) return null;
  return (
    <p className="text-12 text-muted" data-testid="scholarship-note">
      Note: <span className="whitespace-pre-line text-brand [overflow-wrap:anywhere]">{note}</span>
    </p>
  );
}

export default async function StudentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  /**
   * The registration whose message is open: `message` after its payment link was sent, `enrolled` once
   * it is marked as enrolled on HSU, `cancelled` once staff cancelled it, `covered` once a scholarship
   * covers it.
   */
  searchParams: Promise<{ message?: string; enrolled?: string; cancelled?: string; covered?: string }>;
}) {
  const staff = await requireStaff();
  if (!canAccess(staff.role, "studentDirectory")) return <NoAccess />;

  const canEditResults = canAccess(staff.role, "resultsStatus");
  const canEditProfile = canEditStudentProfile(staff.role);
  const canResolveClaims = canResolveScholarshipClaim(staff.role);
  const canOpenReceipts = canAccess(staff.role, "paymentReview");
  const canMark = canMarkEnrolled(staff.role);
  const canCancel = canCancelRegistration(staff.role);
  const [{ id }, { message: messageFor, enrolled: enrolledFor, cancelled: cancelledFor, covered: coveredFor }] = await Promise.all([
    params,
    searchParams,
  ]);
  const [student, changeHistory, courseChanges, cancelMessage, scholarship, undoOffers] = await Promise.all([
    getStudentPage(id, { withDelete: canDeleteStudent(staff.role) }),
    listStudentChangeHistory(id, 1),
    courseChangeOffers(staff.id, id),
    cancelledFor ? cancelledMessage(staff.id, cancelledFor, id) : null,
    studentScholarship(staff.id, id),
    undoScholarshipOffers(staff.id, id),
  ]);

  if (!student || !scholarship) {
    return (
      // Keeps a message shown before the student was deleted by someone else.
      <ActionMessages>
        <div className="space-y-5">
          <PageHeader title="Student not found" description="That student is not in the directory." />
          <MessageSlot slot="history" testId="history-message" />
        </div>
      </ActionMessages>
    );
  }

  const { profile, conflicts, scholarshipClaims } = student;
  const history = student.history.map((row) => ({ ...row, courseChange: courseChanges.get(row.id) }));
  const linkSentFor = history.find((row) => row.id === messageFor)?.id;
  const linkMessage =
    linkSentFor && canResolveClaims ? await paymentLinkMessage(staff.id, linkSentFor, await siteAddress()) : null;
  const markedFor = history.find((row) => row.id === enrolledFor)?.id;
  const enrolledMessage = markedFor && canMark ? await enrollmentMessage(staff.id, markedFor) : null;
  const openMessage = (row: { id: string }) => (row.id === markedFor ? enrolledMessage : null);
  const coveredCourse = scholarship.covered.find((course) => course.registrationId === coveredFor);
  const scholarshipMessage = coveredCourse ? await coveredMessage(staff.id, coveredCourse.registrationId) : null;
  /** This page with another message about HSU or about the scholarship open, or with none; the others stay. */
  const hrefWith = (change: { enrolled?: string; covered?: string }) => {
    const open = {
      message: linkMessage ? linkSentFor : undefined,
      cancelled: cancelMessage ? cancelledFor : undefined,
      enrolled: enrolledMessage ? markedFor : undefined,
      covered: scholarshipMessage ? coveredFor : undefined,
      ...change,
    };
    const query = new URLSearchParams(Object.entries(open).flatMap(([name, value]) => (value ? [[name, value]] : [])));
    return query.size ? `/students/${id}?${query}` : `/students/${id}`;
  };
  const giveChoices = (scholarship.give?.options ?? []).map((option) => ({ ...option, openHref: hrefWith({ covered: option.id }) }));
  const historyOptions = canEditResults ? await pastHistoryOptions() : null;
  const profileInitial = Object.fromEntries(
    PROFILE_FIELDS.map((field) => [
      field,
      field === "dateOfBirth" ? dateToInputValue(profile.dateOfBirth) : (profile[field] ?? ""),
    ]),
  ) as Record<ProfileField, string>;
  // Below lg the rows stack and each field carries its own label.
  const historyColumns = canEditResults
    ? "lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.2fr)_11rem_minmax(0,1fr)]"
    : "lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.2fr)_6.5rem_minmax(0,1fr)]";

  return (
    <ActionMessages>
      <div className="space-y-5" data-testid="student-page">
        <PageHeader title={student.name}>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <StatusBadge tone={statusTone(profile.status)}>{profile.statusLabel}</StatusBadge>
            <span className="text-muted">{profile.sourceLabel}</span>
            {conflicts.length > 0 ? (
              <StatusBadge tone="warning">
                {conflicts.length} result conflict{conflicts.length === 1 ? "" : "s"}
              </StatusBadge>
            ) : null}
            {scholarshipClaims.length > 0 ? (
              <StatusBadge tone="warning">
                {scholarshipClaims.length} scholarship claim{scholarshipClaims.length === 1 ? "" : "s"}
              </StatusBadge>
            ) : null}
          </div>
          <dl className="flex flex-wrap gap-x-5 gap-y-0.5 pt-1" data-testid="student-contact">
            <HeaderContact label="Phone" value={contactOrNotOnFile(profile.phone)} />
            <HeaderContact label="Email" value={contactOrNotOnFile(profile.email)} />
          </dl>
        </PageHeader>
        {/* A resolved flag disappears (its section too, when it was the last), so its message shows here. */}
        <MessageSlot slot="flags" testId="flags-message" />

        {cancelMessage ? (
          <ArriveHere key={cancelMessage.about.registrationId + cancelMessage.texts.en.body}>
            <div data-testid="cancelled-message">
              <SettingsSection
                roomy
                title="Registration cancelled"
                description={`${cancelMessage.courseNameEn} (${cancelMessage.termLabel}) is cancelled. The site doesn't send anything itself: copy this message or open it in your email app, and send it to the student.`}
              >
                <StudentMessageBox message={cancelMessage} />
              </SettingsSection>
            </div>
          </ArriveHere>
        ) : null}

        {linkMessage ? (
          // Starts over when the student's details changed meanwhile, so nobody sends an old amount.
          <ArriveHere key={linkMessage.texts.en.body}>
            <SettingsSection
              roomy
              title="Message with the payment link"
              description="The registration now waits for payment. The site doesn't send anything itself: copy this message or open it in your email app, and send it to the student."
            >
              <StudentMessageBox message={linkMessage} />
            </SettingsSection>
          </ArriveHere>
        ) : null}

        {conflicts.length > 0 ? (
          <SettingsSection
            title="Result conflicts"
            description={
              canEditResults
                ? "A saved result no longer fits a later course choice. Check it, then mark it as checked."
                : "A saved result no longer fits a later course choice. A Teacher or Admin checks it."
            }
          >
            <ul className="space-y-3" data-testid="conflict-list">
              {conflicts.map((flag) => (
                <li key={flag.id}>
                  <Message type="warning" title="Result conflict" testId="conflict-flag">
                    <p className="whitespace-pre-line break-words">{flag.displayNote}</p>
                    {canEditResults ? (
                      <ResolveConflictForm
                        studentId={student.id}
                        flagId={flag.id}
                        displayNote={flag.displayNote}
                      />
                    ) : null}
                  </Message>
                </li>
              ))}
            </ul>
          </SettingsSection>
        ) : null}

        {scholarshipClaims.length > 0 ? (
          // Scholarship review opens a claim here.
          <SettingsSection
            id={CLAIMS_SECTION}
            title="Scholarship claims"
            description={
              canResolveClaims
                ? "The student ticked “I already have a scholarship” on the Existing student form. Check our records. If they have one: give the scholarship. If not, and there is no receipt: send the payment link. With a receipt: mark it as checked."
                : "The student ticked “I already have a scholarship” on the Existing student form. An Admin checks it."
            }
          >
            <ul className="space-y-3" data-testid="scholarship-claim-list">
              {scholarshipClaims.map((claim) => {
                const payment = claimPaymentLines(claim.paymentState);
                const place = `${claim.courseNameEn} · ${claim.termLabel}`;
                const choices = giveChoices.filter((option) => option.id === claim.registrationId);
                const giveIt = choices.length > 0 && (
                  <GiveScholarship
                    studentId={student.id}
                    studentName={student.name}
                    choices={choices}
                    hasScholarship={scholarship.hasScholarship}
                    claimId={claim.id}
                    refusalSlot="flags"
                  />
                );
                return (
                  <li key={claim.id}>
                    <Message type="warning" title={claim.label} testId="scholarship-claim-flag">
                      {claim.detail ? <p className="break-words">{claim.detail}</p> : null}
                      <p className="break-words">{place}</p>
                      <ul className="space-y-0.5" data-testid="scholarship-claim-payment">
                        <li>{payment.receipt}</li>
                        <li className={payment.onHold ? "font-medium" : undefined}>{payment.hold}</li>
                      </ul>
                      {!canResolveClaims ? null : claimNeedsPaymentLink(claim.paymentState) ? (
                        <SendPaymentLinkForm studentId={student.id} flagId={claim.id} about={claim.linkPopup} beside={giveIt} />
                      ) : (
                        <ResolveScholarshipClaimForm
                          studentId={student.id}
                          flagId={claim.id}
                          label={claim.label}
                          detail={place}
                          beside={giveIt}
                        />
                      )}
                    </Message>
                  </li>
                );
              })}
            </ul>
          </SettingsSection>
        ) : null}

        <ResultChangesProvider studentId={student.id} rows={history}>
          <SettingsSection
            wide
            title="Course history"
            description="Newest term first."
            actions={canEditResults ? <SaveResultsForm /> : undefined}
          >
            {/* A deleted or cancelled row disappears, so its message shows at the top of the history. */}
            <MessageSlot slot="history" testId="history-message" className="mb-3" />
            {history.length === 0 ? (
              <p className="text-muted" data-testid="history-empty">
                No course history yet.
              </p>
            ) : (
              <div className="overflow-hidden rounded-lg border border-line" data-testid="course-history">
                <div
                  aria-hidden
                  className={`hidden gap-3 border-b border-line bg-canvas px-3 py-2 text-12 font-medium text-muted lg:grid ${historyColumns}`}
                >
                  <span>Term</span>
                  <span>Course</span>
                  <span>Result</span>
                  <span>Choice</span>
                </div>
                <ul>
                  {history.map((row) => (
                    <HistoryRow
                      key={row.id}
                      row={row}
                      className={`grid gap-1 border-b border-line px-3 py-3 last:border-b-0 lg:items-baseline lg:gap-x-3 ${historyColumns}`}
                    >
                      {/* From lg up the cells dissolve into two shared lines, so each line sits level across the row. */}
                      <div className="min-w-0 lg:contents">
                        <p className="text-12 text-muted lg:hidden">Term</p>
                        <p className="min-w-0 break-words text-brand lg:col-start-1 lg:row-start-1">{row.termLabel}</p>
                      </div>
                      <div className="min-w-0 lg:contents">
                        <p className="text-12 text-muted lg:hidden">Course</p>
                        <p className="min-w-0 break-words text-brand lg:col-start-2 lg:row-start-1">{row.courseNameEn}</p>
                        <p className="whitespace-nowrap text-12 text-faint lg:col-start-2 lg:row-start-2">{row.courseCode}</p>
                      </div>
                      <div className="min-w-0 lg:contents">
                        {canEditResults ? (
                          <>
                            <div className="min-w-0 lg:col-start-3 lg:row-start-1">
                              <ResultPicker row={row} />
                            </div>
                            <ResultChangedNote row={row} className="pt-1 lg:col-start-3 lg:row-start-2 lg:pt-0" />
                          </>
                        ) : (
                          <>
                            <p className="text-12 text-muted lg:hidden">Result</p>
                            <div className="lg:col-start-3 lg:row-start-1">
                              <StatusBadge tone={resultTone(row.result)}>{row.resultLabel}</StatusBadge>
                            </div>
                          </>
                        )}
                      </div>
                      <div className="min-w-0 lg:contents">
                        <p className="text-12 text-muted lg:hidden">Choice</p>
                        <p className="min-w-0 text-brand lg:col-start-4 lg:row-start-1" data-testid="history-choice">
                          {row.choiceLabel}
                        </p>
                        <div className="min-w-0 space-y-1 pt-1 empty:hidden lg:col-start-4 lg:row-start-2 lg:pt-0">
                          {row.unresolvedConflictCount > 0 ? (
                            <FlagLine testId="history-conflict">
                              {row.unresolvedConflictCount === 1
                                ? "Has a result conflict"
                                : `${row.unresolvedConflictCount} result conflicts`}
                            </FlagLine>
                          ) : null}
                          {row.scholarshipClaim ? (
                            <FlagLine testId="history-scholarship-claim">{row.scholarshipClaim}</FlagLine>
                          ) : null}
                          {canEditResults && row.choice === "STAFF_SELECTED" ? (
                            <DeleteHistoryForm
                              studentId={student.id}
                              registrationId={row.id}
                              courseName={row.courseNameEn}
                              termLabel={row.termLabel}
                            />
                          ) : null}
                        </div>
                      </div>
                      {row.paymentState ? (
                        <div
                          className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 max-lg:pt-1 lg:col-span-4"
                          data-testid="history-payment"
                        >
                          <span className="text-12 text-muted">Payment</span>
                          <PaymentBadge state={row.paymentState} />
                          {canOpenReceipts && row.receiptId ? (
                            <StaffLink
                              href={`/payments/receipts/${row.receiptId}`}
                              className={rowLinkClass}
                            >
                              Open receipt
                            </StaffLink>
                          ) : null}
                          {row.courseChange ? <ChangeCourse offer={row.courseChange} studentName={student.name} /> : null}
                          {canCancel && row.cancel ? <CancelRegistration offer={row.cancel} studentName={student.name} slot="history" /> : null}
                          {row.receiptNeedsAdmin ? (
                            <div className="basis-full">
                              <FlagLine testId="history-receipt-needs-admin">{RECEIPT_WITH_SCHOLARSHIP}</FlagLine>
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                      {row.enrollment ? (
                        <div
                          className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 max-lg:pt-1 lg:col-span-4"
                          data-testid="history-enrollment"
                        >
                          <span className="text-12 text-muted">HSU</span>
                          <StatusBadge tone={row.enrollment.marked ? "success" : "neutral"}>
                            {row.enrollment.marked ? "Enrolled" : "Not enrolled"}
                          </StatusBadge>
                          {row.enrollment.marked ? (
                            <span className="min-w-0 break-words text-12 text-muted">
                              {row.enrollment.marked}
                              {row.enrollment.told ? (
                                <>
                                  {" · "}
                                  <Told text={row.enrollment.told} />
                                </>
                              ) : null}
                            </span>
                          ) : null}
                          {canMark && row.result === "UNSET" ? (
                            <>
                              {row.enrollment.marked ? (
                                <MessageLink
                                  href={hrefWith({ enrolled: openMessage(row) ? undefined : row.id })}
                                  open={openMessage(row) !== null}
                                  about={row.courseNameEn}
                                />
                              ) : null}
                              <EnrollmentButton
                                registration={{ registrationId: row.id, termCourseId: row.enrollment.termCourseId, name: student.name }}
                                isMarked={row.enrollment.marked !== null}
                                courseName={row.courseNameEn}
                                slot={`enrollment-${row.id}`}
                                openHref={hrefWith({ enrolled: row.id })}
                                closedHref={hrefWith({ enrolled: undefined })}
                              />
                            </>
                          ) : null}
                          <MessageSlot slot={`enrollment-${row.id}`} className="basis-full" />
                          {enrolledMessage && openMessage(row) ? (
                            <BringOnScreen className="w-full max-w-lg pt-2">
                              <StudentMessageBox key={enrolledMessage.texts.en.body} message={enrolledMessage} />
                            </BringOnScreen>
                          ) : null}
                        </div>
                      ) : null}
                      {row.feedback.map((item) => (
                        <div
                          key={item.fromRegistrationId}
                          className="min-w-0 rounded-md bg-canvas px-3 py-2 lg:col-span-4"
                          data-testid="history-feedback"
                        >
                          <p className="break-words text-12 text-muted">
                            Student feedback, given with {item.fromCourseNameEn} · {item.fromTermLabel}
                          </p>
                          <p className="break-words text-brand">
                            <span className="font-medium">{item.ratingLabel}</span>
                            {item.comment ? <span className="whitespace-pre-line"> · {item.comment}</span> : null}
                          </p>
                        </div>
                      ))}
                    </HistoryRow>
                  ))}
                </ul>
              </div>
            )}
          </SettingsSection>
        </ResultChangesProvider>

        <SettingsSection
          id="scholarship"
          roomy
          title="Scholarship"
          description={`Whether the student has one, and the courses it covered. No student page shows it.${
            scholarship.give ? " Only Admins and Super Admins can give, undo or end one, and read the notes." : ""
          }`}
        >
          {/* From the claims box too, which is gone by then. */}
          <MessageSlot slot="scholarship" testId="scholarship-message" className="mb-3" />
          <div className="space-y-3">
            <div className="space-y-1">
              <p className="break-words font-medium text-brand" data-testid="scholarship-standing">
                {scholarship.text}
              </p>
              {scholarship.waiting ? (
                <p className="break-words" data-testid="scholarship-waiting">
                  {scholarship.waiting.text}
                </p>
              ) : null}
              <ScholarshipNote note={scholarship.waiting?.note ?? scholarship.note} />
            </div>
            {scholarship.covered.length > 0 ? (
              <ul className="divide-y divide-line rounded-lg border border-line">
                {scholarship.covered.map((course) => {
                  const message = course === coveredCourse ? scholarshipMessage : null;
                  const undo = undoOffers.get(course.registrationId);
                  return (
                    <li key={course.registrationId} className="min-w-0 space-y-1 px-3 py-2.5" data-testid="scholarship-covered">
                      <p className="break-words text-brand">
                        {course.courseNameEn} · {course.termLabel}
                      </p>
                      <p className="break-words text-12 text-muted">
                        {course.given} · <Told text={course.told} testId="scholarship-told" />
                      </p>
                      <ScholarshipNote note={course.note} />
                      {!scholarship.give ? null : (
                        <div className="-ml-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                          {course.applicationId ? (
                            <StaffLink href={`/scholarships/applications/${course.applicationId}`} className={rowLinkClass}>
                              Open application
                            </StaffLink>
                          ) : (
                            <MessageLink
                              href={hrefWith({ covered: message ? undefined : course.registrationId })}
                              open={message !== null}
                              about={`the scholarship for ${course.courseNameEn}`}
                            />
                          )}
                          {undo ? <UndoScholarship offer={undo} studentName={student.name} slot="scholarship" /> : null}
                        </div>
                      )}
                      {message ? (
                        <BringOnScreen className="pt-1">
                          <StudentMessageBox key={message.texts.en.body} message={message} />
                        </BringOnScreen>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : null}
            {scholarship.give ? (
              <div className="flex flex-wrap items-center gap-2">
                {giveChoices.length > 0 ? (
                  <GiveScholarship
                    studentId={student.id}
                    studentName={student.name}
                    choices={giveChoices}
                    hasScholarship={scholarship.hasScholarship}
                    refusalSlot="scholarship"
                  />
                ) : (
                  <p className="basis-full text-12 text-muted">{scholarship.give.nothing}</p>
                )}
                {scholarship.end ? <EndScholarship studentId={student.id} studentName={student.name} offer={scholarship.end} /> : null}
              </div>
            ) : null}
          </div>
        </SettingsSection>

        {canEditResults ? (
          <SettingsSection
            title="Status"
            description="Teachers, Admins and Super Admins can change the student's status. Confirm before saving."
          >
            <StatusForm studentId={student.id} currentStatus={profile.status} />
          </SettingsSection>
        ) : null}

        {canEditResults && historyOptions ? (
          <SettingsSection
            title="Add past course history"
            description="Teachers, Admins and Super Admins can add a past course for any term that has started. If the course is not on a closed term yet, it is added to the term."
          >
            <AddHistoryForm studentId={student.id} terms={historyOptions.terms} courses={historyOptions.courses} />
          </SettingsSection>
        ) : null}

        <SettingsSection title="Profile" description="Imported Populi fields. Messaging fields are not shown here.">
          <dl data-testid="student-profile">
            <ProfileField label="Title" value={profile.title} />
            <ProfileField label="First name" value={profile.firstName} />
            <ProfileField label="Middle name" value={profile.middleName} />
            <ProfileField label="Last name" value={profile.lastName} />
            <ProfileField label="Phone" value={contactOrNotOnFile(profile.phone)} />
            <ProfileField label="Secondary phone" value={profile.secondaryPhone} />
            <ProfileField label="Email" value={contactOrNotOnFile(profile.email)} />
            <ProfileField label="Secondary email" value={profile.secondaryEmail} />
            <ProfileField label="Gender" value={profile.gender} />
            <ProfileField label="Date of birth" value={profile.dateOfBirthLabel} />
            <ProfileField label="Address" value={profile.address} />
            <ProfileField label="Education" value={profile.education} />
            <ProfileField label="Church role" value={profile.churchServiceRole} />
            <ProfileField label="Church parish" value={profile.churchParish} />
            <ProfileField label="Program" value={profile.program} />
            <ProfileField label="Application term" value={profile.applicationTerm} />
            <ProfileField label="Application id" value={profile.applicationId} readOnly />
            <ProfileField label="Status" value={profile.statusLabel} />
            <ProfileField label="Source" value={profile.sourceLabel} readOnly />
          </dl>
        </SettingsSection>

        {canEditProfile ? (
          <SettingsSection
            title="Edit profile"
            description="Super Admin only. Source and application id can't be changed; use Status above for status."
          >
            <details data-testid="profile-edit">
              <summary className="cursor-pointer max-md:py-1.5 text-13 font-medium text-brand">Edit profile fields</summary>
              <div className="pt-3">
                <ProfileEditForm studentId={student.id} initial={profileInitial} />
              </div>
            </details>
          </SettingsSection>
        ) : null}

        <SettingsSection
          title="Change history"
          description="Recent staff changes for this student. Everyone who can open the directory can read it."
        >
          <ChangeHistoryPanel
            key={changeHistory.entries[0]?.id} // starts over after a change
            studentId={student.id}
            initialEntries={changeHistory.entries}
            initialHasMore={changeHistory.hasMore}
          />
        </SettingsSection>
      </div>
    </ActionMessages>
  );
}
