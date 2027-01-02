import {SUPPORT_WHATSAPP} from '../../config/brand.ts';
import type {CallBirthDetails, CallBirthGender, CallRequestRecord} from '../types/ops.ts';
import type {LanguageCode} from '../types/divtara.ts';

export type BookingWhatsAppLang = 'en' | 'hi' | 'hinglish';

export function normalizeWhatsAppLang(raw?: LanguageCode | string | null): BookingWhatsAppLang {
  const s = (raw ?? '').trim().toLowerCase();
  if (s === 'hi' || s === 'hindi') return 'hi';
  if (s === 'hinglish') return 'hinglish';
  return 'en';
}

const SLOT_LABELS_BY_LANG: Record<BookingWhatsAppLang, Record<string, string>> = {
  en: {
    Morning: 'Morning (9 AM - 12 PM)',
    Afternoon: 'Afternoon (12 PM - 5 PM)',
    Evening: 'Evening (5 PM - 9 PM)',
  },
  hi: {
    Morning: 'सुबह (9 से 12 बजे)',
    Afternoon: 'दोपहर (12 से 5 बजे)',
    Evening: 'शाम (5 से 9 बजे)',
  },
  hinglish: {
    Morning: 'Subah (9 AM - 12 PM)',
    Afternoon: 'Dopahar (12 PM - 5 PM)',
    Evening: 'Shaam (5 PM - 9 PM)',
  },
};

const GENDER_LABELS_BY_LANG: Record<BookingWhatsAppLang, Record<Exclude<CallBirthGender, ''>, string>> = {
  en: {
    female: 'Female',
    male: 'Male',
    non_binary: 'Non-binary',
    prefer_not_to_say: 'Prefer not to say',
  },
  hi: {
    female: 'महिला',
    male: 'पुरुष',
    non_binary: 'नॉन-बाइनरी',
    prefer_not_to_say: 'नहीं बताना चाहते',
  },
  hinglish: {
    female: 'Female',
    male: 'Male',
    non_binary: 'Non-binary',
    prefer_not_to_say: 'Nahi batana',
  },
};

const CALL_LANGUAGE_DISPLAY: Record<BookingWhatsAppLang, Record<string, string>> = {
  en: {
    English: 'English',
    Hindi: 'Hindi',
    Hinglish: 'Hinglish',
    Marathi: 'Marathi',
  },
  hi: {
    English: 'अंग्रेज़ी',
    Hindi: 'हिन्दी',
    Hinglish: 'हिंग्लिश',
    Marathi: 'मराठी',
  },
  hinglish: {
    English: 'English',
    Hindi: 'Hindi',
    Hinglish: 'Hinglish',
    Marathi: 'Marathi',
  },
};

/**
 * Extracts digits-only E.164 phone number for wa.me links from the single SUPPORT_WHATSAPP constant.
 */
export function getSupportWhatsAppDigits(raw: string = SUPPORT_WHATSAPP): string {
  return raw.replace(/\D/g, '');
}

/**
 * Formats an ISO date ("2026-12-26") or full ISO timestamp ("2026-12-26T14:00:00.000Z")
 * into a clean IST display label in the selected language.
 */
export function formatCallBookingDateTimeIst(
  call: Pick<CallRequestRecord, 'windows' | 'scheduledAt' | 'createdAt'>,
  lang: BookingWhatsAppLang = 'en'
): string {
  const locale = lang === 'hi' ? 'hi-IN' : 'en-IN';

  if (call.scheduledAt) {
    const dt = new Date(call.scheduledAt);
    if (!Number.isNaN(dt.getTime())) {
      const parts = new Intl.DateTimeFormat(locale, {
        timeZone: 'Asia/Kolkata',
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      }).formatToParts(dt);
      const weekday = parts.find((p) => p.type === 'weekday')?.value ?? '';
      const day = parts.find((p) => p.type === 'day')?.value ?? '';
      const month = parts.find((p) => p.type === 'month')?.value ?? '';
      const hour = parts.find((p) => p.type === 'hour')?.value ?? '';
      const minute = parts.find((p) => p.type === 'minute')?.value ?? '';
      const dayPeriod = (parts.find((p) => p.type === 'dayPeriod')?.value ?? '').toUpperCase();
      if (weekday && day && month && hour && minute) {
        return `${weekday}, ${day} ${month}, ${hour}:${minute} ${dayPeriod}`.trim();
      }
    }
  }

  if (Array.isArray(call.windows) && call.windows.length > 0) {
    const slotLabels = SLOT_LABELS_BY_LANG[lang];
    return call.windows
      .map((w) => {
        const dt = new Date(`${w.date}T06:00:00Z`);
        let dateLabel = w.date;
        if (!Number.isNaN(dt.getTime())) {
          const parts = new Intl.DateTimeFormat(locale, {
            timeZone: 'Asia/Kolkata',
            weekday: 'short',
            day: 'numeric',
            month: 'short',
          }).formatToParts(dt);
          const weekday = parts.find((p) => p.type === 'weekday')?.value ?? '';
          const day = parts.find((p) => p.type === 'day')?.value ?? '';
          const month = parts.find((p) => p.type === 'month')?.value ?? '';
          if (weekday && day && month) {
            dateLabel = `${weekday}, ${day} ${month}`;
          }
        }
        const slotLabel = slotLabels[w.slot] ?? w.slot;
        return `${dateLabel}, ${slotLabel}`;
      })
      .join(' / ');
  }

  return lang === 'hi' ? 'सुविधा अनुसार (IST)' : lang === 'hinglish' ? 'Flexible (IST)' : 'Flexible (IST)';
}

export function formatBirthDateReadable(dob: string | null | undefined, lang: BookingWhatsAppLang = 'en'): string {
  const clean = (dob ?? '').trim();
  if (!clean) return lang === 'hi' ? 'उपलब्ध नहीं' : lang === 'hinglish' ? 'Nahi diya' : 'Not provided';
  const dt = new Date(`${clean}T06:00:00Z`);
  if (Number.isNaN(dt.getTime())) return clean;
  try {
    return new Intl.DateTimeFormat(lang === 'hi' ? 'hi-IN' : 'en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(dt);
  } catch {
    return clean;
  }
}

export function formatBirthTimeReadable(
  birth: Pick<CallBirthDetails, 'tob' | 'timeUnknown'> | null | undefined,
  lang: BookingWhatsAppLang = 'en'
): string {
  if (!birth) {
    return lang === 'hi' ? 'उपलब्ध नहीं' : lang === 'hinglish' ? 'Nahi diya' : 'Not provided';
  }
  if (birth.timeUnknown || !birth.tob?.trim()) {
    return lang === 'hi'
      ? 'जन्म समय ज्ञात नहीं'
      : lang === 'hinglish'
        ? 'Time pata nahi'
        : 'Time not known';
  }
  return birth.tob.trim();
}

export function formatGenderReadable(
  gender: CallBirthGender | string | null | undefined,
  lang: BookingWhatsAppLang = 'en'
): string {
  const clean = (gender ?? '').trim().toLowerCase() as CallBirthGender;
  if (!clean) return '';
  return GENDER_LABELS_BY_LANG[lang][clean] ?? '';
}

export interface CallWhatsAppMessageParams {
  id: string;
  name: string;
  phone?: string;
  dob?: string | null;
  tob?: string | null;
  timeUnknown?: boolean;
  pob?: string | null;
  gender?: CallBirthGender | string | null;
  dateTimeIst: string;
  topic: string;
  language: string;
  paymentStatus?: CallRequestRecord['paymentStatus'];
  paymentAmountInr?: number | null;
  uiLanguage?: BookingWhatsAppLang;
}

/**
 * Builds the post-payment WhatsApp confirmation message strictly in the chosen UI language
 * (English, Hindi in Devanagari, or Hinglish) with zero language mixing.
 */
export function buildCallWhatsAppBookingMessage(params: CallWhatsAppMessageParams): string {
  const lang = params.uiLanguage ?? 'en';
  const clean = (val: string | null | undefined, fallback: string) =>
    (val ?? '').trim().replace(/\s+/g, ' ') || fallback;

  const amount =
    typeof params.paymentAmountInr === 'number' && params.paymentAmountInr > 0
      ? params.paymentAmountInr
      : 1000;
  const isEntitlement = params.paymentStatus === 'entitlement';
  const callLangDisplay = CALL_LANGUAGE_DISPLAY[lang][params.language] ?? params.language;
  const dobDisplay = params.dob ? formatBirthDateReadable(params.dob, lang) : '';
  const tobDisplay =
    params.dob || params.tob || params.timeUnknown !== undefined
      ? formatBirthTimeReadable(
          {tob: params.tob ?? '', timeUnknown: Boolean(params.timeUnknown)},
          lang
        )
      : '';
  const pobDisplay = (params.pob ?? '').trim();
  const genderDisplay = formatGenderReadable(params.gender, lang);
  const phoneDisplay = (params.phone ?? '').trim();

  if (lang === 'hi') {
    const paymentLine = isEntitlement
      ? 'भुगतान: पैक में शामिल'
      : `भुगतान: ₹${amount.toLocaleString('en-IN')} भुगतान हो गया`;
    const lines = [
      'नमस्ते दिव्यांतर, मेरा 30 मिनट का सेशन बुक हो गया है।',
      `बुकिंग आईडी: ${clean(params.id, '-')}`,
      paymentLine,
      `नाम: ${clean(params.name, 'दिव्यांतर ग्राहक')}`,
      ...(phoneDisplay ? [`फ़ोन: ${phoneDisplay}`] : []),
      ...(dobDisplay ? [`जन्म तारीख: ${dobDisplay}`] : []),
      ...(tobDisplay ? [`जन्म समय: ${tobDisplay}`] : []),
      ...(pobDisplay ? [`जन्म स्थान: ${pobDisplay}`] : []),
      ...(genderDisplay ? [`लिंग: ${genderDisplay}`] : []),
      `सवाल: ${clean(params.topic, '-')}`,
      `पसंदीदा समय (IST): ${clean(params.dateTimeIst, 'सुविधा अनुसार (IST)')}`,
      `कॉल की भाषा: ${clean(callLangDisplay, 'हिन्दी')}`,
    ];
    return lines.join('\n');
  }

  if (lang === 'hinglish') {
    const paymentLine = isEntitlement
      ? 'Payment: Pack mein included'
      : `Payment: Paid INR ${amount}`;
    const lines = [
      'Hi Divyantar, mera 30-minute session book ho gaya hai.',
      `Booking ID: ${clean(params.id, '-')}`,
      paymentLine,
      `Naam: ${clean(params.name, 'Divyantar User')}`,
      ...(phoneDisplay ? [`Phone: ${phoneDisplay}`] : []),
      ...(dobDisplay ? [`Janam tareekh: ${dobDisplay}`] : []),
      ...(tobDisplay ? [`Janam samay: ${tobDisplay}`] : []),
      ...(pobDisplay ? [`Janam sthan: ${pobDisplay}`] : []),
      ...(genderDisplay ? [`Gender: ${genderDisplay}`] : []),
      `Sawaal: ${clean(params.topic, '-')}`,
      `Preferred time (IST): ${clean(params.dateTimeIst, 'Flexible (IST)')}`,
      `Call bhasha: ${clean(callLangDisplay, 'Hinglish')}`,
    ];
    return lines.join('\n');
  }

  const paymentLine = isEntitlement
    ? 'Payment: Included in pack'
    : `Payment: Paid INR ${amount}`;
  const lines = [
    'New astrologer call booking',
    `Booking ID: ${clean(params.id, '-')}`,
    paymentLine,
    `Name: ${clean(params.name, 'Divyantar User')}`,
    ...(phoneDisplay ? [`Phone: ${phoneDisplay}`] : []),
    ...(dobDisplay ? [`Date of birth: ${dobDisplay}`] : []),
    ...(tobDisplay ? [`Time of birth: ${tobDisplay}`] : []),
    ...(pobDisplay ? [`Place of birth: ${pobDisplay}`] : []),
    ...(genderDisplay ? [`Gender: ${genderDisplay}`] : []),
    `Question: ${clean(params.topic, '-')}`,
    `Preferred windows (IST): ${clean(params.dateTimeIst, 'Flexible (IST)')}`,
    `Language: ${clean(callLangDisplay, 'English')}`,
  ];
  return lines.join('\n');
}

/**
 * Builds the complete https://wa.me/919180281884?text=<URL-encoded message> post-booking hand-off link
 * derived strictly from the shared SUPPORT_WHATSAPP constant.
 */
export function buildCallWhatsAppHandoffUrl(
  call: Pick<
    CallRequestRecord,
    | 'id'
    | 'userName'
    | 'userPhone'
    | 'birthDetails'
    | 'windows'
    | 'scheduledAt'
    | 'createdAt'
    | 'question'
    | 'language'
    | 'paymentStatus'
    | 'paymentAmountInr'
  >,
  fallback?: {
    name?: string | null;
    phone?: string | null;
    birthDetails?: CallBirthDetails | null;
    uiLanguage?: LanguageCode | BookingWhatsAppLang | null;
  }
): string {
  const lang = normalizeWhatsAppLang(fallback?.uiLanguage);
  const digits = getSupportWhatsAppDigits(SUPPORT_WHATSAPP);
  const birth = call.birthDetails ?? fallback?.birthDetails ?? null;
  const message = buildCallWhatsAppBookingMessage({
    id: call.id,
    name: birth?.name || call.userName || fallback?.name || 'Divyantar User',
    phone: call.userPhone || fallback?.phone || undefined,
    dob: birth?.dob ?? null,
    tob: birth?.tob ?? null,
    timeUnknown: birth?.timeUnknown,
    pob: birth?.pob ?? null,
    gender: birth?.gender ?? null,
    dateTimeIst: formatCallBookingDateTimeIst(call, lang),
    topic: call.question,
    language: call.language,
    paymentStatus: call.paymentStatus,
    paymentAmountInr: call.paymentAmountInr,
    uiLanguage: lang,
  });
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export interface PreBookingWhatsAppParams {
  name?: string | null;
  topic?: string | null;
  uiLanguage?: LanguageCode | BookingWhatsAppLang | null;
}

/**
 * Builds the pre-payment doubts WhatsApp message strictly in the chosen UI language,
 * leaving clean trailing space for the user to type their question.
 */
export function buildPreBookingWhatsAppMessage(params: PreBookingWhatsAppParams): string {
  const lang = normalizeWhatsAppLang(params.uiLanguage);
  const cleanName = (params.name ?? '').trim().replace(/\s+/g, ' ');
  const cleanTopic = (params.topic ?? '').trim().replace(/\s+/g, ' ');

  if (lang === 'hi') {
    const contextParts: string[] = [];
    if (cleanName) contextParts.push(`नाम: ${cleanName}`);
    if (cleanTopic) contextParts.push(`विषय: ${cleanTopic}`);
    const prefix = contextParts.length > 0 ? `${contextParts.join(' | ')}\n` : '';
    return `${prefix}नमस्ते दिव्यांतर, मैं 30 मिनट का सेशन (₹1,000) बुक करने की सोच रहा हूँ, लेकिन पहले एक सवाल है: `;
  }

  if (lang === 'hinglish') {
    const contextParts: string[] = [];
    if (cleanName) contextParts.push(`Naam: ${cleanName}`);
    if (cleanTopic) contextParts.push(`Topic: ${cleanTopic}`);
    const prefix = contextParts.length > 0 ? `${contextParts.join(' | ')}\n` : '';
    return `${prefix}Hi Divyantar, main 30-minute session (INR 1000) book karne ka soch raha hoon, par pehle ek sawaal hai: `;
  }

  const contextParts: string[] = [];
  if (cleanName) contextParts.push(`Name: ${cleanName}`);
  if (cleanTopic) contextParts.push(`Topic: ${cleanTopic}`);
  const prefix = contextParts.length > 0 ? `${contextParts.join(' | ')}\n` : '';
  return `${prefix}Hi Divyantar, I'm thinking of booking a 30-minute session (INR 1000) but have a question first: `;
}

export function buildPreBookingWhatsAppUrl(params: PreBookingWhatsAppParams): string {
  const digits = getSupportWhatsAppDigits(SUPPORT_WHATSAPP);
  const message = buildPreBookingWhatsAppMessage(params);
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

/**
 * Formats complete booking + birth details for the Console Calls 'Copy details' action.
 */
export function formatCallDetailsForCopy(call: CallRequestRecord): string {
  const birth = call.birthDetails;
  const paymentLine =
    call.paymentStatus === 'paid'
      ? `Paid INR ${(call.paymentAmountInr ?? 1000).toLocaleString('en-IN')}${call.paymentOrderId ? ` (${call.paymentOrderId})` : ''}`
      : call.paymentStatus === 'entitlement'
        ? 'Entitlement (included in pack)'
        : 'Unpaid';
  const windowsText = formatCallBookingDateTimeIst(call, 'en');
  const lines = [
    `Booking ID: ${call.id}`,
    `Status: ${call.status}`,
    `Payment: ${paymentLine}`,
    `Name: ${birth?.name || call.userName || 'Divyantar User'}`,
    `Phone: ${call.userPhone || 'Not provided'}`,
    `Date of birth: ${birth?.dob ? formatBirthDateReadable(birth.dob, 'en') + ` (${birth.dob})` : 'Not provided'}`,
    `Time of birth: ${birth ? formatBirthTimeReadable(birth, 'en') : 'Not provided'}`,
    `Place of birth: ${birth?.pob || 'Not provided'}`,
    ...(birth?.gender ? [`Gender: ${formatGenderReadable(birth.gender, 'en')}`] : []),
    `Preferred windows (IST): ${windowsText}`,
    `Language: ${call.language}`,
    `Question: ${call.question}`,
  ];
  return lines.join('\n');
}

export function isMobileUserAgent(userAgent?: string): boolean {
  const ua =
    typeof userAgent === 'string'
      ? userAgent
      : typeof navigator !== 'undefined'
        ? navigator.userAgent
        : '';
  return /Android|iPhone|iPad|iPod|IEMobile|Opera Mini|Mobile/i.test(ua);
}
