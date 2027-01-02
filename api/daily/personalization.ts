import crypto from 'crypto';
import {GoogleGenAI} from '@google/genai';
import {DateTime} from 'luxon';
import {
  extractAmountInrFromText,
  formatCompactInr,
} from '../../src/lib/loopPrompts.ts';
import {formatShortHumanDate} from '../../src/lib/istTime.ts';
import type {ChartResult, PlanetKey} from '../../src/types/chart.ts';
import type {PersonalContextRecord, PillarKey} from '../../src/types/compass.ts';
import type {LanguageCode} from '../../src/types/divtara.ts';
import type {DailyMoveRecord, OpenLoopRecord} from '../../src/types/rooms.ts';
import {
  buildGeminiGenerationConfig,
  extractGeminiResponseText,
  getClaudeFastModel,
  getGeminiFastModel,
} from '../ai/config.ts';
import {SIGN_LORDS} from '../chart/constants.ts';
import {computeDailyMoonMetrics} from '../chart/daily.ts';
import {
  buildHumanAstrologerStyleBlock,
  localizeDateRangeString,
  localizeNakshatraNameServer,
  localizePlanetNameServer,
  localizeSignNameServer,
  normalizeLanguage,
} from '../guidance/language.ts';

// =========================================================================
// 1. BANNED GENERIC PHRASES & GUARD TELEMETRY
// =========================================================================

export const BANNED_GENERIC_PHRASES: readonly string[] = [
  'one task',
  'high-value',
  'high value',
  'cleanly',
  'visible',
  'juggling',
  'quiet minutes',
  'focus on',
  'be mindful',
  'stay calm',
  'small step',
  'routine task',
  'pending admin',
  'work task',
  'unfinished tasks',
  'steady momentum',
  'one clear priority',
  'one priority',
  'gentle step',
];

interface GuardStats {
  totalAttempts: number;
  totalRejects: number;
  rejectsByReason: Record<string, number>;
}

const guardStats: GuardStats = {
  totalAttempts: 0,
  totalRejects: 0,
  rejectsByReason: {},
};

export function getGenericGuardStats(): {
  totalAttempts: number;
  totalRejects: number;
  rejectRate: number;
  rejectsByReason: Record<string, number>;
} {
  const rejectRate =
    guardStats.totalAttempts > 0
      ? Math.round((guardStats.totalRejects / guardStats.totalAttempts) * 1000) / 1000
      : 0;
  return {
    totalAttempts: guardStats.totalAttempts,
    totalRejects: guardStats.totalRejects,
    rejectRate,
    rejectsByReason: {...guardStats.rejectsByReason},
  };
}

export function resetGenericGuardStatsForTest(): void {
  guardStats.totalAttempts = 0;
  guardStats.totalRejects = 0;
  guardStats.rejectsByReason = {};
}

function recordGuardAttempt(rejected: boolean, reasons: string[]): void {
  guardStats.totalAttempts += 1;
  if (rejected) {
    guardStats.totalRejects += 1;
    for (const r of reasons) {
      const bucket = r.split(':')[0] || 'unknown';
      guardStats.rejectsByReason[bucket] = (guardStats.rejectsByReason[bucket] ?? 0) + 1;
    }
    const ratePct = ((guardStats.totalRejects / guardStats.totalAttempts) * 100).toFixed(1);
    if (!process.env.VITEST) {
      console.warn(
        `[daily_generic_guard] rejected (${reasons.join('; ')}) | rejects=${guardStats.totalRejects}/${guardStats.totalAttempts} (${ratePct}%)`
      );
    }
  }
}

// =========================================================================
// 2. COLD-START 1-TAP CONTEXT CHIPS (PER AREA)
// =========================================================================

export interface ColdStartChipDef {
  key: string;
  en: string;
  hi: string;
  loopTextEn: string;
  loopTextHi: string;
  pile: 'decide_week' | 'wait_date' | 'needs_person' | 'not_in_hands';
  dueOffsetDays: number | null;
}

export const COLD_START_CHIPS_BY_AREA: Record<PillarKey, readonly ColdStartChipDef[]> = {
  dharma: [
    {
      key: 'interview',
      en: 'Interview',
      hi: 'इंटरव्यू',
      loopTextEn: 'Upcoming job interview',
      loopTextHi: 'आने वाला जॉब इंटरव्यू',
      pile: 'decide_week',
      dueOffsetDays: null,
    },
    {
      key: 'appraisal_raise',
      en: 'Appraisal / raise talk',
      hi: 'अप्रैज़ल / सैलरी बात',
      loopTextEn: 'Appraisal and raise talk with manager',
      loopTextHi: 'मैनेजर के साथ अप्रैज़ल और सैलरी बातचीत',
      pile: 'needs_person',
      dueOffsetDays: null,
    },
    {
      key: 'deadline',
      en: 'Deadline',
      hi: 'डेडलाइन',
      loopTextEn: 'Key project deadline',
      loopTextHi: 'मुख्य प्रोजेक्ट डेडलाइन',
      pile: 'decide_week',
      dueOffsetDays: null,
    },
    {
      key: 'job_switch',
      en: 'Job switch',
      hi: 'नौकरी बदलना',
      loopTextEn: 'Job switch decision and role shortlist',
      loopTextHi: 'जॉब स्विच और नई भूमिकाओं का चयन',
      pile: 'decide_week',
      dueOffsetDays: null,
    },
    {
      key: 'manager_conflict',
      en: 'Conflict with manager',
      hi: 'मैनेजर से मतभेद',
      loopTextEn: 'Expectations mismatch with manager',
      loopTextHi: 'मैनेजर के साथ अपेक्षाओं का मतभेद',
      pile: 'needs_person',
      dueOffsetDays: null,
    },
    {
      key: 'nothing_big',
      en: 'Nothing big',
      hi: 'कुछ बड़ा नहीं',
      loopTextEn: 'Weekly work review and next-week plan',
      loopTextHi: 'इस सप्ताह के काम की समीक्षा और अगले सप्ताह की योजना',
      pile: 'decide_week',
      dueOffsetDays: null,
    },
  ],
  artha: [
    {
      key: 'loan_lend',
      en: 'Loan / lend',
      hi: 'लोन / उधार',
      loopTextEn: 'Pending loan or lending request',
      loopTextHi: 'लंबित लोन या उधार का फैसला',
      pile: 'decide_week',
      dueOffsetDays: null,
    },
    {
      key: 'big_purchase',
      en: 'Big purchase',
      hi: 'बड़ी खरीद',
      loopTextEn: 'Upcoming big purchase decision',
      loopTextHi: 'बड़ी खरीद का फैसला',
      pile: 'decide_week',
      dueOffsetDays: null,
    },
    {
      key: 'emi',
      en: 'EMI',
      hi: 'ईएमआई',
      loopTextEn: 'Monthly EMI schedule and buffer',
      loopTextHi: 'मासिक ईएमआई और बचत बफ़र',
      pile: 'decide_week',
      dueOffsetDays: null,
    },
    {
      key: 'deposit_rent',
      en: 'Deposit / rent',
      hi: 'डिपॉज़िट / किराया',
      loopTextEn: 'Flat deposit and rent agreement',
      loopTextHi: 'फ्लैट डिपॉज़िट और किराया समझौता',
      pile: 'needs_person',
      dueOffsetDays: null,
    },
    {
      key: 'investment_learning',
      en: 'Investment learning',
      hi: 'निवेश सीखना',
      loopTextEn: 'Asset allocation and investment learning',
      loopTextHi: 'बचत विभाजन और निवेश सीखना',
      pile: 'decide_week',
      dueOffsetDays: null,
    },
    {
      key: 'nothing_big',
      en: 'Nothing big',
      hi: 'कुछ बड़ा नहीं',
      loopTextEn: 'Weekly bills and cash runway check',
      loopTextHi: 'साप्ताहिक बिल और नकदी संतुलन की समीक्षा',
      pile: 'decide_week',
      dueOffsetDays: null,
    },
  ],
  kama: [
    {
      key: 'partner_talk',
      en: 'Partner talk',
      hi: 'साथी से बातचीत',
      loopTextEn: 'Unhurried talk with partner on weekly plans',
      loopTextHi: 'साथी के साथ इस सप्ताह की योजनाओं पर बातचीत',
      pile: 'needs_person',
      dueOffsetDays: null,
    },
    {
      key: 'parents_family',
      en: 'Parents / family',
      hi: 'माता-पिता / परिवार',
      loopTextEn: 'Upcoming family plan with parents',
      loopTextHi: 'माता-पिता के साथ परिवार की आगामी योजना',
      pile: 'needs_person',
      dueOffsetDays: null,
    },
    {
      key: 'marriage_decision',
      en: 'Marriage decision',
      hi: 'शादी का फैसला',
      loopTextEn: 'Marriage timeline expectations with family',
      loopTextHi: 'परिवार के साथ शादी की समय-सीमा पर बात',
      pile: 'decide_week',
      dueOffsetDays: null,
    },
    {
      key: 'boundary',
      en: 'Setting a boundary',
      hi: 'सीमा तय करना',
      loopTextEn: 'Home boundary conversation',
      loopTextHi: 'घर में स्पष्ट सीमा पर बातचीत',
      pile: 'needs_person',
      dueOffsetDays: null,
    },
    {
      key: 'reconnect',
      en: 'Reconnecting',
      hi: 'फिर जुड़ना',
      loopTextEn: 'Reconnecting call with close friend or relative',
      loopTextHi: 'करीबी मित्र या रिश्तेदार से फिर जुड़ना',
      pile: 'needs_person',
      dueOffsetDays: null,
    },
    {
      key: 'nothing_big',
      en: 'Nothing big',
      hi: 'कुछ बड़ा नहीं',
      loopTextEn: 'Relaxed family dinner plan',
      loopTextHi: 'परिवार के साथ शांत भोजन की योजना',
      pile: 'decide_week',
      dueOffsetDays: null,
    },
  ],
  moksha: [
    {
      key: 'overthinking',
      en: 'Overthinking a choice',
      hi: 'फैसले पर ज़्यादा सोचना',
      loopTextEn: 'Pending choice weighing on my mind',
      loopTextHi: 'मन में चल रहा लंबित फैसला',
      pile: 'decide_week',
      dueOffsetDays: null,
    },
    {
      key: 'burnout',
      en: 'Burnout / overload',
      hi: 'थकान / अधिक बोझ',
      loopTextEn: 'Weekly calendar overload and burnout',
      loopTextHi: 'इस सप्ताह का अधिक बोझ और थकान',
      pile: 'decide_week',
      dueOffsetDays: null,
    },
    {
      key: 'waiting_reply',
      en: 'Waiting on someone',
      hi: 'किसी के जवाब का इंतज़ार',
      loopTextEn: 'Pending reply follow-up',
      loopTextHi: 'लंबित जवाब का फॉलो-अप',
      pile: 'wait_date',
      dueOffsetDays: null,
    },
    {
      key: 'sleep_winddown',
      en: 'Late-night screen stress',
      hi: 'देर रात स्क्रीन तनाव',
      loopTextEn: '10:30 PM evening screen cut-off',
      loopTextHi: 'रात 10:30 बजे स्क्रीन बंद करने की आदत',
      pile: 'decide_week',
      dueOffsetDays: null,
    },
    {
      key: 'unclear_direction',
      en: 'Unclear next step',
      hi: 'अगला कदम अस्पष्ट',
      loopTextEn: '30-day direction choice',
      loopTextHi: 'अगले 30 दिनों की दिशा का चयन',
      pile: 'decide_week',
      dueOffsetDays: null,
    },
    {
      key: 'nothing_big',
      en: 'Nothing big',
      hi: 'कुछ बड़ा नहीं',
      loopTextEn: '15-minute offline morning reset',
      loopTextHi: 'सुबह 15 मिनट बिना फ़ोन के शांत समय',
      pile: 'decide_week',
      dueOffsetDays: null,
    },
  ],
  swasthya: [
    {
      key: 'sleep_routine',
      en: 'Sleep routine',
      hi: 'नींद की दिनचर्या',
      loopTextEn: 'Fixed bedtime and wake-up routine',
      loopTextHi: 'सोने और जागने का निश्चित समय',
      pile: 'decide_week',
      dueOffsetDays: null,
    },
    {
      key: 'energy_fatigue',
      en: 'Energy & fatigue',
      hi: 'ऊर्जा और थकान',
      loopTextEn: 'Afternoon energy dip and hydration',
      loopTextHi: 'दोपहर की थकान और पानी की मात्रा',
      pile: 'decide_week',
      dueOffsetDays: null,
    },
    {
      key: 'exercise_habit',
      en: 'Walk / workout',
      hi: 'टहलना / व्यायाम',
      loopTextEn: '30-minute morning walk routine',
      loopTextHi: '30 मिनट सुबह टहलने की दिनचर्या',
      pile: 'decide_week',
      dueOffsetDays: null,
    },
    {
      key: 'meal_rhythm',
      en: 'Meal rhythm',
      hi: 'भोजन का समय',
      loopTextEn: 'Dinner before 8:30 PM routine',
      loopTextHi: 'रात 8:30 से पहले भोजन की दिनचर्या',
      pile: 'decide_week',
      dueOffsetDays: null,
    },
    {
      key: 'checkup_plan',
      en: 'Check-up planning',
      hi: 'जाँच की योजना',
      loopTextEn: 'Annual blood test and health check-up',
      loopTextHi: 'वार्षिक सेहत जाँच की तारीख',
      pile: 'decide_week',
      dueOffsetDays: null,
    },
    {
      key: 'nothing_big',
      en: 'Nothing big',
      hi: 'कुछ बड़ा नहीं',
      loopTextEn: 'Steady meals, hydration, and evening walk',
      loopTextHi: 'नियमित भोजन, पानी और शाम की सैर',
      pile: 'decide_week',
      dueOffsetDays: null,
    },
  ],
};

const AREA_DISPLAY_EN: Record<PillarKey, string> = {
  dharma: 'Career',
  artha: 'Money',
  kama: 'Love & Family',
  moksha: 'Peace',
  swasthya: 'Health',
};

const AREA_DISPLAY_HI: Record<PillarKey, string> = {
  dharma: 'करियर',
  artha: 'पैसा',
  kama: 'प्रेम और परिवार',
  moksha: 'मन की शांति',
  swasthya: 'सेहत',
};

export function getColdStartCardForArea(
  focus: PillarKey,
  language: LanguageCode
): {
  prompt: string;
  chips: Array<{key: string; label: string}>;
} {
  const isHi = language === 'hi';
  const areaName = isHi ? AREA_DISPLAY_HI[focus] : AREA_DISPLAY_EN[focus];
  const prompt = isHi
    ? `इस सप्ताह ${areaName} में आपके दिमाग में क्या चल रहा है?`
    : `What's on your plate in ${areaName} this week?`;
  const chips = (COLD_START_CHIPS_BY_AREA[focus] ?? COLD_START_CHIPS_BY_AREA.dharma).map((c) => ({
    key: c.key,
    label: isHi ? c.hi : c.en,
  }));
  return {prompt, chips};
}

// =========================================================================
// 3. ENGINE CHART FACTS (NEVER COMPUTED BY LLM)
// =========================================================================

export interface DailyEngineFacts {
  mahadashaLord: string | null;
  mahadashaHousesRuled: number[];
  antardashaLord: string | null;
  antardashaHousesRuled: number[];
  moonSign: string;
  moonNakshatra: string;
  moonHouseFromNatalMoon: number;
  moonHouseFromLagna: number | null;
  lagnaSign: string | null;
  natalMoonSign: string | null;
  taraBalaQuality: 'supportive' | 'neutral' | 'careful';
  chandrashtama: boolean;
  areaWindowRange: string;
  areaWindowStrength: string;
}

function ordinalHouse(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

function housesRuledByPlanetFromLagna(
  lord: string | null | undefined,
  lagnaSignIndex: number | null
): number[] {
  if (!lord || lagnaSignIndex === null || lagnaSignIndex < 0 || lagnaSignIndex > 11) return [];
  const ruled: number[] = [];
  for (let h = 1; h <= 12; h++) {
    const signIdx = (lagnaSignIndex + h - 1) % 12;
    if (SIGN_LORDS[signIdx] === (lord as PlanetKey)) {
      ruled.push(h);
    }
  }
  return ruled;
}

export function extractDailyEngineFacts(params: {
  chart: ChartResult | null;
  dateIst: string;
  now: Date;
  areaWindowRange: string;
  areaWindowStrength: string;
}): DailyEngineFacts {
  const natalMoonSignIndex = params.chart?.planets?.Moon?.signIndex ?? 0;
  const natalMoonNakIndex = params.chart?.moonNakshatra?.index ?? 1;
  const lagnaSignIndex =
    params.chart &&
    params.chart.ascendant &&
    params.chart.input?.timeConfidence !== 'unknown'
      ? params.chart.ascendant.signIndex
      : null;

  const moonMetrics = computeDailyMoonMetrics(params.now, natalMoonSignIndex, natalMoonNakIndex);
  const moonHouseFromNatalMoon = ((moonMetrics.moonSignIndex - natalMoonSignIndex + 12) % 12) + 1;
  const moonHouseFromLagna =
    lagnaSignIndex !== null ? ((moonMetrics.moonSignIndex - lagnaSignIndex + 12) % 12) + 1 : null;

  const mahadashaLord = params.chart?.dasha?.currentMahadasha?.lord ?? null;
  const antardashaLord = params.chart?.dasha?.currentAntardasha?.lord ?? null;

  return {
    mahadashaLord,
    mahadashaHousesRuled: housesRuledByPlanetFromLagna(mahadashaLord, lagnaSignIndex),
    antardashaLord,
    antardashaHousesRuled: housesRuledByPlanetFromLagna(antardashaLord, lagnaSignIndex),
    moonSign: moonMetrics.moonSign,
    moonNakshatra: moonMetrics.nakshatra.name,
    moonHouseFromNatalMoon,
    moonHouseFromLagna,
    lagnaSign: lagnaSignIndex !== null ? (params.chart?.ascendant?.sign ?? null) : null,
    natalMoonSign: params.chart?.planets?.Moon?.sign ?? null,
    taraBalaQuality: moonMetrics.taraBala.quality === 'supportive' ? 'supportive' : 'careful',
    chandrashtama: moonMetrics.chandrashtama,
    areaWindowRange: params.areaWindowRange,
    areaWindowStrength: params.areaWindowStrength,
  };
}

export function buildDeterministicBecauseTag(
  facts: DailyEngineFacts,
  language: LanguageCode
): {becauseTag: string; becauseDetail: string} {
  const isHi = language === 'hi';
  const houseRef = facts.moonHouseFromLagna ?? facts.moonHouseFromNatalMoon;
  const houseBase = facts.moonHouseFromLagna !== null ? 'rising sign' : 'Moon';

  const becauseTag = isHi
    ? `चंद्रमा आज आपके ${houseRef}वें भाव में`
    : language === 'hinglish'
      ? `Chandrama aaj aapke ${houseRef}th house mein`
      : `Moon in your ${ordinalHouse(houseRef)} today`;

  const parts: string[] = [];
  if (facts.mahadashaLord) {
    const mdHouses =
      facts.mahadashaHousesRuled.length > 0
        ? ` (rules ${facts.mahadashaHousesRuled.map(ordinalHouse).join(' & ')})`
        : '';
    const adPart = facts.antardashaLord
      ? ` · ${facts.antardashaLord} sub-period${
          facts.antardashaHousesRuled.length > 0
            ? ` (rules ${facts.antardashaHousesRuled.map(ordinalHouse).join(' & ')})`
            : ''
        }`
      : '';
    parts.push(`${facts.mahadashaLord} period${mdHouses}${adPart}`);
  }
  parts.push(
    `Moon transits ${facts.moonSign} (${facts.moonNakshatra}), ${ordinalHouse(
      houseRef
    )} house from your ${houseBase}${
      facts.moonHouseFromLagna !== null
        ? ` and ${ordinalHouse(facts.moonHouseFromNatalMoon)} from natal Moon`
        : ''
    }`
  );
  if (facts.areaWindowRange) {
    parts.push(`Window: ${facts.areaWindowRange} (${facts.areaWindowStrength})`);
  }

  const hiMoonSign = localizeSignNameServer(facts.moonSign, 'hi');
  const hiNak = localizeNakshatraNameServer(facts.moonNakshatra, 'hi');
  const hiMaha = localizePlanetNameServer(facts.mahadashaLord, 'hi');
  const hiAntar = localizePlanetNameServer(facts.antardashaLord, 'hi');
  const hiWindow = localizeDateRangeString(facts.areaWindowRange, 'hi');

  const becauseDetail = isHi
    ? `चंद्रमा आज ${hiMoonSign} (${hiNak}) में आपके ${houseRef}वें भाव से गोचर कर रहा है।${
        hiMaha ? ` वर्तमान अवधि: ${hiMaha}${hiAntar ? `–${hiAntar}` : ''}।` : ''
      } समय खिड़की: ${hiWindow}।`
    : `${parts.join('. ')}.`;

  return {becauseTag, becauseDetail};
}

// =========================================================================
// 4. USER CONTEXT COLLECTION & CONCRETE TOKEN EXTRACTION
// =========================================================================

export interface ExtractedLoopEntity {
  id: string;
  text: string;
  area: PillarKey;
  pile: string;
  person: string | null;
  amountInr: number | null;
  amountCompact: string | null;
  dueDate: string | null;
  dueDateHuman: string | null;
}

export interface UserAreaContextBundle {
  focus: PillarKey;
  language: LanguageCode;
  hasRealContextForArea: boolean;
  intakeAnswers: Record<string, string>;
  incomeSources: string[];
  dependents: string[];
  biggestWorries: string[];
  goalsInOwnWords: string[];
  unsettledNote: string;
  areaLoops: ExtractedLoopEntity[];
  recentAsks: Array<{question: string; dateIst: string; rating: string | null}>;
  recentMoments: Array<{label: string; customText: string; outcome: string | null; dateIst: string}>;
  recentMoves: Array<{text: string; dateIst: string; outcome: string | null}>;
  userSpecificTokens: string[];
  contextFingerprint: string;
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'will', 'what', 'when', 'where',
  'which', 'about', 'into', 'your', 'their', 'there', 'they', 'been', 'were', 'should', 'would',
  'could', 'need', 'want', 'make', 'take', 'give', 'keep', 'more', 'most', 'some', 'very', 'just',
  'than', 'then', 'them', 'also', 'only', 'over', 'such', 'here', 'week', 'today', 'tomorrow',
  'month', 'year', 'time', 'good', 'best', 'better', 'clear', 'calm', 'steady', 'decide',
  'whether', 'thing', 'things', 'work', 'life', 'money', 'career', 'health', 'peace', 'family',
  'love', 'step', 'move', 'plan', 'feeling', 'feel', 'feels', 'around', 'before', 'after', 'until',
  'still', 'help', 'right', 'going', 'next', 'first', 'last', 'back', 'down', 'much', 'many',
  'nothing', 'really', 'currently', 'trying', 'looking', 'doing', 'being', 'getting', 'having',
  'please', 'tell', 'know', 'check', 'review', 'prepare', 'discuss', 'share', 'keep', 'stay',
  'avoid', 'finish', 'send', 'call', 'talk', 'start', 'stop', 'wait', 'waiting', 'pending',
]);

function extractPersonFromText(text: string): string | null {
  const m = text.match(
    /\b(?:[Ff]riend|[Bb]rother|[Ss]ister|[Cc]ousin|[Cc]olleague|[Mm]anager|[Bb]oss|[Cc]lient|[Pp]artner|[Ss]pouse|[Hh]usband|[Ww]ife|[Mm]om|[Dd]ad|[Ff]ather|[Mm]other|[Uu]ncle|[Aa]unt|[Ll]andlord|[Tt]enant|[Vv]endor|[Bb]roker|[Dd]octor|[Dd]r\.?|[Ll]awyer|[Mm]entor|[Tt]o|[Ww]ith|[Ff]rom|[Ff]or)\s+([A-Z][a-z]{2,16})\b/
  );
  if (
    m &&
    !/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|Mon|Tue|Wed|Thu|Fri|Sat|Sun|The|This|That|My|Our|His|Her|India|Delhi|Mumbai|Bengaluru|Bangalore|Pune|Hyderabad|Chennai|Kolkata|Jaipur)$/i.test(
      m[1]
    )
  ) {
    return m[1];
  }
  return null;
}

function extractSignificantTokens(text: string): string[] {
  const out: string[] = [];
  const clean = (text || '').trim();
  if (!clean) return out;

  // Compact amounts (e.g., ₹4L, 4 lakh, 50k)
  const amt = extractAmountInrFromText(clean);
  if (amt) {
    out.push(formatCompactInr(amt));
    const lakhMatch = clean.match(/\b(\d+(?:\.\d+)?\s*(?:lakh|lakhs|lac|crore|cr|k))\b/i);
    if (lakhMatch) out.push(lakhMatch[1].trim());
  }

  // Named entities (capitalized words mid-sentence or person names)
  const person = extractPersonFromText(clean);
  if (person) out.push(person);

  // Human short dates inside text (e.g. "10 Dec", "20 Dec")
  const dateMatches = clean.match(/\b\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\b/gi);
  if (dateMatches) {
    for (const dm of dateMatches) out.push(dm.trim());
  }

  // Concrete nouns/keywords (3+ chars, not stopwords)
  const words = clean
    .replace(/[^\p{L}\p{N}\s₹-]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w.toLowerCase()) && !/^\d+$/.test(w));

  for (const w of words) {
    out.push(w);
  }
  return out;
}

const AREA_KEYWORDS: Record<PillarKey, RegExp> = {
  dharma: /\b(job|role|work|career|boss|manager|interview|appraisal|raise|salary|promotion|offer|company|startup|business|client|deadline|project|switch|resign|team|office|freelance)\b/i,
  artha: /\b(money|loan|lend|emi|rent|deposit|flat|house|property|salary|savings|debt|credit|invest|sip|mutual|stock|tax|bill|budget|lakh|crore|cash|income|expense|₹|rs\.?)\b/i,
  kama: /\b(partner|wife|husband|spouse|marriage|wedding|parents|mom|dad|mother|father|family|kids|child|children|relationship|friend|in-laws|boundary|home|dinner|call)\b/i,
  moksha: /\b(stress|anxious|anxiety|burnout|overwhelm|overthinking|mind|peace|sleep|screen|rest|calm|stuck|clarity|direction|boundary|waiting|exhausted|heavy)\b/i,
  swasthya: /\b(sleep|bedtime|energy|fatigue|tired|walk|workout|gym|exercise|meal|diet|food|dinner|water|hydration|checkup|check-up|blood|doctor|headache|back|weight|routine|health)\b/i,
};

function matchesAreaOrGlobal(text: string, focus: PillarKey): boolean {
  if (!text.trim()) return false;
  return AREA_KEYWORDS[focus].test(text);
}

export function buildUserAreaContextBundle(params: {
  focus: PillarKey;
  language: LanguageCode;
  personalContext?: PersonalContextRecord | null;
  openLoops: OpenLoopRecord[];
  recentAsks: Array<{question: string; dateIst: string; pillar?: PillarKey; userRating?: string | null}>;
  recentMoments: Array<{
    eventLabel: string;
    customText: string;
    area?: PillarKey;
    outcome?: string | null;
    dateIst: string;
  }>;
  recentMoves: DailyMoveRecord[];
}): UserAreaContextBundle {
  const {focus, language, personalContext} = params;
  const intakeForArea = personalContext?.intakeByPillar?.[focus] ?? {};

  // Clean intake answers for this area
  const intakeAnswers: Record<string, string> = {};
  for (const [k, v] of Object.entries(intakeForArea)) {
    if (typeof v === 'string' && v.trim().length > 0) {
      intakeAnswers[k] = v.trim();
    }
  }

  const incomeSources = (personalContext?.incomeSources ?? []).filter((s) => s.trim().length > 0);
  const dependents = (personalContext?.dependents ?? []).filter((s) => s.trim().length > 0);
  const biggestWorries = (personalContext?.biggestWorries ?? []).filter((s) => s.trim().length > 0);
  const goalsInOwnWords = (personalContext?.goalsInOwnWords ?? []).filter((s) => s.trim().length > 0);
  const unsettledNote = (personalContext?.unsettledNote ?? '').trim();

  // Open loops in THIS area
  const areaLoopsRaw = (params.openLoops ?? []).filter(
    (l) => l.status === 'open' && l.area === focus && l.text.trim().length > 2
  );
  const pileOrder: Record<string, number> = {
    decide_week: 0,
    needs_person: 1,
    wait_date: 2,
    not_in_hands: 3,
  };
  areaLoopsRaw.sort((a, b) => (pileOrder[a.pile] ?? 9) - (pileOrder[b.pile] ?? 9));

  const areaLoops: ExtractedLoopEntity[] = areaLoopsRaw.slice(0, 6).map((l) => {
    const amt = extractAmountInrFromText(l.text);
    return {
      id: l.id,
      text: l.text.trim(),
      area: l.area,
      pile: l.pile,
      person: extractPersonFromText(l.text),
      amountInr: amt,
      amountCompact: amt ? formatCompactInr(amt) : null,
      dueDate: l.dueDate,
      dueDateHuman: l.dueDate ? formatShortHumanDate(l.dueDate, language) : null,
    };
  });

  // Last 5 Asks & Moments relevant to area (or latest overall if they mention area)
  const areaAsks = (params.recentAsks ?? [])
    .filter((a) => a.pillar === focus || matchesAreaOrGlobal(a.question, focus))
    .slice(0, 5)
    .map((a) => ({
      question: a.question.trim(),
      dateIst: a.dateIst,
      rating: a.userRating ?? null,
    }));

  const areaMoments = (params.recentMoments ?? [])
    .filter((m) => m.area === focus || matchesAreaOrGlobal(`${m.eventLabel} ${m.customText}`, focus))
    .slice(0, 5)
    .map((m) => ({
      label: m.eventLabel,
      customText: m.customText.trim(),
      outcome: m.outcome ?? null,
      dateIst: m.dateIst,
    }));

  const areaMoves = (params.recentMoves ?? [])
    .filter((m) => m.area === focus)
    .slice(0, 5)
    .map((m) => ({
      text: m.text.trim(),
      dateIst: m.dateIst,
      outcome: m.outcome ?? null,
    }));

  // Determine whether we have REAL context for this area (vs Cold Start)
  // Note: Health (swasthya) must NEVER pull partner/spouse tokens from kama/dependents
  const areaSpecificIntakeCount = Object.keys(intakeAnswers).length;
  const areaMatchedWorries = biggestWorries.filter(
    (w) =>
      matchesAreaOrGlobal(w, focus) ||
      (personalContext?.primaryFocus === focus && focus !== 'swasthya')
  );
  const areaMatchedGoals = goalsInOwnWords.filter(
    (g) =>
      matchesAreaOrGlobal(g, focus) ||
      (personalContext?.primaryFocus === focus && focus !== 'swasthya')
  );
  const hasGlobalFinanceContext =
    (focus === 'artha' || focus === 'dharma') &&
    (incomeSources.length > 0 || dependents.length > 0);
  const hasFamilyDependentsContext = focus === 'kama' && dependents.length > 0;
  const hasUnsettledNoteForArea =
    unsettledNote.length >= 4 &&
    (matchesAreaOrGlobal(unsettledNote, focus) || personalContext?.primaryFocus === focus);

  const hasRealContextForArea =
    areaLoops.length > 0 ||
    areaSpecificIntakeCount > 0 ||
    areaAsks.length > 0 ||
    areaMoments.length > 0 ||
    areaMatchedWorries.length > 0 ||
    areaMatchedGoals.length > 0 ||
    hasGlobalFinanceContext ||
    hasFamilyDependentsContext ||
    hasUnsettledNoteForArea;

  // Build userSpecificTokens
  const tokenSet = new Set<string>();
  const addTokens = (raw: string) => {
    for (const t of extractSignificantTokens(raw)) {
      if (focus === 'swasthya' && /\b(partner|spouse|wife|husband|marriage)\b/i.test(t)) {
        continue;
      }
      tokenSet.add(t);
    }
  };

  for (const loop of areaLoops) {
    if (loop.person) tokenSet.add(loop.person);
    if (loop.amountCompact) tokenSet.add(loop.amountCompact);
    if (loop.dueDateHuman) tokenSet.add(loop.dueDateHuman);
    addTokens(loop.text);
  }
  for (const v of Object.values(intakeAnswers)) {
    addTokens(v);
  }
  if (focus === 'artha' || focus === 'dharma') {
    for (const s of incomeSources) addTokens(s);
    for (const d of dependents) addTokens(d);
  }
  if (focus === 'kama') {
    for (const d of dependents) addTokens(d);
  }
  for (const w of areaMatchedWorries) addTokens(w);
  for (const g of areaMatchedGoals) addTokens(g);
  if (hasUnsettledNoteForArea) addTokens(unsettledNote);
  for (const a of areaAsks) {
    const cleanTopic = cleanAskQuestionToTopicLabel(a.question, focus, language);
    addTokens(cleanTopic);
    addTokens(a.question);
  }
  for (const m of areaMoments) addTokens(`${m.label} ${m.customText}`);

  const userSpecificTokens = Array.from(tokenSet).slice(0, 40);

  const fingerprintInput = JSON.stringify({
    focus,
    intakeAnswers,
    incomeSources: focus === 'artha' || focus === 'dharma' ? incomeSources : [],
    dependents: focus === 'artha' || focus === 'dharma' || focus === 'kama' ? dependents : [],
    worries: areaMatchedWorries,
    goals: areaMatchedGoals,
    unsettledNote: hasUnsettledNoteForArea ? unsettledNote : '',
    loops: areaLoops.map((l) => `${l.id}:${l.text}:${l.dueDate ?? ''}`),
    asks: areaAsks.map((a) => a.question),
    moments: areaMoments.map((m) => `${m.label}:${m.customText}:${m.outcome ?? ''}`),
    moves: areaMoves.map((m) => `${m.dateIst}:${m.outcome ?? ''}`),
  });
  const contextFingerprint = crypto
    .createHash('sha256')
    .update(fingerprintInput)
    .digest('hex')
    .slice(0, 12);

  return {
    focus,
    language,
    hasRealContextForArea,
    intakeAnswers,
    incomeSources,
    dependents,
    biggestWorries: areaMatchedWorries,
    goalsInOwnWords: areaMatchedGoals,
    unsettledNote: hasUnsettledNoteForArea ? unsettledNote : '',
    areaLoops,
    recentAsks: areaAsks,
    recentMoments: areaMoments,
    recentMoves: areaMoves,
    userSpecificTokens,
    contextFingerprint,
  };
}

// =========================================================================
// 5. SERVER-SIDE GENERIC GUARD VALIDATOR + 7-DAY NO-REPEAT CHECK
// =========================================================================

export function normalizeLineForRepeatCheck(line: string): string {
  return (line || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s₹]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function findBannedGenericPhrase(line: string): string | null {
  const lower = (line || '').toLowerCase();
  for (const phrase of BANNED_GENERIC_PHRASES) {
    if (lower.includes(phrase)) {
      return phrase;
    }
  }
  return null;
}

export function findMatchedUserTokens(line: string, userTokens: string[]): string[] {
  const lower = (line || '').toLowerCase();
  const matched: string[] = [];
  for (const tok of userTokens) {
    const tLower = tok.toLowerCase().trim();
    if (tLower.length < 2) continue;
    // Direct substring match for compact amounts/dates (e.g. ₹4L, 10 Dec) or word-prefix match for nouns
    if (/^[₹\d]/.test(tLower) || /\s/.test(tLower)) {
      if (lower.includes(tLower)) matched.push(tok);
    } else if (tLower.length >= 3) {
      const stem = tLower.length >= 6 ? tLower.slice(0, Math.min(tLower.length, 5)) : tLower;
      if (lower.includes(tLower) || (stem.length >= 4 && lower.includes(stem))) {
        matched.push(tok);
      }
    }
  }
  return Array.from(new Set(matched));
}

export interface GeneratedDailyCopyCandidate {
  move: string;
  doItem: string;
  avoidItem: string;
  headline: string;
  calmStep: string;
}

export interface GenericGuardResult {
  valid: boolean;
  reasons: string[];
  matchedTokens: string[];
}

const DANGLING_END_WORDS_RE =
  /\b(without|with|on|for|to|of|in|at|by|from|into|onto|about|around|before|after|under|over|between|through|during|until|against|regarding|toward|towards|the|a|an|and|or|but|nor|yet|so|your|my|his|her|their|our|this|that|these|those|is|are|was|were|be|will|would|should|can|could|has|have|had)\s*[.?!]*$/i;

const DANGLING_DATE_RE = /\b(before|by|on|after|until)\s+\d{1,2}\s*[.?!]*$/i;

const VERBATIM_PREPOSITION_VERB_SPLICE_RE =
  /\b(on|for|around|about|regarding|against|of|before|after|during|blocking|acting\s+on|paying\s+on|deciding\s+on)\s+(decide|prepare|deliver|resolve|finalize|review|audit|book|schedule|keep|protect|have|plan|compare|shortlist|coordinate|maintain|write|cut|track|set\s+a|confirm|draft|send|share|discuss|finish)\b/i;

export function hasIncompleteEnding(line: string): boolean {
  const trimmed = (line || '').trim();
  if (!trimmed) return true;
  if (/[-,:;(/'"]$/.test(trimmed)) return true;
  if (DANGLING_DATE_RE.test(trimmed)) return true;
  if (DANGLING_END_WORDS_RE.test(trimmed)) return true;
  return false;
}

export function detectVerbatimLoopInsertion(line: string, rawLoopTitles: string[] = []): string | null {
  const trimmed = (line || '').trim();
  if (!trimmed) return null;

  // 1) Catch ungrammatical preposition + imperative verb clause splice (e.g. "on Decide terms on pending loan")
  const spliceMatch = trimmed.match(VERBATIM_PREPOSITION_VERB_SPLICE_RE);
  if (spliceMatch) {
    return spliceMatch[0];
  }

  // 2) Catch mid-sentence Capitalized imperative verb pasted from a raw loop title
  const midCapVerb = trimmed.match(
    /\s(Decide|Prepare|Deliver|Resolve|Finalize|Compare|Shortlist|Coordinate|Maintain|Schedule|Finish|Discuss)\s+[a-z]/
  );
  if (midCapVerb) {
    return midCapVerb[0].trim();
  }

  // 3) Catch verbatim 4+ word prefix/span of a raw loop title pasted inside a longer wrapper template
  const normLine = normalizeLineForRepeatCheck(trimmed);
  for (const rawTitle of rawLoopTitles) {
    const titleWords = normalizeLineForRepeatCheck(rawTitle).split(' ').filter(Boolean);
    if (titleWords.length < 4) continue;
    const prefix4 = titleWords.slice(0, 4).join(' ');
    if (normLine.includes(prefix4) && normLine !== titleWords.join(' ')) {
      const idx = normLine.indexOf(prefix4);
      // Flag when pasted mid-sentence (after a template prefix like "Put written numbers on ...")
      if (idx > 0) {
        return prefix4;
      }
    }
  }

  return null;
}

export function validateDailyCopyWithGenericGuard(params: {
  candidate: GeneratedDailyCopyCandidate;
  focus: PillarKey;
  userTokens: string[];
  recent7DayLines: Set<string>;
  language: LanguageCode;
  rawLoopTitles?: string[];
  rawAskQuestions?: string[];
  recordMetric?: boolean;
}): GenericGuardResult {
  const {
    candidate,
    focus,
    userTokens,
    recent7DayLines,
    rawLoopTitles = [],
    rawAskQuestions = [],
  } = params;
  const reasons: string[] = [];
  const allMatchedTokens = new Set<string>();

  const fields: Array<{name: keyof GeneratedDailyCopyCandidate; maxWords: number; checkRepeat: boolean}> = [
    {name: 'move', maxWords: 12, checkRepeat: true},
    {name: 'doItem', maxWords: 12, checkRepeat: true},
    {name: 'avoidItem', maxWords: 12, checkRepeat: true},
    {name: 'headline', maxWords: 12, checkRepeat: false},
    {name: 'calmStep', maxWords: 14, checkRepeat: false},
  ];

  for (const f of fields) {
    const val = (candidate[f.name] || '').trim();
    if (val.length < 6) {
      reasons.push(`empty:${f.name}`);
      continue;
    }

    const words = val.split(/\s+/);
    if (words.length > f.maxWords) {
      reasons.push(`too_long:${f.name}(${words.length}>${f.maxWords})`);
    }

    const banned = findBannedGenericPhrase(val);
    if (banned) {
      reasons.push(`banned_phrase:${f.name}("${banned}")`);
    }

    if (/\b20\d{2}-\d{2}-\d{2}\b/.test(val)) {
      reasons.push(`iso_date:${f.name}`);
    }

    if (params.language !== 'hi' && hasIncompleteEnding(val)) {
      reasons.push(`incomplete_ending:${f.name}("${val}")`);
    }

    if (params.language !== 'hi') {
      const verbatimHit = detectVerbatimLoopInsertion(val, rawLoopTitles);
      if (verbatimHit) {
        reasons.push(`verbatim_loop_paste:${f.name}("${verbatimHit}")`);
      }
    }

    if (f.name === 'headline' && rawAskQuestions.length > 0) {
      const normHead = normalizeLineForRepeatCheck(val);
      if (val.includes('?') || /\b(?:good\s+for\s+me|in\s+which\s+industry|which\s+industry|indsmustries|indsutry|industires)\b/i.test(val)) {
        reasons.push(`raw_ask_heading:${f.name}`);
      } else {
        for (const rq of rawAskQuestions) {
          const qWords = normalizeLineForRepeatCheck(rq).split(' ').filter(Boolean);
          if (qWords.length >= 3) {
            const prefix3 = qWords.slice(0, 3).join(' ');
            if (prefix3.length >= 10 && normHead.includes(prefix3)) {
              reasons.push(`raw_ask_heading:${f.name}`);
              break;
            }
          }
        }
      }
    }

    if (focus === 'swasthya' && /\b(partner|spouse|wife|husband|marriage|romance)\b/i.test(val)) {
      reasons.push(`health_cross_bleed:${f.name}`);
    }

    const matched = findMatchedUserTokens(val, userTokens);
    if (matched.length === 0) {
      reasons.push(`no_user_token:${f.name}`);
    } else {
      for (const m of matched) allMatchedTokens.add(m);
    }

    if (f.checkRepeat) {
      const norm = normalizeLineForRepeatCheck(val);
      if (recent7DayLines.has(norm)) {
        reasons.push(`repeat_7d:${f.name}`);
      }
    }
  }

  // Ensure Move, Do, and Avoid are not duplicates of each other
  const normMove = normalizeLineForRepeatCheck(candidate.move);
  const normDo = normalizeLineForRepeatCheck(candidate.doItem);
  const normAvoid = normalizeLineForRepeatCheck(candidate.avoidItem);
  if (normMove === normDo || normMove === normAvoid || normDo === normAvoid) {
    reasons.push('duplicate_within_day');
  }

  const valid = reasons.length === 0;
  if (params.recordMetric !== false) {
    recordGuardAttempt(!valid, reasons);
  }
  return {
    valid,
    reasons,
    matchedTokens: Array.from(allMatchedTokens),
  };
}

// =========================================================================
// 6. DETERMINISTIC CONCRETE SYNTHESIZER (WHEN CLAUDE KEY IS UNAVAILABLE)
//    Extracts entities & domain nouns — NEVER pastes raw loop titles verbatim
//    and NEVER slices mid-clause leaving a dangling preposition.
// =========================================================================

function trimToMaxWords(text: string, maxWords: number): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  const words = cleaned.split(/\s+/);
  const sliced = words.length <= maxWords ? [...words] : words.slice(0, maxWords);

  // Never slice off the month name leaving a dangling "before 15" / "by 10"
  if (
    sliced.length >= 2 &&
    /^\d{1,2}$/.test(sliced[sliced.length - 1]) &&
    /^(before|by|on|after|until)$/i.test(sliced[sliced.length - 2])
  ) {
    sliced.pop();
    sliced.pop();
  }
  while (
    sliced.length > 2 &&
    /^(without|with|on|for|to|of|in|at|by|from|into|onto|about|around|before|after|under|over|between|through|during|until|against|regarding|toward|towards|the|a|an|and|or|but|your|my|his|her|their|our|this|that|annual|monthly|weekly|upcoming|written|pending)$/i.test(
      sliced[sliced.length - 1].replace(/[.,;:!?]+$/, '')
    )
  ) {
    sliced.pop();
  }
  return sliced.join(' ').replace(/[.,;:\-]+$/, '').trim();
}

type NaturalDomainTag =
  | 'loan'
  | 'interview'
  | 'appraisal'
  | 'deadline'
  | 'job_switch'
  | 'manager'
  | 'emi'
  | 'deposit'
  | 'purchase'
  | 'investment'
  | 'checkup'
  | 'sleep'
  | 'walk'
  | 'meal'
  | 'energy'
  | 'partner'
  | 'family'
  | 'marriage'
  | 'boundary'
  | 'burnout'
  | 'screen'
  | null;

function inferNaturalDomain(raw: string): {tag: NaturalDomainTag; noun: string} | null {
  const t = (raw || '').toLowerCase();
  if (/\b(loan|lend|lending|borrow|repay)\b/.test(t)) return {tag: 'loan', noun: 'the loan'};
  if (/\b(interview)\b/.test(t)) return {tag: 'interview', noun: 'your interview'};
  if (/\b(appraisal|raise|hike|promotion)\b/.test(t)) return {tag: 'appraisal', noun: 'your appraisal talk'};
  if (/\b(unplug|wind\s*down|screen\s*cut-?off|offline)\b/.test(t))
    return {tag: 'screen', noun: 'your evening unplug routine'};
  if (/\b(deadlines?|deliverables?|sprint|release|launch)\b/.test(t))
    return {tag: 'deadline', noun: 'your project deadline'};
  if (
    /\b(job\s+switch|switch\s+(?:role|career|job)|career\s+(?:switch|change|direction|move)|new\s+role|resign|role\s+shortlist|industr(?:y|ies)|indsmustries|indsutry|industires|sector|field\s+to\s+switch)\b/.test(
      t
    )
  )
    return {tag: 'job_switch', noun: 'your career switch'};
  if (/\b(manager|boss)\b/.test(t)) return {tag: 'manager', noun: 'the manager talk'};
  if (/\b(emi|installment)\b/.test(t)) return {tag: 'emi', noun: 'your monthly EMI'};
  if (/\b(deposit|rent|lease|flat|landlord|property|house|home\s+purchase)\b/.test(t))
    return {tag: 'deposit', noun: 'your property plans'};
  if (/\b(big\s+purchase|purchase|buy\s+a|buying)\b/.test(t)) return {tag: 'purchase', noun: 'the big purchase'};
  if (/\b(invest|investment|sip|allocation|portfolio|mutual\s+fund)\b/.test(t))
    return {tag: 'investment', noun: 'your investment plan'};
  if (/\b(blood\s+(?:test|panel)|check-?up|doctor|medical|scan|lab|thyroid)\b/.test(t))
    return {tag: 'checkup', noun: 'your health check-up'};
  if (/\b(sleep|bedtime|wake-?up|insomnia)\b/.test(t)) return {tag: 'sleep', noun: 'your sleep routine'};
  if (/\b(walk|workout|gym|exercise)\b/.test(t)) return {tag: 'walk', noun: 'your morning walk'};
  if (/\b(dinner|meal|diet)\b/.test(t)) return {tag: 'meal', noun: 'your dinner routine'};
  if (/\b(energy|fatigue|hydration)\b/.test(t)) return {tag: 'energy', noun: 'your afternoon energy'};
  if (/\b(partner|spouse|wife|husband)\b/.test(t)) return {tag: 'partner', noun: 'your partner talk'};
  if (/\b(marriage|wedding|shaadi|shadi)\b/.test(t)) return {tag: 'marriage', noun: 'the marriage timeline'};
  if (/\b(parents|mother|father|mom|dad|family)\b/.test(t)) return {tag: 'family', noun: 'the family plan'};
  if (/\b(boundary|boundaries)\b/.test(t)) return {tag: 'boundary', noun: 'your home boundary'};
  if (/\b(burnout|overload|overwhelm)\b/.test(t)) return {tag: 'burnout', noun: 'your weekly workload'};
  if (/\b(screen|phone|scroll)\b/.test(t)) return {tag: 'screen', noun: 'your screen cutoff'};
  return null;
}

/**
 * Maps a raw user Ask question (which may contain typos, question phrasing, or Hinglish)
 * to a clean, grammatical intent/area label for Home cards. NEVER exposes raw Ask text in headings.
 */
export function cleanAskQuestionToTopicLabel(
  rawQuestion: string,
  focus: PillarKey,
  language: LanguageCode = 'en'
): string {
  const q = (rawQuestion || '').toLowerCase();
  const isHi = language === 'hi';

  // Job vs business choice
  if (
    (/\b(?:job|naukri|nokri|service)\b|नौकरी/.test(q) &&
      /\b(?:business|bussiness|startup|venture|vyapar|vyapaar|dhandha)\b|बिज़नेस|व्यापार/.test(q))
  ) {
    return isHi ? 'नौकरी या बिज़नेस का चुनाव' : 'your job or business choice';
  }
  // Career direction / industry / switch (including typos like indsmustries, indsutry, sectr, feild)
  if (
    /\b(?:industr\w*|indsmustr\w*|indsutr\w*|industir\w*|sector|sectr|field|feild|domain|domian|switch|swtich|career\s+(?:change|switch|move|direction)|which\s+(?:role|job|line))\b|इंडस्ट्री|सेक्टर|फील्ड|करियर\s+बदलाव/.test(
      q
    )
  ) {
    return isHi ? 'आपके करियर बदलाव' : 'your career switch';
  }
  if (/\b(?:offer|interview|job\s+search|hiring|job\s+change|new\s+job)\b|इंटरव्यू|नौकरी\s+ऑफर/.test(q)) {
    return isHi ? 'आपकी नौकरी की तलाश' : 'your job search';
  }
  if (/\b(?:appraisal|promotion|raise|hike|salary)\b|प्रमोशन|वेतन/.test(q)) {
    return isHi ? 'आपके प्रमोशन और वेतन' : 'your appraisal plans';
  }
  if (/\b(?:business|bussiness|startup|venture|founder|vyapar|shop|agency)\b|बिज़नेस|व्यापार/.test(q)) {
    return isHi ? 'आपके बिज़नेस प्लान' : 'your business plans';
  }
  if (/\b(?:flat|house|home|property|plot|rent|buy\s+a\s+flat|ghar|makaan)\b|फ्लैट|घर|प्रॉपर्टी/.test(q)) {
    return isHi ? 'आपकी प्रॉपर्टी योजना' : 'your property plans';
  }
  if (/\b(?:loan|lend|borrow|debt|emi|karz|udhar)\b|लोन|कर्ज|उधार/.test(q)) {
    return isHi ? 'आपके लोन फैसले' : 'your loan decision';
  }
  if (/\b(?:invest|investment|sip|savings|wealth|money|finance|paise)\b|निवेश|पैसा|धन/.test(q)) {
    return isHi ? 'आपकी आर्थिक योजना' : 'your money plans';
  }
  if (/\b(?:marri\w*|marraige|shaadi|shadi|wedding|vivah)\b|शादी|विवाह/.test(q)) {
    return isHi ? 'आपकी शादी की योजना' : 'your marriage plans';
  }
  if (/\b(?:partner|spouse|wife|husband|relationship|love|dating)\b|रिश्ता|पार्टनर/.test(q)) {
    return isHi ? 'आपके रिश्ते की स्पष्टता' : 'your relationship plans';
  }
  if (/\b(?:abroad|foreign|visa|relocat\w*|videsh|overseas)\b|विदेश|वीज़ा/.test(q)) {
    return isHi ? 'आपके विदेश जाने की योजना' : 'your relocation plans';
  }
  if (/\b(?:exam|study|mba|college|upsc|cat|gate|padhai|pariksha)\b|परीक्षा|पढ़ाई/.test(q)) {
    return isHi ? 'आपकी पढ़ाई और परीक्षा' : 'your study plans';
  }
  if (/\b(?:sleep|health|energy|burnout|stress|routine|diet|sehat)\b|स्वास्थ्य|सेहत|नींद/.test(q)) {
    return isHi ? 'आपकी दैनिक दिनचर्या' : 'your daily routine';
  }

  const fallbackByFocus: Record<PillarKey, {en: string; hi: string}> = {
    dharma: {en: 'your career direction', hi: 'आपके करियर की दिशा'},
    artha: {en: 'your money plans', hi: 'आपकी आर्थिक योजना'},
    kama: {en: 'your relationship focus', hi: 'आपके रिश्तों की स्पष्टता'},
    moksha: {en: 'your peace of mind', hi: 'आपके मन की शांति'},
    swasthya: {en: 'your daily routine', hi: 'आपकी दैनिक दिनचर्या'},
  };
  return isHi ? fallbackByFocus[focus].hi : fallbackByFocus[focus].en;
}

function cleanSubjectPhrase(raw: string, maxWords = 4): string {
  const domain = inferNaturalDomain(raw);
  const person = extractPersonFromText(raw);
  const amtNum = extractAmountInrFromText(raw);
  const amtCompact = amtNum ? formatCompactInr(amtNum) : null;

  if (person && amtCompact) {
    return `${person}'s ${amtCompact} terms`;
  }
  if (person && domain) {
    const bareNoun = domain.noun.replace(/^(the|your)\s+/i, '');
    return `${person}'s ${bareNoun}`;
  }
  if (domain && amtCompact) {
    const bareNoun = domain.noun.replace(/^(the|your)\s+/i, '');
    return `your ${amtCompact} ${bareNoun}`;
  }
  if (domain) {
    return domain.noun;
  }

  let stripped = raw
    .replace(
      /^(?:decide\s+(?:whether\s+to|if\s+to|terms\s+on|on|about)\s+|prepare\s+(?:for\s+)?|deliver\s+(?:this\s+week['’]?s\s+)?|resolve\s+|finalize\s+|review\s+|audit\s+|discuss\s+|schedule\s+|book\s+(?:overdue\s+)?|maintain\s+|plan\s+(?:one\s+)?|write\s+(?:pros\s+and\s+cons\s+for\s+)?|cut\s+(?:two\s+)?|track\s+|keep\s+(?:a\s+)?|protect\s+(?:a\s+)?|have\s+an?\s+|compare\s+(?:quotes\s+before\s+)?|shortlist\s+roles\s+and\s+decide\s+on\s+|coordinate\s+|share\s+(?:one\s+)?|call\s+(?:a\s+)?|set\s+a\s+clear\s+|finish\s+|pick\s+one\s+(?:concrete\s+)?|negotiate\s+|pay\s+|paying\s+|close\s+|closing\s+|renew\s+|send\s+|clear\s+(?:backlog\s+of\s+)?|unplug\s+(?:before\s+)?|need\s+to\s+|want\s+to\s+|trying\s+to\s+)/i,
      ''
    )
    .replace(/^(?:pending|upcoming|key|overdue|monthly|weekly|annual)\s+/i, '')
    .replace(/\b20\d{2}-\d{2}-\d{2}\b/g, '')
    .replace(/\s*\b(?:due|by|before)\s+\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\b\.?/gi, '')
    .replace(/[.?!]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Lowercase leading common word unless it's an acronym/proper noun (e.g. HDFC, EMI, Q4, Amit, Dr)
  if (/^[A-Z][a-z]/.test(stripped)) {
    const firstWord = stripped.split(/\s+/)[0];
    if (!person || firstWord !== person) {
      if (!/^(Dr|Mr|Ms|Mrs|HDFC|ICICI|SBI|Axis|Kotak|SIP|EMI|ITR|PF|HR)$/i.test(firstWord)) {
        stripped = stripped.charAt(0).toLowerCase() + stripped.slice(1);
      }
    }
  }

  return trimToMaxWords(stripped || raw.toLowerCase(), maxWords);
}

function buildConcreteSubject(ctx: UserAreaContextBundle, variantIdx: number): {
  subject: string;
  person: string | null;
  amount: string | null;
  dueDate: string | null;
  domainTag: NaturalDomainTag;
  secondarySubject: string;
} {
  const primaryLoop = ctx.areaLoops[variantIdx % Math.max(1, ctx.areaLoops.length)] ?? null;
  if (primaryLoop) {
    const domainInfo = inferNaturalDomain(primaryLoop.text);
    const subject = cleanSubjectPhrase(primaryLoop.text, 4);
    const secondLoop =
      ctx.areaLoops.length > 1
        ? ctx.areaLoops[(variantIdx + 1) % ctx.areaLoops.length]
        : null;
    const secondarySubject = secondLoop
      ? cleanSubjectPhrase(secondLoop.text, 4)
      : primaryLoop.person && primaryLoop.amountCompact
        ? `${primaryLoop.person}'s ${primaryLoop.amountCompact} terms`
        : subject;
    return {
      subject,
      person: primaryLoop.person,
      amount: primaryLoop.amountCompact,
      dueDate: primaryLoop.dueDateHuman,
      domainTag: domainInfo?.tag ?? null,
      secondarySubject,
    };
  }

  // Build from intake answers / worries / asks / moments / income / dependents
  const candidates: string[] = [];
  for (const v of Object.values(ctx.intakeAnswers)) {
    if (v.trim()) candidates.push(cleanSubjectPhrase(v, 4));
  }
  for (const a of ctx.recentAsks) {
    if (a.question.trim()) {
      candidates.push(cleanAskQuestionToTopicLabel(a.question, ctx.focus, ctx.language));
    }
  }
  for (const m of ctx.recentMoments) {
    const txt = m.customText || m.label;
    if (txt.trim()) candidates.push(cleanSubjectPhrase(txt, 4));
  }
  for (const w of ctx.biggestWorries) {
    if (w.trim()) candidates.push(cleanSubjectPhrase(w, 4));
  }
  for (const g of ctx.goalsInOwnWords) {
    if (g.trim()) candidates.push(cleanSubjectPhrase(g, 4));
  }
  if (ctx.unsettledNote) candidates.push(cleanSubjectPhrase(ctx.unsettledNote, 4));
  if (ctx.focus === 'artha' || ctx.focus === 'dharma') {
    for (const s of ctx.incomeSources) candidates.push(`${s.toLowerCase()} plan`);
  }
  if (ctx.focus === 'artha' || ctx.focus === 'kama') {
    for (const d of ctx.dependents) candidates.push(`${d.toLowerCase()} support`);
  }

  const deduped = Array.from(new Set(candidates.filter((c) => c.length >= 3)));
  const subject = deduped[variantIdx % Math.max(1, deduped.length)] ?? ctx.userSpecificTokens[0] ?? 'this decision';
  const secondarySubject =
    deduped.length > 1 ? deduped[(variantIdx + 1) % deduped.length] : subject;

  return {
    subject,
    person: null,
    amount: extractAmountInrFromText(subject) ? formatCompactInr(extractAmountInrFromText(subject)!) : null,
    dueDate: null,
    domainTag: inferNaturalDomain(subject)?.tag ?? null,
    secondarySubject,
  };
}

function synthesizeConcreteCopyVariant(
  ctx: UserAreaContextBundle,
  variantIdx: number
): GeneratedDailyCopyCandidate {
  const {subject, person, amount, dueDate, domainTag, secondarySubject} = buildConcreteSubject(
    ctx,
    variantIdx
  );
  const isHi = ctx.language === 'hi';
  const dueSuffix = dueDate ? ` before ${dueDate}` : '';
  const dueSuffixHi = dueDate ? ` (${dueDate} से पहले)` : '';

  // 1) Crisp natural phrasing when loop has person + amount (e.g. Amit + ₹4L)
  if (!isHi && person && amount) {
    const moveVariants = [
      trimToMaxWords(`Get ${person}'s ${amount} terms in writing${dueSuffix}`, 12),
      trimToMaxWords(`Send ${person} a written ${amount} repayment plan${dueSuffix}`, 12),
      trimToMaxWords(`Confirm ${person}'s ${amount} return timeline on paper${dueSuffix}`, 12),
      trimToMaxWords(
        dueDate
          ? `Review ${person}'s ${amount} loan terms before ${dueDate}`
          : `Review ${person}'s ${amount} terms before committing`,
        12
      ),
      trimToMaxWords(`Draft ${person}'s ${amount} payout cap and dates${dueSuffix}`, 12),
      trimToMaxWords(
        dueDate
          ? `Check your buffer for ${person}'s ${amount} transfer before ${dueDate}`
          : `Check your buffer before ${person}'s ${amount} transfer`,
        12
      ),
      trimToMaxWords(`Ask ${person} for written ${amount} milestones${dueSuffix}`, 12),
      trimToMaxWords(`Set a firm ${amount} limit with ${person}${dueSuffix}`, 12),
    ];
    const doVariants = [
      trimToMaxWords(`Write ${person}'s ${amount} repayment terms`, 6),
      trimToMaxWords(`Verify buffer for ${person}'s ${amount}`, 6),
      trimToMaxWords(`Confirm ${person}'s ${amount} return date`, 6),
      trimToMaxWords(`Message ${person} on ${amount} schedule`, 6),
      trimToMaxWords(`Cap ${person}'s ${amount} amount first`, 6),
      trimToMaxWords(`Note ${person}'s ${amount} due date`, 6),
      trimToMaxWords(`Check cash before ${person}'s ${amount}`, 6),
      trimToMaxWords(`Document ${person}'s ${amount} transfer terms`, 6),
    ];
    const avoidVariants = [
      trimToMaxWords(`Lending ${person} ${amount} without written dates`, 7),
      trimToMaxWords(`Verbal promises on ${person}'s ${amount}`, 6),
      trimToMaxWords(`Rushing ${person}'s ${amount} under pressure`, 6),
      trimToMaxWords(`Transferring ${person} ${amount} before checking buffer`, 7),
      trimToMaxWords(`Skipping written terms for ${person}'s ${amount}`, 7),
      trimToMaxWords(`Committing full ${amount} to ${person} today`, 7),
      trimToMaxWords(`Guessing ${person}'s ${amount} return date`, 6),
      trimToMaxWords(`Unwritten ${amount} handover to ${person}`, 6),
    ];
    const headlineVariants = [
      trimToMaxWords(`Clarify ${person}'s ${amount} terms${dueSuffix}`, 10),
      trimToMaxWords(`Protect cash around ${person}'s ${amount} call`, 10),
      trimToMaxWords(`Put ${person}'s ${amount} schedule in writing`, 10),
    ];
    const calmVariants = [
      trimToMaxWords(
        dueDate
          ? `Write ${person}'s ${amount} repayment dates down before ${dueDate}`
          : `Write ${person}'s ${amount} repayment dates down before answering`,
        12
      ),
      trimToMaxWords(`Verify your monthly buffer before deciding on ${person}'s ${amount}`, 12),
      trimToMaxWords(`Share clear ${amount} terms with ${person} instead of rushing`, 12),
    ];
    const v = variantIdx % moveVariants.length;
    return {
      move: moveVariants[v],
      doItem: doVariants[v],
      avoidItem: avoidVariants[v],
      headline: headlineVariants[variantIdx % headlineVariants.length],
      calmStep: calmVariants[variantIdx % calmVariants.length],
    };
  }

  // 2) Crisp natural phrasing for loan/lending loops without person/amount
  if (!isHi && domainTag === 'loan') {
    const moveVariants = [
      trimToMaxWords(`Put the loan amount and repayment date in writing${dueSuffix}`, 12),
      trimToMaxWords(
        dueDate
          ? `Check your monthly cash buffer for the loan before ${dueDate}`
          : `Check your monthly cash buffer before agreeing to the loan`,
        12
      ),
      trimToMaxWords(`Set a firm rupee ceiling on the loan request${dueSuffix}`, 12),
      trimToMaxWords(
        dueDate
          ? `Write exact loan repayment milestones before ${dueDate}`
          : `Write exact loan repayment milestones before sending money`,
        12
      ),
      trimToMaxWords(`Compare the loan ask against your fixed monthly bills${dueSuffix}`, 12),
      trimToMaxWords(`Confirm written loan terms and return dates first${dueSuffix}`, 12),
      trimToMaxWords(
        dueDate
          ? `Review your emergency runway for the loan before ${dueDate}`
          : `Review your emergency runway before finalizing the loan`,
        12
      ),
      trimToMaxWords(`Share your written loan limit plainly instead of guessing${dueSuffix}`, 12),
    ];
    const doVariants = [
      trimToMaxWords(`Put loan amount and date in writing`, 7),
      trimToMaxWords(`Check cash buffer before the loan`, 6),
      trimToMaxWords(`Set a clear loan ceiling`, 6),
      trimToMaxWords(`Write loan repayment milestones down`, 6),
      trimToMaxWords(`Check monthly bills against loan`, 6),
      trimToMaxWords(`Confirm written loan return date`, 6),
      trimToMaxWords(`Verify cash runway before the loan`, 6),
      trimToMaxWords(`Share your loan limit clearly`, 6),
    ];
    const avoidVariants = [
      trimToMaxWords(`Giving a loan without written repayment terms`, 7),
      trimToMaxWords(`Making verbal promises on the loan`, 6),
      trimToMaxWords(`Rushing the loan decision under pressure`, 6),
      trimToMaxWords(`Sending loan funds before checking buffer`, 6),
      trimToMaxWords(`Skipping repayment dates on the loan`, 6),
      trimToMaxWords(`Agreeing to a loan beyond your limit`, 7),
      trimToMaxWords(`Deciding the loan late at night`, 6),
      trimToMaxWords(`Leaving loan return dates unspoken`, 6),
    ];
    const headlineVariants = [
      trimToMaxWords(`Put your loan terms in writing${dueSuffix}`, 10),
      trimToMaxWords(`Protect your buffer around the loan${dueSuffix}`, 10),
      trimToMaxWords(`Set clear repayment dates for the loan${dueSuffix}`, 10),
    ];
    const v = variantIdx % moveVariants.length;
    return {
      move: moveVariants[v],
      doItem: doVariants[v],
      avoidItem: avoidVariants[v],
      headline: headlineVariants[variantIdx % headlineVariants.length],
      calmStep: moveVariants[v],
    };
  }

  if (isHi) {
    const moveVariantsHi = [
      trimToMaxWords(`${subject} के लिए अगला ठोस कदम लिखें${dueSuffixHi}`, 12),
      trimToMaxWords(`${subject} पर लिखित शर्तें या मुख्य बिंदु तय करें${dueSuffixHi}`, 12),
      trimToMaxWords(`${subject} की तैयारी आज 20 मिनट में पक्की करें${dueSuffixHi}`, 12),
      trimToMaxWords(`${subject} पर स्पष्ट संदेश या निर्णय नोट तैयार करें${dueSuffixHi}`, 12),
      trimToMaxWords(`${subject} से जुड़ी तारीख और प्राथमिकता तय करें${dueSuffixHi}`, 12),
      trimToMaxWords(`${subject} के दो व्यावहारिक विकल्प कागज़ पर तुलना करें${dueSuffixHi}`, 12),
      trimToMaxWords(`${subject} को आगे बढ़ाने के लिए एक सीधी बातचीत तय करें${dueSuffixHi}`, 12),
      trimToMaxWords(`${subject} की ज़रूरी जाँच-सूची आज पूरी करें${dueSuffixHi}`, 12),
    ];
    const doVariantsHi = [
      trimToMaxWords(`${subject} के मुख्य बिंदु लिखें`, 6),
      trimToMaxWords(`${subject} की तारीख तय करें`, 6),
      trimToMaxWords(`${subject} पर स्पष्ट संदेश भेजें`, 6),
      trimToMaxWords(`${subject} की तैयारी जाँचें`, 6),
      trimToMaxWords(`${subject} के विकल्प तुलना करें`, 6),
      trimToMaxWords(`${subject} का अगला चरण तय करें`, 6),
      trimToMaxWords(`${subject} पर लिखित नोट रखें`, 6),
      trimToMaxWords(`${subject} की समय-सीमा पक्की करें`, 6),
    ];
    const avoidVariantsHi = [
      trimToMaxWords(`${subject} को बिना तैयारी टालना`, 6),
      trimToMaxWords(`${subject} पर जल्दबाज़ी में हाँ कहना`, 6),
      trimToMaxWords(`${subject} की शर्तें बिना लिखे छोड़ना`, 6),
      trimToMaxWords(`${subject} में अस्पष्ट वादा करना`, 6),
      trimToMaxWords(`${subject} पर तनाव में फैसला लेना`, 6),
      trimToMaxWords(`${subject} के लिए बिना जाँचे सहमति देना`, 6),
      trimToMaxWords(`${subject} पर देरी से जवाब देना`, 6),
      trimToMaxWords(`${subject} में अधूरी जानकारी पर भरोसा`, 6),
    ];
    const v = variantIdx % moveVariantsHi.length;
    return {
      move: moveVariantsHi[v],
      doItem: doVariantsHi[v],
      avoidItem: avoidVariantsHi[v],
      headline: trimToMaxWords(`${subject} पर स्पष्ट कदम बढ़ाएँ${dueSuffixHi}`, 10),
      calmStep: moveVariantsHi[v],
    };
  }

  // English concrete area-pure templates anchored directly to `subject` and `secondarySubject`
  const moveTemplatesByArea: Record<PillarKey, string[]> = {
    dharma: [
      `Draft three clear points for ${subject}${dueSuffix}`,
      `Send a concise status note on ${subject}${dueSuffix}`,
      `Lock the next milestone for ${subject}${dueSuffix}`,
      `Prepare your numbers and proof for ${subject}${dueSuffix}`,
      `Schedule the key conversation on ${subject}${dueSuffix}`,
      `Review open questions blocking ${subject}${dueSuffix}`,
      `Confirm scope and timeline for ${subject}${dueSuffix}`,
      `Write your direct ask for ${subject}${dueSuffix}`,
    ],
    artha: [
      `Put written numbers and dates on ${subject}${dueSuffix}`,
      `Check your monthly cash buffer against ${subject}${dueSuffix}`,
      `Compare two quotes or options for ${subject}${dueSuffix}`,
      `Verify every repayment or fee term for ${subject}${dueSuffix}`,
      `Set a firm rupee ceiling for ${subject}${dueSuffix}`,
      `List fixed bills alongside ${subject}${dueSuffix}`,
      `Confirm written terms before paying on ${subject}${dueSuffix}`,
      `Review cash runway before acting on ${subject}${dueSuffix}`,
    ],
    kama: [
      `Schedule a 15-minute phone-free talk on ${subject}${dueSuffix}`,
      `Share one honest expectation around ${subject}${dueSuffix}`,
      `Call and listen first regarding ${subject}${dueSuffix}`,
      `Agree on one shared plan for ${subject}${dueSuffix}`,
      `Write down what matters most in ${subject}${dueSuffix}`,
      `Check in warmly before deciding on ${subject}${dueSuffix}`,
      `Name a clear, kind boundary around ${subject}${dueSuffix}`,
      `Pick a relaxed evening slot for ${subject}${dueSuffix}`,
    ],
    moksha: [
      `Write two concrete options to resolve ${subject}${dueSuffix}`,
      `Drop one extra demand while handling ${subject}${dueSuffix}`,
      `Set a clear evening boundary around ${subject}${dueSuffix}`,
      `Name what you control in ${subject}${dueSuffix}`,
      `Park unanswered worries about ${subject} until morning`,
      `Take 15 offline minutes to sort ${subject}${dueSuffix}`,
      `Pick one realistic deadline to settle ${subject}${dueSuffix}`,
      `Close the open loop on ${subject} in writing`,
    ],
    swasthya: [
      `Lock today's exact time slot for ${subject}${dueSuffix}`,
      `Prep tonight's routine to protect ${subject}${dueSuffix}`,
      `Log your energy pattern around ${subject}${dueSuffix}`,
      `Block 30 minutes on your calendar for ${subject}${dueSuffix}`,
      `Keep meals and water steady around ${subject}${dueSuffix}`,
      `Set an evening alarm supporting ${subject}${dueSuffix}`,
      `Book or confirm your next slot for ${subject}${dueSuffix}`,
      `Protect recovery hours around ${subject}${dueSuffix}`,
    ],
  };

  const doTemplatesByArea: Record<PillarKey, string[]> = {
    dharma: [
      `Outline bullets for ${subject}`,
      `Confirm timeline on ${subject}`,
      `Share update on ${subject}`,
      `Prep facts for ${subject}`,
      `Book call on ${subject}`,
      `Clarify scope of ${subject}`,
      `Review notes for ${subject}`,
      `Write next step on ${subject}`,
    ],
    artha: [
      `Verify numbers for ${subject}`,
      `Write terms for ${subject}`,
      `Check buffer before ${subject}`,
      `Compare quotes for ${subject}`,
      `Cap budget on ${subject}`,
      `Confirm dates on ${subject}`,
      `Audit fees in ${subject}`,
      `Note runway before ${subject}`,
    ],
    kama: [
      `Listen first on ${subject}`,
      `Pick calm slot for ${subject}`,
      `Share needs around ${subject}`,
      `Call warmly about ${subject}`,
      `Plan together on ${subject}`,
      `Check in about ${subject}`,
      `Keep tone gentle on ${subject}`,
      `Confirm plans for ${subject}`,
    ],
    moksha: [
      `Write options for ${subject}`,
      `Set cutoff around ${subject}`,
      `List controls for ${subject}`,
      `Pause noise around ${subject}`,
      `Clarify timing on ${subject}`,
      `Park doubts about ${subject}`,
      `Pick one anchor for ${subject}`,
      `Close notes on ${subject}`,
    ],
    swasthya: [
      `Schedule slot for ${subject}`,
      `Track progress on ${subject}`,
      `Protect sleep for ${subject}`,
      `Prep meals for ${subject}`,
      `Keep hydration for ${subject}`,
      `Set reminder for ${subject}`,
      `Book check-in for ${subject}`,
      `Log energy on ${subject}`,
    ],
  };

  const avoidTemplatesByArea: Record<PillarKey, string[]> = {
    dharma: [
      `Entering ${secondarySubject} unprepared`,
      `Accepting vague terms for ${secondarySubject}`,
      `Rushing replies on ${secondarySubject}`,
      `Guessing dates for ${secondarySubject}`,
      `Skipping prep for ${secondarySubject}`,
      `Leaving ${secondarySubject} terms verbal`,
      `Delaying follow-up on ${secondarySubject}`,
      `Overpromising on ${secondarySubject}`,
    ],
    artha: [
      `Paying without written terms for ${secondarySubject}`,
      `Ignoring cash buffer for ${secondarySubject}`,
      `Rushing ${secondarySubject} under pressure`,
      `Skipping fine print on ${secondarySubject}`,
      `Verbal deals on ${secondarySubject}`,
      `Guessing total cost of ${secondarySubject}`,
      `Unplanned add-ons to ${secondarySubject}`,
      `Deciding ${secondarySubject} late at night`,
    ],
    kama: [
      `Arguing ${secondarySubject} late at night`,
      `Assuming unspoken views on ${secondarySubject}`,
      `Rushing conclusions on ${secondarySubject}`,
      `Texting frustration about ${secondarySubject}`,
      `Interrupting during ${secondarySubject}`,
      `Mixing old gripes into ${secondarySubject}`,
      `Avoiding honesty around ${secondarySubject}`,
      `Pushing ${secondarySubject} while tired`,
    ],
    moksha: [
      `Doomscrolling instead of sorting ${secondarySubject}`,
      `Replaying ${secondarySubject} past midnight`,
      `Chasing external answers on ${secondarySubject}`,
      `Adding extra commitments over ${secondarySubject}`,
      `Checking messages nonstop on ${secondarySubject}`,
      `Forcing instant closure on ${secondarySubject}`,
      `Bottling up stress from ${secondarySubject}`,
      `Skipping rest while facing ${secondarySubject}`,
    ],
    swasthya: [
      `Skipping rest around ${secondarySubject}`,
      `Late heavy dinners hurting ${secondarySubject}`,
      `Ignoring fatigue signals during ${secondarySubject}`,
      `Pushing screens past bedtime for ${secondarySubject}`,
      `Missing water breaks during ${secondarySubject}`,
      `Overloading schedule over ${secondarySubject}`,
      `Postponing ${secondarySubject} another week`,
      `Skipping recovery after ${secondarySubject}`,
    ],
  };

  const headlineTemplates: string[] = [
    `Move ${subject} forward with clear terms${dueSuffix}`,
    `Put concrete numbers on ${subject}${dueSuffix}`,
    `Steady progress on ${subject}${dueSuffix}`,
    `Protect your energy around ${subject}${dueSuffix}`,
    `Lock one real detail on ${subject}${dueSuffix}`,
    `Prepare well for ${subject}${dueSuffix}`,
    `Keep ${subject} grounded and clear${dueSuffix}`,
    `Take one real step on ${subject}${dueSuffix}`,
  ];

  const moves = moveTemplatesByArea[ctx.focus];
  const dos = doTemplatesByArea[ctx.focus];
  const avoids = avoidTemplatesByArea[ctx.focus];
  const v = variantIdx % moves.length;

  return {
    move: trimToMaxWords(moves[v], 12),
    doItem: trimToMaxWords(dos[v], 8),
    avoidItem: trimToMaxWords(avoids[v], 8),
    headline: trimToMaxWords(headlineTemplates[v % headlineTemplates.length], 12),
    calmStep: trimToMaxWords(moves[v], 12),
  };
}

// =========================================================================
// 7. MODEL CALLERS (STRICT SPLIT: CLAUDE = PRACTICAL, GEMINI = BECAUSE TAG)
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

export type DailyClaudeCaller = (
  systemPrompt: string,
  userPrompt: string
) => Promise<{parsed: Record<string, unknown> | null; model: string}>;

export type DailyGeminiCaller = (
  systemInstruction: string,
  userPrompt: string
) => Promise<{parsed: Record<string, unknown> | null; model: string}>;

async function defaultCallClaudePractical(
  systemPrompt: string,
  userPrompt: string
): Promise<{parsed: Record<string, unknown> | null; model: string}> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const model = getGeminiFastModel();
  if (!apiKey || process.env.VITEST) {
    return {parsed: null, model: 'deterministic_context'};
  }
  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
    });
    const response = await ai.models.generateContent({
      model,
      contents: userPrompt,
      config: buildGeminiGenerationConfig(model, {
        systemInstruction: systemPrompt,
        responseMimeType: 'application/json',
        maxOutputTokens: 700,
      }),
    });
    const text = extractGeminiResponseText(response, model, 'DailyPracticalGemini');
    return {parsed: extractFirstJsonObject(text), model};
  } catch {
    return {parsed: null, model: 'deterministic_context'};
  }
}

async function defaultCallGeminiBecauseTag(
  systemInstruction: string,
  userPrompt: string
): Promise<{parsed: Record<string, unknown> | null; model: string}> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const model = getGeminiFastModel();
  if (!apiKey || process.env.VITEST) {
    return {parsed: null, model: 'engine_deterministic'};
  }
  try {
    const ai = new GoogleGenAI({apiKey});
    const response = await ai.models.generateContent({
      model,
      contents: userPrompt,
      config: buildGeminiGenerationConfig(model, {
        systemInstruction,
        responseMimeType: 'application/json',
        maxOutputTokens: 200,
      }),
    });
    const text = extractGeminiResponseText(response, model, 'DailyBecauseGemini');
    return {parsed: extractFirstJsonObject(text), model};
  } catch {
    return {parsed: null, model: 'engine_deterministic'};
  }
}

// =========================================================================
// 8. FULL ORCHESTRATOR: PERSONALIZED COPY + GENERIC GUARD (2 RETRIES) + BECAUSE TAG
// =========================================================================

export interface PersonalizedDailyCopyOutput {
  needsContext: boolean;
  move: string;
  doItem: string;
  avoidItem: string;
  headline: string;
  calmStep: string;
  becauseTag: string;
  becauseDetail: string;
  coldStartPrompt: string | null;
  coldStartChips: Array<{key: string; label: string}>;
  concreteTokensUsed: string[];
  practicalModel: string;
  astroModel: string;
  attemptsUsed: number;
}

export async function generatePersonalizedDailyCopy(params: {
  userContext: UserAreaContextBundle;
  engineFacts: DailyEngineFacts;
  recent7DayLines: Set<string>;
  dateSeedOffset: number;
  claudeCallerOverride?: DailyClaudeCaller;
  geminiCallerOverride?: DailyGeminiCaller;
}): Promise<PersonalizedDailyCopyOutput> {
  const {userContext, engineFacts, recent7DayLines, dateSeedOffset} = params;
  const lang = normalizeLanguage(userContext.language);
  const coldStart = getColdStartCardForArea(userContext.focus, lang);

  // 1) GEMINI writes ONLY the "because" chart-fact tag + 1-line detail from engine facts
  const deterministicBecause = buildDeterministicBecauseTag(engineFacts, lang);
  let becauseTag = deterministicBecause.becauseTag;
  let becauseDetail = deterministicBecause.becauseDetail;
  let astroModel = 'engine_deterministic';

  const geminiCaller = params.geminiCallerOverride ?? defaultCallGeminiBecauseTag;
  const geminiSystem = [
    'You write ONE tiny plain-language astrology "because" tag (<= 6 words, e.g. "Moon in your 10th today" or "Rahu–Venus period active") and ONE calm detail line (<= 24 words) strictly from the provided verified engine facts.',
    'NEVER use Sanskrit jargon (no Chandrashtama, Ashtama, Mahadasha, Antardasha, Lagna, Tara Bala) in becauseTag.',
    'NEVER invent planets, signs, houses, or dates not in the input.',
    'NEVER give advice or practical steps. NEVER use fear or guarantee language.',
    buildHumanAstrologerStyleBlock(lang),
    'Return strict JSON: {"becauseTag": string, "becauseDetail": string}.',
  ].join('\n');
  const geminiUser = JSON.stringify({
    language: lang,
    area: userContext.focus,
    engineFacts,
  });
  const gemRes = await geminiCaller(geminiSystem, geminiUser);
  if (gemRes.parsed) {
    const rawTag = typeof gemRes.parsed.becauseTag === 'string' ? gemRes.parsed.becauseTag.trim() : '';
    const rawDetail =
      typeof gemRes.parsed.becauseDetail === 'string' ? gemRes.parsed.becauseDetail.trim() : '';
    const hasJargonInTag = /\b(chandrashtama|ashtama|mahadasha|antardasha|lagna|tara\s+bala|nakshatra)\b/i.test(rawTag);
    if (
      rawTag.length >= 4 &&
      rawTag.split(/\s+/).length <= 8 &&
      !/\b20\d{2}-\d{2}-\d{2}\b/.test(rawTag) &&
      !hasJargonInTag
    ) {
      becauseTag = rawTag;
      if (rawDetail.length >= 8 && rawDetail.length <= 220 && !/\b20\d{2}-\d{2}-\d{2}\b/.test(rawDetail)) {
        becauseDetail = rawDetail;
      }
      astroModel = gemRes.model;
    }
  }

  // 2) COLD START: if user has NO loops, intake, asks, or moments for this area -> NEVER invent generic copy!
  if (!userContext.hasRealContextForArea || userContext.userSpecificTokens.length === 0) {
    return {
      needsContext: true,
      move: '',
      doItem: '',
      avoidItem: '',
      headline: '',
      calmStep: '',
      becauseTag,
      becauseDetail,
      coldStartPrompt: coldStart.prompt,
      coldStartChips: coldStart.chips,
      concreteTokensUsed: [],
      practicalModel: 'cold_start_prompt',
      astroModel,
      attemptsUsed: 0,
    };
  }

  // 3) CLAUDE writes practical lines (Move, Do, Avoid, Headline, CalmStep) + Generic Guard with up to 2 regenerations
  const rawLoopTitles = userContext.areaLoops.map((l) => l.text);
  const rawAskQuestions = userContext.recentAsks.map((a) => a.question);
  const cleanedAskTopics = userContext.recentAsks.map((a) => ({
    topic: cleanAskQuestionToTopicLabel(a.question, userContext.focus, lang),
    dateIst: a.dateIst,
  }));
  const claudeCaller = params.claudeCallerOverride ?? defaultCallClaudePractical;
  const hasLiveClaude = Boolean(params.claudeCallerOverride || process.env.ANTHROPIC_API_KEY?.trim());
  const claudeSystem = [
    'You are a calm, practical advisor writing personalized daily action lines for ONE specific user.',
    'STRICT NON-ASTRO RULE: Do NOT mention astrology, planets, signs, dashas, nakshatras, or transits.',
    'OUTPUT RULES:',
    '- Every single field (move, doItem, avoidItem, headline, calmStep) MUST include at least one concrete item from the user context: a person name, ₹ amount, human due date (like "10 Dec", NEVER YYYY-MM-DD), role, company, or specific loop/topic noun.',
    '- NEVER paste a loop title or raw user Ask question text/typos into a headline or template (e.g. NEVER write "Prepare well for indsmustries good for me"). Use clean, grammatical topic labels like "Prepare for your career switch".',
    '- Every line MUST be a complete sentence/phrase — NEVER truncate mid-phrase or end with a dangling word like "without", "on", "for", "with", "to", or "before".',
    '- Example with name: "Get Amit\'s ₹4L terms in writing before 20 Dec". Example without name: "Put the loan amount and repayment date in writing".',
    '- move <= 12 words, doItem <= 6 words, avoidItem <= 7 words, headline <= 10 words, calmStep <= 12 words. Real verb + object.',
    `- NEVER use any banned generic phrase: ${BANNED_GENERIC_PHRASES.join(', ')}.`,
    '- NEVER repeat any line in recent7DayLinesToAvoid.',
    userContext.focus === 'swasthya'
      ? '- Health area: NEVER mention partner, spouse, marriage, or relationships.'
      : '',
    buildHumanAstrologerStyleBlock(lang),
    'Return strict JSON: {"move": string, "doItem": string, "avoidItem": string, "headline": string, "calmStep": string}.',
  ]
    .filter(Boolean)
    .join('\n');

  let lastRejectReasons: string[] = [];
  let practicalModel = 'deterministic_context';

  // Up to 3 total attempts (1 initial + up to 2 regenerations)
  for (let attempt = 0; attempt < 3; attempt++) {
    let candidate: GeneratedDailyCopyCandidate | null = null;

    if (hasLiveClaude) {
      const userPrompt = JSON.stringify({
        language: lang,
        area: userContext.focus,
        areaLabel: lang === 'hi' ? AREA_DISPLAY_HI[userContext.focus] : AREA_DISPLAY_EN[userContext.focus],
        intakeAnswers: userContext.intakeAnswers,
        incomeSources: userContext.incomeSources,
        dependents: userContext.dependents,
        biggestWorries: userContext.biggestWorries,
        goalsInOwnWords: userContext.goalsInOwnWords,
        unsettledNote: userContext.unsettledNote,
        openLoopsInArea: userContext.areaLoops,
        recentAskTopics: cleanedAskTopics,
        recentMoments: userContext.recentMoments,
        previousAcceptedMoves: userContext.recentMoves,
        requiredUserSpecificTokens: userContext.userSpecificTokens.slice(0, 20),
        recent7DayLinesToAvoid: Array.from(recent7DayLines).slice(0, 21),
        engineTimingContext: {
          windowRange: engineFacts.areaWindowRange,
          windowStrength: engineFacts.areaWindowStrength,
        },
        retryFeedback:
          attempt > 0
            ? `Previous attempt was REJECTED by generic guard for: ${lastRejectReasons.join(
                ', '
              )}. Fix EVERY rejection: write natural complete sentences with concrete tokens from requiredUserSpecificTokens, no verbatim loop or raw Ask text pasting, and no dangling endings.`
            : undefined,
      });

      const res = await claudeCaller(claudeSystem, userPrompt);
      if (res.parsed) {
        const move = typeof res.parsed.move === 'string' ? res.parsed.move.trim() : '';
        const doItem = typeof res.parsed.doItem === 'string' ? res.parsed.doItem.trim() : '';
        const avoidItem = typeof res.parsed.avoidItem === 'string' ? res.parsed.avoidItem.trim() : '';
        const headline = typeof res.parsed.headline === 'string' ? res.parsed.headline.trim() : '';
        const calmStep =
          typeof res.parsed.calmStep === 'string' && res.parsed.calmStep.trim()
            ? res.parsed.calmStep.trim()
            : move;
        candidate = {move, doItem, avoidItem, headline, calmStep};
        practicalModel = res.model;
      }
    }

    // Deterministic concrete context synthesizer if no live Claude key (or API returned null when no override was injected)
    if (!candidate && !params.claudeCallerOverride) {
      // Pick first non-repeating variant across 8 concrete rotations
      let chosen: GeneratedDailyCopyCandidate | null = null;
      for (let shift = 0; shift < 8; shift++) {
        const tryCand = synthesizeConcreteCopyVariant(userContext, dateSeedOffset + attempt + shift);
        const quickCheck = validateDailyCopyWithGenericGuard({
          candidate: tryCand,
          focus: userContext.focus,
          userTokens: userContext.userSpecificTokens,
          recent7DayLines,
          language: lang,
          rawLoopTitles,
          rawAskQuestions,
          recordMetric: false,
        });
        if (quickCheck.valid) {
          chosen = tryCand;
          break;
        }
      }
      candidate = chosen ?? synthesizeConcreteCopyVariant(userContext, dateSeedOffset + attempt);
      practicalModel = 'deterministic_context';
    }

    if (!candidate) {
      lastRejectReasons = ['empty_model_response'];
      recordGuardAttempt(true, lastRejectReasons);
      continue;
    }

    const check = validateDailyCopyWithGenericGuard({
      candidate,
      focus: userContext.focus,
      userTokens: userContext.userSpecificTokens,
      recent7DayLines,
      language: lang,
      rawLoopTitles,
      rawAskQuestions,
      recordMetric: true,
    });

    if (check.valid) {
      return {
        needsContext: false,
        move: candidate.move,
        doItem: candidate.doItem,
        avoidItem: candidate.avoidItem,
        headline: candidate.headline,
        calmStep: candidate.calmStep,
        becauseTag,
        becauseDetail,
        coldStartPrompt: null,
        coldStartChips: [],
        concreteTokensUsed: check.matchedTokens,
        practicalModel,
        astroModel,
        attemptsUsed: attempt + 1,
      };
    }

    lastRejectReasons = check.reasons;
  }

  // 4) Exhausted 2 regenerations -> fall back to Cold Start Context Card (NEVER emit generic filler!)
  return {
    needsContext: true,
    move: '',
    doItem: '',
    avoidItem: '',
    headline: '',
    calmStep: '',
    becauseTag,
    becauseDetail,
    coldStartPrompt: coldStart.prompt,
    coldStartChips: coldStart.chips,
    concreteTokensUsed: [],
    practicalModel: 'guard_fallback_cold_start',
    astroModel,
    attemptsUsed: 3,
  };
}
