import React, {useEffect, useMemo, useRef, useState} from 'react';
import {api} from '../../lib/api';
import {getActiveAuthUser} from '../../lib/betaSession';
import {
  buildCallWhatsAppHandoffUrl,
  buildPreBookingWhatsAppUrl,
  formatBirthDateReadable,
  formatBirthTimeReadable,
  formatGenderReadable,
  isMobileUserAgent,
  type BookingWhatsAppLang,
} from '../../lib/callWhatsAppHandoff';
import {
  buildCallIcs,
  downloadIcsFile,
  formatIstDateTime,
  formatTimeUntilJoinWindow,
  isJoinCallEnabled,
  isSafeHttpsUrl,
} from '../../lib/ics';
import {isPreviewDevEnvironment} from '../../lib/previewEnv';
import {ASTROLOGER_CALL_OFFER} from '../../lib/pricingCatalog';
import {useAppStore} from '../../store/useAppStore';
import type {
  CallBirthDetails,
  CallBirthGender,
  CallBookingEligibilityResponse,
  CallLanguage,
  CallRequestRecord,
  CallTimeWindow,
  CallWindowSlot,
} from '../../types/divtara';
import {SUPPORT_WHATSAPP} from '../../../config/brand';
import {Icon} from '../SvgSprites';
import {WhatsAppIcon} from '../WhatsAppIcon';

const CALL_DRAFT_STORAGE_KEY = 'divyantar_call_draft_v1';
const STAY_HELP_DELAY_MS = 60_000;

function triggerExternalLinkOpen(url: string): void {
  if (typeof document === 'undefined') return;
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

const CALL_SLOTS: CallWindowSlot[] = ['Morning', 'Afternoon', 'Evening'];
const DEFAULT_CALL_LANGUAGES: CallLanguage[] = ['English', 'Hindi', 'Hinglish', 'Marathi'];
const VALID_CALL_LANGUAGE_SET = new Set<string>(DEFAULT_CALL_LANGUAGES);
const VALID_GENDERS = new Set<CallBirthGender>([
  'female',
  'male',
  'non_binary',
  'prefer_not_to_say',
]);

type TopicKey = 'career' | 'marriage' | 'finance' | 'family' | 'health' | 'general';

function formatIsoDateOffset(daysFromToday: number): string {
  const dt = new Date(Date.now() + daysFromToday * 24 * 60 * 60 * 1000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(dt);
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

function formatReadableDate(isoDate: string, lang: BookingWhatsAppLang): string {
  const dt = new Date(`${isoDate}T06:00:00Z`);
  if (Number.isNaN(dt.getTime())) return isoDate;
  return new Intl.DateTimeFormat(lang === 'hi' ? 'hi-IN' : 'en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(dt);
}

interface StoredCallDraft {
  windows: CallTimeWindow[];
  language: CallLanguage;
  topic: TopicKey | '';
  question: string;
  birthName: string;
  birthDob: string;
  birthTob: string;
  birthTimeUnknown: boolean;
  birthPob: string;
  birthGender: CallBirthGender | '';
}

function loadStoredCallDraft(minDate: string): Partial<StoredCallDraft> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(CALL_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredCallDraft>;
    const validWindows = Array.isArray(parsed.windows)
      ? parsed.windows
          .filter(
            (w): w is CallTimeWindow =>
              Boolean(w) &&
              typeof w.date === 'string' &&
              /^\d{4}-\d{2}-\d{2}$/.test(w.date) &&
              w.date >= minDate &&
              CALL_SLOTS.includes(w.slot as CallWindowSlot)
          )
          .slice(0, 3)
      : [];
    const language =
      typeof parsed.language === 'string' && VALID_CALL_LANGUAGE_SET.has(parsed.language)
        ? (parsed.language as CallLanguage)
        : undefined;
    const birthGender =
      typeof parsed.birthGender === 'string' && VALID_GENDERS.has(parsed.birthGender as CallBirthGender)
        ? (parsed.birthGender as CallBirthGender)
        : '';
    return {
      windows: validWindows.length >= 2 ? validWindows : undefined,
      language,
      topic: typeof parsed.topic === 'string' ? (parsed.topic as TopicKey | '') : '',
      question: typeof parsed.question === 'string' ? parsed.question.slice(0, 300) : undefined,
      birthName: typeof parsed.birthName === 'string' ? parsed.birthName.slice(0, 80) : undefined,
      birthDob: typeof parsed.birthDob === 'string' ? parsed.birthDob.slice(0, 10) : undefined,
      birthTob: typeof parsed.birthTob === 'string' ? parsed.birthTob.slice(0, 5) : undefined,
      birthTimeUnknown:
        typeof parsed.birthTimeUnknown === 'boolean' ? parsed.birthTimeUnknown : undefined,
      birthPob: typeof parsed.birthPob === 'string' ? parsed.birthPob.slice(0, 120) : undefined,
      birthGender,
    };
  } catch {
    return null;
  }
}

function saveStoredCallDraft(draft: StoredCallDraft): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(CALL_DRAFT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage errors
  }
}

function clearStoredCallDraft(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(CALL_DRAFT_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function normalizeGenderFromState(raw: string | null | undefined): CallBirthGender | '' {
  if (!raw) return '';
  return VALID_GENDERS.has(raw as CallBirthGender) ? (raw as CallBirthGender) : '';
}

interface GuideCopyPack {
  pageTitle: string;
  heroOneLiner: string;
  includedHeading: string;
  includedPoints: [string, string, string];
  priceBannerLabel: (price: string) => string;
  priceBannerSub: string;
  entitlementBannerLabel: string;
  entitlementBannerSub: string;
  howItWorksHeading: string;
  howItWorksSteps: [string, string, string];
  formHeading: string;
  formHeadingEntitled: string;
  windowsHeading: string;
  optionLabel: string;
  removeBtn: string;
  addThirdBtn: string;
  topicLabel: string;
  topics: Record<TopicKey, string>;
  questionLabel: string;
  questionPlaceholder: string;
  birthSectionHeading: string;
  birthSectionSub: string;
  birthNameLabel: string;
  birthNamePlaceholder: string;
  birthDobLabel: string;
  birthTobLabel: string;
  birthTimeUnknownLabel: string;
  birthPobLabel: string;
  birthPobPlaceholder: string;
  birthGenderLabel: string;
  birthGenderOptions: Array<{value: CallBirthGender | ''; label: string}>;
  languageLabel: string;
  languageChipLabels: Record<CallLanguage, string>;
  payAndBookCta: (price: string) => string;
  payingCta: string;
  bookIncludedCta: string;
  completePaidCta: string;
  sendingCta: string;
  comingSoonCta: string;
  preBookingPrompt: string;
  preBookingLinkLabel: string;
  checkoutHelpTitle: string;
  checkoutHelpBody: string;
  tryAgainBtn: string;
  askWhatsAppBtn: string;
  stayHelpText: string;
  dismissLabel: string;
  faqHeading: string;
  faqs: Array<{q: string; a: string}>;
  errQuestionShort: string;
  errQuestionLong: string;
  errWindowsCount: string;
  errDateInvalid: (n: number) => string;
  errDatePast: (n: number) => string;
  errSlotInvalid: (n: number) => string;
  errDistinctWindows: string;
  errLanguage: string;
  errBirthName: string;
  errBirthDob: string;
  errBirthTob: string;
  errBirthPob: string;
  slotLabels: Record<CallWindowSlot, string>;
  confirmingKicker: string;
  requestedKicker: string;
  confirmingChip: string;
  requestedChip: string;
  confirmationTitlePaid: (price: string) => string;
  confirmationTitleIncluded: string;
  confirmationWhatsAppNote: string;
  sendDetailsWhatsAppBtn: string;
  summaryBookingId: string;
  summaryPayment: string;
  summaryWindows: string;
  summaryLanguage: string;
  summaryQuestion: string;
  summaryBirthDetails: string;
  summaryBirthName: string;
  summaryBirthDob: string;
  summaryBirthTob: string;
  summaryBirthPob: string;
  summaryBirthGender: string;
  paymentPaidLabel: (amt: number, orderId?: string | null) => string;
  paymentEntitlementLabel: string;
  refreshBtn: string;
  checkingBtn: string;
  statusUpdatedToast: string;
  confirmedKicker: string;
  scheduledChip: string;
  durationWith: (mins: number, guide: string | null, lang: string) => string;
  joinCallBtn: string;
  addCalendarBtn: string;
  calendarDownloadedToast: string;
  joinReadyHint: string;
  completedKicker: string;
  completedChip: string;
  nextStepHeading: string;
  defaultNextStep: string;
  bookAnotherBtn: string;
  cancelledKicker: string;
  cancelledHeading: string;
  cancelledFallback: string;
  pickNewWindowsBtn: string;
}

const GUIDE_COPY: Record<BookingWhatsAppLang, GuideCopyPack> = {
  en: {
    pageTitle: 'Astrologer Call',
    heroOneLiner: '30 minutes, one-on-one with an experienced astrologer, about your own chart.',
    includedHeading: 'What is included',
    includedPoints: [
      'Your full birth chart read before the call',
      'Time for all your questions on one topic or several',
      'Clear timing and next steps you can act on',
    ],
    priceBannerLabel: (price) => `${price} for 30 minutes (inclusive)`,
    priceBannerSub:
      'Secure payment via Razorpay. Sessions can be rescheduled (no refunds once booked).',
    entitlementBannerLabel: '1 session included in your pack',
    entitlementBannerSub: 'Pick your preferred times and confirm your birth details below.',
    howItWorksHeading: 'How it works',
    howItWorksSteps: [
      'Pick a time that suits you',
      'Pay INR 1,000',
      "Confirm on WhatsApp and we'll call you",
    ],
    formHeading: 'Your session details',
    formHeadingEntitled: 'Confirm your included session details',
    windowsHeading: 'Preferred date & time windows (IST)',
    optionLabel: 'Option',
    removeBtn: 'Remove',
    addThirdBtn: '+ Add a 3rd window (optional)',
    topicLabel: 'Topic (optional)',
    topics: {
      career: 'Career',
      marriage: 'Marriage / Love',
      finance: 'Finance',
      family: 'Family',
      health: 'Health',
      general: 'General',
    },
    questionLabel: 'Your question for the astrologer',
    questionPlaceholder: 'What would you like to discuss on this call?',
    birthSectionHeading: 'Birth details for your chart',
    birthSectionSub:
      'Pre-filled from your saved profile. Confirm or edit before paying so the astrologer prepares the right chart.',
    birthNameLabel: 'Full name',
    birthNamePlaceholder: 'Your name',
    birthDobLabel: 'Date of birth',
    birthTobLabel: 'Time of birth',
    birthTimeUnknownLabel: 'Time not known',
    birthPobLabel: 'Place of birth (city, state)',
    birthPobPlaceholder: 'e.g. Pune, Maharashtra',
    birthGenderLabel: 'Gender (optional)',
    birthGenderOptions: [
      {value: '', label: 'Select (optional)'},
      {value: 'female', label: 'Female'},
      {value: 'male', label: 'Male'},
      {value: 'non_binary', label: 'Non-binary'},
      {value: 'prefer_not_to_say', label: 'Prefer not to say'},
    ],
    languageLabel: 'Preferred call language',
    languageChipLabels: {
      English: 'English',
      Hindi: 'Hindi',
      Hinglish: 'Hinglish',
      Marathi: 'Marathi',
    },
    payAndBookCta: (price) => `Pay ${price} and book`,
    payingCta: 'Opening Razorpay...',
    bookIncludedCta: 'Book included session',
    completePaidCta: 'Confirm paid booking',
    sendingCta: 'Confirming booking...',
    comingSoonCta: 'Coming soon',
    preBookingPrompt: 'Have a question before booking?',
    preBookingLinkLabel: 'Ask us on WhatsApp',
    checkoutHelpTitle: 'Payment was not completed',
    checkoutHelpBody: 'Your details are still saved here. You can try paying again or ask us a question first.',
    tryAgainBtn: 'Try again',
    askWhatsAppBtn: 'Ask us on WhatsApp',
    stayHelpText: 'Need help choosing a slot or checking how the call works?',
    dismissLabel: 'Dismiss',
    faqHeading: 'Common questions',
    faqs: [
      {
        q: 'Will the astrologer know my chart already?',
        a: 'Yes. Your astrologer reads your full birth chart and your question before the call starts, so the full 30 minutes go into answering you.',
      },
      {
        q: 'Can I reschedule?',
        a: 'Yes. Message us on WhatsApp ahead of your confirmed slot and we will move your call to another time. Bookings are non-refundable once confirmed.',
      },
      {
        q: "What if I don't know my birth time?",
        a: 'Tick "Time not known" in the birth details form. The astrologer will work with your date and place of birth and guide you clearly on what can and cannot be pinned down.',
      },
      {
        q: 'Is my data private?',
        a: 'Yes. Your birth details and question are shared only with your assigned astrologer and operations team to prepare and confirm your session.',
      },
    ],
    errQuestionShort: 'Write a short question (at least 3 characters) for your astrologer.',
    errQuestionLong: 'Keep your question under 300 characters.',
    errWindowsCount: 'Choose 2 or 3 preferred time windows.',
    errDateInvalid: (n) => `Choose a valid date for Option ${n}.`,
    errDatePast: (n) => `Option ${n} must be today or later (IST).`,
    errSlotInvalid: (n) => `Pick Morning, Afternoon, or Evening for Option ${n}.`,
    errDistinctWindows: 'Pick different date and time options.',
    errLanguage: 'Select a call language.',
    errBirthName: 'Enter the full name for the birth chart.',
    errBirthDob: 'Enter a valid date of birth.',
    errBirthTob: 'Enter a birth time or tick "Time not known".',
    errBirthPob: 'Enter the place of birth (city).',
    slotLabels: {Morning: 'Morning', Afternoon: 'Afternoon', Evening: 'Evening'},
    confirmingKicker: 'Confirming your slot',
    requestedKicker: 'Session booked',
    confirmingChip: 'Confirming',
    requestedChip: 'Booked',
    confirmationTitlePaid: (price) => `Your 30-minute session is booked. ${price} paid.`,
    confirmationTitleIncluded: 'Your 30-minute session is booked.',
    confirmationWhatsAppNote: "We'll confirm the exact time on WhatsApp.",
    sendDetailsWhatsAppBtn: 'Send details on WhatsApp',
    summaryBookingId: 'Booking ID:',
    summaryPayment: 'Payment:',
    summaryWindows: 'Preferred windows (IST):',
    summaryLanguage: 'Language:',
    summaryQuestion: 'Your question:',
    summaryBirthDetails: 'Birth details:',
    summaryBirthName: 'Name:',
    summaryBirthDob: 'Date of birth:',
    summaryBirthTob: 'Time of birth:',
    summaryBirthPob: 'Place of birth:',
    summaryBirthGender: 'Gender:',
    paymentPaidLabel: (amt, orderId) =>
      orderId
        ? `INR ${amt.toLocaleString('en-IN')} paid (${orderId})`
        : `INR ${amt.toLocaleString('en-IN')} paid`,
    paymentEntitlementLabel: 'Included in your pack',
    refreshBtn: 'Refresh status',
    checkingBtn: 'Checking...',
    statusUpdatedToast: 'Booking status updated.',
    confirmedKicker: 'Your session is scheduled',
    scheduledChip: 'Scheduled',
    durationWith: (mins, guide, lang) =>
      guide ? `${mins} minutes with ${guide} (${lang})` : `${mins} minutes (${lang})`,
    joinCallBtn: 'Join call',
    addCalendarBtn: 'Add to calendar (.ics)',
    calendarDownloadedToast: 'Calendar invite (.ics) downloaded.',
    joinReadyHint: 'Your call link is open. Join whenever you are ready.',
    completedKicker: 'Session complete',
    completedChip: 'Completed',
    nextStepHeading: 'Notes from your astrologer',
    defaultNextStep: 'Take one steady step this week and see how things respond.',
    bookAnotherBtn: 'Book another session',
    cancelledKicker: 'Previous booking cancelled',
    cancelledHeading: 'Need a different time?',
    cancelledFallback: 'Your previous call request was cancelled. You can pick new windows anytime.',
    pickNewWindowsBtn: 'Pick new time windows',
  },
  hi: {
    pageTitle: 'ज्योतिषी से कॉल',
    heroOneLiner: 'आपकी अपनी जन्म कुंडली पर अनुभवी ज्योतिषी के साथ 30 मिनट की सीधी बातचीत।',
    includedHeading: 'इसमें क्या शामिल है',
    includedPoints: [
      'कॉल से पहले आपकी पूरी जन्म कुंडली का अध्ययन',
      'एक या कई विषयों पर आपके सभी सवालों के लिए पूरा समय',
      'स्पष्ट समय और अगले कदम जिन पर आप काम कर सकें',
    ],
    priceBannerLabel: (price) => `30 मिनट के लिए ${price} (सभी शुल्क शामिल)`,
    priceBannerSub:
      'रेज़रपे से सुरक्षित भुगतान। सत्र रीशेड्यूल किया जा सकता है (बुक होने के बाद रिफंड नहीं)।',
    entitlementBannerLabel: 'आपके पैक में 1 सत्र शामिल है',
    entitlementBannerSub: 'नीचे अपना पसंदीदा समय चुनें और जन्म विवरण की पुष्टि करें।',
    howItWorksHeading: 'यह कैसे काम करता है',
    howItWorksSteps: [
      'अपनी सुविधा का समय चुनें',
      '₹1,000 का भुगतान करें',
      'व्हाट्सऐप पर पुष्टि करें और हम आपको कॉल करेंगे',
    ],
    formHeading: 'आपके सत्र का विवरण',
    formHeadingEntitled: 'शामिल सत्र का विवरण पक्का करें',
    windowsHeading: 'पसंदीदा तारीख और समय (भारतीय समय)',
    optionLabel: 'विकल्प',
    removeBtn: 'हटाएं',
    addThirdBtn: '+ तीसरा समय जोड़ें (वैकल्पिक)',
    topicLabel: 'विषय (वैकल्पिक)',
    topics: {
      career: 'करियर',
      marriage: 'विवाह / संबंध',
      finance: 'धन / वित्त',
      family: 'परिवार',
      health: 'स्वास्थ्य',
      general: 'सामान्य',
    },
    questionLabel: 'ज्योतिषी के लिए आपका सवाल',
    questionPlaceholder: 'इस कॉल में आप किस विषय या निर्णय पर बात करना चाहते हैं?',
    birthSectionHeading: 'कुंडली के लिए जन्म विवरण',
    birthSectionSub:
      'आपकी सेव की गई प्रोफ़ाइल से पहले भरा गया है। भुगतान से पहले जांच लें या बदल लें ताकि सही कुंडली तैयार हो सके।',
    birthNameLabel: 'पूरा नाम',
    birthNamePlaceholder: 'आपका नाम',
    birthDobLabel: 'जन्म तिथि',
    birthTobLabel: 'जन्म समय',
    birthTimeUnknownLabel: 'समय ज्ञात नहीं',
    birthPobLabel: 'जन्म स्थान (शहर, राज्य)',
    birthPobPlaceholder: 'जैसे: पुणे, महाराष्ट्र',
    birthGenderLabel: 'लिंग (वैकल्पिक)',
    birthGenderOptions: [
      {value: '', label: 'चुनें (वैकल्पिक)'},
      {value: 'female', label: 'महिला'},
      {value: 'male', label: 'पुरुष'},
      {value: 'non_binary', label: 'अन्य'},
      {value: 'prefer_not_to_say', label: 'बताना नहीं चाहते'},
    ],
    languageLabel: 'कॉल की पसंदीदा भाषा',
    languageChipLabels: {
      English: 'अंग्रेज़ी',
      Hindi: 'हिंदी',
      Hinglish: 'हिंग्लिश',
      Marathi: 'मराठी',
    },
    payAndBookCta: (price) => `${price} देकर बुक करें`,
    payingCta: 'भुगतान खुल रहा है...',
    bookIncludedCta: 'शामिल सत्र बुक करें',
    completePaidCta: 'बुकिंग पक्की करें',
    sendingCta: 'बुकिंग दर्ज हो रही है...',
    comingSoonCta: 'जल्द उपलब्ध',
    preBookingPrompt: 'बुक करने से पहले कोई सवाल है?',
    preBookingLinkLabel: 'व्हाट्सऐप पर पूछें',
    checkoutHelpTitle: 'भुगतान पूरा नहीं हुआ',
    checkoutHelpBody:
      'आपकी जानकारी यहीं सुरक्षित है। आप फिर से भुगतान कर सकते हैं या पहले हमसे सवाल पूछ सकते हैं।',
    tryAgainBtn: 'फिर से प्रयास करें',
    askWhatsAppBtn: 'व्हाट्सऐप पर पूछें',
    stayHelpText: 'समय चुनने या कॉल की प्रक्रिया समझने में मदद चाहिए?',
    dismissLabel: 'बंद करें',
    faqHeading: 'सामान्य सवाल',
    faqs: [
      {
        q: 'क्या ज्योतिषी पहले से मेरी कुंडली देख लेंगे?',
        a: 'जी हाँ। कॉल शुरू होने से पहले ज्योतिषी आपकी पूरी जन्म कुंडली और आपका सवाल पढ़ लेते हैं, ताकि पूरे 30 मिनट सिर्फ आपके उत्तरों पर लगें।',
      },
      {
        q: 'क्या मैं समय बदल सकता हूँ?',
        a: 'जी हाँ। तय समय से पहले हमें व्हाट्सऐप पर संदेश भेजें, हम कॉल का नया समय तय कर देंगे। बुकिंग पक्की होने के बाद रिफंड नहीं होता।',
      },
      {
        q: 'अगर मुझे अपना जन्म समय नहीं पता तो क्या होगा?',
        a: 'जन्म विवरण में "समय ज्ञात नहीं" पर निशान लगा दें। ज्योतिषी आपकी जन्म तिथि और स्थान के आधार पर मार्गदर्शन देंगे और साफ बताएंगे कि क्या स्पष्ट है और क्या नहीं।',
      },
      {
        q: 'क्या मेरा डेटा निजी रहता है?',
        a: 'जी हाँ। आपका जन्म विवरण और सवाल केवल आपके ज्योतिषी और संचालन टीम के साथ साझा किए जाते हैं ताकि आपका सत्र तैयार और पक्का किया जा सके।',
      },
    ],
    errQuestionShort: 'कृपया ज्योतिषी के लिए कम से कम 3 अक्षरों का सवाल लिखें।',
    errQuestionLong: 'कृपया सवाल 300 अक्षरों के अंदर रखें।',
    errWindowsCount: 'कृपया 2 या 3 पसंदीदा समय विकल्प चुनें।',
    errDateInvalid: (n) => `विकल्प ${n} के लिए सही तारीख चुनें।`,
    errDatePast: (n) => `विकल्प ${n} की तारीख आज या उसके बाद की होनी चाहिए।`,
    errSlotInvalid: (n) => `विकल्प ${n} के लिए सुबह, दोपहर या शाम चुनें।`,
    errDistinctWindows: 'कृपया अलग-अलग तारीख और समय विकल्प चुनें।',
    errLanguage: 'कृपया कॉल की भाषा चुनें।',
    errBirthName: 'कुंडली के लिए पूरा नाम लिखें।',
    errBirthDob: 'कृपया सही जन्म तिथि चुनें।',
    errBirthTob: 'कृपया जन्म समय लिखें या "समय ज्ञात नहीं" चुनें।',
    errBirthPob: 'कृपया जन्म स्थान (शहर) लिखें।',
    slotLabels: {Morning: 'सुबह', Afternoon: 'दोपहर', Evening: 'शाम'},
    confirmingKicker: 'समय की पुष्टि हो रही है',
    requestedKicker: 'सत्र बुक हो गया',
    confirmingChip: 'पुष्टि जारी',
    requestedChip: 'बुक हुआ',
    confirmationTitlePaid: (price) => `आपका 30 मिनट का सत्र बुक हो गया है। ${price} का भुगतान हो गया।`,
    confirmationTitleIncluded: 'आपका 30 मिनट का सत्र बुक हो गया है।',
    confirmationWhatsAppNote: 'हम व्हाट्सऐप पर सटीक समय की पुष्टि करेंगे।',
    sendDetailsWhatsAppBtn: 'व्हाट्सऐप पर विवरण भेजें',
    summaryBookingId: 'बुकिंग आईडी:',
    summaryPayment: 'भुगतान:',
    summaryWindows: 'पसंदीदा समय (भारतीय समय):',
    summaryLanguage: 'भाषा:',
    summaryQuestion: 'आपका सवाल:',
    summaryBirthDetails: 'जन्म विवरण:',
    summaryBirthName: 'नाम:',
    summaryBirthDob: 'जन्म तिथि:',
    summaryBirthTob: 'जन्म समय:',
    summaryBirthPob: 'जन्म स्थान:',
    summaryBirthGender: 'लिंग:',
    paymentPaidLabel: (amt, orderId) =>
      orderId
        ? `₹${amt.toLocaleString('en-IN')} भुगतान हुआ (${orderId})`
        : `₹${amt.toLocaleString('en-IN')} भुगतान हुआ`,
    paymentEntitlementLabel: 'पैक में शामिल',
    refreshBtn: 'स्थिति जांचें',
    checkingBtn: 'जांचा जा रहा है...',
    statusUpdatedToast: 'बुकिंग स्थिति अपडेट हो गई।',
    confirmedKicker: 'आपका सत्र तय हो गया है',
    scheduledChip: 'तय समय',
    durationWith: (mins, guide, lang) =>
      guide ? `${mins} मिनट, ${guide} के साथ (${lang})` : `${mins} मिनट (${lang})`,
    joinCallBtn: 'कॉल जॉइन करें',
    addCalendarBtn: 'कैलेंडर में जोड़ें (.ics)',
    calendarDownloadedToast: 'कैलेंडर इनवाइट डाउनलोड हो गया।',
    joinReadyHint: 'आपका कॉल लिंक तैयार है। जब चाहें जॉइन करें।',
    completedKicker: 'सत्र पूरा हुआ',
    completedChip: 'पूरा हुआ',
    nextStepHeading: 'ज्योतिषी के नोट्स',
    defaultNextStep: 'इस सप्ताह एक ठोस कदम उठाएं और देखें कि स्थिति कैसे बदलती है।',
    bookAnotherBtn: 'नया सत्र बुक करें',
    cancelledKicker: 'पिछली बुकिंग रद्द हुई',
    cancelledHeading: 'अलग समय चाहिए?',
    cancelledFallback: 'आपका पिछला कॉल अनुरोध रद्द हो गया था। आप कभी भी नया समय चुन सकते हैं।',
    pickNewWindowsBtn: 'नया समय चुनें',
  },
  hinglish: {
    pageTitle: 'Astrologer Call',
    heroOneLiner: 'Aapki apni janm kundli par ek anubhavi astrologer ke saath 30 minute ki 1-on-1 baat.',
    includedHeading: 'Isme kya shamil hai',
    includedPoints: [
      'Call se pehle aapki poori janm kundli ka adhyayan',
      'Ek ya kai vishayon par aapke sabhi sawaalon ke liye samay',
      'Saaf timing aur agle kadam jin par aap chal sakein',
    ],
    priceBannerLabel: (price) => `30 minute ke liye ${price} (sabhi charges shamil)`,
    priceBannerSub:
      'Razorpay se secure payment. Session reschedule ho sakta hai (book hone ke baad refund nahi).',
    entitlementBannerLabel: 'Aapke pack mein 1 session shamil hai',
    entitlementBannerSub: 'Neeche apna pasandida samay chunein aur janm details confirm karein.',
    howItWorksHeading: 'Yeh kaise kaam karta hai',
    howItWorksSteps: [
      'Apni suvidha ka samay chunein',
      'INR 1,000 pay karein',
      'WhatsApp par confirm karein aur hum aapko call karenge',
    ],
    formHeading: 'Aapke session ki details',
    formHeadingEntitled: 'Apne included session ki details confirm karein',
    windowsHeading: 'Pasandida date aur time windows (IST)',
    optionLabel: 'Option',
    removeBtn: 'Hatayein',
    addThirdBtn: '+ 3rd window jodein (optional)',
    topicLabel: 'Vishay (optional)',
    topics: {
      career: 'Career',
      marriage: 'Shaadi / Rishta',
      finance: 'Paisa / Finance',
      family: 'Parivaar',
      health: 'Sehat',
      general: 'General',
    },
    questionLabel: 'Astrologer ke liye aapka sawaal',
    questionPlaceholder: 'Is call mein aap kis faisle ya vishay par baat karna chahte hain?',
    birthSectionHeading: 'Kundli ke liye janm details',
    birthSectionSub:
      'Aapki saved profile se pehle se bhari gayi hain. Pay karne se pehle check ya edit kar lein taaki sahi kundli taiyaar ho.',
    birthNameLabel: 'Poora naam',
    birthNamePlaceholder: 'Aapka naam',
    birthDobLabel: 'Janm tithi (Date of birth)',
    birthTobLabel: 'Janm samay (Time of birth)',
    birthTimeUnknownLabel: 'Samay pata nahi hai',
    birthPobLabel: 'Janm sthan (shahar, rajya)',
    birthPobPlaceholder: 'Jaise: Pune, Maharashtra',
    birthGenderLabel: 'Gender (optional)',
    birthGenderOptions: [
      {value: '', label: 'Chunein (optional)'},
      {value: 'female', label: 'Mahila'},
      {value: 'male', label: 'Purush'},
      {value: 'non_binary', label: 'Anya'},
      {value: 'prefer_not_to_say', label: 'Batana nahi chahte'},
    ],
    languageLabel: 'Call ki pasandida bhasha',
    languageChipLabels: {
      English: 'English',
      Hindi: 'Hindi',
      Hinglish: 'Hinglish',
      Marathi: 'Marathi',
    },
    payAndBookCta: (price) => `${price} pay karein aur book karein`,
    payingCta: 'Razorpay khul raha hai...',
    bookIncludedCta: 'Included session book karein',
    completePaidCta: 'Paid booking confirm karein',
    sendingCta: 'Booking confirm ho rahi hai...',
    comingSoonCta: 'Jald aa raha hai',
    preBookingPrompt: 'Book karne se pehle koi sawaal hai?',
    preBookingLinkLabel: 'WhatsApp par poochein',
    checkoutHelpTitle: 'Payment poora nahi hua',
    checkoutHelpBody:
      'Aapki details yahin save hain. Aap phir se payment try kar sakte hain ya pehle WhatsApp par pooch sakte hain.',
    tryAgainBtn: 'Phir se try karein',
    askWhatsAppBtn: 'WhatsApp par poochein',
    stayHelpText: 'Slot chunne ya call process samajhne mein madad chahiye?',
    dismissLabel: 'Band karein',
    faqHeading: 'Aam sawaal',
    faqs: [
      {
        q: 'Kya astrologer ko meri kundli pehle se pata hogi?',
        a: 'Haan. Call shuru hone se pehle astrologer aapki poori janm kundli aur aapka sawaal padh lete hain, taaki poore 30 minute seedhe aapke jawaabon par lagein.',
      },
      {
        q: 'Kya main slot reschedule kar sakta hoon?',
        a: 'Haan. Apne confirmed slot se pehle WhatsApp par message kar dein, hum naya time set kar denge. Booking confirm hone ke baad refund nahi hota.',
      },
      {
        q: 'Agar mujhe apna janm samay nahi pata to?',
        a: 'Janm details mein "Samay pata nahi hai" tick kar dein. Astrologer aapki date aur place of birth ke hisaab se guide karenge aur saaf batayenge ki kya pakka dekha ja sakta hai.',
      },
      {
        q: 'Kya mera data private rehta hai?',
        a: 'Haan. Aapki janm details aur sawaal sirf aapke astrologer aur operations team ke paas rehte hain taaki aapka session taiyaar aur confirm kiya ja sake.',
      },
    ],
    errQuestionShort: 'Kripya astrologer ke liye kam se kam 3 akshar ka sawaal likhein.',
    errQuestionLong: 'Apna sawaal 300 akshar ke andar rakhein.',
    errWindowsCount: 'Kripya 2 ya 3 pasandida time windows chunein.',
    errDateInvalid: (n) => `Option ${n} ke liye sahi date chunein.`,
    errDatePast: (n) => `Option ${n} ki date aaj ya baad ki honi chahiye (IST).`,
    errSlotInvalid: (n) => `Option ${n} ke liye Subah, Dopahar ya Shaam chunein.`,
    errDistinctWindows: 'Alag-alag date aur time options chunein.',
    errLanguage: 'Kripya call ki bhasha chunein.',
    errBirthName: 'Kundli ke liye poora naam likhein.',
    errBirthDob: 'Kripya sahi janm tithi chunein.',
    errBirthTob: 'Janm samay likhein ya "Samay pata nahi hai" tick karein.',
    errBirthPob: 'Kripya janm sthan (shahar) likhein.',
    slotLabels: {Morning: 'Subah', Afternoon: 'Dopahar', Evening: 'Shaam'},
    confirmingKicker: 'Slot confirm ho raha hai',
    requestedKicker: 'Session book ho gaya',
    confirmingChip: 'Confirming',
    requestedChip: 'Booked',
    confirmationTitlePaid: (price) => `Aapka 30-minute session book ho gaya hai. ${price} paid.`,
    confirmationTitleIncluded: 'Aapka 30-minute session book ho gaya hai.',
    confirmationWhatsAppNote: 'Hum WhatsApp par exact time confirm karenge.',
    sendDetailsWhatsAppBtn: 'WhatsApp par details bhejein',
    summaryBookingId: 'Booking ID:',
    summaryPayment: 'Payment:',
    summaryWindows: 'Pasandida windows (IST):',
    summaryLanguage: 'Bhasha:',
    summaryQuestion: 'Aapka sawaal:',
    summaryBirthDetails: 'Janm details:',
    summaryBirthName: 'Naam:',
    summaryBirthDob: 'Janm tithi:',
    summaryBirthTob: 'Janm samay:',
    summaryBirthPob: 'Janm sthan:',
    summaryBirthGender: 'Gender:',
    paymentPaidLabel: (amt, orderId) =>
      orderId
        ? `INR ${amt.toLocaleString('en-IN')} paid (${orderId})`
        : `INR ${amt.toLocaleString('en-IN')} paid`,
    paymentEntitlementLabel: 'Aapke pack mein shamil',
    refreshBtn: 'Status check karein',
    checkingBtn: 'Check ho raha hai...',
    statusUpdatedToast: 'Booking status update ho gaya.',
    confirmedKicker: 'Aapka session schedule ho gaya hai',
    scheduledChip: 'Scheduled',
    durationWith: (mins, guide, lang) =>
      guide ? `${mins} minute, ${guide} ke saath (${lang})` : `${mins} minute (${lang})`,
    joinCallBtn: 'Call join karein',
    addCalendarBtn: 'Calendar mein jodein (.ics)',
    calendarDownloadedToast: 'Calendar invite (.ics) download ho gaya.',
    joinReadyHint: 'Aapka call link khul gaya hai. Jab taiyaar hon join karein.',
    completedKicker: 'Session poora hua',
    completedChip: 'Completed',
    nextStepHeading: 'Astrologer ke notes',
    defaultNextStep: 'Is hafte ek thos kadam uthayein aur dekhein paristhiti kaise badalti hai.',
    bookAnotherBtn: 'Naya session book karein',
    cancelledKicker: 'Pichhli booking cancel hui',
    cancelledHeading: 'Doosra samay chahiye?',
    cancelledFallback: 'Aapki pichhli call request cancel ho gayi thi. Aap kabhi bhi naye windows chun sakte hain.',
    pickNewWindowsBtn: 'Naye time windows chunein',
  },
};

export const GuideTab: React.FC = () => {
  const {
    state,
    submitCallRequest,
    payAndBookAstrologerCall,
    refreshCallRequest,
    showToast,
  } = useAppStore();

  const langKey: BookingWhatsAppLang =
    state.language === 'hi' ? 'hi' : state.language === 'hinglish' ? 'hinglish' : 'en';
  const copy = GUIDE_COPY[langKey];

  const minDate = useMemo(() => formatIsoDateOffset(0), []);
  const initialDraft = useMemo(() => loadStoredCallDraft(minDate), [minDate]);

  const savedProfileName = state.name || '';
  const savedProfileDob = state.dob || '';
  const savedProfileTob = state.tob || '';
  const savedProfilePob = state.pob || '';
  const savedProfileTimeUnknown =
    state.timeConfidence === 'unknown' || (!savedProfileTob && Boolean(savedProfileDob));
  const savedProfileGender = normalizeGenderFromState(state.gender);

  const [eligibility, setEligibility] = useState<CallBookingEligibilityResponse | null>(null);
  const [windows, setWindows] = useState<CallTimeWindow[]>(
    () =>
      initialDraft?.windows ?? [
        {date: formatIsoDateOffset(1), slot: 'Morning'},
        {date: formatIsoDateOffset(2), slot: 'Evening'},
      ]
  );
  const [language, setLanguage] = useState<CallLanguage>(
    () =>
      initialDraft?.language ??
      (langKey === 'hi' ? 'Hindi' : langKey === 'hinglish' ? 'Hinglish' : 'English')
  );
  const [topic, setTopic] = useState<TopicKey | ''>(() => initialDraft?.topic ?? '');
  const [question, setQuestion] = useState(() => initialDraft?.question ?? '');

  // Birth details (pre-filled from saved profile, editable before payment)
  const [birthName, setBirthName] = useState(
    () => initialDraft?.birthName ?? savedProfileName
  );
  const [birthDob, setBirthDob] = useState(
    () => initialDraft?.birthDob ?? savedProfileDob
  );
  const [birthTob, setBirthTob] = useState(
    () => initialDraft?.birthTob ?? savedProfileTob
  );
  const [birthTimeUnknown, setBirthTimeUnknown] = useState<boolean>(
    () => initialDraft?.birthTimeUnknown ?? savedProfileTimeUnknown
  );
  const [birthPob, setBirthPob] = useState(
    () => initialDraft?.birthPob ?? savedProfilePob
  );
  const [birthGender, setBirthGender] = useState<CallBirthGender | ''>(
    () => initialDraft?.birthGender ?? savedProfileGender
  );

  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [checkoutOutcome, setCheckoutOutcome] = useState<'cancelled' | 'failed' | null>(null);
  const [stayHelpVisible, setStayHelpVisible] = useState(false);
  const [stayHelpDismissed, setStayHelpDismissed] = useState(false);
  const [showNewRequestForm, setShowNewRequestForm] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const autoOpenedCallIdsRef = useRef<Set<string>>(new Set());
  const bookingViewTrackedRef = useRef<boolean>(false);

  const isDev = isPreviewDevEnvironment();
  const call = state.callRequest;
  const showingForm = !call || showNewRequestForm;

  // Hydrate empty birth detail inputs once profile finishes loading from server
  useEffect(() => {
    if (!birthName && savedProfileName) setBirthName(savedProfileName);
    if (!birthDob && savedProfileDob) setBirthDob(savedProfileDob);
    if (!birthTob && !birthTimeUnknown && savedProfileTob) setBirthTob(savedProfileTob);
    if (!birthPob && savedProfilePob) setBirthPob(savedProfilePob);
    if (!birthGender && savedProfileGender) setBirthGender(savedProfileGender);
  }, [
    savedProfileName,
    savedProfileDob,
    savedProfileTob,
    savedProfilePob,
    savedProfileGender,
    birthName,
    birthDob,
    birthTob,
    birthTimeUnknown,
    birthPob,
    birthGender,
  ]);

  // Persist draft in sessionStorage so leaving or retrying checkout never loses inputs
  useEffect(() => {
    saveStoredCallDraft({
      windows,
      language,
      topic,
      question,
      birthName,
      birthDob,
      birthTob,
      birthTimeUnknown,
      birthPob,
      birthGender,
    });
  }, [
    windows,
    language,
    topic,
    question,
    birthName,
    birthDob,
    birthTob,
    birthTimeUnknown,
    birthPob,
    birthGender,
  ]);

  const fireBookingFunnelEvent = (
    event:
      | 'booking_view'
      | 'details_done'
      | 'pre_booking_whatsapp'
      | 'post_booking_whatsapp'
      | 'call_whatsapp_handoff_click'
  ) => {
    const visitorKey = state.uid || 'anon';
    const authUser = getActiveAuthUser();
    if (authUser) {
      authUser
        .getIdToken()
        .then((idToken) => api.trackFunnelEvent(event, visitorKey, idToken))
        .catch(() => {
          void api.trackFunnelEvent(event, visitorKey).catch(() => {});
        });
    } else {
      void api.trackFunnelEvent(event, visitorKey).catch(() => {});
    }
  };

  // Track booking_view once when the booking screen is shown
  useEffect(() => {
    if (!showingForm || bookingViewTrackedRef.current) return;
    bookingViewTrackedRef.current = true;
    fireBookingFunnelEvent('booking_view');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showingForm]);

  // Show gentle inline WhatsApp help after 60s on booking form without continuing
  useEffect(() => {
    if (!showingForm || stayHelpDismissed || checkoutOutcome) return;
    const timer = window.setTimeout(() => {
      setStayHelpVisible(true);
    }, STAY_HELP_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [showingForm, stayHelpDismissed, checkoutOutcome]);

  // Hydrate latest call request and eligibility on mount
  useEffect(() => {
    let active = true;
    if (!state.uid) return;
    void refreshCallRequest();
    const authUser = getActiveAuthUser();
    if (authUser) {
      authUser
        .getIdToken()
        .then((idToken) => api.getCallBookingEligibility(idToken))
        .then((res) => {
          if (active) setEligibility(res);
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [state.uid, refreshCallRequest]);

  // Refresh clock every 30s so join window opens live
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  const handleWindowChange = (index: number, patch: Partial<CallTimeWindow>) => {
    setWindows((prev) => prev.map((w, i) => (i === index ? {...w, ...patch} : w)));
  };

  const handleAddThirdWindow = () => {
    if (windows.length >= 3) return;
    setWindows((prev) => [...prev, {date: formatIsoDateOffset(3), slot: 'Afternoon'}]);
  };

  const handleRemoveWindow = (index: number) => {
    if (windows.length <= 2) return;
    setWindows((prev) => prev.filter((_, i) => i !== index));
  };

  const effectivePriceInr =
    eligibility && eligibility.priceInr !== undefined
      ? eligibility.priceInr
      : ASTROLOGER_CALL_OFFER.priceInr;
  const hasUnusedEntitlement = Boolean(eligibility?.hasUnusedEntitlement);
  const hasUnlinkedPaidOrder = Boolean(eligibility?.unlinkedPaidPurchaseId);
  const bookingAvailable =
    hasUnusedEntitlement ||
    hasUnlinkedPaidOrder ||
    (eligibility ? eligibility.available : (effectivePriceInr ?? 0) > 0);

  const formattedPrice =
    langKey === 'hi'
      ? `₹${(effectivePriceInr ?? ASTROLOGER_CALL_OFFER.priceInr).toLocaleString('en-IN')}`
      : `INR ${(effectivePriceInr ?? ASTROLOGER_CALL_OFFER.priceInr).toLocaleString('en-IN')}`;

  const preBookingTopicLabel = topic ? copy.topics[topic] : question.trim().slice(0, 60);
  const preBookingWhatsAppUrl = useMemo(
    () =>
      SUPPORT_WHATSAPP.trim().length > 0
        ? buildPreBookingWhatsAppUrl({
            uiLanguage: langKey,
            name: birthName.trim() || state.name,
            topic: preBookingTopicLabel,
          })
        : null,
    [langKey, birthName, state.name, preBookingTopicLabel]
  );

  const finalizeConfirmedCall = (confirmedCall: CallRequestRecord) => {
    clearStoredCallDraft();
    setQuestion('');
    setTopic('');
    setCheckoutOutcome(null);
    setStayHelpVisible(false);
    setShowNewRequestForm(false);

    const authUser = getActiveAuthUser();
    if (authUser) {
      authUser
        .getIdToken()
        .then((idToken) => {
          void api.markCallWhatsappHandoffShown(confirmedCall.id, idToken).catch(() => {});
          return api.getCallBookingEligibility(idToken);
        })
        .then((elig) => setEligibility(elig))
        .catch(() => {});
    }

    if (
      SUPPORT_WHATSAPP.trim().length > 0 &&
      isMobileUserAgent() &&
      !autoOpenedCallIdsRef.current.has(confirmedCall.id)
    ) {
      autoOpenedCallIdsRef.current.add(confirmedCall.id);
      const handoffUrl = buildCallWhatsAppHandoffUrl(confirmedCall, {
        name: confirmedCall.birthDetails?.name || state.name,
        phone: state.phone,
        uiLanguage: langKey,
      });
      triggerExternalLinkOpen(handoffUrl);
    }
  };

  const runBookingSubmission = async () => {
    if (submitting || !bookingAvailable) return;
    setFormError(null);
    setCheckoutOutcome(null);

    const trimmedQuestion = question.trim();
    if (trimmedQuestion.length < 3) {
      setFormError(copy.errQuestionShort);
      return;
    }
    if (trimmedQuestion.length > 300) {
      setFormError(copy.errQuestionLong);
      return;
    }
    if (windows.length < 2 || windows.length > 3) {
      setFormError(copy.errWindowsCount);
      return;
    }
    const seenWindows = new Set<string>();
    for (let i = 0; i < windows.length; i += 1) {
      const win = windows[i];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(win.date)) {
        setFormError(copy.errDateInvalid(i + 1));
        return;
      }
      if (win.date < minDate) {
        setFormError(copy.errDatePast(i + 1));
        return;
      }
      if (!CALL_SLOTS.includes(win.slot)) {
        setFormError(copy.errSlotInvalid(i + 1));
        return;
      }
      const key = `${win.date}_${win.slot}`;
      if (seenWindows.has(key)) {
        setFormError(copy.errDistinctWindows);
        return;
      }
      seenWindows.add(key);
    }
    if (!VALID_CALL_LANGUAGE_SET.has(language)) {
      setFormError(copy.errLanguage);
      return;
    }

    const trimmedBirthName = birthName.trim();
    if (trimmedBirthName.length < 2) {
      setFormError(copy.errBirthName);
      return;
    }
    const trimmedDob = birthDob.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedDob)) {
      setFormError(copy.errBirthDob);
      return;
    }
    const trimmedTob = birthTob.trim();
    if (!birthTimeUnknown && !/^\d{2}:\d{2}$/.test(trimmedTob)) {
      setFormError(copy.errBirthTob);
      return;
    }
    const trimmedPob = birthPob.trim();
    if (trimmedPob.length < 2) {
      setFormError(copy.errBirthPob);
      return;
    }

    const birthDetails: CallBirthDetails = {
      name: trimmedBirthName,
      dob: trimmedDob,
      tob: birthTimeUnknown ? '' : trimmedTob,
      timeUnknown: birthTimeUnknown,
      pob: trimmedPob,
      ...(birthGender ? {gender: birthGender} : {}),
    };

    fireBookingFunnelEvent('details_done');

    setSubmitting(true);
    const topicLabel = topic ? copy.topics[topic] : null;
    const res =
      hasUnusedEntitlement || hasUnlinkedPaidOrder
        ? await submitCallRequest({
            windows,
            language,
            question: trimmedQuestion,
            topic: topicLabel,
            birthDetails,
          })
        : await payAndBookAstrologerCall({
            windows,
            language,
            question: trimmedQuestion,
            topic: topicLabel,
            birthDetails,
          });
    setSubmitting(false);

    if (!res.ok) {
      setFormError(res.error);
      if ('outcome' in res && (res.outcome === 'cancelled' || res.outcome === 'failed')) {
        setCheckoutOutcome(res.outcome);
      }
      return;
    }

    finalizeConfirmedCall(res.callRequest);
  };

  const handleSubmitRequest = (e: React.FormEvent) => {
    e.preventDefault();
    void runBookingSubmission();
  };

  const handleRefreshStatus = async () => {
    setRefreshing(true);
    await refreshCallRequest();
    setRefreshing(false);
    showToast(copy.statusUpdatedToast);
  };

  const handleDownloadIcs = () => {
    if (!call || !call.scheduledAt) return;
    const guideLabel = call.guideName || 'Divyantar Astrologer';
    const safeMeet = isSafeHttpsUrl(call.meetLink) ? call.meetLink! : 'https://divyantar.com';
    const ics = buildCallIcs({
      id: call.id,
      title: `Divyantar ${ASTROLOGER_CALL_OFFER.labelEn} with ${guideLabel}`,
      description: `${ASTROLOGER_CALL_OFFER.durationMinutes}-minute private call with ${guideLabel}.\\nJoin link: ${safeMeet}\\nYour question: ${call.question}`,
      location: safeMeet,
      startIso: call.scheduledAt,
      durationMinutes: ASTROLOGER_CALL_OFFER.durationMinutes,
    });
    downloadIcsFile(`divyantar-astrologer-call-${call.id.slice(0, 8)}.ics`, ics);
    showToast(copy.calendarDownloadedToast);
  };

  const renderBookingForm = () => {
    const ctaLabel = !bookingAvailable
      ? copy.comingSoonCta
      : submitting
        ? hasUnusedEntitlement || hasUnlinkedPaidOrder
          ? copy.sendingCta
          : copy.payingCta
        : hasUnusedEntitlement
          ? copy.bookIncludedCta
          : hasUnlinkedPaidOrder
            ? copy.completePaidCta
            : copy.payAndBookCta(formattedPrice);

    return (
      <div style={{display: 'grid', gap: '16px'}}>
        {/* Conversion hero & clarity card */}
        <section className="card" data-testid="guide-call-overview-card">
          <p
            style={{
              margin: 0,
              fontSize: '16.5px',
              lineHeight: 1.5,
              color: 'var(--ink)',
              fontWeight: 600,
            }}
          >
            {copy.heroOneLiner}
          </p>

          <div style={{marginTop: '14px'}}>
            <div className="lbl2" style={{marginBottom: '8px'}}>
              {copy.includedHeading}
            </div>
            <ul
              style={{
                margin: 0,
                padding: 0,
                listStyle: 'none',
                display: 'grid',
                gap: '8px',
                fontSize: '14px',
                color: 'var(--ink)',
              }}
            >
              {copy.includedPoints.map((pt) => (
                <li
                  key={pt}
                  style={{display: 'flex', alignItems: 'flex-start', gap: '8px', lineHeight: 1.45}}
                >
                  <span style={{color: '#6FE3A5', fontWeight: 700}} aria-hidden="true">
                    ✓
                  </span>
                  <span>{pt}</span>
                </li>
              ))}
            </ul>
          </div>

          <div
            data-testid="guide-call-price-chip"
            style={{
              marginTop: '16px',
              padding: '12px 14px',
              borderRadius: '12px',
              background: 'var(--soft)',
              border: '1px solid var(--line)',
            }}
          >
            <div style={{fontSize: '15px', fontWeight: 700, color: 'var(--ink)'}}>
              {hasUnusedEntitlement
                ? copy.entitlementBannerLabel
                : copy.priceBannerLabel(formattedPrice)}
            </div>
            <p
              className="cs"
              data-testid="guide-call-reschedule-note"
              style={{margin: '4px 0 0', fontSize: '12.5px', lineHeight: 1.45}}
            >
              {hasUnusedEntitlement ? copy.entitlementBannerSub : copy.priceBannerSub}
            </p>
          </div>

          <div style={{marginTop: '16px'}}>
            <div className="lbl2" style={{marginBottom: '8px'}}>
              {copy.howItWorksHeading}
            </div>
            <ol
              style={{
                margin: 0,
                padding: 0,
                listStyle: 'none',
                display: 'grid',
                gap: '8px',
                fontSize: '13.5px',
                color: 'var(--ink)',
              }}
            >
              {copy.howItWorksSteps.map((step, index) => (
                <li
                  key={step}
                  style={{display: 'flex', alignItems: 'center', gap: '10px', lineHeight: 1.4}}
                >
                  <span
                    style={{
                      width: '22px',
                      height: '22px',
                      borderRadius: '999px',
                      background: 'rgba(247, 184, 79, 0.16)',
                      color: '#F7B84F',
                      fontSize: '12px',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {index + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Minimal booking form */}
        <form className="card" noValidate onSubmit={handleSubmitRequest} data-testid="guide-call-form">
          <div className="ct" style={{marginTop: 0}}>
            {hasUnusedEntitlement ? copy.formHeadingEntitled : copy.formHeading}
          </div>

          {/* 1. Preferred time windows */}
          <div style={{marginTop: '14px'}}>
            <div className="lbl2">{copy.windowsHeading}</div>
            <div style={{display: 'grid', gap: '10px', marginTop: '8px'}}>
              {windows.map((win, idx) => (
                <div
                  key={`win-${idx}`}
                  style={{
                    padding: '10px',
                    borderRadius: '12px',
                    background: 'var(--soft)',
                    display: 'grid',
                    gap: '8px',
                  }}
                >
                  <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
                    <span className="lbl2" style={{margin: 0}}>
                      {copy.optionLabel} {idx + 1}
                    </span>
                    {windows.length > 2 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveWindow(idx)}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: 'var(--mut)',
                          fontSize: '12.5px',
                          cursor: 'pointer',
                          textDecoration: 'underline',
                        }}
                      >
                        {copy.removeBtn}
                      </button>
                    )}
                  </div>
                  <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px'}}>
                    <input
                      type="date"
                      className="inp"
                      min={minDate}
                      required
                      value={win.date}
                      onChange={(e) => handleWindowChange(idx, {date: e.target.value})}
                      aria-label={`${copy.optionLabel} ${idx + 1} date`}
                    />
                    <select
                      className="inp"
                      value={win.slot}
                      onChange={(e) =>
                        handleWindowChange(idx, {slot: e.target.value as CallWindowSlot})
                      }
                      aria-label={`${copy.optionLabel} ${idx + 1} slot`}
                    >
                      {CALL_SLOTS.map((slot) => (
                        <option key={slot} value={slot}>
                          {copy.slotLabels[slot]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ))}
            </div>

            {windows.length < 3 && (
              <button
                type="button"
                className="btn line"
                style={{marginTop: '10px', padding: '10px 14px', fontSize: '13.5px'}}
                onClick={handleAddThirdWindow}
              >
                {copy.addThirdBtn}
              </button>
            )}
          </div>

          {/* 2. Topic + Question */}
          <div style={{marginTop: '18px'}}>
            <div className="lbl2">{copy.topicLabel}</div>
            <div className="chips" style={{marginTop: '8px', flexWrap: 'wrap'}}>
              {(Object.keys(copy.topics) as TopicKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  className={`chip${topic === key ? ' g' : ''}`}
                  aria-pressed={topic === key}
                  onClick={() => setTopic((prev) => (prev === key ? '' : key))}
                  style={{padding: '7px 12px', cursor: 'pointer'}}
                >
                  {copy.topics[key]}
                </button>
              ))}
            </div>
          </div>

          <div className="fld" style={{marginTop: '14px'}}>
            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
              <label className="lbl2" htmlFor="guide-call-question" style={{margin: 0}}>
                {copy.questionLabel}
              </label>
              <span className="tnum" style={{fontSize: '12px', color: 'var(--mut)'}}>
                {question.length}/300
              </span>
            </div>
            <textarea
              id="guide-call-question"
              className="inp"
              rows={3}
              maxLength={300}
              required
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={copy.questionPlaceholder}
              style={{marginTop: '6px', resize: 'vertical', minHeight: '78px'}}
            />
          </div>

          {/* 3. Birth details (pre-filled from saved profile, editable before paying) */}
          <div
            data-testid="guide-call-birth-details"
            style={{
              marginTop: '18px',
              padding: '14px',
              borderRadius: '14px',
              background: 'var(--soft)',
              border: '1px solid var(--line)',
              display: 'grid',
              gap: '12px',
            }}
          >
            <div>
              <div className="lbl2" style={{margin: 0}}>
                {copy.birthSectionHeading}
              </div>
              <p className="cs" style={{margin: '4px 0 0', fontSize: '12.5px'}}>
                {copy.birthSectionSub}
              </p>
            </div>

            <div className="fld" style={{margin: 0}}>
              <label className="lbl2" htmlFor="guide-birth-name">
                {copy.birthNameLabel}
              </label>
              <input
                id="guide-birth-name"
                type="text"
                className="inp"
                required
                maxLength={80}
                value={birthName}
                onChange={(e) => setBirthName(e.target.value)}
                placeholder={copy.birthNamePlaceholder}
                data-testid="guide-birth-name-input"
              />
            </div>

            <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px'}}>
              <div className="fld" style={{margin: 0}}>
                <label className="lbl2" htmlFor="guide-birth-dob">
                  {copy.birthDobLabel}
                </label>
                <input
                  id="guide-birth-dob"
                  type="date"
                  className="inp"
                  required
                  value={birthDob}
                  onChange={(e) => setBirthDob(e.target.value)}
                  data-testid="guide-birth-dob-input"
                />
              </div>

              <div className="fld" style={{margin: 0}}>
                <label className="lbl2" htmlFor="guide-birth-tob">
                  {copy.birthTobLabel}
                </label>
                <input
                  id="guide-birth-tob"
                  type="time"
                  className="inp"
                  disabled={birthTimeUnknown}
                  required={!birthTimeUnknown}
                  value={birthTimeUnknown ? '' : birthTob}
                  onChange={(e) => setBirthTob(e.target.value)}
                  data-testid="guide-birth-tob-input"
                />
              </div>
            </div>

            <label
              htmlFor="guide-birth-time-unknown"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '13px',
                color: 'var(--ink)',
                cursor: 'pointer',
              }}
            >
              <input
                id="guide-birth-time-unknown"
                type="checkbox"
                checked={birthTimeUnknown}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setBirthTimeUnknown(checked);
                  if (checked) setBirthTob('');
                }}
                data-testid="guide-birth-time-unknown-checkbox"
              />
              <span>{copy.birthTimeUnknownLabel}</span>
            </label>

            <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px'}}>
              <div className="fld" style={{margin: 0}}>
                <label className="lbl2" htmlFor="guide-birth-pob">
                  {copy.birthPobLabel}
                </label>
                <input
                  id="guide-birth-pob"
                  type="text"
                  className="inp"
                  required
                  maxLength={120}
                  value={birthPob}
                  onChange={(e) => setBirthPob(e.target.value)}
                  placeholder={copy.birthPobPlaceholder}
                  data-testid="guide-birth-pob-input"
                />
              </div>

              <div className="fld" style={{margin: 0}}>
                <label className="lbl2" htmlFor="guide-birth-gender">
                  {copy.birthGenderLabel}
                </label>
                <select
                  id="guide-birth-gender"
                  className="inp"
                  value={birthGender}
                  onChange={(e) => setBirthGender(e.target.value as CallBirthGender | '')}
                  data-testid="guide-birth-gender-select"
                >
                  {copy.birthGenderOptions.map((opt) => (
                    <option key={opt.value || 'empty'} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* 4. Call language */}
          <div style={{marginTop: '16px'}}>
            <div className="lbl2">{copy.languageLabel}</div>
            <div className="chips" style={{marginTop: '8px', flexWrap: 'wrap'}}>
              {DEFAULT_CALL_LANGUAGES.map((lang) => (
                <button
                  key={lang}
                  type="button"
                  className={`chip${language === lang ? ' g' : ''}`}
                  aria-pressed={language === lang}
                  onClick={() => setLanguage(lang)}
                  style={{padding: '8px 13px', cursor: 'pointer'}}
                >
                  {copy.languageChipLabels[lang]}
                </button>
              ))}
            </div>
          </div>

          {formError && (
            <div className="errbox" role="alert" data-testid="guide-call-error" style={{marginTop: '14px'}}>
              {formError}
            </div>
          )}

          {/* Gentle inline helper if checkout was cancelled or failed (never a blocking popup) */}
          {checkoutOutcome && (
            <div
              data-testid="guide-checkout-retry-card"
              style={{
                marginTop: '12px',
                padding: '12px 14px',
                borderRadius: '12px',
                background: 'var(--soft)',
                border: '1px solid var(--line)',
                display: 'grid',
                gap: '10px',
              }}
            >
              <div>
                <div style={{fontSize: '13.5px', fontWeight: 700, color: 'var(--ink)'}}>
                  {copy.checkoutHelpTitle}
                </div>
                <p className="cs" style={{margin: '4px 0 0', fontSize: '12.5px'}}>
                  {copy.checkoutHelpBody}
                </p>
              </div>
              <div style={{display: 'flex', gap: '8px', flexWrap: 'wrap'}}>
                <button
                  type="button"
                  className="btn gold"
                  onClick={() => void runBookingSubmission()}
                  disabled={submitting}
                  style={{flex: 1, minWidth: '130px'}}
                >
                  {copy.tryAgainBtn}
                </button>
                {preBookingWhatsAppUrl && (
                  <a
                    href={preBookingWhatsAppUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn line"
                    onClick={() => fireBookingFunnelEvent('pre_booking_whatsapp')}
                    data-testid="guide-checkout-whatsapp-btn"
                    style={{
                      flex: 1,
                      minWidth: '150px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      textDecoration: 'none',
                    }}
                  >
                    <WhatsAppIcon size={15} />
                    <span>{copy.askWhatsAppBtn}</span>
                  </a>
                )}
              </div>
            </div>
          )}

          {/* Single primary CTA */}
          <button
            type="submit"
            className="btn gold"
            data-testid="guide-call-submit-btn"
            disabled={submitting || !bookingAvailable}
            style={{marginTop: '16px'}}
          >
            {ctaLabel}
          </button>

          {/* Secondary pre-payment doubts link */}
          {preBookingWhatsAppUrl && (
            <div
              data-testid="guide-booking-whatsapp-card"
              style={{
                marginTop: '14px',
                textAlign: 'center',
                fontSize: '13px',
                color: 'var(--mut)',
              }}
            >
              <span>{copy.preBookingPrompt} </span>
              <a
                href={preBookingWhatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="guide-booking-whatsapp-link"
                onClick={() => fireBookingFunnelEvent('pre_booking_whatsapp')}
                style={{
                  color: '#F7B84F',
                  fontWeight: 600,
                  textDecoration: 'underline',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                }}
              >
                <WhatsAppIcon size={14} />
                <span>{copy.preBookingLinkLabel}</span>
              </a>
            </div>
          )}

          {/* Gentle inline helper after 60s without continuing */}
          {stayHelpVisible && !stayHelpDismissed && !checkoutOutcome && preBookingWhatsAppUrl && (
            <div
              data-testid="guide-stay-whatsapp-card"
              style={{
                marginTop: '14px',
                padding: '12px 14px',
                borderRadius: '12px',
                background: 'var(--soft)',
                border: '1px solid var(--line)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
                flexWrap: 'wrap',
              }}
            >
              <span style={{fontSize: '13px', color: 'var(--ink)'}}>{copy.stayHelpText}</span>
              <div style={{display: 'flex', alignItems: 'center', gap: '8px'}}>
                <a
                  href={preBookingWhatsAppUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn line"
                  onClick={() => fireBookingFunnelEvent('pre_booking_whatsapp')}
                  style={{
                    padding: '7px 12px',
                    fontSize: '12.5px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    textDecoration: 'none',
                  }}
                >
                  <WhatsAppIcon size={14} />
                  <span>{copy.askWhatsAppBtn}</span>
                </a>
                <button
                  type="button"
                  onClick={() => setStayHelpDismissed(true)}
                  aria-label={copy.dismissLabel}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--mut)',
                    fontSize: '12px',
                    cursor: 'pointer',
                    textDecoration: 'underline',
                  }}
                >
                  {copy.dismissLabel}
                </button>
              </div>
            </div>
          )}
        </form>

        {/* Small 4-item FAQ */}
        <section className="card" data-testid="guide-call-faq">
          <div className="ct" style={{marginTop: 0, fontSize: '16px'}}>
            {copy.faqHeading}
          </div>
          <div style={{display: 'grid', gap: '8px', marginTop: '10px'}}>
            {copy.faqs.map((item) => (
              <details
                key={item.q}
                style={{
                  padding: '10px 12px',
                  borderRadius: '10px',
                  background: 'var(--soft)',
                  border: '1px solid var(--line)',
                }}
              >
                <summary
                  style={{
                    cursor: 'pointer',
                    fontSize: '13.5px',
                    fontWeight: 600,
                    color: 'var(--ink)',
                  }}
                >
                  {item.q}
                </summary>
                <p
                  className="cs"
                  style={{
                    margin: '8px 0 0',
                    fontSize: '13px',
                    lineHeight: 1.5,
                    color: 'var(--ink)',
                  }}
                >
                  {item.a}
                </p>
              </details>
            ))}
          </div>
        </section>
      </div>
    );
  };

  const renderCallStatusCard = () => {
    if (!call) return null;

    if (call.status === 'requested' || call.status === 'confirming') {
      const isConfirming = call.status === 'confirming';
      const whatsappHandoffUrl =
        SUPPORT_WHATSAPP.trim().length > 0
          ? buildCallWhatsAppHandoffUrl(call, {
              name: call.birthDetails?.name || state.name,
              phone: state.phone,
              uiLanguage: langKey,
            })
          : null;

      const handleWhatsAppHandoffClick = () => {
        fireBookingFunnelEvent('post_booking_whatsapp');
        fireBookingFunnelEvent('call_whatsapp_handoff_click');
      };

      const isPaid = call.paymentStatus === 'paid';
      const paidAmt = call.paymentAmountInr ?? ASTROLOGER_CALL_OFFER.priceInr;
      const paidFormatted =
        langKey === 'hi'
          ? `₹${paidAmt.toLocaleString('en-IN')}`
          : `INR ${paidAmt.toLocaleString('en-IN')}`;
      const paymentSummaryLine = isPaid
        ? copy.paymentPaidLabel(paidAmt, call.paymentOrderId)
        : call.paymentStatus === 'entitlement'
          ? copy.paymentEntitlementLabel
          : null;
      const bd = call.birthDetails ?? null;
      const genderReadable = bd?.gender ? formatGenderReadable(bd.gender, langKey) : null;

      return (
        <div className="card gold" data-testid="guide-call-confirmation-card">
          <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
            <span className="lbl2" style={{margin: 0}}>
              {isConfirming ? copy.confirmingKicker : copy.requestedKicker}
            </span>
            <span className="chip">{isConfirming ? copy.confirmingChip : copy.requestedChip}</span>
          </div>

          <div className="ct" style={{marginTop: '8px'}} data-testid="guide-call-confirmation-title">
            {isPaid ? copy.confirmationTitlePaid(paidFormatted) : copy.confirmationTitleIncluded}
          </div>
          <p className="cs" style={{color: 'var(--ink)', marginTop: '4px'}}>
            {copy.confirmationWhatsAppNote}
          </p>

          <div
            data-testid="guide-call-confirmation-summary"
            style={{
              marginTop: '12px',
              padding: '12px 14px',
              borderRadius: '12px',
              background: 'var(--card)',
              border: '1px solid var(--line)',
              display: 'grid',
              gap: '7px',
              fontSize: '13.5px',
            }}
          >
            <div>
              <strong>{copy.summaryBookingId}</strong> {call.id}
            </div>
            {paymentSummaryLine && (
              <div>
                <strong>{copy.summaryPayment}</strong> {paymentSummaryLine}
              </div>
            )}
            <div>
              <strong>{copy.summaryWindows}</strong>{' '}
              {call.windows
                .map((w) => `${formatReadableDate(w.date, langKey)} (${copy.slotLabels[w.slot]})`)
                .join(' / ')}
            </div>
            <div>
              <strong>{copy.summaryLanguage}</strong> {copy.languageChipLabels[call.language] ?? call.language}
            </div>
            <div>
              <strong>{copy.summaryQuestion}</strong> {call.question}
            </div>

            {bd && (
              <div
                data-testid="guide-call-confirmation-birth"
                style={{
                  marginTop: '4px',
                  paddingTop: '8px',
                  borderTop: '1px solid var(--line)',
                  display: 'grid',
                  gap: '4px',
                }}
              >
                <div>
                  <strong>{copy.summaryBirthName}</strong> {bd.name}
                </div>
                <div>
                  <strong>{copy.summaryBirthDob}</strong> {formatBirthDateReadable(bd.dob, langKey)}
                </div>
                <div>
                  <strong>{copy.summaryBirthTob}</strong>{' '}
                  {formatBirthTimeReadable(bd, langKey)}
                </div>
                <div>
                  <strong>{copy.summaryBirthPob}</strong> {bd.pob}
                </div>
                {genderReadable && (
                  <div>
                    <strong>{copy.summaryBirthGender}</strong> {genderReadable}
                  </div>
                )}
              </div>
            )}
          </div>

          {whatsappHandoffUrl && (
            <div style={{marginTop: '14px'}}>
              <a
                href={whatsappHandoffUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="guide-whatsapp-handoff-btn"
                className="btn gold"
                onClick={handleWhatsAppHandoffClick}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  textDecoration: 'none',
                }}
              >
                <WhatsAppIcon size={17} />
                <span>{copy.sendDetailsWhatsAppBtn}</span>
              </a>
            </div>
          )}

          <div style={{display: 'flex', gap: '8px', marginTop: '10px', flexWrap: 'wrap'}}>
            <button
              type="button"
              className="btn line"
              disabled={refreshing}
              onClick={handleRefreshStatus}
              style={{flex: 1, minWidth: '140px'}}
            >
              {refreshing ? copy.checkingBtn : copy.refreshBtn}
            </button>
            {isDev && (
              <a
                href="/console/calls"
                className="btn line"
                style={{
                  flex: 1,
                  minWidth: '140px',
                  textAlign: 'center',
                  textDecoration: 'none',
                }}
              >
                Calls Console
              </a>
            )}
          </div>
        </div>
      );
    }

    if (call.status === 'scheduled' && call.scheduledAt) {
      const joinOpen = isJoinCallEnabled(call.scheduledAt, nowMs);
      const safeMeetUrl = isSafeHttpsUrl(call.meetLink) ? call.meetLink! : null;
      const joinHint = formatTimeUntilJoinWindow(call.scheduledAt, nowMs);

      return (
        <div className="card gold" data-testid="guide-call-scheduled-card">
          <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
            <span className="lbl2" style={{margin: 0}}>
              {copy.confirmedKicker}
            </span>
            <span className="chip g">{copy.scheduledChip}</span>
          </div>
          <div className="big" style={{marginTop: '6px', fontSize: '20px'}}>
            {formatIstDateTime(call.scheduledAt)}
          </div>
          <div className="cs" style={{color: 'var(--ink)'}}>
            {copy.durationWith(
              ASTROLOGER_CALL_OFFER.durationMinutes,
              call.guideName ?? null,
              copy.languageChipLabels[call.language] ?? call.language
            )}
          </div>

          <div
            style={{
              marginTop: '10px',
              padding: '12px 14px',
              borderRadius: '12px',
              background: 'var(--card)',
              border: '1px solid var(--line)',
              fontSize: '13.5px',
              display: 'grid',
              gap: '6px',
            }}
          >
            <div>
              <strong>{copy.summaryBookingId}</strong> {call.id}
            </div>
            <div>
              <strong>{copy.summaryQuestion}</strong> {call.question}
            </div>
          </div>

          <div style={{display: 'grid', gap: '8px', marginTop: '14px'}}>
            {joinOpen && safeMeetUrl ? (
              <a
                href={safeMeetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  textDecoration: 'none',
                }}
              >
                <Icon name="phone" /> {copy.joinCallBtn}
              </a>
            ) : (
              <button
                type="button"
                className="btn"
                disabled
                style={{
                  opacity: 0.55,
                  cursor: 'not-allowed',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                }}
              >
                <Icon name="phone" /> {copy.joinCallBtn}
              </button>
            )}

            <button type="button" className="btn line" onClick={handleDownloadIcs}>
              {copy.addCalendarBtn}
            </button>
          </div>

          <p className="cs" style={{marginTop: '8px', fontSize: '12.5px', textAlign: 'center'}}>
            {joinOpen ? copy.joinReadyHint : joinHint}
          </p>
        </div>
      );
    }

    if (call.status === 'completed') {
      return (
        <div className="card green">
          <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
            <span className="lbl2" style={{margin: 0}}>
              {copy.completedKicker}
            </span>
            <span className="chip g">{copy.completedChip}</span>
          </div>
          <div className="ct" style={{marginTop: '6px'}}>
            {copy.nextStepHeading}
          </div>
          <div className="cs" style={{color: 'var(--ink)', whiteSpace: 'pre-wrap'}}>
            {call.nextStep || copy.defaultNextStep}
          </div>
          <button
            type="button"
            className="btn line"
            style={{marginTop: '12px'}}
            onClick={() => setShowNewRequestForm(true)}
          >
            {copy.bookAnotherBtn}
          </button>
        </div>
      );
    }

    if (call.status === 'cancelled') {
      return (
        <div className="card">
          <div className="lbl2">{copy.cancelledKicker}</div>
          <div className="ct" style={{marginTop: '4px'}}>
            {copy.cancelledHeading}
          </div>
          <p className="cs">{call.cancelReason || copy.cancelledFallback}</p>
          <button
            type="button"
            className="btn"
            style={{marginTop: '10px'}}
            onClick={() => setShowNewRequestForm(true)}
          >
            {copy.pickNewWindowsBtn}
          </button>
        </div>
      );
    }

    return null;
  };

  return (
    <div className="dv-page-shell dv-page-shell--wide" data-testid="guide-tab-shell">
      <div className="pgt">
        <h1>{copy.pageTitle}</h1>
      </div>

      <div className="dv-guide-grid">
        {call && !showNewRequestForm ? renderCallStatusCard() : renderBookingForm()}
      </div>
    </div>
  );
};
