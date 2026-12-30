import type {AskRecord} from '../types/dailyAsk.ts';

export interface PlainTermEntry {
  key: string;
  plainLabel: string;
  astroTerm: string;
  explanation: string;
}

export const PLAIN_TERM_GLOSSARY: Record<string, PlainTermEntry> = {
  life_period: {
    key: 'life_period',
    plainLabel: 'your current life period',
    astroTerm: 'Mahadasha / Antardasha',
    explanation:
      'A multi-year chapter calculated from your birth chart that sets the pace for which life areas feel smoother or slower right now.',
  },
  planet_movement: {
    key: 'planet_movement',
    plainLabel: "this month's planet movement",
    astroTerm: 'Transit / Gochar',
    explanation:
      'How slower planets are moving across your birth chart right now — used to pinpoint specific supportive or cautious date windows.',
  },
  rising_sign: {
    key: 'rising_sign',
    plainLabel: 'rising sign',
    astroTerm: 'Lagna',
    explanation:
      'The sign on the eastern horizon at your birth time. It anchors which part of life (work, money, family) each timing window touches.',
  },
  birth_star: {
    key: 'birth_star',
    plainLabel: 'birth star',
    astroTerm: 'Nakshatra',
    explanation:
      'Your Moon’s lunar constellation at birth, used to calculate the exact dates of your life periods and daily rhythm.',
  },
  moon_sign: {
    key: 'moon_sign',
    plainLabel: 'Moon sign',
    astroTerm: 'Rashi',
    explanation:
      'Your emotional rhythm and how you react to timing pressure — accurate even when exact birth time is unknown.',
  },
};

const JARGON_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bmahadasha\b/gi, 'current life period'],
  [/\bantardasha\b/gi, 'sub-period'],
  [/\bpratyantardasha\b/gi, 'short period'],
  [/\bdasha\b/gi, 'life period'],
  [/\bgochar\b/gi, "this month's planet movement"],
  [/\btransits\b/gi, 'planet movements'],
  [/\btransit\b/gi, "this month's planet movement"],
  [/\blagna\b/gi, 'rising sign'],
  [/\bnakshatra\b/gi, 'birth star'],
  [/\brashi\b/gi, 'Moon sign'],
  [/\bchandrashtama\b/gi, 'low-energy Moon window'],
  [/\bsade\s*sati\b/gi, 'long Saturn restructuring chapter'],
];

const ORDINAL_ZODIAC_SIGN_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\b(?:the\s+)?(?:1st|first)\s+(?:sign\s+of\s+the\s+zodiac|zodiac\s+sign|rashi)\b/gi, 'Aries (Mesh)'],
  [/\b(?:the\s+)?(?:2nd|second)\s+(?:sign\s+of\s+the\s+zodiac|zodiac\s+sign|rashi)\b/gi, 'Taurus (Vrishabh)'],
  [/\b(?:the\s+)?(?:3rd|third)\s+(?:sign\s+of\s+the\s+zodiac|zodiac\s+sign|rashi)\b/gi, 'Gemini (Mithun)'],
  [/\b(?:the\s+)?(?:4th|fourth)\s+(?:sign\s+of\s+the\s+zodiac|zodiac\s+sign|rashi)\b/gi, 'Cancer (Kark)'],
  [/\b(?:the\s+)?(?:5th|fifth)\s+(?:sign\s+of\s+the\s+zodiac|zodiac\s+sign|rashi)\b/gi, 'Leo (Simha)'],
  [/\b(?:the\s+)?(?:6th|sixth)\s+(?:sign\s+of\s+the\s+zodiac|zodiac\s+sign|rashi)\b/gi, 'Virgo (Kanya)'],
  [/\b(?:the\s+)?(?:7th|seventh)\s+(?:sign\s+of\s+the\s+zodiac|zodiac\s+sign|rashi)\b/gi, 'Libra (Tula)'],
  [/\b(?:the\s+)?(?:8th|eighth)\s+(?:sign\s+of\s+the\s+zodiac|zodiac\s+sign|rashi)\b/gi, 'Scorpio (Vrishchik)'],
  [/\b(?:the\s+)?(?:9th|ninth)\s+(?:sign\s+of\s+the\s+zodiac|zodiac\s+sign|rashi)\b/gi, 'Sagittarius (Dhanu)'],
  [/\b(?:the\s+)?(?:10th|tenth)\s+(?:sign\s+of\s+the\s+zodiac|zodiac\s+sign|rashi)\b/gi, 'Capricorn (Makar)'],
  [/\b(?:the\s+)?(?:11th|eleventh)\s+(?:sign\s+of\s+the\s+zodiac|zodiac\s+sign|rashi)\b/gi, 'Aquarius (Kumbh)'],
  [/\b(?:the\s+)?(?:12th|twelfth)\s+(?:sign\s+of\s+the\s+zodiac|zodiac\s+sign|rashi)\b/gi, 'Pisces (Meen)'],
];

export function normalizeOrdinalZodiacSigns(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  let out = raw;
  for (const [pattern, replacement] of ORDINAL_ZODIAC_SIGN_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

/**
 * Replaces technical Vedic astrology jargon with calm, everyday language
 * suitable for normal users while preserving dates and concrete meaning.
 */
export function toPlainAstroLanguage(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  let out = normalizeOrdinalZodiacSigns(raw);
  for (const [pattern, replacement] of JARGON_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  return out.replace(/\s+/g, ' ').trim();
}

/**
 * Counts words in a user-facing snippet to enforce the <= 40 words per surface card rule.
 */
export function countWords(text: string): number {
  const cleaned = (text ?? '').trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

/**
 * Clamps text cleanly at a sentence or word boundary so visible card advice stays <= maxWords.
 */
export function clampToWordBudget(text: string, maxWords = 40): string {
  const plain = toPlainAstroLanguage(text);
  const words = plain.split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return plain;

  const candidate = words.slice(0, maxWords).join(' ');
  // Prefer a complete sentence boundary inside the budget so formulas/clauses never break mid-way
  const sentenceEndMatches = [...candidate.matchAll(/[.!?।](?:\s|$)/g)];
  if (sentenceEndMatches.length > 0) {
    const lastMatch = sentenceEndMatches[sentenceEndMatches.length - 1];
    const endIdx = (lastMatch.index ?? 0) + 1;
    const sentencePart = candidate.slice(0, endIdx).trim();
    if (sentencePart.split(/\s+/).filter(Boolean).length >= Math.max(6, Math.floor(maxWords * 0.45))) {
      return sentencePart;
    }
  }

  // Strip dangling operators/punctuation (=, +, -, :, /, commas) and trailing dangling formula stub
  const sliced = candidate
    .replace(/\s*[=+\-–—:/,;]+\s*$/g, '')
    .replace(/\s+(?:and|or|to|of|for|with|in|on|at|the|a|an)$/i, '')
    .replace(/[\s=+\-–—:/,;]+$/g, '')
    .trim();
  if (!sliced) return plain;
  return /[.!?।]$/.test(sliced) ? sliced : `${sliced}.`;
}

/**
 * Combines practical advice fields into a strict <= 40-word surface summary.
 */
export function buildCompactCardSummary(primaryText: string, maxWords = 40): string {
  return clampToWordBudget(primaryText, maxWords);
}

export interface AskChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'thinking';
  text: string;
  createdAt: string;
  record?: AskRecord;
}

/**
 * Builds a WhatsApp-style chronological chat thread (oldest at top, newest at bottom),
 * appending an immediate user bubble + inline 'Divyantar is thinking…' typing bubble while asking.
 */
export function buildAskChatMessages(params: {
  history: AskRecord[];
  activeRecord: AskRecord | null;
  pendingQuestion: string | null;
  asking: boolean;
}): AskChatMessage[] {
  const byId = new Map<string, AskRecord>();
  for (const item of params.history) {
    if (item && item.id) byId.set(item.id, item);
  }
  if (params.activeRecord && params.activeRecord.id) {
    byId.set(params.activeRecord.id, params.activeRecord);
  }

  // Chronological order: oldest first -> newest at bottom
  const sorted = Array.from(byId.values()).sort((a, b) =>
    (a.createdAt || '').localeCompare(b.createdAt || '')
  );

  const messages: AskChatMessage[] = [];
  for (const rec of sorted) {
    messages.push({
      id: `user-${rec.id}`,
      role: 'user',
      text: rec.question,
      createdAt: rec.createdAt,
      record: rec,
    });
    messages.push({
      id: `assistant-${rec.id}`,
      role: 'assistant',
      text: rec.answer?.whatWeSee || rec.answer?.whatIsHappening || '',
      createdAt: rec.createdAt,
      record: rec,
    });
  }

  const pending = (params.pendingQuestion ?? '').trim();
  if (params.asking && pending) {
    const nowIso = new Date().toISOString();
    messages.push({
      id: 'pending-user',
      role: 'user',
      text: pending,
      createdAt: nowIso,
    });
    messages.push({
      id: 'pending-thinking',
      role: 'thinking',
      text: 'Divyantar is thinking…',
      createdAt: nowIso,
    });
  }

  return messages;
}

/**
 * Pure helper to determine whether a scrolled thread should display the floating "New answer ↓" pill.
 */
export function isNearThreadBottom(
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
  thresholdPx = 96
): boolean {
  const distanceFromBottom = scrollHeight - (scrollTop + clientHeight);
  return distanceFromBottom <= thresholdPx;
}
