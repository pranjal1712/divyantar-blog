import crypto from 'crypto';
import {DateTime} from 'luxon';
import {z} from 'zod';
import type {PersonalContextRecord, PillarKey, PillarRatingsMap} from '../../src/types/compass.ts';
import type {
  BirthPlace,
  FirstReadingResponse,
  FirestoreUserProfile,
  HelpIntentKey,
  LanguageCode,
  SituationKey,
  TimeConfidence,
} from '../../src/types/divtara.ts';
import {buildChartInBrief} from '../../src/lib/chartInBrief.ts';
import {computeProfileCompleteness, normalizePhoneNumber} from '../../src/lib/validation.ts';
import type {SourceAttributionInput} from '../../config/sourceAttribution.ts';
import {buildUserAttributionWriteFields} from '../auth/attributionServer.ts';
import {getAuthMode} from '../auth/fixedCode.ts';
import {getTesterLoginCode, isPhoneInTestPhoneAllowlist} from '../config/launchFlags.ts';
import {saveUserChartCache} from '../chart/cache.ts';
import {computeChart, validateChartInput} from '../chart/engine.ts';
import {computeUnknownTimeDashaRange} from '../chart/factsLibrary.ts';
import {invalidateDailyPayloadsForUser} from '../daily/payloadService.ts';
import {deleteUserSummaryCache} from '../summary/service.ts';
import {getWindows} from '../timing/getWindows.ts';
import {
  isPillarKey,
  mapPillarToLegacySituation,
  mapSituationToPillar,
} from '../compass/pillars.ts';
import {getIstDateString} from '../daily/ist.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {assertSafeUserSeed} from '../safety/dataSafetyGuard.ts';
import {normalizeLanguage} from '../guidance/language.ts';
import {isTestingOpenReportEnabled} from '../orders/service.ts';
import {
  rebuildPersonalContext,
  savePillarRating,
  upsertUserOverlayMemory,
} from '../personalContext/service.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';
import {extractIntakeDateMeta, type IntakeDateMeta} from './dateParser.ts';

export const MAX_BIRTH_CORRECTIONS_PER_MONTH = 2;

export const SERVER_CONSENT_POLICY_VERSION = '2026-04-dpdp-v1';

const VALID_SITUATIONS = ['career', 'love', 'money', 'family', 'decision', 'stuck'] as const;
const VALID_PILLARS = ['dharma', 'artha', 'kama', 'moksha', 'swasthya'] as const;
const VALID_CONFIDENCES = ['exact', 'approximate', 'unknown'] as const;
const VALID_LANGUAGES = ['en', 'hinglish', 'hi'] as const;
const VALID_HELP_INTENTS = [
  'ask_question',
  'decision_timing',
  'area_guidance',
  'just_clarity',
] as const;

const USER_PROFILE_CACHE_TTL_MS = 60_000;
const userDocCache = new Map<
  string,
  {raw: Record<string, unknown> | null; profile: FirestoreUserProfile | null; cachedAtMs: number}
>();
const userDocInFlight = new Map<
  string,
  Promise<{raw: Record<string, unknown> | null; profile: FirestoreUserProfile | null}>
>();

class CacheInvalidatingUserMap extends Map<string, FirestoreUserProfile> {
  override set(key: string, value: FirestoreUserProfile): this {
    userDocCache.delete(key);
    return super.set(key, value);
  }
  override delete(key: string): boolean {
    userDocCache.delete(key);
    return super.delete(key);
  }
  override clear(): void {
    userDocCache.clear();
    userDocInFlight.clear();
    super.clear();
  }
}

const usersMemory = new CacheInvalidatingUserMap();
const consentLogsMemory = new Map<string, Array<Record<string, unknown>>>();
const homePrefsOverlayMemory = new Map<
  string,
  {
    activeHomeTab?: PillarKey;
    coachMarkDismissed?: boolean;
    lastVisitAt?: string | null;
    previousVisitAt?: string | null;
    tabVisits?: Partial<Record<PillarKey, number>>;
    language?: LanguageCode;
    incomeSources?: string[];
    dependents?: string[];
    biggestWorries?: string[];
    contextMultiAnswers?: Partial<Record<SituationKey, number[][]>>;
  }
>();

function isSubstantiveProfileRecord(profile: FirestoreUserProfile | null): boolean {
  if (!profile) return false;
  const hasRealConsent = Boolean(profile.consent?.isOver18 && profile.consent?.acceptedDataUse);
  const hasBirthCore = Boolean(
    profile.name &&
      profile.name.trim().length > 0 &&
      profile.birthDate &&
      profile.birthDate.trim().length === 10 &&
      profile.birthPlace
  );
  return profile.onboardingCompleted === true || hasBirthCore || hasRealConsent;
}

function applyHomePrefsOverlay(
  uid: string,
  profile: FirestoreUserProfile
): FirestoreUserProfile {
  const overlay = homePrefsOverlayMemory.get(uid);
  if (!overlay) return profile;
  return {
    ...profile,
    activeHomeTab: overlay.activeHomeTab ?? profile.activeHomeTab,
    coachMarkDismissed:
      overlay.coachMarkDismissed !== undefined
        ? overlay.coachMarkDismissed
        : profile.coachMarkDismissed,
    lastVisitAt: overlay.lastVisitAt ?? profile.lastVisitAt,
    previousVisitAt: overlay.previousVisitAt ?? profile.previousVisitAt,
    tabVisits: overlay.tabVisits
      ? {...(profile.tabVisits ?? {}), ...overlay.tabVisits}
      : profile.tabVisits,
    language: overlay.language ?? profile.language,
    incomeSources: overlay.incomeSources ?? profile.incomeSources,
    dependents: overlay.dependents ?? profile.dependents,
    biggestWorries: overlay.biggestWorries ?? profile.biggestWorries,
    contextMultiAnswers: overlay.contextMultiAnswers ?? profile.contextMultiAnswers,
  };
}

function timestampToIso(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && 'toDate' in value && typeof (value as {toDate: unknown}).toDate === 'function') {
    try {
      return (value as {toDate: () => Date}).toDate().toISOString();
    } catch {
      return null;
    }
  }
  return null;
}

function isValidCalendarDateIso(dob: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) return false;
  const [y, m, d] = dob.split('-').map(Number);
  if (y < 1900 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function isAdult18Plus(dob: string, referenceDate: Date = new Date()): boolean {
  if (!isValidCalendarDateIso(dob)) return false;
  const [y, m, d] = dob.split('-').map(Number);
  const todayY = referenceDate.getUTCFullYear();
  const todayM = referenceDate.getUTCMonth() + 1;
  const todayD = referenceDate.getUTCDate();
  let age = todayY - y;
  if (todayM < m || (todayM === m && todayD < d)) {
    age -= 1;
  }
  return age >= 18;
}

const LEGACY_MONEY_EARN_OPTIONS = ['Salary', 'Business', 'Freelance', 'Not earning'] as const;
const LEGACY_MONEY_DEPENDENTS_OPTIONS = ['Just me', 'Partner', 'Kids', 'Parents'] as const;
const LEGACY_MONEY_WORRY_OPTIONS = ['Savings', 'Debt', 'Income', 'A big purchase'] as const;

export function normalizeMultiStringList(raw: unknown, maxItems = 8): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const pushVal = (v: string) => {
    const clean = v.trim().slice(0, 60);
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  };

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (out.length >= maxItems) break;
      if (typeof item === 'string') {
        pushVal(item);
      } else if (typeof item === 'number' && Number.isFinite(item)) {
        pushVal(String(item));
      }
    }
  } else if (typeof raw === 'string') {
    const parts = raw.split(/\s*[,+/]\s*/);
    for (const part of parts) {
      if (out.length >= maxItems) break;
      pushVal(part);
    }
  }
  return out;
}

/**
 * Enforces "Just me" exclusivity for the "Who depends on you?" multi-select question.
 * - If "Just me" is selected along with others and is the last added item (or alone), returns ["Just me"].
 * - If other dependents exist alongside "Just me" (e.g. legacy/dirty input), drops "Just me" so real dependents win.
 */
export function normalizeDependentsSelection(raw: unknown): string[] {
  const list = normalizeMultiStringList(raw, 6);
  if (list.length <= 1) return list;
  const nonExclusive = list.filter((item) => item.toLowerCase() !== 'just me');
  if (nonExclusive.length === 0) return ['Just me'];
  return nonExclusive;
}

export function toggleDependentOption(current: string[], option: string): string[] {
  const cleanOption = option.trim();
  if (!cleanOption) return normalizeDependentsSelection(current);
  const lower = cleanOption.toLowerCase();
  const exists = current.some((v) => v.toLowerCase() === lower);

  if (lower === 'just me') {
    return exists ? [] : ['Just me'];
  }
  const withoutExclusive = current.filter((v) => v.toLowerCase() !== 'just me');
  if (exists) {
    return withoutExclusive.filter((v) => v.toLowerCase() !== lower);
  }
  return [...withoutExclusive, cleanOption];
}

/**
 * Migrates legacy single-value intake fields or legacy single-index money contextAnswers
 * into normalized string arrays (incomeSources, dependents, biggestWorries).
 */
export function migrateLegacySingleIntakeToArrays(raw: Record<string, unknown>): {
  incomeSources: string[];
  dependents: string[];
  biggestWorries: string[];
} {
  const intakeObj =
    raw.intakeAnswers && typeof raw.intakeAnswers === 'object' && !Array.isArray(raw.intakeAnswers)
      ? (raw.intakeAnswers as Record<string, unknown>)
      : {};
  const arthaIntake =
    raw.intakeByPillar &&
    typeof raw.intakeByPillar === 'object' &&
    !Array.isArray(raw.intakeByPillar) &&
    (raw.intakeByPillar as Record<string, unknown>).artha &&
    typeof (raw.intakeByPillar as Record<string, unknown>).artha === 'object'
      ? ((raw.intakeByPillar as Record<string, unknown>).artha as Record<string, unknown>)
      : {};

  let incomeSources = normalizeMultiStringList(
    raw.incomeSources ?? intakeObj.income_sources ?? arthaIntake.income_sources ?? intakeObj.how_earn
  );
  let dependents = normalizeDependentsSelection(
    raw.dependents ?? intakeObj.dependents ?? arthaIntake.dependents ?? intakeObj.who_depends
  );
  let biggestWorries = normalizeMultiStringList(
    raw.biggestWorries ??
      intakeObj.biggest_worries ??
      arthaIntake.biggest_worries ??
      intakeObj.biggest_worry
  );

  // Fallback migration from legacy single-index contextAnswers when situation was 'money'
  if (raw.situation === 'money' && Array.isArray(raw.contextAnswers) && raw.contextAnswers.length === 3) {
    const [i0, i1, i2] = raw.contextAnswers.map((n) => Number(n));
    if (incomeSources.length === 0 && Number.isInteger(i0) && LEGACY_MONEY_EARN_OPTIONS[i0]) {
      incomeSources = [LEGACY_MONEY_EARN_OPTIONS[i0]];
    }
    if (dependents.length === 0 && Number.isInteger(i1) && LEGACY_MONEY_DEPENDENTS_OPTIONS[i1]) {
      dependents = [LEGACY_MONEY_DEPENDENTS_OPTIONS[i1]];
    }
    if (biggestWorries.length === 0 && Number.isInteger(i2) && LEGACY_MONEY_WORRY_OPTIONS[i2]) {
      biggestWorries = [LEGACY_MONEY_WORRY_OPTIONS[i2]];
    }
  }

  return {incomeSources, dependents, biggestWorries};
}

function sanitizeIntakeAnswersMap(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const cleaned: Record<string, string> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 16) break;
    const key = k.trim();
    if (!/^[a-z0-9_]{1,40}$/i.test(key)) continue;
    if (v === null || v === undefined) continue;
    const strVal = Array.isArray(v)
      ? normalizeMultiStringList(v, 8).join(', ')
      : typeof v === 'string'
        ? v.trim()
        : String(v).trim();
    const bounded = strVal.slice(0, 200);
    if (!bounded) continue;
    cleaned[key] = bounded;
    count += 1;
  }
  return cleaned;
}

const birthPlaceSchema = z.object({
  city: z.string().trim().min(1, 'Please choose your place of birth.').max(100),
  state: z
    .string()
    .optional()
    .transform((v) => (typeof v === 'string' ? v.trim().slice(0, 100) : '')),
  country: z
    .string()
    .optional()
    .transform((v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 60) : 'India')),
  lat: z.coerce
    .number()
    .refine((n) => Number.isFinite(n) && n >= -90 && n <= 90, 'Birth place latitude is out of range.'),
  lng: z.coerce
    .number()
    .refine((n) => Number.isFinite(n) && n >= -180 && n <= 180, 'Birth place longitude is out of range.'),
  timezone: z.string().trim().max(80).optional(),
  source: z
    .unknown()
    .transform((v): BirthPlace['source'] => {
      if (v === 'cities' || v === 'google_places' || v === 'nominatim') return v;
      return 'cities';
    }),
});

const pillarRatingsSchema = z.object({
  dharma: z.coerce.number().int().min(1).max(5),
  artha: z.coerce.number().int().min(1).max(5),
  kama: z.coerce.number().int().min(1).max(5),
  moksha: z.coerce.number().int().min(1).max(5),
  swasthya: z.coerce.number().int().min(1).max(5),
});

export const onboardingIntakeSchema = z
  .object({
    name: z
      .string({error: 'Please enter your name (1 to 60 characters).'})
      .trim()
      .min(1, 'Please enter your name (1 to 60 characters).')
      .max(60, 'Name must be 60 characters or fewer.'),
    birthDate: z
      .string({error: 'Please enter a valid date of birth.'})
      .trim()
      .refine((v) => isValidCalendarDateIso(v), 'Please enter a valid date of birth (YYYY-MM-DD).')
      .refine((v) => v <= new Date().toISOString().slice(0, 10), 'Date of birth cannot be in the future.'),
    timeConfidence: z.enum(VALID_CONFIDENCES, {
      error: 'Please choose how sure you are of your birth time.',
    }),
    birthTime: z.string().trim().nullable().optional(),
    birthPlace: birthPlaceSchema,
    situation: z.enum(VALID_SITUATIONS).optional(),
    primaryFocus: z.enum(VALID_PILLARS).optional(),
    secondaryFocus: z.enum(VALID_PILLARS).nullable().optional(),
    pillarRatings: pillarRatingsSchema.optional(),
    unsettledNote: z
      .string()
      .optional()
      .transform((v) => (typeof v === 'string' ? v.trim().slice(0, 200) : undefined)),
    contextAnswers: z
      .array(z.coerce.number().int().min(0).max(10))
      .length(3, 'Please complete the three context questions.')
      .optional(),
    contextMultiAnswers: z
      .record(z.string(), z.array(z.array(z.coerce.number().int().min(0).max(10)).max(8)).max(6))
      .optional(),
    incomeSources: z
      .union([z.string(), z.array(z.string())])
      .optional()
      .transform((v) => (v === undefined ? undefined : normalizeMultiStringList(v, 8))),
    dependents: z
      .union([z.string(), z.array(z.string())])
      .optional()
      .transform((v) => (v === undefined ? undefined : normalizeDependentsSelection(v))),
    biggestWorries: z
      .union([z.string(), z.array(z.string())])
      .optional()
      .transform((v) => (v === undefined ? undefined : normalizeMultiStringList(v, 8))),
    activeHomeTab: z.enum(VALID_PILLARS).optional(),
    note: z
      .string()
      .optional()
      .transform((v) => (typeof v === 'string' ? v.trim().slice(0, 90) : '')),
    intakeAnswers: z.record(z.string(), z.unknown()).optional(),
    intakeByPillar: z.record(z.string(), z.unknown()).optional(),
    helpIntent: z.enum(VALID_HELP_INTENTS).optional(),
    language: z.enum(VALID_LANGUAGES).optional(),
    gender: z.enum(['female', 'male', 'non_binary', 'prefer_not_to_say', '']).optional(),
    relationshipStatus: z
      .enum(['single', 'dating', 'married', 'divorced', 'prefer_not_to_say', ''])
      .optional(),
    occupation: z
      .string()
      .optional()
      .transform((v) => (typeof v === 'string' ? v.trim().slice(0, 80) : undefined)),
    currentCity: z
      .string()
      .optional()
      .transform((v) => (typeof v === 'string' ? v.trim().slice(0, 80) : undefined)),
    email: z
      .string()
      .optional()
      .transform((v) => (typeof v === 'string' ? v.trim().slice(0, 120) : undefined))
      .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Please enter a valid email address.'),
    dailyReportTime: z
      .string()
      .optional()
      .transform((v) => (typeof v === 'string' ? v.trim().slice(0, 10) : undefined))
      .refine((v) => !v || /^\d{2}:\d{2}$/.test(v), 'Daily report time must be HH:MM.'),
    markOnboardingCompleted: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.timeConfidence !== 'unknown') {
      const bt = typeof data.birthTime === 'string' ? data.birthTime.trim() : '';
      if (!/^[0-2][0-9]:[0-5][0-9]$/.test(bt) || Number(bt.slice(0, 2)) > 23) {
        ctx.addIssue({
          code: 'custom',
          path: ['birthTime'],
          message: 'Please enter your time of birth (HH:MM), or choose "Unknown".',
        });
      }
    }
  });

export const firstReadingSchema = z
  .object({
    name: z
      .string({error: 'Please enter your name.'})
      .trim()
      .min(1, 'Please enter your name.')
      .max(60, 'Name must be 60 characters or fewer.'),
    birthDate: z
      .string({error: 'Please enter a valid date of birth.'})
      .trim()
      .refine((v) => isValidCalendarDateIso(v), 'Please enter a valid date of birth (YYYY-MM-DD).')
      .refine((v) => v <= new Date().toISOString().slice(0, 10), 'Date of birth cannot be in the future.'),
    timeConfidence: z.enum(VALID_CONFIDENCES).default('unknown'),
    birthTime: z.string().trim().nullable().optional(),
    birthPlace: birthPlaceSchema,
    language: z.enum(VALID_LANGUAGES).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.timeConfidence !== 'unknown') {
      const bt = typeof data.birthTime === 'string' ? data.birthTime.trim() : '';
      if (!/^[0-2][0-9]:[0-5][0-9]$/.test(bt) || Number(bt.slice(0, 2)) > 23) {
        ctx.addIssue({
          code: 'custom',
          path: ['birthTime'],
          message: 'Please enter your time of birth (HH:MM), or choose "I don\'t know".',
        });
      }
    }
  });

const MOON_SIGN_TRAIT: Record<string, Record<LanguageCode, string>> = {
  Aries: {
    en: 'You tend to move quickly once your mind is clear, and stagnation drains you faster than hard work.',
    hinglish: 'Mind clear hote hi aap jaldi action lete hain — confusion se zyada ruka hua rehna aapko thakata hai.',
    hi: 'मन स्पष्ट होते ही आप तेज़ी से कदम बढ़ाते हैं — मेहनत से ज़्यादा अनिश्चितता आपको थकाती है।',
  },
  Taurus: {
    en: 'You value steady ground and real numbers before making a big shift.',
    hinglish: 'Aap bada kadam lene se pehle stability aur concrete numbers dekhna pasand karte hain.',
    hi: 'बड़ा बदलाव करने से पहले आप स्थिरता और ठोस आधार देखना पसंद करते हैं।',
  },
  Gemini: {
    en: 'Your mind weighs many angles at once — one clear conversation usually brings instant relief.',
    hinglish: 'Aapka dimaag ek saath kai options sochta hai — ek seedhi baat aapko turant sukoon deti hai.',
    hi: 'आपका मन एक साथ कई पहलू सोचता है — एक स्पष्ट बातचीत आपको तुरंत राहत देती है।',
  },
  Cancer: {
    en: 'You feel the emotional weight of decisions deeply, especially when family or home comfort is involved.',
    hinglish: 'Aap decisions ko dil se mehsoos karte hain, khaaskar jab family ya sukoon juda ho.',
    hi: 'आप निर्णयों को गहराई से महसूस करते हैं, खासकर जब परिवार या मन का सुकून जुड़ा हो।',
  },
  Leo: {
    en: 'You do your best when you feel respected and have clear ownership over your next step.',
    hinglish: 'Jab aapko respect aur clear ownership milti hai, aap apna best dete hain.',
    hi: 'जब आपको सम्मान और स्पष्ट ज़िम्मेदारी मिलती है, तो आप अपना सर्वश्रेष्ठ देते हैं।',
  },
  Virgo: {
    en: 'You notice details others miss, which helps you plan well — though over-checking can feel tiring.',
    hinglish: 'Aap chhoti details pakad lete hain jo doosre miss karte hain — bas zyada sochna kabhi thaka deta hai.',
    hi: 'आप बारीक बातें जल्दी पकड़ लेते हैं — बस ज़रूरत से ज़्यादा सोचना कभी-कभी थका देता है।',
  },
  Libra: {
    en: 'You seek fairness and calm balance, and unfinished conversations linger on your mind.',
    hinglish: 'Aap balance aur fairness chahte hain, aur adhoori baatein aapke mann mein ghoomti rehti hain.',
    hi: 'आप संतुलन और निष्पक्षता चाहते हैं, और अधूरी बातें मन पर भारी रहती हैं।',
  },
  Scorpio: {
    en: 'You think deeply and prefer privacy while figuring things out — half-answers never satisfy you.',
    hinglish: 'Aap gehrai se sochte hain aur aadhi-adhoori baaton se santusht nahi hote.',
    hi: 'आप गहराई से सोचते हैं और आधे-अधूरे उत्तरों से संतुष्ट नहीं होते।',
  },
  Sagittarius: {
    en: 'You feel lighter when you can see the bigger picture and a clear road ahead.',
    hinglish: 'Jab aage ka bada raasta saaf dikhta hai, tab aapka mann halka rehta hai.',
    hi: 'जब आगे की बड़ी तस्वीर साफ दिखती है, तो आपका मन हल्का रहता है।',
  },
  Capricorn: {
    en: 'You carry responsibility quietly and prefer practical, dependable plans over empty promises.',
    hinglish: 'Aap zimmedari shanti se nibhate hain aur hawa-hawai baaton se zyada practical plan par bharosa karte hain.',
    hi: 'आप ज़िम्मेदारी शांति से निभाते हैं और खोखले वादों से ज़्यादा व्यावहारिक योजना पर भरोसा करते हैं।',
  },
  Aquarius: {
    en: 'You need room to think independently and rarely feel calm when rushed into someone else’s timeline.',
    hinglish: 'Aapko apni pace par sochne ki jagah chahiye — kisi aur ki jaldi mein aap comfortable nahi hote.',
    hi: 'आपको अपनी गति से सोचने की जगह चाहिए — किसी की जल्दबाज़ी में आप सहज नहीं होते।',
  },
  Pisces: {
    en: 'You pick up on moods around you quickly, so a quiet pause helps you hear your own mind clearly.',
    hinglish: 'Aap aas-paas ka mahaul jaldi bhaanp lete hain, isliye thoda shaant rukna aapko clarity deta hai.',
    hi: 'आप आसपास के माहौल को जल्दी महसूस करते हैं, इसलिए थोड़ा शांत रुकना आपको स्पष्टता देता है।',
  },
};

const PERIOD_REASSURANCE: Record<string, Record<LanguageCode, string>> = {
  Sun: {
    en: 'A steadying phase for owning your voice and choosing what truly matters to you.',
    hinglish: 'Yeh apni baat saaf rakhne aur jo sach mein zaroori hai use chunne ka daur hai.',
    hi: 'यह अपनी बात स्पष्ट रखने और जो सच में ज़रूरी है उसे चुनने का समय है।',
  },
  Moon: {
    en: 'A softer, more reflective phase — honouring your peace of mind helps every decision go smoother.',
    hinglish: 'Yeh thoda shaant aur emotional clarity ka daur hai — mann ka sukoon rakhne se faisle aasan honge.',
    hi: 'यह थोड़ा शांत और भावनात्मक स्पष्टता का समय है — मन का सुकून रखने से निर्णय आसान होंगे।',
  },
  Mars: {
    en: 'An active phase with forward drive — channel energy into one clear priority rather than rushing.',
    hinglish: 'Yeh action aur energy ka daur hai — jaldi ke bajay ek clear priority par focus rakhein.',
    hi: 'यह सक्रियता और ऊर्जा का समय है — जल्दबाज़ी के बजाय एक स्पष्ट प्राथमिकता पर ध्यान दें।',
  },
  Mercury: {
    en: 'A practical phase for conversations, learning, and sorting out details on paper.',
    hinglish: 'Yeh baat-cheet, seekhne aur cheezein likhkar clear karne ka practical daur hai.',
    hi: 'यह बातचीत, सीखने और बातों को लिखित रूप में स्पष्ट करने का व्यावहारिक समय है।',
  },
  Jupiter: {
    en: 'A supportive phase for steady growth, wise counsel, and building something that lasts.',
    hinglish: 'Yeh steady growth, sahi salah aur lamba chalne wala base banane ka accha daur hai.',
    hi: 'यह स्थिर प्रगति, सही सलाह और टिकाऊ आधार बनाने का सहायक समय है।',
  },
  Venus: {
    en: 'A calmer phase that supports comfort, warmer relationships, and balanced money choices.',
    hinglish: 'Yeh shaant daur hai jo rishton mein garmahat aur balanced money decisions ko support karta hai.',
    hi: 'यह शांत समय है जो रिश्तों में सहजता और संतुलित आर्थिक निर्णयों का समर्थन करता है।',
  },
  Saturn: {
    en: 'A deliberate, brick-by-brick phase — progress may feel slower, yet what you build now holds steady.',
    hinglish: 'Yeh dheere-dheere mazboot base banane ka daur hai — speed thodi slow lag sakti hai, par result tikau hota hai.',
    hi: 'यह धीरे-धीरे मज़बूत नींव बनाने का समय है — गति धीमी लग सकती है, पर परिणाम टिकाऊ होते हैं।',
  },
  Rahu: {
    en: 'A turning-point phase full of new ideas — verify facts calmly before jumping at bright promises.',
    hinglish: 'Yeh naye ideas aur badlaav ka daur hai — bade vaadon se pehle facts shaanti se check kar lein.',
    hi: 'यह नए विचारों और बदलाव का समय है — किसी बड़े वादे से पहले तथ्य शांति से जांच लें।',
  },
  Ketu: {
    en: 'A simplifying phase — letting go of what drains you makes space for real clarity.',
    hinglish: 'Yeh cheezein simple karne ka daur hai — jo thakata hai use chhodne se asli clarity aati hai.',
    hi: 'यह चीज़ों को सरल बनाने का समय है — जो थकाता है उसे छोड़ने से सच्ची स्पष्टता मिलती है।',
  },
};

export function computeFirstReading(
  rawInput: unknown,
  now: Date = new Date()
):
  | {ok: true; reading: FirstReadingResponse}
  | {ok: false; statusCode: 400; code: 'VALIDATION_ERROR'; error: string} {
  const parsed = firstReadingSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Please check your birth details.',
    };
  }

  const data = parsed.data;
  const lang = normalizeLanguage(data.language);
  const dateIst = getIstDateString(now);
  const normalizedBirthTime =
    data.timeConfidence === 'unknown' ? null : (data.birthTime ?? '').trim() || null;

  const validatedChartInput = validateChartInput({
    birthDate: data.birthDate,
    birthTime: normalizedBirthTime,
    timeConfidence: data.timeConfidence,
    lat: data.birthPlace.lat,
    lng: data.birthPlace.lng,
    timezone: data.birthPlace.timezone,
    asOfDate: dateIst,
  });

  const chart = computeChart(validatedChartInput);
  const brief = buildChartInBrief(chart.chartFacts);
  const moonSign = brief.moonSign && brief.moonSign !== 'Unknown' ? brief.moonSign : 'Moon';
  const unknownRange =
    data.timeConfidence === 'unknown'
      ? computeUnknownTimeDashaRange(validatedChartInput, dateIst)
      : null;
  const periodLord = unknownRange?.primaryLord || brief.currentMainPeriod.lord || 'Jupiter';
  const untilLabel =
    unknownRange
      ? unknownRange.endYearMin === unknownRange.endYearMax
        ? `around ${unknownRange.endYearMin}`
        : `between ${unknownRange.endYearMin} and ${unknownRange.endYearMax}`
      : brief.currentMainPeriod.untilLabel || '';

  // Single source of truth for timing window dates & confidence across Home, Disha, First Reading, Ask
  const unifiedWin = getWindows({
    area: 'dharma',
    chart,
    now,
    language: lang,
  })[0];
  const dateRange = unifiedWin.dateRange;
  const confidence: FirstReadingResponse['nextGoodWindow']['confidence'] = unifiedWin.confidence;

  const moonSignLine =
    MOON_SIGN_TRAIT[moonSign]?.[lang] ??
    (lang === 'hi'
      ? 'शांत समय में एक स्पष्ट कदम उठाने से आपको सबसे अधिक सुकून मिलता है।'
      : lang === 'hinglish'
        ? 'Shaant mind se ek clear kadam uthana aapko sabse zyada sukoon deta hai.'
        : 'A calm pause and one clear step usually brings you the most relief.');

  const periodHeadline = unknownRange
    ? lang === 'hi'
      ? `${periodLord} का दौर लगभग ${unknownRange.endYearMin}–${unknownRange.endYearMax} के बीच पूरा होगा (अनुमानित — जन्म समय अज्ञात)`
      : lang === 'hinglish'
        ? `${periodLord} period ${unknownRange.endYearMin} se ${unknownRange.endYearMax} ke beech khatam hoga (approximate — birth time unknown)`
        : unknownRange.rangeLabel
    : lang === 'hi'
      ? untilLabel
        ? `आप ${untilLabel} तक ${periodLord} के दौर में हैं`
        : `आप अभी ${periodLord} के दौर में हैं`
      : lang === 'hinglish'
        ? untilLabel
          ? `Aap ${untilLabel} tak ${periodLord} period mein hain`
          : `Aap abhi ${periodLord} period mein hain`
        : untilLabel
          ? `You are in a ${periodLord} period until ${untilLabel}`
          : `You are currently in a ${periodLord} period`;

  const periodReassurance =
    PERIOD_REASSURANCE[periodLord]?.[lang] ??
    (lang === 'hi'
      ? 'यह धैर्य और स्पष्ट निर्णयों का समय है — जल्दबाज़ी की कोई ज़रूरत नहीं है।'
      : lang === 'hinglish'
        ? 'Yeh sabr aur clear decisions ka samay hai — jaldi karne ki zaroorat nahi.'
        : 'A steady stretch that rewards clear choices over rushing.');

  const windowMeaning =
    lang === 'hi'
      ? 'ज़रूरी बातचीत करने, लिखित शर्तें तय करने या अटका हुआ निर्णय आगे बढ़ाने के लिए अच्छा समय।'
      : lang === 'hinglish'
        ? 'Zaroori baat karne, terms clear karne ya koi pending faisla aage badhane ke liye accha samay.'
        : 'A supportive stretch for an honest conversation, locking written terms, or moving one pending decision forward.';

  const basedOn =
    lang === 'hi'
      ? `आपकी जन्म कुंडली (${moonSign} चंद्र राशि) और इस महीने के ग्रह गोचर पर आधारित।${data.timeConfidence === 'unknown' ? ' (जन्म समय अज्ञात — अनुमानित)' : ''}`
      : lang === 'hinglish'
        ? `Based on your ${moonSign} Moon sign, ${periodLord} life period, and this month’s planetary timing.${data.timeConfidence === 'unknown' ? ' (Approximate — birth time unknown.)' : ''}`
        : `Based on your ${moonSign} Moon sign, ${periodLord} life period, and this month’s planetary timing.${data.timeConfidence === 'unknown' ? ' (Approximate — birth time unknown.)' : ''}`;

  return {
    ok: true,
    reading: {
      name: data.name,
      moonSign,
      moonSignLine,
      currentLifePeriod: {
        planet: periodLord,
        untilLabel,
        headline: periodHeadline,
        reassurance: periodReassurance,
      },
      nextGoodWindow: {
        dateRange,
        confidence,
        meaning: windowMeaning,
        pillar: 'dharma',
      },
      basedOn,
      timeConfidence: data.timeConfidence,
    },
  };
}

export const consentSchema = z.object({
  language: z.enum(VALID_LANGUAGES).optional(),
  phone: z.string().trim().optional(),
});

export const languageSchema = z.object({
  language: z.enum(VALID_LANGUAGES, {error: 'Unsupported language selection.'}),
});

export const homePreferencesSchema = z.object({
  activeHomeTab: z.enum(VALID_PILLARS).optional(),
  coachMarkDismissed: z.boolean().optional(),
  recordVisit: z.boolean().optional(),
});

export const multiIntakeUpdateSchema = z.object({
  incomeSources: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((v) => (v === undefined ? undefined : normalizeMultiStringList(v, 8))),
  dependents: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((v) => (v === undefined ? undefined : normalizeDependentsSelection(v))),
  biggestWorries: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((v) => (v === undefined ? undefined : normalizeMultiStringList(v, 8))),
  contextMultiAnswers: z
    .record(z.string(), z.array(z.array(z.coerce.number().int().min(0).max(10)).max(8)).max(6))
    .optional(),
});

export function mapRawDocToUserProfile(
  uid: string,
  raw: Record<string, unknown>
): FirestoreUserProfile {
  const consentRaw =
    raw.consent && typeof raw.consent === 'object'
      ? (raw.consent as Record<string, unknown>)
      : {};
  const bpRaw =
    raw.birthPlace && typeof raw.birthPlace === 'object'
      ? (raw.birthPlace as Record<string, unknown>)
      : null;

  const birthPlace: BirthPlace | undefined = bpRaw
    ? {
        city: typeof bpRaw.city === 'string' ? bpRaw.city : '',
        state: typeof bpRaw.state === 'string' ? bpRaw.state : '',
        country: typeof bpRaw.country === 'string' && bpRaw.country ? bpRaw.country : 'India',
        lat: Number(bpRaw.lat ?? 0),
        lng: Number(bpRaw.lng ?? 0),
        ...(typeof bpRaw.timezone === 'string' ? {timezone: bpRaw.timezone} : {}),
        source:
          bpRaw.source === 'cities' ||
          bpRaw.source === 'google_places' ||
          bpRaw.source === 'nominatim'
            ? bpRaw.source
            : 'cities',
      }
    : undefined;

  const intakeByPillarRaw =
    raw.intakeByPillar && typeof raw.intakeByPillar === 'object'
      ? (raw.intakeByPillar as Record<string, unknown>)
      : null;
  const intakeByPillar: Partial<Record<PillarKey, Record<string, string>>> | undefined =
    intakeByPillarRaw
      ? Object.entries(intakeByPillarRaw).reduce<Partial<Record<PillarKey, Record<string, string>>>>(
          (acc, [k, v]) => {
            if (!isPillarKey(k)) return acc;
            const cleaned = sanitizeIntakeAnswersMap(v);
            if (Object.keys(cleaned).length > 0) acc[k] = cleaned;
            return acc;
          },
          {}
        )
      : undefined;

  const migratedArrays = migrateLegacySingleIntakeToArrays(raw);
  const tabVisitsRaw =
    raw.tabVisits && typeof raw.tabVisits === 'object' && !Array.isArray(raw.tabVisits)
      ? (raw.tabVisits as Record<string, unknown>)
      : null;
  const tabVisits: Partial<Record<PillarKey, number>> | undefined = tabVisitsRaw
    ? Object.entries(tabVisitsRaw).reduce<Partial<Record<PillarKey, number>>>((acc, [k, v]) => {
        if (isPillarKey(k) && typeof v === 'number' && Number.isFinite(v) && v >= 0) {
          acc[k] = Math.floor(v);
        }
        return acc;
      }, {})
    : undefined;

  return {
    uid,
    phone: typeof raw.phone === 'string' ? raw.phone : '',
    name: typeof raw.name === 'string' ? raw.name : undefined,
    birthDate: typeof raw.birthDate === 'string' ? raw.birthDate : undefined,
    birthTime:
      typeof raw.birthTime === 'string' || raw.birthTime === null
        ? (raw.birthTime as string | null)
        : undefined,
    timeConfidence:
      raw.timeConfidence === 'exact' ||
      raw.timeConfidence === 'approximate' ||
      raw.timeConfidence === 'unknown'
        ? (raw.timeConfidence as TimeConfidence)
        : undefined,
    birthPlace,
    situation:
      typeof raw.situation === 'string' &&
      (VALID_SITUATIONS as readonly string[]).includes(raw.situation)
        ? (raw.situation as SituationKey)
        : undefined,
    primaryFocus: isPillarKey(raw.primaryFocus) ? raw.primaryFocus : undefined,
    secondaryFocus:
      raw.secondaryFocus === null
        ? null
        : isPillarKey(raw.secondaryFocus)
          ? raw.secondaryFocus
          : undefined,
    pillarRatings:
      raw.pillarRatings && typeof raw.pillarRatings === 'object'
        ? (raw.pillarRatings as PillarRatingsMap)
        : undefined,
    unsettledNote: typeof raw.unsettledNote === 'string' ? raw.unsettledNote : undefined,
    contextAnswers: Array.isArray(raw.contextAnswers)
      ? (raw.contextAnswers as number[])
      : undefined,
    contextMultiAnswers:
      raw.contextMultiAnswers && typeof raw.contextMultiAnswers === 'object'
        ? (raw.contextMultiAnswers as Partial<Record<SituationKey, number[][]>>)
        : undefined,
    incomeSources: migratedArrays.incomeSources.length > 0 ? migratedArrays.incomeSources : undefined,
    dependents: migratedArrays.dependents.length > 0 ? migratedArrays.dependents : undefined,
    biggestWorries:
      migratedArrays.biggestWorries.length > 0 ? migratedArrays.biggestWorries : undefined,
    activeHomeTab: isPillarKey(raw.activeHomeTab) ? raw.activeHomeTab : undefined,
    coachMarkDismissed: raw.coachMarkDismissed === true,
    lastVisitAt: timestampToIso(raw.lastVisitAt),
    previousVisitAt: timestampToIso(raw.previousVisitAt),
    tabVisits: tabVisits && Object.keys(tabVisits).length > 0 ? tabVisits : undefined,
    note: typeof raw.note === 'string' ? raw.note : undefined,
    gender:
      raw.gender === 'female' ||
      raw.gender === 'male' ||
      raw.gender === 'non_binary' ||
      raw.gender === 'prefer_not_to_say' ||
      raw.gender === ''
        ? raw.gender
        : undefined,
    relationshipStatus:
      raw.relationshipStatus === 'single' ||
      raw.relationshipStatus === 'dating' ||
      raw.relationshipStatus === 'married' ||
      raw.relationshipStatus === 'divorced' ||
      raw.relationshipStatus === 'prefer_not_to_say' ||
      raw.relationshipStatus === ''
        ? raw.relationshipStatus
        : undefined,
    occupation: typeof raw.occupation === 'string' ? raw.occupation : undefined,
    currentCity: typeof raw.currentCity === 'string' ? raw.currentCity : undefined,
    email: typeof raw.email === 'string' ? raw.email : undefined,
    dailyReportTime:
      typeof raw.dailyReportTime === 'string' ? raw.dailyReportTime : '08:00',
    birthCorrectionsThisMonth:
      typeof raw.birthCorrectionsThisMonth === 'number' &&
      Number.isFinite(raw.birthCorrectionsThisMonth)
        ? Math.max(0, Math.floor(raw.birthCorrectionsThisMonth))
        : 0,
    birthCorrectionMonthKey:
      typeof raw.birthCorrectionMonthKey === 'string' ? raw.birthCorrectionMonthKey : undefined,
    profileCompletenessPct: computeProfileCompleteness({
      name: typeof raw.name === 'string' ? raw.name : '',
      phone: typeof raw.phone === 'string' ? raw.phone : '',
      birthDate: typeof raw.birthDate === 'string' ? raw.birthDate : '',
      birthTime: typeof raw.birthTime === 'string' ? raw.birthTime : null,
      timeConfidence:
        raw.timeConfidence === 'exact' ||
        raw.timeConfidence === 'approximate' ||
        raw.timeConfidence === 'unknown'
          ? (raw.timeConfidence as TimeConfidence)
          : undefined,
      birthPlace,
      gender: typeof raw.gender === 'string' ? raw.gender : '',
      relationshipStatus:
        typeof raw.relationshipStatus === 'string' ? raw.relationshipStatus : '',
      occupation: typeof raw.occupation === 'string' ? raw.occupation : '',
      currentCity: typeof raw.currentCity === 'string' ? raw.currentCity : '',
      email: typeof raw.email === 'string' ? raw.email : '',
      language: normalizeLanguage(raw.language),
      dailyReportTime:
        typeof raw.dailyReportTime === 'string' ? raw.dailyReportTime : '08:00',
    }),
    intakeAnswers:
      raw.intakeAnswers && typeof raw.intakeAnswers === 'object'
        ? sanitizeIntakeAnswersMap(raw.intakeAnswers)
        : undefined,
    intakeByPillar:
      intakeByPillar && Object.keys(intakeByPillar).length > 0 ? intakeByPillar : undefined,
    intakeDateMeta:
      raw.intakeDateMeta && typeof raw.intakeDateMeta === 'object'
        ? (raw.intakeDateMeta as Record<string, IntakeDateMeta>)
        : undefined,
    language: normalizeLanguage(raw.language),
    cohort: typeof raw.cohort === 'string' ? raw.cohort : undefined,
    testerSince: timestampToIso(raw.testerSince),
    consent: {
      isOver18: consentRaw.isOver18 === true,
      acceptedDataUse: consentRaw.acceptedDataUse === true,
      policyVersion:
        typeof consentRaw.policyVersion === 'string'
          ? consentRaw.policyVersion
          : SERVER_CONSENT_POLICY_VERSION,
      acceptedAt: timestampToIso(consentRaw.acceptedAt),
    },
    onboardingCompleted:
      raw.onboardingCompleted === true ||
      Boolean(
        typeof raw.name === 'string' &&
          raw.name.trim().length > 0 &&
          typeof raw.birthDate === 'string' &&
          raw.birthDate.trim().length === 10 &&
          raw.birthPlace &&
          typeof raw.birthPlace === 'object'
      ),
    createdAt: timestampToIso(raw.createdAt),
    updatedAt: timestampToIso(raw.updatedAt),
  };
}

async function readExistingRawUserDoc(uid: string): Promise<{
  raw: Record<string, unknown> | null;
  profile: FirestoreUserProfile | null;
}> {
  const cached = userDocCache.get(uid);
  if (cached && Date.now() - cached.cachedAtMs < USER_PROFILE_CACHE_TTL_MS) {
    if (cached.profile) {
      const overlaid = applyHomePrefsOverlay(uid, cached.profile);
      return {raw: cached.raw, profile: overlaid};
    }
    return {raw: cached.raw, profile: null};
  }

  const inFlight = userDocInFlight.get(uid);
  if (inFlight) {
    return inFlight;
  }

  const loadPromise = (async (): Promise<{
    raw: Record<string, unknown> | null;
    profile: FirestoreUserProfile | null;
  }> => {
    try {
      const db = getAdminDb();
      const snap = await db.collection('users').doc(uid).get();
      if (snap.exists) {
        const raw = (snap.data() ?? {}) as Record<string, unknown>;
        const mapped = applyHomePrefsOverlay(uid, mapRawDocToUserProfile(uid, raw));
        if (isSubstantiveProfileRecord(mapped)) {
          usersMemory.set(uid, mapped);
          userDocCache.set(uid, {raw, profile: mapped, cachedAtMs: Date.now()});
          return {raw, profile: mapped};
        }
        // If Firestore only holds a partial preferences-only doc without consent/birth details,
        // prefer any substantive profile already cached in memory; otherwise treat as no profile yet.
        const mem = usersMemory.get(uid) ?? null;
        if (mem && isSubstantiveProfileRecord(mem)) {
          const merged = applyHomePrefsOverlay(uid, {
            ...mem,
            activeHomeTab: mapped.activeHomeTab ?? mem.activeHomeTab,
            coachMarkDismissed:
              typeof raw.coachMarkDismissed === 'boolean'
                ? raw.coachMarkDismissed
                : mem.coachMarkDismissed,
            tabVisits: mapped.tabVisits ?? mem.tabVisits,
            lastVisitAt: mapped.lastVisitAt ?? mem.lastVisitAt,
            previousVisitAt: mapped.previousVisitAt ?? mem.previousVisitAt,
          });
          userDocCache.set(uid, {raw, profile: merged, cachedAtMs: Date.now()});
          return {raw, profile: merged};
        }
        userDocCache.set(uid, {raw: null, profile: null, cachedAtMs: Date.now()});
        return {raw: null, profile: null};
      }
    } catch {
      // Graceful dev/test fallback to memory mirror
    }
    const mem = usersMemory.get(uid) ?? null;
    if (!mem || !isSubstantiveProfileRecord(mem)) {
      userDocCache.set(uid, {raw: null, profile: null, cachedAtMs: Date.now()});
      return {raw: null, profile: null};
    }
    const withOverlay = applyHomePrefsOverlay(uid, mem);
    const result = {
      raw: withOverlay as unknown as Record<string, unknown>,
      profile: withOverlay,
    };
    userDocCache.set(uid, {...result, cachedAtMs: Date.now()});
    return result;
  })().finally(() => {
    userDocInFlight.delete(uid);
  });

  userDocInFlight.set(uid, loadPromise);
  return loadPromise;
}

export async function getUserProfileAdmin(uid: string): Promise<FirestoreUserProfile | null> {
  const {profile} = await readExistingRawUserDoc(uid);
  return isSubstantiveProfileRecord(profile) ? profile : null;
}

export async function saveConsentAdmin(params: {
  uid: string;
  phoneFromToken?: string | null;
  language?: LanguageCode;
  testingOpenReport?: boolean;
  firstTouch?: SourceAttributionInput | null;
  lastTouch?: SourceAttributionInput | null;
  now?: Date;
}): Promise<{
  ok: true;
  profile: FirestoreUserProfile;
  persistedToFirestore: boolean;
}> {
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();
  const safeLanguage = normalizeLanguage(params.language);

  const {raw: existingRaw, profile: existingProfile} = await readExistingRawUserDoc(params.uid);
  const attrFields = buildUserAttributionWriteFields({
    existingData: existingRaw,
    firstTouch: params.firstTouch,
    lastTouch: params.lastTouch,
    nowIso,
  });

  if (
    existingProfile &&
    existingRaw &&
    existingRaw.consent &&
    typeof existingRaw.consent === 'object' &&
    (existingRaw.consent as Record<string, unknown>).isOver18 === true &&
    (existingRaw.consent as Record<string, unknown>).acceptedDataUse === true
  ) {
    // Existing user already consented: preserve immutable fields; backfill attribution if missing
    if (Object.keys(attrFields).length > 0) {
      try {
        const db = getAdminDb();
        await db.collection('users').doc(params.uid).set(attrFields, {merge: true});
      } catch {
        // non-fatal
      }
    }
    return {ok: true, profile: existingProfile, persistedToFirestore: true};
  }

  const resolvedPhone = existingProfile?.phone || params.phoneFromToken || '';
  const isBetaTester = params.testingOpenReport ?? isTestingOpenReportEnabled();

  const writePayload: Record<string, unknown> = {
    uid: params.uid,
    phone: resolvedPhone,
    language: safeLanguage,
    consent: {
      isOver18: true,
      acceptedDataUse: true,
      policyVersion: SERVER_CONSENT_POLICY_VERSION,
      acceptedAt: nowIso,
    },
    onboardingCompleted: existingProfile?.onboardingCompleted ?? false,
    updatedAt: nowIso,
    ...attrFields,
  };

  if (!existingRaw?.createdAt) {
    writePayload.createdAt = nowIso;
  }
  if (isBetaTester && !existingRaw?.cohort) {
    writePayload.cohort = 'beta-1';
  }
  if (isBetaTester && !existingRaw?.testerSince) {
    writePayload.testerSince = nowIso;
  }

  const logId = `cl_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const consentLog = {
    uid: params.uid,
    isOver18: true,
    acceptedDataUse: true,
    policyVersion: SERVER_CONSENT_POLICY_VERSION,
    acceptedAt: nowIso,
  };

  let persisted = false;
  try {
    const db = getAdminDb();
    await db.collection('users').doc(params.uid).set(writePayload, {merge: true});
    await db
      .collection('users')
      .doc(params.uid)
      .collection('consentLogs')
      .doc(logId)
      .set(consentLog, {merge: false});
    recordFirestoreWriteSuccess();
    persisted = true;
  } catch (err) {
    handleFirestoreWriteError('users.consent', err);
  }

  const mergedRaw: Record<string, unknown> = {
    ...(existingRaw ?? {}),
    ...writePayload,
  };
  const profile = mapRawDocToUserProfile(params.uid, mergedRaw);
  usersMemory.set(params.uid, profile);
  const existingLogs = consentLogsMemory.get(params.uid) ?? [];
  existingLogs.push(consentLog);
  consentLogsMemory.set(params.uid, existingLogs);

  upsertUserOverlayMemory(params.uid, {
    uid: params.uid,
    phone: profile.phone,
    language: profile.language,
    updatedAt: nowIso,
  });

  return {ok: true, profile, persistedToFirestore: persisted};
}

export async function saveLanguageAdmin(params: {
  uid: string;
  language: LanguageCode;
  now?: Date;
}): Promise<{
  ok: true;
  language: LanguageCode;
  persistedToFirestore: boolean;
}> {
  const safeLanguage = normalizeLanguage(params.language);
  const nowIso = (params.now ?? new Date()).toISOString();
  const {raw: existingRaw} = await readExistingRawUserDoc(params.uid);

  let persisted = false;
  if (existingRaw) {
    try {
      const db = getAdminDb();
      await db
        .collection('users')
        .doc(params.uid)
        .set({uid: params.uid, language: safeLanguage, updatedAt: nowIso}, {merge: true});
      recordFirestoreWriteSuccess();
      persisted = true;
    } catch (err) {
      handleFirestoreWriteError('users.language', err);
    }
  }

  const prevOverlay = homePrefsOverlayMemory.get(params.uid) ?? {};
  homePrefsOverlayMemory.set(params.uid, {...prevOverlay, language: safeLanguage});

  const prev = usersMemory.get(params.uid);
  if (prev && isSubstantiveProfileRecord(prev)) {
    usersMemory.set(params.uid, {...prev, language: safeLanguage, updatedAt: nowIso});
  }
  upsertUserOverlayMemory(params.uid, {
    uid: params.uid,
    language: safeLanguage,
    updatedAt: nowIso,
  });

  return {ok: true, language: safeLanguage, persistedToFirestore: persisted};
}

export type SaveOnboardingIntakeResult =
  | {
      ok: true;
      profile: FirestoreUserProfile;
      personalContext: PersonalContextRecord;
      intakeDateMeta: Record<string, IntakeDateMeta>;
      persistedToFirestore: boolean;
    }
  | {
      ok: false;
      statusCode: 400;
      code: 'VALIDATION_ERROR';
      error: string;
      fieldErrors: Record<string, string>;
    };

export async function saveOnboardingIntakeAdmin(params: {
  uid: string;
  phoneFromToken?: string | null;
  input: unknown;
  markOnboardingCompleted?: boolean;
  firstTouch?: SourceAttributionInput | null;
  lastTouch?: SourceAttributionInput | null;
  now?: Date;
}): Promise<SaveOnboardingIntakeResult> {
  const parsed = onboardingIntakeSchema.safeParse(params.input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.length > 0 ? issue.path.join('.') : 'form';
      if (!fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
    const firstMsg = parsed.error.issues[0]?.message || 'Please check your onboarding details.';
    return {
      ok: false,
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      error: firstMsg,
      fieldErrors,
    };
  }

  const data = parsed.data;
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();

  const resolvedPrimaryFocus: PillarKey =
    data.primaryFocus ??
    (data.situation ? mapSituationToPillar(data.situation) : 'dharma');
  const resolvedSituation: SituationKey =
    data.situation ?? mapPillarToLegacySituation(resolvedPrimaryFocus);
  const resolvedSecondaryFocus: PillarKey | null =
    data.secondaryFocus && data.secondaryFocus !== resolvedPrimaryFocus
      ? data.secondaryFocus
      : null;

  const normalizedBirthTime: string | null =
    data.timeConfidence === 'unknown' ? null : (data.birthTime ?? '').trim();

  const cleanedIntake = sanitizeIntakeAnswersMap(data.intakeAnswers);
  if (data.helpIntent) {
    cleanedIntake.help_intent = data.helpIntent as HelpIntentKey;
  }
  const intakeDateMeta = extractIntakeDateMeta(cleanedIntake, now);

  const {raw: existingRaw, profile: existingProfile} = await readExistingRawUserDoc(params.uid);

  // Merge intakeByPillar preserving earlier pillars while updating the current pillar
  const mergedIntakeByPillar: Partial<Record<PillarKey, Record<string, string>>> = {
    ...(existingProfile?.intakeByPillar ?? {}),
  };
  if (data.intakeByPillar && typeof data.intakeByPillar === 'object') {
    for (const [k, v] of Object.entries(data.intakeByPillar)) {
      if (!isPillarKey(k)) continue;
      const cleanedMap = sanitizeIntakeAnswersMap(v);
      if (Object.keys(cleanedMap).length > 0) {
        mergedIntakeByPillar[k] = {
          ...(mergedIntakeByPillar[k] ?? {}),
          ...cleanedMap,
        };
      }
    }
  }
  if (Object.keys(cleanedIntake).length > 0) {
    mergedIntakeByPillar[resolvedPrimaryFocus] = {
      ...(mergedIntakeByPillar[resolvedPrimaryFocus] ?? {}),
      ...cleanedIntake,
    };
  }

  const mergedIntakeDateMeta: Record<string, IntakeDateMeta> = {
    ...(existingProfile?.intakeDateMeta ?? {}),
    ...intakeDateMeta,
  };

  const resolvedLanguage: LanguageCode =
    data.language ?? existingProfile?.language ?? 'en';

  const resolvedContextAnswers: [number, number, number] = data.contextAnswers
    ? [data.contextAnswers[0], data.contextAnswers[1], data.contextAnswers[2]]
    : existingProfile?.contextAnswers && existingProfile.contextAnswers.length === 3
      ? [
          existingProfile.contextAnswers[0],
          existingProfile.contextAnswers[1],
          existingProfile.contextAnswers[2],
        ]
      : [0, 0, 0];

  const markCompleted =
    params.markOnboardingCompleted ?? data.markOnboardingCompleted ?? true;

  // Enforce max 2 birth corrections per calendar month on already-onboarded profile edits
  const monthKey = getIstDateString(now).slice(0, 7);
  const existingBirthChanged = Boolean(
    existingProfile?.onboardingCompleted &&
      !markCompleted &&
      (existingProfile.birthDate !== data.birthDate ||
        (existingProfile.birthTime ?? null) !== normalizedBirthTime ||
        (existingProfile.timeConfidence ?? 'exact') !== data.timeConfidence ||
        (existingProfile.birthPlace?.city ?? '').toLowerCase() !==
          data.birthPlace.city.toLowerCase() ||
        Math.abs((existingProfile.birthPlace?.lat ?? 0) - data.birthPlace.lat) > 0.01 ||
        Math.abs((existingProfile.birthPlace?.lng ?? 0) - data.birthPlace.lng) > 0.01)
  );
  const prevCorrectionsThisMonth =
    existingProfile?.birthCorrectionMonthKey === monthKey
      ? (existingProfile.birthCorrectionsThisMonth ?? 0)
      : 0;
  if (existingBirthChanged && prevCorrectionsThisMonth >= MAX_BIRTH_CORRECTIONS_PER_MONTH) {
    return {
      ok: false,
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      error: `You can update your birth details up to ${MAX_BIRTH_CORRECTIONS_PER_MONTH} times per calendar month. Your next edit opens next month.`,
      fieldErrors: {
        birthDate: `Monthly birth-detail edit limit reached (${MAX_BIRTH_CORRECTIONS_PER_MONTH}/${MAX_BIRTH_CORRECTIONS_PER_MONTH}).`,
      },
    };
  }
  const nextBirthCorrectionsThisMonth = existingBirthChanged
    ? prevCorrectionsThisMonth + 1
    : prevCorrectionsThisMonth;

  // Resolve multi-select arrays (migrating any legacy single values from intakeAnswers or existing profile)
  const migratedFromInput = migrateLegacySingleIntakeToArrays({
    incomeSources: data.incomeSources,
    dependents: data.dependents,
    biggestWorries: data.biggestWorries,
    intakeAnswers: data.intakeAnswers,
    intakeByPillar: data.intakeByPillar,
    situation: resolvedSituation,
    contextAnswers: resolvedContextAnswers,
  });
  const resolvedIncomeSources =
    data.incomeSources !== undefined
      ? data.incomeSources
      : migratedFromInput.incomeSources.length > 0
        ? migratedFromInput.incomeSources
        : existingProfile?.incomeSources;
  const resolvedDependents =
    data.dependents !== undefined
      ? data.dependents
      : migratedFromInput.dependents.length > 0
        ? migratedFromInput.dependents
        : existingProfile?.dependents;
  const resolvedBiggestWorries =
    data.biggestWorries !== undefined
      ? data.biggestWorries
      : migratedFromInput.biggestWorries.length > 0
        ? migratedFromInput.biggestWorries
        : existingProfile?.biggestWorries;

  if (resolvedIncomeSources && resolvedIncomeSources.length > 0) {
    cleanedIntake.income_sources = resolvedIncomeSources.join(', ');
  }
  if (resolvedDependents && resolvedDependents.length > 0) {
    cleanedIntake.dependents = resolvedDependents.join(', ');
  }
  if (resolvedBiggestWorries && resolvedBiggestWorries.length > 0) {
    cleanedIntake.biggest_worries = resolvedBiggestWorries.join(', ');
  }

  // Build merge payload carefully: NEVER overwrite immutable fields (createdAt, cohort, testerSince, consent, phone)
  // if they already exist on the user's document!
  const writePayload: Record<string, unknown> = {
    uid: params.uid,
    name: data.name,
    birthDate: data.birthDate,
    birthTime: normalizedBirthTime,
    timeConfidence: data.timeConfidence,
    birthPlace: {
      city: data.birthPlace.city,
      state: data.birthPlace.state,
      country: data.birthPlace.country,
      lat: Number(data.birthPlace.lat.toFixed(6)),
      lng: Number(data.birthPlace.lng.toFixed(6)),
      ...(data.birthPlace.timezone ? {timezone: data.birthPlace.timezone} : {}),
      source: data.birthPlace.source,
    },
    situation: resolvedSituation,
    primaryFocus: resolvedPrimaryFocus,
    secondaryFocus: resolvedSecondaryFocus,
    activeHomeTab: data.activeHomeTab ?? existingProfile?.activeHomeTab ?? resolvedPrimaryFocus,
    contextAnswers: resolvedContextAnswers,
    note: data.note,
    language: resolvedLanguage,
    birthCorrectionsThisMonth: nextBirthCorrectionsThisMonth,
    birthCorrectionMonthKey: monthKey,
    onboardingCompleted: markCompleted ? true : (existingProfile?.onboardingCompleted ?? true),
    updatedAt: nowIso,
  };
  if (data.gender !== undefined) writePayload.gender = data.gender;
  if (data.relationshipStatus !== undefined) writePayload.relationshipStatus = data.relationshipStatus;
  if (data.occupation !== undefined) writePayload.occupation = data.occupation;
  if (data.currentCity !== undefined) writePayload.currentCity = data.currentCity;
  if (data.email !== undefined) writePayload.email = data.email;
  if (data.dailyReportTime !== undefined) writePayload.dailyReportTime = data.dailyReportTime;

  if (data.contextMultiAnswers) {
    writePayload.contextMultiAnswers = {
      ...(existingProfile?.contextMultiAnswers ?? {}),
      ...data.contextMultiAnswers,
    };
  }
  if (resolvedIncomeSources !== undefined) {
    writePayload.incomeSources = resolvedIncomeSources;
  }
  if (resolvedDependents !== undefined) {
    writePayload.dependents = resolvedDependents;
  }
  if (resolvedBiggestWorries !== undefined) {
    writePayload.biggestWorries = resolvedBiggestWorries;
  }

  if (data.pillarRatings) {
    writePayload.pillarRatings = data.pillarRatings;
  }
  if (data.unsettledNote !== undefined) {
    writePayload.unsettledNote = data.unsettledNote;
  }
  if (Object.keys(cleanedIntake).length > 0) {
    writePayload.intakeAnswers = cleanedIntake;
  }
  if (Object.keys(mergedIntakeByPillar).length > 0) {
    writePayload.intakeByPillar = mergedIntakeByPillar;
  }
  if (Object.keys(mergedIntakeDateMeta).length > 0) {
    writePayload.intakeDateMeta = mergedIntakeDateMeta;
  }

  // Only initialize immutable/base fields for brand-new users (when missing from existing doc)
  if (!existingRaw?.phone) {
    writePayload.phone = params.phoneFromToken || existingProfile?.phone || '';
  }
  if (!existingRaw?.createdAt) {
    writePayload.createdAt = nowIso;
  }
  if (!existingRaw?.consent) {
    writePayload.consent = {
      isOver18: true,
      acceptedDataUse: true,
      policyVersion: SERVER_CONSENT_POLICY_VERSION,
      acceptedAt: nowIso,
    };
  }
  if (isTestingOpenReportEnabled()) {
    if (!existingRaw?.cohort) {
      writePayload.cohort = 'beta-1';
    }
    if (!existingRaw?.testerSince) {
      writePayload.testerSince = nowIso;
    }
  }

  const attrFields = buildUserAttributionWriteFields({
    existingData: existingRaw,
    firstTouch: params.firstTouch,
    lastTouch: params.lastTouch,
    nowIso,
  });
  Object.assign(writePayload, attrFields);

  let persisted = false;
  try {
    const db = getAdminDb();
    await db.collection('users').doc(params.uid).set(writePayload, {merge: true});
    recordFirestoreWriteSuccess();
    persisted = true;
  } catch (err) {
    handleFirestoreWriteError('users.onboardingIntake', err);
  }

  const mergedRaw: Record<string, unknown> = {
    ...(existingRaw ?? {}),
    ...writePayload,
  };
  const profile = mapRawDocToUserProfile(params.uid, mergedRaw);
  usersMemory.set(params.uid, profile);

  upsertUserOverlayMemory(params.uid, {
    uid: params.uid,
    name: profile.name,
    phone: profile.phone,
    birthDate: profile.birthDate,
    birthTime: profile.birthTime,
    timeConfidence: profile.timeConfidence,
    birthPlace: profile.birthPlace,
    situation: profile.situation,
    primaryFocus: profile.primaryFocus,
    secondaryFocus: profile.secondaryFocus,
    pillarRatings: profile.pillarRatings,
    unsettledNote: profile.unsettledNote,
    contextAnswers: profile.contextAnswers,
    incomeSources: profile.incomeSources,
    dependents: profile.dependents,
    biggestWorries: profile.biggestWorries,
    activeHomeTab: profile.activeHomeTab,
    tabVisits: profile.tabVisits,
    intakeAnswers: profile.intakeAnswers,
    intakeByPillar: profile.intakeByPillar,
    note: profile.note,
    language: profile.language,
    updatedAt: nowIso,
  });

  // Keep charts/{uid} synced with the stored profile birth details so Ask, Moments, and Disha never drift
  if (profile.birthDate && profile.birthPlace) {
    try {
      const validBirthInput = validateChartInput({
        birthDate: profile.birthDate,
        birthTime: profile.timeConfidence === 'unknown' ? null : (profile.birthTime ?? null),
        timeConfidence: profile.timeConfidence ?? 'unknown',
        lat: profile.birthPlace.lat,
        lng: profile.birthPlace.lng,
        asOfDate: getIstDateString(now),
      });
      const syncedChart = computeChart(validBirthInput);
      await saveUserChartCache(params.uid, syncedChart);
      if (existingBirthChanged) {
        invalidateDailyPayloadsForUser(params.uid);
        await deleteUserSummaryCache(params.uid).catch(() => {});
      }
    } catch {
      // Non-fatal if birthPlace coordinates are incomplete
    }
  }

  // Keep pillarRatings collection + personalContext synced in the same server transaction
  let personalContext: PersonalContextRecord;
  if (data.pillarRatings) {
    const ratingRes = await savePillarRating({
      uid: params.uid,
      ratings: data.pillarRatings,
      unsettledNote: data.unsettledNote ?? profile.unsettledNote ?? '',
      primaryFocus: resolvedPrimaryFocus,
      secondaryFocus: resolvedSecondaryFocus,
      source: markCompleted ? 'onboarding' : 'rerate',
      now,
    });
    personalContext = ratingRes.personalContext;
  } else {
    personalContext = await rebuildPersonalContext(params.uid);
  }

  return {
    ok: true,
    profile,
    personalContext,
    intakeDateMeta: mergedIntakeDateMeta,
    persistedToFirestore: persisted,
  };
}

export async function saveHomePreferencesAdmin(params: {
  uid: string;
  input: unknown;
  now?: Date;
}): Promise<
  | {
      ok: true;
      activeHomeTab: PillarKey | undefined;
      coachMarkDismissed: boolean;
      lastVisitAt: string | null;
      previousVisitAt: string | null;
      tabVisits: Partial<Record<PillarKey, number>>;
      persistedToFirestore: boolean;
    }
  | {ok: false; statusCode: 400; code: 'VALIDATION_ERROR'; error: string}
> {
  const parsed = homePreferencesSchema.safeParse(params.input ?? {});
  if (!parsed.success) {
    return {
      ok: false,
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Invalid home preferences.',
    };
  }

  const now = params.now ?? new Date();
  const nowIso = now.toISOString();
  const {raw: existingRaw, profile: existingProfile} = await readExistingRawUserDoc(params.uid);

  const prevOverlay = homePrefsOverlayMemory.get(params.uid) ?? {};
  const nextTabVisits: Partial<Record<PillarKey, number>> = {
    ...(existingProfile?.tabVisits ?? prevOverlay.tabVisits ?? {}),
  };
  if (parsed.data.activeHomeTab) {
    nextTabVisits[parsed.data.activeHomeTab] = (nextTabVisits[parsed.data.activeHomeTab] ?? 0) + 1;
  }

  let nextLastVisitAt = existingProfile?.lastVisitAt ?? prevOverlay.lastVisitAt ?? null;
  let nextPreviousVisitAt = existingProfile?.previousVisitAt ?? prevOverlay.previousVisitAt ?? null;
  if (parsed.data.recordVisit) {
    const prevMs = nextLastVisitAt ? Date.parse(nextLastVisitAt) : Number.NaN;
    if (Number.isFinite(prevMs) && now.getTime() - prevMs > 30 * 60 * 1000) {
      nextPreviousVisitAt = nextLastVisitAt;
    }
    nextLastVisitAt = nowIso;
  }

  const nextActiveTab =
    parsed.data.activeHomeTab ?? existingProfile?.activeHomeTab ?? prevOverlay.activeHomeTab;
  const nextCoachDismissed =
    parsed.data.coachMarkDismissed !== undefined
      ? parsed.data.coachMarkDismissed
      : (existingProfile?.coachMarkDismissed ?? prevOverlay.coachMarkDismissed ?? false);

  const writePayload: Record<string, unknown> = {
    uid: params.uid,
    updatedAt: nowIso,
  };
  if (nextActiveTab) writePayload.activeHomeTab = nextActiveTab;
  if (parsed.data.coachMarkDismissed !== undefined) {
    writePayload.coachMarkDismissed = nextCoachDismissed;
  }
  if (parsed.data.activeHomeTab) {
    writePayload.tabVisits = nextTabVisits;
  }
  if (parsed.data.recordVisit) {
    writePayload.lastVisitAt = nextLastVisitAt;
    if (nextPreviousVisitAt) {
      writePayload.previousVisitAt = nextPreviousVisitAt;
    }
  }

  // Only merge into Firestore if a substantive user document already exists —
  // never create a skeleton preferences-only doc without consent/birth details.
  let persisted = false;
  if (existingRaw && existingProfile) {
    try {
      const db = getAdminDb();
      await db.collection('users').doc(params.uid).set(writePayload, {merge: true});
      recordFirestoreWriteSuccess();
      persisted = true;
    } catch (err) {
      handleFirestoreWriteError('users.homePreferences', err);
    }
  }

  homePrefsOverlayMemory.set(params.uid, {
    ...prevOverlay,
    ...(nextActiveTab ? {activeHomeTab: nextActiveTab} : {}),
    coachMarkDismissed: nextCoachDismissed,
    lastVisitAt: nextLastVisitAt,
    previousVisitAt: nextPreviousVisitAt,
    tabVisits: nextTabVisits,
  });

  // Only update usersMemory when a real substantive profile already exists;
  // never poison usersMemory with an empty ghost profile (onboardingCompleted: false).
  if (existingRaw && existingProfile && isSubstantiveProfileRecord(existingProfile)) {
    const mergedRaw: Record<string, unknown> = {
      ...existingRaw,
      ...writePayload,
    };
    const profile = mapRawDocToUserProfile(params.uid, mergedRaw);
    usersMemory.set(params.uid, profile);
  }

  upsertUserOverlayMemory(params.uid, {
    uid: params.uid,
    activeHomeTab: nextActiveTab,
    tabVisits: nextTabVisits,
    updatedAt: nowIso,
  });

  if (parsed.data.activeHomeTab) {
    rebuildPersonalContext(params.uid).catch(() => {});
  }

  return {
    ok: true,
    activeHomeTab: nextActiveTab,
    coachMarkDismissed: nextCoachDismissed === true,
    lastVisitAt: nextLastVisitAt,
    previousVisitAt: nextPreviousVisitAt,
    tabVisits: nextTabVisits,
    persistedToFirestore: persisted,
  };
}

export async function saveMultiIntakeAdmin(params: {
  uid: string;
  input: unknown;
  now?: Date;
}): Promise<
  | {
      ok: true;
      incomeSources: string[];
      dependents: string[];
      biggestWorries: string[];
      personalContext: PersonalContextRecord;
      persistedToFirestore: boolean;
    }
  | {ok: false; statusCode: 400; code: 'VALIDATION_ERROR'; error: string}
> {
  const parsed = multiIntakeUpdateSchema.safeParse(params.input ?? {});
  if (!parsed.success) {
    return {
      ok: false,
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Invalid intake selection.',
    };
  }

  const nowIso = (params.now ?? new Date()).toISOString();
  const {raw: existingRaw, profile: existingProfile} = await readExistingRawUserDoc(params.uid);

  const incomeSources =
    parsed.data.incomeSources !== undefined
      ? parsed.data.incomeSources
      : (existingProfile?.incomeSources ?? []);
  const dependents =
    parsed.data.dependents !== undefined
      ? parsed.data.dependents
      : (existingProfile?.dependents ?? []);
  const biggestWorries =
    parsed.data.biggestWorries !== undefined
      ? parsed.data.biggestWorries
      : (existingProfile?.biggestWorries ?? []);

  const mergedIntakeAnswers: Record<string, string> = {
    ...(existingProfile?.intakeAnswers ?? {}),
  };
  if (incomeSources.length > 0) mergedIntakeAnswers.income_sources = incomeSources.join(', ');
  if (dependents.length > 0) mergedIntakeAnswers.dependents = dependents.join(', ');
  if (biggestWorries.length > 0) mergedIntakeAnswers.biggest_worries = biggestWorries.join(', ');

  const writePayload: Record<string, unknown> = {
    uid: params.uid,
    incomeSources,
    dependents,
    biggestWorries,
    intakeAnswers: mergedIntakeAnswers,
    updatedAt: nowIso,
  };
  if (parsed.data.contextMultiAnswers) {
    writePayload.contextMultiAnswers = {
      ...(existingProfile?.contextMultiAnswers ?? {}),
      ...parsed.data.contextMultiAnswers,
    };
  }

  let persisted = false;
  if (existingRaw && existingProfile) {
    try {
      const db = getAdminDb();
      await db.collection('users').doc(params.uid).set(writePayload, {merge: true});
      recordFirestoreWriteSuccess();
      persisted = true;
    } catch (err) {
      handleFirestoreWriteError('users.multiIntake', err);
    }
  }

  const prevOverlay = homePrefsOverlayMemory.get(params.uid) ?? {};
  homePrefsOverlayMemory.set(params.uid, {
    ...prevOverlay,
    incomeSources,
    dependents,
    biggestWorries,
    ...(writePayload.contextMultiAnswers
      ? {
          contextMultiAnswers: writePayload.contextMultiAnswers as Partial<
            Record<SituationKey, number[][]>
          >,
        }
      : {}),
  });

  if (existingRaw && existingProfile && isSubstantiveProfileRecord(existingProfile)) {
    const mergedRaw: Record<string, unknown> = {
      ...existingRaw,
      ...writePayload,
    };
    const profile = mapRawDocToUserProfile(params.uid, mergedRaw);
    usersMemory.set(params.uid, profile);
  }

  upsertUserOverlayMemory(params.uid, {
    uid: params.uid,
    incomeSources,
    dependents,
    biggestWorries,
    intakeAnswers: mergedIntakeAnswers,
    updatedAt: nowIso,
  });

  const personalContext = await rebuildPersonalContext(params.uid);
  return {
    ok: true,
    incomeSources,
    dependents,
    biggestWorries,
    personalContext,
    persistedToFirestore: persisted,
  };
}

export async function changeUserPhoneAdmin(params: {
  uid: string;
  phone: string;
  code: string;
  defaultDialCode?: string;
  now?: Date;
}): Promise<
  | {ok: true; phone: string; profile: FirestoreUserProfile | null; persistedToFirestore: boolean}
  | {
      ok: false;
      statusCode: 400 | 403;
      code: 'VALIDATION_ERROR' | 'SMS_VERIFICATION_REQUIRED';
      error: string;
    }
> {
  const normalizedPhone = normalizePhoneNumber(params.phone, params.defaultDialCode || '+91');
  if (!normalizedPhone) {
    return {
      ok: false,
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      error: 'Please enter a valid mobile number.',
    };
  }
  const activeAuthMode = getAuthMode();
  if (activeAuthMode === 'sms' && !isPhoneInTestPhoneAllowlist(normalizedPhone)) {
    return {
      ok: false,
      statusCode: 403,
      code: 'SMS_VERIFICATION_REQUIRED',
      error: 'Mobile number changes require live SMS OTP verification.',
    };
  }
  const expectedCode =
    activeAuthMode === 'sms'
      ? getTesterLoginCode()
      : (process.env.FIXED_ACCESS_CODE || getTesterLoginCode() || '123456').trim();
  const cleanCode = params.code.trim().replace(/\D/g, '');
  if (cleanCode !== expectedCode) {
    return {
      ok: false,
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      error: 'Please enter the valid 6-digit verification code.',
    };
  }

  const nowIso = (params.now ?? new Date()).toISOString();
  const {raw: existingRaw, profile: existingProfile} = await readExistingRawUserDoc(params.uid);

  let persisted = false;
  try {
    const db = getAdminDb();
    await db
      .collection('users')
      .doc(params.uid)
      .set({uid: params.uid, phone: normalizedPhone, updatedAt: nowIso}, {merge: true});
    recordFirestoreWriteSuccess();
    persisted = true;
  } catch (err) {
    handleFirestoreWriteError('users.changePhone', err);
  }

  let updatedProfile: FirestoreUserProfile | null = existingProfile;
  if (existingRaw) {
    updatedProfile = mapRawDocToUserProfile(params.uid, {
      ...existingRaw,
      phone: normalizedPhone,
      updatedAt: nowIso,
    });
    usersMemory.set(params.uid, updatedProfile);
  }
  upsertUserOverlayMemory(params.uid, {
    uid: params.uid,
    phone: normalizedPhone,
    updatedAt: nowIso,
  });

  return {
    ok: true,
    phone: normalizedPhone,
    profile: updatedProfile,
    persistedToFirestore: persisted,
  };
}

export function seedExistingUserForTest(
  uid: string,
  profile: FirestoreUserProfile,
  options?: {forceEnforce?: boolean}
): void {
  assertSafeUserSeed(uid, profile.phone, options);
  usersMemory.set(uid, profile);
  upsertUserOverlayMemory(uid, {
    uid,
    name: profile.name,
    phone: profile.phone,
    birthDate: profile.birthDate,
    birthTime: profile.birthTime,
    timeConfidence: profile.timeConfidence,
    birthPlace: profile.birthPlace,
    situation: profile.situation,
    primaryFocus: profile.primaryFocus,
    secondaryFocus: profile.secondaryFocus,
    pillarRatings: profile.pillarRatings,
    unsettledNote: profile.unsettledNote,
    contextAnswers: profile.contextAnswers,
    incomeSources: profile.incomeSources,
    dependents: profile.dependents,
    biggestWorries: profile.biggestWorries,
    activeHomeTab: profile.activeHomeTab,
    tabVisits: profile.tabVisits,
    intakeAnswers: profile.intakeAnswers,
    intakeByPillar: profile.intakeByPillar,
    note: profile.note,
    language: profile.language,
    updatedAt: profile.updatedAt ?? undefined,
  });
}

export function deleteUserOnboardingMemory(uid: string, phone?: string | null): void {
  usersMemory.delete(uid);
  consentLogsMemory.delete(uid);
  homePrefsOverlayMemory.delete(uid);
  if (phone && phone.trim()) {
    const cleanPhone = phone.trim();
    for (const [k, profile] of usersMemory.entries()) {
      if (profile.phone === cleanPhone) {
        usersMemory.delete(k);
        consentLogsMemory.delete(k);
        homePrefsOverlayMemory.delete(k);
      }
    }
  }
}

export function resetOnboardingMemoryForTest(): void {
  usersMemory.clear();
  consentLogsMemory.clear();
  homePrefsOverlayMemory.clear();
}
