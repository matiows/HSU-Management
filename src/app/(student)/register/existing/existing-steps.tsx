"use client";

import { useRouter } from "next/navigation";
import { useId, useImperativeHandle, useRef, useState, useTransition, type Ref } from "react";
import { Field } from "@/components/form-parts";
import { studentButtonClass, studentInputClass, studentTextareaClass } from "@/components/styles";
import { fillText, type Lang, type Messages } from "@/i18n";
import type { ExistingPickState } from "@/lib/existing-student";
import {
  FEEDBACK_COMMENT_MAX,
  feedbackCounterVisible,
  selectedCardAfterTermChange,
} from "@/lib/existing-student-rules";
import { formatFeeAmount } from "@/lib/payment-display-rules";
import {
  EMPTY_SCHOLARSHIP_ANSWERS,
  parseScholarshipAnswers,
  type ScholarshipAnswers,
  type ScholarshipAnswersDraft,
} from "@/lib/scholarship-rules";
import {
  FormErrorLine,
  scholarshipErrorTexts,
  useFocusFirstError,
  useTopOnChange,
} from "../shared/form-errors";
import {
  PaymentBlock,
  ScholarshipQuestions,
  TickBox,
  TickConfirmDialog,
  receiptToSave,
  useReceiptUpload,
  type SavedReceipt,
  type WizardBank,
} from "../shared/payment-parts";
import { clearSavedForm } from "../shared/saved-form";
import { pickExistingAction, submitExistingFormAction } from "./actions";
import { CourseCards } from "./course-cards";

type OkState = Extract<ExistingPickState, { kind: "ok" }>;
type Step = "feedback" | "course" | "scholarship";

/** What a language switch keeps of the steps. */
export type SavedSteps = {
  step: Step;
  rating: number | null;
  comment: string;
  termId: string;
  courseId: string | null;
  bankAccountId: string;
  considerMe: boolean;
  hasScholarship: boolean;
  answers: ScholarshipAnswersDraft;
  receipt: SavedReceipt;
};

const RATINGS = [1, 2, 3, 4, 5] as const;

/**
 * Everything after an OK pick: optional feedback → term + course cards +
 * payment (with the two scholarship ticks) → scholarship questions → submit.
 * Answers live here, so Back keeps them; searching again starts over.
 */
export function ExistingSteps({
  lang,
  t,
  state,
  banks,
  paymentNoteAm,
  paymentNoteEn,
  saved,
  snapshotRef,
  onRefreshed,
}: {
  lang: Lang;
  t: Messages;
  state: OkState;
  banks: WizardBank[];
  paymentNoteAm: string | null;
  paymentNoteEn: string | null;
  saved: SavedSteps | null;
  /** Gives the wizard the current answers, to save on a language switch (null while sending). */
  snapshotRef: Ref<() => SavedSteps | null>;
  /** After a failed submit, the student's fresh state (blocked, new cards, or gone). */
  onRefreshed: (state: ExistingPickState) => void;
}) {
  const router = useRouter();
  const copy = t.existingForm;
  const newCopy = t.newForm;
  const considerDialog = useRef<HTMLDialogElement>(null);
  const hasDialog = useRef<HTMLDialogElement>(null);
  const questionId = useId();

  const { terms, previous } = state;
  const [step, setStep] = useState<Step>(saved?.step ?? (previous ? "feedback" : "course"));
  const [rating, setRating] = useState<number | null>(saved?.rating ?? null);
  const [comment, setComment] = useState(saved?.comment ?? "");
  const [termId, setTermId] = useState(saved?.termId ?? (terms.length === 1 ? terms[0].id : ""));
  const [courseId, setCourseId] = useState<string | null>(
    saved ? saved.courseId : terms.length === 1 ? selectedCardAfterTermChange(terms[0].cards, null) : null,
  );
  const [bankAccountId, setBankAccountId] = useState(
    banks.find((bank) => bank.id === saved?.bankAccountId)?.id ?? "",
  );
  const [considerMe, setConsiderMe] = useState(saved?.considerMe ?? false);
  const [hasScholarship, setHasScholarship] = useState(saved?.hasScholarship ?? false);
  const [answers, setAnswers] = useState<ScholarshipAnswersDraft>(saved?.answers ?? EMPTY_SCHOLARSHIP_ANSWERS);
  /** Submit was clicked on this step with something missing: show each field's message until it is fixed. */
  const [attempted, setAttempted] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [pending, startTransition] = useTransition();
  const receipt = useReceiptUpload(newCopy.errors, saved?.receipt);
  const { scope, focusFirstError } = useFocusFirstError<HTMLDivElement>();
  useTopOnChange(step);

  // Derived, so a refreshed state (after a failed submit) never leaves a stale choice.
  const term = terms.find((x) => x.id === termId) ?? (terms.length === 1 ? terms[0] : null);
  const cards = term?.cards ?? [];
  const card = cards.find((c) => c.courseId === courseId) ?? (cards.length === 1 ? cards[0] : null);
  const feeText = term ? formatFeeAmount(term.fee, lang) : null;
  const paymentNote = lang === "am" ? paymentNoteAm : paymentNoteEn;
  const busy = pending || submitted;
  useImperativeHandle(snapshotRef, () => () =>
    busy
      ? null
      : {
          step,
          rating,
          comment,
          termId,
          courseId,
          bankAccountId,
          considerMe,
          hasScholarship,
          answers,
          receipt: receiptToSave(receipt),
        },
  );
  const paymentOk = considerMe || hasScholarship || receipt.ready;
  const stepLabel =
    step === "feedback" ? copy.steps.feedback : step === "course" ? newCopy.steps.course : newCopy.steps.scholarship;

  function goTo(next: Step) {
    setStep(next);
    setAttempted(false);
    setSubmitError(null);
  }

  function chooseTerm(id: string) {
    setTermId(id);
    setSubmitError(null);
    setCourseId(selectedCardAfterTermChange(terms.find((x) => x.id === id)?.cards ?? [], card?.courseId ?? null));
  }

  function showFieldErrors() {
    setAttempted(true);
    setSubmitError(null);
    focusFirstError();
  }

  function leaveCourseStep() {
    if (busy || receipt.uploading) return;
    if (!term || !card || !paymentOk) {
      showFieldErrors();
      return;
    }
    if (considerMe) goTo("scholarship");
    else runSubmit(null);
  }

  function submitFromQuestions() {
    if (busy) return;
    const parsed = parseScholarshipAnswers(answers);
    if (!parsed.ok) {
      showFieldErrors();
      return;
    }
    runSubmit(parsed.value);
  }

  function runSubmit(scholarshipAnswers: ScholarshipAnswers | null) {
    setSubmitError(null);
    setSubmitted(true);
    startTransition(async () => {
      try {
        const result = await submitExistingFormAction({
          studentId: state.student.id,
          termId: term?.id ?? "",
          courseId: card?.courseId ?? "",
          feedback: previous ? { rating, comment } : null,
          considerMe,
          hasScholarship,
          bankAccountId: bankAccountId || null,
          tempReceiptPath: receipt.tempPath,
          originalReceiptName: receipt.receiptName,
          receiptMimeType: receipt.receiptMimeType,
          scholarshipAnswers,
        });
        if (result.ok) {
          clearSavedForm("existing");
          router.push(result.thankYouPath);
          return;
        }
        setSubmitted(false);
        if (result.code === "VALIDATION") {
          setSubmitError(validationMessage(result.error, copy, newCopy));
          return;
        }
        // Something changed since the student picked themselves: show the fresh state.
        const fresh = await pickExistingAction(state.student.id);
        onRefreshed(fresh);
        goTo("course");
        setSubmitError(copy.errors.choiceChanged);
      } catch {
        setSubmitted(false);
        setSubmitError(newCopy.errors.generic);
      }
    });
  }

  function setAnswer<K extends keyof ScholarshipAnswersDraft>(key: K, value: ScholarshipAnswersDraft[K]) {
    setAnswers((prev) => ({ ...prev, [key]: value }));
    setSubmitError(null);
  }

  const errorLine = <FormErrorLine message={submitError} testId="submit-error" />;

  return (
    <div ref={scope} className="space-y-4">
      <p className="text-14 text-muted" data-testid="existing-step-label">
        {stepLabel}
      </p>

      {step === "feedback" && previous && (
        <div className="space-y-4" data-testid="feedback-step">
          <div className="space-y-2">
            <p id={questionId} className="text-15 font-medium text-foreground" data-testid="feedback-question">
              {fillText(copy.feedback.question, { course: lang === "am" ? previous.nameAm : previous.nameEn })}
            </p>
            <div role="radiogroup" aria-labelledby={questionId} className="flex flex-wrap gap-2">
              {RATINGS.map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={rating === value}
                  className={`size-11 rounded-md border text-15 font-medium transition-colors sm:size-10 ${
                    rating === value
                      ? "border-brand bg-brand text-white"
                      : "border-field bg-white text-brand hover:border-brand"
                  }`}
                  onClick={() => setRating(rating === value ? null : value)}
                  data-testid={`feedback-rating-${value}`}
                >
                  {value}
                </button>
              ))}
            </div>
            <p className="text-13 text-muted" data-testid="feedback-scale">
              {copy.feedback.scale}
            </p>
          </div>

          <Field size="student" label={copy.feedback.comment}>
            <textarea
              className={studentTextareaClass}
              rows={4}
              maxLength={FEEDBACK_COMMENT_MAX}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              data-testid="feedback-comment"
            />
            {feedbackCounterVisible(comment.length) && (
              <p className="text-13 text-muted" data-testid="feedback-comment-counter">
                {FEEDBACK_COMMENT_MAX - comment.length} {newCopy.scholarshipStep.charsLeft}
              </p>
            )}
          </Field>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={studentButtonClass("secondary")}
              onClick={() => {
                setRating(null);
                setComment("");
                goTo("course");
              }}
              data-testid="feedback-skip"
            >
              {copy.feedback.skip}
            </button>
            <button
              type="button"
              className={studentButtonClass("primary")}
              onClick={() => goTo("course")}
              data-testid="feedback-next"
            >
              {newCopy.actions.continue}
            </button>
          </div>
        </div>
      )}

      {step === "course" && (
        <div className="space-y-4" data-testid="course-step">
          {terms.length === 1 ? (
            <div className="space-y-1" data-testid="term-confirm">
              <p className="text-14 font-medium text-brand">{newCopy.courseStep.termLabel}</p>
              <p className="text-15 text-foreground">{terms[0].label}</p>
              <p className="text-14 text-muted">{newCopy.courseStep.termConfirm}</p>
            </div>
          ) : (
            <Field
              size="student"
              label={newCopy.courseStep.pickTerm}
              error={attempted && !term ? newCopy.errors.term : null}
            >
              {(field) => (
                <select
                  {...field}
                  className={studentInputClass}
                  name="termId"
                  value={termId}
                  onChange={(e) => chooseTerm(e.target.value)}
                  data-testid="term-picker"
                >
                  <option value="">—</option>
                  {terms.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}

          {term && (
            <CourseCards
              lang={lang}
              copy={copy.courseStep}
              cards={cards}
              selectedCourseId={card?.courseId ?? null}
              onSelect={(id) => {
                setCourseId(id);
                setSubmitError(null);
              }}
              error={attempted && !card ? copy.errors.course : null}
            />
          )}

          <PaymentBlock
            copy={newCopy.courseStep}
            feeText={feeText}
            paymentNote={paymentNote}
            banks={banks}
            bankAccountId={bankAccountId}
            onBankChange={setBankAccountId}
            receipt={receipt}
            receiptMissing={attempted && !paymentOk ? copy.errors.receiptRequired : null}
          />

          <TickBox
            label={copy.courseStep.hasScholarshipLabel}
            hint={copy.courseStep.hasScholarshipWarning}
            checked={hasScholarship}
            disabled={considerMe}
            onChange={(checked) => {
              setSubmitError(null);
              if (checked) hasDialog.current?.showModal();
              else setHasScholarship(false);
            }}
            testId="has-scholarship-checkbox"
            hintTestId="has-scholarship-warning"
          />
          <TickBox
            label={newCopy.courseStep.scholarshipLabel}
            hint={newCopy.courseStep.scholarshipHint}
            checked={considerMe}
            disabled={hasScholarship}
            onChange={(checked) => {
              setSubmitError(null);
              if (checked) considerDialog.current?.showModal();
              else setConsiderMe(false);
            }}
            testId="scholarship-checkbox"
          />

          {errorLine}

          <div className="flex flex-wrap gap-2">
            {previous && (
              <button
                type="button"
                className={studentButtonClass("secondary")}
                onClick={() => goTo("feedback")}
                data-testid="back-to-feedback"
              >
                {newCopy.actions.back}
              </button>
            )}
            <button
              type="button"
              className={studentButtonClass("primary")}
              onClick={leaveCourseStep}
              disabled={busy || receipt.uploading}
              data-testid={considerMe ? "continue-to-scholarship" : "submit-existing-form"}
            >
              {considerMe ? newCopy.actions.continue : busy ? newCopy.actions.submitting : newCopy.actions.submit}
            </button>
          </div>
        </div>
      )}

      {step === "scholarship" && (
        <div className="space-y-4" data-testid="scholarship-step">
          <ScholarshipQuestions
            copy={newCopy.scholarshipStep}
            answers={answers}
            onChange={setAnswer}
            errors={attempted ? scholarshipErrorTexts(answers, newCopy.errors) : undefined}
          />
          {errorLine}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={studentButtonClass("secondary")}
              onClick={() => goTo("course")}
              data-testid="back-to-payment"
            >
              {newCopy.actions.back}
            </button>
            <button
              type="button"
              className={studentButtonClass("primary")}
              onClick={submitFromQuestions}
              disabled={busy}
              data-testid="submit-existing-form"
            >
              {busy ? newCopy.actions.submitting : newCopy.actions.submit}
            </button>
          </div>
        </div>
      )}

      <TickConfirmDialog
        dialogRef={hasDialog}
        title={copy.courseStep.hasScholarshipConfirmTitle}
        body={copy.courseStep.hasScholarshipConfirmBody}
        confirmLabel={copy.courseStep.hasScholarshipConfirm}
        cancelLabel={newCopy.courseStep.scholarshipConfirmCancel}
        onConfirm={() => {
          setHasScholarship(true);
          setConsiderMe(false);
        }}
        onCancel={() => setHasScholarship(false)}
        testIdPrefix="has-scholarship-confirm"
      />
      <TickConfirmDialog
        dialogRef={considerDialog}
        title={newCopy.courseStep.scholarshipConfirmTitle}
        body={newCopy.courseStep.scholarshipConfirmBody}
        confirmLabel={newCopy.courseStep.scholarshipConfirm}
        cancelLabel={newCopy.courseStep.scholarshipConfirmCancel}
        onConfirm={() => {
          setConsiderMe(true);
          setHasScholarship(false);
        }}
        onCancel={() => setConsiderMe(false)}
        testIdPrefix="scholarship-confirm"
      />
    </div>
  );
}

function validationMessage(error: string, copy: Messages["existingForm"], newCopy: Messages["newForm"]): string {
  switch (error) {
    case "RECEIPT_REQUIRED":
      return copy.errors.receiptRequired;
    case "SCHOLARSHIP_ANSWERS":
      return newCopy.errors.scholarshipIncomplete;
    case "FEEDBACK_COMMENT_LONG":
      return newCopy.errors.scholarshipTooLong;
    default:
      return newCopy.errors.generic;
  }
}
