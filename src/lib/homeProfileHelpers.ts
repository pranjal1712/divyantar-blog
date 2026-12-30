import type {AskRecord} from '../types/dailyAsk.ts';
import type {ChartResult, LanguageCode, TimeConfidence} from '../types/divtara.ts';
import type {FamilyMemberChartSummary, FamilyMemberRecord} from '../types/v2BuildB.ts';

export const SELECTED_PROFILE_STORAGE_KEY = 'divyantar_selected_profile_v1';

export type BestDayTogetherItem =
  | string
  | {
      dateIst?: string;
      dateShort?: string;
      weekdayShort?: string;
      note?: string;
    };

const HI_WEEKDAYS: Record<string, string> = {
  sun: 'रवि',
  mon: 'सोम',
  tue: 'मंगल',
  wed: 'बुध',
  thu: 'गुरु',
  fri: 'शुक्र',
  sat: 'शनि',
};

const HI_MONTHS: Record<string, string> = {
  jan: 'जन',
  feb: 'फ़र',
  mar: 'मार्च',
  apr: 'अप्रै',
  may: 'मई',
  jun: 'जून',
  jul: 'जुल',
  aug: 'अग',
  sep: 'सित',
  oct: 'अक्तू',
  nov: 'नव',
  dec: 'दिस',
};

/**
 * Safely extract a plain string from potentially heterogeneous values (e.g. legacy Firestore shapes),
 * guaranteeing UI never renders "[object Object]".
 */
export function safeRenderText(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.name === 'string' && obj.name.trim()) return obj.name.trim();
    if (typeof obj.label === 'string' && obj.label.trim()) return obj.label.trim();
    if (typeof obj.dateShort === 'string' && obj.dateShort.trim()) {
      const wd = typeof obj.weekdayShort === 'string' ? obj.weekdayShort.trim() : '';
      return wd ? `${wd} ${obj.dateShort.trim()}` : obj.dateShort.trim();
    }
    if (typeof obj.dateIst === 'string' && obj.dateIst.trim()) return obj.dateIst.trim();
    if (typeof obj.city === 'string' && obj.city.trim()) return obj.city.trim();
    if (typeof obj.sign === 'string' && obj.sign.trim()) return obj.sign.trim();
  }
  return '';
}

/**
 * Extracts first name only for all user-facing greetings, headings, and readings.
 * Full stored profile names remain untouched in database / admin console views.
 */
export function getFirstName(fullName: string | null | undefined, fallback = ''): string {
  const clean = (fullName || '').trim().replace(/\s+/g, ' ');
  if (!clean) return fallback;
  return clean.split(' ')[0] || fallback;
}

function localizeWeekdayShort(weekdayShort: string, language: LanguageCode): string {
  const clean = weekdayShort.trim();
  if (!clean) return '';
  if (language === 'hi') {
    const key = clean.slice(0, 3).toLowerCase();
    return HI_WEEKDAYS[key] ?? clean;
  }
  return clean;
}

function localizeDateShort(dateShort: string, language: LanguageCode): string {
  const clean = dateShort.trim();
  if (!clean) return '';
  if (language !== 'hi') return clean;
  return clean.replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/gi, (m) => {
    return HI_MONTHS[m.toLowerCase()] ?? m;
  });
}

/**
 * Format a single BestDayTogether item into a human-readable localized day label,
 * e.g. "Sat 20 Dec" (EN/Hinglish) or "शनि 20 दिस" (HI).
 */
export function formatSingleBestTogetherDay(
  item: BestDayTogetherItem | null | undefined,
  language: LanguageCode = 'hinglish'
): string {
  if (!item) return '';
  if (typeof item === 'string') {
    return localizeDateShort(item, language);
  }
  const weekday = localizeWeekdayShort(item.weekdayShort ?? '', language);
  const dateShort = localizeDateShort(item.dateShort ?? '', language);
  if (weekday && dateShort) return `${weekday} ${dateShort}`;
  if (dateShort) return dateShort;
  if (typeof item.dateIst === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.dateIst)) {
    const [y, m, d] = item.dateIst.split('-').map((n) => Number.parseInt(n, 10));
    const dt = new Date(Date.UTC(y, m - 1, d, 6, 30, 0));
    const wd = dt.toLocaleDateString('en-IN', {weekday: 'short', timeZone: 'Asia/Kolkata'});
    const ds = dt.toLocaleDateString('en-IN', {day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata'});
    return `${localizeWeekdayShort(wd, language)} ${localizeDateShort(ds, language)}`.trim();
  }
  return '';
}

/**
 * Format Parivaar `bestDaysTogether` list (up to `limit` items) into a clean comma-separated string.
 * Never returns "[object Object]".
 */
export function formatBestTogetherDays(
  days: readonly BestDayTogetherItem[] | null | undefined,
  language: LanguageCode = 'hinglish',
  limit = 3
): string {
  if (!Array.isArray(days) || days.length === 0) return '';
  return days
    .slice(0, limit)
    .map((day) => formatSingleBestTogetherDay(day, language))
    .filter(Boolean)
    .join(', ');
}

export function hasMemberBirthDetails(member: FamilyMemberRecord | null | undefined): boolean {
  if (!member) return false;
  if (typeof member.birthDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(member.birthDate.trim())) {
    return false;
  }
  const bp = member.birthPlace;
  if (!bp || typeof bp.lat !== 'number' || typeof bp.lng !== 'number') return false;
  if (!Number.isFinite(bp.lat) || !Number.isFinite(bp.lng)) return false;
  return true;
}

export function normalizeSingleProfileId(
  selectedProfileId: string | null | undefined,
  familyMembers: readonly FamilyMemberRecord[] = []
): string {
  const raw = (selectedProfileId || 'self').trim();
  if (!raw || raw === 'self') return 'self';
  if (raw === 'us_two' || raw.startsWith('couple:')) {
    return 'self';
  }
  if (familyMembers.length > 0 && !familyMembers.some((m) => m.id === raw)) {
    return 'self';
  }
  return raw;
}

export function readStoredSelectedProfileId(): string {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 'self';
    const saved = window.localStorage.getItem(SELECTED_PROFILE_STORAGE_KEY);
    if (saved && saved.trim()) return saved.trim();
  } catch {
    // ignore storage errors
  }
  return 'self';
}

export function writeStoredSelectedProfileId(profileId: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const normalized = (profileId || 'self').trim() || 'self';
    window.localStorage.setItem(SELECTED_PROFILE_STORAGE_KEY, normalized);
  } catch {
    // ignore storage errors
  }
}

export interface ResolvedHomeProfileView {
  mode: 'self' | 'member' | 'couple';
  /** Raw store profile id ('self', 'mem_xxx', or 'couple:mem_xxx') */
  rawProfileId: string;
  /** Profile id to query single-chart endpoints (/api/reports/daily, /api/reports/disha-timeline) */
  queryProfileId: string;
  /** Display name of the person being viewed */
  displayName: string;
  /** Selected family member record if mode === 'member' or partner if mode === 'couple' */
  member: FamilyMemberRecord | null;
  /** True when a family member is selected but lacks birthDate or birthPlace coordinates */
  missingBirthDetails: boolean;
  /** Localized kundli strip title (e.g. "Aapki kundli" vs "Akanksha ki kundli") */
  kundliTitle: string;
  /** Formatted kundli summary text for the selected profile ONLY (never leaks owner chart for a member) */
  kundliStripText: string;
}

function formatSummaryStrip(
  summary: FamilyMemberChartSummary | null | undefined,
  timeUnknown: boolean
): string {
  if (!summary) return '';
  const lagna =
    !timeUnknown && summary.ascendantSign ? `${safeRenderText(summary.ascendantSign)} Lagna` : '';
  const rashi = summary.moonSign ? `${safeRenderText(summary.moonSign)} Rashi` : '';
  const nak = safeRenderText(summary.moonNakshatra);
  const dashaRaw = safeRenderText(summary.dashaLabel);
  const dasha = dashaRaw
    ? /dasha$/i.test(dashaRaw)
      ? dashaRaw
      : `${dashaRaw} dasha`
    : '';
  return [lagna, rashi, nak, dasha].filter(Boolean).join(' · ');
}

function formatOwnerChartStrip(
  chart: ChartResult | null,
  timeUnknown: boolean,
  language: LanguageCode
): string {
  if (!chart) {
    if (timeUnknown) {
      return language === 'hi'
        ? 'अपनी राशि · नक्षत्र · दशा देखने के लिए टैप करें'
        : 'Tap to open your Rashi · Nakshatra · Dasha';
    }
    return language === 'hi'
      ? 'अपनी कुंडली और दशा देखने के लिए टैप करें'
      : 'Tap to open your Lagna · Rashi · Nakshatra · Dasha';
  }
  const moon = chart.planets?.Moon;
  const lagna = !timeUnknown && chart.ascendant?.sign ? `${safeRenderText(chart.ascendant.sign)} Lagna` : '';
  const rashi = moon?.sign ? `${safeRenderText(moon.sign)} Rashi` : '';
  const nak = safeRenderText(moon?.nakshatra ?? chart.moonNakshatra);
  const md = safeRenderText(chart.dasha?.currentMahadasha?.lord);
  const ad = safeRenderText(chart.dasha?.currentAntardasha?.lord);
  const dasha = md && ad ? `${md}-${ad} dasha` : md ? `${md} dasha` : '';
  return [lagna, rashi, nak, dasha].filter(Boolean).join(' · ');
}

export function resolveSelectedProfileView(params: {
  selectedProfileId: string | null | undefined;
  language: LanguageCode;
  ownerName: string;
  ownerChart: ChartResult | null;
  ownerTimeConfidence: TimeConfidence;
  ownerTob: string;
  familyMembers: readonly FamilyMemberRecord[];
  /** Optional fresh chartSummary returned by /api/reports/daily for the selected profile */
  fetchedChartSummary?: FamilyMemberChartSummary | null;
  fetchedMissingBirthDetails?: boolean;
}): ResolvedHomeProfileView {
  const raw = (params.selectedProfileId || 'self').trim() || 'self';
  const lang = params.language;
  const ownerFirst = getFirstName(params.ownerName, lang === 'hi' ? 'आप' : 'You');

  if (raw === 'us_two' || raw.startsWith('couple:')) {
    const partnerId = raw.startsWith('couple:') ? raw.slice('couple:'.length) : '';
    const partner =
      params.familyMembers.find((m) => m.id === partnerId) ??
      params.familyMembers.find((m) => m.relation === 'partner') ??
      params.familyMembers[0] ??
      null;
    const ownerTimeUnknown = params.ownerTimeConfidence === 'unknown' || !params.ownerTob?.trim();
    const partnerFirst = partner ? getFirstName(partner.name, partner.name) : '';
    const coupleName = partner
      ? lang === 'hi'
        ? `आप और ${partnerFirst}`
        : lang === 'en'
          ? `You & ${partnerFirst}`
          : `Aap aur ${partnerFirst}`
      : lang === 'hi'
        ? 'हम दोनों'
        : 'Us two';
    return {
      mode: 'couple',
      rawProfileId: raw,
      queryProfileId: 'self',
      displayName: coupleName,
      member: partner,
      missingBirthDetails: partner ? !hasMemberBirthDetails(partner) : false,
      kundliTitle:
        lang === 'hi'
          ? `${coupleName} की कुंडली`
          : lang === 'en'
            ? `${coupleName} — Kundli`
            : `${coupleName} ki kundli`,
      kundliStripText: formatOwnerChartStrip(params.ownerChart, ownerTimeUnknown, lang),
    };
  }

  if (raw !== 'self') {
    const member = params.familyMembers.find((m) => m.id === raw) ?? null;
    if (member) {
      const memberFirst = getFirstName(member.name, member.name);
      const missingBirth = Boolean(params.fetchedMissingBirthDetails) || !hasMemberBirthDetails(member);
      const memberTimeUnknown = member.timeConfidence === 'unknown' || !member.birthTime?.trim();
      const summary = params.fetchedChartSummary ?? member.chartSummary ?? null;
      const strip = missingBirth
        ? ''
        : formatSummaryStrip(summary, memberTimeUnknown) ||
          (lang === 'hi'
            ? `${memberFirst} की कुंडली लोड हो रही है…`
            : lang === 'en'
              ? `Loading ${memberFirst}'s kundli…`
              : `${memberFirst} ki kundli load ho rahi hai…`);

      return {
        mode: 'member',
        rawProfileId: raw,
        queryProfileId: member.id,
        displayName: memberFirst,
        member,
        missingBirthDetails: missingBirth,
        kundliTitle:
          lang === 'hi'
            ? `${memberFirst} की कुंडली`
            : lang === 'en'
              ? `${memberFirst}'s kundli`
              : `${memberFirst} ki kundli`,
        kundliStripText: strip,
      };
    }
  }

  // Self (account owner)
  const ownerTimeUnknown = params.ownerTimeConfidence === 'unknown' || !params.ownerTob?.trim();
  return {
    mode: 'self',
    rawProfileId: 'self',
    queryProfileId: 'self',
    displayName: ownerFirst,
    member: null,
    missingBirthDetails: false,
    kundliTitle:
      lang === 'hi' ? 'आपकी कुंडली' : lang === 'en' ? 'Your kundli' : 'Aapki kundli',
    kundliStripText: formatOwnerChartStrip(params.ownerChart, ownerTimeUnknown, lang),
  };
}

/**
 * Filter Ask history strictly to the currently selected profile so switching to a family member
 * never shows the account owner's last question or vice-versa.
 */
export function filterAsksForProfile(
  history: readonly AskRecord[] | null | undefined,
  activeProfileId: string | null | undefined
): AskRecord[] {
  if (!Array.isArray(history) || history.length === 0) return [];
  const pid = (activeProfileId || 'self').trim() || 'self';

  if (pid === 'self') {
    return history.filter((h) => !h.forProfileId || h.forProfileId === 'self');
  }
  if (pid === 'us_two' || pid.startsWith('couple:')) {
    return history.filter(
      (h) => h.forProfileId === pid || h.forProfileId === 'us_two' || Boolean(h.forProfileId?.startsWith('couple:'))
    );
  }
  return history.filter((h) => h.forProfileId === pid);
}

/**
 * Returns true while initial Home screen data (profile chart, billing quota, and Today's payload)
 * is still hydrating for a signed-in user, so HomeTab renders a calm skeleton instead of flashing
 * placeholder defaults or partial cards.
 */
export function isHomeInitialHydrationPending(params: {
  uid: string | null | undefined;
  authReady: boolean;
  hasOwnerChart: boolean;
  hasBillingCatalog: boolean;
  hasDailyPayload: boolean;
  loadingProfileData: boolean;
  isMemberMissingBirthDetails?: boolean;
  hydrationTimedOut?: boolean;
}): boolean {
  if (!params.uid || !params.authReady) return false;
  if (params.hydrationTimedOut) return false;
  if (params.isMemberMissingBirthDetails) return false;
  if (params.loadingProfileData && !params.hasDailyPayload) return true;
  if (!params.hasOwnerChart && !params.hasDailyPayload) return true;
  if (!params.hasBillingCatalog && !params.hasDailyPayload) return true;
  return false;
}

