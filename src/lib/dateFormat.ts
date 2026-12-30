/**
 * Human-readable date formatting helpers for Divyantar user-facing UI.
 *
 * Ensures raw ISO strings like "2021-05-25" or "2021-05-25 - 2027-05-25"
 * never appear in user screens; displays clean labels such as "May 2027"
 * or "May 2021 - May 2027".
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

const ISO_DATE_PREFIX_RE = /^(\d{4})-(\d{2})(?:-(\d{2}))?(?:T.*)?$/;
const EMBEDDED_ISO_DATE_RE = /\b(\d{4})-(\d{2})-(\d{2})\b/g;

/**
 * Formats a single ISO date/month string ("2027-05-25", "2027-05", or ISO timestamp)
 * as "May 2027". Preserves already-human strings without mangling them.
 */
export function formatHumanMonthYear(
  raw: string | null | undefined,
  options?: {approx?: boolean; fallback?: string}
): string {
  const fallback = options?.fallback ?? '';
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;

  const isoMatch = ISO_DATE_PREFIX_RE.exec(trimmed);
  if (isoMatch) {
    const year = isoMatch[1];
    const monthNum = Number.parseInt(isoMatch[2], 10);
    if (monthNum >= 1 && monthNum <= 12) {
      const label = `${SHORT_MONTHS[monthNum - 1]} ${year}`;
      return options?.approx ? `~${label}` : label;
    }
  }

  // Fallback for full date strings parseable by Date without timezone shift
  if (/^\d{4}\/\d{2}\/\d{2}$/.test(trimmed)) {
    const [y, m] = trimmed.split('/');
    const monthNum = Number.parseInt(m, 10);
    if (monthNum >= 1 && monthNum <= 12) {
      const label = `${SHORT_MONTHS[monthNum - 1]} ${y}`;
      return options?.approx ? `~${label}` : label;
    }
  }

  // Sanitize any embedded raw YYYY-MM-DD inside an arbitrary label
  const sanitized = replaceRawIsoDatesInText(trimmed);
  return options?.approx && !sanitized.startsWith('~') ? `~${sanitized}` : sanitized;
}

/**
 * Formats a date range as "May 2021 - May 2027".
 * Accepts either `(startIso, endIso)` or a single combined range string
 * like `"2021-05-25 - 2027-05-25"` / `"2021-05-25 – 2027-05-25"`.
 */
export function formatHumanDateRange(
  startOrRange: string | null | undefined,
  end?: string | null | undefined,
  options?: {separator?: string; approx?: boolean; fallback?: string}
): string {
  const sep = options?.separator ?? ' - ';
  const fallback = options?.fallback ?? '';

  if (end !== undefined && end !== null && String(end).trim() !== '') {
    const startFmt = formatHumanMonthYear(startOrRange, {approx: options?.approx});
    const endFmt = formatHumanMonthYear(end, {approx: options?.approx});
    if (startFmt && endFmt) return `${startFmt}${sep}${endFmt}`;
    return startFmt || endFmt || fallback;
  }

  if (!startOrRange || typeof startOrRange !== 'string') return fallback;
  const trimmed = startOrRange.trim();
  if (!trimmed) return fallback;

  // Detect combined ISO or month ranges separated by -, –, —, →, or "to"
  const rangeMatch = trimmed.match(
    /^(\d{4}-\d{2}(?:-\d{2})?)\s*(?:-|–|—|→|\bto\b)\s*(\d{4}-\d{2}(?:-\d{2})?)$/i
  );
  if (rangeMatch) {
    const startFmt = formatHumanMonthYear(rangeMatch[1], {approx: options?.approx});
    const endFmt = formatHumanMonthYear(rangeMatch[2], {approx: options?.approx});
    if (startFmt && endFmt) return `${startFmt}${sep}${endFmt}`;
  }

  return formatHumanMonthYear(trimmed, {approx: options?.approx, fallback});
}

/**
 * Replaces any raw YYYY-MM-DD substrings inside user-facing text with "Mon YYYY".
 * Safe to run on notes, headings, or ranges.
 */
export function replaceRawIsoDatesInText(text: string | null | undefined): string {
  if (!text || typeof text !== 'string') return '';
  return text.replace(EMBEDDED_ISO_DATE_RE, (full, year: string, month: string) => {
    const monthNum = Number.parseInt(month, 10);
    if (monthNum >= 1 && monthNum <= 12) {
      return `${SHORT_MONTHS[monthNum - 1]} ${year}`;
    }
    return full;
  });
}
