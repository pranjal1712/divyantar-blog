import * as Astronomy from 'astronomy-engine';
import {DateTime} from 'luxon';
import {isWindowFutureInIst} from '../../src/lib/istTime.ts';
import type {ChartInput, ChartResult, PlanetKey, SignName} from '../../src/types/chart.ts';
import type {TimeConfidence} from '../../src/types/divtara.ts';
import {formatPlainZodiacSign} from '../ai/placeholders.ts';
import {NAKSHATRAS, PLANET_CODES, SIGNS, SIGN_LORDS, norm360} from './constants.ts';
import {computeDailyMoonMetrics} from './daily.ts';
import {computeChart} from './engine.ts';
import {computeSiderealLongitude} from './planets.ts';
import {computeSadeSati} from './transits.ts';

// =========================================================================
// 1. What-If Birth Time & Partner Birth Data Parsers
// =========================================================================

export interface ParsedWhatIfBirthTime {
  birthTime: string; // HH:mm (24h)
  displayTime: string; // e.g. "11:30 PM"
}

/**
 * Detects a user-supplied alternative birth time in questions such as:
 * - "what if I was born at 11:30 PM"
 * - "if my birth time is 23:30"
 * - "born around 6:15 am"
 */
export function parseWhatIfBirthTime(question: string): ParsedWhatIfBirthTime | null {
  const q = question.trim();
  if (!q) return null;

  const hasBirthCue =
    /\b(what\s+if|born\s+(?:at|around|near)|birth\s*time|time\s+of\s+birth|lagna\s+(?:at|if)|rising\s+(?:at|if)|if\s+(?:i|my)\s+(?:was\s+born|birth))\b/i.test(
      q
    );
  if (!hasBirthCue) return null;

  // Match 12-hour time with AM/PM first: e.g., 11:30 PM, 11.30pm, 6 am
  const m12 = /\b(1[0-2]|0?[1-9])(?:[:.]([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)\b/i.exec(q);
  if (m12) {
    let hour = Number.parseInt(m12[1], 10);
    const minute = m12[2] ? Number.parseInt(m12[2], 10) : 0;
    const isPm = /^p/i.test(m12[3]);
    if (isPm && hour < 12) hour += 12;
    if (!isPm && hour === 12) hour = 0;
    const hh = String(hour).padStart(2, '0');
    const mm = String(minute).padStart(2, '0');
    const h12 = hour % 12 === 0 ? 12 : hour % 12;
    return {
      birthTime: `${hh}:${mm}`,
      displayTime: `${h12}:${mm} ${hour >= 12 ? 'PM' : 'AM'}`,
    };
  }

  // Match 24-hour time: e.g., 23:30, 06:15
  const m24 = /\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(q);
  if (m24) {
    const hour = Number.parseInt(m24[1], 10);
    const minute = Number.parseInt(m24[2], 10);
    const hh = String(hour).padStart(2, '0');
    const mm = String(minute).padStart(2, '0');
    const h12 = hour % 12 === 0 ? 12 : hour % 12;
    return {
      birthTime: `${hh}:${mm}`,
      displayTime: `${h12}:${mm} ${hour >= 12 ? 'PM' : 'AM'}`,
    };
  }

  return null;
}

const KNOWN_CITIES: ReadonlyArray<{name: string; aliases?: string[]; lat: number; lng: number}> = [
  {name: 'Patna', lat: 25.5941, lng: 85.1376},
  {name: 'Delhi', aliases: ['New Delhi', 'NCR'], lat: 28.6139, lng: 77.209},
  {name: 'Mumbai', aliases: ['Bombay'], lat: 19.076, lng: 72.8777},
  {name: 'Bengaluru', aliases: ['Bangalore'], lat: 12.9716, lng: 77.5946},
  {name: 'Hyderabad', lat: 17.385, lng: 78.4867},
  {name: 'Chennai', aliases: ['Madras'], lat: 13.0827, lng: 80.2707},
  {name: 'Kolkata', aliases: ['Calcutta'], lat: 22.5726, lng: 88.3639},
  {name: 'Pune', lat: 18.5204, lng: 73.8567},
  {name: 'Ahmedabad', lat: 23.0225, lng: 72.5714},
  {name: 'Jaipur', lat: 26.9124, lng: 75.7873},
  {name: 'Lucknow', lat: 26.8467, lng: 80.9462},
  {name: 'Chandigarh', lat: 30.7333, lng: 76.7794},
  {name: 'Indore', lat: 22.7196, lng: 75.8577},
  {name: 'Bhopal', lat: 23.2599, lng: 77.4126},
  {name: 'Nagpur', lat: 21.1458, lng: 79.0882},
  {name: 'Surat', lat: 21.1702, lng: 72.8311},
  {name: 'Kochi', aliases: ['Cochin'], lat: 9.9312, lng: 76.2673},
  {name: 'Varanasi', aliases: ['Banaras'], lat: 25.3176, lng: 82.9739},
  {name: 'Ranchi', lat: 23.3441, lng: 85.3096},
  {name: 'Guwahati', lat: 26.1445, lng: 91.7362},
  {name: 'Noida', lat: 28.5355, lng: 77.391},
  {name: 'Gurugram', aliases: ['Gurgaon'], lat: 28.4595, lng: 77.0266},
  {name: 'London', lat: 51.5074, lng: -0.1278},
  {name: 'New York', lat: 40.7128, lng: -74.006},
  {name: 'Dubai', lat: 25.2048, lng: 55.2708},
  {name: 'Singapore', lat: 1.3521, lng: 103.8198},
];

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

export interface ParsedPartnerBirthData {
  chartInput: ChartInput;
  cityLabel: string;
  birthDate: string;
  birthTime: string | null;
}

/**
 * Extracts a partner's birth date, optional time, and optional city from a compatibility question.
 */
export function parsePartnerBirthData(
  question: string,
  fallbackLat = 28.6139,
  fallbackLng = 77.209
): ParsedPartnerBirthData | null {
  const q = question.trim();
  if (!q) return null;

  let year: number | null = null;
  let month: number | null = null;
  let day: number | null = null;

  // Format 1: YYYY-MM-DD
  const isoMatch = /\b(19\d{2}|20\d{2})[-/](0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])\b/.exec(q);
  if (isoMatch) {
    year = Number.parseInt(isoMatch[1], 10);
    month = Number.parseInt(isoMatch[2], 10);
    day = Number.parseInt(isoMatch[3], 10);
  }

  // Format 2: DD/MM/YYYY or DD-MM-YYYY (standard Indian format)
  if (!year) {
    const dmy = /\b(0?[1-9]|[12]\d|3[01])[-/.](0?[1-9]|1[0-2])[-/.](19\d{2}|20\d{2})\b/.exec(q);
    if (dmy) {
      day = Number.parseInt(dmy[1], 10);
      month = Number.parseInt(dmy[2], 10);
      year = Number.parseInt(dmy[3], 10);
    }
  }

  // Format 3: "14 March 1992", "26 Jul 1989", "March 14, 1992"
  if (!year) {
    const dMonY =
      /\b(0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)[,\s]+(19\d{2}|20\d{2})\b/i.exec(
        q
      );
    if (dMonY) {
      day = Number.parseInt(dMonY[1], 10);
      month = MONTH_NAME_MAP[dMonY[2].toLowerCase()] ?? null;
      year = Number.parseInt(dMonY[3], 10);
    } else {
      const monDY =
        /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?[,\s]+(19\d{2}|20\d{2})\b/i.exec(
          q
        );
      if (monDY) {
        month = MONTH_NAME_MAP[monDY[1].toLowerCase()] ?? null;
        day = Number.parseInt(monDY[2], 10);
        year = Number.parseInt(monDY[3], 10);
      }
    }
  }

  if (!year || !month || !day) return null;
  const birthDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  // Optional time
  let birthTime: string | null = null;
  let timeConfidence: TimeConfidence = 'unknown';
  const m12 = /\b(1[0-2]|0?[1-9])(?:[:.]([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)\b/i.exec(q);
  if (m12) {
    let hour = Number.parseInt(m12[1], 10);
    const minute = m12[2] ? Number.parseInt(m12[2], 10) : 0;
    const isPm = /^p/i.test(m12[3]);
    if (isPm && hour < 12) hour += 12;
    if (!isPm && hour === 12) hour = 0;
    birthTime = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    timeConfidence = 'exact';
  } else {
    const m24 = /\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(q);
    if (m24) {
      birthTime = `${String(Number.parseInt(m24[1], 10)).padStart(2, '0')}:${m24[2]}`;
      timeConfidence = 'exact';
    }
  }

  // Optional city
  let lat = fallbackLat;
  let lng = fallbackLng;
  let cityLabel = 'India';
  const qLower = q.toLowerCase();
  for (const c of KNOWN_CITIES) {
    const candidates = [c.name, ...(c.aliases ?? [])];
    if (candidates.some((name) => new RegExp(`\\b${name.toLowerCase()}\\b`).test(qLower))) {
      lat = c.lat;
      lng = c.lng;
      cityLabel = c.name;
      break;
    }
  }

  return {
    birthDate,
    birthTime,
    cityLabel,
    chartInput: {
      birthDate,
      birthTime,
      timeConfidence,
      lat,
      lng,
    },
  };
}

// =========================================================================
// 2. Birth Facts (respects unknown birth time strictly)
// =========================================================================

export interface UnknownTimeDashaRange {
  mahadashaLords: PlanetKey[];
  primaryLord: PlanetKey;
  endYearMin: number;
  endYearMax: number;
  rangeLabel: string;
  antardashaLords: PlanetKey[];
  subPeriodRangeLabel: string;
}

/**
 * For users with unknown birth time, runs the unmodified engine at 00:00 and 23:59
 * on their birth date so we NEVER fabricate an exact dasha or sub-period end date.
 */
export function computeUnknownTimeDashaRange(
  input: ChartInput,
  asOfDate?: string
): UnknownTimeDashaRange {
  const startChart = computeChart({
    ...input,
    birthTime: '00:00',
    timeConfidence: 'exact',
    ...(asOfDate ? {asOfDate} : {}),
  });
  const endChart = computeChart({
    ...input,
    birthTime: '23:59',
    timeConfidence: 'exact',
    ...(asOfDate ? {asOfDate} : {}),
  });

  const mdStart = startChart.dasha.currentMahadasha;
  const mdEnd = endChart.dasha.currentMahadasha;
  const adStart = startChart.dasha.currentAntardasha;
  const adEnd = endChart.dasha.currentAntardasha;

  const yearA = Number.parseInt(mdStart.endDate.slice(0, 4), 10) || new Date().getFullYear();
  const yearB = Number.parseInt(mdEnd.endDate.slice(0, 4), 10) || yearA;
  const endYearMin = Math.min(yearA, yearB);
  const endYearMax = Math.max(yearA, yearB);

  const mahadashaLords = Array.from(new Set<PlanetKey>([mdStart.lord, mdEnd.lord]));
  const antardashaLords = Array.from(new Set<PlanetKey>([adStart.lord, adEnd.lord]));
  const primaryLord = mdStart.lord;

  const lordText =
    mahadashaLords.length === 1
      ? `${primaryLord} period`
      : `${mahadashaLords[0]} or ${mahadashaLords[1]} period`;

  const rangeLabel =
    endYearMin === endYearMax
      ? `${lordText} ends around ${endYearMin} (approximate — birth time unknown)`
      : `${lordText} ends sometime between ${endYearMin} and ${endYearMax} (approximate — birth time unknown)`;

  const subPeriodRangeLabel =
    antardashaLords.length === 1
      ? `${antardashaLords[0]} sub-period (approximate — exact dates need birth time)`
      : `${antardashaLords[0]} or ${antardashaLords[1]} sub-period (approximate — exact dates need birth time)`;

  return {
    mahadashaLords,
    primaryLord,
    endYearMin,
    endYearMax,
    rangeLabel,
    antardashaLords,
    subPeriodRangeLabel,
  };
}

export interface BirthFactsResult {
  risingSign: SignName | null;
  risingDegree: string | null;
  risingHidden: boolean;
  moonSign: SignName;
  moonNakshatra: string;
  moonNakshatraPada: number;
  sunSign: SignName;
  currentMahadasha: {lord: PlanetKey; startDate: string; endDate: string};
  currentAntardasha: {mahaLord: PlanetKey; antarLord: PlanetKey; startDate: string; endDate: string};
  unknownTimeDashaRange: UnknownTimeDashaRange | null;
  isApproximate: boolean;
  summaryLine: string;
}

function fmtMonYear(iso: string): string {
  const [y, m] = iso.split('-');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[Number.parseInt(m, 10) - 1] ?? m} ${y}`;
}

export function computeBirthFacts(chart: ChartResult): BirthFactsResult {
  const unknown = chart.input.timeConfidence === 'unknown';
  const approx = chart.input.timeConfidence !== 'exact';
  const md = chart.dasha.currentMahadasha;
  const ad = chart.dasha.currentAntardasha;
  const unknownTimeDashaRange = unknown
    ? computeUnknownTimeDashaRange(chart.input)
    : null;

  const risingPart = unknown
    ? 'Rising sign and houses are hidden because birth time is unknown.'
    : `Rising sign (Lagna): ${formatPlainZodiacSign(chart.ascendant.sign)} (${chart.ascendant.degreeFormatted})${approx ? ' (approximate)' : ''}.`;

  const periodPart = unknown && unknownTimeDashaRange
    ? `Current life period: ${unknownTimeDashaRange.rangeLabel}; ${unknownTimeDashaRange.subPeriodRangeLabel}.`
    : `Current life period: ${md.lord} Mahadasha / ${ad.lord} Antardasha (${fmtMonYear(ad.startDate)}–${fmtMonYear(ad.endDate)}${approx ? ' · approximate' : ''}).`;

  const summaryLine = `${risingPart} Moon sign: ${formatPlainZodiacSign(chart.planets.Moon.sign)} in ${chart.moonNakshatra.name} nakshatra (Pada ${chart.moonNakshatra.pada}). ${periodPart}`;

  return {
    risingSign: unknown ? null : chart.ascendant.sign,
    risingDegree: unknown ? null : chart.ascendant.degreeFormatted,
    risingHidden: unknown,
    moonSign: chart.planets.Moon.sign,
    moonNakshatra: chart.moonNakshatra.name,
    moonNakshatraPada: chart.moonNakshatra.pada,
    sunSign: chart.planets.Sun.sign,
    currentMahadasha: {lord: md.lord, startDate: md.startDate, endDate: md.endDate},
    currentAntardasha: {
      mahaLord: ad.mahaLord,
      antarLord: ad.lord,
      startDate: ad.startDate,
      endDate: ad.endDate,
    },
    unknownTimeDashaRange,
    isApproximate: approx,
    summaryLine,
  };
}

// =========================================================================
// 3. Sade Sati Fact
// =========================================================================

export interface SadeSatiFactResult {
  active: boolean;
  phaseNumber: 1 | 2 | 3 | null;
  phaseLabel: string;
  saturnCurrentSign: SignName;
  natalMoonSign: SignName;
  cycleStartDate: string | null;
  cycleEndDate: string | null;
  nextPhaseChangeDate: string | null;
  nextPhaseLabel: string | null;
  summaryLine: string;
}

export function computeSadeSatiFact(chart: ChartResult, now: Date = new Date()): SadeSatiFactResult {
  const ss =
    chart.transits.sadeSati && chart.transits.sadeSati.phases.length > 0
      ? chart.transits.sadeSati
      : computeSadeSati(now, chart.planets.Moon.signIndex);

  const phaseMap: Record<string, {num: 1 | 2 | 3; label: string}> = {
    rising: {num: 1, label: '1st phase (Rising)'},
    peak: {num: 2, label: '2nd phase (Peak)'},
    setting: {num: 3, label: '3rd phase (Setting)'},
  };
  const info = phaseMap[ss.currentPhase] ?? null;

  let nextPhaseChangeDate: string | null = null;
  let nextPhaseLabel: string | null = null;
  if (ss.active && ss.phases.length > 0) {
    const curIdx = ss.phases.findIndex((p) => p.phase === ss.currentPhase);
    if (curIdx >= 0) {
      nextPhaseChangeDate = ss.phases[curIdx].endDate;
      const next = ss.phases[curIdx + 1];
      nextPhaseLabel = next ? phaseMap[next.phase]?.label ?? next.phase : 'Sade Sati ends';
    }
  } else if (!ss.active && ss.cycleStartDate) {
    nextPhaseChangeDate = ss.cycleStartDate;
    nextPhaseLabel = 'Next Sade Sati begins (1st phase)';
  }

  const summaryLine = ss.active
    ? `Yes — Sade Sati is active (${info?.label ?? ss.currentPhase}) for your ${ss.natalMoonSign} Moon, with Saturn in ${ss.saturnCurrentSign}. Cycle started ${ss.cycleStartDate ? fmtMonYear(ss.cycleStartDate) : 'earlier'}; next phase change is around ${nextPhaseChangeDate ? fmtMonYear(nextPhaseChangeDate) : 'upcoming'} (${nextPhaseLabel ?? 'next stage'}).`
    : `No — Sade Sati is not active right now for your ${ss.natalMoonSign} Moon (Saturn is currently in ${ss.saturnCurrentSign}).${ss.cycleStartDate ? ` Your next Sade Sati cycle starts around ${fmtMonYear(ss.cycleStartDate)}.` : ''}`;

  return {
    active: ss.active,
    phaseNumber: info?.num ?? null,
    phaseLabel: info?.label ?? 'Not active',
    saturnCurrentSign: ss.saturnCurrentSign,
    natalMoonSign: ss.natalMoonSign,
    cycleStartDate: ss.cycleStartDate,
    cycleEndDate: ss.cycleEndDate,
    nextPhaseChangeDate,
    nextPhaseLabel,
    summaryLine,
  };
}

// =========================================================================
// 4. Manglik Dosha Fact (with exact rule + common cancellations)
// =========================================================================

const MANGLIK_HOUSES = new Set([1, 2, 4, 7, 8, 12]);

function toOrdinalHouse(n: number): string {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return `${n}th`;
}

export interface ManglikFactResult {
  status: 'yes' | 'no' | 'partial';
  classification: 'full' | 'partial' | 'cancelled' | 'none';
  cancelled: boolean;
  marsSign: SignName;
  marsHouseFromLagna: number | null;
  marsHouseFromMoon: number;
  marsHouseFromVenus: number;
  fromLagnaManglik: boolean | null;
  fromMoonManglik: boolean;
  fromVenusManglik: boolean;
  referencePointsHit: Array<'Lagna' | 'Moon' | 'Venus'>;
  cancellations: string[];
  ruleUsed: string;
  summaryLine: string;
}

export function computeManglikFact(chart: ChartResult): ManglikFactResult {
  const timeUnknown = chart.input.timeConfidence === 'unknown';
  const mars = chart.planets.Mars;
  const moon = chart.planets.Moon;
  const venus = chart.planets.Venus;
  const jupiter = chart.planets.Jupiter;

  const marsHouseFromLagna = timeUnknown ? null : mars.house;
  const marsHouseFromMoon = ((mars.signIndex - moon.signIndex + 12) % 12) + 1;
  const marsHouseFromVenus = ((mars.signIndex - venus.signIndex + 12) % 12) + 1;

  const fromLagnaManglik =
    marsHouseFromLagna !== null ? MANGLIK_HOUSES.has(marsHouseFromLagna) : null;
  const fromMoonManglik = MANGLIK_HOUSES.has(marsHouseFromMoon);
  const fromVenusManglik = MANGLIK_HOUSES.has(marsHouseFromVenus);

  const referencePointsHit: Array<'Lagna' | 'Moon' | 'Venus'> = [];
  const refParts: string[] = [];
  if (fromLagnaManglik && marsHouseFromLagna !== null) {
    referencePointsHit.push('Lagna');
    refParts.push(`your Lagna (Mars is in your ${toOrdinalHouse(marsHouseFromLagna)} from Lagna)`);
  }
  if (fromMoonManglik) {
    referencePointsHit.push('Moon');
    refParts.push(`your Moon sign (Mars is in your ${toOrdinalHouse(marsHouseFromMoon)} from Moon)`);
  }
  if (fromVenusManglik) {
    referencePointsHit.push('Venus');
    refParts.push(`your Venus sign (Mars is in your ${toOrdinalHouse(marsHouseFromVenus)} from Venus)`);
  }

  const anyHit = referencePointsHit.length > 0;

  // Common classical cancellations (Manglik Bhanga) — evaluated when a Manglik reference point hits
  const cancellations: string[] = [];
  if (anyHit) {
    if (mars.sign === 'Aries' || mars.sign === 'Scorpio') {
      cancellations.push(`Mars is in its own sign (${mars.sign}), which cancels Manglik intensity`);
    } else if (mars.sign === 'Capricorn') {
      cancellations.push('Mars is exalted in Capricorn, which cancels Manglik friction');
    }
    const jupToMarsHouse = ((mars.signIndex - jupiter.signIndex + 12) % 12) + 1;
    if ([1, 5, 7, 9].includes(jupToMarsHouse)) {
      cancellations.push(
        jupToMarsHouse === 1
          ? 'Jupiter is conjunct Mars, acting as a classic cancellation'
          : `Jupiter aspects Mars (${toOrdinalHouse(jupToMarsHouse)} aspect), which acts as a classic cancellation`
      );
    }
    if (marsHouseFromLagna === 2 && (mars.sign === 'Gemini' || mars.sign === 'Virgo')) {
      cancellations.push(`Mars in the 2nd house in ${mars.sign} is a classic exception`);
    }
  }

  const cancelled = anyHit && cancellations.length > 0;
  let status: 'yes' | 'no' | 'partial';
  let classification: ManglikFactResult['classification'];

  if (!anyHit) {
    status = 'no';
    classification = 'none';
  } else if (cancelled) {
    status = 'partial';
    classification = 'cancelled';
  } else if (fromLagnaManglik) {
    status = 'yes';
    classification = 'full';
  } else {
    status = 'partial';
    classification = 'partial';
  }

  const refPhrase =
    refParts.length === 1
      ? refParts[0]
      : refParts.length === 2
        ? `${refParts[0]} and ${refParts[1]}`
        : refParts.length === 3
          ? `${refParts[0]}, ${refParts[1]}, and ${refParts[2]}`
          : '';

  const clearRefsNote =
    !fromLagnaManglik && !timeUnknown && anyHit
      ? ' Mars is not in a Manglik house from your Lagna.'
      : '';

  const ruleUsed = !anyHit
    ? timeUnknown
      ? `Checked Mars (${mars.sign}) in houses 1, 2, 4, 7, 8, or 12 from Moon and Venus; neither falls in a Manglik house (Lagna check needs birth time).`
      : `Checked Mars (${mars.sign}) in houses 1, 2, 4, 7, 8, or 12 from Lagna, Moon, and Venus; none fall in a Manglik house.`
    : `Checked Mars (${mars.sign}) in houses 1, 2, 4, 7, 8, or 12 from Lagna, Moon, and Venus: matched ${refPhrase}.${clearRefsNote}`;

  const cancellationNote =
    cancellations.length > 0 ? ` Cancellations noted: ${cancellations.join('; ')}.` : '';

  let statusText: string;
  if (classification === 'none') {
    statusText = timeUnknown
      ? 'No — Mars is not in a Manglik house (1, 2, 4, 7, 8, or 12) from your Moon sign or Venus (add birth time to also check Lagna).'
      : 'No — Mars is not in a Manglik house (1, 2, 4, 7, 8, or 12) from your Lagna, Moon sign, or Venus.';
  } else if (classification === 'cancelled') {
    statusText = `Cancelled (mild) — counted from ${refPhrase}, and balanced by a classic cancellation (not a barrier to marriage).${clearRefsNote}`;
  } else if (classification === 'full') {
    statusText = `Yes — full Manglik, counted from ${refPhrase}.`;
  } else {
    statusText = `Partial — counted from ${refPhrase} (mild and not a barrier to marriage).${clearRefsNote}`;
  }

  return {
    status,
    classification,
    cancelled,
    marsSign: mars.sign,
    marsHouseFromLagna,
    marsHouseFromMoon,
    marsHouseFromVenus,
    fromLagnaManglik,
    fromMoonManglik,
    fromVenusManglik,
    referencePointsHit,
    cancellations,
    ruleUsed,
    summaryLine: `${statusText}${cancellationNote}`.trim(),
  };
}

// =========================================================================
// 5. Gemstone Fact (Lagna-based benefic logic + calm caution)
// =========================================================================

const GEMSTONE_BY_LORD: Record<
  PlanetKey,
  {stone: string; metal: string; extraCaution?: string}
> = {
  Sun: {stone: 'Ruby (Manik)', metal: 'gold'},
  Moon: {stone: 'Natural Pearl (Moti)', metal: 'silver'},
  Mars: {stone: 'Red Coral (Moonga)', metal: 'gold or copper', extraCaution: 'trial briefly first'},
  Mercury: {stone: 'Emerald (Panna)', metal: 'gold or silver'},
  Jupiter: {stone: 'Yellow Sapphire (Pukhraj)', metal: 'gold'},
  Venus: {stone: 'White Sapphire or Diamond', metal: 'silver or white gold'},
  Saturn: {
    stone: 'Blue Sapphire (Neelam)',
    metal: 'silver',
    extraCaution: 'never wear Blue Sapphire without a careful trial and in-person consultation',
  },
  Rahu: {stone: 'Hessonite (Gomed)', metal: 'silver'},
  Ketu: {stone: "Cat's Eye (Lehsunia)", metal: 'silver'},
};

export interface GemstoneFactResult {
  canRecommend: boolean;
  lagnaSign: SignName | null;
  beneficLord: PlanetKey | null;
  suggestedStone: string | null;
  secondaryStone: string | null;
  cautionLine: string;
  summaryLine: string;
}

export function computeGemstoneFact(chart: ChartResult): GemstoneFactResult {
  const cautionLine =
    'Please consult a qualified guide before wearing any gemstone and never buy expensive stones under pressure or fear.';

  if (chart.input.timeConfidence === 'unknown') {
    return {
      canRecommend: false,
      lagnaSign: null,
      beneficLord: null,
      suggestedStone: null,
      secondaryStone: null,
      cautionLine,
      summaryLine: `Because your birth time is unknown, your rising sign (Lagna) cannot be verified — so it is safer not to guess a Lagna gemstone. ${cautionLine}`,
    };
  }

  // Primary benefic = Lagna lord (1st house lord); secondary = 9th house (trine) lord
  const ascIdx = chart.ascendant.signIndex;
  const lagnaLord = SIGN_LORDS[ascIdx];
  const ninthLord = SIGN_LORDS[(ascIdx + 8) % 12];
  const primary = GEMSTONE_BY_LORD[lagnaLord];
  const secondary = ninthLord !== lagnaLord ? GEMSTONE_BY_LORD[ninthLord] : null;

  const extra = primary.extraCaution ? ` Note: ${primary.extraCaution}.` : '';
  const summaryLine = `For ${chart.ascendant.sign} rising, the Lagna lord is ${lagnaLord}, which traditionally points to ${primary.stone}${secondary ? ` (with ${secondary.stone} for 9th-lord ${ninthLord} as an optional trine support)` : ''}.${extra} ${cautionLine}`;

  return {
    canRecommend: true,
    lagnaSign: chart.ascendant.sign,
    beneficLord: lagnaLord,
    suggestedStone: primary.stone,
    secondaryStone: secondary?.stone ?? null,
    cautionLine,
    summaryLine,
  };
}

// =========================================================================
// 6. Daily Today Guidance (Colour, Number, Best Hour, Do, Avoid, Why)
//    Derived strictly from the target IST date's engine panchang + Moon
// =========================================================================

export interface DailyGuidanceFact {
  dateIst: string;
  weekday: string;
  moonSign: SignName;
  moonNakshatra: string;
  taraQuality: 'supportive' | 'needs care';
  chandrashtama: boolean;
  colour: string;
  luckyNumber: number;
  bestHour: string;
  doItem: string;
  avoidItem: string;
  whyLine: string;
}

const WEEKDAY_GUIDANCE: ReadonlyArray<{
  weekday: string;
  ruler: PlanetKey;
  colour: string;
  baseNum: number;
  bestHour: string;
}> = [
  // Luxon weekday 1 = Mon .. 7 = Sun
  {weekday: 'Monday', ruler: 'Moon', colour: 'Soft white or cream', baseNum: 2, bestHour: '09:00–10:30 AM'},
  {weekday: 'Tuesday', ruler: 'Mars', colour: 'Warm coral or terracotta', baseNum: 9, bestHour: '10:30 AM–12:00 PM'},
  {weekday: 'Wednesday', ruler: 'Mercury', colour: 'Warm ochre or ivory', baseNum: 5, bestHour: '09:30–11:00 AM'},
  {weekday: 'Thursday', ruler: 'Jupiter', colour: 'Warm mustard or pale yellow', baseNum: 3, bestHour: '08:30–10:00 AM'},
  {weekday: 'Friday', ruler: 'Venus', colour: 'Ivory or light rose', baseNum: 6, bestHour: '11:00 AM–12:30 PM'},
  {weekday: 'Saturday', ruler: 'Saturn', colour: 'Deep navy or slate', baseNum: 8, bestHour: '04:00–05:30 PM'},
  {weekday: 'Sunday', ruler: 'Sun', colour: 'Soft amber or peach', baseNum: 1, bestHour: '08:00–09:30 AM'},
];

const DO_BY_HOUSE_FROM_MOON: Record<number, {doItem: string; avoidItem: string}> = {
  1: {doItem: 'Set one clear personal intention and pace yourself gently', avoidItem: 'Overloading your morning schedule'},
  2: {doItem: 'Review one practical number, budget, or family detail calmly', avoidItem: 'Sharp words in tense conversations'},
  3: {doItem: 'Send one clear message or follow up on an open thread', avoidItem: 'Leaving small promises half-finished'},
  4: {doItem: 'Tidy one corner of your workspace or check in with family', avoidItem: 'Ignoring fatigue when your body asks to pause'},
  5: {doItem: 'Give 30 focused minutes to creative thinking or planning', avoidItem: 'Speculative risks or impulsive commitments'},
  6: {doItem: 'Close one pending admin or routine task cleanly', avoidItem: 'Turning small work friction into a debate'},
  7: {doItem: 'Have one honest, unhurried conversation with a partner or colleague', avoidItem: 'Expecting others to read unspoken needs'},
  8: {doItem: 'Keep today light — verify facts quietly and rest early', avoidItem: 'Irreversible decisions or rushed sign-offs'},
  9: {doItem: 'Read, learn, or ask a trusted mentor for perspective', avoidItem: 'Dismissing helpful second opinions'},
  10: {doItem: 'Move one visible work deliverable across the finish line', avoidItem: 'Multitasking across too many priorities'},
  11: {doItem: 'Reach out to a supportive contact or review shared goals', avoidItem: 'Over-promising your time this week'},
  12: {doItem: 'Protect quiet recharge time and wrap up loose ends', avoidItem: 'Late-night scrolling or emotionally heavy arguments'},
};

/**
 * Returns true if the chart's ascendant (rising sign) sits within 2 degrees of a sign boundary
 * (<= 2° or >= 28° within its sign) and birth time is known.
 * A few minutes' difference in birth time can flip the rising sign and all house cusps.
 */
export function isAscendantBoundarySensitive(chart: ChartResult | null | undefined): boolean {
  if (!chart || chart.input.timeConfidence === 'unknown') return false;
  const deg = chart.ascendant?.degreeInSign;
  if (typeof deg !== 'number' || !Number.isFinite(deg)) return false;
  return deg <= 2 || deg >= 28;
}

export function getAscendantBoundaryNote(
  chart: ChartResult | null | undefined,
  language: 'en' | 'hinglish' | 'hi' = 'en'
): string | null {
  if (!isAscendantBoundarySensitive(chart)) return null;
  if (language === 'hi') {
    return 'जन्म-समय संवेदनशील: कुछ मिनटों के अंतर से आपकी लग्न राशि बदल सकती है।';
  }
  if (language === 'hinglish') {
    return "Birth-time sensitive: kuch minutes ke farak se aapka rising sign badal sakta hai.";
  }
  return "Birth-time sensitive: a few minutes' difference can change your rising sign";
}

export function computeDailyGuidance(
  chart: ChartResult | null,
  dateIst: string,
  now?: Date
): DailyGuidanceFact {
  const nowIst = now
    ? DateTime.fromJSDate(now, {zone: 'utc'}).setZone('Asia/Kolkata')
    : DateTime.now().setZone('Asia/Kolkata');
  const isSameDayAsNow = nowIst.isValid && nowIst.toISODate() === dateIst;
  const istDt = isSameDayAsNow
    ? nowIst
    : DateTime.fromISO(`${dateIst}T12:00:00`, {zone: 'Asia/Kolkata'});
  const safeDt = istDt.isValid ? istDt : DateTime.now().setZone('Asia/Kolkata');
  const wdInfo = WEEKDAY_GUIDANCE[(safeDt.weekday - 1) % 7] ?? WEEKDAY_GUIDANCE[0];
  const targetUtc = safeDt.toUTC().toJSDate();

  const natalMoonSignIndex = chart?.planets.Moon.signIndex ?? 0;
  const natalMoonNakIndex = chart?.moonNakshatra.index ?? 1;
  const daily = computeDailyMoonMetrics(targetUtc, natalMoonSignIndex, natalMoonNakIndex);

  const dayOfMonth = safeDt.day;
  const reducedDay = ((dayOfMonth + daily.nakshatra.index - 1) % 9) + 1;
  const luckyNumber = ((wdInfo.baseNum + reducedDay - 1) % 9) + 1;

  const houseSlot = DO_BY_HOUSE_FROM_MOON[daily.houseFromNatalMoon] ?? DO_BY_HOUSE_FROM_MOON[3];
  const doItem = daily.chandrashtama
    ? 'Keep today low-stakes: review facts quietly and protect your rest'
    : houseSlot.doItem;
  const avoidItem = daily.chandrashtama
    ? 'Rushed commitments, heated arguments, or irreversible sign-offs'
    : houseSlot.avoidItem;

  const rhythmNote = daily.chandrashtama
    ? 'Moon moves through a quieter reflective phase for your Moon sign'
    : daily.taraBala.quality === 'supportive'
      ? `Moon in ${daily.moonSign} (${daily.nakshatra.name}) brings a supportive pace`
      : `Moon in ${daily.moonSign} (${daily.nakshatra.name}) favours steady pacing`;

  // Ensure bestHour is strictly in the FUTURE in IST when computing for today
  let futureBestHour = wdInfo.bestHour;
  if (isSameDayAsNow && !isWindowFutureInIst(wdInfo.bestHour, nowIst.toJSDate())) {
    const nextWdInfo = WEEKDAY_GUIDANCE[safeDt.weekday % 7] ?? WEEKDAY_GUIDANCE[0];
    futureBestHour = `${nextWdInfo.weekday} ${nextWdInfo.bestHour}`;
  }

  return {
    dateIst: safeDt.toISODate() ?? dateIst,
    weekday: wdInfo.weekday,
    moonSign: daily.moonSign,
    moonNakshatra: daily.nakshatra.name,
    taraQuality: daily.taraBala.quality,
    chandrashtama: daily.chandrashtama,
    colour: wdInfo.colour,
    luckyNumber,
    bestHour: futureBestHour,
    doItem,
    avoidItem,
    whyLine: `${wdInfo.weekday} · ${rhythmNote}.`,
  };
}

// =========================================================================
// 7. Muhurat Fact (Specific dates/slots + Kharmas ~16 Dec–14 Jan flag)
// =========================================================================

export interface MuhuratSlot {
  dateIst: string;
  displayDate: string;
  timeSlot: string;
  reason: string;
}

export interface MuhuratFactResult {
  requestedWindowLabel: string;
  slots: MuhuratSlot[];
  kharmasDetected: boolean;
  kharmasNote: string | null;
  honestNote: string;
  summaryLine: string;
}

function isKharmasDate(dtIst: DateTime): boolean {
  // Traditional Kharmas / Dhanurmas: Sun in sidereal Sagittarius (~16 Dec to 14 Jan)
  const m = dtIst.month;
  const d = dtIst.day;
  if ((m === 12 && d >= 16) || (m === 1 && d <= 14)) return true;
  // Also check exact sidereal Sun sign == Sagittarius (index 8)
  const time = Astronomy.MakeTime(dtIst.toUTC().toJSDate());
  const sunLon = computeSiderealLongitude('Sun', time).sidereal;
  return Math.floor(norm360(sunLon) / 30) === 8;
}

function computeTithiNumber(utcDate: Date): number {
  const time = Astronomy.MakeTime(utcDate);
  const sun = computeSiderealLongitude('Sun', time).sidereal;
  const moon = computeSiderealLongitude('Moon', time).sidereal;
  const diff = norm360(moon - sun);
  return Math.floor(diff / 12) + 1; // 1..30
}

const RIKTA_OR_AVOID_TITHIS = new Set([4, 9, 14, 15, 19, 24, 29, 30]);
const AUSPICIOUS_NAKSHATRAS = new Set([
  'Ashwini',
  'Rohini',
  'Mrigashira',
  'Punarvasu',
  'Pushya',
  'Uttara Phalguni',
  'Hasta',
  'Swati',
  'Anuradha',
  'Shravana',
  'Dhanishta',
  'Uttara Bhadrapada',
  'Revati',
]);

export function computeMuhuratFact(
  chart: ChartResult,
  question: string,
  now: Date = new Date()
): MuhuratFactResult {
  const baseIst = DateTime.fromJSDate(now, {zone: 'utc'}).setZone('Asia/Kolkata').startOf('day');
  let scanStart = baseIst.plus({days: 1});
  let scanDays = 35;
  let requestedWindowLabel = 'the next 4–5 weeks';

  // Check if user asked about a specific month name
  const qLower = question.toLowerCase();
  for (const [mName, mNum] of Object.entries(MONTH_NAME_MAP)) {
    if (mName.length >= 3 && new RegExp(`\\b${mName}\\b`, 'i').test(qLower)) {
      let targetYear = baseIst.year;
      if (mNum < baseIst.month) targetYear += 1;
      const monthStart = DateTime.fromObject(
        {year: targetYear, month: mNum, day: 1},
        {zone: 'Asia/Kolkata'}
      );
      scanStart = monthStart < baseIst ? baseIst.plus({days: 1}) : monthStart;
      scanDays = monthStart.daysInMonth ?? 30;
      requestedWindowLabel = monthStart.toFormat('LLLL yyyy');
      break;
    }
  }

  let kharmasDetected = false;
  const slots: MuhuratSlot[] = [];
  const natalMoonIdx = chart.planets.Moon.signIndex;
  const natalNakIdx = chart.moonNakshatra.index;

  for (let i = 0; i < scanDays; i++) {
    const dt = scanStart.plus({days: i});
    const inKharmas = isKharmasDate(dt);
    if (inKharmas) {
      kharmasDetected = true;
      continue; // Avoid scheduling auspicious muhurat inside Kharmas
    }

    const utcMidMorning = dt.set({hour: 10, minute: 0}).toUTC().toJSDate();
    const tithi = computeTithiNumber(utcMidMorning);
    if (RIKTA_OR_AVOID_TITHIS.has(tithi)) continue;

    const daily = computeDailyMoonMetrics(utcMidMorning, natalMoonIdx, natalNakIdx);
    if (daily.chandrashtama) continue;

    const goodWeekday = [1, 3, 4, 5].includes(dt.weekday); // Mon, Wed, Thu, Fri
    const goodNak = AUSPICIOUS_NAKSHATRAS.has(daily.nakshatra.name);
    if ((goodWeekday && daily.taraBala.quality === 'supportive') || (goodNak && daily.taraBala.quality === 'supportive')) {
      const wdInfo = WEEKDAY_GUIDANCE[(dt.weekday - 1) % 7];
      slots.push({
        dateIst: dt.toISODate() ?? '',
        displayDate: dt.toFormat('ccc, d LLL yyyy'),
        timeSlot: `${wdInfo.bestHour} IST`,
        reason: `${daily.nakshatra.name} nakshatra · supportive lunar alignment`,
      });
      if (slots.length >= 4) break;
    }
  }

  const kharmasNote = kharmasDetected
    ? 'Note: Kharmas (roughly 16 Dec – 14 Jan, when Sun transits Sagittarius) falls in this period — auspicious new beginnings, marriages, and housewarmings are traditionally avoided during Kharmas.'
    : null;

  const honestNote =
    'These are clean panchang-aligned windows from your Moon chart; for a major life ceremony (wedding, griha pravesh, business launch), request a guide call to verify exact lagna shuddhi.';

  const slotSummary =
    slots.length > 0
      ? `Cleaner windows in ${requestedWindowLabel}: ${slots.slice(0, 3).map((s) => `${s.displayDate} (${s.timeSlot})`).join('; ')}.`
      : `No ideal muhurat slots stand out cleanly inside ${requestedWindowLabel} (often due to Kharmas or lunar phase overlaps) — a guide call can help pick the nearest auspicious date.`;

  return {
    requestedWindowLabel,
    slots,
    kharmasDetected,
    kharmasNote,
    honestNote,
    summaryLine: [slotSummary, kharmasNote, honestNote].filter(Boolean).join(' '),
  };
}

// =========================================================================
// 8. Partner Compatibility (Ashtakoota Guna Milan / 36 from both charts)
// =========================================================================

// Standard Ashtakoota lookup tables by sign index (0=Aries..11=Pisces) & nakshatra (0..26)
const SIGN_VARNA = [2, 1, 0, 3, 2, 1, 0, 3, 2, 1, 0, 3]; // 3=Brahmin, 2=Kshatriya, 1=Vaishya, 0=Shudra
const SIGN_VASHYA = [0, 0, 1, 2, 3, 1, 1, 4, 0, 2, 1, 2]; // 0=Quad, 1=Human, 2=Water, 3=Wild, 4=Insect
const NAK_GANA = [
  0, 1, 2, 1, 0, 1, 0, 0, 2,
  2, 1, 1, 0, 2, 0, 2, 0, 2,
  2, 1, 1, 0, 2, 2, 1, 1, 0,
]; // 0=Deva, 1=Manushya, 2=Rakshasa
const NAK_NADI = [
  0, 1, 2, 2, 1, 0, 0, 1, 2,
  2, 1, 0, 0, 1, 2, 2, 1, 0,
  0, 1, 2, 2, 1, 0, 0, 1, 2,
]; // 0=Adi, 1=Madhya, 2=Antya
const NAK_YONI = [
  0, 1, 2, 3, 3, 4, 5, 2, 5,
  6, 6, 7, 8, 9, 8, 9, 10, 10,
  4, 11, 12, 11, 13, 0, 13, 7, 1,
];

const PLANET_FRIENDS: Record<PlanetKey, PlanetKey[]> = {
  Sun: ['Moon', 'Mars', 'Jupiter'],
  Moon: ['Sun', 'Mercury'],
  Mars: ['Sun', 'Moon', 'Jupiter'],
  Mercury: ['Sun', 'Venus'],
  Jupiter: ['Sun', 'Moon', 'Mars'],
  Venus: ['Mercury', 'Saturn'],
  Saturn: ['Mercury', 'Venus'],
  Rahu: ['Mercury', 'Venus', 'Saturn'],
  Ketu: ['Mars', 'Jupiter'],
};

export interface CompatibilityFactResult {
  userMoonSign: SignName;
  userNakshatra: string;
  partnerMoonSign: SignName;
  partnerNakshatra: string;
  totalScore: number;
  maxScore: 36;
  breakdown: Record<string, number>;
  summaryLine: string;
}

export function computeCompatibilityFact(
  userChart: ChartResult,
  partnerChart: ChartResult
): CompatibilityFactResult {
  const s1 = userChart.planets.Moon.signIndex;
  const s2 = partnerChart.planets.Moon.signIndex;
  const n1 = userChart.moonNakshatra.index - 1;
  const n2 = partnerChart.moonNakshatra.index - 1;

  // 1. Varna (1)
  const varna = SIGN_VARNA[s1] === SIGN_VARNA[s2] || Math.abs(SIGN_VARNA[s1] - SIGN_VARNA[s2]) <= 1 ? 1 : 0.5;

  // 2. Vashya (2)
  const vashya = SIGN_VASHYA[s1] === SIGN_VASHYA[s2] ? 2 : 1;

  // 3. Tara (3)
  const t1 = ((((n2 - n1 + 27) % 27) % 9) + 1);
  const t2 = ((((n1 - n2 + 27) % 27) % 9) + 1);
  const badTaras = new Set([3, 5, 7]);
  const tara = !badTaras.has(t1) && !badTaras.has(t2) ? 3 : !badTaras.has(t1) || !badTaras.has(t2) ? 1.5 : 0;

  // 4. Yoni (4)
  const yoni = NAK_YONI[n1] === NAK_YONI[n2] ? 4 : Math.abs(NAK_YONI[n1] - NAK_YONI[n2]) <= 3 ? 3 : 2;

  // 5. Graha Maitri (5)
  const l1 = SIGN_LORDS[s1];
  const l2 = SIGN_LORDS[s2];
  const f12 = l1 === l2 || PLANET_FRIENDS[l1].includes(l2);
  const f21 = l1 === l2 || PLANET_FRIENDS[l2].includes(l1);
  const grahaMaitri = l1 === l2 ? 5 : f12 && f21 ? 5 : f12 || f21 ? 4 : 1;

  // 6. Gana (6)
  const g1 = NAK_GANA[n1];
  const g2 = NAK_GANA[n2];
  const gana = g1 === g2 ? 6 : (g1 === 0 && g2 === 1) || (g1 === 1 && g2 === 0) ? 5 : 1;

  // 7. Bhakoot (7)
  const dist = ((s2 - s1 + 12) % 12) + 1;
  const bhakoot = [1, 3, 4, 7, 10, 11].includes(dist) ? 7 : 0;

  // 8. Nadi (8)
  const nadi = NAK_NADI[n1] !== NAK_NADI[n2] ? 8 : 0;

  const totalScore = Math.round((varna + vashya + tara + yoni + grahaMaitri + gana + bhakoot + nadi) * 2) / 2;
  const tone =
    totalScore >= 24
      ? 'a warm, harmonious Moon-sign match'
      : totalScore >= 18
        ? 'a workable, balanced Moon-sign match with room for understanding'
        : 'a match that benefits from conscious communication and calm pacing';

  const summaryLine = `Your ${userChart.planets.Moon.sign} Moon (${userChart.moonNakshatra.name}) with your partner’s ${partnerChart.planets.Moon.sign} Moon (${partnerChart.moonNakshatra.name}) scores ${totalScore}/36 on Ashtakoota matching — ${tone}.`;

  return {
    userMoonSign: userChart.planets.Moon.sign,
    userNakshatra: userChart.moonNakshatra.name,
    partnerMoonSign: partnerChart.planets.Moon.sign,
    partnerNakshatra: partnerChart.moonNakshatra.name,
    totalScore,
    maxScore: 36,
    breakdown: {varna, vashya, tara, yoni, grahaMaitri, gana, bhakoot, nadi},
    summaryLine,
  };
}

// =========================================================================
// 9. North Indian Kundli & Dasha Table Builders (for Birth Chart screen)
// =========================================================================

export interface NorthIndianHouseCell {
  house: number; // 1..12
  rashiNumber: number; // 1..12 (1=Aries..12=Pisces)
  sign: SignName;
  planets: string[];
}

export interface NorthIndianKundliData {
  hidden: boolean;
  reasonIfHidden: string | null;
  ascendantSign: SignName | null;
  houses: NorthIndianHouseCell[];
}

export function buildNorthIndianKundli(chart: ChartResult): NorthIndianKundliData {
  if (chart.input.timeConfidence === 'unknown') {
    return {
      hidden: true,
      reasonIfHidden: 'Add your birth time in Profile to view your rising sign and 12-house Kundli diagram.',
      ascendantSign: null,
      houses: [],
    };
  }

  const houses: NorthIndianHouseCell[] = chart.houses.map((h) => ({
    house: h.house,
    rashiNumber: h.signIndex + 1,
    sign: h.sign,
    planets: h.planets.map((pk) => PLANET_CODES[pk]),
  }));

  return {
    hidden: false,
    reasonIfHidden: null,
    ascendantSign: chart.ascendant.sign,
    houses,
  };
}

export interface DashaTableRow {
  level: 'Mahadasha' | 'Antardasha';
  label: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  approximate: boolean;
}

export function buildDashaTable(chart: ChartResult): DashaTableRow[] {
  const approx = chart.input.timeConfidence === 'unknown';
  const rows: DashaTableRow[] = [];

  const md = chart.dasha.currentMahadasha;
  rows.push({
    level: 'Mahadasha',
    label: `${md.lord} Mahadasha`,
    startDate: md.startDate,
    endDate: md.endDate,
    isCurrent: true,
    approximate: approx,
  });

  const ad = chart.dasha.currentAntardasha;
  rows.push({
    level: 'Antardasha',
    label: `${ad.mahaLord} – ${ad.lord}`,
    startDate: ad.startDate,
    endDate: ad.endDate,
    isCurrent: true,
    approximate: approx,
  });

  for (const nextAd of chart.dasha.nextAntardashas.slice(0, 3)) {
    rows.push({
      level: 'Antardasha',
      label: `${nextAd.mahaLord} – ${nextAd.lord}`,
      startDate: nextAd.startDate,
      endDate: nextAd.endDate,
      isCurrent: false,
      approximate: approx,
    });
  }

  for (const nextMd of chart.dasha.nextMahadashas.slice(0, 2)) {
    rows.push({
      level: 'Mahadasha',
      label: `${nextMd.lord} Mahadasha`,
      startDate: nextMd.startDate,
      endDate: nextMd.endDate,
      isCurrent: false,
      approximate: approx,
    });
  }

  return rows;
}
