import type {ChartFact} from '../types/chart.ts';
import type {ChartBriefPeriod, ChartBriefPlanetLine, ChartInBrief} from '../types/pack.ts';

const PLANET_ORDER = [
  'Sun',
  'Moon',
  'Mars',
  'Mercury',
  'Jupiter',
  'Venus',
  'Saturn',
  'Rahu',
  'Ketu',
] as const;

const MONTH_SHORT = [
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
] as const;

const HOUSE_AREAS: Record<number, string> = {
  1: 'Self & direction',
  2: 'Money & voice',
  3: 'Communication & effort',
  4: 'Home & comfort',
  5: 'Creativity & children',
  6: 'Work & daily routine',
  7: 'Partnerships',
  8: 'Shared resources & change',
  9: 'Learning & travel',
  10: 'Career & public role',
  11: 'Gains & community',
  12: 'Rest & reflection',
};

export function formatOrdinalHouse(house: number): string {
  const mod100 = house % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${house}th house`;
  switch (house % 10) {
    case 1:
      return `${house}st house`;
    case 2:
      return `${house}nd house`;
    case 3:
      return `${house}rd house`;
    default:
      return `${house}th house`;
  }
}

export function formatMonthYear(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) return isoDate;
  const year = match[1];
  const monthIdx = Number.parseInt(match[2], 10) - 1;
  const mon = MONTH_SHORT[monthIdx];
  if (!mon) return isoDate;
  return `${mon} ${year}`;
}

function asString(val: unknown): string {
  return typeof val === 'string' ? val.trim() : '';
}

function asNumber(val: unknown): number | null {
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

function parseDashaFact(
  fact: ChartFact | undefined,
  kind: 'main' | 'current_sub' | 'next_sub'
): ChartBriefPeriod | null {
  if (!fact) return null;
  const details = fact.details ?? {};
  const startDate = asString(details.startDate);
  const endDate = asString(details.endDate);
  const untilLabel = endDate ? formatMonthYear(endDate) : '';
  const windowLabel =
    startDate && endDate ? `${formatMonthYear(startDate)} – ${formatMonthYear(endDate)}` : untilLabel;

  if (kind === 'main') {
    const lord = asString(fact.value) || 'Unknown';
    return {
      lord,
      startDate,
      endDate,
      untilLabel,
      windowLabel,
      line: untilLabel
        ? `Current life period: ${lord}, until ${untilLabel}`
        : `Current life period: ${lord}`,
    };
  }

  const rawValue = asString(fact.value);
  const parts = rawValue.split('-').map((s) => s.trim());
  const mainLord = asString(details.mahaLord) || parts[0] || '';
  const lord = asString(details.antarLord) || parts[1] || rawValue || 'Unknown';

  if (kind === 'current_sub') {
    return {
      lord,
      mainLord,
      startDate,
      endDate,
      untilLabel,
      windowLabel,
      line: untilLabel
        ? `Current sub-period: ${lord}, until ${untilLabel}`
        : `Current sub-period: ${lord}`,
    };
  }

  return {
    lord,
    mainLord,
    startDate,
    endDate,
    untilLabel,
    windowLabel,
    line: windowLabel
      ? `Next sub-period: ${lord}, ${windowLabel}`
      : `Next sub-period: ${lord}`,
  };
}

/**
 * Pure deterministic builder for "Your chart in brief".
 * Reads ONLY verified `chartFacts` — zero LLM calls, zero astronomy recomputation.
 * Plain-language naming:
 *  - Moon nakshatra -> "birth star"
 *  - Current Mahadasha -> "Current life period: <Planet>, until <Mon YYYY>"
 *  - Current Antardasha -> "Current sub-period: <Planet>, until <Mon YYYY>"
 *  - Next Antardasha -> "Next sub-period: <Planet>, <Mon YYYY> – <Mon YYYY>"
 */
export function buildChartInBrief(chartFacts: Record<string, ChartFact>): ChartInBrief {
  const rawConf = asString(chartFacts.META_TIME_CONFIDENCE?.value);
  const timeConfidence: 'exact' | 'approximate' | 'unknown' =
    rawConf === 'exact' || rawConf === 'approximate' || rawConf === 'unknown'
      ? rawConf
      : 'exact';

  const ascFact = chartFacts.ASC_SIGN;
  const risingSign = asString(ascFact?.value) || 'Unknown';
  const risingLowConfidence = timeConfidence !== 'exact' || ascFact?.confidence === 'low';
  const risingLabel =
    timeConfidence === 'unknown'
      ? 'Birth time needed'
      : timeConfidence === 'approximate'
        ? `${risingSign} rising (approx.)`
        : `${risingSign} rising`;

  const moonSign =
    asString(chartFacts.MOON_SIGN?.value) ||
    asString(chartFacts.PL_MOON_SIGN?.value) ||
    'Unknown';
  const birthStar = asString(chartFacts.MOON_NAKSHATRA?.value) || 'Unknown';
  const birthStarPada = asNumber(chartFacts.MOON_NAKSHATRA_PADA?.value);
  const sunSign = asString(chartFacts.PL_SUN_SIGN?.value) || 'Unknown';

  const planets: ChartBriefPlanetLine[] = PLANET_ORDER.map((planet) => {
    const key = planet.toUpperCase();
    const sign = asString(chartFacts[`PL_${key}_SIGN`]?.value) || 'Unknown';
    const houseFact = chartFacts[`PL_${key}_HOUSE`];
    const houseNum = asNumber(houseFact?.value);
    const retrograde = Boolean(chartFacts[`PL_${key}_RETROGRADE`]?.value);
    const lowConfidence = timeConfidence !== 'exact' || houseFact?.confidence === 'low';

    const showHouse = timeConfidence !== 'unknown' && houseNum !== null;
    const houseLabel = showHouse
      ? `${formatOrdinalHouse(houseNum)}${timeConfidence === 'approximate' ? ' (approx.)' : ''}`
      : 'House needs birth time';
    const houseArea = showHouse && houseNum !== null ? (HOUSE_AREAS[houseNum] ?? '') : '';

    const retroTag = retrograde && planet !== 'Rahu' && planet !== 'Ketu' ? ' · retrograde' : '';
    const line = showHouse
      ? `${planet} in ${sign} · ${houseLabel}${houseArea ? ` (${houseArea})` : ''}${retroTag}`
      : `${planet} in ${sign}${retroTag}`;

    return {
      planet,
      sign,
      house: showHouse ? houseNum : null,
      houseLabel,
      houseArea,
      retrograde,
      lowConfidence,
      line,
    };
  });

  const currentMainPeriod = parseDashaFact(chartFacts.DASHA_CURRENT_MD, 'main') ?? {
    lord: 'Unknown',
    startDate: '',
    endDate: '',
    untilLabel: '',
    windowLabel: '',
    line: 'Current life period: unavailable',
  };

  const currentSubPeriod = parseDashaFact(chartFacts.DASHA_CURRENT_AD, 'current_sub') ?? {
    lord: 'Unknown',
    startDate: '',
    endDate: '',
    untilLabel: '',
    windowLabel: '',
    line: 'Current sub-period: unavailable',
  };

  const nextSubPeriod = parseDashaFact(chartFacts.DASHA_NEXT_AD_1, 'next_sub');

  return {
    timeConfidence,
    risingSign,
    risingLabel,
    risingLowConfidence,
    moonSign,
    birthStar,
    birthStarPada,
    sunSign,
    planets,
    currentMainPeriod,
    currentSubPeriod,
    nextSubPeriod,
  };
}
