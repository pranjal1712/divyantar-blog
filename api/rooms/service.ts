import crypto from 'crypto';
import {GoogleGenAI} from '@google/genai';
import {DateTime} from 'luxon';
import type {ChartResult} from '../../src/types/chart.ts';
import type {
  PersonalContextRecord,
  PillarKey,
  SeasonWindowStrength,
} from '../../src/types/compass.ts';
import type {LanguageCode} from '../../src/types/divtara.ts';
import type {
  BrainDumpSortResponse,
  CareerLockedDateRecord,
  CareerPipelineItem,
  CareerPipelineStage,
  CareerRankBadge,
  CashRunwayRecord,
  DailyMoveRecord,
  DayTimingCell,
  DecisionCheckInOutcome,
  DecisionFeelingOutcome,
  DecisionJournalResponse,
  DecisionVerdictChip,
  MoneyDecisionInput,
  MoneyDecisionType,
  MoneyDecisionVerdict,
  OfferCompareResponse,
  OfferCompareRowInput,
  OpenLoopPile,
  OpenLoopRecord,
  RankedCareerDate,
  ReportSamplePreviewResponse,
  RingArcMinutes,
  RoomsBundleResponse,
  SavedDecisionRecord,
  SignalLevel,
  SundayReviewSummary,
  V2MeasureEventRecord,
  V2MeasureEventType,
  V2MeasuresAdminSummary,
} from '../../src/types/rooms.ts';
import {parseWindowMinutesRange} from '../../src/lib/istTime.ts';
import {
  buildGeminiGenerationConfig,
  extractGeminiResponseText,
  getClaudeFastModel,
  getClaudeModel,
  getGeminiFastModel,
} from '../ai/config.ts';
import {computeDailyMoonMetrics} from '../chart/daily.ts';
import {computeDailyGuidance} from '../chart/factsLibrary.ts';
import {
  formatHumanDateIst,
  getOrCreateDailyPayload,
  invalidateDailyPayloadsForUser,
} from '../daily/payloadService.ts';
import {COLD_START_CHIPS_BY_AREA} from '../daily/personalization.ts';
import {IST_ZONE, getIstDateString} from '../daily/ist.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {normalizeLanguage} from '../guidance/language.ts';
import {scanTextSafety} from '../packs/safety.ts';
import {getPricingConfigForUser} from '../pricing/service.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';
import {getWindows} from '../timing/getWindows.ts';
import {
  containsPastTodayTimeRecommendation,
  PILLAR_FUTURE_HOURS,
  resolveFutureSlotForFocus,
} from '../timing/futureIst.ts';
import {buildChartSupportBundle} from '../ask/chartSupport.ts';
import {matchSingleEvidenceFact} from '../ask/evidenceLibrary.ts';
import {computeTwelveMonthAreaWindows} from '../compass/rulesEngine.ts';
import {formatShortHumanDate} from '../../src/lib/istTime.ts';
import {
  computeDailyPanchangWindows,
  extractChartLocation,
  formatMinuteInterval,
  resolveNonOverlappingBestWindow,
  type CityLocation,
} from '../../src/lib/panchangTimings.ts';

// =========================================================================
// In-memory mirrors (backed by Firestore via Admin SDK)
// =========================================================================

const openLoopsMem = new Map<string, OpenLoopRecord>();
const dailyMovesMem = new Map<string, DailyMoveRecord>();
const cashRunwayMem = new Map<string, CashRunwayRecord>();
const savedDecisionsMem = new Map<string, SavedDecisionRecord>();
const careerPipelineMem = new Map<string, CareerPipelineItem>();
const careerLocksMem = new Map<string, CareerLockedDateRecord>();
const roomMeasuresMem = new Map<string, V2MeasureEventRecord>();

async function persistRoomDoc<T>(params: {
  collection: string;
  docId: string;
  record: T;
  operation: string;
  memMap: Map<string, T>;
  merge?: boolean;
}): Promise<void> {
  try {
    const db = getAdminDb();
    const ref = db.collection(params.collection).doc(params.docId);
    if (params.merge) {
      await ref.set(params.record as Record<string, unknown>, {merge: true});
    } else {
      await ref.set(params.record as Record<string, unknown>);
    }
    recordFirestoreWriteSuccess();
    params.memMap.set(params.docId, params.record);
  } catch (err) {
    // Production: logs [ALERT] and throws FirestorePersistenceError ("Couldn't save, try again")
    // WITHOUT writing unsaved data into memory.
    // Preview / isolated tests: allows in-memory fallback so preview remains testable.
    handleFirestoreWriteError(params.operation, err);
    params.memMap.set(params.docId, params.record);
  }
}

const PILLAR_LABELS_EN: Record<PillarKey, string> = {
  dharma: 'Career & Work',
  artha: 'Money',
  kama: 'Love & Family',
  moksha: 'Peace of Mind',
  swasthya: 'Health',
};

const PILLAR_LABELS_HI: Record<PillarKey, string> = {
  dharma: 'करियर और काम',
  artha: 'पैसा',
  kama: 'प्रेम और परिवार',
  moksha: 'मन की शांति',
  swasthya: 'स्वास्थ्य',
};

// Carefully chosen non-overlapping daytime careful arcs per weekday (Rahu-Kaal inspired steady caution bands)
const CAREFUL_ARC_BY_WEEKDAY: Record<number, RingArcMinutes> = {
  1: {startMinutes: 7 * 60 + 30, endMinutes: 9 * 60, label: '07:30–09:00 AM'},     // Mon
  2: {startMinutes: 15 * 60, endMinutes: 16 * 60 + 30, label: '03:00–04:30 PM'},    // Tue
  3: {startMinutes: 12 * 60, endMinutes: 13 * 60 + 30, label: '12:00–01:30 PM'},    // Wed
  4: {startMinutes: 13 * 60 + 30, endMinutes: 15 * 60, label: '01:30–03:00 PM'},    // Thu
  5: {startMinutes: 10 * 60 + 30, endMinutes: 12 * 60, label: '10:30 AM–12:00 PM'}, // Fri
  6: {startMinutes: 9 * 60, endMinutes: 10 * 60 + 30, label: '09:00–10:30 AM'},     // Sat
  7: {startMinutes: 16 * 60 + 30, endMinutes: 18 * 60, label: '04:30–06:00 PM'},    // Sun
};

const PILLAR_PREFERRED_WEEKDAYS: Record<PillarKey, number[]> = {
  dharma: [1, 4, 2],   // Mon, Thu, Tue
  artha: [4, 5, 3],    // Thu, Fri, Wed
  kama: [5, 1, 7],     // Fri, Mon, Sun
  moksha: [1, 4, 7],   // Mon, Thu, Sun
  swasthya: [7, 2, 4], // Sun, Tue, Thu
};

const CALM_MOVES_BY_AREA: Record<PillarKey, Record<'en' | 'hi', string[]>> = {
  dharma: {
    en: [
      'Write down the one work priority you want clarity on before opening messages.',
      'Confirm expectations on one key deliverable in a short, calm note.',
      'Hold big career commitments until the clearer slot and prep your facts first.',
    ],
    hi: [
      'संदेश खोलने से पहले काम की एक मुख्य प्राथमिकता लिख लें।',
      'एक ज़रूरी काम की अपेक्षाएँ छोटे, स्पष्ट संदेश में तय करें।',
      'बड़े करियर फैसले से पहले तथ्य तैयार रखें और शांत समय चुनें।',
    ],
  },
  artha: {
    en: [
      'Review this week’s upcoming payments and put any verbal agreement in writing.',
      'Pause 24 hours on discretionary spends and check your runway buffer.',
      'Double-check numbers and terms before signing or transferring money.',
    ],
    hi: [
      'इस सप्ताह के भुगतान जाँच लें और हर मौखिक बात लिखकर रखें।',
      'गैर-ज़रूरी खर्च से पहले 24 घंटे रुकें और अपना बफ़र देखें।',
      'हस्ताक्षर या भुगतान से पहले अंक और शर्तें दोबारा जाँचें।',
    ],
  },
  kama: {
    en: [
      'Listen first for two minutes before replying in an important conversation.',
      'Send one warm, unhurried check-in to someone who matters today.',
      'Keep sensitive talks brief and calm rather than pushing for a verdict tonight.',
    ],
    hi: [
      'ज़रूरी बातचीत में जवाब देने से पहले दो मिनट शांति से सुनें।',
      'आज किसी करीबी को एक शांत, सरल संदेश भेजें।',
      'संवेदनशील बात को आज रात नतीजे पर पहुँचाने की जल्दबाज़ी न करें।',
    ],
  },
  moksha: {
    en: [
      'Take 10 quiet minutes off screens to list what is truly yours to act on today.',
      'Drop one low-value task from today’s list so your mind has breathing room.',
      'End work at a clear boundary hour and let open questions rest overnight.',
    ],
    hi: [
      'स्क्रीन से 10 मिनट दूर रहकर तय करें कि आज वास्तव में क्या आपके हाथ में है।',
      'आज की सूची से एक कम ज़रूरी काम हटाएँ ताकि मन हल्का रहे।',
      'तय समय पर काम रोकें और बाकी सवालों को कल पर छोड़ दें।',
    ],
  },
  swasthya: {
    en: [
      'Protect a steady meal and sleep window rather than pushing late tonight.',
      'Step outside for 15 minutes of daylight and an unhurried walk.',
      'Keep your schedule light enough to recover energy before evening.',
    ],
    hi: [
      'देर रात तक खिंचने के बजाय भोजन और नींद का समय स्थिर रखें।',
      'दिन की रोशनी में 15 मिनट शांत टहलने के लिए समय निकालें।',
      'शाम से पहले ऊर्जा संभालने के लिए दिन की रफ़्तार हल्की रखें।',
    ],
  },
};

function strengthToSignalLevel(strength: SeasonWindowStrength): SignalLevel {
  if (strength === 'supportive') return 'good';
  if (strength === 'lower-energy') return 'careful';
  return 'steady';
}

function getPreferredGoodArcForDay(
  focus: PillarKey,
  dateIst: string,
  weekday: number,
  dayDate?: Date,
  location?: CityLocation | null
): RingArcMinutes {
  const slots = PILLAR_FUTURE_HOURS[focus] ?? PILLAR_FUTURE_HOURS.dharma;
  const hash = crypto.createHash('sha256').update(`${focus}:${dateIst}`).digest()[0] ?? 0;
  const dt = dayDate ?? new Date(`${dateIst}T06:30:00Z`);
  const panchang = computeDailyPanchangWindows(dt, location);
  const resolved = resolveNonOverlappingBestWindow({
    preferredSlots: slots,
    preferredIndex: hash % slots.length,
    date: dt,
    location,
    panchang,
    formatStyle: 'compact',
  });

  if (resolved) {
    return {
      startMinutes: resolved.interval.start,
      endMinutes: resolved.interval.end,
      label: resolved.label,
    };
  }

  const careful = CAREFUL_ARC_BY_WEEKDAY[weekday] ?? CAREFUL_ARC_BY_WEEKDAY[1];
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[(hash + i) % slots.length];
    const parsed = parseWindowMinutesRange(slot);
    if (!parsed) continue;
    const overlaps =
      parsed.startMinutes < careful.endMinutes && parsed.endMinutes > careful.startMinutes;
    if (!overlaps) {
      return {startMinutes: parsed.startMinutes, endMinutes: parsed.endMinutes, label: slot};
    }
  }
  const fallback = slots[0];
  const p = parseWindowMinutesRange(fallback) ?? {startMinutes: 600, endMinutes: 690};
  return {startMinutes: p.startMinutes, endMinutes: p.endMinutes, label: fallback};
}

/**
 * Deterministic engine-backed timing cells for N days (7, 14, or 90 days) in IST.
 * Strictly computes lunar transit + tara bala + chandrashtama + 90-day windows from the engine.
 */
export function computeDayTimingCells(params: {
  focus: PillarKey;
  chart: ChartResult | null;
  language?: LanguageCode;
  days: number;
  now?: Date;
  todayBestHourOverride?: string;
  todayCalmMoveOverride?: string;
  todayDoOverride?: string;
  todayAvoidOverride?: string;
  todayColourOverride?: string;
  todayNumberOverride?: number;
  unlockedWeeks?: boolean;
}): DayTimingCell[] {
  const now = params.now ?? new Date();
  const lang = normalizeLanguage(params.language ?? 'en');
  const isHi = lang === 'hi';
  const nowIst = DateTime.fromJSDate(now, {zone: 'utc'}).setZone(IST_ZONE);
  const startDay = nowIst.startOf('day');
  const todayIso = startDay.toISODate() ?? getIstDateString(now);

  const natalMoonSignIndex = params.chart?.planets.Moon.signIndex ?? 0;
  const natalMoonNakIndex = params.chart?.moonNakshatra.index ?? 1;
  const preferredDays = PILLAR_PREFERRED_WEEKDAYS[params.focus] ?? [1, 4];

  // Pull 90-day window strength bands from canonical getWindows
  const unifiedWindows = getWindows({
    area: params.focus,
    chart: params.chart,
    now,
    language: lang,
    dateRange: {start: now, days: Math.max(params.days, 90)},
  });

  const cells: DayTimingCell[] = [];
  for (let i = 0; i < params.days; i++) {
    const dt = startDay.plus({days: i});
    const dateIst = dt.toISODate() ?? todayIso;
    const isToday = i === 0;
    const weekday = dt.weekday; // 1=Mon..7=Sun
    const weekNumber = Math.floor(i / 7) + 1;

    const midUtc = dt.set({hour: 10, minute: 0}).toUTC().toJSDate();
    const moon = computeDailyMoonMetrics(midUtc, natalMoonSignIndex, natalMoonNakIndex);
    const matchingWin = unifiedWindows.find(
      (w) => dateIst >= w.startDateIst && dateIst <= w.endDateIst
    );

    let level: SignalLevel = 'steady';
    if (moon.chandrashtama) {
      level = 'careful';
    } else if (
      (moon.taraBala.quality === 'supportive' && preferredDays.includes(weekday)) ||
      (matchingWin?.strength === 'supportive' && moon.taraBala.quality === 'supportive')
    ) {
      level = 'good';
    } else if (
      matchingWin?.strength === 'lower-energy' &&
      moon.taraBala.quality !== 'supportive'
    ) {
      level = 'careful';
    } else if (matchingWin) {
      level = strengthToSignalLevel(matchingWin.strength);
    }

    const chartLocation = extractChartLocation(params.chart);
    const dayPanchang = computeDailyPanchangWindows(midUtc, chartLocation);
    const carefulArc: RingArcMinutes = {
      startMinutes: dayPanchang.rahuKaal.start,
      endMinutes: dayPanchang.rahuKaal.end,
      label: formatMinuteInterval(dayPanchang.rahuKaal, 'compact'),
    };
    const goodArc = getPreferredGoodArcForDay(params.focus, dateIst, weekday, midUtc, chartLocation);

    // Strictly future-only IST nextWindowLabel for today
    let nextWindowLabel = goodArc.label;
    if (isToday) {
      if (params.todayBestHourOverride) {
        nextWindowLabel = params.todayBestHourOverride;
      } else {
        const futureSlot = resolveFutureSlotForFocus({
          focus: params.focus,
          chart: params.chart,
          language: lang,
          now,
        });
        nextWindowLabel = futureSlot.displaySlot;
      }
    }

    const dailyFact = computeDailyGuidance(params.chart, dateIst, isToday ? now : undefined);
    const moveBank = CALM_MOVES_BY_AREA[params.focus][isHi ? 'hi' : 'en'];
    const calmMove =
      isToday && params.todayCalmMoveOverride
        ? params.todayCalmMoveOverride
        : moveBank[i % moveBank.length];

    const dateShort = isHi
      ? formatHumanDateIst(dateIst, 'hi').replace(/\s+\d{4}$/, '')
      : `${dt.day} ${dt.toFormat('MMM')}`;
    const weekdayShort = isHi
      ? ['सोम', 'मंगल', 'बुध', 'गुरु', 'शुक्र', 'शनि', 'रवि'][weekday - 1] ?? 'सोम'
      : dt.toFormat('ccc');
    const weekdayFull = isHi
      ? ['सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार', 'रविवार'][weekday - 1] ?? 'सोमवार'
      : dt.toFormat('cccc');

    const basisLine = isHi
      ? `चंद्रमा ${moon.moonSign} (${moon.nakshatra.name}) में`
      : `Moon in ${moon.moonSign} (${moon.nakshatra.name})`;

    cells.push({
      dateIst,
      dateShort,
      weekdayShort,
      weekdayFull,
      dayIndex: i,
      weekNumber,
      level,
      goodArc,
      carefulArc,
      nextWindowLabel,
      calmMove,
      doItem: isToday && params.todayDoOverride ? params.todayDoOverride : dailyFact.doItem,
      avoidItem: isToday && params.todayAvoidOverride ? params.todayAvoidOverride : dailyFact.avoidItem,
      colour: isToday && params.todayColourOverride ? params.todayColourOverride : dailyFact.colour,
      luckyNumber:
        isToday && typeof params.todayNumberOverride === 'number'
          ? params.todayNumberOverride
          : dailyFact.luckyNumber,
      basisLine,
      isToday,
      isLocked: !params.unlockedWeeks && weekNumber >= 2,
    });
  }

  return cells;
}

// =========================================================================
// Helper: Safe Claude (non-astro ONLY) & Gemini (astro/timing ONLY) callers
// =========================================================================

function extractFirstJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    const parsed = JSON.parse(cleaned);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(cleaned.slice(start, end + 1));
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function callClaudeJson(params: {
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
  fast?: boolean;
}): Promise<{parsed: Record<string, unknown> | null; model: string}> {
  // Owner decision: ALL rooms & guidance outputs come from Gemini only (no Claude calls).
  return callGeminiAstroJson({
    systemInstruction: params.systemPrompt,
    userPrompt: params.userPrompt,
    maxOutputTokens: Math.min(params.maxTokens ?? 700, 1200),
  });
}

async function callGeminiAstroJson(params: {
  systemInstruction: string;
  userPrompt: string;
  maxOutputTokens?: number;
}): Promise<{parsed: Record<string, unknown> | null; model: string}> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const model = getGeminiFastModel();
  if (!apiKey) {
    return {parsed: null, model: 'engine_deterministic'};
  }
  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
    });
    const response = await ai.models.generateContent({
      model,
      contents: params.userPrompt,
      config: buildGeminiGenerationConfig(model, {
        systemInstruction: params.systemInstruction,
        responseMimeType: 'application/json',
        maxOutputTokens: params.maxOutputTokens ?? 512,
      }),
    });
    const text = extractGeminiResponseText(response, model, 'RoomsGemini');
    const parsed = extractFirstJsonObject(text);
    return {parsed, model};
  } catch {
    return {parsed: null, model: 'engine_deterministic'};
  }
}

// =========================================================================
// 1. Measures Logging (Admin-only summary)
// =========================================================================

export async function logV2MeasureEvent(params: {
  uid: string;
  event: V2MeasureEventType;
  area: PillarKey;
  toolKey?: string;
  now?: Date;
}): Promise<V2MeasureEventRecord> {
  const now = params.now ?? new Date();
  const record: V2MeasureEventRecord = {
    id: `m_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
    uid: params.uid,
    event: params.event,
    area: params.area,
    ...(params.toolKey ? {toolKey: params.toolKey} : {}),
    dateIst: getIstDateString(now),
    createdAt: now.toISOString(),
  };
  await persistRoomDoc({
    collection: 'roomMeasures',
    docId: record.id,
    record,
    operation: 'roomMeasures.set',
    memMap: roomMeasuresMem,
  });
  return record;
}

export async function getV2MeasuresAdminSummary(): Promise<V2MeasuresAdminSummary> {
  const allById = new Map<string, V2MeasureEventRecord>(roomMeasuresMem);
  try {
    const db = getAdminDb();
    const snap = await db.collection('roomMeasures').limit(2000).get();
    for (const doc of snap.docs) {
      const data = doc.data() as V2MeasureEventRecord;
      if (data?.id) allById.set(data.id, data);
    }
  } catch {
    // Use memory mirror
  }

  const events = Array.from(allById.values());
  let loopsCreated = 0;
  let loopsSettled = 0;
  let decisionsLogged = 0;
  let decisionCheckIns = 0;
  let movesAccepted = 0;
  let brainDumpsSorted = 0;
  const toolOpensByKey: Record<string, number> = {};
  const userDates = new Map<string, Set<string>>();

  for (const ev of events) {
    if (ev.event === 'loop_created') loopsCreated += 1;
    if (ev.event === 'loop_settled') loopsSettled += 1;
    if (ev.event === 'decision_logged') decisionsLogged += 1;
    if (ev.event === 'decision_checkin') decisionCheckIns += 1;
    if (ev.event === 'move_accepted') movesAccepted += 1;
    if (ev.event === 'brain_dump_sorted') brainDumpsSorted += 1;
    if (ev.event === 'tool_opened') {
      const key = ev.toolKey || ev.area;
      toolOpensByKey[key] = (toolOpensByKey[key] ?? 0) + 1;
    }
    if (!userDates.has(ev.uid)) userDates.set(ev.uid, new Set());
    userDates.get(ev.uid)!.add(ev.dateIst);
  }

  let firstRoomUsers = 0;
  let returnedWithin7DaysUsers = 0;
  for (const dateSet of userDates.values()) {
    const sorted = Array.from(dateSet).sort();
    if (sorted.length === 0) continue;
    firstRoomUsers += 1;
    const firstDt = DateTime.fromISO(sorted[0], {zone: IST_ZONE});
    const hasReturn = sorted.slice(1).some((d) => {
      const diff = DateTime.fromISO(d, {zone: IST_ZONE}).diff(firstDt, 'days').days;
      return diff >= 1 && diff <= 7;
    });
    if (hasReturn) returnedWithin7DaysUsers += 1;
  }

  return {
    loopsCreated,
    loopsSettled,
    loopSettleRatePct: loopsCreated > 0 ? Math.round((loopsSettled / loopsCreated) * 100) : 0,
    decisionsLogged,
    decisionCheckIns,
    movesAccepted,
    brainDumpsSorted,
    toolOpensByKey,
    firstRoomUsers,
    returnedWithin7DaysUsers,
    returnWithin7DaysPct:
      firstRoomUsers > 0 ? Math.round((returnedWithin7DaysUsers / firstRoomUsers) * 100) : 0,
    recentEventsCount: events.length,
  };
}

// =========================================================================
// 2. THE SPINE: Brain Dump -> 4 Piles -> Open Loops & Sunday 6 PM Review
// =========================================================================

function inferAreaFromText(text: string, fallback: PillarKey = 'moksha'): PillarKey {
  const t = text.toLowerCase();
  if (/\b(money|rent|deposit|loan|emi|salary|pay|invest|tax|bill|debt|lend|flat|house|paisa|paise|udhaar|karz|बचत|पैसा|किराया|कर्ज़)\b/i.test(t)) {
    return 'artha';
  }
  if (/\b(job|work|boss|manager|offer|interview|promotion|client|office|startup|career|resign|role|naukri|का़म|नौकरी|ऑफर|इंटरव्यू)\b/i.test(t)) {
    return 'dharma';
  }
  if (/\b(wife|husband|partner|parents|mom|dad|family|marriage|friend|wedding|rishta|shaadi|परिवार|शादी|माता|पिता)\b/i.test(t)) {
    return 'kama';
  }
  if (/\b(sleep|tired|energy|doctor|checkup|diet|gym|walk|rest|headache|health|नींद|थकान|सेहत|स्वास्थ्य)\b/i.test(t)) {
    return 'swasthya';
  }
  if (/\b(anxious|overwhelmed|stuck|uncertain|confused|mind|peace|calm|stress|मन|शांति|तनाव|उलझन)\b/i.test(t)) {
    return 'moksha';
  }
  return fallback;
}

function extractDueDateFromWorry(text: string, now: Date): string | null {
  const nowIst = DateTime.fromJSDate(now, {zone: 'utc'}).setZone(IST_ZONE).startOf('day');

  // Explicit YYYY-MM-DD
  const isoMatch = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (isoMatch) return isoMatch[1];

  // e.g. "12 Dec", "Dec 15", "18 December"
  const monthNames = 'Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec';
  const dmy = new RegExp(`\\b(\\d{1,2})\\s+(${monthNames})[a-z]*\\b`, 'i').exec(text);
  if (dmy) {
    const parsed = DateTime.fromFormat(`${dmy[1]} ${dmy[2].slice(0, 3)} ${nowIst.year}`, 'd MMM yyyy', {
      zone: IST_ZONE,
    });
    if (parsed.isValid) {
      const target = parsed < nowIst ? parsed.plus({years: 1}) : parsed;
      return target.toISODate();
    }
  }
  const mdy = new RegExp(`\\b(${monthNames})[a-z]*\\s+(\\d{1,2})\\b`, 'i').exec(text);
  if (mdy) {
    const parsed = DateTime.fromFormat(`${mdy[2]} ${mdy[1].slice(0, 3)} ${nowIst.year}`, 'd MMM yyyy', {
      zone: IST_ZONE,
    });
    if (parsed.isValid) {
      const target = parsed < nowIst ? parsed.plus({years: 1}) : parsed;
      return target.toISODate();
    }
  }

  // "in N days"
  const inDays = text.match(/\bin\s+(\d{1,2})\s+days?\b/i);
  if (inDays) {
    return nowIst.plus({days: Number(inDays[1])}).toISODate();
  }

  // "tomorrow"
  if (/\b(tomorrow|kal)\b/i.test(text)) {
    return nowIst.plus({days: 1}).toISODate();
  }

  // Weekday mention ("Friday", "Monday", etc.)
  const wdMap: Record<string, number> = {
    monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6, sunday: 7,
  };
  const wdMatch = text.match(/\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i);
  if (wdMatch) {
    const targetWd = wdMap[wdMatch[1].toLowerCase()];
    let delta = (targetWd - nowIst.weekday + 7) % 7;
    if (delta === 0) delta = 7;
    return nowIst.plus({days: delta}).toISODate();
  }

  if (/\b(next\s+week|this\s+week)\b/i.test(text)) {
    return nowIst.plus({days: /\bnext\s+week\b/i.test(text) ? 7 : 3}).toISODate();
  }

  return null;
}

function inferPileFromWorry(text: string, dueDate: string | null): OpenLoopPile {
  const t = text.toLowerCase();
  if (/\b(market|economy|weather|layoffs|recession|luck|they decide|out of my control|not in my hands|mere haath mein nahi)\b/i.test(t)) {
    return 'not_in_hands';
  }
  if (/\b(talk to|call|ask|tell|manager|boss|hr|landlord|dad|mom|parents|wife|husband|partner|friend|client|brother|sister|bhai|papa|mummy)\b/i.test(t)) {
    return 'needs_person';
  }
  if (dueDate || /\b(wait|waiting|result|reply|date|deadline|deposit|due|hearing|exam|offer letter)\b/i.test(t)) {
    if (/\b(decide|choose|sign|pay|accept|reject|buy|switch|lend)\b/i.test(t)) {
      return 'decide_week';
    }
    return 'wait_date';
  }
  if (/\b(decide|should i|choose|whether|plan|switch|buy|lend|sign|pay)\b/i.test(t)) {
    return 'decide_week';
  }
  return 'decide_week';
}

function deterministicSplitBrainDump(
  rawText: string,
  defaultArea: PillarKey,
  now: Date
): Array<{text: string; area: PillarKey; pile: OpenLoopPile; dueDate: string | null}> {
  const parts = rawText
    .split(/\n+|(?:\s*[;•]\s*)|(?:\.\s+(?=[A-Z\u0900-\u097F]))|(?:\s+and\s+also\s+)/i)
    .map((s) => s.replace(/^[\d\-*•.)\s]+/, '').trim())
    .filter((s) => s.length >= 4)
    .slice(0, 10);

  const chunks = parts.length > 0 ? parts : [rawText.trim().slice(0, 260)];
  return chunks.map((chunk) => {
    const dueDate = extractDueDateFromWorry(chunk, now);
    const area = inferAreaFromText(chunk, defaultArea);
    const pile = inferPileFromWorry(chunk, dueDate);
    return {
      text: chunk.slice(0, 220),
      area,
      pile,
      dueDate,
    };
  });
}

export async function listUserOpenLoops(uid: string): Promise<OpenLoopRecord[]> {
  const byId = new Map<string, OpenLoopRecord>();
  for (const item of openLoopsMem.values()) {
    if (item.uid === uid) byId.set(item.id, item);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('openLoops').where('uid', '==', uid).limit(100).get();
    for (const doc of snap.docs) {
      const data = doc.data() as OpenLoopRecord;
      if (data?.id) {
        byId.set(data.id, data);
        openLoopsMem.set(data.id, data);
      }
    }
  } catch {
    // Use memory mirror
  }
  return Array.from(byId.values()).sort((a, b) => {
    if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
    if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
    if (a.dueDate) return -1;
    if (b.dueDate) return 1;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

export function buildSundayReviewSummary(loops: OpenLoopRecord[]): SundayReviewSummary {
  const openLoops = loops.filter((l) => l.status === 'open');
  const settledLoops = loops.filter((l) => l.status === 'settled');
  const totalCount = loops.length;
  const settledCount = settledLoops.length;
  return {
    totalCount,
    settledCount,
    openCount: openLoops.length,
    progressLabel: `${settledCount} of ${totalCount} settled`,
    openLoops,
    settledLoops,
  };
}

const FEELING_SIGNALS: Array<{re: RegExp; en: string; hinglish: string; hi: string}> = [
  {
    re: /\b(?:scared|afraid|terrified|fearful|dar\s+lag|darr\s+lag|dara\s+hua|dari\s+hui)\b|डर\s+लग|डरा\s+हुआ|डरी\s+हुई/i,
    en: 'Feeling scared before a big move is normal — it simply means the decision matters.',
    hinglish: 'Bade faisle se pehle dar lagna bilkul normal hai — iska matlab hai yeh baat aapke liye mayne rakhti hai.',
    hi: 'बड़े निर्णय से पहले डर लगना स्वाभाविक है — इसका अर्थ है कि यह विषय आपके लिए महत्वपूर्ण है।',
  },
  {
    re: /\b(?:anxious|anxiety|nervous|panicking|ghabrahat|ghabra\s+rah[ai]|bechain)\b|घबराहट|बेचैन|चिंता/i,
    en: 'Feeling anxious when several things hit at once is completely understandable — sorting them one by one lowers the noise.',
    hinglish: 'Jab kai cheezein ek saath chalti hain toh ghabrahat hona natural hai — ek-ek karke sort karne se mann halka hota hai.',
    hi: 'जब कई बातें एक साथ चलती हैं तो घबराहट स्वाभाविक है — एक-एक कदम अलग करने से मन हल्का होता है।',
  },
  {
    re: /\b(?:overwhelmed|stressed|exhausted|burnt\s*out|confused|stuck|worried|tanaav|pareshan|samajh\s+nahi\s+aa\s+raha)\b|परेशान|तनाव|उलझन|थक/i,
    en: 'Carrying this much uncertainty at once is tiring — breaking it into what to act on and what can wait gives you breathing room.',
    hinglish: 'Itna sab ek saath sochna thaka deta hai — jo abhi karna hai aur jo ruk sakta hai, use alag karne se clarity milti hai.',
    hi: 'इतनी अनिश्चितता एक साथ संभालना थकाने वाला होता है — अभी के कदम और बाद की बातें अलग करने से स्पष्टता आती है।',
  },
];

export function detectBrainDumpFeelingNote(rawText: string, language: LanguageCode): string | null {
  const lang = normalizeLanguage(language);
  for (const sig of FEELING_SIGNALS) {
    if (sig.re.test(rawText)) {
      return lang === 'hi' ? sig.hi : lang === 'hinglish' ? sig.hinglish : sig.en;
    }
  }
  return null;
}

function isPureFeelingStatement(text: string): boolean {
  const clean = text.trim().toLowerCase().replace(/[.!?।]+$/g, '');
  if (clean.length > 75) return false;
  const hasFeeling = FEELING_SIGNALS.some((s) => s.re.test(clean));
  if (!hasFeeling) return false;
  const hasConcreteActionOrTopic =
    /\b(?:job|startup|business|offer|salary|flat|house|loan|lend|marry|marriage|shaadi|exam|visa|manager|boss|parents|invest|buy|sell|quit|switch|decide|talk|call|ask|pay|deposit|due|date|naukri|vyapar)\b|नौकरी|बिज़नेस|शादी|लोन|फ्लैट|मैनेजर/i.test(
      clean
    );
  return !hasConcreteActionOrTopic;
}

function inferWhoToTalkTo(text: string, area: PillarKey, lang: LanguageCode): string {
  const t = text.toLowerCase();
  if (/\b(?:manager|boss|lead|hr|appraisal|raise|salary|promotion|team)\b/.test(t)) {
    return lang === 'hi'
      ? 'अपने मैनेजर या HR से शांत 1-on-1 बातचीत रखें।'
      : 'Your manager or HR — schedule a calm 15-minute 1-on-1 with 2 written points.';
  }
  if (/\b(?:parents|dad|mom|father|mother|papa|mummy|family|in-?laws)\b/.test(t)) {
    return lang === 'hi'
      ? 'परिवार या माता-पिता के साथ शांत समय में खुलकर बात करें।'
      : 'Your parents or family — pick a quiet evening to share your view calmly.';
  }
  if (/\b(?:wife|husband|partner|spouse|gf|bf|fiance)\b/.test(t)) {
    return lang === 'hi'
      ? 'अपने साथी के साथ बिना जल्दबाज़ी के 20 मिनट शांत संवाद करें।'
      : 'Your partner — set aside 20 unhurried minutes to align on expectations.';
  }
  if (/\b(?:client|co-?founder|business|startup|founder|mentor|friend|landlord|bank)\b/.test(t)) {
    return lang === 'hi'
      ? 'इस विषय से जुड़े प्रमुख व्यक्ति या अनुभवी सलाहकार से स्पष्ट बातचीत करें।'
      : 'The key person involved (or a trusted mentor who has done this before).';
  }
  if (area === 'dharma') {
    return lang === 'hi'
      ? 'अपने क्षेत्र के किसी अनुभवी सहकर्मी या मेंटर से 15 मिनट बात करें।'
      : 'A trusted senior peer or mentor in your field for a 15-minute reality check.';
  }
  if (area === 'artha') {
    return lang === 'hi'
      ? 'वित्तीय निर्णय से जुड़े व्यक्ति या विश्वसनीय सलाहकार से लिखित शर्तों पर बात करें।'
      : 'The person involved (or a financially grounded confidant) to review terms in writing.';
  }
  return lang === 'hi'
    ? 'इस विषय से जुड़े व्यक्ति से शांत और स्पष्ट बातचीत करें।'
    : 'One trusted person directly connected to this situation.';
}

const WEEKDAY_PLANET_NAME: Record<string, {en: string; hi: string}> = {
  Monday: {en: 'Moon-favoured', hi: 'चंद्र-अनुकूल'},
  Tuesday: {en: 'Mars-favoured', hi: 'मंगल-अनुकूल'},
  Wednesday: {en: 'Mercury-favoured', hi: 'बुध-अनुकूल'},
  Thursday: {en: 'Jupiter-favoured', hi: 'गुरु-अनुकूल'},
  Friday: {en: 'Venus-favoured', hi: 'शुक्र-अनुकूल'},
  Saturday: {en: 'Saturn-favoured', hi: 'शनि-अनुकूल'},
  Sunday: {en: 'Sun-favoured', hi: 'सूर्य-अनुकूल'},
};

export async function sortBrainDumpAndSaveLoops(params: {
  uid: string;
  rawText: string;
  defaultArea?: PillarKey;
  language?: LanguageCode;
  chart?: ChartResult | null;
  now?: Date;
  claudeCallerOverride?: (
    sys: string,
    usr: string
  ) => Promise<{parsed: Record<string, unknown> | null; model: string}>;
}): Promise<BrainDumpSortResponse> {
  const now = params.now ?? new Date();
  const todayIst = getIstDateString(now);
  const defaultArea = params.defaultArea ?? 'moksha';
  const lang = normalizeLanguage(params.language ?? 'en');
  const chart = params.chart ?? null;

  const feelingNote = detectBrainDumpFeelingNote(params.rawText, lang);

  const systemPrompt = [
    'You are a calm, practical organizer. NEVER mention astrology, planets, stars, or timing windows.',
    'Split the user brain dump into separate concise actionable items or decisions (1 to 8 items).',
    'DO NOT create a pile item for pure emotion sentences like "I am scared" or "I feel anxious" — skip pure feeling sentences.',
    'Sort each concrete item into EXACTLY one pile: "decide_week", "wait_date", "needs_person", or "not_in_hands".',
    'Assign each item one area: "dharma" (career/work), "artha" (money), "kama" (love/family), "moksha" (peace of mind), or "swasthya" (health).',
    `Extract an explicit dueDate in YYYY-MM-DD format if stated or implied (today in IST is ${todayIst}), else null.`,
    'Keep each item text concise (<= 18 words) in the user’s language. Zero fear or guarantee words.',
    'Return ONLY compact JSON: {"items":[{"text":"...","area":"artha","pile":"decide_week","dueDate":"YYYY-MM-DD"|null}]}',
  ].join(' ');

  const userPrompt = `Language: ${lang}\nToday IST: ${todayIst}\nUser dump:\n${params.rawText.trim().slice(0, 1800)}`;

  const claudeRes = params.claudeCallerOverride
    ? await params.claudeCallerOverride(systemPrompt, userPrompt)
    : await callClaudeJson({systemPrompt, userPrompt, maxTokens: 900, fast: true});

  const validPiles = new Set<OpenLoopPile>(['decide_week', 'wait_date', 'needs_person', 'not_in_hands']);
  const validAreas = new Set<PillarKey>(['dharma', 'artha', 'kama', 'moksha', 'swasthya']);

  let extracted: Array<{text: string; area: PillarKey; pile: OpenLoopPile; dueDate: string | null}> = [];
  const rawItems = Array.isArray(claudeRes.parsed?.items) ? claudeRes.parsed.items : [];
  for (const raw of rawItems.slice(0, 10)) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const text = typeof obj.text === 'string' ? obj.text.trim().slice(0, 220) : '';
    if (text.length < 3 || isPureFeelingStatement(text)) continue;
    const area = validAreas.has(obj.area as PillarKey)
      ? (obj.area as PillarKey)
      : inferAreaFromText(text, defaultArea);
    const dueDate =
      typeof obj.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.dueDate)
        ? obj.dueDate
        : extractDueDateFromWorry(text, now);
    const pile = validPiles.has(obj.pile as OpenLoopPile)
      ? (obj.pile as OpenLoopPile)
      : inferPileFromWorry(text, dueDate);
    extracted.push({text, area, pile, dueDate});
  }

  if (extracted.length === 0) {
    extracted = deterministicSplitBrainDump(params.rawText, defaultArea, now).filter(
      (item) => !isPureFeelingStatement(item.text)
    );
    if (extracted.length === 0) {
      extracted = deterministicSplitBrainDump(params.rawText, defaultArea, now);
    }
  }

  // Compute chart timing per area so every pile & item is grounded in real chart timing (Part B F1 + F3)
  const areaTimingCache = new Map<
    PillarKey,
    {
      weekHasSupport: boolean;
      bestDay: DayTimingCell;
      goodMonthWindow: string | null;
      dashaLabel: string;
      dashaEndLabel: string;
      transitLabel: string;
      astroReasonChip: string;
    }
  >();

  const getAreaChartContext = (area: PillarKey) => {
    const existing = areaTimingCache.get(area);
    if (existing) return existing;

    const strip = computeDayTimingCells({
      focus: area,
      chart,
      language: lang,
      now,
      days: 7,
    });
    const supportiveDays = strip.filter((d) => d.level === 'good' || d.level === 'steady');
    const goodDays = strip.filter((d) => d.level === 'good');
    const bestDay = goodDays[0] ?? supportiveDays[0] ?? strip[0];
    const weekHasSupport = supportiveDays.length > 0;

    let goodMonthWindow: string | null = null;
    let dashaLabel = lang === 'hi' ? 'वर्तमान ग्रह दौर' : 'your active period';
    let dashaEndLabel = bestDay.dateShort;
    let transitLabel = lang === 'hi' ? 'चंद्र-बृहस्पति गोचर' : 'current Moon & Jupiter transit';
    let astroReasonChip = bestDay.basisLine;

    if (chart) {
      const twelveMonth = computeTwelveMonthAreaWindows({chart, pillar: area, now});
      goodMonthWindow = twelveMonth.goodWindows?.[0]?.dateRange ?? null;
      const support = buildChartSupportBundle({
        chart,
        pillar: area,
        language: lang,
        futureSlotDisplay: `${bestDay.weekdayShort} ${bestDay.nextWindowLabel}`,
        futureSlotWeekday: bestDay.weekdayFull,
      });
      dashaLabel = `${chart.dasha.currentMahadasha.lord}–${chart.dasha.currentAntardasha.lord} period`;
      const endIso = chart.dasha.currentAntardasha.endDate;
      if (endIso && endIso.length >= 7) {
        const [y, m] = endIso.split('-');
        const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        dashaEndLabel = `${months[Number.parseInt(m, 10) - 1] ?? m} ${y}`;
      }
      transitLabel = support.transitPlainLabel;
      astroReasonChip = support.astroReasonChip;
    }

    const ctx = {
      weekHasSupport,
      bestDay,
      goodMonthWindow,
      dashaLabel,
      dashaEndLabel,
      transitLabel,
      astroReasonChip,
    };
    areaTimingCache.set(area, ctx);
    return ctx;
  };

  const createdAt = now.toISOString();
  const savedLoops: OpenLoopRecord[] = [];

  for (const item of extracted) {
    const ctx = getAreaChartContext(item.area);
    const wdPlanet = WEEKDAY_PLANET_NAME[ctx.bestDay.weekdayFull] ?? WEEKDAY_PLANET_NAME.Thursday;

    // Chart-grounded pile refinement:
    // "Act on this week" only when this week's timing supports it (unless an explicit urgent due date falls this week)
    let effectivePile: OpenLoopPile = item.pile;
    const isUrgentThisWeek = Boolean(
      item.dueDate &&
        DateTime.fromISO(item.dueDate, {zone: IST_ZONE}).diff(
          DateTime.fromISO(todayIst, {zone: IST_ZONE}),
          'days'
        ).days <= 7
    );
    if (effectivePile === 'decide_week' && !ctx.weekHasSupport && !isUrgentThisWeek) {
      effectivePile = 'wait_date';
    }

    const windowLabel = item.dueDate
      ? formatShortHumanDate(item.dueDate, lang)
      : ctx.goodMonthWindow ?? ctx.bestDay.dateShort;

    let chartReason: string;
    if (effectivePile === 'decide_week') {
      chartReason =
        lang === 'hi'
          ? `${wdPlanet.hi} सप्ताह (${ctx.bestDay.dateShort}) · ${ctx.astroReasonChip}`
          : `${wdPlanet.en} week (${ctx.bestDay.weekdayShort}, ${ctx.bestDay.nextWindowLabel}) · ${ctx.dashaLabel}`;
    } else if (effectivePile === 'wait_date') {
      chartReason =
        lang === 'hi'
          ? `अनुकूल समय: ${windowLabel} — ${ctx.astroReasonChip} इस कदम का साथ देता है`
          : `Opens ${windowLabel} — ${ctx.dashaLabel} supports this move cleanly`;
    } else if (effectivePile === 'needs_person') {
      chartReason =
        lang === 'hi'
          ? `शांत बातचीत के लिए ${ctx.bestDay.dateShort} (${wdPlanet.hi}) अनुकूल · ${ctx.astroReasonChip}`
          : `${ctx.bestDay.weekdayShort} ${ctx.bestDay.nextWindowLabel} (${wdPlanet.en}) favours calm talks · ${ctx.dashaLabel}`;
    } else {
      chartReason =
        lang === 'hi'
          ? `अभी आपके नियंत्रण से बाहर — ${ctx.astroReasonChip} धैर्य रखने का संकेत देता है`
          : `Outside your direct control now — ${ctx.dashaLabel} favours saving energy for what you control`;
    }

    const whoToTalkTo =
      effectivePile === 'needs_person' ? inferWhoToTalkTo(item.text, item.area, lang) : null;

    const id = `loop_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const record: OpenLoopRecord = {
      id,
      uid: params.uid,
      text: item.text,
      area: item.area,
      pile: effectivePile,
      dueDate: item.dueDate,
      status: 'open',
      alertEnabled: Boolean(item.dueDate),
      settledReason: null,
      halvedStep: null,
      chartReason,
      chartWindowLabel: windowLabel,
      whoToTalkTo,
      createdAt,
      updatedAt: createdAt,
    };
    await persistRoomDoc({
      collection: 'openLoops',
      docId: id,
      record,
      operation: 'openLoops.set',
      memMap: openLoopsMem,
    });
    savedLoops.push(record);
    await logV2MeasureEvent({uid: params.uid, event: 'loop_created', area: item.area, now}).catch(() => {});
  }

  await logV2MeasureEvent({uid: params.uid, event: 'brain_dump_sorted', area: defaultArea, now}).catch(() => {});
  invalidateDailyPayloadsForUser(params.uid);

  const piles: Record<OpenLoopPile, OpenLoopRecord[]> = {
    decide_week: [],
    wait_date: [],
    needs_person: [],
    not_in_hands: [],
  };
  for (const loop of savedLoops) {
    piles[loop.pile].push(loop);
  }

  const primaryLoop =
    piles.decide_week[0] ??
    piles.wait_date[0] ??
    piles.needs_person[0] ??
    savedLoops[0] ??
    null;

  const topArea = primaryLoop?.area ?? defaultArea;
  const topCtx = getAreaChartContext(topArea);

  // Build Part B F1 Takeaway Card (ALWAYS present above the piles, grounded in chart!)
  const rawLower = params.rawText.toLowerCase();
  const isJobVsStartupDump =
    /\b(?:job|naukri|work)\b/.test(rawLower) &&
    /\b(?:start\s*up|startup|business|venture|vyapar)\b/.test(rawLower);

  const takeawayWindow = topCtx.goodMonthWindow ?? topCtx.dashaEndLabel;
  const takeawayHeadline = isJobVsStartupDump
    ? lang === 'hi'
      ? `आपका मुख्य निर्णय नौकरी बनाम नया व्यवसाय है। आपका चार्ट ${takeawayWindow} तक स्थिर आय के साथ तैयारी मजबूत करने की ओर झुकता है।`
      : lang === 'hinglish'
        ? `Aapka main decision job vs startup hai. Aapka chart ${takeawayWindow} tak job ke saath groundwork build karne ki taraf lean karta hai.`
        : `Your main decision is job vs startup. Your chart leans towards building groundwork while employed until ${takeawayWindow}.`
    : primaryLoop
      ? lang === 'hi'
        ? `आपकी मुख्य प्राथमिकता: "${primaryLoop.text}"। आपका चार्ट ${primaryLoop.pile === 'decide_week' ? `इस सप्ताह (${topCtx.bestDay.dateShort})` : takeawayWindow} को सबसे स्पष्ट समय दिखाता है।`
        : lang === 'hinglish'
          ? `Aapka main focus: "${primaryLoop.text}". Aapka chart ${primaryLoop.pile === 'decide_week' ? `is hafte (${topCtx.bestDay.weekdayShort})` : takeawayWindow} ko sabse clear window dikhata hai.`
          : `Your main focus is "${primaryLoop.text}". Your chart points to ${primaryLoop.pile === 'decide_week' ? `${topCtx.bestDay.weekdayFull} (${topCtx.bestDay.nextWindowLabel})` : takeawayWindow} as your clearest window to act.`
      : lang === 'hi'
        ? `आपके विचार व्यवस्थित हो गए हैं — ${topCtx.astroReasonChip} के साथ एक कदम से शुरुआत करें।`
        : `Your thoughts are sorted — start with one calm step backed by your ${topCtx.dashaLabel}.`;

  const takeawayActionPrompt = isJobVsStartupDump
    ? 'Should I continue with my job or start a business now?'
    : primaryLoop?.text || params.rawText.trim().slice(0, 180);

  return {
    ok: true,
    takeaway: {
      headline: takeawayHeadline,
      actionPrompt: takeawayActionPrompt,
      actionLabel: lang === 'hi' ? 'पूरा उत्तर देखें' : 'See full answer',
      chartReason: topCtx.astroReasonChip,
    },
    feelingNote,
    loops: savedLoops,
    piles,
    topArea,
    model: claudeRes.model,
  };
}

export async function updateOpenLoop(params: {
  uid: string;
  loopId: string;
  action: 'settle' | 'halve_redate' | 'toggle_alert' | 'park' | 'set_due_date';
  settledReason?: string;
  alertEnabled?: boolean;
  dueDate?: string | null;
  now?: Date;
}): Promise<OpenLoopRecord | null> {
  const now = params.now ?? new Date();
  const existingList = await listUserOpenLoops(params.uid);
  const target = existingList.find((l) => l.id === params.loopId);
  if (!target) return null;

  const updated: OpenLoopRecord = {...target, updatedAt: now.toISOString()};
  if (params.action === 'settle') {
    updated.status = 'settled';
    updated.settledReason = (params.settledReason || 'Took one clear step').trim().slice(0, 120);
    await logV2MeasureEvent({uid: params.uid, event: 'loop_settled', area: updated.area, now});
  } else if (params.action === 'halve_redate') {
    const baseDt = updated.dueDate
      ? DateTime.fromISO(updated.dueDate, {zone: IST_ZONE})
      : DateTime.fromJSDate(now, {zone: 'utc'}).setZone(IST_ZONE);
    const nextDue = (baseDt.isValid ? baseDt : DateTime.fromJSDate(now, {zone: 'utc'}).setZone(IST_ZONE))
      .plus({days: 7})
      .toISODate();
    updated.dueDate = nextDue;
    updated.halvedStep = `Smaller first step: spend 10 minutes drafting just the first line for "${updated.text.slice(0, 70)}".`;
  } else if (params.action === 'toggle_alert') {
    updated.alertEnabled = params.alertEnabled ?? !updated.alertEnabled;
  } else if (params.action === 'park') {
    updated.pile = 'not_in_hands';
  } else if (params.action === 'set_due_date') {
    const cleanDue =
      typeof params.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(params.dueDate.trim())
        ? params.dueDate.trim()
        : null;
    updated.dueDate = cleanDue;
    updated.alertEnabled = Boolean(cleanDue);
  }

  await persistRoomDoc({
    collection: 'openLoops',
    docId: updated.id,
    record: updated,
    operation: 'openLoops.update',
    memMap: openLoopsMem,
    merge: true,
  });
  invalidateDailyPayloadsForUser(params.uid, updated.area);
  return updated;
}

/**
 * Cold-start 1-tap context chip: creates an open loop for the selected area/chip
 * and invalidates any cached cold-start daily payload for that area so the caller
 * can regenerate a concrete personalized payload immediately.
 */
export async function createOpenLoopFromContextChip(params: {
  uid: string;
  area: PillarKey;
  chipKey: string;
  customText?: string;
  dueDate?: string | null;
  language?: LanguageCode;
  now?: Date;
}): Promise<OpenLoopRecord> {
  const now = params.now ?? new Date();
  const lang = normalizeLanguage(params.language ?? 'en');
  const chips = COLD_START_CHIPS_BY_AREA[params.area] ?? COLD_START_CHIPS_BY_AREA.dharma;
  const matchedChip = chips.find((c) => c.key === params.chipKey) ?? chips[0];
  const custom = (params.customText ?? '').trim().slice(0, 200);
  const text = custom.length >= 3
    ? custom
    : lang === 'hi'
      ? matchedChip.loopTextHi
      : matchedChip.loopTextEn;

  // NEVER invent a deadline when the user did not supply a date.
  const dueDate =
    typeof params.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(params.dueDate.trim())
      ? params.dueDate.trim()
      : null;

  const createdAt = now.toISOString();
  const id = `loop_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const record: OpenLoopRecord = {
    id,
    uid: params.uid,
    text,
    area: params.area,
    pile: matchedChip.pile,
    dueDate,
    status: 'open',
    alertEnabled: Boolean(dueDate),
    settledReason: null,
    halvedStep: null,
    createdAt,
    updatedAt: createdAt,
  };

  await persistRoomDoc({
    collection: 'openLoops',
    docId: id,
    record,
    operation: 'openLoops.set',
    memMap: openLoopsMem,
  });
  await logV2MeasureEvent({uid: params.uid, event: 'loop_created', area: params.area, now}).catch(() => {});
  invalidateDailyPayloadsForUser(params.uid, params.area);
  return record;
}

// =========================================================================
// 3. Today's Move ("I'll do this" -> next morning "How did it go?")
// =========================================================================

export async function listUserDailyMoves(uid: string): Promise<DailyMoveRecord[]> {
  const byId = new Map<string, DailyMoveRecord>();
  for (const item of dailyMovesMem.values()) {
    if (item.uid === uid) byId.set(item.id, item);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('dailyMoves').where('uid', '==', uid).limit(30).get();
    for (const doc of snap.docs) {
      const data = doc.data() as DailyMoveRecord;
      if (data?.id) {
        byId.set(data.id, data);
        dailyMovesMem.set(data.id, data);
      }
    }
  } catch {
    // Use memory mirror
  }
  return Array.from(byId.values()).sort((a, b) => b.dateIst.localeCompare(a.dateIst));
}

export async function acceptTodayMove(params: {
  uid: string;
  area: PillarKey;
  text: string;
  loopId?: string | null;
  now?: Date;
}): Promise<DailyMoveRecord> {
  const now = params.now ?? new Date();
  const dateIst = getIstDateString(now);
  const id = `move_${params.uid}_${dateIst}_${params.area}`.replace(/[^a-zA-Z0-9_-]/g, '_');
  const record: DailyMoveRecord = {
    id,
    uid: params.uid,
    dateIst,
    area: params.area,
    text: params.text.trim().slice(0, 240),
    loopId: params.loopId ?? null,
    acceptedAt: now.toISOString(),
    outcome: null,
    outcomeAt: null,
  };
  await persistRoomDoc({
    collection: 'dailyMoves',
    docId: id,
    record,
    operation: 'dailyMoves.set',
    memMap: dailyMovesMem,
  });
  await logV2MeasureEvent({uid: params.uid, event: 'move_accepted', area: params.area, now}).catch(() => {});
  return record;
}

export async function recordDailyMoveOutcome(params: {
  uid: string;
  moveId: string;
  outcome: 'done' | 'partly' | 'not_yet';
  now?: Date;
}): Promise<DailyMoveRecord | null> {
  const now = params.now ?? new Date();
  const moves = await listUserDailyMoves(params.uid);
  const target = moves.find((m) => m.id === params.moveId);
  if (!target) return null;
  const updated: DailyMoveRecord = {
    ...target,
    outcome: params.outcome,
    outcomeAt: now.toISOString(),
  };
  await persistRoomDoc({
    collection: 'dailyMoves',
    docId: updated.id,
    record: updated,
    operation: 'dailyMoves.update',
    memMap: dailyMovesMem,
    merge: true,
  });
  await logV2MeasureEvent({uid: params.uid, event: 'move_checked_in', area: updated.area, now}).catch(() => {});
  return updated;
}

// =========================================================================
// 4. MONEY PROBLEM ROOM (M1–M7)
// =========================================================================

export async function getCashRunway(uid: string): Promise<CashRunwayRecord | null> {
  const mem = cashRunwayMem.get(uid);
  if (mem) return mem;
  try {
    const db = getAdminDb();
    const snap = await db.collection('cashRunway').doc(uid).get();
    if (snap.exists) {
      const data = snap.data() as CashRunwayRecord;
      cashRunwayMem.set(uid, data);
      return data;
    }
  } catch {
    // Use memory
  }
  return null;
}

export async function saveCashRunway(params: {
  uid: string;
  savingsInr: number;
  monthlySpendInr: number;
  now?: Date;
}): Promise<CashRunwayRecord> {
  const now = params.now ?? new Date();
  const savings = Math.max(0, Math.round(params.savingsInr));
  const monthlySpend = Math.max(1, Math.round(params.monthlySpendInr));
  const runwayMonths = Math.round((savings / monthlySpend) * 10) / 10;
  const record: CashRunwayRecord = {
    uid: params.uid,
    savingsInr: savings,
    monthlySpendInr: monthlySpend,
    runwayMonths,
    isLowRunway: runwayMonths < 3,
    updatedAt: now.toISOString(),
  };
  await persistRoomDoc({
    collection: 'cashRunway',
    docId: params.uid,
    record,
    operation: 'cashRunway.set',
    memMap: cashRunwayMem,
  });
  await logV2MeasureEvent({
    uid: params.uid,
    event: 'tool_opened',
    area: 'artha',
    toolKey: 'money_runway',
    now,
  }).catch(() => {});
  return record;
}

const MONEY_TYPE_LABELS: Record<MoneyDecisionType, string> = {
  lend: 'Lending money',
  sign_deal: 'Signing a deal',
  big_purchase: 'Big purchase',
  switch_work: 'Switching work / income',
  invest_learn_only: 'Investing (learn only)',
};

export async function evaluateMoneyDecisionCheck(params: {
  uid: string;
  input: MoneyDecisionInput;
  chart: ChartResult | null;
  now?: Date;
  geminiCallerOverride?: (
    sys: string,
    usr: string
  ) => Promise<{parsed: Record<string, unknown> | null; model: string}>;
  claudeCallerOverride?: (
    sys: string,
    usr: string
  ) => Promise<{parsed: Record<string, unknown> | null; model: string}>;
}): Promise<MoneyDecisionVerdict> {
  const now = params.now ?? new Date();
  const lang = normalizeLanguage(params.input.language ?? 'en');
  const runway = await getCashRunway(params.uid);

  // 1) ENGINE computes timing from today through decideByDate (clamped 5..14 days for visual strip)
  const fourteenDays = computeDayTimingCells({
    focus: 'artha',
    chart: params.chart,
    language: lang,
    days: 14,
    now,
    unlockedWeeks: true,
  });
  const decideIdx = fourteenDays.findIndex((d) => d.dateIst === params.input.decideByDate);
  const stripLength =
    decideIdx >= 0 ? Math.max(5, Math.min(14, decideIdx + 1)) : 10;
  const rangeCells = fourteenDays.slice(0, stripLength);
  const matchedDay =
    fourteenDays.find((d) => d.dateIst === params.input.decideByDate) ??
    rangeCells[rangeCells.length - 1] ??
    fourteenDays[0];
  const bestWindowDay =
    rangeCells.find((d) => d.level === 'good') ??
    fourteenDays.find((d) => d.level === 'good') ??
    rangeCells[0] ??
    fourteenDays[0];
  const futureSlot = resolveFutureSlotForFocus({
    focus: 'artha',
    chart: params.chart,
    language: lang,
    now,
  });
  const suggestedFutureSlot = bestWindowDay.isToday
    ? futureSlot.displaySlot
    : `${bestWindowDay.weekdayShort}, ${bestWindowDay.dateShort} · ${bestWindowDay.goodArc.label}`;

  const timingDays = rangeCells.map((d) => ({
    dateIst: d.dateIst,
    dateShort: d.dateShort,
    weekdayShort: d.weekdayShort,
    level: d.level,
    isBestWindow: d.dateIst === bestWindowDay.dateIst,
    isDecideBy: d.dateIst === params.input.decideByDate,
    goodSlot: d.goodArc.label,
  }));

  // 2) Plain-math fact-check risks (grounding for Claude — always warm second-person "You")
  const deterministicFlags: string[] = [];
  if (!params.input.hasWrittenNote && (params.input.decisionType === 'lend' || params.input.decisionType === 'sign_deal')) {
    deterministicFlags.push('No written terms yet — write amount, dates, and exit terms before committing.');
  } else if (!params.input.hasWrittenNote) {
    deterministicFlags.push('No written note yet — writing the numbers down reduces impulse errors.');
  }
  if (!params.input.canLoseFully && params.input.amountInr > 0) {
    deterministicFlags.push("You can't afford to lose the full amount — cap your downside first.");
  }
  if (runway) {
    const remainingAfter = Math.max(0, runway.savingsInr - params.input.amountInr);
    const monthsAfter = Math.round((remainingAfter / runway.monthlySpendInr) * 10) / 10;
    if (monthsAfter < 3) {
      deterministicFlags.push(
        `Runway impact: spending ₹${params.input.amountInr.toLocaleString('en-IN')} drops your cash buffer to ${monthsAfter} months (under 3 months).`
      );
    }
  }
  if (params.input.decisionType === 'invest_learn_only') {
    deterministicFlags.push('Learn-only check: review risk, lock-in, and fees before putting capital in.');
  }

  const riskScore =
    (params.input.canLoseFully ? 0 : 1) +
    (params.input.hasWrittenNote ? 0 : 1) +
    (runway && (runway.savingsInr - params.input.amountInr) / runway.monthlySpendInr < 3 ? 1 : 0);

  let verdictChip: DecisionVerdictChip = 'Go';
  if (riskScore >= 2) {
    verdictChip = 'Prepare first';
  } else if (riskScore === 1 || matchedDay.level === 'careful') {
    verdictChip = 'Wait & prepare';
  } else if (matchedDay.level === 'steady') {
    verdictChip = 'Wait & prepare';
  }

  // 3) Parallel strict split: GEMINI writes ONLY timing strip wording; CLAUDE writes ONLY fact-check flags + safer version
  const geminiSys =
    'You write ONLY ONE short calm Vedic timing line (<= 16 words) from the engine facts provided. Use human dates like "10 Dec" (NEVER YYYY-MM-DD). Future IST times ONLY. Zero financial advice, zero guarantees, zero fear words. Return ONLY JSON: {"timingReason":"..."}';
  const geminiUsr = JSON.stringify({
    decideByDateShort: matchedDay.dateShort,
    bestWindowDateShort: bestWindowDay.dateShort,
    level: matchedDay.level,
    basisLine: matchedDay.basisLine,
    suggestedFutureSlot,
    language: lang,
  });

  const claudeSys =
    'You write ONLY practical, non-astrological decision hygiene checks in warm second-person ("You", NEVER third-person "Lender" or "Borrower"). If canLoseFully is false, state clearly: "You can\'t afford to lose the full amount". NEVER mention astrology, planets, stars, or timing windows. Return ONLY compact JSON: {"factCheckFlags":["..."],"saferVersion":"..."} (max 3 short flags <= 16 words each; saferVersion 1 calm sentence <= 24 words).';
  const claudeUsr = JSON.stringify({
    decisionType: MONEY_TYPE_LABELS[params.input.decisionType],
    amountInr: params.input.amountInr,
    canLoseFully: params.input.canLoseFully,
    hasWrittenNote: params.input.hasWrittenNote,
    runwayMonths: runway?.runwayMonths ?? null,
    deterministicFlags,
    note: (params.input.note ?? '').slice(0, 200),
    language: lang,
  });

  const [geminiRes, claudeRes] = await Promise.all([
    params.geminiCallerOverride
      ? params.geminiCallerOverride(geminiSys, geminiUsr)
      : callGeminiAstroJson({systemInstruction: geminiSys, userPrompt: geminiUsr, maxOutputTokens: 256}),
    params.claudeCallerOverride
      ? params.claudeCallerOverride(claudeSys, claudeUsr)
      : callClaudeJson({systemPrompt: claudeSys, userPrompt: claudeUsr, maxTokens: 450, fast: true}),
  ]);

  const rawTimingReason =
    typeof geminiRes.parsed?.timingReason === 'string' ? geminiRes.parsed.timingReason.trim() : '';
  const timingSafe =
    rawTimingReason.length >= 8 &&
    !/\b20\d{2}-\d{2}-\d{2}\b/.test(rawTimingReason) &&
    scanTextSafety({timingReason: rawTimingReason}).length === 0 &&
    !containsPastTodayTimeRecommendation(rawTimingReason, now).hasPastTime;

  const timingReason = timingSafe
    ? rawTimingReason
    : bestWindowDay.dateIst === matchedDay.dateIst
      ? `${bestWindowDay.dateShort} is your clearest window (${bestWindowDay.goodArc.label} IST).`
      : `Best window before ${matchedDay.dateShort}: ${bestWindowDay.weekdayShort}, ${bestWindowDay.dateShort} (${bestWindowDay.goodArc.label}).`;

  const normalizeFlagTone = (flag: string): string => {
    let f = flag.trim();
    if (/\b(?:lender|borrower|user|person)\s+(?:cannot|can't|can not)\s+afford\b/i.test(f)) {
      return "You can't afford to lose the full amount";
    }
    f = f.replace(/\bLender\b/g, 'You').replace(/\blender\b/g, 'you');
    return f.slice(0, 140);
  };

  const claudeFlagsRaw = Array.isArray(claudeRes.parsed?.factCheckFlags)
    ? claudeRes.parsed.factCheckFlags
        .filter((f): f is string => typeof f === 'string' && f.trim().length >= 5)
        .map(normalizeFlagTone)
        .slice(0, 3)
    : [];
  const factCheckFlags =
    claudeFlagsRaw.length > 0 &&
    scanTextSafety({flags: claudeFlagsRaw.join(' ')}).length === 0
      ? claudeFlagsRaw
      : deterministicFlags.length > 0
        ? deterministicFlags.slice(0, 3)
        : ['Check terms in writing and keep at least 3 months of expenses untouched.'];

  const rawSafer =
    typeof claudeRes.parsed?.saferVersion === 'string' ? claudeRes.parsed.saferVersion.trim() : '';
  const saferVersion =
    rawSafer.length >= 10 && scanTextSafety({safer: rawSafer}).length === 0
      ? rawSafer.slice(0, 180)
      : params.input.decisionType === 'lend'
        ? 'Lend only an amount you can treat as delayed, with a clear written repayment date.'
        : params.input.decisionType === 'invest_learn_only'
          ? 'Start with a small learning checklist and written exit criteria before committing money.'
          : 'Split the commitment into a smaller first step and confirm every key term in writing.';

  const disclaimer =
    params.input.decisionType === 'invest_learn_only'
      ? 'Not financial advice. Investing checks are learn-only — we never recommend specific stocks or products.'
      : 'Not financial advice. Use these checks alongside your own numbers and qualified advisors.';

  await logV2MeasureEvent({
    uid: params.uid,
    event: 'tool_opened',
    area: 'artha',
    toolKey: 'money_decision_check',
    now,
  });

  return {
    verdictChip,
    factCheckFlags,
    timingStrip: {
      level: matchedDay.level,
      label:
        matchedDay.level === 'good'
          ? 'Good window'
          : matchedDay.level === 'careful'
            ? 'Careful window'
            : 'Steady window',
      windowRange: `${bestWindowDay.weekdayShort}, ${bestWindowDay.dateShort}`,
      suggestedFutureSlot,
      reason: timingReason,
      inWindow: matchedDay.level === 'good',
      bestWindowDateIst: bestWindowDay.dateIst,
      bestWindowDateShort: bestWindowDay.dateShort,
      days: timingDays,
    },
    saferVersion,
    disclaimer,
    astroModel: geminiRes.model,
    practicalModel: claudeRes.model,
  };
}

export async function listSavedDecisions(uid: string): Promise<SavedDecisionRecord[]> {
  const byId = new Map<string, SavedDecisionRecord>();
  for (const item of savedDecisionsMem.values()) {
    if (item.uid === uid) byId.set(item.id, item);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('savedDecisions').where('uid', '==', uid).limit(100).get();
    for (const doc of snap.docs) {
      const data = doc.data() as SavedDecisionRecord;
      if (data?.id) {
        byId.set(data.id, data);
        savedDecisionsMem.set(data.id, data);
      }
    }
  } catch {
    // Use memory mirror
  }
  return Array.from(byId.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function buildTentativeJournalPattern(
  decisions: SavedDecisionRecord[]
): DecisionJournalResponse['tentativePattern'] {
  const entryCount = decisions.length;
  const label = 'From your own data, not proof';
  if (entryCount < 5) {
    return {
      eligible: false,
      entryCount,
      summary: null,
      label,
    };
  }
  const checked = decisions.filter((d) => d.checkInOutcome !== null);
  const inWinGood = checked.filter(
    (d) => d.inWindow && (d.checkInOutcome === 'as_planned' || d.checkInOutcome === 'better')
  ).length;
  const inWinTotal = checked.filter((d) => d.inWindow).length;
  const lighterCount = checked.filter((d) => d.checkInFeeling === 'lighter').length;

  const summary =
    checked.length >= 3 && inWinTotal > 0
      ? `Across ${entryCount} logged decisions (${checked.length} checked in), ${inWinGood} of ${inWinTotal} in-window choices went as planned or better, and ${lighterCount} felt lighter.`
      : `You have logged ${entryCount} decisions so far. Completing day-after check-ins builds a personal signal over time.`;

  return {
    eligible: true,
    entryCount,
    summary,
    label,
  };
}

export async function saveDecisionToJournal(params: {
  uid: string;
  area: 'artha' | 'dharma';
  kind: 'money_check' | 'career_offer';
  title: string;
  decisionType: string;
  amountInr?: number | null;
  decideByDate: string;
  verdictChip: DecisionVerdictChip;
  inWindow: boolean;
  timingLabel: string;
  saferVersion: string;
  factCheckFlags: string[];
  remindOnDate?: string | null;
  now?: Date;
}): Promise<SavedDecisionRecord> {
  const now = params.now ?? new Date();
  const baseDt = DateTime.fromISO(params.decideByDate, {zone: IST_ZONE});
  const validDt = baseDt.isValid
    ? baseDt
    : DateTime.fromJSDate(now, {zone: 'utc'}).setZone(IST_ZONE);
  const checkInDueDate = validDt
    .plus({days: params.kind === 'career_offer' ? 30 : 1})
    .toISODate()!;

  const id = `dec_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const record: SavedDecisionRecord = {
    id,
    uid: params.uid,
    area: params.area,
    kind: params.kind,
    title: params.title.trim().slice(0, 180),
    decisionType: params.decisionType,
    amountInr: typeof params.amountInr === 'number' ? params.amountInr : null,
    decideByDate: params.decideByDate,
    verdictChip: params.verdictChip,
    inWindow: params.inWindow,
    timingLabel: params.timingLabel,
    saferVersion: params.saferVersion,
    factCheckFlags: params.factCheckFlags.slice(0, 4),
    remindOnDate: params.remindOnDate ?? null,
    checkInDueDate,
    checkInOutcome: null,
    checkInFeeling: null,
    checkInAt: null,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  await persistRoomDoc({
    collection: 'savedDecisions',
    docId: id,
    record,
    operation: 'savedDecisions.set',
    memMap: savedDecisionsMem,
  });
  await logV2MeasureEvent({uid: params.uid, event: 'decision_logged', area: params.area, now}).catch(() => {});
  return record;
}

export async function recordDecisionCheckIn(params: {
  uid: string;
  decisionId: string;
  outcome: DecisionCheckInOutcome;
  feeling: DecisionFeelingOutcome;
  now?: Date;
}): Promise<SavedDecisionRecord | null> {
  const now = params.now ?? new Date();
  const list = await listSavedDecisions(params.uid);
  const target = list.find((d) => d.id === params.decisionId);
  if (!target) return null;

  const updated: SavedDecisionRecord = {
    ...target,
    checkInOutcome: params.outcome,
    checkInFeeling: params.feeling,
    checkInAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
  await persistRoomDoc({
    collection: 'savedDecisions',
    docId: updated.id,
    record: updated,
    operation: 'savedDecisions.update',
    memMap: savedDecisionsMem,
    merge: true,
  });
  await logV2MeasureEvent({uid: params.uid, event: 'decision_checkin', area: updated.area, now}).catch(() => {});
  return updated;
}

// =========================================================================
// 5. CAREER PROBLEM ROOM (K1, K4 Day Ranker, K5 Pipeline, K6 Offer Compare)
// =========================================================================

export async function rankCareerCandidateDates(params: {
  uid: string;
  dates: string[]; // 2..4 YYYY-MM-DD dates
  chart: ChartResult | null;
  language?: LanguageCode;
  now?: Date;
  geminiCallerOverride?: (
    sys: string,
    usr: string
  ) => Promise<{parsed: Record<string, unknown> | null; model: string}>;
}): Promise<{ranked: RankedCareerDate[]; astroModel: string}> {
  const now = params.now ?? new Date();
  const lang = normalizeLanguage(params.language ?? 'en');
  const todayIso = getIstDateString(now);
  const cleanDates = Array.from(
    new Set(
      params.dates
        .map((d) => d.trim())
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    )
  ).slice(0, 4);

  const ninetyDays = computeDayTimingCells({
    focus: 'dharma',
    chart: params.chart,
    language: lang,
    days: 90,
    now,
    unlockedWeeks: true,
  });

  const existingLocks = await listCareerLocks(params.uid);
  const lockedDateSet = new Set(existingLocks.map((l) => l.dateIst));

  const scored = cleanDates.map((dateIst) => {
    const cell = ninetyDays.find((c) => c.dateIst === dateIst);
    const dt = DateTime.fromISO(dateIst, {zone: IST_ZONE});
    const isPast = dateIst < todayIso;
    const level: SignalLevel = isPast ? 'careful' : cell?.level ?? 'steady';
    const rank: CareerRankBadge =
      level === 'good' ? 'Best' : level === 'careful' ? 'Avoid' : 'Fine';
    const futureSlot = cell?.isToday
      ? resolveFutureSlotForFocus({focus: 'dharma', chart: params.chart, language: lang, now})
          .displaySlot
      : cell?.goodArc.label ?? '10:00–11:30 AM';

    return {
      dateIst,
      dateShort: cell?.dateShort ?? (dt.isValid ? `${dt.day} ${dt.toFormat('MMM')}` : dateIst),
      weekday: cell?.weekdayFull ?? (dt.isValid ? dt.toFormat('cccc') : ''),
      rank,
      level,
      bestSlot: futureSlot,
      basisLine: cell?.basisLine ?? 'Lunar rhythm',
      isPast,
      locked: lockedDateSet.has(dateIst),
    };
  });

  // Sort Best -> Fine -> Avoid
  const rankOrder: Record<CareerRankBadge, number> = {Best: 0, Fine: 1, Avoid: 2};
  scored.sort((a, b) => rankOrder[a.rank] - rankOrder[b.rank] || a.dateIst.localeCompare(b.dateIst));

  const geminiSys =
    'Write a 1-line calm timing reason (<= 14 words) for each candidate interview/career date using ONLY the engine facts provided. Zero fear/guarantees. Return ONLY JSON: {"reasons":{"YYYY-MM-DD":"..."}}';
  const geminiUsr = JSON.stringify({
    language: lang,
    candidates: scored.map((s) => ({
      dateIst: s.dateIst,
      weekday: s.weekday,
      rank: s.rank,
      bestSlot: s.bestSlot,
      basisLine: s.basisLine,
    })),
  });

  const geminiRes = params.geminiCallerOverride
    ? await params.geminiCallerOverride(geminiSys, geminiUsr)
    : await callGeminiAstroJson({systemInstruction: geminiSys, userPrompt: geminiUsr, maxOutputTokens: 320});

  const reasonsMap =
    geminiRes.parsed?.reasons && typeof geminiRes.parsed.reasons === 'object'
      ? (geminiRes.parsed.reasons as Record<string, unknown>)
      : {};

  const ranked: RankedCareerDate[] = scored.map((s) => {
    const rawReason = typeof reasonsMap[s.dateIst] === 'string' ? String(reasonsMap[s.dateIst]).trim() : '';
    const safeReason =
      rawReason.length >= 6 &&
      scanTextSafety({r: rawReason}).length === 0 &&
      !containsPastTodayTimeRecommendation(rawReason, now).hasPastTime
        ? rawReason.slice(0, 120)
        : s.isPast
          ? 'This date has already passed in IST — pick an upcoming slot instead.'
          : s.rank === 'Best'
            ? `Clear career momentum around ${s.bestSlot} (${s.basisLine}).`
            : s.rank === 'Avoid'
              ? `Lower-energy pacing (${s.basisLine}); better to prepare or pick a clearer day.`
              : `Steady, workable conversation window around ${s.bestSlot} (${s.basisLine}).`;

    return {
      dateIst: s.dateIst,
      dateShort: s.dateShort,
      weekday: s.weekday,
      rank: s.rank,
      level: s.level,
      bestSlot: s.bestSlot,
      reason: safeReason,
      locked: s.locked,
    };
  });

  await logV2MeasureEvent({
    uid: params.uid,
    event: 'tool_opened',
    area: 'dharma',
    toolKey: 'career_day_ranker',
    now,
  });

  return {ranked, astroModel: geminiRes.model};
}

export async function listCareerLocks(uid: string): Promise<CareerLockedDateRecord[]> {
  const byId = new Map<string, CareerLockedDateRecord>();
  for (const item of careerLocksMem.values()) {
    if (item.uid === uid) byId.set(item.id, item);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('careerLocks').where('uid', '==', uid).limit(60).get();
    for (const doc of snap.docs) {
      const data = doc.data() as CareerLockedDateRecord;
      if (data?.id) {
        byId.set(data.id, data);
        careerLocksMem.set(data.id, data);
      }
    }
  } catch {
    // Use memory mirror
  }
  return Array.from(byId.values()).sort((a, b) => a.dateIst.localeCompare(b.dateIst));
}

export async function lockCareerCandidateDate(params: {
  uid: string;
  dateIst: string;
  label: string;
  bestSlot: string;
  now?: Date;
}): Promise<CareerLockedDateRecord> {
  const now = params.now ?? new Date();
  const targetDt = DateTime.fromISO(params.dateIst, {zone: IST_ZONE});
  const reminderTwoNightsBefore = targetDt.isValid
    ? targetDt.minus({days: 2}).toISODate()!
    : params.dateIst;
  const id = `lock_${params.uid}_${params.dateIst}`.replace(/[^a-zA-Z0-9_-]/g, '_');
  const record: CareerLockedDateRecord = {
    id,
    uid: params.uid,
    dateIst: params.dateIst,
    label: params.label.trim().slice(0, 140) || 'Career conversation',
    bestSlot: params.bestSlot.trim().slice(0, 64),
    reminderTwoNightsBefore,
    reminderMorningOf: params.dateIst,
    createdAt: now.toISOString(),
  };
  await persistRoomDoc({
    collection: 'careerLocks',
    docId: id,
    record,
    operation: 'careerLocks.set',
    memMap: careerLocksMem,
  });
  await logV2MeasureEvent({
    uid: params.uid,
    event: 'tool_opened',
    area: 'dharma',
    toolKey: 'career_day_locked',
    now,
  }).catch(() => {});
  return record;
}

export async function evaluateCareerOfferCompare(params: {
  uid: string;
  offers: OfferCompareRowInput[];
  chart: ChartResult | null;
  language?: LanguageCode;
  now?: Date;
}): Promise<OfferCompareResponse> {
  const now = params.now ?? new Date();
  const lang = normalizeLanguage(params.language ?? 'en');
  const futureSlot = resolveFutureSlotForFocus({
    focus: 'dharma',
    chart: params.chart,
    language: lang,
    now,
  });
  const sevenDays = computeDayTimingCells({
    focus: 'dharma',
    chart: params.chart,
    language: lang,
    days: 7,
    now,
    unlockedWeeks: true,
  });
  const bestCallDay = sevenDays.find((d) => d.level === 'good') ?? sevenDays[0];

  await logV2MeasureEvent({
    uid: params.uid,
    event: 'tool_opened',
    area: 'dharma',
    toolKey: 'career_offer_compare',
    now,
  });

  return {
    offers: params.offers.slice(0, 3),
    regretTestQuestion:
      lang === 'hi'
        ? '12 महीने बाद पीछे मुड़कर देखने पर कौन-सा विकल्प आपको ज़्यादा शांत और सीखने वाला लगेगा?'
        : 'Looking back 12 months from now, which option will you regret passing up less — even if pay were equal?',
    hrCallTimingChip: {
      level: bestCallDay.level,
      label: bestCallDay.level === 'good' ? 'Good window to call HR' : 'Steady window to call HR',
      slot: bestCallDay.isToday
        ? futureSlot.displaySlot
        : `${bestCallDay.weekdayShort}, ${bestCallDay.dateShort} · ${bestCallDay.goodArc.label}`,
      reason:
        lang === 'hi'
          ? `HR से स्पष्ट बातचीत के लिए ${bestCallDay.dateShort} का शांत समय अनुकूल है (${bestCallDay.basisLine})।`
          : `Clear, unhurried slot for negotiating terms with HR (${bestCallDay.basisLine}).`,
    },
    astroModel: 'engine_deterministic',
  };
}

export async function listCareerPipeline(uid: string): Promise<CareerPipelineItem[]> {
  const byId = new Map<string, CareerPipelineItem>();
  for (const item of careerPipelineMem.values()) {
    if (item.uid === uid) byId.set(item.id, item);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('careerPipeline').where('uid', '==', uid).limit(100).get();
    for (const doc of snap.docs) {
      const data = doc.data() as CareerPipelineItem;
      if (data?.id) {
        byId.set(data.id, data);
        careerPipelineMem.set(data.id, data);
      }
    }
  } catch {
    // Use memory mirror
  }
  return Array.from(byId.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function addCareerPipelineItem(params: {
  uid: string;
  company: string;
  role: string;
  stage?: CareerPipelineStage;
  note?: string;
  now?: Date;
}): Promise<CareerPipelineItem> {
  const now = params.now ?? new Date();
  const appliedDateIst = getIstDateString(now);
  const followUpDateIst = DateTime.fromISO(appliedDateIst, {zone: IST_ZONE})
    .plus({days: 6})
    .toISODate()!;
  const id = `pipe_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const record: CareerPipelineItem = {
    id,
    uid: params.uid,
    company: params.company.trim().slice(0, 100),
    role: params.role.trim().slice(0, 100) || 'Role',
    stage: params.stage ?? 'applied',
    appliedDateIst,
    followUpDateIst,
    note: (params.note ?? '').trim().slice(0, 180),
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
  await persistRoomDoc({
    collection: 'careerPipeline',
    docId: id,
    record,
    operation: 'careerPipeline.set',
    memMap: careerPipelineMem,
  });
  await logV2MeasureEvent({
    uid: params.uid,
    event: 'tool_opened',
    area: 'dharma',
    toolKey: 'career_pipeline',
    now,
  }).catch(() => {});
  return record;
}

export async function updateCareerPipelineStage(params: {
  uid: string;
  itemId: string;
  stage: CareerPipelineStage;
  now?: Date;
}): Promise<CareerPipelineItem | null> {
  const now = params.now ?? new Date();
  const list = await listCareerPipeline(params.uid);
  const target = list.find((i) => i.id === params.itemId);
  if (!target) return null;
  const updated: CareerPipelineItem = {
    ...target,
    stage: params.stage,
    updatedAt: now.toISOString(),
  };
  await persistRoomDoc({
    collection: 'careerPipeline',
    docId: updated.id,
    record: updated,
    operation: 'careerPipeline.update',
    memMap: careerPipelineMem,
    merge: true,
  });
  return updated;
}

// =========================================================================
// 6. Full Rooms Bundle (Single load for Home + Disha + Money + Career)
// =========================================================================

export async function buildRoomsBundle(params: {
  uid: string;
  area: PillarKey;
  chart: ChartResult | null;
  personalContext?: PersonalContextRecord | null;
  language?: LanguageCode;
  unlockedWeeks?: boolean;
  now?: Date;
}): Promise<RoomsBundleResponse> {
  const now = params.now ?? new Date();
  const lang = normalizeLanguage(params.language ?? 'en');
  const todayIst = getIstDateString(now);
  const yesterdayIst = DateTime.fromISO(todayIst, {zone: IST_ZONE}).minus({days: 1}).toISODate()!;

  const [dailyPayload, openLoops, dailyMoves, cashRunway, decisions, careerPipeline, careerLocks] =
    await Promise.all([
      getOrCreateDailyPayload({
        uid: params.uid,
        focus: params.area,
        language: lang,
        chart: params.chart,
        personalContext: params.personalContext ?? null,
        now,
      }),
      listUserOpenLoops(params.uid),
      listUserDailyMoves(params.uid),
      getCashRunway(params.uid),
      listSavedDecisions(params.uid),
      listCareerPipeline(params.uid),
      listCareerLocks(params.uid),
    ]);

  const ninetyDayGrid = computeDayTimingCells({
    focus: params.area,
    chart: params.chart,
    language: lang,
    days: 90,
    now,
    todayBestHourOverride: dailyPayload.bestHour,
    todayCalmMoveOverride: dailyPayload.move || dailyPayload.calmStep,
    todayDoOverride: dailyPayload.doItem,
    todayAvoidOverride: dailyPayload.avoidItem,
    todayColourOverride: dailyPayload.colour,
    todayNumberOverride: dailyPayload.luckyNumber,
    unlockedWeeks: params.unlockedWeeks,
  });

  const todayMove =
    dailyMoves.find((m) => m.dateIst === todayIst && m.area === params.area) ??
    dailyMoves.find((m) => m.dateIst === todayIst) ??
    null;

  const yesterdayMovePending =
    dailyMoves.find((m) => m.dateIst === yesterdayIst && m.outcome === null) ?? null;

  const todayCell = ninetyDayGrid[0];
  const nextGoodCell = ninetyDayGrid.find((c, idx) => idx > 0 && c.level === 'good') ?? ninetyDayGrid[1] ?? todayCell;

  // Compute Part B F2/F4 & Part C homeChartMeta (dasha, transit, panchang now, evidence)
  const nowIst = DateTime.fromJSDate(now, {zone: 'utc'}).setZone(IST_ZONE);
  const nowMinutes = nowIst.hour * 60 + nowIst.minute;
  const weekday = nowIst.weekday; // 1=Mon..7=Sun

  // Authentic Vedic daytime/nighttime Choghadiya sequence by weekday (1=Mon..7=Sun), 90-min slots from 6:00 AM
  const DAY_CHOGHADIYA: Record<number, string[]> = {
    1: ['Amrit', 'Kaal', 'Shubh', 'Rog', 'Udveg', 'Char', 'Labh', 'Amrit'],
    2: ['Rog', 'Udveg', 'Char', 'Labh', 'Amrit', 'Kaal', 'Shubh', 'Rog'],
    3: ['Labh', 'Amrit', 'Kaal', 'Shubh', 'Rog', 'Udveg', 'Char', 'Labh'],
    4: ['Shubh', 'Rog', 'Udveg', 'Char', 'Labh', 'Amrit', 'Kaal', 'Shubh'],
    5: ['Char', 'Labh', 'Amrit', 'Kaal', 'Shubh', 'Rog', 'Udveg', 'Char'],
    6: ['Kaal', 'Shubh', 'Rog', 'Udveg', 'Char', 'Labh', 'Amrit', 'Kaal'],
    7: ['Udveg', 'Char', 'Labh', 'Amrit', 'Kaal', 'Shubh', 'Rog', 'Udveg'],
  };
  const NIGHT_CHOGHADIYA: Record<number, string[]> = {
    1: ['Char', 'Rog', 'Kaal', 'Labh', 'Udveg', 'Shubh', 'Amrit', 'Char'],
    2: ['Kaal', 'Labh', 'Udveg', 'Shubh', 'Amrit', 'Char', 'Rog', 'Kaal'],
    3: ['Udveg', 'Shubh', 'Amrit', 'Char', 'Rog', 'Kaal', 'Labh', 'Udveg'],
    4: ['Amrit', 'Char', 'Rog', 'Kaal', 'Labh', 'Udveg', 'Shubh', 'Amrit'],
    5: ['Rog', 'Kaal', 'Labh', 'Udveg', 'Shubh', 'Amrit', 'Char', 'Rog'],
    6: ['Labh', 'Udveg', 'Shubh', 'Amrit', 'Char', 'Rog', 'Kaal', 'Labh'],
    7: ['Shubh', 'Amrit', 'Char', 'Rog', 'Kaal', 'Labh', 'Udveg', 'Shubh'],
  };
  const fmtMins = (m: number): string => {
    const wrapped = ((m % 1440) + 1440) % 1440;
    const h24 = Math.floor(wrapped / 60);
    const mm = wrapped % 60;
    const ampm = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 || 12;
    return `${h12}:${String(mm).padStart(2, '0')} ${ampm}`;
  };

  const carefulArc = CAREFUL_ARC_BY_WEEKDAY[weekday] ?? CAREFUL_ARC_BY_WEEKDAY[1];
  const isRahuKaalNow = nowMinutes >= carefulArc.startMinutes && nowMinutes < carefulArc.endMinutes;
  let panchangName = 'Shubh';
  let panchangRange = '9:00 AM – 10:30 AM';
  if (isRahuKaalNow) {
    panchangName = lang === 'hi' ? 'राहु काल' : 'Rahu Kaal';
    panchangRange = carefulArc.label;
  } else {
    const isDaytime = nowMinutes >= 360 && nowMinutes < 1080;
    const offset = isDaytime ? nowMinutes - 360 : (nowMinutes >= 1080 ? nowMinutes - 1080 : nowMinutes + 360);
    const slotIdx = Math.min(7, Math.max(0, Math.floor(offset / 90)));
    const slotStart = isDaytime ? 360 + slotIdx * 90 : (1080 + slotIdx * 90) % 1440;
    const slotEnd = (slotStart + 90) % 1440;
    const seq = isDaytime ? DAY_CHOGHADIYA[weekday] : NIGHT_CHOGHADIYA[weekday];
    const chog = seq?.[slotIdx] ?? 'Shubh';
    panchangName = lang === 'hi' ? `${chog} चौघड़िया` : `${chog} Choghadiya`;
    panchangRange = `${fmtMins(slotStart)} – ${fmtMins(slotEnd)}`;
  }

  const panchangAdviceMap: Record<string, {en: string; hi: string}> = {
    Amrit: {
      en: 'Clear, calm energy right now — good for sending an important message, starting a focused task, or making a steady commitment.',
      hi: 'अभी शांत और अनुकूल समय है — महत्वपूर्ण संदेश भेजने या मुख्य काम शुरू करने के लिए उपयुक्त।',
    },
    Shubh: {
      en: 'Supportive window for constructive calls, planning next steps, and putting key agreements in writing.',
      hi: 'रचनात्मक बातचीत, योजना बनाने और महत्वपूर्ण समझौते लिखने के लिए अच्छा समय।',
    },
    Labh: {
      en: 'Practical momentum favours finishing deliverables, reviewing numbers, or following up on an open conversation.',
      hi: 'काम पूरा करने, संख्याएँ जाँचने और अधूरी बातचीत आगे बढ़ाने के लिए उपयोगी समय।',
    },
    Char: {
      en: 'Moving energy works best for routine follow-ups, travel, and short check-ins rather than locking big irreversible terms.',
      hi: 'नियमित काम, छोटे संदेश और तैयारी के लिए ठीक — बड़े स्थायी निर्णयों में जल्दबाज़ी न करें।',
    },
    Udveg: {
      en: 'Pace feels slightly hurried right now — focus on organising notes and clearing routine work instead of forcing a quick verdict.',
      hi: 'अभी गति थोड़ी तेज़ है — जल्दबाज़ी में निर्णय लेने के बजाय नोट्स तैयार करें और सामान्य काम निपटाएँ।',
    },
    Kaal: {
      en: 'Better suited for quiet prep, double-checking details, and holding final sign-offs until the next supportive slot.',
      hi: 'शांत तैयारी और विवरण दोबारा जाँचने के लिए बेहतर — अंतिम स्वीकृति अगले अनुकूल समय पर रखें।',
    },
    Rog: {
      en: 'Keep conversations light and avoid pushing tired debates — use this 90-minute block for rest or simple admin tasks.',
      hi: 'बातचीत हल्की रखें और थकाऊ बहस से बचें — इस समय आराम या सामान्य कार्य चुनें।',
    },
  };
  const chogKey = panchangName.split(/\s+/)[0];
  const panchangAdvice = isRahuKaalNow
    ? lang === 'hi'
      ? 'राहु काल में नई शुरुआत या बड़े हस्ताक्षर टालें — तैयारी, समीक्षा और नियमित काम शांत मन से करें।'
      : 'Hold off on brand-new commitments or final signatures during this 90-minute window — great time to prep notes and verify details.'
    : (panchangAdviceMap[chogKey] ?? panchangAdviceMap.Shubh)[lang === 'hi' ? 'hi' : 'en'];

  const panchangFollowUp =
    params.area === 'artha'
      ? lang === 'hi'
        ? 'क्या आज पैसे से जुड़ा बड़ा कदम उठाना सही रहेगा?'
        : 'Should I take my money step today or wait for the next good slot?'
      : params.area === 'kama'
        ? lang === 'hi'
          ? 'क्या आज की बातचीत के लिए सही समय है?'
          : 'Is today a good time for an important family or partner conversation?'
        : lang === 'hi'
          ? 'क्या आज काम से जुड़ा बड़ा संदेश भेजना ठीक रहेगा?'
          : 'Is this a good hour to send an important work message or wait?';

  const nextSlotDisplay = nextGoodCell
    ? `${nextGoodCell.weekdayShort}, ${nextGoodCell.goodArc.label}`
    : todayCell.nextWindowLabel;
  const chartSupport = buildChartSupportBundle({
    chart: params.chart,
    pillar: params.area,
    language: lang,
    futureSlotDisplay: nextSlotDisplay,
    futureSlotWeekday: nextGoodCell?.weekdayFull ?? todayCell.weekdayFull,
  });

  const dashaChip = chartSupport.chartSupportChips.find((c) => c.kind === 'dasha');
  const transitChip = chartSupport.chartSupportChips.find((c) => c.kind === 'transit');

  const dashaPlainLabel = (() => {
    if (!params.chart?.dasha?.currentMahadasha?.lord) {
      return lang === 'hi' ? 'वर्तमान ग्रह चरण सक्रिय' : 'Current life period active';
    }
    const md = params.chart.dasha.currentMahadasha.lord;
    const ad = params.chart.dasha.currentAntardasha?.lord ?? '';
    const endIso = params.chart.dasha.currentAntardasha?.endDate ?? '';
    let untilStr = '';
    if (endIso && endIso.length >= 7) {
      const [y, m] = endIso.split('-');
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      untilStr = `${months[Number.parseInt(m, 10) - 1] ?? m} ${y}`;
    }
    if (lang === 'hi') {
      return `${md}–${ad} दौर${untilStr ? ` · ${untilStr} तक` : ''}`;
    }
    return `${md}–${ad} period${untilStr ? ` · until ${untilStr}` : ''}`;
  })();

  const weekdayHoraReason: Record<number, {en: string; hi: string}> = {
    1: {en: 'Moon hour · calm, receptive talks', hi: 'चंद्र होरा · शांत और स्पष्ट बातचीत'},
    2: {en: 'Mars hour · decisive forward action', hi: 'मंगल होरा · ठोस कदम का समय'},
    3: {en: 'Mercury hour · sharp communication & writing', hi: 'बुध होरा · स्पष्ट संवाद और लेखन'},
    4: {en: 'Jupiter hour · balanced growth & counsel', hi: 'गुरु होरा · संतुलित निर्णय और विस्तार'},
    5: {en: 'Venus hour · smooth agreements & rapport', hi: 'शुक्र होरा · सौहार्दपूर्ण सहमति'},
    6: {en: 'Saturn hour · structured planning & review', hi: 'शनि होरा · व्यवस्थित समीक्षा'},
    7: {en: 'Sun hour · clear leadership & visibility', hi: 'सूर्य होरा · स्पष्ट नेतृत्व'},
  };
  const nextGoodWd = DateTime.fromISO(nextGoodCell.dateIst, {zone: IST_ZONE}).weekday || 4;
  const nextSlotReason = (weekdayHoraReason[nextGoodWd] ?? weekdayHoraReason[4])[lang === 'hi' ? 'hi' : 'en'];

  const primaryMoveText = dailyPayload.move || dailyPayload.calmStep || todayCell.calmMove;
  const areaForEvidence =
    params.area === 'artha'
      ? 'money_investment'
      : params.area === 'kama'
        ? 'marriage_love'
        : params.area === 'swasthya'
          ? 'health_wellness'
          : params.area === 'moksha'
            ? 'spiritual'
            : 'career_job';
  const matchedEv = matchSingleEvidenceFact({
    question: `${PILLAR_LABELS_EN[params.area]} ${primaryMoveText}`,
    practicalStep: primaryMoveText,
    area: areaForEvidence,
  });

  const homeChartMeta: RoomsBundleResponse['homeChartMeta'] = {
    dashaPlainLabel,
    dashaChipLabel: dashaChip?.label ?? dashaPlainLabel,
    dashaChipDetail: dashaChip?.detail ?? todayCell.basisLine,
    transitChipLabel: transitChip?.label ?? todayCell.basisLine,
    transitChipDetail: transitChip?.detail ?? todayCell.basisLine,
    heroMainReason: todayCell.basisLine,
    nextSlotReason,
    stepAstroTimingLine: chartSupport.stepAstroTimingLine,
    evidenceLine: matchedEv
      ? {
          text: matchedEv.text,
          sourceName: matchedEv.sourceName,
          sourceUrl: matchedEv.sourceUrl,
        }
      : {
          text: 'Writing down one specific action and a fixed time raises follow-through markedly compared to keeping it as a vague intention.',
          sourceName: 'Gollwitzer & Sheeran (Implementation Intentions)',
          sourceUrl: 'https://www.sciencedirect.com/science/article/abs/pii/S0065260106380021',
        },
    panchangNow: {
      periodName: panchangName,
      timeRange: panchangRange,
      advice: panchangAdvice,
      followUpQuestion: panchangFollowUp,
      isRahuKaal: isRahuKaalNow,
    },
  };

  return {
    dateIst: todayIst,
    area: params.area,
    dailyPayload,
    todayRing: todayCell,
    weekStrip: ninetyDayGrid.slice(0, 7),
    fourteenDayStrip: ninetyDayGrid.slice(0, 14),
    ninetyDayGrid,
    openLoops,
    sundayReview: buildSundayReviewSummary(openLoops),
    todayMove,
    yesterdayMovePending,
    cashRunway,
    decisions,
    tentativePattern: buildTentativeJournalPattern(decisions),
    careerPipeline,
    careerLocks,
    homeChartMeta,
  };
}

// =========================================================================
// 7. Report (₹499) Sample Preview (ONE real unlocked section from user's chart)
// =========================================================================

export async function buildReportSamplePreview(params: {
  uid: string;
  area: PillarKey;
  chart: ChartResult | null;
  language?: LanguageCode;
  now?: Date;
}): Promise<ReportSamplePreviewResponse> {
  const now = params.now ?? new Date();
  const lang = normalizeLanguage(params.language ?? 'en');
  const isHi = lang === 'hi';
  const pricing = await getPricingConfigForUser({uid: params.uid});

  const monthlyPlan = pricing.plans.find((p) => p.planKey === 'disha_plus');
  const reportPlan = pricing.plans.find((p) => p.planKey === 'guide_plan');
  const guidePlan = pricing.plans.find((p) => p.planKey === 'guide_call');

  const unifiedWindows = getWindows({
    uid: params.uid,
    area: params.area,
    chart: params.chart,
    now,
    language: lang,
    dateRange: {start: now, days: 90},
  });
  const topWin = unifiedWindows.find((w) => w.strength === 'supportive') ?? unifiedWindows[0];
  const moonSign = params.chart?.planets.Moon.sign ?? 'your Moon sign';
  const currentPeriod = params.chart?.dasha?.currentMahadasha?.lord
    ? `${params.chart.dasha.currentMahadasha.lord} – ${params.chart.dasha.currentAntardasha?.lord ?? ''}`.replace(/\s–\s$/, '')
    : isHi
      ? 'वर्तमान जीवन चरण'
      : 'Current life chapter';

  const areaLabel = isHi ? PILLAR_LABELS_HI[params.area] : PILLAR_LABELS_EN[params.area];

  return {
    priceConfig: {
      monthlyLabel: monthlyPlan?.priceLabel ?? '₹199/month',
      reportLabel: reportPlan?.priceLabel ?? '₹499 one-time',
      guideCallLabel: guidePlan?.priceLabel ?? '₹999',
    },
    whatsInside: isHi
      ? [
          {icon: 'ring', title: '12-माह समय मानचित्र', subtitle: 'अच्छे, स्थिर और सतर्क विंडो'},
          {icon: 'compass', title: 'मुख्य जीवन चरण', subtitle: 'क्यों अभी रफ़्तार ऐसी है'},
          {icon: 'check', title: '3 स्पष्ट विकल्प', subtitle: 'लाभ, संतुलन और अगला कदम'},
          {icon: 'shield', title: 'क्या टालें', subtitle: 'जल्दबाज़ी से बचने के बिंदु'},
        ]
      : [
          {icon: 'ring', title: '12-month timing map', subtitle: 'Good, steady & careful windows'},
          {icon: 'compass', title: 'Your active life period', subtitle: 'Why this chapter feels the way it does'},
          {icon: 'check', title: '3 grounded options', subtitle: 'Clear trade-offs & one calm step'},
          {icon: 'shield', title: 'What to watch', subtitle: 'When to pause and verify terms'},
        ],
    sampleSection: {
      title: isHi ? `आपका खुला नमूना · ${areaLabel}` : `Unlocked sample · ${areaLabel}`,
      areaLabel,
      level: topWin ? strengthToSignalLevel(topWin.strength) : 'steady',
      windowRange: topWin?.dateRange ?? (isHi ? 'अगले 30 दिन' : 'Next 30 days'),
      moonSign,
      currentPeriod,
      summaryLine: isHi
        ? `${moonSign} चंद्रमा और ${currentPeriod} चरण के अनुसार ${topWin?.dateRange ?? 'आने वाला समय'} ${areaLabel} के लिए सबसे स्पष्ट विंडो दिखाता है।`
        : `With Moon in ${moonSign} during your ${currentPeriod} chapter, ${topWin?.dateRange ?? 'the upcoming period'} stands out as your clearest window for ${areaLabel}.`,
      practicalNote: isHi
        ? 'इस विंडो से पहले सभी तथ्य लिखकर तैयार रखें ताकि निर्णय शांत और स्पष्ट रहे।'
        : 'Use the days ahead of this window to line up written facts so your decision stays calm and unhurried.',
      basedOn: isHi
        ? `आधार: ${moonSign} चंद्रमा · ${currentPeriod}`
        : `Computed from your chart: Moon in ${moonSign} · ${currentPeriod}`,
    },
  };
}

// =========================================================================
// 8. DPDP Delete & Test Reset Helpers
// =========================================================================

export async function deleteUserV2RoomData(uid: string): Promise<string[]> {
  const deleted: string[] = [];
  for (const [k, v] of openLoopsMem.entries()) if (v.uid === uid) openLoopsMem.delete(k);
  for (const [k, v] of dailyMovesMem.entries()) if (v.uid === uid) dailyMovesMem.delete(k);
  cashRunwayMem.delete(uid);
  for (const [k, v] of savedDecisionsMem.entries()) if (v.uid === uid) savedDecisionsMem.delete(k);
  for (const [k, v] of careerPipelineMem.entries()) if (v.uid === uid) careerPipelineMem.delete(k);
  for (const [k, v] of careerLocksMem.entries()) if (v.uid === uid) careerLocksMem.delete(k);
  for (const [k, v] of roomMeasuresMem.entries()) if (v.uid === uid) roomMeasuresMem.delete(k);

  const collections = [
    'openLoops',
    'dailyMoves',
    'savedDecisions',
    'careerPipeline',
    'careerLocks',
    'roomMeasures',
  ];
  try {
    const db = getAdminDb();
    await db.collection('cashRunway').doc(uid).delete().catch(() => {});
    deleted.push('cashRunway');
    for (const col of collections) {
      const snap = await db.collection(col).where('uid', '==', uid).limit(200).get();
      await Promise.all(snap.docs.map((d) => d.ref.delete().catch(() => {})));
      deleted.push(col);
    }
  } catch {
    // Memory already cleared
  }
  return deleted;
}

export function resetV2RoomsMemoryForTest(): void {
  openLoopsMem.clear();
  dailyMovesMem.clear();
  cashRunwayMem.clear();
  savedDecisionsMem.clear();
  careerPipelineMem.clear();
  careerLocksMem.clear();
  roomMeasuresMem.clear();
}
