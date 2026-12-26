"use client";

import { Check, Copy, Mail } from "lucide-react";
import { useState } from "react";
import { buttonClass, Field, FormActions, textareaClass } from "@/components/form-parts";
import type { Lang } from "@/i18n";
import { contactOrNotOnFile } from "@/lib/student-directory-rules";
import { mailtoHref, type StudentMessage } from "@/lib/student-message-rules";

const LANGUAGES: readonly { value: Lang; label: string }[] = [
  { value: "am", label: "Amharic" },
  { value: "en", label: "English" },
];

/**
 * A ready message to a student, which staff send themselves: they can edit it, copy it, or open it
 * in their email app. Each language keeps its own text, so switching never loses an edit. Without
 * an email address there is only Copy, with the phone number.
 */
export function StudentMessageBox({ message }: { message: StudentMessage }) {
  const { texts, email, phone } = message;
  const [lang, setLang] = useState<Lang>("am");
  const [bodies, setBodies] = useState<Record<Lang, string>>({ am: texts.am.body, en: texts.en.body });
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { subject } = texts[lang];
  const body = bodies[lang];
  const copied = copiedText === body;

  async function copy() {
    setError(null);
    try {
      await navigator.clipboard.writeText(body);
      setCopiedText(body);
    } catch {
      // Some browsers block the clipboard: never claim "Copied".
      setCopiedText(null);
      setError("Your browser didn't allow copying. Select the text and copy it yourself.");
    }
  }

  return (
    <div className="space-y-3" data-testid="student-message-box">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <dl className="min-w-0 space-y-0.5">
          <ContactLine label={email ? "Email" : "Phone"} value={email ?? contactOrNotOnFile(phone)} />
          {email && <ContactLine label="Subject" value={subject} />}
        </dl>
        <div role="group" aria-label="Language of the message" className="flex gap-1">
          {LANGUAGES.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              aria-pressed={lang === value}
              onClick={() => setLang(value)}
              className={buttonClass("secondary", lang === value ? "!border-brand" : "!border-transparent !text-muted", "sm")}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <Field label="Message">
        <textarea
          lang={lang}
          rows={9}
          className={textareaClass}
          value={body}
          onChange={(event) => {
            setBodies({ ...bodies, [lang]: event.target.value });
            setError(null);
          }}
        />
      </Field>
      <FormActions error={error}>
        <button type="button" onClick={copy} className={buttonClass("primary")}>
          {copied ? <Check aria-hidden className="size-3.5 text-success" /> : <Copy aria-hidden className="size-3.5" />}
          {copied ? "Copied" : "Copy message"}
        </button>
        {email && (
          <a href={mailtoHref(email, { subject, body })} className={buttonClass("secondary")}>
            <Mail aria-hidden className="size-3.5" />
            Open in email app
          </a>
        )}
      </FormActions>
    </div>
  );
}

function ContactLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 gap-1.5">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-brand [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );
}
