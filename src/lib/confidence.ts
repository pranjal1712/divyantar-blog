import type {ConfidenceLevel} from '../types/compass.ts';
import type {LanguageCode, TimeConfidence} from '../types/divtara.ts';

/**
 * Single source of truth for Confidence display across Ask, Disha, Home, and First Reading (QA Round 2 P1 #6).
 *
 * Rules:
 * - Never display "High confidence" on unmeasured or predictive claims (health, pregnancy, marriage, etc.).
 * - Drop the confidence label completely when not measured (returns null).
 * - When birth time is unknown, always surface an honest approximate note rather than high confidence.
 */
export function formatMeasuredConfidence(params: {
  level?: ConfidenceLevel | 'high' | 'medium' | 'low' | null;
  timeConfidence?: TimeConfidence | null;
  isPrediction?: boolean;
  measured?: boolean;
  language?: LanguageCode;
}): string | null {
  if (params.measured === false || params.isPrediction) {
    return null;
  }

  const lang = params.language ?? 'en';

  if (params.timeConfidence === 'unknown') {
    if (lang === 'hi') return 'अनुमानित (जन्म समय अज्ञात)';
    if (lang === 'hinglish') return 'Approximate (birth time unknown)';
    return 'Approximate (birth time unknown)';
  }

  const norm = typeof params.level === 'string' ? params.level.toLowerCase() : '';
  if (!norm) return null;

  if (norm === 'high') {
    // Only use measured timing signal phrasing — never claim "High confidence" on predictions
    if (lang === 'hi') return 'स्पष्ट समय संकेत';
    if (lang === 'hinglish') return 'Clear timing signal';
    return 'Clear timing signal';
  }
  if (norm === 'medium') {
    if (lang === 'hi') return 'मध्यम समय संकेत';
    if (lang === 'hinglish') return 'Moderate timing signal';
    return 'Moderate timing signal';
  }
  if (norm === 'low') {
    if (lang === 'hi') return 'हल्का संकेत';
    if (lang === 'hinglish') return 'Lighter timing signal';
    return 'Lighter timing signal';
  }
  return null;
}

/**
 * Ensures window badge copy never contradicts confidence level
 * (e.g., Low confidence NEVER pairs with "Good window").
 */
export function formatConsistentWindowBadgeClient(params: {
  strength?: 'supportive' | 'steady' | 'lower-energy' | null;
  confidence?: ConfidenceLevel | 'high' | 'medium' | 'low' | null;
  language?: LanguageCode;
}): string {
  const lang = params.language ?? 'en';
  const conf = typeof params.confidence === 'string' ? params.confidence.toLowerCase() : '';
  const strength = params.strength ?? 'steady';

  if (conf === 'low') {
    if (lang === 'hi') return 'हल्का समय';
    if (lang === 'hinglish') return 'Halka samay';
    return 'Lighter window';
  }
  if (strength === 'lower-energy') {
    if (lang === 'hi') return 'तैयारी का समय';
    if (lang === 'hinglish') return 'Preparation window';
    return 'Prep window';
  }
  if (strength === 'supportive') {
    if (lang === 'hi') return 'अनुकूल समय';
    if (lang === 'hinglish') return 'Accha samay';
    return 'Supportive window';
  }
  if (lang === 'hi') return 'स्थिर समय';
  if (lang === 'hinglish') return 'Steady samay';
  return 'Steady window';
}

/**
 * Formats the compact window header line with ONE clear label only
 * (e.g., "Lighter window · 11–23 Dec"), never repeating the signal label
 * ("Lighter window · 11–23 Dec · Lighter timing signal").
 * Appends the approximate qualifier ONLY when birth time is unknown.
 */
export function formatWindowHeaderLine(params: {
  windowBadge: string;
  dateRange: string;
  confidenceLabel?: string | null;
  timeConfidence?: TimeConfidence | null;
}): string {
  const base = `${params.windowBadge} · ${params.dateRange}`.trim();
  if (params.timeConfidence === 'unknown' && params.confidenceLabel) {
    return `${base} · ${params.confidenceLabel}`;
  }
  return base;
}

/**
 * Client-side mirror of placeholder sanitizer for defense-in-depth before displaying any stored text.
 */
export function stripDisplayPlaceholders(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .replace(/\[\s*(?:client\s+name|user\s+name|member\s+name|your\s+name|name)\s*\]/gi, '')
    .replace(/\[\s*(?:date|start\s+date|end\s+date|month|window|time|deadline)\s*\]/gi, 'this period')
    .replace(/\[\s*(?:city|place|location|birth\s+place)\s*\]/gi, 'your location')
    .replace(/\[\s*(?:insert|placeholder|tbd|todo|fill\s+in)[^\]]*\]/gi, '')
    .replace(/\{\{\s*[^}]+\s*\}\}/g, '')
    .replace(/\s+,/g, ',')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
