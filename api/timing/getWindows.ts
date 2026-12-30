import {DateTime} from 'luxon';
import type {ChartResult} from '../../src/types/chart.ts';
import type {
  ConfidenceLevel,
  PersonalContextRecord,
  PillarKey,
  SeasonWindowStrength,
} from '../../src/types/compass.ts';
import type {LanguageCode, TimeConfidence} from '../../src/types/divtara.ts';

export interface UnifiedTimingWindow {
  windowId: string;
  area: PillarKey;
  startDateIst: string;
  endDateIst: string;
  dateRange: string; // e.g. "6–21 Dec"
  rangeLabel: string; // e.g. "Best window: 6–21 Dec, mornings"
  endDateShort: string;
  nextMonthShort: string;
  strength: SeasonWindowStrength;
  confidence: ConfidenceLevel;
  confidenceDisplay: string;
  approximate: boolean;
  timeOfDay: string;
  signalCount: number;
  score: number;
}

export interface GetWindowsInput {
  uid?: string;
  area: PillarKey;
  dateRange?: {start?: Date; days?: number};
  chart: ChartResult | null;
  personalContext?: PersonalContextRecord | null;
  now?: Date;
  language?: LanguageCode;
}

const WINDOW_TIME_OF_DAY: Record<PillarKey, string> = {
  dharma: 'mornings',
  artha: 'late mornings',
  kama: 'evenings',
  moksha: 'early mornings',
  swasthya: 'mornings & wind-down',
};

const PILLAR_START_OFFSET_DAYS: Record<PillarKey, number> = {
  dharma: 2,
  artha: 4,
  kama: 6,
  moksha: 1,
  swasthya: 0,
};

const PILLAR_HOUSES: Record<PillarKey, number[]> = {
  dharma: [1, 9, 10],
  artha: [2, 6, 11],
  kama: [3, 4, 5, 7],
  moksha: [8, 12, 9],
  swasthya: [1, 6, 8],
};

const PILLAR_BENEFIC_LORDS: Record<PillarKey, string[]> = {
  dharma: ['Jupiter', 'Sun', 'Mercury'],
  artha: ['Jupiter', 'Venus', 'Mercury'],
  kama: ['Venus', 'Moon', 'Jupiter'],
  moksha: ['Jupiter', 'Ketu', 'Moon'],
  swasthya: ['Sun', 'Moon', 'Jupiter'],
};

const PILLAR_PACING_LORDS: Record<PillarKey, string[]> = {
  dharma: ['Saturn', 'Rahu'],
  artha: ['Saturn', 'Ketu'],
  kama: ['Saturn', 'Rahu', 'Ketu'],
  moksha: ['Saturn', 'Mars'],
  swasthya: ['Saturn', 'Rahu', 'Mars'],
};

/**
 * Single confidence resolver used across Home, Disha, Ask, First Reading, and Push alerts.
 * Never claims "High confidence" on unknown birth time or thin signals.
 */
export function resolveUnifiedConfidence(params: {
  hasChart: boolean;
  timeConfidence: TimeConfidence | undefined;
  signalCount: number;
  absScore: number;
}): ConfidenceLevel {
  if (!params.hasChart || params.timeConfidence === 'unknown') return 'Low';
  if (params.timeConfidence === 'exact' && params.absScore >= 2 && params.signalCount >= 3) {
    return 'High';
  }
  if (params.absScore >= 1 && params.signalCount >= 2) {
    return 'Medium';
  }
  return 'Low';
}

/**
 * Human-friendly confidence display that NEVER emits banned "High confidence" phrasing.
 */
export function formatUnifiedConfidenceLabel(
  confidence: ConfidenceLevel,
  timeConfidence: TimeConfidence | undefined,
  language: LanguageCode = 'en'
): string {
  if (timeConfidence === 'unknown') {
    if (language === 'hi') return 'अनुमानित (जन्म समय अज्ञात)';
    if (language === 'hinglish') return 'Approximate (birth time unknown)';
    return 'Approximate (birth time unknown)';
  }
  if (confidence === 'High') {
    if (language === 'hi') return 'मजबूत समय संकेत';
    if (language === 'hinglish') return 'Stronger timing signal';
    return 'Stronger timing signal';
  }
  if (confidence === 'Medium') {
    if (language === 'hi') return 'मध्यम समय संकेत';
    if (language === 'hinglish') return 'Moderate timing signal';
    return 'Moderate timing signal';
  }
  if (language === 'hi') return 'हल्का समय संकेत';
  if (language === 'hinglish') return 'Lighter timing signal';
  return 'Lighter timing signal';
}

/**
 * Consistent window quality label that NEVER contradicts confidenceDisplay
 * (e.g. never pairs "Good window" with "Lighter timing signal").
 */
export function formatConsistentWindowBadge(
  strength: SeasonWindowStrength,
  confidence: ConfidenceLevel,
  language: LanguageCode = 'en'
): string {
  if (strength === 'lower-energy') {
    if (language === 'hi') return 'सतर्क समय';
    return 'Careful window';
  }
  if (confidence === 'Low') {
    if (language === 'hi') return 'हल्का समय';
    return 'Lighter window';
  }
  if (strength === 'supportive') {
    if (language === 'hi') return 'अच्छा समय';
    return 'Good window';
  }
  if (language === 'hi') return 'स्थिर समय';
  return 'Steady window';
}

/**
 * SINGLE SOURCE OF TRUTH for timing windows across:
 * Home, Disha (Your Season), First Reading, Ask, Pushes, and Alerts.
 * Same user + area + date ALWAYS returns the exact same dates, strength, and confidence.
 */
export function getWindows(input: GetWindowsInput): UnifiedTimingWindow[] {
  const {area, chart, personalContext} = input;
  const lang = input.language ?? personalContext?.preferredLanguage ?? 'en';
  const refNow = input.dateRange?.start ?? input.now ?? new Date();
  const timeConfidence: TimeConfidence | undefined = chart?.input.timeConfidence;
  const timeExact = timeConfidence === 'exact';
  const approximate = !chart || timeConfidence !== 'exact';

  const currentAd = chart?.dasha.currentAntardasha.lord ?? null;
  const jupiterTransit = chart?.transits.planets.find((p) => p.planet === 'Jupiter') ?? null;
  const saturnTransit = chart?.transits.planets.find((p) => p.planet === 'Saturn') ?? null;
  const sadeSatiActive = Boolean(chart?.transits.sadeSati.active);
  const targetHouses = PILLAR_HOUSES[area];

  let score = 0;
  let signalCount = 0;

  if (currentAd && PILLAR_BENEFIC_LORDS[area].includes(currentAd)) {
    score += 1;
    signalCount += 1;
  } else if (currentAd && PILLAR_PACING_LORDS[area].includes(currentAd)) {
    score -= 1;
    signalCount += 1;
  } else if (chart?.dasha.currentMahadasha.lord) {
    signalCount += 1;
  }

  const ascDeg = chart?.ascendant?.degreeInSign;
  const ascBoundarySensitive =
    Boolean(chart) &&
    timeConfidence !== 'unknown' &&
    typeof ascDeg === 'number' &&
    (ascDeg <= 2 || ascDeg >= 28);
  const canTrustHouseTransit = timeExact && !ascBoundarySensitive;

  if (jupiterTransit && canTrustHouseTransit && targetHouses.includes(jupiterTransit.currentNatalHouse)) {
    score += 1;
    signalCount += 1;
  }
  if (saturnTransit && canTrustHouseTransit && targetHouses.includes(saturnTransit.currentNatalHouse)) {
    score -= 1;
    signalCount += 1;
  }
  if (sadeSatiActive && (area === 'moksha' || area === 'swasthya')) {
    score -= 1;
    signalCount += 1;
  }

  const avgEnergy = personalContext?.recentMoodTrend.averageEnergy ?? null;
  const avgSleep = personalContext?.recentMoodTrend.averageSleep ?? null;
  const avgStress = personalContext?.recentMoodTrend.averageStress ?? null;
  if (area === 'swasthya' && ((avgEnergy !== null && avgEnergy <= 2.5) || (avgSleep !== null && avgSleep <= 2.5))) {
    score -= 1;
    signalCount += 1;
  }
  if (area === 'moksha' && avgStress !== null && avgStress >= 3.8) {
    score -= 1;
    signalCount += 1;
  }

  const strength: SeasonWindowStrength =
    score >= 1 ? 'supportive' : score <= -1 ? 'lower-energy' : 'steady';

  const confidence = resolveUnifiedConfidence({
    hasChart: Boolean(chart),
    timeConfidence,
    signalCount,
    absScore: Math.abs(score),
  });
  const confidenceDisplay = formatUnifiedConfidenceLabel(confidence, timeConfidence, lang);

  const istNow = DateTime.fromJSDate(refNow, {zone: 'utc'}).setZone('Asia/Kolkata');
  const base = istNow.isValid ? istNow : DateTime.now().setZone('Asia/Kolkata');

  const startOffset =
    strength === 'supportive'
      ? PILLAR_START_OFFSET_DAYS[area]
      : strength === 'steady'
        ? PILLAR_START_OFFSET_DAYS[area] + 5
        : PILLAR_START_OFFSET_DAYS[area] + 10;
  const durationDays = strength === 'supportive' ? 15 : strength === 'steady' ? 12 : 10;

  const startDt = base.plus({days: startOffset});
  const endDt = startDt.plus({days: durationDays});
  const nextMonthShort = endDt.plus({months: 1}).toFormat('MMM');

  const sameMonth = startDt.month === endDt.month;
  const dateRange = sameMonth
    ? `${startDt.day}–${endDt.day} ${endDt.toFormat('MMM')}`
    : `${startDt.day} ${startDt.toFormat('MMM')}–${endDt.day} ${endDt.toFormat('MMM')}`;

  const prefix =
    strength === 'lower-energy'
      ? lang === 'hi'
        ? 'तैयारी समय'
        : 'Prep window'
      : confidence === 'Low'
        ? lang === 'hi'
          ? 'हल्का समय'
          : 'Lighter window'
        : lang === 'hi'
          ? 'अच्छा समय'
          : 'Best window';
  const approxTag =
    timeConfidence === 'unknown'
      ? lang === 'hi'
        ? ' · अनुमानित (जन्म समय अज्ञात)'
        : ' · Approximate (birth time unknown)'
      : '';
  const rangeLabel = `${prefix}: ${dateRange}, ${WINDOW_TIME_OF_DAY[area]}${approxTag}`;
  const endDateShort = `${endDt.day} ${endDt.toFormat('MMM')}`;
  const windowId = `win_${area}_${startDt.toFormat('yyyyLLdd')}_${endDt.toFormat('yyyyLLdd')}`;

  const primaryWindow: UnifiedTimingWindow = {
    windowId,
    area,
    startDateIst: startDt.toISODate() ?? '',
    endDateIst: endDt.toISODate() ?? '',
    dateRange,
    rangeLabel,
    endDateShort,
    nextMonthShort,
    strength,
    confidence,
    confidenceDisplay,
    approximate,
    timeOfDay: WINDOW_TIME_OF_DAY[area],
    signalCount,
    score,
  };

  // Optional follow-on window if dateRange spans > 30 days (e.g. 90-day / 6-month horizon)
  const windows: UnifiedTimingWindow[] = [primaryWindow];
  const requestedDays = input.dateRange?.days ?? 30;
  if (requestedDays > 35) {
    const secondStart = endDt.plus({days: 14});
    const secondEnd = secondStart.plus({days: 14});
    const secondDateRange =
      secondStart.month === secondEnd.month
        ? `${secondStart.day}–${secondEnd.day} ${secondEnd.toFormat('MMM')}`
        : `${secondStart.day} ${secondStart.toFormat('MMM')}–${secondEnd.day} ${secondEnd.toFormat('MMM')}`;
    windows.push({
      windowId: `win_${area}_${secondStart.toFormat('yyyyLLdd')}_${secondEnd.toFormat('yyyyLLdd')}`,
      area,
      startDateIst: secondStart.toISODate() ?? '',
      endDateIst: secondEnd.toISODate() ?? '',
      dateRange: secondDateRange,
      rangeLabel: `${prefix}: ${secondDateRange}, ${WINDOW_TIME_OF_DAY[area]}${approxTag}`,
      endDateShort: `${secondEnd.day} ${secondEnd.toFormat('MMM')}`,
      nextMonthShort: secondEnd.plus({months: 1}).toFormat('MMM'),
      strength,
      confidence,
      confidenceDisplay,
      approximate,
      timeOfDay: WINDOW_TIME_OF_DAY[area],
      signalCount,
      score,
    });
  }

  return windows;
}
