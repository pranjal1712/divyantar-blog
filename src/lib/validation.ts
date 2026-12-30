import type {PillarKey, PillarRatingsMap} from '../types/compass.ts';
import type {BirthPlace, LanguageCode, SituationKey, TimeConfidence} from '../types/divtara.ts';
import {isPillarKeyClient} from './pillars.ts';

export const CONSENT_POLICY_VERSION = '2026-04-dpdp-v1';

const VALID_SITUATIONS = new Set<SituationKey>([
  'career',
  'love',
  'money',
  'family',
  'decision',
  'stuck',
]);

const VALID_CONFIDENCES = new Set<TimeConfidence>(['exact', 'approximate', 'unknown']);
const VALID_LANGUAGES = new Set<LanguageCode>(['en', 'hinglish', 'hi']);

export function isValidLanguage(lang: unknown): lang is LanguageCode {
  return typeof lang === 'string' && VALID_LANGUAGES.has(lang as LanguageCode);
}

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export const COUNTRY_DIAL_CODES = [
  {code: '+91', label: 'India (+91)'},
  {code: '+971', label: 'UAE (+971)'},
  {code: '+1', label: 'US / Canada (+1)'},
  {code: '+44', label: 'UK (+44)'},
  {code: '+65', label: 'Singapore (+65)'},
  {code: '+61', label: 'Australia (+61)'},
  {code: '+966', label: 'Saudi Arabia (+966)'},
  {code: '+974', label: 'Qatar (+974)'},
  {code: '+977', label: 'Nepal (+977)'},
  {code: '+49', label: 'Germany (+49)'},
] as const;

/**
 * Normalizes a phone number into E.164 format. Defaults 10-digit Indian numbers to +91,
 * or prepends an explicitly selected country dial code when the input does not start with +.
 * Returns null if the number does not match E.164 rules (+ followed by 7-19 digits).
 */
export function normalizePhoneNumber(raw: string, defaultDialCode = '+91'): string | null {
  const cleaned = raw.trim().replace(/[\s\-()]/g, '');
  if (!cleaned) return null;

  let e164: string;
  if (cleaned.startsWith('+')) {
    e164 = cleaned;
  } else if (defaultDialCode && defaultDialCode !== '+91' && /^\d{6,15}$/.test(cleaned)) {
    const cc = defaultDialCode.startsWith('+') ? defaultDialCode : `+${defaultDialCode}`;
    const trimmedLocal = cleaned.replace(/^0+/, '');
    e164 = `${cc}${trimmedLocal}`;
  } else if (/^[6-9]\d{9}$/.test(cleaned)) {
    e164 = `+91${cleaned}`;
  } else if (/^0[6-9]\d{9}$/.test(cleaned)) {
    e164 = `+91${cleaned.slice(1)}`;
  } else if (/^91[6-9]\d{9}$/.test(cleaned)) {
    e164 = `+${cleaned}`;
  } else if (/^\d{10}$/.test(cleaned)) {
    e164 = `+91${cleaned}`;
  } else {
    return null;
  }

  if (!/^\+[0-9]{7,19}$/.test(e164) || e164.length < 8 || e164.length > 20) {
    return null;
  }

  return e164;
}

/**
 * Auto-formats digits as DD/MM/YYYY while typing.
 */
export function formatDdmmyyyyAutoSlash(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

/**
 * Converts a complete DD/MM/YYYY string into ISO YYYY-MM-DD if valid, or null otherwise.
 */
export function parseDdmmyyyyToIso(ddmmyyyy: string): string | null {
  const m = ddmmyyyy.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  return isValidBirthDateFormat(iso) ? iso : null;
}

/**
 * Converts ISO YYYY-MM-DD to DD/MM/YYYY for text input display.
 */
export function isoToDdmmyyyy(iso: string): string {
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function isValidName(raw: string): boolean {
  const trimmed = raw.trim();
  return trimmed.length >= 1 && trimmed.length <= 60;
}

export function isValidBirthDateFormat(dob: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) return false;
  const [yStr, mStr, dStr] = dob.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (y < 1900 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
}

export function isFutureBirthDate(dob: string, referenceDate: Date = new Date()): boolean {
  if (!isValidBirthDateFormat(dob)) return false;
  const [y, m, d] = dob.split('-').map(Number);
  const todayY = referenceDate.getFullYear();
  const todayM = referenceDate.getMonth() + 1;
  const todayD = referenceDate.getDate();
  if (y > todayY) return true;
  if (y === todayY && m > todayM) return true;
  if (y === todayY && m === todayM && d > todayD) return true;
  return false;
}

export function isAtLeast18(dob: string, referenceDate: Date = new Date()): boolean {
  if (!isValidBirthDateFormat(dob)) return false;
  if (isFutureBirthDate(dob, referenceDate)) return false;
  const [y, m, d] = dob.split('-').map(Number);
  const todayY = referenceDate.getFullYear();
  const todayM = referenceDate.getMonth() + 1;
  const todayD = referenceDate.getDate();

  let age = todayY - y;
  if (todayM < m || (todayM === m && todayD < d)) {
    age -= 1;
  }
  return age >= 18;
}

export function isValidBirthTime(
  birthTime: string | null,
  confidence: TimeConfidence
): boolean {
  if (!VALID_CONFIDENCES.has(confidence)) return false;
  if (confidence === 'unknown') {
    return birthTime === null;
  }
  if (typeof birthTime !== 'string' || !/^[0-2][0-9]:[0-5][0-9]$/.test(birthTime)) {
    return false;
  }
  const hour = Number(birthTime.slice(0, 2));
  return hour >= 0 && hour <= 23;
}

export function isValidBirthPlace(bp: BirthPlace | null | undefined): bp is BirthPlace {
  if (!bp || typeof bp !== 'object') return false;
  return (
    typeof bp.city === 'string' &&
    bp.city.trim().length >= 1 &&
    bp.city.trim().length <= 100 &&
    typeof bp.state === 'string' &&
    bp.state.trim().length <= 100 &&
    typeof bp.country === 'string' &&
    bp.country.trim().length >= 1 &&
    bp.country.trim().length <= 60 &&
    typeof bp.lat === 'number' &&
    Number.isFinite(bp.lat) &&
    bp.lat >= -90 &&
    bp.lat <= 90 &&
    typeof bp.lng === 'number' &&
    Number.isFinite(bp.lng) &&
    bp.lng >= -180 &&
    bp.lng <= 180 &&
    (bp.source === 'cities' || bp.source === 'google_places' || bp.source === 'nominatim')
  );
}

export function isValidContextAnswers(arr: number[]): boolean {
  return (
    Array.isArray(arr) &&
    arr.length === 3 &&
    arr.every((n) => Number.isInteger(n) && n >= 0 && n <= 10)
  );
}

export function isValidNote(note: string): boolean {
  return typeof note === 'string' && note.length <= 90;
}

export function isValidSituation(sit: string): sit is SituationKey {
  return VALID_SITUATIONS.has(sit as SituationKey);
}

export function sanitizeIntakeAnswers(
  raw?: Record<string, unknown> | null
): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const cleaned: Record<string, string> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (count >= 16) break;
    const key = k.trim();
    if (!/^[a-z0-9_]{1,40}$/i.test(key)) continue;
    if (typeof v !== 'string') continue;
    const val = v.trim().slice(0, 200);
    if (!val) continue;
    cleaned[key] = val;
    count += 1;
  }
  return cleaned;
}

export interface ProfileValidationInput {
  name: string;
  birthDate: string;
  birthTime: string | null;
  timeConfidence: TimeConfidence;
  birthPlace: BirthPlace | null;
  situation: SituationKey;
  primaryFocus?: PillarKey;
  secondaryFocus?: PillarKey | null;
  pillarRatings?: PillarRatingsMap;
  unsettledNote?: string;
  contextAnswers: number[];
  note: string;
  intakeAnswers?: Record<string, string>;
  intakeByPillar?: Partial<Record<PillarKey, Record<string, string>>>;
  language?: LanguageCode;
  gender?: 'female' | 'male' | 'non_binary' | 'prefer_not_to_say' | '';
  relationshipStatus?: 'single' | 'dating' | 'married' | 'divorced' | 'prefer_not_to_say' | '';
  occupation?: string;
  currentCity?: string;
  email?: string;
  dailyReportTime?: string;
}

export interface SanitizedProfileFields {
  name: string;
  birthDate: string;
  birthTime: string | null;
  timeConfidence: TimeConfidence;
  birthPlace: BirthPlace;
  situation: SituationKey;
  primaryFocus?: PillarKey;
  secondaryFocus?: PillarKey | null;
  pillarRatings?: PillarRatingsMap;
  unsettledNote?: string;
  contextAnswers: [number, number, number];
  note: string;
  intakeAnswers?: Record<string, string>;
  intakeByPillar?: Partial<Record<PillarKey, Record<string, string>>>;
  language?: LanguageCode;
  gender?: 'female' | 'male' | 'non_binary' | 'prefer_not_to_say' | '';
  relationshipStatus?: 'single' | 'dating' | 'married' | 'divorced' | 'prefer_not_to_say' | '';
  occupation?: string;
  currentCity?: string;
  email?: string;
  dailyReportTime?: string;
}

export function computeProfileCompleteness(input: {
  name?: string | null;
  phone?: string | null;
  birthDate?: string | null;
  birthTime?: string | null;
  timeConfidence?: TimeConfidence | null;
  birthPlace?: BirthPlace | null;
  gender?: string | null;
  relationshipStatus?: string | null;
  occupation?: string | null;
  currentCity?: string | null;
  email?: string | null;
  language?: string | null;
  dailyReportTime?: string | null;
}): number {
  const checks = [
    Boolean(input.name && input.name.trim().length > 0),
    Boolean(input.phone && input.phone.trim().length > 0),
    Boolean(input.birthDate && input.birthDate.trim().length === 10),
    Boolean(input.timeConfidence === 'unknown' || (input.birthTime && input.birthTime.trim().length >= 4)),
    Boolean(input.birthPlace && input.birthPlace.city && input.birthPlace.city.trim().length > 0),
    Boolean(input.gender && input.gender.trim().length > 0),
    Boolean(input.relationshipStatus && input.relationshipStatus.trim().length > 0),
    Boolean(input.occupation && input.occupation.trim().length > 0),
    Boolean(input.currentCity && input.currentCity.trim().length > 0),
    Boolean(input.email && input.email.trim().length > 0),
    Boolean(input.language && input.language.trim().length > 0),
    Boolean(input.dailyReportTime && input.dailyReportTime.trim().length > 0),
  ];
  const filled = checks.filter(Boolean).length;
  return Math.round((filled / checks.length) * 100);
}

export function validateProfileFields(
  input: ProfileValidationInput,
  referenceDate: Date = new Date()
): {ok: true; data: SanitizedProfileFields} | {ok: false; error: string} {
  const trimmedName = input.name.trim();
  if (!isValidName(trimmedName)) {
    return {ok: false, error: 'Please enter your name (1 to 60 characters).'};
  }

  if (!isValidBirthDateFormat(input.birthDate)) {
    return {ok: false, error: 'Please enter a valid date of birth.'};
  }

  if (isFutureBirthDate(input.birthDate, referenceDate)) {
    return {ok: false, error: 'This date is in the future.'};
  }

  if (!VALID_CONFIDENCES.has(input.timeConfidence)) {
    return {ok: false, error: 'Please choose how sure you are of your birth time.'};
  }

  const normalizedBirthTime = input.timeConfidence === 'unknown' ? null : input.birthTime;
  if (!isValidBirthTime(normalizedBirthTime, input.timeConfidence)) {
    return {
      ok: false,
      error: 'Please enter your time of birth, or choose "Unknown".',
    };
  }

  if (!isValidBirthPlace(input.birthPlace)) {
    return {ok: false, error: 'Please choose your place of birth from the suggestions.'};
  }

  if (!isValidSituation(input.situation)) {
    return {ok: false, error: 'Please choose what brings you here.'};
  }

  if (!isValidContextAnswers(input.contextAnswers)) {
    return {ok: false, error: 'Please complete the three context questions.'};
  }

  const trimmedNote = input.note.trim().slice(0, 90);
  if (!isValidNote(trimmedNote)) {
    return {ok: false, error: 'Note must be 90 characters or fewer.'};
  }

  const cleanedIntake = sanitizeIntakeAnswers(input.intakeAnswers);
  const cleanedLanguage = isValidLanguage(input.language) ? input.language : undefined;
  const primaryFocus = isPillarKeyClient(input.primaryFocus) ? input.primaryFocus : undefined;
  const secondaryFocus =
    input.secondaryFocus === null
      ? null
      : isPillarKeyClient(input.secondaryFocus) && input.secondaryFocus !== primaryFocus
        ? input.secondaryFocus
        : undefined;
  const unsettledNote =
    typeof input.unsettledNote === 'string' ? input.unsettledNote.trim().slice(0, 200) : undefined;

  let sanitizedRatings: PillarRatingsMap | undefined;
  if (input.pillarRatings && typeof input.pillarRatings === 'object') {
    const r = input.pillarRatings;
    const keys: PillarKey[] = ['dharma', 'artha', 'kama', 'moksha', 'swasthya'];
    const allValid = keys.every(
      (k) => Number.isInteger(r[k]) && r[k] >= 1 && r[k] <= 5
    );
    if (allValid) {
      sanitizedRatings = {
        dharma: r.dharma,
        artha: r.artha,
        kama: r.kama,
        moksha: r.moksha,
        swasthya: r.swasthya,
      };
    }
  }

  let sanitizedIntakeByPillar: Partial<Record<PillarKey, Record<string, string>>> | undefined;
  if (input.intakeByPillar && typeof input.intakeByPillar === 'object') {
    const out: Partial<Record<PillarKey, Record<string, string>>> = {};
    for (const [pk, rawMap] of Object.entries(input.intakeByPillar)) {
      if (!isPillarKeyClient(pk)) continue;
      const cleanedMap = sanitizeIntakeAnswers(rawMap);
      if (Object.keys(cleanedMap).length > 0) {
        out[pk] = cleanedMap;
      }
    }
    if (Object.keys(out).length > 0) {
      sanitizedIntakeByPillar = out;
    }
  }

  const trimmedEmail = typeof input.email === 'string' ? input.email.trim().slice(0, 120) : undefined;
  if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
    return {ok: false, error: 'Please enter a valid email address, or leave it blank.'};
  }
  const trimmedOccupation =
    typeof input.occupation === 'string' ? input.occupation.trim().slice(0, 80) : undefined;
  const trimmedCurrentCity =
    typeof input.currentCity === 'string' ? input.currentCity.trim().slice(0, 80) : undefined;
  const trimmedDailyTime =
    typeof input.dailyReportTime === 'string' && /^\d{2}:\d{2}$/.test(input.dailyReportTime.trim())
      ? input.dailyReportTime.trim()
      : undefined;

  return {
    ok: true,
    data: {
      name: trimmedName,
      birthDate: input.birthDate,
      birthTime: normalizedBirthTime,
      timeConfidence: input.timeConfidence,
      birthPlace: {
        city: input.birthPlace.city.trim().slice(0, 100),
        state: input.birthPlace.state.trim().slice(0, 100),
        country: input.birthPlace.country.trim().slice(0, 60),
        lat: Number(input.birthPlace.lat.toFixed(6)),
        lng: Number(input.birthPlace.lng.toFixed(6)),
        source: input.birthPlace.source,
      },
      situation: input.situation,
      ...(primaryFocus ? {primaryFocus} : {}),
      ...(secondaryFocus !== undefined ? {secondaryFocus} : {}),
      ...(sanitizedRatings ? {pillarRatings: sanitizedRatings} : {}),
      ...(unsettledNote !== undefined ? {unsettledNote} : {}),
      contextAnswers: [
        input.contextAnswers[0],
        input.contextAnswers[1],
        input.contextAnswers[2],
      ],
      note: trimmedNote,
      ...(Object.keys(cleanedIntake).length > 0 ? {intakeAnswers: cleanedIntake} : {}),
      ...(sanitizedIntakeByPillar ? {intakeByPillar: sanitizedIntakeByPillar} : {}),
      ...(cleanedLanguage ? {language: cleanedLanguage} : {}),
      ...(input.gender !== undefined ? {gender: input.gender} : {}),
      ...(input.relationshipStatus !== undefined ? {relationshipStatus: input.relationshipStatus} : {}),
      ...(trimmedOccupation !== undefined ? {occupation: trimmedOccupation} : {}),
      ...(trimmedCurrentCity !== undefined ? {currentCity: trimmedCurrentCity} : {}),
      ...(trimmedEmail !== undefined ? {email: trimmedEmail} : {}),
      ...(trimmedDailyTime !== undefined ? {dailyReportTime: trimmedDailyTime} : {}),
    },
  };
}

export function formatBirthDateDisplay(dob: string): string {
  if (!isValidBirthDateFormat(dob)) return dob;
  const [y, m, d] = dob.split('-').map(Number);
  return `${d} ${MONTH_NAMES[m - 1]} ${y}`;
}

export function formatBirthTimeDisplay(
  birthTime: string | null,
  confidence: TimeConfidence
): string {
  if (confidence === 'unknown' || !birthTime) {
    return 'Birth time unknown';
  }
  const [hStr, minStr] = birthTime.split(':');
  const h24 = Number(hStr);
  if (!Number.isFinite(h24)) return birthTime;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const base = `${h12}:${minStr} ${suffix}`;
  return confidence === 'approximate' ? `~${base}` : base;
}

export function formatBirthPlaceDisplay(bp: BirthPlace | null): string {
  if (!bp) return '';
  if (bp.state && bp.state.toLowerCase() !== bp.city.toLowerCase()) {
    return `${bp.city}, ${bp.state}`;
  }
  return bp.country ? `${bp.city}, ${bp.country}` : bp.city;
}
