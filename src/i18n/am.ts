// Student-facing text in Amharic. en.ts must have exactly the same keys.
export const am = {
  site: {
    name: "ቅዱስ ፊልጶስ ኮሌጅ",
    parent: "Holy Sophia University",
  },
  languageSwitch: "English",
  forms: {
    notOpenYet: "ይህ ቅጽ ገና አልተከፈተም።",
  },
  pages: {
    registerNew: { title: "የአዲስ ተማሪ ምዝገባ" },
    registerExisting: { title: "የነባር ተማሪ ምዝገባ" },
    lateSubmission: { title: "ዘግይቶ የሚቀርብ ሥራ" },
  },
  support: {
    heading: "እርዳታ ከፈለጉ",
    email: "ኢሜይል",
    phone: "ስልክ",
    telegram: "ቴሌግራም",
  },
  notFoundPage: {
    heading: "ገጹ አልተገኘም።",
    body: "የተሰጠዎትን አገናኝ ያረጋግጡ፣ ወይም ከታች ያሉትን መገኛዎች ይጠቀሙ።",
  },
  newForm: {
    closed: {
      body: "በአሁኑ ሰዓት ለአዲስ ተማሪዎች ምዝገባ ክፍት አይደለም። እርዳታ ከፈለጉ ከታች ያሉትን መገኛዎች ይጠቀሙ።",
      // Instead of the usual closed message on both forms, when the next opening is known.
      opensOn: "የ{term} ምዝገባ በ{date} ይከፈታል። እርዳታ ከፈለጉ ከታች ያሉትን መገኛዎች ይጠቀሙ።",
    },
    steps: {
      basic: "መሰረታዊ መረጃ",
      course: "ኮርስ፣ ክፍያ እና ስኮላርሺፕ",
      scholarship: "የስኮላርሺፕ ጥያቄዎች",
    },
    fields: {
      firstName: "ስም",
      middleName: "የአባት ስም",
      lastName: "የአያት ስም",
      phone: "ስልክ ቁጥር",
      email: "ኢሜይል",
      middleOrLastHint: "የአባት ስም ወይም የአያት ስም ቢያንስ አንዱ ያስፈልጋል።",
    },
    actions: {
      continue: "ቀጥል",
      back: "ተመለስ",
      submit: "አስገባ",
      submitting: "በመላክ ላይ…",
    },
    courseStep: {
      courseLabel: "ኮርስ",
      termLabel: "ተርም",
      termConfirm: "ለዚህ ክፍት ተርም ይመዘገባሉ።",
      pickTerm: "የትኛውን ተርም መመዝገብ ይፈልጋሉ?",
      termCurrent: "በመካሄድ ላይ፣ በ{date} ተጀምሯል",
      termUpcoming: "ቀጣይ፣ በ{date} ይጀምራል",
      feeLabel: "የኮርስ ክፍያ",
      banksHeading: "የባንክ ሂሳቦች",
      banksHint: "ወደ ከታች ከሚታዩት ሂሳቦች አንዱ መክፈል ይችላሉ። መምረጥ አይገደድም።",
      banksEmpty: "በአሁኑ ሰዓት በድረ-ገጹ ላይ የባንክ ሂሳብ የለም። የክፍያ ዝርዝር በሌላ መንገድ ሊጋራ ይችላል።",
      bankCopy: "ቅዳ",
      bankCopied: "ተቀድቷል",
      bankOptional: "ባንክ (አማራጭ)",
      bankNone: "ባንክ አልመረጥኩም",
      receiptLabel: "የክፍያ ደረሰኝ screenshot",
      receiptHint: "JPEG፣ PNG፣ WebP፣ PDF ወይም HEIC፣ ከፍተኛው 10 ሜባ። አንድ ፋይል።",
      receiptReplace: "ቀይር",
      receiptRemove: "አስወግድ",
      receiptUploading: "በመጫን ላይ…",
      receiptReady: "ደረሰኝ ተጭኗል።",
      scholarshipLabel: "ለስኮላርሺፕ እንድታስቡልኝ",
      scholarshipHint: "ካረጋገጡ በኋላ ጥቂት ጥያቄዎችን ይመልሳሉ።",
      scholarshipConfirmTitle: "ለስኮላርሺፕ ማመልከት ይፈልጋሉ?",
      scholarshipConfirmBody:
        "ስኮላርሺፕ የሚሰጠው የኮርስ ክፍያውን በእውነት መሸፈን ለማይችሉ ተማሪዎች ነው። ከተስማሙ ጥቂት አጭር ጥያቄዎችን ይመልሳሉ።",
      scholarshipConfirm: "አዎ፣ ቀጥል",
      scholarshipConfirmCancel: "ተመለስ",
    },
    scholarshipStep: {
      intro: "ስኮላርሺፑን በፍትሃዊ መንገድ እናዳርስ ዘንድ ይህን የስኮላርሺፕ መጠይቅ በታማኝነት ይሙሉ።",
      situation: "የእርስዎ ሁኔታ ምንድን ነው?",
      situationOptions: {
        employed: "ሠራተኛ",
        self_employed: "የራስ ሥራ",
        studying_other: "በሌላ ፕሮግራም ተማሪ",
        not_employed: "ሥራ የሌለኝ",
        other: "ሌላ",
      },
      canPay: "ያለ እገዛ ክፍያውን መሸፈን ይችላሉ?",
      canPayOptions: {
        no: "አይ",
        part: "ከፊሉን ብቻ",
        hardship: "አዎ፣ ግን በጣም ከባድ ይሆንብኛል",
      },
      needReason: "ለዚህ ኮርስ ስኮላርሺፕ ለምን እንደሚያስፈልግዎ ይጻፉ።",
      courseHelp: "ይህን ኮርስ ለመማር ያነሳሳዎት ወይም የፈለጉበት ምክንያት ምንድን ነው?",
      other: "ሊያጋሩን የሚፈልጉት ተጨማሪ መረጃ አለ?",
      charsLeft: "የቀሩ ቁምፊዎች",
    },
    duplicate: {
      message:
        "ይህ ስልክ ወይም ኢሜይል አስቀድሞ ተመዝግቧል። የነባር ተማሪ ቅጽ ይጠቀሙ፣ ወይም እርዳታ ለማግኘት ያግኙን።",
      existingLink: "ወደ የነባር ተማሪ ቅጽ ይሂዱ",
    },
    errors: {
      firstName: "ስምዎን ያስገቡ።",
      middleOrLast: "የአባት ስም ወይም የአያት ስም ያስገቡ።",
      phone: "ቢያንስ 9 አሃዝ ያለው ስልክ ቁጥር ያስገቡ።",
      email: "ትክክለኛ ኢሜይል ያስገቡ።",
      term: "ተርም ይምረጡ።",
      receiptRequired: "የደረሰኝ screenshot ይጫኑ፣ ወይም ለስኮላርሺፕ እንድታስቡልኝ ይምረጡ።",
      receiptType: "የፋይል አይነቱ አይደገፍም። JPEG፣ PNG፣ WebP፣ PDF ወይም HEIC ይጠቀሙ።",
      receiptTooLarge: "ፋይሉ ከ10 ሜባ በላይ ነው። ትንሽ ፋይል ይምረጡ።",
      receiptUploadFailed: "ደረሰኙ አልተጫነም። እንደገና ይሞክሩ።",
      answerQuestion: "ይህን ጥያቄ ይመልሱ።",
      scholarshipIncomplete: "ሁሉንም የስኮላርሺፕ ጥያቄዎች ይመልሱ።",
      scholarshipTooLong: "መልሱ ከ1,000 ቁምፊ በላይ መሆን አይችልም።",
      generic: "አልተሳካም። እንደገና ይሞክሩ።",
    },
    thanks: {
      title: "እናመሰግናለን",
      received: "ምዝገባዎ ተቀብሏል። ማጠቃለያዎ ከታች ይገኛል።",
      statusReceipt: "ደረሰኝዎ ለግምገማ በመጠባበቅ ላይ ነው።",
      statusConfirmed: "ክፍያዎ ተረጋግጧል። እናመሰግናለን።",
      // With a link to the payment page.
      statusUnpaid: "ክፍያዎ ገና አልደረሰንም።",
      // Never with a reason: that stays with staff (owner, 26 Dec 2026).
      statusDeclined: "የላኩት ደረሰኝ ተቀባይነት አላገኘም።",
      uploadReceipt: "ደረሰኝ ይጫኑ",
      statusScholarship: "የስኮላርሺፕ ማመልከቻዎ ተቀብሏል።",
      statusBoth: "ደረሰኝዎ ለግምገማ በመጠባበቅ ላይ ነው፣ የስኮላርሺፕ ማመልከቻዎም ተቀብሏል።",
      readonly: "ይህ ምላሽ ከአሁን በኋላ አይስተካከልም። ማጠቃለያው ከታች ይገኛል።",
      cancelled: "ምዝገባዎ ተሰርዟል።",
      missing: "ይህ አገናኝ አያገለግልም ወይም ምዝገባው ተሰርዟል።",
      summary: {
        name: "ስም",
        phone: "ስልክ",
        email: "ኢሜይል",
        term: "ተርም",
        course: "ኮርስ",
      },
      editResponse: "ምላሽ አስተካክል",
      editHeading: "ምዝገባዎን ያስተካክሉ",
      close: "ዝጋ",
      save: "አስቀምጥ",
      saving: "በማስቀመጥ ላይ…",
      saved: "ለውጦችዎ ተቀምጠዋል።",
      cancel: "ምዝገባ ሰርዝ",
      cancelConfirmTitle: "ምዝገባው ይሰረዝ?",
      cancelConfirmBody: "ይህ ምዝገባ ይሰረዛል። ከፈለጉ በኋላ እንደገና መመዝገብ ይችላሉ።",
      cancelConfirm: "አዎ፣ ሰርዝ",
      cancelAbort: "አይ፣ ይቆይ",
      termClosedHint: "የመረጡት ተርም አሁን ክፍት አይደለም። መረጃ ማስተካከል ወይም መሰረዝ ይችላሉ።",
    },
  },
  existingForm: {
    search: {
      label: "ስምዎ፣ ኢሜይልዎ ወይም ስልክ ቁጥርዎ",
      hint: "የስምዎን ወይም የኢሜይልዎን ቢያንስ 3 ፊደላት፣ ወይም ሙሉ ስልክ ቁጥርዎን ይጻፉ።",
      button: "ፈልግ",
      searching: "በመፈለግ ላይ…",
      tooShort: "ቢያንስ 3 ፊደላት፣ ወይም ሙሉ ስልክ ቁጥርዎን ይጻፉ።",
      resultsHeading: "ለመቀጠል ስምዎን ይጫኑ።",
      refine: "ከ10 በላይ ተማሪዎች ተገኝተዋል። ፍለጋዎን ያስተካክሉ፤ ለምሳሌ ሙሉ ስምዎን ወይም ኢሜይልዎን ይጻፉ።",
      notFound:
        "እርስዎን ማግኘት አልቻልንም። ሌላ አጻጻፍ፣ ኢሜይልዎን ወይም ስልክዎን ይሞክሩ። አዲስ ተማሪ ነዎት? የአዲስ ተማሪ ቅጹን ይጠቀሙ።",
      newFormLink: "ወደ የአዲስ ተማሪ ቅጽ ይሂዱ",
      tooMany: "በጣም ብዙ ፍለጋዎች ተደርገዋል፤ ከጥቂት ደቂቃዎች በኋላ እንደገና ይሞክሩ።",
      error: "የሆነ ችግር ተፈጥሯል። እባክዎ እንደገና ይሞክሩ።",
    },
    picked: {
      registeringAs: "የሚመዘገቡት፦ {student}",
      searchAgain: "እርስዎ አይደሉም? እንደገና ይፈልጉ",
      contactToChange: "መረጃዎን ለመቀየር ከታች ያሉትን መረጃዎች ተጠቅመው ያግኙን።",
    },
    steps: {
      feedback: "ስለ ወሰዱት ኮርስ አስተያየት",
    },
    feedback: {
      question: "{course} እንዴት ነበር?",
      scale: "1 = ደካማ · 5 = በጣም ጥሩ",
      comment: "ልናሻሽለው የምንችለው ነገር አለ?",
      skip: "ዝለል",
    },
    courseStep: {
      pickCourse: "ኮርስ ይምረጡ",
      cardNext: "በፕሮግራሙ ውስጥ ቀጣዩ ኮርስ",
      cardAgain: "ይህን ኮርስ እንደገና ይውሰዱ",
      cardStarter: "በፕሮግራሙ ውስጥ የመጀመሪያው ኮርስ",
      hasScholarshipLabel: "ከቅዱስ ፊልጶስ ኮሌጅ ስኮላርሺፕ አለኝ",
      hasScholarshipWarning:
        "ስኮላርሺፕዎ የጸደቀ ከሆነ ብቻ ይህን ይምረጡ። በመዝገባችን ላይ ስኮላርሺፕ ካልተገኘ፣ እስኪከፍሉ ድረስ ምዝገባዎ ይቆያል።",
      hasScholarshipConfirmTitle: "እርግጠኛ ነዎት ስኮላርሺፕ አለዎት?",
      hasScholarshipConfirmBody:
        "ቅዱስ ፊልጶስ ኮሌጅ ስኮላርሺፕ ያጸደቀልዎ ከሆነ ብቻ ያረጋግጡ። በመዝገባችን ላይ ስኮላርሺፕ ካልተገኘ፣ እስኪከፍሉ ድረስ ምዝገባዎ ይቆያል።",
      hasScholarshipConfirm: "አዎ፣ እርግጠኛ ነኝ",
    },
    errors: {
      course: "ኮርስ ይምረጡ።",
      receiptRequired: "የደረሰኝ screenshot ይጫኑ።",
      choiceChanged: "ይህ ምርጫ አሁን አይገኝም። እባክዎ እንደገና ይምረጡ።",
    },
    thanks: {
      statusClaim: "ስኮላርሺፕዎን እናረጋግጣለን።",
      untickNeedsReceipt: "ምልክቱን ለማንሳት የክፍያ ደረሰኝዎን screenshot ከታች ይጫኑ።",
      expired: "ይህ ምላሽ ከአሁን በኋላ አይስተካከልም።",
    },
    blocks: {
      finished: "በፕሮግራሙ ያሉትን ኮርሶች በሙሉ አጠናቀዋል።",
      alreadyRegistered: "ለዚህ ተርም አስቀድመው ተመዝግበዋል ({course})።",
      // While no term is open for them, and theirs is going to open.
      registeredAhead: "ለ{term} አስቀድመው ተመዝግበዋል ({course})።",
      closed: "በአሁኑ ሰዓት ምዝገባ ክፍት አይደለም። እርዳታ ከፈለጉ ከታች ያሉትን መገኛዎች ይጠቀሙ።",
    },
  },
  paymentPage: {
    title: "የኮርስ ክፍያ",
    send: "ደረሰኙን ይላኩ",
  },
};

export type Messages = typeof am;

/**
 * What staff send to a student by email, Telegram or SMS (`staff-message-texts.ts` fills it in).
 * Not part of `am`: a student page carries every text of `am` in its page data, and the reasons for
 * a decline must never be there. Only for the server: use it through `staff-message-texts.ts`.
 */
export const amStaffMessages = {
  subject: "የኮርስ ክፍያ · St. Philip College",
  /** Of a message that isn't about a payment. */
  courseSubject: "{course} · St. Philip College",
  texts: {
    paymentApproved: "ሰላም {name}፣ ለ{course} ({term}) የከፈሉት ክፍያ ተረጋግጧል። እናመሰግናለን።",
    paymentDeclined:
      "ሰላም {name}፣ ለ{course} ({term}) የላኩት የክፍያ ደረሰኝ ተቀባይነት አላገኘም። ምክንያት፦ {reason} አዲስ የደረሰኝ screenshot በዚህ ሊንክ ይጫኑ፦ {link}",
    notPaidYet:
      "ሰላም {name}፣ ለ{course} ({term}) ተመዝግበዋል፣ ክፍያዎ ግን ገና አልደረሰንም። {amount} ብር ከፍለው የደረሰኝ screenshot በዚህ ሊንክ ይጫኑ፦ {link}",
    noScholarship:
      "ሰላም {name}፣ ለ{course} ({term}) ስኮላርሺፕ እንዳለዎት ገልጸዋል፣ ነገር ግን በመዝገባችን ላይ አላገኘነውም። ምዝገባዎ እንዲቀጥል {amount} ብር ከፍለው የደረሰኝ screenshot በዚህ ሊንክ ይጫኑ፦ {link} ስህተት ከመሰለዎት ያነጋግሩን።",
    scholarshipDoesntCover:
      "ሰላም {name}፣ የ{course} ({term}) ክፍያዎ በስኮላርሺፕዎ አይሸፈንም። ምዝገባዎ እንዲቀጥል {amount} ብር ከፍለው የደረሰኝ screenshot በዚህ ሊንክ ይጫኑ፦ {link} ስህተት ከመሰለዎት ያነጋግሩን።",
    enrolledOnHsu:
      "ሰላም {name}፣ ለ{course} ({term}) በHSU ተመዝግበዋል። ኮርሱ በ{date} ይጀምራል። ኮርሱን ለማግኘት በዚህ ሊንክ ይግቡ፦ https://learn.holysophia.net",
    registrationCancelled: "ሰላም {name}፣ ለ{course} ({term}) ያደረጉት ምዝገባ ተሰርዟል። ጥያቄ ካለዎት ያነጋግሩን።",
    scholarshipApproved:
      "ሰላም {name}፣ ለ{course} ({term}) ያቀረቡት የስኮላርሺፕ ማመልከቻ ተቀባይነት አግኝቷል። ለዚህ ኮርስ ምንም መክፈል አይጠበቅብዎትም። እንኳን ደስ አለዎት።",
    /** Given directly, or it goes on with the next course. */
    scholarshipCovers: "ሰላም {name}፣ የ{course} ({term}) ክፍያዎ በስኮላርሺፕዎ ተሸፍኗል። ለዚህ ኮርስ ምንም መክፈል አይጠበቅብዎትም።",
    /** Declined, and the student still has to pay. */
    scholarshipDeclined:
      "ሰላም {name}፣ ለ{course} ({term}) ያቀረቡት የስኮላርሺፕ ማመልከቻ በዚህ ጊዜ ተቀባይነት አላገኘም። ምዝገባዎ እንዲቀጥል {amount} ብር ከፍለው የደረሰኝ screenshot በዚህ ሊንክ ይጫኑ፦ {link}",
    /** Declined, and their receipt is the payment. */
    scholarshipDeclinedWithReceipt:
      "ሰላም {name}፣ ለ{course} ({term}) ያቀረቡት የስኮላርሺፕ ማመልከቻ በዚህ ጊዜ ተቀባይነት አላገኘም። አስቀድመው የላኩት ደረሰኝ እንደ ክፍያዎ ይገመገማል፣ እንደገና መክፈል አያስፈልግዎትም።",
  },
  /** Left out of `enrolledOnHsu` once the term has started. */
  startSentence: "ኮርሱ በ{date} ይጀምራል።",
  /** For a student who is new to HSU, `enrolledOnHsu` has the second instead of the first. */
  signInSentence: "ኮርሱን ለማግኘት በዚህ ሊንክ ይግቡ፦",
  signInSentenceNewToHsu:
    "HSU username-ዎን፣ እንዲሁም password የሚፈጥሩበትን ሊንክ በኢሜይል ልኮልዎታል። እባክዎ ኢሜይልዎን ይመልከቱ፣ spam ውስጥም ይፈልጉ። ከዚያ ኮርሱን ለማግኘት በዚህ ሊንክ ይግቡ፦",
  /** Left out of `paymentDeclined` when staff wrote their own words: those are never sent. */
  reasonSentence: "ምክንያት፦ {reason}",
  /** The ready reasons for a decline. The keys are stored (`PaymentSubmission.reviewReason`): never rename one. */
  declineReasons: {
    lessThanFee: "የተከፈለው መጠን ከኮርሱ ክፍያ ያነሰ ነው። የቀረውን ከፍለው የዚያን ደረሰኝ ይጫኑ።",
    unreadable: "ደረሰኙ በግልጽ አይነበብም።",
    notAReceipt: "የተጫነው ፋይል የክፍያ ደረሰኝ አይደለም።",
    notArrived: "ክፍያው ወደ ሂሳባችን አልገባም።",
  },
};

export type StaffMessages = typeof amStaffMessages;
