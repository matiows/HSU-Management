"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { Field } from "@/components/form-parts";
import { buttonClass, inputClass, textareaClass } from "@/components/styles";
import { fillText, type Lang, type Messages } from "@/i18n";
import type { ExistingCardOption, ExistingPickState } from "@/lib/existing-student";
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
  PaymentBlock,
  ScholarshipQuestions,
  TickBox,
  TickConfirmDialog,
  useReceiptUpload,
  type WizardBank,
} from "../shared/payment-parts";
import { pickExistingAction, submitExistingFormAction } from "./actions";

type OkState = Extract<ExistingPickState, { kind: "ok" }>;
type Step = "feedback" | "course" | "scholarship";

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
  onRefreshed,
}: {
  lang: Lang;
  t: Messages;
  state: OkState;
  banks: WizardBank[];
  paymentNoteAm: string | null;
  paymentNoteEn: string | null;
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
  const [step, setStep] = useState<Step>(previous ? "feedback" : "course");
  const [rating, setRating] = useState<number | null>(null);
  const [comment, setComment] = useState("");
  const [termId, setTermId] = useState(terms.length === 1 ? terms[0].id : "");
  const [courseId, setCourseId] = useState<string | null>(
    terms.length === 1 ? selectedCardAfterTermChange(terms[0].cards, null) : null,
  );
  const [bankAccountId, setBankAccountId] = useState("");
  const [considerMe, setConsiderMe] = useState(false);
  const [hasScholarship, setHasScholarship] = useState(false);
  const [answers, setAnswers] = useState<ScholarshipAnswersDraft>(EMPTY_SCHOLARSHIP_ANSWERS);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [pending, startTransition] = useTransition();
  const receipt = useReceiptUpload(newCopy.errors);

  // Derived, so a refreshed state (after a failed submit) never leaves a stale choice.
  const term = terms.find((x) => x.id === termId) ?? (terms.length === 1 ? terms[0] : null);
  const cards = term?.cards ?? [];
  const card = cards.find((c) => c.courseId === courseId) ?? (cards.length === 1 ? cards[0] : null);
  const feeText = term ? formatFeeAmount(term.fee, lang) : null;
  const paymentNote = lang === "am" ? paymentNoteAm : paymentNoteEn;
  const busy = pending || submitted;
  const paymentOk = considerMe || hasScholarship || receipt.ready;
  const canLeaveCourse = Boolean(term && card) && !receipt.uploading && paymentOk && !busy;
  const stepLabel =
    step === "feedback" ? copy.steps.feedback : step === "course" ? newCopy.steps.course : newCopy.steps.scholarship;

  function chooseTerm(id: string) {
    setTermId(id);
    setSubmitError(null);
    setCourseId(selectedCardAfterTermChange(terms.find((x) => x.id === id)?.cards ?? [], card?.courseId ?? null));
  }

  function courseStepError(): string | null {
    if (!term) return newCopy.errors.term;
    if (!card) return copy.errors.course;
    if (!paymentOk) return copy.errors.receiptRequired;
    return null;
  }

  function leaveCourseStep() {
    if (busy || receipt.uploading) return;
    const error = courseStepError();
    if (error) {
      setSubmitError(error);
      return;
    }
    setSubmitError(null);
    if (considerMe) setStep("scholarship");
    else runSubmit(null);
  }

  function submitFromQuestions() {
    if (busy) return;
    const parsed = parseScholarshipAnswers(answers);
    if (!parsed.ok) {
      setSubmitError(
        parsed.error.endsWith("_LONG") ? newCopy.errors.scholarshipTooLong : newCopy.errors.scholarshipIncomplete,
      );
      return;
    }
    runSubmit(parsed.value);
  }

  function runSubmit(scholarshipAnswers: ScholarshipAnswers | null) {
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
        setStep("course");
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

  function cardText(option: ExistingCardOption) {
    if (option.kind === "next") return copy.courseStep.cardNext;
    if (option.kind === "again") return copy.courseStep.cardAgain;
    return copy.courseStep.cardStarter;
  }

  const errorLine = submitError && (
    <p role="alert" className="text-13 text-danger" data-testid="submit-error">
      {submitError}
    </p>
  );

  return (
    <div className="space-y-4">
      <p className="text-13 text-muted" data-testid="existing-step-label">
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
                  className={`size-10 rounded-md border text-15 font-medium transition-colors ${
                    rating === value
                      ? "border-brand bg-brand text-white"
                      : "border-line bg-white text-brand hover:border-brand"
                  }`}
                  onClick={() => setRating(rating === value ? null : value)}
                  data-testid={`feedback-rating-${value}`}
                >
                  {value}
                </button>
              ))}
            </div>
            <p className="text-12 text-muted" data-testid="feedback-scale">
              {copy.feedback.scale}
            </p>
          </div>

          <Field label={copy.feedback.comment}>
            <textarea
              className={textareaClass}
              rows={4}
              maxLength={FEEDBACK_COMMENT_MAX}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              data-testid="feedback-comment"
            />
            {feedbackCounterVisible(comment.length) && (
              <p className="text-12 text-muted" data-testid="feedback-comment-counter">
                {FEEDBACK_COMMENT_MAX - comment.length} {newCopy.scholarshipStep.charsLeft}
              </p>
            )}
          </Field>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={buttonClass("secondary")}
              onClick={() => {
                setRating(null);
                setComment("");
                setStep("course");
              }}
              data-testid="feedback-skip"
            >
              {copy.feedback.skip}
            </button>
            <button
              type="button"
              className={buttonClass("primary")}
              onClick={() => setStep("course")}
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
              <p className="text-12 font-medium text-brand">{newCopy.courseStep.termLabel}</p>
              <p className="text-15 text-foreground">{terms[0].label}</p>
              <p className="text-13 text-muted">{newCopy.courseStep.termConfirm}</p>
            </div>
          ) : (
            <Field label={newCopy.courseStep.pickTerm}>
              <select
                className={inputClass}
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
            </Field>
          )}

          {term && (
            <div className="space-y-2">
              <p className="text-12 font-medium text-brand">{copy.courseStep.pickCourse}</p>
              <div role="radiogroup" aria-label={copy.courseStep.pickCourse} className="space-y-2">
                {cards.map((option) => {
                  const selected = option.courseId === card?.courseId;
                  return (
                    <button
                      key={option.courseId}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`w-full rounded-md border px-3 py-2 text-left transition-colors ${
                        selected ? "border-brand bg-canvas ring-2 ring-gold/60" : "border-line bg-white hover:border-brand"
                      }`}
                      onClick={() => {
                        setCourseId(option.courseId);
                        setSubmitError(null);
                      }}
                      data-testid="course-card"
                      data-course-id={option.courseId}
                    >
                      <span className="block break-words text-15 font-medium text-foreground">
                        {lang === "am" ? option.nameAm : option.nameEn}
                      </span>
                      <span className="block text-12 text-muted">{cardText(option)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <PaymentBlock
            copy={newCopy.courseStep}
            feeText={feeText}
            paymentNote={paymentNote}
            banks={banks}
            bankAccountId={bankAccountId}
            onBankChange={setBankAccountId}
            receipt={receipt}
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
                className={buttonClass("secondary")}
                onClick={() => {
                  setStep("feedback");
                  setSubmitError(null);
                }}
                data-testid="back-to-feedback"
              >
                {newCopy.actions.back}
              </button>
            )}
            <button
              type="button"
              className={buttonClass("primary")}
              onClick={leaveCourseStep}
              disabled={!canLeaveCourse}
              data-testid={considerMe ? "continue-to-scholarship" : "submit-existing-form"}
            >
              {considerMe ? newCopy.actions.continue : busy ? newCopy.actions.submitting : newCopy.actions.submit}
            </button>
          </div>
        </div>
      )}

      {step === "scholarship" && (
        <div className="space-y-4" data-testid="scholarship-step">
          <ScholarshipQuestions copy={newCopy.scholarshipStep} answers={answers} onChange={setAnswer} />
          {errorLine}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={buttonClass("secondary")}
              onClick={() => {
                setStep("course");
                setSubmitError(null);
              }}
              data-testid="back-to-payment"
            >
              {newCopy.actions.back}
            </button>
            <button
              type="button"
              className={buttonClass("primary")}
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
