import { fillText, getMessages, type Lang, type Messages } from "@/i18n";

/**
 * Messages staff send to a student themselves, by copying the text or opening it in their email app
 * (Slice 7). The words are student text, so they live in `src/i18n` (`staffMessages`); this fills
 * them in. Pure: safe in client components.
 */

export type StudentMessageKind = keyof Messages["staffMessages"]["texts"];

export type MessageFacts = {
  name: string;
  courseNameAm: string;
  courseNameEn: string;
  termLabel: string;
  amountDue: number;
  /** The student's payment page, as a full address. */
  link: string;
};

export type MessageText = { subject: string; body: string };

/** What the message box needs: the text in both languages and how to reach the student. */
export type StudentMessage = {
  texts: Record<Lang, MessageText>;
  email: string | null;
  phone: string | null;
};

export function messageTexts(kind: StudentMessageKind, facts: MessageFacts): Record<Lang, MessageText> {
  const text = (lang: Lang): MessageText => {
    const { subject, texts } = getMessages(lang).staffMessages;
    return {
      subject,
      body: fillText(texts[kind], {
        name: facts.name,
        course: lang === "am" ? facts.courseNameAm : facts.courseNameEn,
        term: facts.termLabel,
        amount: facts.amountDue.toLocaleString("en-US"),
        link: facts.link,
      }),
    };
  };
  return { am: text("am"), en: text("en") };
}

/** Opens a new email with the address, subject and text filled in (RFC 6068: UTF-8, lines end in CRLF). */
export function mailtoHref(email: string, { subject, body }: MessageText): string {
  const to = encodeURIComponent(email.trim()).replace(/%40/g, "@");
  const text = body.replace(/\r?\n/g, "\r\n");
  return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
}
