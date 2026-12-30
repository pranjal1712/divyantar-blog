export interface IntakeDateMeta {
  raw: string;
  parsedIso: string | null;
  precision: 'day' | 'month' | 'year' | 'free_text';
  isPast: boolean | null;
}

const MONTH_MAP: Record<string, number> = {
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

const DATE_LIKE_FIELD_KEYS = new Set<string>([
  'decision_deadline',
  'deadline',
  'payment_date',
  'next_payment_date',
  'target_date',
  'exam_date',
  'move_date',
  'wedding_date',
  'timeline',
]);

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2150 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function computeIsPast(
  year: number,
  month: number,
  day: number,
  precision: 'day' | 'month' | 'year',
  now: Date
): boolean {
  const nowY = now.getUTCFullYear();
  const nowM = now.getUTCMonth() + 1;
  const nowD = now.getUTCDate();
  if (precision === 'year') {
    return year < nowY;
  }
  if (precision === 'month') {
    return year < nowY || (year === nowY && month < nowM);
  }
  if (year !== nowY) return year < nowY;
  if (month !== nowM) return month < nowM;
  return day < nowD;
}

/**
 * Parses free-text or partial dates (including past dates like "May 2023", "15/05/2023",
 * "2023-05", "Down payment due in August 2026", or plain text like "Next month").
 * NEVER throws and NEVER blocks submission on past or unparseable dates.
 */
export function parseFlexibleIntakeDate(
  rawInput: string,
  now: Date = new Date()
): IntakeDateMeta {
  const raw = rawInput.trim().slice(0, 200);
  if (!raw) {
    return {raw: '', parsedIso: null, precision: 'free_text', isPast: null};
  }

  // 1. ISO YYYY-MM-DD
  const isoDay = raw.match(/\b(19\d{2}|20\d{2}|21\d{2})-(\d{1,2})-(\d{1,2})\b/);
  if (isoDay) {
    const y = Number(isoDay[1]);
    const m = Number(isoDay[2]);
    const d = Number(isoDay[3]);
    if (isValidCalendarDate(y, m, d)) {
      return {
        raw,
        parsedIso: `${y}-${pad2(m)}-${pad2(d)}`,
        precision: 'day',
        isPast: computeIsPast(y, m, d, 'day', now),
      };
    }
  }

  // 2. ISO YYYY-MM
  const isoMonth = raw.match(/\b(19\d{2}|20\d{2}|21\d{2})-(\d{1,2})\b/);
  if (isoMonth) {
    const y = Number(isoMonth[1]);
    const m = Number(isoMonth[2]);
    if (isValidCalendarDate(y, m, 1)) {
      return {
        raw,
        parsedIso: `${y}-${pad2(m)}-01`,
        precision: 'month',
        isPast: computeIsPast(y, m, 1, 'month', now),
      };
    }
  }

  // 3. DD/MM/YYYY or DD-MM-YYYY (India default DMY; swaps if second part > 12)
  const dmy = raw.match(/\b(\d{1,2})[\/\-](\d{1,2})[\/\-](19\d{2}|20\d{2}|21\d{2})\b/);
  if (dmy) {
    let a = Number(dmy[1]);
    let b = Number(dmy[2]);
    const y = Number(dmy[3]);
    if (b > 12 && a <= 12) {
      const tmp = a;
      a = b;
      b = tmp;
    }
    if (isValidCalendarDate(y, b, a)) {
      return {
        raw,
        parsedIso: `${y}-${pad2(b)}-${pad2(a)}`,
        precision: 'day',
        isPast: computeIsPast(y, b, a, 'day', now),
      };
    }
  }

  // 4. Day + MonthName + Year (e.g. "15 May 2023", "15th May, 2023")
  const dMonY = raw.match(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})[,\s]+(19\d{2}|20\d{2}|21\d{2})\b/i
  );
  if (dMonY) {
    const d = Number(dMonY[1]);
    const m = MONTH_MAP[dMonY[2].toLowerCase()];
    const y = Number(dMonY[3]);
    if (m && isValidCalendarDate(y, m, d)) {
      return {
        raw,
        parsedIso: `${y}-${pad2(m)}-${pad2(d)}`,
        precision: 'day',
        isPast: computeIsPast(y, m, d, 'day', now),
      };
    }
  }

  // 5. MonthName + Day + Year (e.g. "May 15, 2023")
  const monDY = raw.match(
    /\b([A-Za-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?[,\s]+(19\d{2}|20\d{2}|21\d{2})\b/i
  );
  if (monDY) {
    const m = MONTH_MAP[monDY[1].toLowerCase()];
    const d = Number(monDY[2]);
    const y = Number(monDY[3]);
    if (m && isValidCalendarDate(y, m, d)) {
      return {
        raw,
        parsedIso: `${y}-${pad2(m)}-${pad2(d)}`,
        precision: 'day',
        isPast: computeIsPast(y, m, d, 'day', now),
      };
    }
  }

  // 6. MonthName + Year (e.g. "May 2023", "Aug, 2026", "Down payment in May 2023")
  const monY = raw.match(/\b([A-Za-z]{3,9})[,\s\-]+(19\d{2}|20\d{2}|21\d{2})\b/i);
  if (monY) {
    const m = MONTH_MAP[monY[1].toLowerCase()];
    const y = Number(monY[2]);
    if (m && isValidCalendarDate(y, m, 1)) {
      return {
        raw,
        parsedIso: `${y}-${pad2(m)}-01`,
        precision: 'month',
        isPast: computeIsPast(y, m, 1, 'month', now),
      };
    }
  }

  // 7. Standalone 4-digit year (e.g. "2023", "by 2027")
  const yearOnly = raw.match(/\b(19\d{2}|20\d{2}|21\d{2})\b/);
  if (yearOnly) {
    const y = Number(yearOnly[1]);
    return {
      raw,
      parsedIso: `${y}-01-01`,
      precision: 'year',
      isPast: computeIsPast(y, 1, 1, 'year', now),
    };
  }

  return {
    raw,
    parsedIso: null,
    precision: 'free_text',
    isPast: null,
  };
}

export function isDateLikeIntakeKey(key: string): boolean {
  const normalized = key.trim().toLowerCase();
  if (DATE_LIKE_FIELD_KEYS.has(normalized)) return true;
  return /(date|deadline|timeline|when)/.test(normalized);
}

export function extractIntakeDateMeta(
  intakeAnswers: Record<string, string>,
  now: Date = new Date()
): Record<string, IntakeDateMeta> {
  const meta: Record<string, IntakeDateMeta> = {};
  for (const [key, value] of Object.entries(intakeAnswers)) {
    if (!value || !value.trim()) continue;
    if (isDateLikeIntakeKey(key)) {
      meta[key] = parseFlexibleIntakeDate(value, now);
    }
  }
  return meta;
}
