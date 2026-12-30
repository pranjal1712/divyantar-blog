import crypto from 'crypto';
import {DateTime} from 'luxon';
import type {ChartResult} from '../../src/types/chart.ts';
import type {PillarKey} from '../../src/types/compass.ts';
import type {LanguageCode} from '../../src/types/divtara.ts';
import {
  EN_WEEKDAYS_SUN0,
  HI_WEEKDAYS_SUN0,
  getIstClockParts,
  parseWindowMinutesRange,
} from '../../src/lib/istTime.ts';
import {
  computeDailyPanchangWindows,
  extractChartLocation,
  intervalsOverlap,
  resolveNonOverlappingBestWindow,
} from '../../src/lib/panchangTimings.ts';
import {computeDailyMoonMetrics} from '../chart/daily.ts';
import {IST_ZONE} from '../daily/ist.ts';

const HI_MONTHS_SHORT = [
  'जन',
  'फ़र',
  'मार्च',
  'अप्रै',
  'मई',
  'जून',
  'जुला',
  'अग',
  'सित',
  'अक्टू',
  'नव',
  'दिस',
];

const LUXON_WEEKDAY_EN = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

const LUXON_WEEKDAY_HI = [
  'सोमवार',
  'मंगलवार',
  'बुधवार',
  'गुरुवार',
  'शुक्रवार',
  'शनिवार',
  'रविवार',
] as const;

/**
 * Distinct future hour candidates per pillar (all daytime/early evening in IST, never inside quiet hours 21:00–08:00).
 */
export const PILLAR_FUTURE_HOURS: Record<PillarKey, readonly string[]> = {
  dharma: ['09:30–11:00 AM', '10:00–11:30 AM', '03:00–04:30 PM'],
  artha: ['11:00 AM–12:30 PM', '10:30 AM–12:00 PM', '02:00–03:30 PM'],
  kama: ['06:00–07:30 PM', '05:30–07:00 PM', '07:00–08:15 PM'],
  moksha: ['07:30–08:45 AM', '06:45–08:00 AM', '08:00–09:00 PM'],
  swasthya: ['07:00–08:15 AM', '06:30–07:45 AM', '05:00–06:15 PM'],
};

/**
 * Pillar-aligned weekday bonuses (Luxon weekday: 1=Mon .. 7=Sun).
 * Used alongside the engine's real daily Moon/Tara/Chandrashtama metrics when ranking future days in "this week".
 */
const PILLAR_FAVOURED_WEEKDAYS: Record<PillarKey, readonly number[]> = {
  dharma: [2, 3, 4], // Tue, Wed, Thu (strong work/execution days)
  artha: [3, 4, 5], // Wed, Thu, Fri
  kama: [5, 6, 1], // Fri, Sat, Mon
  moksha: [1, 4, 7], // Mon, Thu, Sun
  swasthya: [7, 1, 2], // Sun, Mon, Tue
};

export interface ThisWeekIstRange {
  nowIst: DateTime;
  startDateIst: string;
  endDateIst: string; // coming Sunday YYYY-MM-DD
  endDtIst: DateTime; // coming Sunday 23:59:59 IST
  label: string;
}

export interface FutureSlotRecommendation {
  isToday: boolean;
  dateIst: string;
  dateShort: string; // e.g. "8 Dec"
  weekday: string; // localized e.g. "Tuesday" or "मंगलवार"
  weekdayEn: string; // always English e.g. "Tuesday"
  hourRange: string; // e.g. "10:00–11:30 AM"
  displaySlot: string; // e.g. "03:00–04:30 PM" (if today) or "Tuesday 10:00–11:30 AM" (if future day)
  fullDisplaySlot: string; // e.g. "Tuesday, 8 Dec · 10:00–11:30 AM IST"
  startIstIso: string;
  endIstIso: string;
  weekRangeEndIst: string;
  reason: string;
}

export function getIstDateTime(now: Date = new Date()): DateTime {
  const dt = DateTime.fromJSDate(now, {zone: 'utc'}).setZone(IST_ZONE);
  return dt.isValid ? dt : DateTime.now().setZone(IST_ZONE);
}

export function formatWeekdayLocalized(dtIst: DateTime, language: LanguageCode = 'en'): string {
  const idx = (dtIst.weekday - 1) % 7;
  return language === 'hi' ? LUXON_WEEKDAY_HI[idx] : LUXON_WEEKDAY_EN[idx];
}

export function formatShortDateIst(dtIst: DateTime, language: LanguageCode = 'en'): string {
  if (language === 'hi') {
    return `${dtIst.day} ${HI_MONTHS_SHORT[dtIst.month - 1] ?? dtIst.toFormat('MMM')}`;
  }
  return `${dtIst.day} ${dtIst.toFormat('MMM')}`;
}

export function formatIstCurrentClock(now: Date = new Date(), language: LanguageCode = 'en'): string {
  const dt = getIstDateTime(now);
  const wd = formatWeekdayLocalized(dt, language);
  const datePart = formatShortDateIst(dt, language);
  return `${wd}, ${datePart} ${dt.year}, ${dt.toFormat('h:mm a')} IST`;
}

/**
 * Defines "this week" strictly as: from `now` in IST until the end of the coming Sunday (23:59:59 IST).
 * - On Mon–Sat (weekday 1..6): coming Sunday is `7 - weekday` days ahead.
 * - On Sunday (weekday 7): coming Sunday is next Sunday (`+7` days), while today's remaining future hours (if any)
 *   are still eligible ONLY if strictly after `now`.
 */
export function getThisWeekIstRange(now: Date = new Date()): ThisWeekIstRange {
  const nowIst = getIstDateTime(now);
  const daysToComingSunday = nowIst.weekday === 7 ? 7 : 7 - nowIst.weekday;
  const endDtIst = nowIst.plus({days: daysToComingSunday}).endOf('day');
  const startDateIst = nowIst.toISODate() ?? '';
  const endDateIst = endDtIst.toISODate() ?? startDateIst;
  const label = `from ${nowIst.toFormat('ccc, d LLL h:mm a')} IST through Sunday, ${endDtIst.toFormat('d LLL yyyy')} IST`;

  return {
    nowIst,
    startDateIst,
    endDateIst,
    endDtIst,
    label,
  };
}

function deterministicIndex(seed: string, mod: number): number {
  const hash = crypto.createHash('sha256').update(seed).digest();
  return hash[0] % Math.max(1, mod);
}

function buildSlotIsoBounds(
  dayDtIst: DateTime,
  hourRange: string
): {startIst: DateTime; endIst: DateTime} | null {
  const parsed = parseWindowMinutesRange(hourRange);
  if (!parsed) return null;
  const startIst = dayDtIst
    .startOf('day')
    .plus({minutes: parsed.startMinutes});
  const endIst = dayDtIst
    .startOf('day')
    .plus({minutes: parsed.endMinutes});
  return {startIst, endIst};
}

/**
 * Picks a strictly FUTURE hour slot in IST for a given focus area:
 * - First checks today's preferred slot (if before 21:00 IST and start time > now).
 * - If today's preferred slot has already started/passed, checks other candidate hours for this focus that are STILL strictly in the future today (and before 21:00 IST).
 * - If NO valid slot remains today (e.g., at 19:00 IST for work/money/health, or at 23:30 IST for all areas),
 *   rolls forward to the NEXT valid future day (tomorrow, or skips Chandrashtama day if chart is available)
 *   and formats it with the future weekday, e.g. "Monday 10:00–11:30 AM" or "Tuesday 10:00–11:30 AM".
 */
export function resolveFutureSlotForFocus(params: {
  focus: PillarKey;
  candidateHours?: readonly string[];
  preferredIndex?: number;
  seed?: string;
  chart?: ChartResult | null;
  language?: LanguageCode;
  now?: Date;
}): FutureSlotRecommendation {
  const now = params.now ?? new Date();
  const lang = params.language ?? 'en';
  const nowIst = getIstDateTime(now);
  const nowMinutes = nowIst.hour * 60 + nowIst.minute;
  const weekRange = getThisWeekIstRange(now);
  const candidates =
    params.candidateHours && params.candidateHours.length > 0
      ? params.candidateHours
      : PILLAR_FUTURE_HOURS[params.focus] ?? PILLAR_FUTURE_HOURS.dharma;

  const baseIdx =
    typeof params.preferredIndex === 'number'
      ? Math.abs(params.preferredIndex) % candidates.length
      : deterministicIndex(
          `${params.seed ?? params.focus}:${nowIst.toISODate()}:${params.focus}`,
          candidates.length
        );

  const chartLocation = extractChartLocation(params.chart);

  // 1) Try today (only if before 21:00 IST quiet-hours rollover, strictly future start, and outside Rahu/Yama/Gulika)
  if (nowIst.hour < 21) {
    const todayPanchang = computeDailyPanchangWindows(nowIst.toJSDate(), chartLocation);
    let maxCandidateEnd = 0;
    const futureTodayCandidates: string[] = [];
    for (let offset = 0; offset < candidates.length; offset++) {
      const hourRange = candidates[(baseIdx + offset) % candidates.length];
      const parsed = parseWindowMinutesRange(hourRange);
      if (!parsed) continue;
      if (parsed.endMinutes > maxCandidateEnd) maxCandidateEnd = parsed.endMinutes;
      if (parsed.startMinutes < 21 * 60 && parsed.startMinutes > nowMinutes) {
        futureTodayCandidates.push(hourRange);
      }
    }

    if (futureTodayCandidates.length > 0) {
      const safeToday = resolveNonOverlappingBestWindow({
        preferredSlots: futureTodayCandidates,
        preferredIndex: 0,
        date: nowIst.toJSDate(),
        location: chartLocation,
        panchang: todayPanchang,
        minStartMinutes: nowMinutes + 1,
        maxStartMinutes: Math.min(21 * 60, maxCandidateEnd + 90),
        formatStyle: 'compact',
      });

      if (
        safeToday &&
        safeToday.interval.start > nowMinutes &&
        safeToday.interval.start < 21 * 60 &&
        safeToday.interval.end <= Math.min(21 * 60, maxCandidateEnd + 90)
      ) {
        const bounds = buildSlotIsoBounds(nowIst, safeToday.label);
        if (bounds && bounds.startIst.toMillis() > nowIst.toMillis()) {
          const weekdayEn = LUXON_WEEKDAY_EN[(nowIst.weekday - 1) % 7];
          const weekday = formatWeekdayLocalized(nowIst, lang);
          const dateShort = formatShortDateIst(nowIst, lang);
          return {
            isToday: true,
            dateIst: nowIst.toISODate() ?? '',
            dateShort,
            weekday,
            weekdayEn,
            hourRange: safeToday.label,
            displaySlot: safeToday.label,
            fullDisplaySlot: `${weekday}, ${dateShort} · ${safeToday.label} IST`,
            startIstIso: bounds.startIst.toISO() ?? '',
            endIstIso: bounds.endIst.toISO() ?? '',
            weekRangeEndIst: weekRange.endDateIst,
            reason: 'Today’s upcoming clear window in IST.',
          };
        }
      }
    }
  }

  // 2) Today's window has passed -> pick the next valid future day (tomorrow, or skip Chandrashtama if possible)
  const natalMoonSignIndex = params.chart?.planets.Moon.signIndex ?? null;
  const natalMoonNakIndex = params.chart?.moonNakshatra.index ?? null;
  let chosenDay = nowIst.plus({days: 1}).startOf('day');

  if (natalMoonSignIndex !== null && natalMoonNakIndex !== null) {
    for (let dayOffset = 1; dayOffset <= 3; dayOffset++) {
      const candidateDay = nowIst.plus({days: dayOffset}).startOf('day');
      if (candidateDay > weekRange.endDtIst) break;
      const midMorningUtc = candidateDay.set({hour: 10, minute: 0}).toUTC().toJSDate();
      const metrics = computeDailyMoonMetrics(midMorningUtc, natalMoonSignIndex, natalMoonNakIndex);
      if (!metrics.chandrashtama) {
        chosenDay = candidateDay;
        break;
      }
    }
  }

  const nextDayIdx = deterministicIndex(
    `${params.seed ?? params.focus}:${chosenDay.toISODate()}:${params.focus}`,
    candidates.length
  );
  // Guarantee chosen future-day hour is strictly outside Rahu kaal, Yamaganda, and Gulika
  const safeFuture = resolveNonOverlappingBestWindow({
    preferredSlots: candidates,
    preferredIndex: nextDayIdx,
    date: chosenDay.set({hour: 10, minute: 0}).toUTC().toJSDate(),
    location: chartLocation,
    formatStyle: 'compact',
  });
  const chosenHour = safeFuture?.label ?? candidates[nextDayIdx % candidates.length];
  const bounds = buildSlotIsoBounds(chosenDay, chosenHour);
  const weekdayEn = LUXON_WEEKDAY_EN[(chosenDay.weekday - 1) % 7];
  const weekday = formatWeekdayLocalized(chosenDay, lang);
  const dateShort = formatShortDateIst(chosenDay, lang);

  return {
    isToday: false,
    dateIst: chosenDay.toISODate() ?? '',
    dateShort,
    weekday,
    weekdayEn,
    hourRange: chosenHour,
    displaySlot: `${weekday} ${chosenHour}`,
    fullDisplaySlot: `${weekday}, ${dateShort} · ${chosenHour} IST`,
    startIstIso: bounds?.startIst.toISO() ?? chosenDay.set({hour: 10, minute: 0}).toISO() ?? '',
    endIstIso: bounds?.endIst.toISO() ?? chosenDay.set({hour: 11, minute: 30}).toISO() ?? '',
    weekRangeEndIst: weekRange.endDateIst,
    reason: 'Next valid future window in IST after today’s window passed.',
  };
}

/**
 * Evaluates every day from `now` in IST until the end of the coming Sunday ("this week")
 * and picks the strongest FUTURE day + hour window for the requested focus area.
 *
 * Guarantees:
 * - Never picks a day/hour that has already passed in IST.
 * - At 19:00 IST or 23:30 IST on Sunday, today's passed work/afternoon windows are excluded and
 *   the recommendation lands on a future day in the coming Mon–Sun week (e.g. "Tuesday 10:00–11:30 AM").
 */
export function resolveBestDayThisWeekIst(params: {
  focus: PillarKey;
  chart?: ChartResult | null;
  seed?: string;
  language?: LanguageCode;
  now?: Date;
}): FutureSlotRecommendation {
  const now = params.now ?? new Date();
  const lang = params.language ?? 'en';
  const weekRange = getThisWeekIstRange(now);
  const nowIst = weekRange.nowIst;
  const candidates = PILLAR_FUTURE_HOURS[params.focus] ?? PILLAR_FUTURE_HOURS.dharma;
  const favouredWeekdays = PILLAR_FAVOURED_WEEKDAYS[params.focus] ?? [2, 3, 4];
  const natalMoonSignIndex = params.chart?.planets.Moon.signIndex ?? 0;
  const natalMoonNakIndex = params.chart?.moonNakshatra.index ?? 1;

  interface ScoredCandidate {
    dayDt: DateTime;
    isToday: boolean;
    hourRange: string;
    startIst: DateTime;
    endIst: DateTime;
    score: number;
    reason: string;
  }

  const scored: ScoredCandidate[] = [];
  const totalDays = Math.max(
    1,
    Math.round(weekRange.endDtIst.startOf('day').diff(nowIst.startOf('day'), 'days').days)
  );

  for (let offset = 0; offset <= totalDays; offset++) {
    const dayDt = nowIst.plus({days: offset}).startOf('day');
    const isToday = offset === 0;

    // Pick a strictly future hour on this day
    let validHour: string | null = null;
    let validBounds: {startIst: DateTime; endIst: DateTime} | null = null;
    const dayHourIdx = deterministicIndex(
      `${params.seed ?? params.focus}:${dayDt.toISODate()}:${params.focus}`,
      candidates.length
    );

    const dayDate = dayDt.set({hour: 10, minute: 0}).toUTC().toJSDate();
    const chartLocation = extractChartLocation(params.chart);
    const dayPanchang = computeDailyPanchangWindows(dayDate, chartLocation);

    if (isToday) {
      if (nowIst.hour >= 21) continue; // Late night -> today has no valid daytime/evening window
      const nowMinutes = nowIst.hour * 60 + nowIst.minute;
      let maxCandEnd = 0;
      const futureCands: string[] = [];
      for (let hOff = 0; hOff < candidates.length; hOff++) {
        const cand = candidates[(dayHourIdx + hOff) % candidates.length];
        const parsed = parseWindowMinutesRange(cand);
        if (!parsed) continue;
        if (parsed.endMinutes > maxCandEnd) maxCandEnd = parsed.endMinutes;
        if (parsed.startMinutes < 21 * 60 && parsed.startMinutes > nowMinutes) {
          futureCands.push(cand);
        }
      }
      if (futureCands.length === 0) continue;
      const safeToday = resolveNonOverlappingBestWindow({
        preferredSlots: futureCands,
        preferredIndex: 0,
        date: dayDate,
        location: chartLocation,
        panchang: dayPanchang,
        minStartMinutes: nowMinutes + 1,
        maxStartMinutes: Math.min(21 * 60, maxCandEnd + 90),
        formatStyle: 'compact',
      });
      if (
        safeToday &&
        safeToday.interval.start > nowMinutes &&
        safeToday.interval.end <= Math.min(21 * 60, maxCandEnd + 90) &&
        dayPanchang.blocked.every((blk) => !intervalsOverlap(safeToday.interval, blk))
      ) {
        const b = buildSlotIsoBounds(dayDt, safeToday.label);
        if (b && b.startIst.toMillis() > nowIst.toMillis()) {
          validHour = safeToday.label;
          validBounds = b;
        }
      }
      if (!validHour || !validBounds) continue; // Today has NO remaining future clean hour -> skip today completely!
    } else {
      const safeDay = resolveNonOverlappingBestWindow({
        preferredSlots: candidates,
        preferredIndex: dayHourIdx,
        date: dayDate,
        location: chartLocation,
        panchang: dayPanchang,
        formatStyle: 'compact',
      });
      validHour = safeDay?.label ?? candidates[dayHourIdx % candidates.length];
      validBounds = buildSlotIsoBounds(dayDt, validHour);
      if (!validBounds) continue;
    }

    const metrics = computeDailyMoonMetrics(
      validBounds.startIst.toUTC().toJSDate(),
      natalMoonSignIndex,
      natalMoonNakIndex
    );

    let score = 0;
    const reasons: string[] = [];
    if (metrics.taraBala.quality === 'supportive') {
      score += 3;
      reasons.push(`supportive lunar alignment (${metrics.nakshatra.name})`);
    } else {
      score += 1;
      reasons.push(`steady Moon in ${metrics.moonSign}`);
    }
    if (metrics.chandrashtama) {
      score -= 5;
    } else {
      score += 2;
    }
    if (favouredWeekdays.includes(dayDt.weekday)) {
      score += 1.5;
    }
    // Slight preference for sooner actionable days when scores tie, while keeping Sunday-evening calls on strong weekdays
    if (offset >= 1 && offset <= 3) {
      score += 0.3;
    }

    scored.push({
      dayDt,
      isToday,
      hourRange: validHour,
      startIst: validBounds.startIst,
      endIst: validBounds.endIst,
      score,
      reason: reasons.join(', '),
    });
  }

  // Fallback safety (should never trigger because tomorrow..comingSunday always exist)
  if (scored.length === 0) {
    return resolveFutureSlotForFocus({
      focus: params.focus,
      chart: params.chart,
      seed: params.seed,
      language: lang,
      now,
    });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.startIst.toMillis() - b.startIst.toMillis();
  });

  const best = scored[0];
  const weekdayEn = LUXON_WEEKDAY_EN[(best.dayDt.weekday - 1) % 7];
  const weekday = formatWeekdayLocalized(best.dayDt, lang);
  const dateShort = formatShortDateIst(best.dayDt, lang);

  return {
    isToday: best.isToday,
    dateIst: best.dayDt.toISODate() ?? '',
    dateShort,
    weekday,
    weekdayEn,
    hourRange: best.hourRange,
    displaySlot: best.isToday ? `${weekday} ${best.hourRange}` : `${weekday} ${best.hourRange}`,
    fullDisplaySlot: `${weekday}, ${dateShort} · ${best.hourRange} IST`,
    startIstIso: best.startIst.toISO() ?? '',
    endIstIso: best.endIst.toISO() ?? '',
    weekRangeEndIst: weekRange.endDateIst,
    reason: best.reason || 'Strongest upcoming timing pocket this week in IST.',
  };
}

/**
 * Checks if a user-provided 24-hour HH:MM event time has already passed today in IST.
 */
export function isEventTimePastTodayIst(eventTimeHHMM: string, now: Date = new Date()): boolean {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(eventTimeHHMM.trim());
  if (!m) return false;
  const clock = getIstClockParts(now);
  const eventMinutes = Number(m[1]) * 60 + Number(m[2]);
  return eventMinutes <= clock.totalMinutes;
}

/**
 * Detects whether a generated recommendation text (Ask / Moment / Push) cites a day/hour
 * that has ALREADY PASSED in IST relative to `now`.
 *
 * Examples caught:
 * - At 19:00 IST on Sunday: "Sunday between 03:00–04:30 PM" -> TRUE (past!)
 * - At 19:00 IST on Sunday: "Today 10:30 AM – 12:30 PM IST" -> TRUE (past!)
 * - At 23:30 IST on Sunday: "Sunday evening 7:00–8:15 PM" -> TRUE (past!)
 * - At 19:00 IST on Sunday: "Tuesday 10:00–11:30 AM" -> FALSE (future!)
 * - At 19:00 IST on Sunday: "Monday, 7 Dec · 10:00–11:30 AM IST" -> FALSE (future!)
 */
export function containsPastTodayTimeRecommendation(
  text: string,
  now: Date = new Date()
): {hasPastTime: boolean; reason: string | null} {
  const cleaned = (text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return {hasPastTime: false, reason: null};

  const nowIst = getIstDateTime(now);
  const nowMinutes = nowIst.hour * 60 + nowIst.minute;
  const todayDow0 = getIstClockParts(now).dayOfWeek;
  const todayEn = EN_WEEKDAYS_SUN0[todayDow0];
  const todayHi = HI_WEEKDAYS_SUN0[todayDow0];
  const todayShort = todayEn.slice(0, 3);

  const otherWeekdaysEn = EN_WEEKDAYS_SUN0.filter((d) => d !== todayEn);
  const otherWeekdaysHi = HI_WEEKDAYS_SUN0.filter((d) => d !== todayHi);
  const otherDayRe = new RegExp(
    `\\b(?:tomorrow|kal|next\\s+${todayEn}|${otherWeekdaysEn.map((d) => `${d}|${d.slice(0, 3)}`).join('|')})\\b|कल|${otherWeekdaysHi.join('|')}`,
    'i'
  );
  const todayDayRe = new RegExp(`\\b(?:today|aaj|${todayEn}|${todayShort})\\b|आज|${todayHi}`, 'i');

  // Inspect sentence by sentence, and for each time match inspect the local clause around it
  const sentences = cleaned.split(/(?<=[.!?।])\s+|\n+/);

  // Regex for time ranges inside a sentence (e.g. "03:00–04:30 PM", "10:30 AM - 12:30 PM", "3 PM to 4:30 PM")
  const timeRangeRe =
    /(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?\s*(?:[–—-]|\bto\b)\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/gi;
  // Regex for standalone clock times (e.g. "at 3:00 PM", "before 5 PM")
  const singleTimeRe = /\b(?:at|before|by|around)\s+(\d{1,2})(?::(\d{2}))?\s*(AM|PM)\b/gi;

  // Check if a text snippet mentions a future calendar day (e.g. "8 Dec" or "13 Dec" when today is "6 Dec")
  const hasFutureCalendarDate = (s: string): boolean => {
    const dateMatches = s.matchAll(
      /\b(\d{1,2})\s*(?:[–-]\s*\d{1,2}\s*)?(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/gi
    );
    for (const dm of dateMatches) {
      const dayNum = Number(dm[1]);
      const monStr = dm[2];
      const parsedDt = DateTime.fromFormat(`${dayNum} ${monStr} ${nowIst.year}`, 'd MMM yyyy', {
        zone: IST_ZONE,
      });
      if (parsedDt.isValid) {
        const adjusted =
          parsedDt < nowIst.startOf('day').minus({months: 6})
            ? parsedDt.plus({years: 1})
            : parsedDt;
        if (adjusted.startOf('day') > nowIst.startOf('day')) {
          return true;
        }
      }
    }
    return false;
  };

  // Helper: returns the end-index of the LAST match of `re` in `s`, or -1 if none.
  const lastMatchIndex = (s: string, re: RegExp): number => {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
    let last = -1;
    for (const m of s.matchAll(g)) {
      if (typeof m.index === 'number') last = m.index;
    }
    return last;
  };

  // Determine whether a time match at `matchIdx` within `sentence` belongs to a future day
  const isBoundToFutureDay = (sentence: string, matchIdx: number, matchLen: number): boolean => {
    const before = sentence.slice(0, matchIdx);
    const rawAfter = sentence.slice(matchIdx + matchLen, matchIdx + matchLen + 40);
    // Stop `after` at clause boundaries or "Today's window has passed" disclaimer
    const after = rawAfter.split(/[—;.]|\bToday['’]s\s+(?:window|slot)/i)[0] ?? rawAfter;
    const localBefore = before.split(/[—;]/).pop() ?? before;
    const localWindow = `${localBefore} ${after}`;

    // Explicit future calendar date in the local window (e.g. "Sunday, 13 Dec · 10:00–11:30 AM")
    if (hasFutureCalendarDate(localWindow)) {
      return true;
    }

    // Compare the nearest day mention in `localBefore`
    const lastFutureBefore = lastMatchIndex(localBefore, otherDayRe);
    const lastTodayBefore = lastMatchIndex(localBefore, todayDayRe);
    if (lastFutureBefore > lastTodayBefore) {
      return true;
    }
    if (lastTodayBefore > lastFutureBefore) {
      return false;
    }

    // No day mention before the time -> check immediately following `after` (e.g. "10:00–11:30 AM on Tuesday")
    const afterHasFuture = otherDayRe.test(after);
    const afterHasToday = todayDayRe.test(after);
    if (afterHasFuture && !afterHasToday) {
      return true;
    }
    if (afterHasToday) {
      return false;
    }

    // Fallback: sentence-level future day without today
    if ((otherDayRe.test(sentence) || hasFutureCalendarDate(sentence)) && !todayDayRe.test(sentence)) {
      return true;
    }
    return false;
  };

  for (const sentence of sentences) {
    // Check all time ranges in this sentence
    for (const match of sentence.matchAll(timeRangeRe)) {
      const rangeText = match[0];
      const matchIdx = match.index ?? 0;
      const parsed = parseWindowMinutesRange(rangeText);
      if (!parsed) continue;
      if (isBoundToFutureDay(sentence, matchIdx, rangeText.length)) continue;
      if (nowIst.hour >= 21 || parsed.startMinutes <= nowMinutes) {
        return {
          hasPastTime: true,
          reason: `Time window "${rangeText}" has already started or passed (current IST: ${nowIst.toFormat('h:mm a')})`,
        };
      }
    }

    // Check standalone clock times like "before 5 PM" / "at 3:00 PM"
    for (const match of sentence.matchAll(singleTimeRe)) {
      const matchIdx = match.index ?? 0;
      const hh = Number(match[1]);
      const mm = match[2] ? Number(match[2]) : 0;
      const mer = match[3].toUpperCase();
      let h24 = hh;
      if (mer === 'PM' && h24 < 12) h24 += 12;
      if (mer === 'AM' && h24 === 12) h24 = 0;
      const tMin = h24 * 60 + mm;
      if (isBoundToFutureDay(sentence, matchIdx, match[0].length)) continue;
      if (nowIst.hour >= 21 || tMin <= nowMinutes) {
        return {
          hasPastTime: true,
          reason: `Clock time "${match[0]}" has already passed (current IST: ${nowIst.toFormat('h:mm a')})`,
        };
      }
    }

    // Catch day-part recommendations for today that have already passed (e.g., "Today still offers an afternoon pocket" at 19:00 IST)
    const isPassedDisclaimer = /\b(?:passed|over|already|gone|behind\s+you|nikal\s+chuka|beet\s+chuka)\b|बीत\s+चुका/i.test(
      sentence
    );
    if (!isPassedDisclaimer && !otherDayRe.test(sentence) && !hasFutureCalendarDate(sentence)) {
      if (
        nowIst.hour >= 12 &&
        (/\bthis\s+morning\b/i.test(sentence) ||
          (todayDayRe.test(sentence) && /\bmorning\s+(?:window|slot|pocket|hours?)\b/i.test(sentence)))
      ) {
        return {
          hasPastTime: true,
          reason: `Morning slot today has already passed (current IST: ${nowIst.toFormat('h:mm a')})`,
        };
      }
      if (
        nowIst.hour >= 17 &&
        (/\bthis\s+afternoon\b/i.test(sentence) ||
          (todayDayRe.test(sentence) && /\bafternoon\s+(?:window|slot|pocket|hours?)\b/i.test(sentence)))
      ) {
        return {
          hasPastTime: true,
          reason: `Afternoon slot today has already passed (current IST: ${nowIst.toFormat('h:mm a')})`,
        };
      }
    }
  }

  return {hasPastTime: false, reason: null};
}
