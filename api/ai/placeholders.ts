/**
 * Literal placeholder sanitizer (QA Round 2 P1 #5).
 * Strips or replaces unresolved template placeholders like [Client Name], [Name], [Date],
 * [City], [Insert ...], or {{...}} BEFORE saving and BEFORE displaying.
 */

const LITERAL_PLACEHOLDER_PATTERNS: ReadonlyArray<{re: RegExp; replacement: string}> = [
  {re: /\[\s*(?:client\s+name|user\s+name|member\s+name|your\s+name|name)\s*\]/gi, replacement: ''},
  {re: /\[\s*(?:date|start\s+date|end\s+date|month|window|time|deadline)\s*\]/gi, replacement: 'this period'},
  {re: /\[\s*(?:city|place|location|birth\s+place)\s*\]/gi, replacement: 'your location'},
  {re: /\[\s*(?:insert|placeholder|tbd|todo|fill\s+in)[^\]]*\]/gi, replacement: ''},
  {re: /\{\{\s*[^}]+\s*\}\}/g, replacement: ''},
  {re: /\[\s*[A-Z][A-Za-z0-9 _/-]{1,28}\s*\]/g, replacement: ''},
];

const PLACEHOLDER_DETECT_RE =
  /\[\s*(?:client\s+name|user\s+name|member\s+name|your\s+name|name|date|start\s+date|end\s+date|city|place|location|insert[^\]]*|placeholder[^\]]*|tbd)\s*\]|\{\{\s*[^}]+\s*\}\}/i;

export function hasLiteralPlaceholder(text: string | null | undefined): boolean {
  if (!text || typeof text !== 'string') return false;
  return PLACEHOLDER_DETECT_RE.test(text);
}

const ORDINAL_ZODIAC_SIGNS: ReadonlyArray<{pattern: RegExp; label: string}> = [
  {pattern: /\b(?:the\s+)?(?:1st|first)\s+(?:sign\s+of\s+the\s+zodiac|zodiac\s+sign|rashi)\b/gi, label: 'Aries (Mesh)'},
  {pattern: /\b(?:the\s+)?(?:2nd|second)\s+(?:sign\s+of\s+the\s+zodiac|zodiac\s+sign|rashi)\b/gi, label: 'Taurus (Vrishabh)'},
  {pattern: /\b(?:the\s+)?(?:3rd|third)\s+(?:sign\s+of\s+the\s+zodiac|zodiac\s+sign|rashi)\b/gi, label: 'Gemini (Mithun)'},
  {pattern: /\b(?:the\s+)?(?:4th|fourth)\s+(?:sign\s+of\s+the\s+zodiac|zodiac\s+sign|rashi)\b/gi, label: 'Cancer (Kark)'},
  {pattern: /\b(?:the\s+)?(?:5th|fifth)\s+(?:sign\s+of\s+the\s+zodiac|zodiac\s+sign|rashi)\b/gi, label: 'Leo (Simha)'},
  {pattern: /\b(?:the\s+)?(?:6th|sixth)\s+(?:sign\s+of\s+the\s+zodiac|zodiac\s+sign|rashi)\b/gi, label: 'Virgo (Kanya)'},
  {pattern: /\b(?:the\s+)?(?:7th|seventh)\s+(?:sign\s+of\s+the\s+zodiac|zodiac\s+sign|rashi)\b/gi, label: 'Libra (Tula)'},
  {pattern: /\b(?:the\s+)?(?:8th|eighth)\s+(?:sign\s+of\s+the\s+zodiac|zodiac\s+sign|rashi)\b/gi, label: 'Scorpio (Vrishchik)'},
  {pattern: /\b(?:the\s+)?(?:9th|ninth)\s+(?:sign\s+of\s+the\s+zodiac|zodiac\s+sign|rashi)\b/gi, label: 'Sagittarius (Dhanu)'},
  {pattern: /\b(?:the\s+)?(?:10th|tenth)\s+(?:sign\s+of\s+the\s+zodiac|zodiac\s+sign|rashi)\b/gi, label: 'Capricorn (Makar)'},
  {pattern: /\b(?:the\s+)?(?:11th|eleventh)\s+(?:sign\s+of\s+the\s+zodiac|zodiac\s+sign|rashi)\b/gi, label: 'Aquarius (Kumbh)'},
  {pattern: /\b(?:the\s+)?(?:12th|twelfth)\s+(?:sign\s+of\s+the\s+zodiac|zodiac\s+sign|rashi)\b/gi, label: 'Pisces (Meen)'},
];

const PLAIN_SIGN_WITH_INDIAN_NAME: Record<string, string> = {
  aries: 'Aries (Mesh)',
  taurus: 'Taurus (Vrishabh)',
  gemini: 'Gemini (Mithun)',
  cancer: 'Cancer (Kark)',
  leo: 'Leo (Simha)',
  virgo: 'Virgo (Kanya)',
  libra: 'Libra (Tula)',
  scorpio: 'Scorpio (Vrishchik)',
  sagittarius: 'Sagittarius (Dhanu)',
  capricorn: 'Capricorn (Makar)',
  aquarius: 'Aquarius (Kumbh)',
  pisces: 'Pisces (Meen)',
};

export function formatPlainZodiacSign(sign: string): string {
  const key = (sign ?? '').trim().toLowerCase();
  return PLAIN_SIGN_WITH_INDIAN_NAME[key] ?? sign;
}

/**
 * Replaces awkward ordinal sign references like "the 4th sign of the zodiac"
 * with plain sign names like "Cancer (Kark)".
 */
export function normalizeOrdinalZodiacSigns(text: string): string {
  if (!text || typeof text !== 'string') return '';
  let out = text;
  for (const {pattern, label} of ORDINAL_ZODIAC_SIGNS) {
    out = out.replace(pattern, label);
  }
  return out;
}

export function sanitizeLiteralPlaceholders(text: string): string {
  if (!text || typeof text !== 'string') return '';
  let out = normalizeOrdinalZodiacSigns(text);
  for (const {re, replacement} of LITERAL_PLACEHOLDER_PATTERNS) {
    out = out.replace(re, replacement);
  }
  // Clean up double spaces or stray punctuation left behind after stripping e.g. "Hi , "
  out = out
    .replace(/\s+,/g, ',')
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return out;
}

export function sanitizePlaceholdersDeep<T>(value: T): T {
  if (typeof value === 'string') {
    return sanitizeLiteralPlaceholders(value) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizePlaceholdersDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = sanitizePlaceholdersDeep(v);
    }
    return out as T;
  }
  return value;
}
