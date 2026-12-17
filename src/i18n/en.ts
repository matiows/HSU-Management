import type { Messages } from "./am";

export const en: Messages = {
  site: {
    name: "St. Philip College",
    parent: "Holy Sophia University",
  },
  languageSwitch: "አማርኛ",
  forms: {
    notOpenYet: "This form is not open yet.",
  },
  pages: {
    registerNew: { title: "New student registration" },
    registerExisting: { title: "Existing student registration" },
    scholarship: { title: "Scholarship application" },
    lateSubmission: { title: "Late submission" },
  },
  support: {
    heading: "Need help?",
    email: "Email",
    phone: "Phone",
    telegram: "Telegram",
  },
  newForm: {
    closed: {
      body: "Registration is not open for new students right now. If you need help, use the contacts below.",
    },
    steps: {
      basic: "Basic information",
      course: "Course and term",
    },
    fields: {
      firstName: "First name",
      middleName: "Middle name",
      lastName: "Last name",
      phone: "Phone number",
      email: "Email",
      middleOrLastHint: "Enter at least a middle name or a last name.",
    },
    actions: {
      continue: "Continue",
      back: "Back",
      submit: "Submit",
      submitting: "Submitting…",
    },
    courseStep: {
      courseLabel: "Course",
      termLabel: "Term",
      termConfirm: "You will register for this open term.",
      pickTerm: "Which open term do you want to register for?",
    },
    duplicate: {
      message:
        "We already have a student with this phone or email. Use the Existing student form, or contact support.",
      existingLink: "Go to the Existing student form",
    },
    errors: {
      firstName: "Enter your first name.",
      middleOrLast: "Enter your middle name or last name.",
      phone: "Enter a phone number with at least 9 digits.",
      email: "Enter a valid email address.",
      term: "Choose a term.",
      generic: "Something went wrong. Please try again.",
    },
    thanks: {
      title: "Thank you",
      received: "Your registration was received. A short summary is below.",
      readonly: "This response can no longer be edited. The summary is below.",
      cancelled: "Your registration was cancelled.",
      missing: "This link is no longer valid, or the registration was cancelled.",
      summary: {
        name: "Name",
        phone: "Phone",
        email: "Email",
        term: "Term",
        course: "Course",
      },
      editResponse: "Edit response",
      save: "Save",
      saving: "Saving…",
      cancel: "Cancel registration",
      cancelConfirmTitle: "Cancel this registration?",
      cancelConfirmBody: "This registration will be removed. You can register again later if you need to.",
      cancelConfirm: "Yes, cancel",
      cancelAbort: "Keep it",
      termStillOpen: "Open terms",
      termClosedHint: "Your chosen term is no longer open. You can still update your details or cancel.",
    },
  },
};
