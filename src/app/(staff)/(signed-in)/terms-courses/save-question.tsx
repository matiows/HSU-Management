"use client";

import { useEffect, useRef } from "react";
import { Dialog, buttonClass } from "@/components/form-parts";
import { questionKey, type Overlap, type QuestionLine, type SaveQuestion } from "@/lib/save-question-rules";

/** The sentences of a question, each about one term. */
export function QuestionLines({ lines }: { lines: QuestionLine[] }) {
  return lines.map(({ term, text }) => (
    <p key={`${term}${text}`} data-testid="question-line">
      {term && <span className="font-medium">{term} </span>}
      {text}
    </p>
  ));
}

export function OverlapList({ overlaps }: { overlaps: Overlap[] }) {
  return (
    <>
      <ul className="list-disc space-y-0.5 pl-4">
        {overlaps.map((overlap) => (
          <li key={overlap.label}>
            <span className="font-medium">{overlap.label}</span>
            <span className="text-muted">: {overlap.description}</span>
          </li>
        ))}
      </ul>
      <p className="text-muted">Students will choose between the open terms. The other term stays as it is.</p>
    </>
  );
}

/** Sends the form again with what the Admin has just read, so the server saves only that. */
export function ConfirmButton({
  question,
  className,
  onClick,
  children,
}: {
  question: SaveQuestion;
  className: string;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <button type="submit" name="confirmed" value={questionKey(question)} onClick={onClick} className={className}>
      {children}
    </button>
  );
}

/**
 * The popup before a save, inside the form it belongs to. It opens by itself when the server
 * asks; nothing is saved until the Admin confirms. `children`: what is always said, after the rest.
 */
export function QuestionDialog({
  question,
  title,
  lines,
  confirm,
  danger = false,
  children,
}: {
  question: SaveQuestion;
  title: string;
  lines: QuestionLine[];
  confirm: string;
  danger?: boolean;
  children?: React.ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, [question]);
  const close = () => dialog.current?.close();
  return (
    // Own wrapper: the form's `space-y-*` margins would otherwise override the dialog's centring.
    <div>
      <Dialog dialogRef={dialog} title={title} width="max-w-md">
        <QuestionLines lines={lines} />
        {question.overlaps.length > 0 && (
          <div className="space-y-2">
            <p className="font-medium">Another term is then open at the same time:</p>
            <OverlapList overlaps={question.overlaps} />
          </div>
        )}
        {children}
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button type="button" onClick={close} className={buttonClass("secondary")}>
            Cancel
          </button>
          <ConfirmButton question={question} onClick={close} className={buttonClass(danger ? "danger" : "primary")}>
            {confirm}
          </ConfirmButton>
        </div>
      </Dialog>
    </div>
  );
}
