import type { Messages, StaffMessages } from "./am";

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
    lateSubmission: { title: "Late submission" },
  },
  support: {
    heading: "Need help?",
    email: "Email",
    phone: "Phone",
    telegram: "Telegram",
  },
  notFoundPage: {
    heading: "Page not found.",
    body: "Check the link you were given, or use the contacts below.",
  },
  newForm: {
    closed: {
      body: "Registration is not open for new students right now. If you need help, use the contacts below.",
      opensOn: "Registration for {term} opens on {date}. If you need help, use the contacts below.",
    },
    steps: {
      basic: "Basic information",
      course: "Course, payment and scholarship",
      scholarship: "Scholarship questions",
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
      termCurrent: "Current, started {date}",
      termUpcoming: "Upcoming, starts {date}",
      feeLabel: "Course fee",
      banksHeading: "Bank accounts",
      banksHint: "You can pay into one of the accounts below. Choosing a bank is optional.",
      banksEmpty: "No bank accounts are listed on the site right now. Payment details may be shared another way.",
      bankCopy: "Copy",
      bankCopied: "Copied",
      bankOptional: "Bank (optional)",
      bankNone: "No bank selected",
      receiptLabel: "Screenshot of payment receipt",
      receiptHint: "JPEG, PNG, WebP, PDF or HEIC, max 10 MB. One file.",
      receiptReplace: "Replace",
      receiptRemove: "Remove",
      receiptUploading: "Uploading…",
      receiptReady: "Receipt uploaded.",
      scholarshipLabel: "Consider me for a scholarship",
      scholarshipHint: "If you confirm, you will answer a few short questions.",
      scholarshipConfirmTitle: "Apply for a scholarship?",
      scholarshipConfirmBody:
        "Scholarships are for students who truly cannot cover the course fee. If you confirm, you’ll answer a few short questions.",
      scholarshipConfirm: "Yes, continue",
      scholarshipConfirmCancel: "Cancel",
    },
    scholarshipStep: {
      intro: "Fill out this scholarship questionnaire honestly so we can award scholarships fairly.",
      situation: "What is your situation?",
      situationOptions: {
        employed: "Employed",
        self_employed: "Self-employed",
        studying_other: "Studying (other program)",
        not_employed: "Not employed",
        other: "Other",
      },
      canPay: "Can you pay the course fee without help?",
      canPayOptions: {
        no: "No",
        part: "Only part of it",
        hardship: "Yes, but it would be a serious hardship",
      },
      needReason: "Briefly explain why you need a scholarship for this course.",
      courseHelp: "What inspired you to take this course, or what is your reason for wanting to study it?",
      other: "Is there additional information you would like to share with us?",
      charsLeft: "characters left",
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
      receiptRequired: "Upload a screenshot of a receipt, or tick “consider me for a scholarship”.",
      receiptType: "That file type is not allowed. Use JPEG, PNG, WebP, PDF or HEIC.",
      receiptTooLarge: "That file is over 10 MB. Choose a smaller file.",
      receiptUploadFailed: "The receipt could not be uploaded. Please try again.",
      answerQuestion: "Answer this question.",
      scholarshipIncomplete: "Please answer all scholarship questions.",
      scholarshipTooLong: "Keep each answer under 1,000 characters.",
      generic: "Something went wrong. Please try again.",
    },
    thanks: {
      title: "Thank you",
      received: "Your registration was received. A short summary is below.",
      statusReceipt: "Your receipt is pending review.",
      statusConfirmed: "Your payment is confirmed. Thank you.",
      statusUnpaid: "We haven't received your payment yet.",
      statusDeclined: "The receipt you sent wasn't accepted.",
      uploadReceipt: "Upload a receipt",
      statusScholarship: "Your scholarship application was received.",
      statusBoth: "Your receipt is pending review, and your scholarship application was received.",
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
      editHeading: "Edit your registration",
      close: "Close",
      save: "Save",
      saving: "Saving…",
      saved: "Your changes were saved.",
      cancel: "Cancel registration",
      cancelConfirmTitle: "Cancel this registration?",
      cancelConfirmBody: "This registration will be removed. You can register again later if you need to.",
      cancelConfirm: "Yes, cancel",
      cancelAbort: "Keep it",
      termClosedHint: "Your chosen term is no longer open. You can still update your details or cancel.",
    },
  },
  existingForm: {
    search: {
      label: "Your name, email or phone number",
      hint: "Type at least 3 letters of your name or email, or your full phone number.",
      button: "Search",
      searching: "Searching…",
      tooShort: "Type at least 3 letters, or your full phone number.",
      resultsHeading: "Click your name to continue.",
      refine: "More than 10 students match. Refine your search, for example with your full name or email.",
      notFound:
        "We couldn't find you. Try another spelling, your email or your phone. New here? Use the New student form.",
      newFormLink: "Go to the New student form",
      tooMany: "Too many searches, try again in a few minutes.",
      error: "Something went wrong. Please try again.",
    },
    picked: {
      registeringAs: "Registering as {student}",
      searchAgain: "Not you? Search again",
      contactToChange: "To change your details, use the details below to contact us.",
    },
    steps: {
      feedback: "Feedback on your last course",
    },
    feedback: {
      question: "How was {course}?",
      scale: "1 = poor · 5 = excellent",
      comment: "Anything we could improve?",
      skip: "Skip",
    },
    courseStep: {
      pickCourse: "Choose your course",
      cardNext: "The next course in the program",
      cardAgain: "Take this course again",
      cardStarter: "The first course in the program",
      hasScholarshipLabel: "I already have a scholarship from St. Philip College",
      hasScholarshipWarning:
        "Only tick this if your scholarship was approved. If we find no scholarship on file, your registration stays on hold until you pay.",
      hasScholarshipConfirmTitle: "Are you sure you have a scholarship?",
      hasScholarshipConfirmBody:
        "Only confirm if St. Philip College approved a scholarship for you. If we find no scholarship on file, your registration stays on hold until you pay.",
      hasScholarshipConfirm: "Yes, I'm sure",
    },
    errors: {
      course: "Choose a course.",
      receiptRequired: "Upload a screenshot of a receipt.",
      choiceChanged: "That choice is no longer available. Please choose again.",
    },
    thanks: {
      statusClaim: "We'll check your scholarship.",
      untickNeedsReceipt: "To untick this, upload a screenshot of your payment receipt below.",
      expired: "This response can no longer be edited.",
    },
    blocks: {
      finished: "You've finished all courses in the program.",
      alreadyRegistered: "You're already registered for this term ({course}).",
      registeredAhead: "You're already registered for {term} ({course}).",
      closed: "Registration is not open right now. If you need help, use the contacts below.",
    },
  },
  paymentPage: {
    title: "Course payment",
    send: "Send receipt",
  },
};

export const enStaffMessages: StaffMessages = {
  subject: "Course payment · St. Philip College",
  courseSubject: "{course} · St. Philip College",
  texts: {
    paymentApproved: "Hello {name}, your payment for {course} ({term}) is confirmed. Thank you.",
    paymentDeclined:
      "Hello {name}, the receipt you sent for {course} ({term}) wasn't accepted. Reason: {reason} Upload a new receipt screenshot with this link: {link}",
    notPaidYet:
      "Hello {name}, you're registered for {course} ({term}), but we haven't received your payment yet. Pay {amount} birr and upload a receipt screenshot with this link: {link}",
    noScholarship:
      "Hello {name}, you told us you have a scholarship for {course} ({term}), but we couldn't find it in our records. To continue your registration, pay {amount} birr and upload a receipt screenshot with this link: {link} If you think this is a mistake, contact us.",
    scholarshipDoesntCover:
      "Hello {name}, your scholarship doesn't cover {course} ({term}). To continue your registration, pay {amount} birr and upload a receipt screenshot with this link: {link} If you think this is a mistake, contact us.",
    enrolledOnHsu:
      "Hello {name}, you're enrolled in {course} ({term}) on HSU. The course starts on {date}. Sign in here to find it: https://learn.holysophia.net",
    registrationCancelled:
      "Hello {name}, your registration for {course} ({term}) has been cancelled. If you have any questions, contact us.",
    scholarshipApproved:
      "Hello {name}, your scholarship application for {course} ({term}) was approved. You don't have to pay anything for this course. Congratulations.",
    scholarshipCovers: "Hello {name}, your scholarship covers {course} ({term}). You don't have to pay anything for this course.",
    scholarshipDeclined:
      "Hello {name}, your scholarship application for {course} ({term}) wasn't approved this time. To keep your registration, pay {amount} birr and upload the receipt screenshot with this link: {link}",
    scholarshipDeclinedWithReceipt:
      "Hello {name}, your scholarship application for {course} ({term}) wasn't approved this time. The receipt you already sent will be reviewed as your payment, so you don't need to pay again.",
  },
  startSentence: "The course starts on {date}.",
  signInSentence: "Sign in here to find it:",
  signInSentenceNewToHsu:
    "HSU has emailed you your username and a link to create your password. Please check your email, including the spam folder. Then sign in here to find your course:",
  reasonSentence: "Reason: {reason}",
  declineReasons: {
    lessThanFee: "The amount is less than the fee. Pay the rest and upload that receipt.",
    unreadable: "The receipt can't be read clearly.",
    notAReceipt: "The file isn't a payment receipt.",
    notArrived: "The payment hasn't reached our account.",
  },
};
