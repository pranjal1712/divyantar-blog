import type {LanguageCode} from '../types/divtara.ts';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export const EN_WEEKDAYS_SUN0 = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export const HI_WEEKDAYS_SUN0 = [
  'रविवार',
  'सोमवार',
  'मंगलवार',
  'बुधवार',
  'गुरुवार',
  'शुक्रवार',
  'शनिवार',
] as const;

export interface IstClockParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  dayOfWeek: number; // 0 = Sunday .. 6 = Saturday
  hour: number; // 0-23
  minute: number; // 0-59
  totalMinutes: number;
}

/**
 * Returns wall-clock parts in Asia/Kolkata (IST, UTC+05:30).
 * Accepts an injectable `now` Date for deterministic day/night tests (e.g. 08:00, 19:00, 23:30 IST).
 */
export function getIstClockParts(now: Date = new Date()): IstClockParts {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const hour = ist.getUTCHours();
  const minute = ist.getUTCMinutes();
  return {
    year: ist.getUTCFullYear(),
    month: ist.getUTCMonth() + 1,
    day: ist.getUTCDate(),
    dayOfWeek: ist.getUTCDay(),
    hour,
    minute,
    totalMinutes: hour * 60 + minute,
  };
}

/**
 * Time-aware IST greeting:
 *  - 05:00–11:59 => Good morning
 *  - 12:00–16:59 => Good afternoon
 *  - 17:00–20:59 => Good evening
 *  - 21:00–04:59 => Good evening / Quiet evening (NEVER "Good morning" at night)
 */
export function getIstGreeting(language: LanguageCode = 'en', now: Date = new Date()): string {
  const {hour} = getIstClockParts(now);

  if (language === 'hi') {
    if (hour >= 5 && hour < 12) return 'सुप्रभात';
    if (hour >= 12 && hour < 17) return 'नमस्कार';
    if (hour >= 17 && hour < 21) return 'शुभ संध्या';
    return 'शांत संध्या';
  }

  if (language === 'hinglish') {
    if (hour >= 5 && hour < 12) return 'Good morning';
    if (hour >= 12 && hour < 17) return 'Good afternoon';
    if (hour >= 17 && hour < 21) return 'Good evening';
    return 'Shubh ratri';
  }

  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 17) return 'Good afternoon';
  if (hour >= 17 && hour < 21) return 'Good evening';
  return 'Quiet evening';
}

function toMinutes12h(hhRaw: number, mmRaw: number, meridiem: 'AM' | 'PM' | ''): number {
  let hh = hhRaw;
  if (meridiem === 'PM' && hh < 12) hh += 12;
  if (meridiem === 'AM' && hh === 12) hh = 0;
  return hh * 60 + mmRaw;
}

/**
 * Parses a time window string such as:
 *   "09:00–10:30 AM", "03:00–04:30 PM", "10:30 AM–12:00 PM",
 *   "10:30 AM – 12:30 PM IST", "Tuesday 10:00–11:30 AM"
 * into `{ startMinutes, endMinutes }` since midnight IST (0..1439).
 */
export function parseWindowMinutesRange(
  windowStr: string
): {startMinutes: number; endMinutes: number} | null {
  if (!windowStr || typeof windowStr !== 'string') return null;
  const normalized = windowStr
    .replace(/[—–-]/g, '–')
    .replace(/\bIST\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  const m = normalized.match(
    /(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?\s*(?:–|\bto\b)\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/i
  );
  if (!m) return null;

  const startHh = Number(m[1]);
  const startMm = m[2] ? Number(m[2]) : 0;
  const startMeridiemRaw = (m[3] || '').toUpperCase() as 'AM' | 'PM' | '';
  const endHh = Number(m[4]);
  const endMm = m[5] ? Number(m[5]) : 0;
  const endMeridiem = (m[6] || '').toUpperCase() as 'AM' | 'PM';

  if (
    !Number.isFinite(startHh) ||
    !Number.isFinite(startMm) ||
    !Number.isFinite(endHh) ||
    !Number.isFinite(endMm) ||
    startHh > 23 ||
    endHh > 23 ||
    startMm > 59 ||
    endMm > 59
  ) {
    return null;
  }

  const endMinutes = toMinutes12h(endHh, endMm, endMeridiem);
  let effectiveStartMeridiem: 'AM' | 'PM' = startMeridiemRaw || endMeridiem;
  let startMinutes = toMinutes12h(startHh, startMm, effectiveStartMeridiem);

  // Handle cross-noon ranges without start meridiem, e.g. "11:00–12:30 PM" -> 11:00 AM–12:30 PM
  if (!startMeridiemRaw && startMinutes > endMinutes && endMeridiem === 'PM') {
    effectiveStartMeridiem = 'AM';
    startMinutes = toMinutes12h(startHh, startMm, effectiveStartMeridiem);
  }

  return {startMinutes, endMinutes};
}

/**
 * Parse a window string like "09:00–10:30 AM" or "10:30 AM–12:00 PM IST" to its end time in minutes since midnight.
 */
export function parseWindowEndMinutes(windowStr: string): number | null {
  return parseWindowMinutesRange(windowStr)?.endMinutes ?? null;
}

/**
 * Returns true if `windowStr` explicitly references a future day relative to `now` in IST
 * (e.g. "Tomorrow...", "Kal...", "कल...", or a weekday name different from today's IST weekday).
 */
export function hasExplicitFutureDayPrefix(windowStr: string, now: Date = new Date()): boolean {
  const s = (windowStr || '').trim();
  if (!s) return false;
  if (/\b(?:tomorrow|kal|next\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b|कल/i.test(s)) {
    return true;
  }

  const clock = getIstClockParts(now);
  const todayEn = EN_WEEKDAYS_SUN0[clock.dayOfWeek];
  const todayHi = HI_WEEKDAYS_SUN0[clock.dayOfWeek];

  for (const dayName of EN_WEEKDAYS_SUN0) {
    const shortName = dayName.slice(0, 3);
    const re = new RegExp(`\\b(?:${dayName}|${shortName})\\b`, 'i');
    if (re.test(s) && dayName !== todayEn) {
      return true;
    }
  }
  for (const hiName of HI_WEEKDAYS_SUN0) {
    if (s.includes(hiName) && hiName !== todayHi) {
      return true;
    }
  }
  return false;
}

/**
 * Returns true ONLY if the given time window string is strictly in the FUTURE in IST:
 * - If it explicitly specifies a future day (Tomorrow or a different weekday), returns true.
 * - Otherwise, today must be before 21:00 IST AND the window's start time must be strictly after `now` IST.
 */
export function isWindowFutureInIst(windowStr: string, now: Date = new Date()): boolean {
  if (hasExplicitFutureDayPrefix(windowStr, now)) {
    return true;
  }
  const clock = getIstClockParts(now);
  if (clock.hour >= 21) return false;
  const parsed = parseWindowMinutesRange(windowStr);
  if (!parsed) return true;
  return parsed.startMinutes > clock.totalMinutes;
}

export function getTomorrowWeekdayIst(
  language: LanguageCode = 'en',
  now: Date = new Date()
): string {
  const clock = getIstClockParts(now);
  const nextDow = (clock.dayOfWeek + 1) % 7;
  if (language === 'hi') return HI_WEEKDAYS_SUN0[nextDow];
  return EN_WEEKDAYS_SUN0[nextDow];
}

export interface TimeAwareBestWindowResult {
  isTomorrow: boolean;
  label: string;
  windowText: string;
  weekday: string;
}

/**
 * Ensures any displayed "best window" is strictly in the FUTURE in IST:
 * - If `todayBestHour` already carries a future day prefix from the server (e.g. "Tuesday 10:00–11:30 AM"),
 *   surfaces it cleanly with a future label without double-prefixing "Tomorrow, ...".
 * - Otherwise, if IST hour >= 21 OR today's window start has already passed in IST,
 *   rolls forward to tomorrow/next valid window with a clear future label.
 */
export function resolveTimeAwareBestWindow(params: {
  todayBestHour: string;
  todayWeekday: string;
  tomorrowBestHour: string;
  tomorrowWeekday: string;
  bestHourIsToday?: boolean;
  bestHourDayLabel?: string;
  language?: LanguageCode;
  now?: Date;
}): TimeAwareBestWindowResult {
  const {
    todayBestHour,
    todayWeekday,
    tomorrowBestHour,
    tomorrowWeekday,
    bestHourIsToday,
    bestHourDayLabel,
    language = 'en',
    now = new Date(),
  } = params;

  const alreadyRolledByServer =
    bestHourIsToday === false || hasExplicitFutureDayPrefix(todayBestHour, now);

  if (alreadyRolledByServer) {
    const tomorrowEn = getTomorrowWeekdayIst('en', now);
    const tomorrowHi = getTomorrowWeekdayIst('hi', now);
    const mentionsTomorrow =
      /\b(?:tomorrow|kal)\b|कल/i.test(todayBestHour) ||
      (bestHourDayLabel ? bestHourDayLabel === tomorrowEn || bestHourDayLabel === tomorrowHi : false) ||
      todayBestHour.includes(tomorrowEn) ||
      todayBestHour.includes(tomorrowHi);

    const label = mentionsTomorrow
      ? language === 'hi'
        ? 'कल का सबसे अच्छा समय'
        : language === 'hinglish'
          ? 'Kal ka best window'
          : "Tomorrow's best window"
      : language === 'hi'
        ? 'अगला सबसे अच्छा समय'
        : language === 'hinglish'
          ? 'Agla best window'
          : 'Next best window';

    return {
      isTomorrow: true,
      label,
      windowText: todayBestHour,
      weekday: bestHourDayLabel || tomorrowWeekday,
    };
  }

  const clock = getIstClockParts(now);
  const parsed = parseWindowMinutesRange(todayBestHour);
  const isLateNight = clock.hour >= 21;
  const hasPassed = parsed !== null ? clock.totalMinutes >= parsed.startMinutes : false;
  const useTomorrow = isLateNight || hasPassed;

  if (useTomorrow) {
    const label =
      language === 'hi'
        ? 'कल का सबसे अच्छा समय'
        : language === 'hinglish'
          ? 'Kal ka best window'
          : "Tomorrow's best window";
    const resolvedTomorrowDay =
      tomorrowWeekday && tomorrowWeekday !== todayWeekday
        ? tomorrowWeekday
        : getTomorrowWeekdayIst(language, now);
    const windowText = hasExplicitFutureDayPrefix(tomorrowBestHour, now)
      ? tomorrowBestHour
      : `${resolvedTomorrowDay}, ${tomorrowBestHour}`;
    return {
      isTomorrow: true,
      label,
      windowText,
      weekday: resolvedTomorrowDay,
    };
  }

  const label =
    language === 'hi'
      ? 'आज का सबसे अच्छा समय'
      : language === 'hinglish'
        ? 'Aaj ka best window'
        : "Today's best window";
  return {
    isTomorrow: false,
    label,
    windowText: todayBestHour,
    weekday: todayWeekday,
  };
}

const MONTHS_SHORT_EN = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

const MONTHS_SHORT_HI = [
  'जन', 'फर', 'मार्च', 'अप्रै', 'मई', 'जून',
  'जुल', 'अग', 'सित', 'अक्टू', 'नवं', 'दिसं',
] as const;

const WEEKDAYS_SHORT_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const WEEKDAYS_SHORT_HI = ['रवि', 'सोम', 'मंगल', 'बुध', 'गुरु', 'शुक्र', 'शनि'] as const;

export function formatIstHumanDate(
  now: Date = new Date(),
  language: LanguageCode = 'en'
): string {
  const parts = getIstClockParts(now);
  const weekday =
    language === 'hi'
      ? HI_WEEKDAYS_SUN0[parts.dayOfWeek]
      : EN_WEEKDAYS_SUN0[parts.dayOfWeek];
  const month = MONTHS_SHORT_EN[Math.max(0, Math.min(11, parts.month - 1))];
  return `${weekday}, ${parts.day} ${month} ${parts.year}`;
}

/**
 * Formats an ISO calendar date ("2026-12-12") into a compact human label:
 * - includeWeekday = false -> "12 Dec" (or "12 दिसं" in Hindi)
 * - includeWeekday = true  -> "Sat, 12 Dec" (or "शनि, 12 दिसं" in Hindi)
 * Never returns a raw YYYY-MM-DD ISO string when given a valid ISO date.
 */
export function formatShortHumanDate(
  isoDate: string | null | undefined,
  language: LanguageCode = 'en',
  includeWeekday = false
): string {
  if (!isoDate || typeof isoDate !== 'string') return '';
  const trimmed = isoDate.trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return trimmed;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  if (monthIdx < 0 || monthIdx > 11 || day < 1 || day > 31) return trimmed;
  const utcDate = new Date(Date.UTC(year, monthIdx, day, 12, 0, 0));
  const monthLabel =
    language === 'hi' ? MONTHS_SHORT_HI[monthIdx] : MONTHS_SHORT_EN[monthIdx];
  if (!includeWeekday) {
    return `${day} ${monthLabel}`;
  }
  const dow = utcDate.getUTCDay();
  const weekdayShort =
    language === 'hi' ? WEEKDAYS_SHORT_HI[dow] : WEEKDAYS_SHORT_EN[dow];
  return `${weekdayShort}, ${day} ${monthLabel}`;
}


