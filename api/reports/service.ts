import {GoogleGenAI} from '@google/genai';
import type {ChartResult} from '../../src/types/chart.ts';
import type {PillarKey} from '../../src/types/compass.ts';
import type {LanguageCode, TimeConfidence} from '../../src/types/divtara.ts';
import type {
  DailyCheckInValue,
  DailyReportAreaRow,
  DailyReportPayload,
  DishaProfileTimelineResponse,
  FamilyMemberChartSummary,
  HomeStepItem,
  HomeStepProgressRecord,
  MonthlyReportPayload,
  ReportRemindersState,
  WindowStatusKey,
  YearlyAreaBreakdown,
  YearlyAreaKey,
  YearlyDashaTransitChange,
  YearlyDashaTransitSection,
  YearlyKabKyaRow,
  YearlyMonthEntry,
  YearlyReportPayload,
  YearlyRoadMonthPoint,
} from '../../src/types/v2BuildB.ts';
import {
  buildGeminiGenerationConfig,
  extractGeminiResponseText,
  getGeminiFastModel,
  getGeminiReportModel,
} from '../ai/config.ts';
import {runGeminiAstroJson, type JsonModelCaller} from '../guidance/guideVoice.ts';
import {
  buildHumanAstrologerStyleBlock,
  buildLanguageInstructionBlock,
  ensureOutputLanguageWithFallback,
  localizeDateRangeString,
  localizeMonthShortServer,
  localizePlanetNameServer,
  localizeSignNameServer,
} from '../guidance/language.ts';
import {
  formatPlainMonthYear,
  localizedStatusLabel,
  stripTildeBeforeDates,
} from '../ask/elaborateBuilder.ts';
import type {AskV3Answer} from '../../src/types/dailyAsk.ts';
import {getUserBillingState} from '../billing/service.ts';
import {computeTwelveMonthAreaWindows} from '../compass/rulesEngine.ts';
import {computeTransits24Months} from '../chart/transits.ts';
import {resolveUserChart} from '../chart/resolveUserChart.ts';
import {getIstDateString} from '../daily/ist.ts';
import {buildChartDayStrip, computeMemberChart, getFamilyMemberById} from '../family/service.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {getUserProfileAdmin} from '../onboarding/service.ts';
import {
  computeDailyPanchangWindows,
  extractChartLocation,
  resolveNonOverlappingBestWindow,
} from '../../src/lib/panchangTimings.ts';
import {
  adaptDailyTextForMemberView,
  rewriteDailyPromiseToGuidance,
  stripDailyAstroFiller,
} from '../../src/lib/homeTodayHelpers.ts';
import {getFirstName} from '../../src/lib/homeProfileHelpers.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';

// Build B area order: Relationships first, Career, Money, Family & home, Health last
export const BUILD_B_AREA_ORDER: readonly PillarKey[] = [
  'kama',
  'dharma',
  'artha',
  'moksha',
  'swasthya',
] as const;

const AREA_LABELS: Record<PillarKey, Record<LanguageCode, string>> = {
  kama: {en: 'Relationships', hinglish: 'Rishte', hi: 'रिश्ते'},
  dharma: {en: 'Career', hinglish: 'Career', hi: 'करियर'},
  artha: {en: 'Money', hinglish: 'Paisa', hi: 'पैसा'},
  moksha: {en: 'Family and home', hinglish: 'Parivaar aur ghar', hi: 'परिवार और घर'},
  swasthya: {en: 'Health', hinglish: 'Sehat', hi: 'सेहत'},
};

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

const dailyCacheMemory = new Map<string, DailyReportPayload>();
const monthlyCacheMemory = new Map<string, MonthlyReportPayload>();
const yearlyCacheMemory = new Map<string, YearlyReportPayload>();
const dailyCheckinMemory = new Map<string, {value: DailyCheckInValue; dateIst: string; updatedAt: string}>();
const remindersMemory = new Map<string, ReportRemindersState>();
const stepProgressMemory = new Map<string, HomeStepProgressRecord>();

export function resetReportsMemoryForTest(): void {
  dailyCacheMemory.clear();
  monthlyCacheMemory.clear();
  yearlyCacheMemory.clear();
  dailyCheckinMemory.clear();
  remindersMemory.clear();
  stepProgressMemory.clear();
}

export async function deleteUserReportsData(uid: string): Promise<{
  reports: number;
  dailyCheckins: number;
  stepProgress: number;
}> {
  const prefix = `${uid}:`;
  for (const k of dailyCacheMemory.keys()) {
    if (k.startsWith(prefix)) dailyCacheMemory.delete(k);
  }
  for (const k of monthlyCacheMemory.keys()) {
    if (k.startsWith(prefix)) monthlyCacheMemory.delete(k);
  }
  for (const k of yearlyCacheMemory.keys()) {
    if (k.startsWith(prefix)) yearlyCacheMemory.delete(k);
  }
  for (const k of dailyCheckinMemory.keys()) {
    if (k === uid || k.startsWith(prefix)) dailyCheckinMemory.delete(k);
  }
  remindersMemory.delete(uid);
  for (const k of stepProgressMemory.keys()) {
    if (k === uid || k.startsWith(prefix)) stepProgressMemory.delete(k);
  }

  const db = getAdminDb();
  const userRef = db.collection('users').doc(uid);

  const [reportsSnap, checkinsSnap, stepSnap] = await Promise.all([
    userRef.collection('reports').get(),
    userRef.collection('dailyCheckins').get(),
    userRef.collection('stepProgress').get(),
  ]);

  for (const docSnap of reportsSnap.docs) {
    await docSnap.ref.delete();
  }
  for (const docSnap of checkinsSnap.docs) {
    await docSnap.ref.delete();
  }
  for (const docSnap of stepSnap.docs) {
    await docSnap.ref.delete();
  }

  return {
    reports: reportsSnap.size,
    dailyCheckins: checkinsSnap.size,
    stepProgress: stepSnap.size,
  };
}

function buildProfileChartSummary(
  chart: ChartResult | null,
  timeConfidence: TimeConfidence
): FamilyMemberChartSummary | null {
  if (!chart) return null;
  const maha = chart.dasha?.currentMahadasha?.lord ?? '';
  const antar = chart.dasha?.currentAntardasha?.lord ?? '';
  const nakRaw = chart.moonNakshatra?.name ?? chart.planets?.Moon?.nakshatra?.name ?? '';
  return {
    ascendantSign: timeConfidence === 'unknown' ? null : (chart.ascendant?.sign ?? null),
    moonSign: chart.planets?.Moon?.sign ?? 'Moon',
    moonNakshatra: typeof nakRaw === 'string' ? nakRaw : '',
    dashaLabel: maha && antar ? `${maha}–${antar}` : maha || 'Active dasha',
  };
}

function hasCompleteMemberBirthDetails(member: {
  birthDate?: string | null;
  birthPlace?: {lat?: number; lng?: number} | null;
}): boolean {
  if (typeof member.birthDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(member.birthDate.trim())) {
    return false;
  }
  const bp = member.birthPlace;
  if (!bp || typeof bp.lat !== 'number' || typeof bp.lng !== 'number') return false;
  return Number.isFinite(bp.lat) && Number.isFinite(bp.lng);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripSurnameFromText(text: string, fullName?: string | null, firstName?: string | null): string {
  const s = (text || '').trim();
  const full = (fullName || '').trim();
  const first = (firstName || '').trim();
  if (!s || !full || !first || full.toLowerCase() === first.toLowerCase()) return s;
  return s.replace(new RegExp(`\\b${escapeRegExp(full)}\\b`, 'gi'), first);
}

async function resolveProfileChart(params: {
  uid: string;
  profileId?: string | null;
  dateIst: string;
}): Promise<{
  profileId: string;
  profileName: string;
  fullName: string;
  relation?: string;
  chart: ChartResult | null;
  timeConfidence: TimeConfidence;
  missingBirthDetails: boolean;
  chartSummary: FamilyMemberChartSummary | null;
}> {
  const pid = (params.profileId || 'self').trim();
  if (!pid || pid === 'self') {
    const [profile, chart] = await Promise.all([
      getUserProfileAdmin(params.uid).catch(() => null),
      resolveUserChart({uid: params.uid, dateIst: params.dateIst}).catch(() => null),
    ]);
    const timeConf: TimeConfidence =
      profile?.timeConfidence === 'unknown' || !profile?.birthTime?.trim()
        ? 'unknown'
        : profile?.timeConfidence === 'approximate'
          ? 'approximate'
          : 'exact';
    const rawName = profile?.name?.trim() || 'You';
    return {
      profileId: 'self',
      profileName: getFirstName(rawName, 'You'),
      fullName: rawName,
      chart,
      timeConfidence: timeConf,
      missingBirthDetails: !chart,
      chartSummary: buildProfileChartSummary(chart, timeConf),
    };
  }

  const member = await getFamilyMemberById(params.uid, pid);
  if (!member) {
    const [profile, chart] = await Promise.all([
      getUserProfileAdmin(params.uid).catch(() => null),
      resolveUserChart({uid: params.uid, dateIst: params.dateIst}).catch(() => null),
    ]);
    const timeConf: TimeConfidence =
      profile?.timeConfidence === 'unknown' || !profile?.birthTime?.trim()
        ? 'unknown'
        : profile?.timeConfidence === 'approximate'
          ? 'approximate'
          : 'exact';
    const rawName = profile?.name?.trim() || 'You';
    return {
      profileId: 'self',
      profileName: getFirstName(rawName, 'You'),
      fullName: rawName,
      chart,
      timeConfidence: timeConf,
      missingBirthDetails: !chart,
      chartSummary: buildProfileChartSummary(chart, timeConf),
    };
  }

  const memberTimeConf: TimeConfidence =
    member.timeConfidence === 'unknown' || !member.birthTime?.trim()
      ? 'unknown'
      : member.timeConfidence === 'approximate'
        ? 'approximate'
        : 'exact';
  const rawMemberName = member.name?.trim() || 'Family member';
  const memberFirstName = getFirstName(rawMemberName, 'Family member');

  if (!hasCompleteMemberBirthDetails(member)) {
    return {
      profileId: member.id,
      profileName: memberFirstName,
      fullName: rawMemberName,
      relation: member.relation,
      chart: null,
      timeConfidence: memberTimeConf,
      missingBirthDetails: true,
      chartSummary: null,
    };
  }

  try {
    const chart = computeMemberChart(member, params.dateIst);
    return {
      profileId: member.id,
      profileName: memberFirstName,
      fullName: rawMemberName,
      relation: member.relation,
      chart,
      timeConfidence: memberTimeConf,
      missingBirthDetails: false,
      chartSummary: buildProfileChartSummary(chart, memberTimeConf),
    };
  } catch {
    return {
      profileId: member.id,
      profileName: memberFirstName,
      fullName: rawMemberName,
      relation: member.relation,
      chart: null,
      timeConfidence: memberTimeConf,
      missingBirthDetails: true,
      chartSummary: null,
    };
  }
}

function reportDocRef(uid: string, docId: string) {
  const db = getAdminDb();
  if (!db) return null;
  return db.collection('users').doc(uid).collection('reports').doc(docId);
}

async function readCachedReport<T>(uid: string, docId: string): Promise<T | null> {
  const ref = reportDocRef(uid, docId);
  if (!ref) return null;
  try {
    const snap = await ref.get();
    if (snap.exists) {
      return snap.data() as T;
    }
  } catch {
    // ignore read fallback
  }
  return null;
}

async function writeCachedReport(uid: string, docId: string, payload: unknown): Promise<void> {
  const ref = reportDocRef(uid, docId);
  if (!ref) return;
  try {
    await ref.set(payload as Record<string, unknown>, {merge: true});
    recordFirestoreWriteSuccess();
  } catch (err) {
    handleFirestoreWriteError('reports.writeCachedReport', err);
  }
}

export type DailyHeadlineCaller = (prompt: string) => Promise<{headline: string; model: string}>;

async function generateDailyOneLineHeadline(params: {
  profileName: string;
  fullName?: string;
  isMember?: boolean;
  relation?: string;
  status: WindowStatusKey;
  statusLabel: string;
  dashaLabel: string;
  moonSign?: string;
  moonNakshatra?: string;
  topAreaLabel: string;
  language: LanguageCode;
  caller?: DailyHeadlineCaller;
}): Promise<{headline: string; source: 'gemini_fast' | 'template'; model: string}> {
  const firstName = getFirstName(params.profileName, 'You');
  const templateHeadline = (() => {
    if (params.language === 'hi') {
      return params.status === 'good'
        ? `${params.topAreaLabel} में आगे बढ़ने और स्पष्ट बातचीत के लिए आज अच्छा समय है।`
        : params.status === 'careful'
          ? `आज रफ़्तार धीमी रखें और ${params.topAreaLabel} में जल्दबाज़ी के फैसले टालें।`
          : `आज तैयारी और ${params.topAreaLabel} के छोटे ठोस कदमों से स्पष्ट प्रगति मिलेगी।`;
    }
    if (params.language === 'en') {
      return params.status === 'good'
        ? `Clear momentum opens for ${params.topAreaLabel.toLowerCase()} — move one priority forward today.`
        : params.status === 'careful'
          ? `Keep the pace gentle today and double-check details before committing in ${params.topAreaLabel.toLowerCase()}.`
          : `Quiet preparation pays off today — tighten groundwork in ${params.topAreaLabel.toLowerCase()}.`;
    }
    return params.status === 'good'
      ? `Aaj ${params.topAreaLabel} mein aage badhne aur clear baat karne ka Achha samay hai.`
      : params.status === 'careful'
        ? `Aaj pace shaant rakhein aur ${params.topAreaLabel} mein impulsive calls avoid karein.`
        : `Aaj Taiyaari ka din hai — ${params.topAreaLabel} ka groundwork strong karein.`;
  })();

  const langRule =
    params.language === 'hi'
      ? 'everyday Hindi (Devanagari)'
      : params.language === 'hinglish'
        ? 'natural urban Indian Hinglish (Roman script)'
        : 'warm, clear Indian English';

  const moonContext = params.moonSign
    ? ` Moon: ${params.moonSign}${params.moonNakshatra ? ` (${params.moonNakshatra})` : ''}.`
    : '';
  const perspectiveRule = params.isMember
    ? ` Perspective: third person for ${firstName} (use his/her/their, NEVER "your" or "you").`
    : '';
  const prompt = `Write ONE short, calm daily headline (max 16 words, 1 sentence) in ${langRule} for ${firstName}.
Today's status: ${params.statusLabel}. Active period: ${params.dashaLabel}.${moonContext} Strongest area today: ${params.topAreaLabel}.${perspectiveRule}
Rules: Use first name only (${firstName}), never a surname. No jargon, no "~", no "Steady", no em dashes. NEVER promise guaranteed outcomes like "brings good financial results" or "will bring success". Frame strictly as calm actionable guidance (e.g. "A good day to review money matters and push work forward."). NEVER use vague filler like "as the planets align", "stars align", or "cosmic energy". If mentioning astrology, name the actual Moon sign or active period; otherwise use plain everyday words.
${buildHumanAstrologerStyleBlock(params.language)}
Return ONLY the single sentence.`;

  const sanitizeHeadline = (raw: string): string => {
    const firstOnly = stripSurnameFromText(raw, params.fullName, firstName);
    const base = stripDailyAstroFiller(
      stripTildeBeforeDates(firstOnly)
        .split(/\r?\n/)[0]
        ?.replace(/^["']|["']$/g, '')
        .trim() ?? '',
      {
        moonSign: params.moonSign,
        moonNakshatra: params.moonNakshatra,
        dashaLabel: params.dashaLabel,
        language: params.language,
      }
    );
    const nonPromissory = rewriteDailyPromiseToGuidance(base, {
      status: params.status,
      topAreaLabel: params.topAreaLabel,
      language: params.language,
      isMember: Boolean(params.isMember),
      relation: params.relation,
    });
    return stripSurnameFromText(
      adaptDailyTextForMemberView(nonPromissory, {
        isMember: Boolean(params.isMember),
        memberName: firstName,
        relation: params.relation,
        language: params.language,
      }),
      params.fullName,
      firstName
    );
  };

  if (params.caller) {
    try {
      const res = await params.caller(prompt);
      const cleaned = sanitizeHeadline(res.headline);
      if (cleaned.length >= 10 && cleaned.length <= 160) {
        return {headline: cleaned, source: 'gemini_fast', model: res.model};
      }
    } catch {
      // fall through to template
    }
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const isTestEnv = process.env.VITEST === 'true' || process.env.NODE_ENV === 'test';
  if (apiKey && !isTestEnv) {
    const model = getGeminiFastModel(); // strictly configured fast Gemini model
    try {
      const ai = new GoogleGenAI({apiKey});
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: buildGeminiGenerationConfig(model, {
          maxOutputTokens: 60,
        }),
      });
      const raw = extractGeminiResponseText(response, model, 'DailyReportHeadline');
      const cleaned = sanitizeHeadline(raw);
      if (cleaned && cleaned.length >= 10 && cleaned.length <= 160) {
        return {headline: cleaned, source: 'gemini_fast', model};
      }
    } catch {
      // graceful fallback to engine template
    }
  }

  return {headline: templateHeadline, source: 'template', model: getGeminiFastModel()};
}

/**
 * Daily Report (free forever, lazy-generated on first open, cached per profile+date+lang).
 * Uses the configured fast Gemini model ONLY for the 1-line headline; all other fields are deterministic engine templates.
 */
export async function getDailyReport(params: {
  uid: string;
  profileId?: string | null;
  language?: LanguageCode;
  now?: Date;
  headlineCaller?: DailyHeadlineCaller;
}): Promise<DailyReportPayload> {
  const now = params.now ?? new Date();
  const dateIst = getIstDateString(now);
  const language: LanguageCode = params.language ?? 'hinglish';
  const target = await resolveProfileChart({uid: params.uid, profileId: params.profileId, dateIst});
  const docId = `daily_${target.profileId}_${dateIst}_${language}`;
  const memKey = `${params.uid}:${docId}`;

  const checkinKey = `${params.uid}:${dateIst}`;
  const savedCheckIn = dailyCheckinMemory.get(checkinKey)?.value ?? null;

  const [y, mo, d] = dateIst.split('-').map((n) => Number.parseInt(n, 10));
  const dtUtc = new Date(Date.UTC(y, mo - 1, d, 6, 30, 0));
  const targetLocation = extractChartLocation(target.chart);
  const dailyPanchang = computeDailyPanchangWindows(dtUtc, targetLocation);

  if (target.missingBirthDetails && target.profileId !== 'self') {
    const rahuKaal = dailyPanchang.rahuKaalLabel;
    const dateHuman = `${d} ${SHORT_MONTHS[mo - 1]} ${y}`;
    return {
      profileId: target.profileId,
      profileName: target.profileName,
      dateIst,
      dateHuman,
      score: 0,
      status: 'prepare',
      statusLabel: localizedStatusLabel('prepare', language),
      headline:
        language === 'hi'
          ? `${target.profileName} की जन्म जानकारी जोड़ें ताकि उनका दैनिक मार्गदर्शन तैयार हो सके।`
          : language === 'en'
            ? `Add ${target.profileName}'s birth details to view their daily guidance.`
            : `${target.profileName} ki birth details add karein taaki unka daily guidance dikhe.`,
      headlineSource: 'template',
      headlineModel: getGeminiFastModel(),
      doItem: '',
      avoidItem: '',
      bestSlot: '',
      rahuKaal,
      byArea: [],
      checkIn: null,
      chartSummary: null,
      missingBirthDetails: true,
      cachedAt: now.toISOString(),
      fromCache: false,
    };
  }

  const chartMoonSign = target.chart?.planets?.Moon?.sign || target.chartSummary?.moonSign || '';
  const chartMoonNak = target.chart?.planets?.Moon?.nakshatra?.name || '';
  const chartDashaLabel = target.chart?.dasha?.currentMahadasha?.lord
    ? target.chart.dasha.currentAntardasha?.lord
      ? `${target.chart.dasha.currentMahadasha.lord}–${target.chart.dasha.currentAntardasha.lord}`
      : target.chart.dasha.currentMahadasha.lord
    : target.chartSummary?.dashaLabel || '';

  const isMemberProfile = target.profileId !== 'self';

  const sanitizeCachedDaily = (cached: DailyReportPayload): DailyReportPayload => {
    const rahu = dailyPanchang.rahuKaalLabel;
    const resolved = resolveNonOverlappingBestWindow({
      preferredSlots: cached.bestSlot ? [cached.bestSlot] : undefined,
      preferredIndex: 0,
      status: cached.status,
      date: dtUtc,
      location: targetLocation,
      panchang: dailyPanchang,
      rahuKaalOverride: rahu,
      formatStyle: 'spaced',
    });
    const cachedTopArea =
      cached.byArea?.find((a) => a.status === 'good')?.label ?? cached.byArea?.[0]?.label ?? '';
    const cleanedHeadline = stripSurnameFromText(
      adaptDailyTextForMemberView(
        rewriteDailyPromiseToGuidance(
          stripDailyAstroFiller(
            stripSurnameFromText(cached.headline, target.fullName, target.profileName),
            {
              moonSign: chartMoonSign,
              moonNakshatra: chartMoonNak,
              dashaLabel: chartDashaLabel,
              language,
            }
          ),
          {
            status: cached.status,
            topAreaLabel: cachedTopArea,
            language,
            isMember: isMemberProfile,
            relation: target.relation,
          }
        ),
        {
          isMember: isMemberProfile,
          memberName: target.profileName,
          relation: target.relation,
          language,
        }
      ),
      target.fullName,
      target.profileName
    );
    return {
      ...cached,
      profileName: target.profileName,
      headline: cleanedHeadline,
      byArea: (cached.byArea ?? []).map((row) => ({
        ...row,
        note: adaptDailyTextForMemberView(row.note, {
          isMember: isMemberProfile,
          memberName: target.profileName,
          relation: target.relation,
          language,
        }),
      })),
      rahuKaal: rahu,
      bestSlot: resolved?.label ?? cached.bestSlot,
      chartSummary: cached.chartSummary ?? target.chartSummary,
      missingBirthDetails: target.missingBirthDetails,
      checkIn: savedCheckIn ?? cached.checkIn ?? null,
      fromCache: true,
    };
  };

  const memHit = dailyCacheMemory.get(memKey);
  if (memHit) {
    return sanitizeCachedDaily(memHit);
  }

  const dbHit = await readCachedReport<DailyReportPayload>(params.uid, docId);
  if (dbHit) {
    const merged = sanitizeCachedDaily(dbHit);
    dailyCacheMemory.set(memKey, merged);
    return merged;
  }

  const byArea: DailyReportAreaRow[] = BUILD_B_AREA_ORDER.map((area) => {
    const cell = buildChartDayStrip({
      chart: target.chart,
      area,
      days: 1,
      language,
      startDate: now,
    })[0];
    return {
      area,
      label: AREA_LABELS[area][language],
      status: cell.status,
      statusLabel: cell.statusLabel,
      note: adaptDailyTextForMemberView(cell.action, {
        isMember: isMemberProfile,
        memberName: target.profileName,
        relation: target.relation,
        language,
      }),
    };
  });

  const goodAreas = byArea.filter((a) => a.status === 'good');
  const carefulAreas = byArea.filter((a) => a.status === 'careful');
  const score = Math.max(
    36,
    Math.min(94, 62 + goodAreas.length * 8 - carefulAreas.length * 9)
  );
  const overallStatus: WindowStatusKey =
    score >= 70 ? 'good' : score <= 48 ? 'careful' : 'prepare';
  const topArea = goodAreas[0] ?? byArea[0];
  const maha = target.chart?.dasha?.currentMahadasha?.lord ?? 'Jupiter';
  const antar = target.chart?.dasha?.currentAntardasha?.lord ?? '';
  const dashaLabel = antar ? `${maha}–${antar}` : maha;

  const headlineRes = await generateDailyOneLineHeadline({
    profileName: target.profileName,
    fullName: target.fullName,
    isMember: isMemberProfile,
    relation: target.relation,
    status: overallStatus,
    statusLabel: localizedStatusLabel(overallStatus, language),
    dashaLabel,
    moonSign: chartMoonSign,
    moonNakshatra: chartMoonNak,
    topAreaLabel: topArea.label,
    language,
    caller: params.headlineCaller,
  });

  const primaryDayCell = buildChartDayStrip({
    chart: target.chart,
    area: topArea.area,
    days: 1,
    language,
    startDate: now,
  })[0];

  const rahuKaal = dailyPanchang.rahuKaalLabel;
  const safeBestWindow = resolveNonOverlappingBestWindow({
    preferredSlots: primaryDayCell.bestSlot ? [primaryDayCell.bestSlot] : undefined,
    preferredIndex: 0,
    status: overallStatus,
    date: dtUtc,
    location: targetLocation,
    panchang: dailyPanchang,
    rahuKaalOverride: rahuKaal,
    formatStyle: 'spaced',
  });
  const dateHuman = `${d} ${localizeMonthShortServer(mo - 1, language)} ${y}`;

  const doItem =
    language === 'hi'
      ? `${topArea.label}: ${primaryDayCell.action}`
      : `${topArea.label}: ${primaryDayCell.action}`;
  const avoidItem =
    language === 'hi'
      ? `राहु काल (${rahuKaal}) में नई शुरुआत या जल्दबाज़ी में बड़े वादे टालें।`
      : language === 'hinglish'
        ? `Rahu kaal (${rahuKaal}) mein naya bada step ya impulsive promise avoid karein.`
        : `Avoid launching major commitments or heated negotiations during Rahu kaal (${rahuKaal}).`;

  const payload: DailyReportPayload = {
    profileId: target.profileId,
    profileName: target.profileName,
    dateIst,
    dateHuman,
    score,
    status: overallStatus,
    statusLabel: localizedStatusLabel(overallStatus, language),
    headline: headlineRes.headline,
    headlineSource: headlineRes.source,
    headlineModel: headlineRes.model,
    doItem,
    avoidItem,
    bestSlot: safeBestWindow?.label ?? primaryDayCell.bestSlot,
    rahuKaal,
    byArea,
    checkIn: savedCheckIn,
    chartSummary: target.chartSummary,
    missingBirthDetails: target.missingBirthDetails,
    cachedAt: now.toISOString(),
    fromCache: false,
  };

  dailyCacheMemory.set(memKey, payload);
  await writeCachedReport(params.uid, docId, payload);
  return payload;
}

export async function saveDailyEveningCheckIn(params: {
  uid: string;
  dateIst?: string;
  value: DailyCheckInValue;
  now?: Date;
}): Promise<{ok: true; dateIst: string; value: DailyCheckInValue; updatedAt: string}> {
  const now = params.now ?? new Date();
  const dateIst = params.dateIst && /^\d{4}-\d{2}-\d{2}$/.test(params.dateIst)
    ? params.dateIst
    : getIstDateString(now);
  const updatedAt = now.toISOString();
  const record = {value: params.value, dateIst, updatedAt};
  dailyCheckinMemory.set(`${params.uid}:${dateIst}`, record);

  // Sync any cached daily reports for this date
  for (const [k, v] of dailyCacheMemory.entries()) {
    if (k.startsWith(`${params.uid}:daily_`) && v.dateIst === dateIst) {
      dailyCacheMemory.set(k, {...v, checkIn: params.value});
    }
  }

  const db = getAdminDb();
  if (db) {
    try {
      await db
        .collection('users')
        .doc(params.uid)
        .collection('dailyCheckins')
        .doc(dateIst)
        .set({uid: params.uid, dateIst, value: params.value, updatedAt}, {merge: true});
      recordFirestoreWriteSuccess();
    } catch (err) {
      handleFirestoreWriteError('reports.saveDailyEveningCheckIn', err);
    }
  }

  return {ok: true, dateIst, value: params.value, updatedAt};
}

function redactMonthlyReportIfLocked(payload: MonthlyReportPayload): MonthlyReportPayload {
  if (payload.unlocked) return payload;
  return {
    ...payload,
    keyDates: [],
    goals: [],
    scorecardByArea: payload.scorecardByArea.map((item, idx) =>
      idx === 0 ? item : {...item, summary: ''}
    ),
  };
}

function redactYearlyReportIfLocked(payload: YearlyReportPayload): YearlyReportPayload {
  if (payload.unlocked) return payload;
  return {
    ...payload,
    kabKyaKarein: payload.kabKyaKarein.map((row) =>
      row.isPreviewFree ? row : {...row, action: ''}
    ),
    areaBreakdowns: payload.areaBreakdowns?.map((area, idx) =>
      idx < 2
        ? area
        : {
            ...area,
            theme: '',
            dos: [],
            dont: '',
            keyDateRange: '',
            keyDateNote: '',
            bestMonthsReason: '',
            carefulMonthsReason: '',
          }
    ),
    monthByMonth: payload.monthByMonth?.map((m, idx) =>
      idx < 2 ? m : {...m, focus: '', opportunity: '', caution: ''}
    ),
    yearPriorities: payload.yearPriorities
      ? [payload.yearPriorities[0], '', '']
      : undefined,
    dashaTransitSection: payload.dashaTransitSection
      ? {
          ...payload.dashaTransitSection,
          changesDuringYear: payload.dashaTransitSection.changesDuringYear.slice(0, 1),
        }
      : undefined,
  };
}

/**
 * Monthly Report (lazy-generated & cached per profile+month+lang).
 * Current month = free preview; next month = unlocked for Plus/Family.
 */
export async function getMonthlyReport(params: {
  uid: string;
  profileId?: string | null;
  monthOffset?: 0 | 1;
  language?: LanguageCode;
  now?: Date;
}): Promise<MonthlyReportPayload> {
  const now = params.now ?? new Date();
  const dateIst = getIstDateString(now);
  const language: LanguageCode = params.language ?? 'hinglish';
  const monthOffset: 0 | 1 = params.monthOffset === 1 ? 1 : 0;

  const [y0, m0] = dateIst.split('-').map((n) => Number.parseInt(n, 10));
  const targetDate = new Date(Date.UTC(y0, m0 - 1 + monthOffset, 1, 6, 30, 0));
  const targetYear = targetDate.getUTCFullYear();
  const targetMonth = targetDate.getUTCMonth() + 1;
  const monthKey = `${targetYear}-${String(targetMonth).padStart(2, '0')}`;
  const monthLabel = `${localizeMonthShortServer(targetMonth - 1, language)} ${targetYear}`;

  const [target, billing] = await Promise.all([
    resolveProfileChart({uid: params.uid, profileId: params.profileId, dateIst}),
    getUserBillingState(params.uid, now),
  ]);

  const unlocked =
    monthOffset === 0 ||
    billing.activeSubscription === 'plus' ||
    billing.activeSubscription === 'family' ||
    billing.unlockedReports.nextMonth;

  const docId = `monthly_${target.profileId}_${monthKey}_${language}`;
  const memKey = `${params.uid}:${docId}`;
  const memHit = monthlyCacheMemory.get(memKey);
  if (memHit) {
    return redactMonthlyReportIfLocked({...memHit, unlocked, fromCache: true});
  }
  const dbHit = await readCachedReport<MonthlyReportPayload>(params.uid, docId);
  if (dbHit) {
    const merged = {...dbHit, unlocked: true, fromCache: true};
    monthlyCacheMemory.set(memKey, merged);
    return redactMonthlyReportIfLocked({...dbHit, unlocked, fromCache: true});
  }

  const scorecardByArea = BUILD_B_AREA_ORDER.map((area) => {
    const strip = buildChartDayStrip({
      chart: target.chart,
      area,
      days: 28,
      language,
      startDate: targetDate,
    });
    const goodCount = strip.filter((d) => d.status === 'good').length;
    const carefulCount = strip.filter((d) => d.status === 'careful').length;
    const score = Math.max(38, Math.min(94, Math.round(58 + goodCount * 2.2 - carefulCount * 2.1)));
    const status: WindowStatusKey =
      score >= 68 ? 'good' : score <= 48 ? 'careful' : 'prepare';
    return {
      area,
      label: AREA_LABELS[area][language],
      score,
      status,
      statusLabel: localizedStatusLabel(status, language),
      summary:
        status === 'good'
          ? language === 'hi'
            ? `${goodCount} अनुकूल दिन: मुख्य कदम आगे बढ़ाने का अच्छा महीना।`
            : language === 'hinglish'
              ? `${goodCount} Achha samay din: main steps aage badhane ke liye badhiya mahina.`
              : `${goodCount} good days to move your top priorities forward.`
          : status === 'careful'
            ? language === 'hi'
              ? 'बड़े जोखिम टालें और नियमित तैयारी पर ध्यान दें।'
              : language === 'hinglish'
                ? 'Bade risks avoid karein aur steady Taiyaari par focus rakhein.'
                : 'Keep risk measured and stick to steady groundwork.'
            : language === 'hi'
              ? 'संतुलित प्रगति और तैयारी के लिए उपयोगी महीना।'
              : language === 'hinglish'
                ? 'Balanced progress aur Taiyaari ke liye kaam ka mahina.'
                : 'Solid month for preparation and steady pacing.',
    };
  });

  const primaryStrip = buildChartDayStrip({
    chart: target.chart,
    area: scorecardByArea[0]?.area ?? 'kama',
    days: 28,
    language,
    startDate: targetDate,
  });

  const keyDates = primaryStrip
    .filter((d, idx) => idx === 2 || idx === 7 || idx === 13 || idx === 19 || idx === 24)
    .map((d) => ({
      dateIst: d.dateIst,
      dateShort: d.dateShort,
      status: d.status,
      statusLabel: d.statusLabel,
      note: d.action,
    }));

  const topArea = [...scorecardByArea].sort((a, b) => b.score - a.score)[0];
  const watchArea = [...scorecardByArea].sort((a, b) => a.score - b.score)[0];

  const goals =
    language === 'hi'
      ? [
          `${topArea.label} में 1 मुख्य लक्ष्य ${monthLabel} के अच्छे दिनों में पूरा करें।`,
          `${watchArea.label} में बड़े वादों से पहले 24 घंटे का शांत विराम रखें।`,
          'हर रविवार शाम 10 मिनट अगले सप्ताह की तारीखें जाँचने के लिए तय करें।',
        ]
      : language === 'hinglish'
        ? [
            `${topArea.label} ka ek main goal ${monthLabel} ke Achha samay dinon mein close karein.`,
            `${watchArea.label} mein impulsive decision se pehle 24 ghante ka pause rakhein.`,
            'Har Sunday 10 minute nikaal kar agle hafte ke key dates plan karein.',
          ]
        : [
            `Close one high-priority ${topArea.label.toLowerCase()} milestone during ${monthLabel}'s supportive days.`,
            `Take a 24-hour pause before major commitments in ${watchArea.label.toLowerCase()}.`,
            'Spend 10 minutes each Sunday reviewing your next 7 days.',
          ];

  // Aggregate stored evening check-ins from last month
  const prevDate = new Date(Date.UTC(targetYear, targetMonth - 2, 1, 6, 30, 0));
  const prevMonthKey = `${prevDate.getUTCFullYear()}-${String(prevDate.getUTCMonth() + 1).padStart(2, '0')}`;
  const prevMonthLabel = `${localizeMonthShortServer(prevDate.getUTCMonth(), language)} ${prevDate.getUTCFullYear()}`;
  let matchedCount = 0;
  let notReallyCount = 0;
  for (const [k, rec] of dailyCheckinMemory.entries()) {
    if (k.startsWith(`${params.uid}:`) && rec.dateIst.startsWith(prevMonthKey)) {
      if (rec.value === 'matched') matchedCount += 1;
      else notReallyCount += 1;
    }
  }
  const totalCheckIns = matchedCount + notReallyCount;

  const payload: MonthlyReportPayload = {
    profileId: target.profileId,
    profileName: target.profileName,
    monthKey,
    monthLabel,
    isNextMonth: monthOffset === 1,
    unlocked,
    scorecardByArea,
    keyDates,
    goals,
    lastMonthReview: {
      monthLabel: prevMonthLabel,
      matchedCount,
      notReallyCount,
      totalCheckIns,
      reflection:
        totalCheckIns > 0
          ? language === 'hi'
            ? `${prevMonthLabel} में आपके ${totalCheckIns} में से ${matchedCount} शाम के चेक-इन दैनिक पूर्वानुमान से मेल खाए।`
            : language === 'hinglish'
              ? `${prevMonthLabel} mein aapke ${totalCheckIns} mein se ${matchedCount} evening check-ins daily forecast se match hue.`
              : `${matchedCount} of ${totalCheckIns} evening check-ins matched your daily forecast in ${prevMonthLabel}.`
          : language === 'hi'
            ? `${prevMonthLabel} की समीक्षा के लिए दैनिक रिपोर्ट में शाम का चेक-इन टैप करें।`
            : language === 'hinglish'
              ? `Daily report mein shaam ka check-in tap karein. Agle mahine yahan aapka real track record dikhega.`
              : `Tap the evening check-in on your Daily report to track how each day matched.`,
    },
    cachedAt: now.toISOString(),
    fromCache: false,
  };

  monthlyCacheMemory.set(memKey, payload);
  await writeCachedReport(params.uid, docId, payload);

  // Background enrichment on GEMINI_REPORT_MODEL (reports-only, with fast Flash fallback) — non-blocking
  if (process.env.GEMINI_API_KEY?.trim() && !process.env.VITEST) {
    void generateLongReportBackgroundNarrative({
      kind: 'monthly',
      profileName: target.profileName,
      periodLabel: monthLabel,
      language,
      summaryContext: `Top area: ${topArea.label}; Careful area: ${watchArea.label}.`,
    })
      .then(async (enriched) => {
        if (!enriched?.reflection) return;
        const updated: MonthlyReportPayload = {
          ...payload,
          goals: enriched.goals?.length ? enriched.goals.slice(0, 3) : payload.goals,
        };
        monthlyCacheMemory.set(memKey, updated);
        await writeCachedReport(params.uid, docId, updated);
      })
      .catch(() => {});
  }

  return redactMonthlyReportIfLocked(payload);
}

/**
 * Generates deep narrative enrichments for long monthly/yearly reports in the background.
 * Uses GEMINI_REPORT_MODEL as primary and falls back automatically to
 * the fast Gemini Flash model if hydrogen is slow or unavailable.
 */
export async function generateLongReportBackgroundNarrative(
  params: {
    kind: 'monthly' | 'yearly';
    profileName: string;
    periodLabel: string;
    language: LanguageCode;
    summaryContext: string;
  },
  hooks?: {
    geminiCaller?: JsonModelCaller;
    geminiFastCaller?: JsonModelCaller;
  }
): Promise<{reflection: string; goals?: string[]; model: string | null} | null> {
  const systemPrompt = [
    'You write grounded timing summaries for Divyantar monthly and yearly reports. No remedies, no fear, no ~ before dates. Return JSON only: {"reflection":"...","goals":["..."]}.',
    buildLanguageInstructionBlock(params.language),
  ].join('\n\n');

  let lastModel: string | null = null;
  const validated = await ensureOutputLanguageWithFallback<{
    reflection: string;
    goals?: string[];
  }>({
    targetLanguage: params.language,
    category: params.kind === 'monthly' ? 'monthly_report' : 'yearly_report',
    generate: async (attempt) => {
      const run = await runGeminiAstroJson({
        systemPrompt,
        userPrompt: JSON.stringify({
          kind: params.kind,
          profileName: params.profileName,
          periodLabel: params.periodLabel,
          language: params.language,
          summaryContext: params.summaryContext,
          retryNote:
            attempt === 1
              ? `Strict reminder: write ALL string values ONLY in ${params.language}.`
              : undefined,
        }),
        maxOutputTokens: 900,
        primaryModelOverride: getGeminiReportModel(),
        firstChunkTimeoutMs: 20_000,
        geminiCaller: hooks?.geminiCaller,
        geminiFastCaller: hooks?.geminiFastCaller,
      });
      lastModel = run.model;
      if (!run.parsed || typeof run.parsed !== 'object') return null;
      const obj = run.parsed as Record<string, unknown>;
      const reflection =
        typeof obj.reflection === 'string' ? stripTildeBeforeDates(obj.reflection.trim()) : '';
      const goals = Array.isArray(obj.goals)
        ? obj.goals
            .filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
            .map((g) => stripTildeBeforeDates(g.trim()))
            .slice(0, 3)
        : undefined;
      if (!reflection && (!goals || goals.length === 0)) return null;
      return {reflection, ...(goals ? {goals} : {})};
    },
  });

  if (!validated.data || !validated.valid) return null;
  return {
    reflection: validated.data.reflection,
    goals: validated.data.goals,
    model: lastModel,
  };
}

/**
 * Yearly Report (lazy-generated & cached per profile+year+lang).
 * Preview free (overview + first 2 Kab kya karein rows), full paid ₹399.
 */
export async function getYearlyReport(params: {
  uid: string;
  profileId?: string | null;
  year?: number;
  language?: LanguageCode;
  now?: Date;
}): Promise<YearlyReportPayload> {
  const now = params.now ?? new Date();
  const dateIst = getIstDateString(now);
  const currentYear = Number.parseInt(dateIst.slice(0, 4), 10);
  const currentMonth = Number.parseInt(dateIst.slice(5, 7), 10);
  const defaultYear = currentMonth >= 10 ? currentYear + 1 : currentYear;
  const year = params.year && params.year >= currentYear && params.year <= currentYear + 2
    ? params.year
    : defaultYear;
  const language: LanguageCode = params.language ?? 'hinglish';

  const [target, billing] = await Promise.all([
    resolveProfileChart({uid: params.uid, profileId: params.profileId, dateIst}),
    getUserBillingState(params.uid, now),
  ]);

  const unlocked = billing.unlockedReports.yearly;
  const docId = `yearly_${target.profileId}_${year}_${language}`;
  const memKey = `${params.uid}:${docId}`;
  const memHit = yearlyCacheMemory.get(memKey);
  if (memHit && (memHit.areaBreakdowns?.length ?? 0) === 8 && (memHit.monthByMonth?.length ?? 0) === 12) {
    return redactYearlyReportIfLocked({...memHit, profileName: target.profileName, unlocked, fromCache: true});
  }
  const dbHit = await readCachedReport<YearlyReportPayload>(params.uid, docId);
  if (dbHit && (dbHit.areaBreakdowns?.length ?? 0) === 8 && (dbHit.monthByMonth?.length ?? 0) === 12) {
    const merged = {...dbHit, profileName: target.profileName, unlocked: true, fromCache: true};
    yearlyCacheMemory.set(memKey, merged);
    return redactYearlyReportIfLocked({...dbHit, profileName: target.profileName, unlocked, fromCache: true});
  }

  const isMemberProfile = target.profileId !== 'self';
  const subjectName = target.profileName;
  const moonIdx = target.chart?.planets?.Moon?.signIndex ?? 2;
  const rawMoonSign = target.chart?.planets?.Moon?.sign || target.chartSummary?.moonSign || 'natal';
  const moonSign =
    rawMoonSign === 'natal'
      ? language === 'hi'
        ? 'जन्म'
        : 'natal'
      : localizeSignNameServer(rawMoonSign, language);
  const currentMaha = target.chart?.dasha?.currentMahadasha;
  const currentAntar = target.chart?.dasha?.currentAntardasha;
  const nextMaha = target.chart?.dasha?.nextMahadashas?.[0] ?? null;
  const rawMahaLord = currentMaha?.lord ?? 'Jupiter';
  const rawAntarLord = currentAntar?.lord ?? 'Mercury';
  const mahaLord = localizePlanetNameServer(rawMahaLord, language);
  const antarLord = localizePlanetNameServer(rawAntarLord, language);
  const nextMahaLord = nextMaha ? localizePlanetNameServer(nextMaha.lord, language) : '';
  const mahaStartPlain = localizeDateRangeString(formatPlainMonthYear(currentMaha?.startDate) || `Jan ${year}`, language);
  const mahaEndPlain = localizeDateRangeString(formatPlainMonthYear(currentMaha?.endDate) || `Dec ${year + 3}`, language);
  const antarStartPlain = localizeDateRangeString(formatPlainMonthYear(currentAntar?.startDate) || `Jan ${year}`, language);
  const antarEndPlain = localizeDateRangeString(formatPlainMonthYear(currentAntar?.endDate) || `Oct ${year}`, language);
  const rawSadeSati = target.chart?.transits?.sadeSati ?? null;
  const sadePhaseLabel = (phase: string): string => {
    if (language !== 'hi') return phase;
    const p = phase.toLowerCase();
    if (p.includes('rising') || p.includes('first')) return 'पहला चरण';
    if (p.includes('peak') || p.includes('second')) return 'मध्य चरण';
    if (p.includes('setting') || p.includes('third')) return 'अंतिम चरण';
    return 'सक्रिय चरण';
  };
  const sadeSati =
    rawSadeSati && rawSadeSati.active && rawSadeSati.currentPhase !== 'none'
      ? {active: true, phase: sadePhaseLabel(rawSadeSati.currentPhase)}
      : null;

  // Compute each pillar's 12-month timeline FIRST for Jan..Dec {year} using the shared
  // calendar-month-invariant computeTwelveMonthAreaWindows so Yearly area blocks,
  // month-by-month statuses, Decision Calendar, 3 priorities, and Ask roadAhead NEVER contradict.
  const timelineAnchor = new Date(Date.UTC(year, 0, 1, 6, 30, 0));

  const sharedTimelineByPillar = new Map<
    PillarKey,
    ReturnType<typeof computeTwelveMonthAreaWindows>
  >();
  if (target.chart) {
    for (const pillar of BUILD_B_AREA_ORDER) {
      sharedTimelineByPillar.set(
        pillar,
        computeTwelveMonthAreaWindows({
          chart: target.chart,
          pillar,
          now: timelineAnchor,
        })
      );
    }
  }

  const userProfile = await getUserProfileAdmin(params.uid).catch(() => null);
  const primaryPillar: PillarKey =
    userProfile?.primaryFocus && BUILD_B_AREA_ORDER.includes(userProfile.primaryFocus)
      ? userProfile.primaryFocus
      : 'dharma';

  const qualityToScore = (q: 'good' | 'steady' | 'careful'): number =>
    q === 'good' ? 84 : q === 'careful' ? 38 : 60;

  const roadMonths: YearlyRoadMonthPoint[] = SHORT_MONTHS.map((_mon, idx) => {
    const mon = localizeMonthShortServer(idx, language);
    const monthKey = `${year}-${String(idx + 1).padStart(2, '0')}`;
    if (sharedTimelineByPillar.size > 0) {
      let weightedSum = 0;
      let totalWeight = 0;
      let goodCount = 0;
      let carefulCount = 0;
      let primaryQuality: 'good' | 'steady' | 'careful' | null = null;

      for (const pillar of BUILD_B_AREA_ORDER) {
        const pt = sharedTimelineByPillar.get(pillar)?.monthlyBreakdown?.[idx];
        if (!pt) continue;
        const w = pillar === primaryPillar ? 2 : 1;
        weightedSum += qualityToScore(pt.quality) * w;
        totalWeight += w;
        if (pt.quality === 'good') goodCount++;
        if (pt.quality === 'careful') carefulCount++;
        if (pillar === primaryPillar) primaryQuality = pt.quality;
      }

      const score = totalWeight > 0 ? Math.round(weightedSum / totalWeight) : 60;
      let status: WindowStatusKey;
      if (score >= 70 || (primaryQuality === 'good' && goodCount >= 2 && carefulCount === 0)) {
        status = 'good';
      } else if (score <= 50 || (primaryQuality === 'careful' && carefulCount >= 2 && goodCount === 0)) {
        status = 'careful';
      } else {
        status = 'prepare';
      }

      return {
        monthIndex: idx,
        monthKey,
        monthLabel: mon,
        score,
        status,
        statusLabel: localizedStatusLabel(status, language),
        isBestWindow: false,
      };
    }

    // Fallback only when no birth chart exists at all
    const score = 60;
    return {
      monthIndex: idx,
      monthKey,
      monthLabel: mon,
      score,
      status: 'prepare',
      statusLabel: localizedStatusLabel('prepare', language),
      isBestWindow: false,
    };
  });

  // Mark the highest-scoring month as best window (breaking ties toward primaryPillar's first good month)
  const primaryFirstGoodIdx =
    sharedTimelineByPillar
      .get(primaryPillar)
      ?.monthlyBreakdown?.findIndex((m) => m.quality === 'good') ?? -1;
  let bestIdx = primaryFirstGoodIdx >= 0 ? primaryFirstGoodIdx : 0;
  for (let i = 0; i < roadMonths.length; i++) {
    if (roadMonths[i].score > roadMonths[bestIdx].score) bestIdx = i;
  }
  roadMonths[bestIdx].isBestWindow = true;
  if (roadMonths[bestIdx].score >= 68) {
    roadMonths[bestIdx].status = 'good';
    roadMonths[bestIdx].statusLabel = localizedStatusLabel('good', language);
  }

  const bestMonthName = roadMonths[bestIdx].monthLabel;
  const bestWindowLine =
    language === 'hi'
      ? isMemberProfile
        ? `${subjectName} की सबसे अच्छी खिड़की ${bestMonthName} ${year} में खुलती है।`
        : `आपकी सबसे अच्छी खिड़की ${bestMonthName} ${year} में खुलती है।`
      : language === 'hinglish'
        ? isMemberProfile
          ? `${subjectName} ki sabse achhi khidki ${bestMonthName} ${year} mein khulti hai.`
          : `Aapki sabse achhi khidki ${bestMonthName} ${year} mein khulti hai.`
        : isMemberProfile
          ? `${subjectName}'s strongest window opens in ${bestMonthName} ${year}.`
          : `Your strongest window opens in ${bestMonthName} ${year}.`;

  const quarters: Array<[number, number, string, string]> = [
    [0, 2, localizeDateRangeString(`Jan – Mar ${year}`, language), 'Build foundations, review finances, and shortlist key career or relationship priorities.'],
    [3, 5, localizeDateRangeString(`Apr – Jun ${year}`, language), 'Act on conversations, job/business moves, and family commitments during good stretches.'],
    [6, 8, localizeDateRangeString(`Jul – Sep ${year}`, language), 'Consolidate gains, protect routine, and avoid rushed commitments during friction weeks.'],
    [9, 11, localizeDateRangeString(`Oct – Dec ${year}`, language), 'Close open loops, lock annual savings targets, and prepare for the next dasha shift.'],
  ];

  const kabKyaKarein: YearlyKabKyaRow[] = quarters.map(([s, e, rangeLabel, enAction], qIdx) => {
    const avg = (roadMonths[s].score + roadMonths[s + 1].score + roadMonths[e].score) / 3;
    const status: WindowStatusKey = avg >= 68 ? 'good' : avg <= 50 ? 'careful' : 'prepare';
    const hiActions = [
      'नींव मजबूत करें, पैसों की योजना देखें और मुख्य करियर/रिश्ते के लक्ष्य तय करें।',
      'अच्छे दिनों में अहम बातचीत, करियर कदम और पारिवारिक निर्णयों को आगे बढ़ाएँ।',
      'जो हासिल किया है उसे संभालें, दिनचर्या बचाएँ और दबाव में बड़े वादे टालें।',
      'अधूरे काम पूरे करें, बचत लॉक करें और अगले दशा बदलाव की तैयारी करें।',
    ];
    const hinglishActions = [
      'Neev pakki karein, cashflow review karein aur career ya rishte ki priority clear karein.',
      'Achhe hafton mein main talks, career steps ya family decisions aage badhayein.',
      'Gains consolidate karein, routine bachayein aur friction hafton mein jaldi faisle avoid karein.',
      'Pending kaam close karein, savings lock karein aur agle dasha shift ki taiyaari karein.',
    ];
    return {
      monthRange: rangeLabel,
      action:
        language === 'hi'
          ? hiActions[qIdx]
          : language === 'hinglish'
            ? hinglishActions[qIdx]
            : enAction,
      status,
      statusLabel: localizedStatusLabel(status, language),
      isPreviewFree: qIdx < 2,
    };
  });

  const AREA_REASON_SUFFIX: Record<PillarKey, Record<LanguageCode, string>> = {
    kama: {
      en: 'supports open conversations and steady relationship commitments.',
      hinglish: 'khuli baat aur rishte ke steady steps ko support karta hai.',
      hi: 'खुली बातचीत और रिश्ते के स्थिर कदमों का समर्थन करता है।',
    },
    dharma: {
      en: 'favours career visibility, applications, and clear work decisions.',
      hinglish: 'career growth, applications aur clear work decisions ke liye strong hai.',
      hi: 'करियर में आगे बढ़ने और स्पष्ट निर्णयों के लिए अनुकूल है।',
    },
    artha: {
      en: 'supports disciplined money decisions, savings, and income growth.',
      hinglish: 'soch-samajh kar money decisions, savings aur income growth ko support karta hai.',
      hi: 'संतुलित आर्थिक निर्णय, बचत और आय वृद्धि का समर्थन करता है।',
    },
    moksha: {
      en: 'supports family alignment, home stability, and domestic planning.',
      hinglish: 'ghar-parivaar ke talmel aur domestic planning ke liye helpful hai.',
      hi: 'पारिवारिक तालमेल और घर की स्थिरता के लिए सहायक है।',
    },
    swasthya: {
      en: 'supports steady energy, recovery habits, and consistent daily rhythm.',
      hinglish: 'steady energy, recovery routine aur daily rhythm ke liye achha hai.',
      hi: 'स्थिर ऊर्जा, सुधार और नियमित दिनचर्या का समर्थन करता है।',
    },
  };

  const bestMonthsFor = BUILD_B_AREA_ORDER.map((area) => {
    const areaTimeline = sharedTimelineByPillar.get(area) ?? null;
    if (!areaTimeline) {
      return {
        area,
        areaLabel: AREA_LABELS[area][language],
        months:
          language === 'hi'
            ? 'डेटा सीमित है'
            : language === 'hinglish'
              ? 'Clear stretch abhi nahi'
              : 'No clear standout yet',
        note:
          language === 'hi'
            ? 'सटीक महीने दिखाने के लिए जन्म विवरण आवश्यक हैं।'
            : language === 'hinglish'
              ? 'Exact mahine nikaalne ke liye birth chart data zaroori hai.'
              : 'Chart data is insufficient to call a single standout window for this area.',
      };
    }

    const bestWin =
      areaTimeline.goodWindows[0] ??
      areaTimeline.windows.find((w) => w.qualityLabel === 'Good') ??
      null;

    if (!bestWin) {
      const topMixed = areaTimeline.windows.find((w) => w.qualityLabel === 'Steady');
      const topMixedRange = topMixed ? localizeDateRangeString(topMixed.dateRange, language) : '';
      return {
        area,
        areaLabel: AREA_LABELS[area][language],
        months:
          language === 'hi'
            ? 'कोई एक प्रमुख अवधि नहीं'
            : language === 'hinglish'
              ? 'Koi ek standout stretch nahi'
              : 'No single standout window',
        note: topMixed
          ? language === 'hi'
            ? `${topMixedRange} सबसे संतुलित है। इस वर्ष ${AREA_LABELS[area].hi} में धीमी और स्थिर गति रखें।`
            : language === 'hinglish'
              ? `${topMixedRange} sabse balanced hai. Is saal ${AREA_LABELS[area].hinglish} mein steady pace rakhein.`
              : `No single high-peak stretch stands out; ${topMixedRange} is ${isMemberProfile ? `${subjectName}'s` : 'your'} steadiest period for ${AREA_LABELS[area].en.toLowerCase()}.`
          : language === 'hi'
            ? `इस वर्ष ${AREA_LABELS[area].hi} में कोई एक अलग शिखर अवधि नहीं दिखती। नियमित गति बनाए रखें।`
            : language === 'hinglish'
              ? `Is saal ${AREA_LABELS[area].hinglish} mein koi ek peak window alag nahi dikhti. Steady routine rakhein.`
              : `The chart does not show one standout peak stretch for ${AREA_LABELS[area].en.toLowerCase()} here. Keep a steady pace.`,
      };
    }

    const bestRangeLoc = localizeDateRangeString(bestWin.dateRange, language);
    const rawDriverPlain = bestWin.reason?.trim()
      ? bestWin.reason.trim().replace(/\.$/, '')
      : `${mahaLord}–${antarLord} transit alignment`;
    const driverPlain = rawDriverPlain
      ? rawDriverPlain.charAt(0).toUpperCase() + rawDriverPlain.slice(1)
      : rawDriverPlain;

    return {
      area,
      areaLabel: AREA_LABELS[area][language],
      months: bestRangeLoc,
      note:
        language === 'hi'
          ? `${bestRangeLoc} में ग्रह सहयोग मजबूत है। यह समय ${AREA_REASON_SUFFIX[area].hi}`
          : language === 'hinglish'
            ? `${bestRangeLoc} mein chart support strong hai. Yeh samay ${AREA_REASON_SUFFIX[area].hinglish}`
            : `${driverPlain}. It ${AREA_REASON_SUFFIX[area].en}`,
    };
  });

  // Depth Round C1: All 8 life areas with 2-sentence theme, best/careful months + 1-line chart reasons, 2 do's + 1 don't, 1 key date range
  const YEARLY_AREA_SPECS: Array<{
    areaKey: YearlyAreaKey;
    pillar: PillarKey;
    label: Record<LanguageCode, string>;
  }> = [
    {areaKey: 'career', pillar: 'dharma', label: {en: 'Career & Work', hinglish: 'Career & Work', hi: 'करियर और काम'}},
    {areaKey: 'money', pillar: 'artha', label: {en: 'Money & Savings', hinglish: 'Money & Savings', hi: 'पैसा और बचत'}},
    {areaKey: 'relationships', pillar: 'kama', label: {en: 'Relationships & Partnership', hinglish: 'Relationships & Partnership', hi: 'रिश्ते और साझेदारी'}},
    {areaKey: 'health', pillar: 'swasthya', label: {en: 'Health & Energy', hinglish: 'Health & Energy', hi: 'सेहत और ऊर्जा'}},
    {areaKey: 'family', pillar: 'moksha', label: {en: 'Family', hinglish: 'Family', hi: 'परिवार'}},
    {areaKey: 'home_property', pillar: 'moksha', label: {en: 'Home & Property', hinglish: 'Home & Property', hi: 'घर और संपत्ति'}},
    {areaKey: 'learning', pillar: 'dharma', label: {en: 'Learning & Skills', hinglish: 'Learning & Skills', hi: 'सीखना और कौशल'}},
    {areaKey: 'spiritual', pillar: 'moksha', label: {en: 'Inner Peace & Spiritual Growth', hinglish: 'Inner Peace & Spiritual', hi: 'आंतरिक शांति और साधना'}},
  ];

  const lowestRoadMonth = [...roadMonths].sort((a, b) => a.score - b.score)[0];
  const fallbackCarefulRange = `${lowestRoadMonth.monthLabel} ${year}`;
  const posEn = isMemberProfile ? `${subjectName}'s` : 'your';
  const posCapEn = isMemberProfile ? `${subjectName}'s` : 'Your';

  const buildAreaCopy = (
    areaKey: YearlyAreaKey,
    bestRange: string,
    carefulRange: string
  ): {
    theme: string;
    dos: [string, string];
    dont: string;
    keyDateNote: string;
  } => {
    const sadeNoteEn = sadeSati?.active
      ? ` With Sade Sati (${sadeSati.phase}) active, patient verification outperforms speed.`
      : ` With Moon in ${moonSign}, clear checkpoints keep momentum sustainable.`;
    const sadeNoteHinglish = sadeSati?.active
      ? ` Sade Sati (${sadeSati.phase}) active hone se jaldbazi ki jagah verified steps zyada kaam aayenge.`
      : ` ${moonSign} Moon ke saath written plan aur steady rhythm best result dete hain.`;
    const sadeNoteHi = sadeSati?.active
      ? ` साढ़े साती (${sadeSati.phase}) सक्रिय होने से जल्दबाज़ी की जगह धैर्य और जाँच अधिक लाभ देगी।`
      : ` ${moonSign} चंद्र राशि के साथ स्पष्ट योजना और नियमित गति बेहतर परिणाम देती है।`;

    if (language === 'hi') {
      switch (areaKey) {
        case 'career':
          return {
            theme: `${year} में ${mahaLord}–${antarLord} दशा काम में स्पष्ट भूमिका और ठोस परिणामों को प्राथमिकता देती है।${sadeNoteHi}`,
            dos: [
              `${bestRange} में मुख्य बातचीत, आवेदन या भूमिका विस्तार के कदम आगे बढ़ाएँ।`,
              'पूरे वर्ष अपने मुख्य काम और उपलब्धियों का लिखित रिकॉर्ड रखें।',
            ],
            dont: `${carefulRange} में बिना लिखित शर्तों के जल्दबाज़ी में बड़ा कार्य-बदलाव न करें।`,
            keyDateNote: 'करियर प्रस्ताव, समीक्षा या बड़े काम की बातचीत तय करने की मुख्य अवधि।',
          };
        case 'money':
          return {
            theme: `${mahaLord}–${antarLord} अवधि में नियमित बचत और सोचे-समझे वित्तीय निर्णय सबसे अधिक स्थिरता देते हैं।${sadeNoteHi}`,
            dos: [
              `${bestRange} में आय समीक्षा, बचत लक्ष्य या दीर्घकालिक योजना तय करें।`,
              'हर बड़े खर्च या निवेश से पहले तरल आपात निधि सुरक्षित रखें।',
            ],
            dont: `${carefulRange} में उच्च जोखिम वाले दाँव या दबाव में बड़ा कर्ज लेने से बचें।`,
            keyDateNote: 'वार्षिक बजट, बचत या महत्वपूर्ण वित्तीय समीक्षा के लिए प्रमुख समय।',
          };
        case 'relationships':
          return {
            theme: `${year} में ${mahaLord}–${antarLord} चक्र रिश्तों में शांत संवाद और भरोसेमंद उपस्थिति को महत्व देता है।${sadeNoteHi}`,
            dos: [
              `${bestRange} में महत्वपूर्ण पारिवारिक या रिश्ते की बातचीत खुलकर और शांत भाव से करें।`,
              'छोटी असहमतियों को टालने के बजाय समय पर सम्मानपूर्वक सुलझाएँ।',
            ],
            dont: `${carefulRange} में थकान या तनाव के बीच तीखी प्रतिक्रिया या बड़े अल्टीमेटम से बचें।`,
            keyDateNote: 'रिश्ते में स्पष्टता और साझा योजना बनाने के लिए सबसे शांत खिड़की।',
          };
        case 'health':
          return {
            theme: `${mahaLord}–${antarLord} दशा में नियमित नींद, हल्का भोजन और संतुलित दिनचर्या ऊर्जा बनाए रखने की कुंजी है।${sadeNoteHi}`,
            dos: [
              `${bestRange} में व्यायाम, नींद और स्वास्थ्य दिनचर्या को स्थायी रूप से मजबूत करें।`,
              'साल में कम से कम दो बार सामान्य स्वास्थ्य जाँच और थकान के संकेतों की समीक्षा करें।',
            ],
            dont: `${carefulRange} में लगातार देर रात जागना या काम का अत्यधिक बोझ न बढ़ाएँ।`,
            keyDateNote: 'रिकवरी और ऊर्जा दिनचर्या को स्थिर करने का सबसे सहायक समय।',
          };
        case 'family':
          return {
            theme: `${year} में पारिवारिक जिम्मेदारियों को मिल-बाँटकर और शांत संवाद से संभालने पर घर का माहौल संतुलित रहेगा।${sadeNoteHi}`,
            dos: [
              `${bestRange} में बड़े पारिवारिक निर्णयों या मिलन-योजनाओं पर सहमति बनाएँ।`,
              'माता-पिता या परिजनों के साथ नियमित, बिना जल्दबाज़ी के समय तय करें।',
            ],
            dont: `${carefulRange} में पुराने पारिवारिक मतभेदों को अचानक बहस में न बदलें।`,
            keyDateNote: 'पारिवारिक सहमति और साझा योजनाओं के लिए अनुकूल समय।',
          };
        case 'home_property':
          return {
            theme: `घर या संपत्ति से जुड़े कदम ${mahaLord}–${antarLord} दौर में कागज़ी स्पष्टता और धैर्यपूर्ण तुलना से सफल होते हैं।${sadeNoteHi}`,
            dos: [
              `${bestRange} में घर देखने, नवीनीकरण या किराया/संपत्ति चर्चा आगे बढ़ाएँ।`,
              'किसी भी समझौते से पहले दस्तावेज़, बजट और अतिरिक्त खर्च की दोहरी जाँच करें।',
            ],
            dont: `${carefulRange} में जल्दबाज़ी में टोकन राशि देने या बिना जाँच अनुबंध साइन करने से बचें।`,
            keyDateNote: 'संपत्ति तुलना या घर से जुड़े अंतिम निर्णय के लिए सबसे स्पष्ट अवधि।',
          };
        case 'learning':
          return {
            theme: `${year} नए कौशल, प्रमाणन या गहरे अध्ययन के लिए ${mahaLord}–${antarLord} की केंद्रित ऊर्जा का अच्छा उपयोग कर सकता है।${sadeNoteHi}`,
            dos: [
              `${bestRange} में मुख्य कोर्स, परीक्षा या कौशल उन्नयन का लक्ष्य पूरा करें।`,
              'हर सप्ताह सीखने के लिए 2–3 तय घंटे सुरक्षित रखें।',
            ],
            dont: `${carefulRange} में एक साथ बहुत सारे अधूरे विषय शुरू करके ध्यान न भटकाएँ।`,
            keyDateNote: 'परीक्षा, सर्टिफिकेशन या नया कौशल लागू करने का प्रमुख समय।',
          };
        case 'spiritual':
          return {
            theme: `${mahaLord}–${antarLord} चक्र में रोज़ के छोटे शांत अभ्यास मानसिक स्पष्टता और भीतर का संतुलन गहरा करते हैं।${sadeNoteHi}`,
            dos: [
              `${bestRange} में ध्यान, जर्नलिंग या शांत सुबह की दिनचर्या को नियमित करें।`,
              'महीने में एक शांत दिन आत्म-समीक्षा और प्राथमिकताओं को सरल करने के लिए रखें।',
            ],
            dont: `${carefulRange} में बाहरी शोर और लगातार तुलना में अपनी मानसिक शांति न खोएँ।`,
            keyDateNote: 'आत्म-समीक्षा और शांत मानसिक रीसेट के लिए सबसे गहरा समय।',
          };
      }
    }

    if (language === 'hinglish') {
      switch (areaKey) {
        case 'career':
          return {
            theme: `${year} mein ${mahaLord}–${antarLord} dasha kaam mein saaf role aur measurable delivery ko reward karti hai.${sadeNoteHinglish}`,
            dos: [
              `${bestRange} mein key career conversations, interviews ya role expansion aage badhayein.`,
              'Saal bhar apne top outcomes aur skills ka crisp written record maintain rakhein.',
            ],
            dont: `${carefulRange} mein bina written terms ya emotional pressure mein career jump na karein.`,
            keyDateNote: 'Career pitch, role upgrade ya important work discussion ke liye best window.',
          };
        case 'money':
          return {
            theme: `${mahaLord}–${antarLord} period disciplined cashflow, steady savings aur calm financial planning ko support karta hai.${sadeNoteHinglish}`,
            dos: [
              `${bestRange} mein salary/income review, savings target ya structured investment plan lock karein.`,
              'Bade kharch se pehle 6-month emergency buffer aur written budget verify karein.',
            ],
            dont: `${carefulRange} mein speculative bets ya FOMO mein bada financial commitment na lein.`,
            keyDateNote: 'Annual savings plan aur key financial review ke liye cleanest stretch.',
          };
        case 'relationships':
          return {
            theme: `${year} mein ${mahaLord}–${antarLord} cycle rishte mein honest baat aur consistent presence se trust gehra karti hai.${sadeNoteHinglish}`,
            dos: [
              `${bestRange} mein pending relationship ya future plans par shaant aur khuli baat karein.`,
              'Chhote misunderstandings ko accumulate hone se pehle respectful check-in se clear karein.',
            ],
            dont: `${carefulRange} mein fatigue ya stress ke beech reactive argument ya ultimatum avoid karein.`,
            keyDateNote: 'Dil se aur clear baat karke alignment banane ki sabse shaant window.',
          };
        case 'health':
          return {
            theme: `${mahaLord}–${antarLord} daur mein regular neend, light pacing aur consistent habits stamina sabse achha bachati hain.${sadeNoteHinglish}`,
            dos: [
              `${bestRange} mein sustainable sleep, walk aur meal rhythm lock karein.`,
              'Regular basic check-ups rakhein aur lagatar thakaan ko ignore na karein.',
            ],
            dont: `${carefulRange} mein late nights, over-scheduling ya meals skip karne se bachein.`,
            keyDateNote: 'Recovery routine aur daily energy ko steady karne ka sabse supportive stretch.',
          };
        case 'family':
          return {
            theme: `${year} mein parivaar ke decisions mein shared planning aur calm listening se ghar ka mahaul balanced rahega.${sadeNoteHinglish}`,
            dos: [
              `${bestRange} mein family plans, elders ki care ya ghar ke main decisions par consensus banayein.`,
              'Family members ke saath har hafte ek unhurried check-in time rakhein.',
            ],
            dont: `${carefulRange} mein purane family disagreements ko tez behas mein na badlein.`,
            keyDateNote: 'Parivaar ke saath important conversations aur harmony ke liye achha samay.',
          };
        case 'home_property':
          return {
            theme: `Ghar ya property steps ${mahaLord}–${antarLord} period mein thorough paperwork aur patient comparison ke saath safest rehte hain.${sadeNoteHinglish}`,
            dos: [
              `${bestRange} mein shortlisting, site visits, renovation ya lease talks aage badhayein.`,
              'Har agreement se pehle legal documents, hidden costs aur budget buffer double-check karein.',
            ],
            dont: `${carefulRange} mein hurry mein token amount dena ya bina verification deal sign karna avoid karein.`,
            keyDateNote: 'Property shortlisting ya home decision finalize karne ki cleanest window.',
          };
        case 'learning':
          return {
            theme: `${year} mein focused upskilling, exams ya ek deep skill build karna ${mahaLord}–${antarLord} timing ka best use hai.${sadeNoteHinglish}`,
            dos: [
              `${bestRange} mein target certification, exam ya high-leverage skill sprint complete karein.`,
              'Har hafte 2–3 distraction-free hours sirf learning aur practice ke liye block karein.',
            ],
            dont: `${carefulRange} mein ek saath 4–5 courses shuru karke focus scatter na karein.`,
            keyDateNote: 'Course completion, exam ya naya skill apply karne ka sabse sharp samay.',
          };
        case 'spiritual':
          return {
            theme: `${mahaLord}–${antarLord} cycle mein roz ke 10-minute quiet habits shaanti aur inner steadiness badhate hain.${sadeNoteHinglish}`,
            dos: [
              `${bestRange} mein morning breathwork, prayer ya reflection journal ko daily habit banayein.`,
              'Mahine mein ek shaant ghanta noise se door reh kar priorities simplify karein.',
            ],
            dont: `${carefulRange} mein constant comparison aur overthinking mein apni peace drain na karein.`,
            keyDateNote: 'Inner reset aur shaant reflection ke liye sabse calm mahine.',
          };
      }
    }

    // English
    switch (areaKey) {
      case 'career':
        return {
          theme: `In ${year}, ${posEn} ${mahaLord}–${antarLord} period rewards visible execution, sharper role positioning, and deliberate career moves.${sadeNoteEn}`,
          dos: [
            `Use ${bestRange} for high-priority role discussions, applications, or scope expansion.`,
            'Keep a concise written log of measurable outcomes ready before major review conversations.',
          ],
          dont: `Avoid reactive resignations or verbal-only role commitments during ${carefulRange}.`,
          keyDateNote: 'Primary window to advance interviews, role upgrades, or key work commitments.',
        };
      case 'money':
        return {
          theme: `${posCapEn} ${mahaLord}–${antarLord} backdrop favours steady cashflow discipline, structured saving, and verified commitments over quick bets.${sadeNoteEn}`,
          dos: [
            `Schedule major savings allocation, fee reviews, or income negotiations around ${bestRange}.`,
            'Protect a liquid buffer before taking on recurring financial obligations.',
          ],
          dont: `Avoid speculative outlays, rushed lending, or unreviewed contracts during ${carefulRange}.`,
          keyDateNote: 'Cleanest stretch for financial reviews, savings locks, and income planning.',
        };
      case 'relationships':
        return {
          theme: `Across ${year}, ${posEn} ${mahaLord}–${antarLord} cycle deepens trust through honest pacing and consistent follow-through rather than dramatic gestures.${sadeNoteEn}`,
          dos: [
            `Hold important commitment or alignment talks during ${bestRange} when emotional tone is calmer.`,
            'Address small misunderstandings early with direct, unhurried listening.',
          ],
          dont: `Avoid heated ultimatums or big relationship decisions while stressed during ${carefulRange}.`,
          keyDateNote: 'Calmest window for honest relationship conversations and shared planning.',
        };
      case 'health':
        return {
          theme: `Under ${mahaLord}–${antarLord}, sustainable energy comes from predictable sleep, balanced workload, and early attention to fatigue signals.${sadeNoteEn}`,
          dos: [
            `Anchor a steady sleep, movement, and recovery rhythm during ${bestRange}.`,
            'Schedule routine preventive check-ups early rather than pushing through persistent tiredness.',
          ],
          dont: `Avoid stacking late nights, skipped meals, and peak workload during ${carefulRange}.`,
          keyDateNote: 'Most supportive stretch to rebuild stamina and lock healthy daily habits.',
        };
      case 'family':
        return {
          theme: `In ${year}, home harmony responds best to shared expectations and calm communication across generations under ${mahaLord}–${antarLord}.${sadeNoteEn}`,
          dos: [
            `Coordinate important family gatherings or shared responsibilities during ${bestRange}.`,
            'Keep regular, low-pressure check-ins with parents and close relatives.',
          ],
          dont: `Avoid reopening old family grievances during tense weeks in ${carefulRange}.`,
          keyDateNote: 'Best stretch for family alignment and collaborative household decisions.',
        };
      case 'home_property':
        return {
          theme: `Property, relocation, and home-upgrade decisions work best in ${year} when paced around thorough due diligence under ${mahaLord}–${antarLord}.${sadeNoteEn}`,
          dos: [
            `Advance shortlisting, site visits, lease reviews, or renovation milestones in ${bestRange}.`,
            'Verify title paperwork, total landed cost, and timeline buffers in writing.',
          ],
          dont: `Avoid rushing token payments or unverified property agreements during ${carefulRange}.`,
          keyDateNote: 'Cleanest window to compare options and finalise home or property terms.',
        };
      case 'learning':
        return {
          theme: `${posCapEn} ${mahaLord}–${antarLord} period supports focused skill compounding, certifications, and applying one high-value capability deeply.${sadeNoteEn}`,
          dos: [
            `Complete key courses, exams, or portfolio projects during ${bestRange}.`,
            'Protect 2–3 distraction-free hours every week for deliberate study and practice.',
          ],
          dont: `Avoid spreading attention across too many unfinished courses during ${carefulRange}.`,
          keyDateNote: 'Sharpest stretch for exams, upskilling sprints, and showcasing new skills.',
        };
      case 'spiritual':
        return {
          theme: `Inner steadiness in ${year} grows through small, repeatable quiet practices that keep ${posEn} ${moonSign} Moon grounded through busy stretches.${sadeNoteEn}`,
          dos: [
            `Build a consistent 10-minute morning quiet practice (breathwork, prayer, or journaling) during ${bestRange}.`,
            'Take one uncluttered hour each month to review priorities and release mental clutter.',
          ],
          dont: `Avoid over-scheduling away quiet downtime or chasing quick fixes during ${carefulRange}.`,
          keyDateNote: 'Most settled window for quiet reflection and resetting daily routines.',
        };
    }
  };

  const areaBreakdowns: YearlyAreaBreakdown[] = YEARLY_AREA_SPECS.map((spec) => {
    const timeline = sharedTimelineByPillar.get(spec.pillar) ?? null;
    const bestWin =
      timeline?.goodWindows?.[0] ??
      timeline?.windows.find((w) => w.qualityLabel === 'Good') ??
      timeline?.windows.find((w) => w.qualityLabel === 'Steady') ??
      null;
    const carefulWin =
      timeline?.carefulWindows?.[0] ??
      timeline?.windows.find((w) => w.qualityLabel === 'Careful') ??
      timeline?.windows[timeline.windows.length - 1] ??
      null;

    const bestRange = localizeDateRangeString(bestWin?.dateRange || `${bestMonthName} ${year}`, language);
    const carefulRange = localizeDateRangeString(carefulWin?.dateRange || fallbackCarefulRange, language);

    const bestMonthsReason =
      language === 'hi'
        ? `${mahaLord}–${antarLord} दशा और ${moonSign} चंद्र के सहयोग से ${bestRange} में स्पष्ट गति मिलती है।`
        : language === 'hinglish'
          ? `${mahaLord}–${antarLord} period aur ${moonSign} Moon ke support se ${bestRange} mein traction smooth rehti hai.`
          : bestWin?.reason?.trim()
            ? `${bestWin.reason.trim().replace(/\.$/, '')} within ${posEn} ${mahaLord}–${antarLord} cycle.`
            : `${mahaLord}–${antarLord} timing aligns cleanly with ${posEn} ${moonSign} Moon for steady progress.`;

    const carefulMonthsReason =
      language === 'hi'
        ? `${carefulRange} में गोचर का दबाव${sadeSati?.active ? ' और साढ़े साती' : ''} धीमी और सचेत गति मांगता है।`
        : language === 'hinglish'
          ? `${carefulRange} mein transit friction${sadeSati?.active ? ' aur Sade Sati' : ''} ki wajah se patience aur double-check zaroori hai.`
          : carefulWin?.reason?.trim()
            ? `${carefulWin.reason.trim().replace(/\.$/, '')}${sadeSati?.active ? ` alongside Sade Sati (${sadeSati.phase})` : ''}.`
            : `Transit friction against ${posEn} ${moonSign} Moon${sadeSati?.active ? ` and Sade Sati (${sadeSati.phase})` : ''} favours slower, verified decisions.`;

    const copy = buildAreaCopy(spec.areaKey, bestRange, carefulRange);

    return {
      areaKey: spec.areaKey,
      pillar: spec.pillar,
      areaLabel: spec.label[language],
      theme: copy.theme,
      bestMonths: bestRange,
      bestMonthsReason,
      carefulMonths: carefulRange,
      carefulMonthsReason,
      dos: copy.dos,
      dont: copy.dont,
      keyDateRange: bestRange,
      keyDateNote: copy.keyDateNote,
    };
  });

  // Depth Round C2: 12 month-by-month entries (focus, opportunity, caution)
  const MONTH_THEMES_EN: Array<{focus: string; opportunity: string; caution: string}> = [
    {
      focus: 'Set annual priorities and clear lingering carry-over tasks before accelerating.',
      opportunity: 'Tightening budgets, goals, and key calendars sets a calm baseline for Q1.',
      caution: 'Avoid over-committing to new obligations before existing loops are closed.',
    },
    {
      focus: 'Build visible momentum on one primary work or personal milestone.',
      opportunity: 'Focused outreach and well-prepared conversations gain cleaner traction.',
      caution: 'Keep written notes on timelines so small assumptions do not compound.',
    },
    {
      focus: 'Review Q1 progress and align financial and career checkpoints.',
      opportunity: 'Practical adjustments made now make spring execution smoother.',
      caution: 'Do not rush decisions simply to beat quarter-end noise.',
    },
    {
      focus: 'Step into active conversations around growth, role scope, or shared plans.',
      opportunity: 'Constructive dialogue with mentors, partners, or stakeholders flows more smoothly.',
      caution: 'Double-check fine print and workload capacity before saying yes.',
    },
    {
      focus: 'Execute on shortlisted priorities and lock concrete deliverables.',
      opportunity: 'Consistent follow-through converts earlier preparation into tangible results.',
      caution: 'Protect sleep and evening recovery so peak activity does not create burnout.',
    },
    {
      focus: 'Mid-year consolidation across money, home routines, and relationships.',
      opportunity: 'Rebalancing budgets and household expectations restores calm quickly.',
      caution: 'Avoid reacting sharply to temporary delays or mixed feedback.',
    },
    {
      focus: 'Shift from expansion to quality control and routine stability.',
      opportunity: 'Refining existing projects and skills creates durable leverage for H2.',
      caution: 'Skip speculative spending and keep major negotiations measured.',
    },
    {
      focus: 'Strengthen health habits, family rhythm, and behind-the-scenes groundwork.',
      opportunity: 'Quiet skill-building and relationship care pay quiet dividends now.',
      caution: 'Avoid letting fatigue drive impulsive career or personal choices.',
    },
    {
      focus: 'Prepare for late-year transitions and re-check priority timelines.',
      opportunity: 'Organising paperwork, savings, and project milestones puts you ahead of the curve.',
      caution: 'Do not juggle too many side commitments at once.',
    },
    {
      focus: 'Act on Q4 decisions and close priority conversations cleanly.',
      opportunity: 'Clear framing and verified numbers help key talks move forward.',
      caution: 'Keep festive or seasonal spending aligned with your annual savings floor.',
    },
    {
      focus: 'Lock in annual gains across career, savings, and key relationships.',
      opportunity: 'Follow-ups on earlier introductions or plans bear steadier fruit.',
      caution: 'Avoid rushing end-of-year agreements without proper review.',
    },
    {
      focus: 'Close open loops, reflect on lessons, and set up the next cycle calmly.',
      opportunity: 'Honest year-end review narrows down the 2 or 3 themes worth carrying forward.',
      caution: 'Leave buffer time for rest rather than crowding the final two weeks.',
    },
  ];

  const MONTH_THEMES_HINGLISH: Array<{focus: string; opportunity: string; caution: string}> = [
    {
      focus: 'Saal ki top 3 priorities set karein aur pending kaam clean karein.',
      opportunity: 'Saaf budget aur calendar se Q1 ki shuruaat shaant aur strong hoti hai.',
      caution: 'Purane kaam close kiye bina naye heavy commitments na lein.',
    },
    {
      focus: 'Ek main career ya personal milestone par visible progress banayein.',
      opportunity: 'Prepared conversations aur structured outreach ko achha response milta hai.',
      caution: 'Timelines aur expectations written mein rakhein taaki confusion na ho.',
    },
    {
      focus: 'Q1 ka review karein aur paisa-kaam dono ka balance check karein.',
      opportunity: 'Ab kiye gaye practical tweaks agle mahinon ko kaafi smooth banate hain.',
      caution: 'Quarter-end pressure mein jaldbazi ka faisla na lein.',
    },
    {
      focus: 'Growth, role scope ya shared plans par active baat aage badhayein.',
      opportunity: 'Partner, family ya senior stakeholders ke saath dialogue zyada clear rehta hai.',
      caution: 'Haan bolne se pehle terms aur apni energy capacity verify karein.',
    },
    {
      focus: 'Shortlisted priorities par execution aur concrete delivery par dhyaan dein.',
      opportunity: 'Lagatar follow-through pichli taiyaari ko solid results mein badalta hai.',
      caution: 'Busy hafton mein neend aur evening recovery compromise na karein.',
    },
    {
      focus: 'Mid-year consolidation: cashflow, ghar ki routine aur rishton ko rebalance karein.',
      opportunity: 'Chhote course corrections se saal ke doosre hisse mein stress kam hota hai.',
      caution: 'Temporary delays par tez ya emotional reaction avoid karein.',
    },
    {
      focus: 'Expansion se zyada quality control aur steady routine par focus rakhein.',
      opportunity: 'Current projects aur skills ko sharpen karne se lamba fayda milta hai.',
      caution: 'Speculative kharch aur rushed negotiations se door rahein.',
    },
    {
      focus: 'Health habits, family rhythm aur quiet groundwork majboot karein.',
      opportunity: 'Focused learning aur ghar ke saath calm time andar se balance deta hai.',
      caution: 'Thakaan ke beech bade career ya personal calls na lein.',
    },
    {
      focus: 'Late-year transitions ke liye paperwork, budget aur timelines ready rakhein.',
      opportunity: 'Pehle se planning rakhne se Q4 ke shifts bina friction ke nikalte hain.',
      caution: 'Ek saath bahut saare side tasks lekar focus na bhatkayein.',
    },
    {
      focus: 'Q4 ke main decisions aur zaroori conversations ko clean direction dein.',
      opportunity: 'Clear facts aur shaant framing se pending baatein aage badhti hain.',
      caution: 'Festive ya seasonal spending mein apna savings target dhyan mein rakhein.',
    },
    {
      focus: 'Saal bhar ke gains ko career, savings aur rishton mein lock karein.',
      opportunity: 'Pehle ke contacts aur plans par follow-up se steady progress milti hai.',
      caution: 'Year-end rush mein bina review koi agreement final na karein.',
    },
    {
      focus: 'Open loops band karein, saal ka review lein aur agle cycle ki shaant taiyaari karein.',
      opportunity: 'Honest reflection agle saal ki 2–3 asli priorities saaf kar deta hai.',
      caution: 'Aakhiri hafton ko over-pack na karein. Rest ke liye buffer rakhein.',
    },
  ];

  const MONTH_THEMES_HI: Array<{focus: string; opportunity: string; caution: string}> = [
    {
      focus: 'वर्ष की मुख्य प्राथमिकताएँ तय करें और पिछले अधूरे काम व्यवस्थित करें।',
      opportunity: 'बजट और समय-सारिणी स्पष्ट करने से पहली तिमाही संतुलित बनती है।',
      caution: 'पुराने काम निपटाए बिना नए भारी दायित्व न जोड़ें।',
    },
    {
      focus: 'एक मुख्य कार्य या निजी लक्ष्य पर ठोस प्रगति बनाएँ।',
      opportunity: 'तैयारी के साथ की गई बातचीत और प्रयास को बेहतर प्रतिक्रिया मिलती है।',
      caution: 'समय-सीमा और शर्तों को लिखित रूप में स्पष्ट रखें।',
    },
    {
      focus: 'पहली तिमाही की समीक्षा करें और काम व बचत का संतुलन जाँचें।',
      opportunity: 'अभी किए गए व्यावहारिक सुधार आगे के महीनों को सहज बनाते हैं।',
      caution: 'जल्दबाज़ी या दबाव में बड़ा निर्णय लेने से बचें।',
    },
    {
      focus: 'विकास, भूमिका विस्तार या साझा योजनाओं पर शांत संवाद आगे बढ़ाएँ।',
      opportunity: 'परिजनों या वरिष्ठों के साथ स्पष्ट बातचीत सकारात्मक दिशा देती है।',
      caution: 'हाँ कहने से पहले शर्तें और अपनी समय-क्षमता जाँच लें।',
    },
    {
      focus: 'चुनी हुई प्राथमिकताओं को ठोस परिणाम में बदलने पर ध्यान दें।',
      opportunity: 'निरंतर प्रयास पिछली तैयारी को स्पष्ट उपलब्धि में बदलता है।',
      caution: 'व्यस्तता में नींद और शाम के विश्राम की अनदेखी न करें।',
    },
    {
      focus: 'मध्य-वर्ष समीक्षा: बजट, पारिवारिक दिनचर्या और रिश्तों को संतुलित करें।',
      opportunity: 'समय पर छोटे सुधार वर्ष के दूसरे हिस्से को हल्का बनाते हैं।',
      caution: 'अस्थायी देरी पर तीखी प्रतिक्रिया देने से बचें।',
    },
    {
      focus: 'विस्तार के बजाय गुणवत्ता और नियमित दिनचर्या को मजबूत रखें।',
      opportunity: 'मौजूदा कौशल और काम को निखारने से स्थायी लाभ मिलता है।',
      caution: 'अनावश्यक जोखिम वाले खर्च और जल्दबाज़ी के समझौते टालें।',
    },
    {
      focus: 'सेहत की आदतें, पारिवारिक तालमेल और शांत तैयारी पर जोर दें।',
      opportunity: 'एकाग्र अध्ययन और शांत पारिवारिक समय मानसिक बल बढ़ाता है।',
      caution: 'थकान के बीच करियर या निजी जीवन के बड़े फैसले न लें।',
    },
    {
      focus: 'वर्ष के अंतिम चरण के लिए कागज़ात, बचत और योजना तैयार रखें।',
      opportunity: 'अग्रिम तैयारी से आगे के बदलाव सहजता से संभलते हैं।',
      caution: 'एक साथ बहुत से काम शुरू करके ध्यान न बिखेरें।',
    },
    {
      focus: 'चौथी तिमाही के मुख्य निर्णयों और बातचीत को स्पष्ट दिशा दें।',
      opportunity: 'सटीक तथ्यों और शांत प्रस्तुति से अटके विषय आगे बढ़ते हैं।',
      caution: 'त्योहारी या मौसमी खर्च में अपनी बचत सीमा सुरक्षित रखें।',
    },
    {
      focus: 'करियर, बचत और रिश्तों में वर्ष की उपलब्धियों को स्थिर करें।',
      opportunity: 'पहले की योजनाओं और संपर्कों पर फॉलो-अप से अच्छा परिणाम मिलता है।',
      caution: 'वर्षांत की जल्दी में बिना जाँच कोई अनुबंध तय न करें।',
    },
    {
      focus: 'अधूरे काम समेटें, वर्ष की सीख दर्ज करें और अगले चक्र की शांत तैयारी करें।',
      opportunity: 'शांत आत्म-समीक्षा अगले वर्ष की मुख्य दिशा स्पष्ट कर देती है।',
      caution: 'अंतिम दो हफ्तों को अत्यधिक व्यस्त न बनाएँ। विश्राम के लिए समय रखें।',
    },
  ];

  const monthByMonth: YearlyMonthEntry[] = roadMonths.map((pt, idx) => {
    const base =
      language === 'hi'
        ? MONTH_THEMES_HI[idx]
        : language === 'hinglish'
          ? MONTH_THEMES_HINGLISH[idx]
          : MONTH_THEMES_EN[idx];

    // Cross-check every area's status (and listed carefulMonths/bestMonths) for THIS exact calendar month
    const carefulAreaLabels: string[] = [];
    const supportiveAreaLabels: string[] = [];
    for (const area of areaBreakdowns) {
      const mPt = sharedTimelineByPillar.get(area.pillar)?.monthlyBreakdown?.[idx];
      const listedCareful = expandDateRangeToMonthKeys(area.carefulMonths).includes(pt.monthKey);
      const listedBest = expandDateRangeToMonthKeys(area.bestMonths).includes(pt.monthKey);
      if ((mPt?.quality === 'careful' || listedCareful) && !carefulAreaLabels.includes(area.areaLabel)) {
        carefulAreaLabels.push(area.areaLabel);
      } else if ((mPt?.quality === 'good' || listedBest) && !supportiveAreaLabels.includes(area.areaLabel)) {
        supportiveAreaLabels.push(area.areaLabel);
      }
    }

    const statusBoostFocus =
      pt.isBestWindow
        ? language === 'hi'
          ? ` (${year} का सबसे अनुकूल महीना: मुख्य कदम आगे बढ़ाएँ।)`
          : language === 'hinglish'
            ? ` (${year} ka sabse achha mahina: top priority move karein.)`
            : ` (Best month of ${year}: advance your top priority.)`
        : pt.status === 'careful'
          ? language === 'hi'
            ? ' (धीमी और सचेत गति रखें।)'
            : language === 'hinglish'
              ? ' (Slow aur verified pace rakhein.)'
              : ' (Keep pace deliberate and double-check details.)'
          : '';

    const supportivePrefix =
      supportiveAreaLabels.length > 0
        ? language === 'hi'
          ? `अनुकूल क्षेत्र: ${supportiveAreaLabels.join(', ')}। `
          : language === 'hinglish'
            ? `${supportiveAreaLabels.join(', ')} ke liye achha samay: `
            : `Good for ${supportiveAreaLabels.join(', ')}: `
        : '';

    const carefulNote =
      carefulAreaLabels.length > 0
        ? language === 'hi'
          ? `सावधानी क्षेत्र: ${carefulAreaLabels.join(', ')}। `
          : language === 'hinglish'
            ? `${carefulAreaLabels.join(', ')} mein sambhal kar: `
            : `Be careful with ${carefulAreaLabels.join(', ')}: `
        : '';

    return {
      monthIndex: idx,
      monthKey: pt.monthKey,
      monthLabel: `${pt.monthLabel} ${year}`,
      status: pt.status,
      statusLabel: pt.statusLabel,
      focus: `${base.focus}${statusBoostFocus}`,
      opportunity: `${supportivePrefix}${base.opportunity}`,
      caution: `${carefulNote}${base.caution}`,
    };
  });

  // Depth Round C3 + Follow-Up 3: Dasha & REAL Computed Transit section in plain language
  // Never mix natal placements into a "transit" claim; every transit line comes strictly from
  // computed sidereal ephemeris (chart.transits.planets or computeTransits24Months for target year).
  const changesDuringYear: YearlyDashaTransitChange[] = [];
  const antarEndYear = currentAntar?.endDate ? Number.parseInt(currentAntar.endDate.slice(0, 4), 10) : year;
  const antarEndMs = currentAntar?.endDate ? Date.parse(currentAntar.endDate) : Number.NaN;
  const mahaEndMs = currentMaha?.endDate ? Date.parse(currentMaha.endDate) : Number.NaN;
  const isMahadashaTransition = Boolean(
    nextMaha &&
      Number.isFinite(antarEndMs) &&
      Number.isFinite(mahaEndMs) &&
      Math.abs(antarEndMs - mahaEndMs) <= 35 * 24 * 60 * 60 * 1000
  );
  const transitionTimingPlain = isMahadashaTransition
    ? localizeDateRangeString(formatPlainMonthYear(nextMaha?.startDate) || mahaEndPlain, language)
    : antarEndPlain;
  const throughYearLabel =
    language === 'hi'
      ? `पूरे ${year} में`
      : language === 'hinglish'
        ? `Poore ${year} mein`
        : `Through ${year}`;

  if (isMahadashaTransition && nextMaha) {
    changesDuringYear.push({
      title:
        language === 'hi'
          ? `${mahaLord} → ${nextMahaLord} महादशा की शुरुआत`
          : language === 'hinglish'
            ? `${mahaLord} se ${nextMahaLord} Mahadasha ki shuruaat`
            : `${mahaLord} to ${nextMahaLord} Mahadasha begins`,
      timing: transitionTimingPlain,
      plainNote:
        language === 'hi'
          ? `${transitionTimingPlain} के आसपास ${mahaLord} महादशा पूरी होकर नई दीर्घकालिक ${nextMahaLord} महादशा शुरू हो रही है। पुराने अध्याय समेटकर नई दिशा तय करने का बड़ा मोड़ है।`
          : language === 'hinglish'
            ? `${transitionTimingPlain} ke aas-paas ${mahaLord} Mahadasha close hokar nayi long-term ${nextMahaLord} Mahadasha shuru ho rahi hai. Purane chapters close karke nayi direction set karne ka bada pivot hai.`
            : `Around ${transitionTimingPlain}, ${posEn} ${mahaLord} Mahadasha hands over to a new multi-year ${nextMahaLord} Mahadasha. Simplifying priorities ahead of time makes the handover smooth.`,
    });
  } else {
    changesDuringYear.push({
      title:
        language === 'hi'
          ? `${mahaLord}–${antarLord} अंतरदशा बदलाव`
          : language === 'hinglish'
            ? `${mahaLord}–${antarLord} Antardasha shift`
            : `${mahaLord}–${antarLord} sub-period shift`,
      timing: antarEndPlain,
      plainNote:
        language === 'hi'
          ? antarEndYear === year
            ? `${antarEndPlain} के आसपास वर्तमान अंतरदशा पूरी होकर नया उप-चक्र शुरू होता है। बड़े काम इससे पहले या इसके तुरंत बाद व्यवस्थित करना बेहतर रहेगा।`
            : `वर्तमान ${mahaLord}–${antarLord} उप-दशा ${antarEndPlain} तक निरंतर लय देती है, जिससे ${year} में लंबी योजनाओं को स्थिर आधार मिलता है।`
          : language === 'hinglish'
            ? antarEndYear === year
              ? `${antarEndPlain} ke aas-paas current Antardasha shift hoti hai. Groundwork pehle complete rakhne se transition smooth rahega.`
              : `Current ${mahaLord}–${antarLord} sub-period ${antarEndPlain} tak steady chalti hai, jisse ${year} mein long-term plans ko continuity milti hai.`
            : antarEndYear === year
              ? `Around ${antarEndPlain}, the active ${antarLord} sub-period hands over. Wrapping groundwork ahead of this pivot keeps decisions smooth.`
              : `The ${mahaLord}–${antarLord} sub-period stays active through ${antarEndPlain}, giving ${year} steady continuity for longer plans.`,
    });
  }

  if (nextMaha && !isMahadashaTransition) {
    const nextMahaStartPlain = localizeDateRangeString(
      formatPlainMonthYear(nextMaha.startDate) || mahaEndPlain,
      language
    );
    const nextMahaYear = Number.parseInt(nextMaha.startDate.slice(0, 4), 10);
    if (nextMahaYear === year || nextMahaYear === year + 1) {
      changesDuringYear.push({
        title:
          language === 'hi'
            ? `${nextMahaLord} महादशा की ओर संक्रमण`
            : language === 'hinglish'
              ? `${nextMahaLord} Mahadasha ki taraf transition`
              : `Approaching ${nextMahaLord} Mahadasha`,
        timing: nextMahaStartPlain,
        plainNote:
          language === 'hi'
            ? `${nextMahaStartPlain} से ${nextMahaLord} महादशा का नया दीर्घकालिक अध्याय शुरू हो रहा है। ${year} उसके लिए नींव रखने का समय है।`
            : language === 'hinglish'
              ? `${nextMahaStartPlain} se ${nextMahaLord} Mahadasha ka naya long-term chapter start ho raha hai. ${year} uski foundation set karne ka saal hai.`
              : `A new multi-year ${nextMahaLord} chapter begins around ${nextMahaStartPlain}, making ${year} a good bridge to simplify priorities.`,
      });
    }
  }

  const ordinalHouse = (h: number): string => {
    if (h === 1) return '1st';
    if (h === 2) return '2nd';
    if (h === 3) return '3rd';
    return `${h}th`;
  };

  if (target.chart) {
    const exactTime = target.chart.input?.timeConfidence === 'exact';
    const yearStartIso = `${year}-01-01`;
    const yearEndIso = `${year}-12-31`;
    const existingTransits = target.chart.transits;
    const transitData =
      existingTransits &&
      existingTransits.windowStart <= yearStartIso &&
      existingTransits.windowEnd >= yearEndIso
        ? existingTransits
        : computeTransits24Months(
            new Date(Date.UTC(year, 0, 1, 0, 0, 0)),
            target.chart.ascendant.signIndex,
            exactTime ? 'high' : 'low'
          );

    const satTransit = transitData.planets.find((p) => p.planet === 'Saturn') ?? null;
    const jupTransit = transitData.planets.find((p) => p.planet === 'Jupiter') ?? null;

    if (sadeSati?.active && satTransit) {
      const satHouseFromMoon = ((satTransit.currentSignIndex - moonIdx + 12) % 12) + 1;
      const satCurrSignLoc = localizeSignNameServer(satTransit.currentSign, language);
      changesDuringYear.push({
        title:
          language === 'hi'
            ? `शनि गोचर (${satCurrSignLoc}): साढ़े साती (${sadeSati.phase})`
            : language === 'hinglish'
              ? `Saturn transit ${satCurrSignLoc} mein: Sade Sati (${sadeSati.phase})`
              : `Saturn transit in ${satCurrSignLoc}: Sade Sati (${sadeSati.phase})`,
        timing: throughYearLabel,
        plainNote:
          language === 'hi'
            ? `शनि ${satCurrSignLoc} राशि में (${moonSign} चंद्र से ${satHouseFromMoon}वें भाव में) गोचर कर रहा है। अनुशासन, धैर्य और व्यावहारिक योजना से स्थायी प्रगति मिलती है।`
            : language === 'hinglish'
              ? `Saturn ${satCurrSignLoc} mein (${moonSign} Moon se ${ordinalHouse(satHouseFromMoon)} house) transit kar raha hai. Discipline aur realistic pacing best results deti hai.`
              : `Transiting Saturn in ${satCurrSignLoc} (${ordinalHouse(satHouseFromMoon)} from ${posEn} ${moonSign} Moon) rewards disciplined execution and honest pacing while testing shortcuts.`,
      });
    } else if (satTransit) {
      const satIngress = satTransit.ingressesNext24Months.find(
        (ing) => ing.date >= yearStartIso && ing.date <= yearEndIso
      );
      const satSign = localizeSignNameServer(
        satIngress ? satIngress.toSign : satTransit.currentSign,
        language
      );
      const satSignIdx = satIngress ? satIngress.toSignIndex : satTransit.currentSignIndex;
      const satFromMoon = ((satSignIdx - moonIdx + 12) % 12) + 1;
      const satFromLagna = satIngress ? satIngress.natalHouse : satTransit.currentNatalHouse;
      const satTiming = satIngress
        ? localizeDateRangeString(formatPlainMonthYear(satIngress.date), language)
        : throughYearLabel;
      const satHouseLabelEn = exactTime
        ? `${ordinalHouse(satFromLagna)} from rising sign, ${ordinalHouse(satFromMoon)} from ${moonSign} Moon`
        : `${ordinalHouse(satFromMoon)} from ${moonSign} Moon`;
      changesDuringYear.push({
        title:
          language === 'hi'
            ? satIngress
              ? `शनि का ${satSign} राशि में गोचर`
              : `शनि गोचर (${satSign})`
            : language === 'hinglish'
              ? satIngress
                ? `Saturn ka ${satSign} mein transit`
                : `Saturn transit ${satSign} mein`
              : satIngress
                ? `Saturn enters ${satSign}`
                : `Saturn transit in ${satSign}`,
        timing: satTiming,
        plainNote:
          language === 'hi'
            ? `गोचर शनि ${satSign} राशि में (${moonSign} चंद्र से ${satFromMoon}वें भाव${exactTime ? `, लग्न से ${satFromLagna}वें भाव` : ''}) रहकर धीमी, ठोस और जाँची हुई प्रगति को बल देता है।`
            : language === 'hinglish'
              ? `Transiting Saturn ${satSign} mein (${moonSign} Moon se ${ordinalHouse(satFromMoon)}${exactTime ? `, lagna se ${ordinalHouse(satFromLagna)}` : ''}) steady discipline aur terms verify karne par zor deta hai.`
              : `Transiting Saturn moves through ${satSign} (${satHouseLabelEn}), rewarding patient verification and steady foundations over shortcuts.`,
      });
    }

    if (jupTransit) {
      const jupIngress = jupTransit.ingressesNext24Months.find(
        (ing) => ing.date >= yearStartIso && ing.date <= yearEndIso
      );
      const jupSign = localizeSignNameServer(
        jupIngress ? jupIngress.toSign : jupTransit.currentSign,
        language
      );
      const jupFromSign = jupIngress ? localizeSignNameServer(jupIngress.fromSign, language) : '';
      const jupSignIdx = jupIngress ? jupIngress.toSignIndex : jupTransit.currentSignIndex;
      const jupFromMoon = ((jupSignIdx - moonIdx + 12) % 12) + 1;
      const jupFromLagna = jupIngress ? jupIngress.natalHouse : jupTransit.currentNatalHouse;
      const jupTiming = jupIngress
        ? localizeDateRangeString(formatPlainMonthYear(jupIngress.date), language)
        : throughYearLabel;
      const jupHouseLabelEn = exactTime
        ? `${ordinalHouse(jupFromLagna)} from rising sign, ${ordinalHouse(jupFromMoon)} from ${moonSign} Moon`
        : `${ordinalHouse(jupFromMoon)} from ${moonSign} Moon`;

      changesDuringYear.push({
        title:
          language === 'hi'
            ? jupIngress
              ? `गुरु का ${jupSign} राशि में गोचर`
              : `गुरु गोचर (${jupSign})`
            : language === 'hinglish'
              ? jupIngress
                ? `Jupiter ka ${jupSign} mein transit`
                : `Jupiter transit ${jupSign} mein`
              : jupIngress
                ? `Jupiter enters ${jupSign}`
                : `Jupiter transit in ${jupSign}`,
        timing: jupTiming,
        plainNote:
          language === 'hi'
            ? jupIngress
              ? `${jupTiming} में गोचर गुरु ${jupFromSign} से ${jupSign} राशि (${moonSign} चंद्र से ${jupFromMoon}वें भाव${exactTime ? `, लग्न से ${jupFromLagna}वें भाव` : ''}) में प्रवेश करता है, जिससे सीखने और विस्तार के अवसर नए सिरे से खुलते हैं।`
              : `गोचर गुरु ${jupSign} राशि में (${moonSign} चंद्र से ${jupFromMoon}वें भाव${exactTime ? `, लग्न से ${jupFromLagna}वें भाव` : ''}) रहकर सोच-समझकर किए गए विस्तार को सहारा देता है।`
            : language === 'hinglish'
              ? jupIngress
                ? `${jupTiming} mein transiting Jupiter ${jupFromSign} se ${jupSign} (${moonSign} Moon se ${ordinalHouse(jupFromMoon)}${exactTime ? `, lagna se ${ordinalHouse(jupFromLagna)}` : ''}) mein shift hota hai, jo growth aur naye conversations ko fresh direction deta hai.`
                : `Transiting Jupiter ${jupSign} mein (${moonSign} Moon se ${ordinalHouse(jupFromMoon)}${exactTime ? `, lagna se ${ordinalHouse(jupFromLagna)}` : ''}) constructive decisions aur steady growth ko support deta hai.`
              : jupIngress
                ? `Around ${jupTiming}, transiting Jupiter shifts from ${jupFromSign} into ${jupSign} (${jupHouseLabelEn}), opening a fresh cycle for growth and constructive decisions.`
                : `Transiting Jupiter moves through ${jupSign} (${jupHouseLabelEn}), supporting constructive decisions, learning, and measured expansion.`,
      });
    }
  }

  const dashaTransitSection: YearlyDashaTransitSection = {
    mainPeriod: {
      lord: mahaLord,
      dateRange: `${mahaStartPlain} – ${mahaEndPlain}`,
      plainNote:
        language === 'hi'
          ? `${mahaLord} महादशा (${mahaStartPlain} – ${mahaEndPlain}) ${year} का मुख्य दीर्घकालिक विषय तय करती है। इसी दिशा में किया गया स्थिर प्रयास सबसे स्थायी फल देता है।`
          : language === 'hinglish'
            ? `${mahaLord} Mahadasha (${mahaStartPlain} – ${mahaEndPlain}) ${year} ka main long-term theme set karti hai. Is direction mein steady effort sabse durable result deta hai.`
            : `${mahaLord} Mahadasha (${mahaStartPlain} – ${mahaEndPlain}) sets the overarching long-term backdrop for ${year}, favouring steady compounding over rushed pivots.`,
    },
    subPeriod: {
      lord: antarLord,
      dateRange: `${antarStartPlain} – ${antarEndPlain}`,
      plainNote:
        language === 'hi'
          ? `${antarLord} अंतरदशा (${antarStartPlain} – ${antarEndPlain}) रोज़मर्रा के अवसरों और बातचीत की गति तय करती है।`
          : language === 'hinglish'
            ? `${antarLord} Antardasha (${antarStartPlain} – ${antarEndPlain}) day-to-day traction, conversations aur decision speed ko shape karti hai.`
            : `${antarLord} Antardasha (${antarStartPlain} – ${antarEndPlain}) drives day-to-day momentum, active conversations, and where results show up fastest.`,
    },
    changesDuringYear,
    summary:
      language === 'hi'
        ? `${year} में ${mahaLord}–${antarLord} दशा और ${moonSign} चंद्र का संतुलन बताता है कि ${bestMonthName} ${year} के आसपास बड़े कदम बढ़ाना और संवेदनशील महीनों में तैयारी मजबूत रखना सबसे उपयोगी रणनीति है।`
        : language === 'hinglish'
          ? `${year} mein ${mahaLord}–${antarLord} dasha aur ${moonSign} Moon ka combination batata hai ki ${bestMonthName} ${year} ke aas-paas main steps lena aur careful months mein groundwork strong rakhna sabse smart approach hai.`
          : `Across ${year}, ${posEn} ${mahaLord}–${antarLord} cycle and ${moonSign} Moon favour advancing major decisions around ${bestMonthName} ${year} while using quieter stretches for preparation and consolidation.`,
  };

  // Depth Round C4: Closing "Your 3 priorities for the year"
  const careerArea = areaBreakdowns.find((a) => a.areaKey === 'career');
  const moneyArea = areaBreakdowns.find((a) => a.areaKey === 'money');
  const healthArea = areaBreakdowns.find((a) => a.areaKey === 'health');

  const yearPriorities: [string, string, string] =
    language === 'hi'
      ? [
          `करियर और काम के मुख्य कदम ${careerArea?.bestMonths || `${bestMonthName} ${year}`} के आसपास बढ़ाएँ और लिखित तैयारी पहले पूरी रखें।`,
          `बचत और वित्तीय सुरक्षा को ${moneyArea?.bestMonths || `${bestMonthName} ${year}`} में मजबूत करें; ${moneyArea?.carefulMonths || fallbackCarefulRange} में बड़े जोखिम टालें।`,
          `सेहत और दैनिक लय को ${healthArea?.carefulMonths || fallbackCarefulRange} में सुरक्षित रखें ताकि ${mahaLord}–${antarLord} दौर में ऊर्जा बनी रहे।`,
        ]
      : language === 'hinglish'
        ? [
            `Career aur key work decisions ko ${careerArea?.bestMonths || `${bestMonthName} ${year}`} ke aas-paas push karein, aur groundwork usse pehle ready rakhein.`,
            `Savings aur financial discipline ko ${moneyArea?.bestMonths || `${bestMonthName} ${year}`} mein lock karein; ${moneyArea?.carefulMonths || fallbackCarefulRange} mein risky commitments avoid karein.`,
            `${healthArea?.carefulMonths || fallbackCarefulRange} mein sleep aur workload boundaries protect karein taaki ${mahaLord}–${antarLord} daur mein energy steady rahe.`,
          ]
        : [
            `Time key career and growth moves around ${careerArea?.bestMonths || `${bestMonthName} ${year}`}, with written preparation completed beforehand.`,
            `Lock savings and verified financial commitments during ${moneyArea?.bestMonths || `${bestMonthName} ${year}`}, and hold back on high-risk bets in ${moneyArea?.carefulMonths || fallbackCarefulRange}.`,
            `Protect sleep, recovery, and pacing during ${healthArea?.carefulMonths || fallbackCarefulRange} so ${posEn} ${mahaLord}–${antarLord} cycle stays sustainable.`,
          ];

  const payload: YearlyReportPayload = {
    profileId: target.profileId,
    profileName: target.profileName,
    year,
    unlocked,
    priceInr: 399,
    bestWindowLine,
    roadMonths,
    kabKyaKarein,
    biggestShift: isMahadashaTransition && nextMaha
      ? {
          monthRange: transitionTimingPlain,
          title:
            language === 'hi'
              ? `${mahaLord} → ${nextMahaLord} महादशा की शुरुआत`
              : language === 'hinglish'
                ? `${mahaLord} se ${nextMahaLord} Mahadasha ki shuruaat`
                : `${mahaLord} to ${nextMahaLord} Mahadasha begins`,
          detail:
            language === 'hi'
              ? `${transitionTimingPlain} के आसपास ${isMemberProfile ? `${subjectName} की` : 'आपकी'} ${mahaLord} महादशा पूरी होकर नई ${nextMahaLord} महादशा शुरू होती है। पहले से तैयारी रखने से यह बड़ा बदलाव सहज रहेगा।`
              : language === 'hinglish'
                ? `${transitionTimingPlain} ke aas-paas ${isMemberProfile ? `${subjectName} ki` : 'aapki'} ${mahaLord} Mahadasha khatam hokar nayi ${nextMahaLord} Mahadasha shuru hoti hai. Pehle se taiyaari rakhne se bada fayda milega.`
                : `Around ${transitionTimingPlain}, ${posEn} ${mahaLord} Mahadasha completes and ${nextMahaLord} Mahadasha begins. Preparing ahead turns this major handover into leverage.`,
        }
      : {
          monthRange: antarEndPlain,
          title:
            language === 'hi'
              ? `${mahaLord}–${antarLord} दशा बदलाव`
              : language === 'hinglish'
                ? `${mahaLord}–${antarLord} dasha shift`
                : `${mahaLord}–${antarLord} phase transition`,
          detail:
            language === 'hi'
              ? `${antarEndPlain} के आसपास ${isMemberProfile ? `${subjectName} की` : 'आपकी'} दशा की लय बदलती है। तैयारी पहले पूरी कर लेने से बदलाव सहज रहेगा।`
              : language === 'hinglish'
                ? `${antarEndPlain} ke aas-paas ${isMemberProfile ? `${subjectName} ki` : 'aapki'} ${mahaLord}–${antarLord} dasha ka rhythm shift hota hai. Pehle se taiyaari rakhne se bada fayda milega.`
                : `Around ${antarEndPlain}, ${posEn} ${mahaLord}–${antarLord} cycle shifts gears. Preparing ahead makes the transition smooth.`,
        },
    bestMonthsFor,
    areaBreakdowns,
    monthByMonth,
    dashaTransitSection,
    yearPriorities,
    cachedAt: now.toISOString(),
    fromCache: false,
  };

  yearlyCacheMemory.set(memKey, payload);
  await writeCachedReport(params.uid, docId, payload);

  // Background enrichment on GEMINI_REPORT_MODEL (reports-only, with fast Flash fallback) — non-blocking
  if (process.env.GEMINI_API_KEY?.trim() && !process.env.VITEST) {
    void generateLongReportBackgroundNarrative({
      kind: 'yearly',
      profileName: target.profileName,
      periodLabel: String(year),
      language,
      summaryContext: `${bestWindowLine} Transition around ${transitionTimingPlain} (${isMahadashaTransition && nextMaha ? `${mahaLord} -> ${nextMaha.lord} Mahadasha` : `${mahaLord}-${antarLord}`}). Priorities: ${yearPriorities.join(' | ')}`,
    })
      .then(async (enriched) => {
        if (!enriched?.reflection) return;
        const cleanReflection = stripSurnameFromText(
          enriched.reflection,
          target.fullName,
          target.profileName
        );
        const updated: YearlyReportPayload = {
          ...payload,
          biggestShift: {
            ...payload.biggestShift,
            detail: cleanReflection,
          },
        };
        yearlyCacheMemory.set(memKey, updated);
        await writeCachedReport(params.uid, docId, updated);
      })
      .catch(() => {});
  }

  return redactYearlyReportIfLocked(payload);
}

/**
 * Disha timeline for any profile (self or family member) & area.
 * Next 15 days free with dated actions & times; 90-day map locked unless Plus/Family.
 */
export async function getDishaForProfile(params: {
  uid: string;
  profileId?: string | null;
  area?: PillarKey;
  language?: LanguageCode;
  now?: Date;
}): Promise<DishaProfileTimelineResponse> {
  const now = params.now ?? new Date();
  const dateIst = getIstDateString(now);
  const area: PillarKey = params.area ?? 'kama';
  const language: LanguageCode = params.language ?? 'hinglish';

  const [target, billing] = await Promise.all([
    resolveProfileChart({uid: params.uid, profileId: params.profileId, dateIst}),
    getUserBillingState(params.uid, now),
  ]);

  if (target.missingBirthDetails && target.profileId !== 'self') {
    return {
      profileId: target.profileId,
      profileName: target.profileName,
      area,
      language,
      free15Days: [],
      ninetyDays: [],
      unlocked90DayMap:
        billing.unlocked90DayMap ||
        billing.activeSubscription === 'plus' ||
        billing.activeSubscription === 'family',
      dashaSummary: {
        mahadasha: '',
        antardasha: '',
        untilLabel: '',
        plainNote:
          language === 'hi'
            ? `${target.profileName} की जन्म जानकारी जोड़ें।`
            : language === 'en'
              ? `Add ${target.profileName}'s birth details to view their timeline.`
              : `${target.profileName} ki birth details add karein.`,
      },
      chartSummary: null,
      missingBirthDetails: true,
    };
  }

  const ninetyDays = buildChartDayStrip({
    chart: target.chart,
    area,
    days: 90,
    language,
    startDate: now,
  });

  const currentMaha = target.chart?.dasha?.currentMahadasha;
  const currentAntar = target.chart?.dasha?.currentAntardasha;
  const maha = localizePlanetNameServer(currentMaha?.lord ?? 'Jupiter', language);
  const antar = localizePlanetNameServer(currentAntar?.lord ?? 'Mercury', language);
  const untilLabel = localizeDateRangeString(
    formatPlainMonthYear(currentAntar?.endDate) ||
      (language === 'hi'
        ? `${now.getFullYear() + 1} के अंत`
        : language === 'hinglish'
          ? `${now.getFullYear() + 1} ke ant`
          : `late ${now.getFullYear() + 1}`),
    language
  );
  const upcomingMahadashas = (target.chart?.dasha?.nextMahadashas ?? []).slice(0, 2).map((p) => ({
    lord: localizePlanetNameServer(p.lord, language),
    startDate: p.startDate,
    endDate: p.endDate,
  }));
  const unlocked90DayMap =
    billing.unlocked90DayMap ||
    billing.activeSubscription === 'plus' ||
    billing.activeSubscription === 'family';

  return {
    profileId: target.profileId,
    profileName: target.profileName,
    area,
    language,
    free15Days: ninetyDays.slice(0, 15),
    ninetyDays: unlocked90DayMap ? ninetyDays : ninetyDays.slice(0, 15),
    unlocked90DayMap,
    dashaSummary: {
      mahadasha: maha,
      antardasha: antar,
      startDate: currentAntar?.startDate,
      endDate: currentAntar?.endDate,
      mahaStartDate: currentMaha?.startDate,
      mahaEndDate: currentMaha?.endDate,
      untilLabel,
      upcomingMahadashas,
      plainNote:
        language === 'hi'
          ? `${maha}–${antar} दशा (${untilLabel} तक) ${target.profileId === 'self' ? 'आपके' : `${target.profileName} के`} ${AREA_LABELS[area].hi} की मुख्य लय तय कर रही है।`
          : language === 'hinglish'
            ? `${maha}–${antar} dasha (${untilLabel} tak) ${target.profileId === 'self' ? 'aapke' : `${target.profileName} ke`} ${AREA_LABELS[area].hinglish} ka main rhythm set kar rahi hai.`
            : `${maha}–${antar} dasha (until ${untilLabel}) sets the backdrop for ${target.profileId === 'self' ? 'your' : `${target.profileName}'s`} ${AREA_LABELS[area].en.toLowerCase()}.`,
    },
    chartSummary: target.chartSummary,
    missingBirthDetails: target.missingBirthDetails,
  };
}

export async function getReportReminders(uid: string): Promise<ReportRemindersState> {
  const mem = remindersMemory.get(uid);
  if (mem) return mem;

  const db = getAdminDb();
  if (db) {
    try {
      const snap = await db.collection('users').doc(uid).collection('reports').doc('reminders').get();
      if (snap.exists) {
        const data = snap.data() as Partial<ReportRemindersState>;
        const hydrated: ReportRemindersState = {
          dailyMorning: data.dailyMorning ?? true,
          monthlyReview: data.monthlyReview ?? true,
          yearlyShift: data.yearlyShift ?? true,
          eveningCheckIn: data.eveningCheckIn ?? true,
          updatedAt: data.updatedAt ?? null,
        };
        remindersMemory.set(uid, hydrated);
        return hydrated;
      }
    } catch {
      // fallback
    }
  }

  const defaults: ReportRemindersState = {
    dailyMorning: true,
    monthlyReview: true,
    yearlyShift: true,
    eveningCheckIn: true,
    updatedAt: null,
  };
  remindersMemory.set(uid, defaults);
  return defaults;
}

export async function saveReportReminders(
  uid: string,
  patch: Partial<Omit<ReportRemindersState, 'updatedAt'>>,
  now = new Date()
): Promise<ReportRemindersState> {
  const prev = await getReportReminders(uid);
  const next: ReportRemindersState = {
    dailyMorning: patch.dailyMorning ?? prev.dailyMorning,
    monthlyReview: patch.monthlyReview ?? prev.monthlyReview,
    yearlyShift: patch.yearlyShift ?? prev.yearlyShift,
    eveningCheckIn: patch.eveningCheckIn ?? prev.eveningCheckIn,
    updatedAt: now.toISOString(),
  };
  remindersMemory.set(uid, next);
  await writeCachedReport(uid, 'reminders', next);
  return next;
}

export async function getHomeStepProgress(uid: string): Promise<HomeStepProgressRecord | null> {
  const mem = stepProgressMemory.get(uid);
  if (mem) return mem;

  const db = getAdminDb();
  if (db) {
    try {
      const snap = await db.collection('users').doc(uid).collection('stepProgress').doc('current').get();
      if (snap.exists) {
        const data = snap.data() as HomeStepProgressRecord;
        stepProgressMemory.set(uid, data);
        return data;
      }
    } catch {
      // fallback
    }
  }
  return null;
}

export async function saveHomeStepProgress(params: {
  uid: string;
  askId: string | null;
  steps: HomeStepItem[];
  now?: Date;
}): Promise<HomeStepProgressRecord> {
  const now = params.now ?? new Date();
  const normalized: HomeStepItem[] = params.steps.slice(0, 3).map((s, idx) => ({
    index: idx,
    text: stripTildeBeforeDates(String(s.text || '')).slice(0, 220),
    done: Boolean(s.done),
  }));
  const record: HomeStepProgressRecord = {
    uid: params.uid,
    askId: params.askId,
    steps: normalized,
    updatedAt: now.toISOString(),
  };
  stepProgressMemory.set(params.uid, record);

  const db = getAdminDb();
  if (db) {
    try {
      await db
        .collection('users')
        .doc(params.uid)
        .collection('stepProgress')
        .doc('current')
        .set(record, {merge: true});
      recordFirestoreWriteSuccess();
    } catch (err) {
      handleFirestoreWriteError('reports.saveHomeStepProgress', err);
    }
  }
  return record;
}

function expandDateRangeToMonthKeys(dateRange: string): string[] {
  const MONTH_NAME_TO_NUM: Record<string, number> = {
    jan: 1,
    feb: 2,
    mar: 3,
    apr: 4,
    may: 5,
    jun: 6,
    jul: 7,
    aug: 8,
    sep: 9,
    oct: 10,
    nov: 11,
    dec: 12,
    जन: 1,
    फ़र: 2,
    मार्च: 3,
    अप्रै: 4,
    मई: 5,
    जून: 6,
    जुला: 7,
    अग: 8,
    सित: 9,
    अक्टू: 10,
    नव: 11,
    दिस: 12,
  };
  const HI_TO_EN_MON: Array<[RegExp, string]> = [
    [/जनवरी|जन/g, 'Jan'],
    [/फ़रवरी|फ़र/g, 'Feb'],
    [/मार्च/g, 'Mar'],
    [/अप्रैल|अप्रै/g, 'Apr'],
    [/मई/g, 'May'],
    [/जून/g, 'Jun'],
    [/जुलाई|जुला/g, 'Jul'],
    [/अगस्त|अग/g, 'Aug'],
    [/सितंबर|सित/g, 'Sep'],
    [/अक्टूबर|अक्टू/g, 'Oct'],
    [/नवंबर|नव/g, 'Nov'],
    [/दिसंबर|दिस/g, 'Dec'],
  ];
  let clean = String(dateRange || '').trim();
  for (const [re, en] of HI_TO_EN_MON) {
    clean = clean.replace(re, en);
  }
  // Cross-year range: "Dec 2026 – Jan 2027"
  const cross = clean.match(
    /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{4})\s*[–-]\s*(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{4})\b/i
  );
  if (cross) {
    const m1 = MONTH_NAME_TO_NUM[cross[1].slice(0, 3).toLowerCase()];
    const y1 = Number.parseInt(cross[2], 10);
    const m2 = MONTH_NAME_TO_NUM[cross[3].slice(0, 3).toLowerCase()];
    const y2 = Number.parseInt(cross[4], 10);
    const out: string[] = [];
    let y = y1;
    let m = m1;
    for (let guard = 0; guard < 24 && (y < y2 || (y === y2 && m <= m2)); guard++) {
      out.push(`${y}-${String(m).padStart(2, '0')}`);
      m++;
      if (m > 12) {
        m = 1;
        y++;
      }
    }
    return out;
  }
  // Same-year span: "Jan–Feb 2027"
  const sameYear = clean.match(
    /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s*[–-]\s*(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{4})\b/i
  );
  if (sameYear) {
    const m1 = MONTH_NAME_TO_NUM[sameYear[1].slice(0, 3).toLowerCase()];
    const m2 = MONTH_NAME_TO_NUM[sameYear[2].slice(0, 3).toLowerCase()];
    const y = Number.parseInt(sameYear[3], 10);
    const out: string[] = [];
    for (let m = m1; m <= m2 && m <= 12; m++) {
      out.push(`${y}-${String(m).padStart(2, '0')}`);
    }
    return out;
  }
  // Single month: "Mar 2027"
  const single = clean.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{4})\b/i);
  if (single) {
    const m = MONTH_NAME_TO_NUM[single[1].slice(0, 3).toLowerCase()];
    const y = Number.parseInt(single[2], 10);
    return [`${y}-${String(m).padStart(2, '0')}`];
  }
  return [];
}

/**
 * Cross-check validator across Ask roadAhead, Yearly Report area blocks, month-by-month list,
 * Decision Calendar, and 3 priorities for the same profile and area.
 */
export function validateAskYearlyConsistency(params: {
  askV3: AskV3Answer;
  askArea: YearlyAreaKey;
  yearlyReport: YearlyReportPayload;
  chart: ChartResult;
  now?: Date;
}): {valid: boolean; reasons: string[]} {
  const reasons: string[] = [];
  const {askV3, askArea, yearlyReport, chart} = params;
  const year = yearlyReport.year;
  const yearPrefix = `${year}-`;

  const areaBlock = (yearlyReport.areaBreakdowns ?? []).find((a) => a.areaKey === askArea);
  if (!areaBlock) {
    reasons.push(`Yearly report missing areaBreakdown for "${askArea}"`);
    return {valid: false, reasons};
  }

  // 1) Shared computeTwelveMonthAreaWindows ground truth for Jan..Dec {year}
  const shared = computeTwelveMonthAreaWindows({
    chart,
    pillar: areaBlock.pillar,
    now: new Date(Date.UTC(year, 0, 1, 6, 30, 0)),
  });
  const sharedByMonth = new Map(
    (shared.monthlyBreakdown ?? []).map((m) => [m.monthKey, m.quality] as const)
  );

  // Build month -> Ask roadAhead status map for overlapping months in {year}
  const askMonthStatus = new Map<string, 'good' | 'prepare' | 'careful'>();
  for (const phase of askV3.roadAhead ?? []) {
    for (const mk of expandDateRangeToMonthKeys(phase.dateRange)) {
      if (mk.startsWith(yearPrefix)) {
        askMonthStatus.set(mk, phase.status);
      }
    }
  }

  // Every Ask roadAhead month inside {year} MUST match the shared engine status for that area
  for (const [mk, askStatus] of askMonthStatus.entries()) {
    const sharedQ = sharedByMonth.get(mk);
    if (!sharedQ) continue;
    const expectedStatus: 'good' | 'prepare' | 'careful' =
      sharedQ === 'good' ? 'good' : sharedQ === 'careful' ? 'careful' : 'prepare';
    if (askStatus !== expectedStatus) {
      reasons.push(
        `Ask roadAhead says ${mk} is "${askStatus}" for ${askArea}, but shared timeline computes "${expectedStatus}"`
      );
    }
  }

  // Yearly area block bestMonths & carefulMonths MUST NOT contradict Ask roadAhead
  const areaBestMonths = expandDateRangeToMonthKeys(areaBlock.bestMonths);
  const areaCarefulMonths = expandDateRangeToMonthKeys(areaBlock.carefulMonths);
  for (const mk of areaBestMonths) {
    const askSt = askMonthStatus.get(mk);
    if (askSt && askSt !== 'good') {
      reasons.push(
        `Yearly ${askArea} bestMonths includes ${mk}, contradicting Ask roadAhead ("${askSt}")`
      );
    }
    const sharedQ = sharedByMonth.get(mk);
    if (sharedQ === 'careful') {
      reasons.push(`Yearly ${askArea} bestMonths includes ${mk}, which is careful in shared timeline`);
    }
  }
  for (const mk of areaCarefulMonths) {
    const askSt = askMonthStatus.get(mk);
    if (askSt && askSt !== 'careful') {
      reasons.push(
        `Yearly ${askArea} carefulMonths includes ${mk}, contradicting Ask roadAhead ("${askSt}")`
      );
    }
    const sharedQ = sharedByMonth.get(mk);
    if (sharedQ === 'good') {
      reasons.push(`Yearly ${askArea} carefulMonths includes ${mk}, which is good in shared timeline`);
    }
  }

  // 2) Month-by-month internal consistency across ALL 8 areas:
  // If an area's carefulMonths includes month M and general month status != 'careful',
  // that month entry MUST explicitly name the area as careful!
  const monthMap = new Map(
    (yearlyReport.monthByMonth ?? []).map((m) => [m.monthKey, m] as const)
  );
  for (const ab of yearlyReport.areaBreakdowns ?? []) {
    const carefulKeys = expandDateRangeToMonthKeys(ab.carefulMonths);
    for (const mk of carefulKeys) {
      const mEntry = monthMap.get(mk);
      if (!mEntry) continue;
      if (mEntry.status !== 'careful') {
        const combined = `${mEntry.focus} ${mEntry.caution}`.toLowerCase();
        if (!combined.includes(ab.areaLabel.toLowerCase())) {
          reasons.push(
            `Month ${mEntry.monthLabel} has general status "${mEntry.status}" while ${ab.areaLabel} lists ${mk} as careful, without naming "${ab.areaLabel}" in the month entry`
          );
        }
      }
    }
  }

  // 3) Priorities consistency: yearPriorities must reference the exact best/careful windows from areaBreakdowns
  const prioritiesText = (yearlyReport.yearPriorities ?? []).join(' ');
  const careerBlock = (yearlyReport.areaBreakdowns ?? []).find((a) => a.areaKey === 'career');
  const healthBlock = (yearlyReport.areaBreakdowns ?? []).find((a) => a.areaKey === 'health');
  if (careerBlock && !prioritiesText.includes(careerBlock.bestMonths)) {
    reasons.push(
      `yearPriorities does not match Career bestMonths ("${careerBlock.bestMonths}")`
    );
  }
  if (healthBlock && !prioritiesText.includes(healthBlock.carefulMonths)) {
    reasons.push(
      `yearPriorities does not match Health carefulMonths ("${healthBlock.carefulMonths}")`
    );
  }

  // 4) Decision Calendar (kabKyaKarein) must match roadMonths quarterly averages
  const rm = yearlyReport.roadMonths ?? [];
  const kkk = yearlyReport.kabKyaKarein ?? [];
  for (let q = 0; q < Math.min(4, kkk.length); q++) {
    const s = q * 3;
    if (rm.length >= s + 3) {
      const avg = (rm[s].score + rm[s + 1].score + rm[s + 2].score) / 3;
      const expected: WindowStatusKey = avg >= 68 ? 'good' : avg <= 50 ? 'careful' : 'prepare';
      if (kkk[q].status !== expected) {
        reasons.push(
          `Decision Calendar Q${q + 1} (${kkk[q].monthRange}) status "${kkk[q].status}" disagrees with roadMonths quarterly average (${avg.toFixed(1)} -> "${expected}")`
        );
      }
    }
  }

  return {valid: reasons.length === 0, reasons};
}
