import type {WindowStatusKey} from '../types/v2BuildB.ts';
import {parseWindowMinutesRange} from './istTime.ts';

export interface MinuteInterval {
  start: number; // minutes since local midnight (0..1440)
  end: number;   // minutes since local midnight (0..1440)
}

export interface CityLocation {
  name?: string;
  lat: number;
  lng: number;
  /** Timezone offset from UTC in minutes (e.g. 330 for IST UTC+5:30). */
  tzOffsetMinutes?: number;
}

export interface DailyPanchangWindows {
  dateLocal: string; // YYYY-MM-DD in local timezone
  weekdaySun0: number; // 0 = Sunday .. 6 = Saturday
  sunriseMinutes: number;
  sunsetMinutes: number;
  rahuKaal: MinuteInterval;
  rahuKaalLabel: string;
  yamaganda: MinuteInterval;
  yamagandaLabel: string;
  gulika: MinuteInterval;
  gulikaLabel: string;
  abhijit: MinuteInterval;
  abhijitLabel: string;
  /** All traditionally inauspicious daytime bands: Rahu kaal, Yamaganda, and Gulika. */
  blocked: MinuteInterval[];
}

// Classical 1-indexed eighth of daytime (sunrise -> sunset) by weekday (0=Sun..6=Sat)
const RAHU_KAAL_EIGHTH: readonly number[] = [8, 2, 7, 5, 6, 4, 3];
const YAMAGANDA_EIGHTH: readonly number[] = [5, 4, 3, 2, 1, 7, 6];
const GULIKA_EIGHTH: readonly number[] = [7, 6, 5, 4, 3, 2, 1];

export const DEFAULT_BEST_WINDOW_CANDIDATES_BY_STATUS: Record<
  WindowStatusKey,
  readonly string[]
> = {
  good: ['10:00 AM – 11:30 AM', '11:00 AM – 12:30 PM', '04:00 PM – 05:30 PM'],
  prepare: ['09:30 AM – 11:00 AM', '02:30 PM – 04:00 PM', '05:00 PM – 06:30 PM'],
  careful: ['08:30 AM – 10:00 AM', '06:00 PM – 07:00 PM', '10:30 AM – 11:30 AM'],
};

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

export function inferTzOffsetMinutes(location?: CityLocation | null): number {
  if (location && typeof location.tzOffsetMinutes === 'number' && Number.isFinite(location.tzOffsetMinutes)) {
    return location.tzOffsetMinutes;
  }
  if (!location) return 330; // IST default
  // India geographical bounding box -> IST (UTC+05:30)
  if (location.lat >= 6 && location.lat <= 38 && location.lng >= 68 && location.lng <= 98) {
    return 330;
  }
  return Math.round(location.lng / 15) * 60;
}

export function extractChartLocation(
  chart?: {input?: {lat?: number; lng?: number; tzOffsetMinutes?: number; birthPlace?: string}} | null
): CityLocation | null {
  const lat = chart?.input?.lat;
  const lng = chart?.input?.lng;
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }
  return {
    name: chart?.input?.birthPlace,
    lat,
    lng,
    ...(typeof chart?.input?.tzOffsetMinutes === 'number'
      ? {tzOffsetMinutes: chart.input.tzOffsetMinutes}
      : {}),
  };
}

export function intervalsOverlap(a: MinuteInterval, b: MinuteInterval): boolean {
  return a.start < b.end && b.start < a.end;
}

export function formatMinutes12h(totalMinutes: number): string {
  const clamped = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h24 = Math.floor(clamped / 60);
  const mm = clamped % 60;
  const meridiem = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${meridiem}`;
}

export function formatMinuteInterval(
  interval: MinuteInterval,
  style: 'spaced' | 'compact' = 'spaced'
): string {
  if (style === 'compact') {
    const startStr = formatMinutes12h(interval.start);
    const endStr = formatMinutes12h(interval.end);
    const startMer = startStr.slice(-2);
    const endMer = endStr.slice(-2);
    if (startMer === endMer) {
      return `${startStr.slice(0, -3)}–${endStr}`;
    }
    return `${startStr}–${endStr}`;
  }
  return `${formatMinutes12h(interval.start)} – ${formatMinutes12h(interval.end)}`;
}

export function parseIntervalString(timeRange: string): MinuteInterval | null {
  if (!timeRange || typeof timeRange !== 'string') return null;
  const parsed = parseWindowMinutesRange(timeRange);
  if (parsed && parsed.endMinutes > parsed.startMinutes) {
    return {start: parsed.startMinutes, end: parsed.endMinutes};
  }
  // Fallback for single clock time or 24-hour range
  const matches = [
    ...timeRange.matchAll(/\b([01]?\d|2[0-3])(?::([0-5]\d))?\s*(am|pm|a\.m\.|p\.m\.)?/gi),
  ];
  if (matches.length === 0) return null;
  const toMin = (m: RegExpMatchArray, fallbackMer?: string): number => {
    let h = Number.parseInt(m[1], 10);
    const min = m[2] ? Number.parseInt(m[2], 10) : 0;
    const mer = (m[3] || fallbackMer || '').toLowerCase().replace(/\./g, '');
    if (mer === 'pm' && h < 12) h += 12;
    if (mer === 'am' && h === 12) h = 0;
    return h * 60 + min;
  };
  const secondMer = matches[1]?.[3];
  const start = toMin(matches[0], secondMer);
  const end = matches.length >= 2 ? toMin(matches[1]) : start + 90;
  return {start, end: end > start ? end : start + 90};
}

function getLocalCalendarParts(
  date: Date,
  tzOffsetMinutes: number
): {year: number; month: number; day: number; weekdaySun0: number; iso: string} {
  const localMs = date.getTime() + tzOffsetMinutes * 60_000;
  const dt = new Date(localMs);
  const year = dt.getUTCFullYear();
  const month = dt.getUTCMonth() + 1;
  const day = dt.getUTCDate();
  const weekdaySun0 = dt.getUTCDay();
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return {year, month, day, weekdaySun0, iso};
}

function dayOfYear(year: number, month: number, day: number): number {
  const start = Date.UTC(year, 0, 1);
  const cur = Date.UTC(year, month - 1, day);
  return Math.floor((cur - start) / 86_400_000) + 1;
}

/**
 * Computes local sunrise & sunset in minutes since local midnight using NOAA solar equations.
 * Accurate within ~1-2 minutes across tropical/mid-latitude cities (India, Europe, US, etc.).
 */
export function computeLocalSunriseSunsetMinutes(
  year: number,
  month: number,
  day: number,
  location: CityLocation
): {sunriseMinutes: number; sunsetMinutes: number} {
  const tzOffset = inferTzOffsetMinutes(location);
  const n = dayOfYear(year, month, day);
  // Fractional year evaluated near local noon
  const gamma = ((2 * Math.PI) / 365) * (n - 1);

  const eqtime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));

  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);

  const latRad = location.lat * DEG2RAD;
  const zenithRad = 90.833 * DEG2RAD;
  const cosH =
    Math.cos(zenithRad) / (Math.cos(latRad) * Math.cos(decl)) -
    Math.tan(latRad) * Math.tan(decl);

  if (!Number.isFinite(cosH) || cosH <= -1 || cosH >= 1) {
    return {sunriseMinutes: 360, sunsetMinutes: 1080};
  }

  const haDeg = Math.acos(cosH) * RAD2DEG;
  const solarNoon = 720 - 4 * location.lng - eqtime + tzOffset;
  const sunriseMinutes = Math.max(240, Math.min(600, Math.round(solarNoon - 4 * haDeg)));
  const sunsetMinutes = Math.max(
    sunriseMinutes + 360,
    Math.min(1320, Math.round(solarNoon + 4 * haDeg))
  );

  return {sunriseMinutes, sunsetMinutes};
}

/**
 * Computes Rahu kaal, Yamaganda, Gulika, and Abhijit Muhurta for a date and optional city location.
 * - With `location`: derived from true local sunrise and sunset for that city and date.
 * - Without `location`: derived from standard 06:00 AM – 06:00 PM equinox daytime in IST.
 */
export function computeDailyPanchangWindows(
  date: Date = new Date(),
  location?: CityLocation | null
): DailyPanchangWindows {
  const tzOffset = inferTzOffsetMinutes(location);
  const local = getLocalCalendarParts(date, tzOffset);
  const {sunriseMinutes, sunsetMinutes} = location
    ? computeLocalSunriseSunsetMinutes(local.year, local.month, local.day, location)
    : {sunriseMinutes: 360, sunsetMinutes: 1080};

  const dayLength = sunsetMinutes - sunriseMinutes;
  const eighth = dayLength / 8;

  const makeEighth = (idx1Based: number): MinuteInterval => ({
    start: Math.round(sunriseMinutes + (idx1Based - 1) * eighth),
    end: Math.round(sunriseMinutes + idx1Based * eighth),
  });

  const rahuKaal = makeEighth(RAHU_KAAL_EIGHTH[local.weekdaySun0] ?? 2);
  const yamaganda = makeEighth(YAMAGANDA_EIGHTH[local.weekdaySun0] ?? 4);
  const gulika = makeEighth(GULIKA_EIGHTH[local.weekdaySun0] ?? 6);

  // Classical Abhijit Muhurta: 8th of 15 muhurtas (centered on solar noon, span = dayLength / 15)
  const midday = (sunriseMinutes + sunsetMinutes) / 2;
  const abhijitHalf = dayLength / 30;
  const abhijit: MinuteInterval = {
    start: Math.round(midday - abhijitHalf),
    end: Math.round(midday + abhijitHalf),
  };

  return {
    dateLocal: local.iso,
    weekdaySun0: local.weekdaySun0,
    sunriseMinutes,
    sunsetMinutes,
    rahuKaal,
    rahuKaalLabel: formatMinuteInterval(rahuKaal),
    yamaganda,
    yamagandaLabel: formatMinuteInterval(yamaganda),
    gulika,
    gulikaLabel: formatMinuteInterval(gulika),
    abhijit,
    abhijitLabel: formatMinuteInterval(abhijit),
    blocked: [rahuKaal, yamaganda, gulika],
  };
}

function getPartOfDayBucket(startMinutes: number): number {
  if (startMinutes < 540) return 0; // early morning
  if (startMinutes < 630) return 1; // mid-morning
  if (startMinutes < 720) return 2; // late morning
  if (startMinutes < 810) return 3; // midday
  if (startMinutes < 900) return 4; // early afternoon
  if (startMinutes < 990) return 5; // late afternoon
  if (startMinutes < 1080) return 6; // early evening
  return 7; // evening
}

function subtractBlockedFromRange(
  range: MinuteInterval,
  blocked: readonly MinuteInterval[]
): MinuteInterval[] {
  let pieces: MinuteInterval[] = [{start: range.start, end: range.end}];
  for (const b of blocked) {
    const next: MinuteInterval[] = [];
    for (const p of pieces) {
      if (!intervalsOverlap(p, b)) {
        next.push(p);
        continue;
      }
      if (p.start < b.start) {
        next.push({start: p.start, end: b.start});
      }
      if (b.end < p.end) {
        next.push({start: b.end, end: p.end});
      }
    }
    pieces = next;
  }
  return pieces.filter((p) => p.end > p.start);
}

function alignSafeWindow(
  rawStart: number,
  rawEnd: number,
  blocked: readonly MinuteInterval[],
  minDuration: number,
  maxDuration = 90
): MinuteInterval | null {
  if (rawEnd - rawStart < minDuration) return null;
  const targetEnd = Math.min(rawEnd, rawStart + maxDuration);

  // Prefer clean 5-minute boundaries that NEVER step inside a blocked interval
  const ceilStart = Math.ceil(rawStart / 5) * 5;
  const floorEnd = Math.floor(Math.min(rawEnd, ceilStart + maxDuration) / 5) * 5;
  if (floorEnd - ceilStart >= minDuration) {
    const aligned: MinuteInterval = {start: ceilStart, end: floorEnd};
    if (blocked.every((b) => !intervalsOverlap(aligned, b))) {
      return aligned;
    }
  }

  const exact: MinuteInterval = {start: rawStart, end: targetEnd};
  if (exact.end - exact.start >= minDuration && blocked.every((b) => !intervalsOverlap(exact, b))) {
    return exact;
  }
  return null;
}

export interface ResolveBestWindowParams {
  /** Candidate slots in priority order (e.g. from status, pillar, or chart). */
  preferredSlots?: readonly string[];
  /** Status fallback if preferredSlots is omitted. */
  status?: WindowStatusKey;
  /** Optional starting rotation index into preferredSlots. */
  preferredIndex?: number;
  /** Reference date (used for weekday & city sunrise/sunset). */
  date?: Date;
  /** Optional city coordinates for true local Rahu kaal / Yamaganda / Gulika. */
  location?: CityLocation | null;
  /** Optional precomputed panchang windows. */
  panchang?: DailyPanchangWindows;
  /** Optional explicit Rahu kaal string to block in addition to computed bands. */
  rahuKaalOverride?: string;
  /** Minimum start minute (e.g. nowMinutes + 1 for strictly future today slots). */
  minStartMinutes?: number;
  /** Maximum start minute (default 20:30 = 1230). */
  maxStartMinutes?: number;
  /** Minimum acceptable window length in minutes (default 60; Abhijit fallback allows 45). */
  minDurationMinutes?: number;
  /** Formatting style ('spaced' = "10:30 AM – 12:00 PM", 'compact' = "10:30 AM–12:00 PM"). */
  formatStyle?: 'spaced' | 'compact';
  /** When true (default), prefer a clean slot whose part-of-day label also differs from Rahu kaal's. */
  preferDistinctPartOfDayFromRahu?: boolean;
}

export interface ResolvedBestWindow {
  interval: MinuteInterval;
  label: string;
  wasAdjusted: boolean;
  panchang: DailyPanchangWindows;
}

/**
 * Computes a Best window strictly outside Rahu kaal, Yamaganda, and Gulika.
 *
 * Strategy:
 * 1. Check preferred candidate slots in order; if a candidate is completely clean, keep it.
 * 2. If a preferred candidate overlaps a blocked window, try trimming or shifting it right after
 *    the blocking window (preserving its length up to 90 min, e.g. 10:00–11:30 -> 10:30–12:00)
 *    as long as the shifted window does not hit another blocked band.
 * 3. Otherwise check Abhijit Muhurta (if clean) and then all remaining clean daytime/afternoon slots.
 * 4. Whenever multiple valid clean options exist, prefer one whose part-of-day bucket differs
 *    from Rahu kaal's so Do and Avoid never share the same part-of-day phrase.
 *
 * Hard invariant: returned `interval` NEVER overlaps Rahu kaal, Yamaganda, or Gulika.
 */
export function resolveNonOverlappingBestWindow(
  params: ResolveBestWindowParams
): ResolvedBestWindow | null {
  const date = params.date ?? new Date();
  const panchang = params.panchang ?? computeDailyPanchangWindows(date, params.location);
  const formatStyle = params.formatStyle ?? 'spaced';
  const minDur = params.minDurationMinutes ?? 60;
  const maxStart = params.maxStartMinutes ?? 20 * 60 + 30;
  const minStart = params.minStartMinutes ?? Math.max(6 * 60 + 30, panchang.sunriseMinutes);
  const preferDistinctPart = params.preferDistinctPartOfDayFromRahu ?? true;

  const blocked: MinuteInterval[] = [...panchang.blocked];
  let primaryRahu = panchang.rahuKaal;
  if (params.rahuKaalOverride) {
    const parsedOverride = parseIntervalString(params.rahuKaalOverride);
    if (parsedOverride) {
      primaryRahu = parsedOverride;
      blocked.unshift(parsedOverride);
    }
  }

  const rahuBucket = getPartOfDayBucket(primaryRahu.start);

  const baseCandidates =
    params.preferredSlots && params.preferredSlots.length > 0
      ? params.preferredSlots
      : DEFAULT_BEST_WINDOW_CANDIDATES_BY_STATUS[params.status ?? 'prepare'];

  const startIdx =
    typeof params.preferredIndex === 'number'
      ? ((params.preferredIndex % baseCandidates.length) + baseCandidates.length) % baseCandidates.length
      : panchang.weekdaySun0 % baseCandidates.length;

  const orderedCandidates: string[] = [];
  for (let i = 0; i < baseCandidates.length; i++) {
    orderedCandidates.push(baseCandidates[(startIdx + i) % baseCandidates.length]);
  }

  const isValid = (iv: MinuteInterval, allowMinDur = minDur): boolean => {
    if (iv.start < minStart || iv.start >= maxStart) return false;
    if (iv.end - iv.start < allowMinDur) return false;
    if (iv.end > 21 * 60 + 30) return false;
    return blocked.every((b) => !intervalsOverlap(iv, b));
  };

  interface ScoredOption {
    interval: MinuteInterval;
    wasAdjusted: boolean;
    priority: number;
    distinctPart: boolean;
  }

  const validOptions: ScoredOption[] = [];

  // Step 1 & 2: Evaluate preferred candidates (as-is, trimmed, or shifted past overlapping block)
  orderedCandidates.forEach((slotStr, idx) => {
    const parsed = parseIntervalString(slotStr);
    if (!parsed) return;
    const origDur = Math.max(minDur, Math.min(90, parsed.end - parsed.start));

    // 1a) Exact candidate clean as-is
    if (isValid(parsed)) {
      validOptions.push({
        interval: parsed,
        wasAdjusted: idx > 0,
        priority: idx * 10,
        distinctPart: getPartOfDayBucket(parsed.start) !== rahuBucket,
      });
      return;
    }

    // 1b) Trim candidate around blocked intervals
    const trimmedPieces = subtractBlockedFromRange(
      {start: Math.max(parsed.start, minStart), end: parsed.end},
      blocked
    );
    for (const piece of trimmedPieces) {
      const aligned = alignSafeWindow(piece.start, piece.end, blocked, minDur, origDur);
      if (aligned && isValid(aligned)) {
        validOptions.push({
          interval: aligned,
          wasAdjusted: true,
          priority: idx * 10 + 3,
          distinctPart: getPartOfDayBucket(aligned.start) !== rahuBucket,
        });
      }
    }

    // 1c) Shift candidate to start immediately after the blocking interval(s) it overlapped
    const overlappingBlocks = blocked
      .filter((b) => intervalsOverlap(parsed, b))
      .sort((a, b) => a.end - b.end);
    for (const blk of overlappingBlocks) {
      const shiftedStart = Math.max(blk.end, minStart);
      const cleanAfter = subtractBlockedFromRange(
        {start: shiftedStart, end: Math.min(20 * 60 + 30, shiftedStart + origDur + 30)},
        blocked
      );
      for (const piece of cleanAfter) {
        const aligned = alignSafeWindow(piece.start, piece.end, blocked, minDur, origDur);
        if (aligned && isValid(aligned)) {
          validOptions.push({
            interval: aligned,
            wasAdjusted: true,
            priority: idx * 10 + 2,
            distinctPart: getPartOfDayBucket(aligned.start) !== rahuBucket,
          });
          // Also check shifting slightly forward to next part-of-day boundary if same bucket as Rahu
          if (
            preferDistinctPart &&
            getPartOfDayBucket(aligned.start) === rahuBucket &&
            piece.end - aligned.start >= minDur + 15
          ) {
            const nextBoundary = Math.ceil((aligned.start + 1) / 90) * 90;
            if (nextBoundary < piece.end) {
              const nudged = alignSafeWindow(nextBoundary, piece.end, blocked, minDur, origDur);
              if (nudged && isValid(nudged)) {
                validOptions.push({
                  interval: nudged,
                  wasAdjusted: true,
                  priority: idx * 10 + 4,
                  distinctPart: getPartOfDayBucket(nudged.start) !== rahuBucket,
                });
              }
            }
          }
        }
      }
    }
  });

  // Step 3: Abhijit Muhurta (if clean and >= 40 min)
  if (isValid(panchang.abhijit, 40)) {
    validOptions.push({
      interval: panchang.abhijit,
      wasAdjusted: true,
      priority: 100,
      distinctPart: getPartOfDayBucket(panchang.abhijit.start) !== rahuBucket,
    });
  }

  // Step 4: Any clean daytime / early-evening gap outside all blocked bands
  const searchStart = Math.max(minStart, Math.max(7 * 60, panchang.sunriseMinutes));
  const searchEnd = Math.min(20 * 60 + 30, Math.max(panchang.sunsetMinutes + 120, 19 * 60 + 30));
  if (searchEnd > searchStart) {
    const cleanGaps = subtractBlockedFromRange({start: searchStart, end: searchEnd}, blocked);
    cleanGaps.forEach((gap, gIdx) => {
      const aligned = alignSafeWindow(gap.start, gap.end, blocked, Math.min(minDur, 45), 90);
      if (aligned && isValid(aligned, Math.min(minDur, 45))) {
        validOptions.push({
          interval: aligned,
          wasAdjusted: true,
          priority: 120 + gIdx,
          distinctPart: getPartOfDayBucket(aligned.start) !== rahuBucket,
        });
      }
      // If gap is long (> 150 min), also add a second slice so we have another part-of-day option
      if (gap.end - gap.start >= 150) {
        const secondSlice = alignSafeWindow(
          gap.start + 90,
          gap.end,
          blocked,
          Math.min(minDur, 45),
          90
        );
        if (secondSlice && isValid(secondSlice, Math.min(minDur, 45))) {
          validOptions.push({
            interval: secondSlice,
            wasAdjusted: true,
            priority: 125 + gIdx,
            distinctPart: getPartOfDayBucket(secondSlice.start) !== rahuBucket,
          });
        }
      }
    });
  }

  if (validOptions.length === 0) {
    return null;
  }

  validOptions.sort((a, b) => {
    if (preferDistinctPart && a.distinctPart !== b.distinctPart) {
      return a.distinctPart ? -1 : 1;
    }
    return a.priority - b.priority;
  });

  const best = validOptions[0];
  return {
    interval: best.interval,
    label: formatMinuteInterval(best.interval, formatStyle),
    wasAdjusted: best.wasAdjusted,
    panchang,
  };
}
