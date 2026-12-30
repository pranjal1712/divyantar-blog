/**
 * Dynamic relative sample timeline helper for public website previews.
 * Ensures every sample chart, calendar, quote, and sample reading always shows
 * upcoming months relative to the current date — never past dates.
 */

const SHORT_MONTHS = [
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

const FULL_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export interface RelativeMonth {
  index: number; // 0..11 offset from current month
  monthIndex: number; // 0..11 calendar month
  year: number;
  short: string; // e.g. "Dec"
  full: string; // e.g. "December"
  shortYear: string; // e.g. "Dec 2026"
  fullYear: string; // e.g. "December 2026"
}

export interface RelativeSampleTimeline {
  months: RelativeMonth[];
  peakIndex: number; // 3 months ahead (index 3) or 2 months ahead (index 2)
  calendarMonth: RelativeMonth; // next month (index 1)
  calendarFirstWeekday: number; // 0 (Sun) .. 6 (Sat)
  calendarDaysInMonth: number; // 28..31
  prepRangeShort: string; // e.g. "Dec – Jan"
  prepRangeWithYear: string; // e.g. "Dec 2026 – Jan 2027"
  bestRangeShort: string; // e.g. "Feb – Mar"
  bestRangeFull: string; // e.g. "February and March 2027"
  bestRangeWithYear: string; // e.g. "Feb – Mar 2027"
  carefulShort: string; // e.g. "Apr"
  carefulFull: string; // e.g. "April"
  carefulWithYear: string; // e.g. "Apr 2027"
  keyDates: Array<{date: string; meaning: string}>;
}

function formatMonthRange(a: RelativeMonth, b: RelativeMonth, includeYear: boolean): string {
  if (!includeYear) {
    return `${a.short} – ${b.short}`;
  }
  if (a.year === b.year) {
    return `${a.short} – ${b.short} ${b.year}`;
  }
  return `${a.short} ${a.year} – ${b.short} ${b.year}`;
}

export function getRelativeSampleTimeline(now: Date = new Date()): RelativeSampleTimeline {
  const baseYear = now.getFullYear();
  const baseMonth = now.getMonth();

  const months: RelativeMonth[] = Array.from({length: 12}, (_, offset) => {
    const d = new Date(baseYear, baseMonth + offset, 1);
    const mIdx = d.getMonth();
    const yr = d.getFullYear();
    return {
      index: offset,
      monthIndex: mIdx,
      year: yr,
      short: SHORT_MONTHS[mIdx],
      full: FULL_MONTHS[mIdx],
      shortYear: `${SHORT_MONTHS[mIdx]} ${yr}`,
      fullYear: `${FULL_MONTHS[mIdx]} ${yr}`,
    };
  });

  const m0 = months[0];
  const m1 = months[1]; // Next month -> Decision Calendar
  const m2 = months[2]; // +2 months -> Best window opens
  const m3 = months[3]; // +3 months -> Peak month ("Best window")
  const m4 = months[4]; // +4 months -> Careful / settle in

  const calendarFirstWeekday = new Date(m1.year, m1.monthIndex, 1).getDay();
  const calendarDaysInMonth = new Date(m1.year, m1.monthIndex + 1, 0).getDate();

  const bestRangeFull =
    m2.year === m3.year
      ? `${m2.full} and ${m3.full} ${m3.year}`
      : `${m2.full} ${m2.year} and ${m3.full} ${m3.year}`;

  return {
    months,
    peakIndex: 3, // ~3 months ahead
    calendarMonth: m1,
    calendarFirstWeekday,
    calendarDaysInMonth,
    prepRangeShort: formatMonthRange(m0, m1, false),
    prepRangeWithYear: formatMonthRange(m0, m1, true),
    bestRangeShort: formatMonthRange(m2, m3, false),
    bestRangeFull,
    bestRangeWithYear: formatMonthRange(m2, m3, true),
    carefulShort: m4.short,
    carefulFull: m4.full,
    carefulWithYear: m4.shortYear,
    keyDates: [
      {
        date: `${m1.short} 14`,
        meaning: 'Quiet preparation window — shortlist options and refine your plan.',
      },
      {
        date: `${m3.short} 06`,
        meaning: 'Peak supportive window to negotiate terms, sign, or start fresh.',
      },
      {
        date: `${m4.short} 18`,
        meaning: 'Consolidation phase — pause rushed moves and protect your gains.',
      },
    ],
  };
}
