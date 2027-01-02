import type {ChartResult} from '../../src/types/chart.ts';
import type {PillarKey} from '../../src/types/compass.ts';
import type {
  AskBalanceScaleUi,
  AskColorTimelineItemUi,
  AskElaborateSections,
  AskElaborateStep,
  AskFollowUpItemUi,
  AskKundliAadharUi,
  AskLockedTeaserUi,
  PracticalEvidenceUi,
} from '../../src/types/dailyAsk.ts';
import type {FamilyDayCell, LanguageCode} from '../../src/types/divtara.ts';
import type {TwelveMonthAreaTimingSummary} from '../compass/rulesEngine.ts';
import type {PersistedDailyPayload} from '../daily/payloadService.ts';
import type {AskMethodRoute, RoutedChartPayload} from './methodRouter.ts';
import {findDoshaFearLanguage} from './vedicExtrasEngine.ts';
import {
  localizeDateRangeString,
  localizeNakshatraNameServer,
  localizePlanetNameServer,
  localizeSignNameServer,
} from '../guidance/language.ts';

export type QuestionHorizon = 'this_week' | 'short_term' | 'year' | 'default';

export interface ContiguousDayWindow {
  dateRange: string;
  startDateIst: string;
  endDateIst: string;
  startDateShort: string;
  endDateShort: string;
  status: 'good' | 'prepare' | 'careful';
  daysCount: number;
  bestSlot: string;
  sampleAction: string;
}

export interface RawElaborateGeminiFields {
  chartReading?: unknown;
  whyTiming?: unknown;
  whatItMeansForYou?: unknown;
  whatToDoSteps?: unknown;
  watchOutFor?: unknown;
  followUpItems?: unknown;
  balanceScale?: unknown;
}

export interface BuildElaborateBundleInput {
  question: string;
  language: LanguageCode;
  pillar: PillarKey;
  methodRoute: AskMethodRoute;
  intent: string;
  area: string;
  chart: ChartResult | null;
  timeUnknown: boolean;
  dailyPayload: PersistedDailyPayload;
  twelveMonthTiming: TwelveMonthAreaTimingSummary;
  routedPayload: RoutedChartPayload | null;
  bestDaySlot: string | null;
  empathyLine: string;
  timingAnswer: string;
  basedOnLine: string;
  practicalStep: string | null;
  practicalEvidence: PracticalEvidenceUi | null;
  rawGemini?: RawElaborateGeminiFields;
  profileMode?: 'self' | 'member' | 'couple';
  profileName?: string | null;
  /** Current IST date YYYY-MM-DD (used to avoid "before <running window>" bugs) */
  todayIst?: string;
  /** Question timing horizon (this_week | short_term | year | default) */
  horizon?: QuestionHorizon;
  /** Unified 90-day strip computed from the exact same buildChartDayStrip engine as Home & Reports */
  profileNinetyDayCells?: FamilyDayCell[];
  /** Today's Home area status for this profile ('good' | 'prepare' | 'careful') */
  todayHomeStatus?: 'good' | 'prepare' | 'careful';
}

export interface ElaborateAskBundle {
  chartStripSummary: string;
  elaborateSections: AskElaborateSections;
  kundliAadhar: AskKundliAadharUi;
  colorTimeline: AskColorTimelineItemUi[];
  balanceScale: AskBalanceScaleUi | null;
  followUpItems: AskFollowUpItemUi[];
  lockedTeaser: AskLockedTeaserUi;
}

const MONTH_SHORT_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

const MONTH_NAME_TO_INDEX: Record<string, number> = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

export function stripTildeBeforeDates(text: string): string {
  if (!text) return '';
  return text
    .replace(/~\s*(?=(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|\d|mid-|early|late))/gi, '')
    .replace(/(\d{4})-(\d{2})(?:-(\d{2}))?/g, (_m, y: string, mo: string, d?: string) => {
      const mIdx = Number.parseInt(mo, 10) - 1;
      const mon = MONTH_SHORT_NAMES[mIdx];
      if (!mon) return _m;
      if (d) {
        const dayNum = Number.parseInt(d, 10);
        return `${dayNum} ${mon} ${y}`;
      }
      return `${mon} ${y}`;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatPlainMonthYear(isoDate?: string | null): string {
  if (!isoDate) return '';
  const m = isoDate.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?/);
  if (!m) return stripTildeBeforeDates(isoDate);
  const year = m[1];
  const monthIdx = Number.parseInt(m[2], 10) - 1;
  const mon = MONTH_SHORT_NAMES[monthIdx];
  if (!mon) return stripTildeBeforeDates(isoDate);
  return `${mon} ${year}`;
}

function cleanText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return stripTildeBeforeDates(val.replace(/\s+/g, ' ').trim()).slice(0, maxLen);
}

export function localizedStatusLabel(
  status: 'good' | 'prepare' | 'careful',
  language: LanguageCode
): string {
  if (language === 'hi') {
    return status === 'good' ? 'अच्छा समय' : status === 'careful' ? 'संभलकर' : 'तैयारी';
  }
  if (language === 'en') {
    return status === 'good' ? 'Good time' : status === 'careful' ? 'Be careful' : 'Prepare';
  }
  return status === 'good' ? 'Achha samay' : status === 'careful' ? 'Sambhal kar' : 'Taiyaari';
}

/**
 * Detects the time horizon implied by the user's question so Ask windows, date chips,
 * and timeline cards stay strictly aligned to what was asked (this week vs 1-3 months vs year).
 */
export function detectQuestionHorizon(question: string, intent?: string): QuestionHorizon {
  if (intent === 'best_day_week') return 'this_week';
  const q = question.toLowerCase();
  if (
    /\b(?:this\s+week|is\s+hafte|iss\s+hafte|is\s+hafta|next\s+7\s+days|agle\s+7\s+din|agle\s+hafte|which\s+day\b|what\s+day\b|best\s+day\b|kaunsa\s+din|kaun\s+sa\s+din|kis\s+din|today\s+or\s+tomorrow|aaj\s+ya\s+kal)\b|इस\s+सप्ताह|इस\s+हफ्ते|अगले\s+7\s+दिन|कौन\s+सा\s+दिन|किस\s+दिन/i.test(
      q
    )
  ) {
    return 'this_week';
  }
  if (
    /\b(?:this\s+month|is\s+mahine|iss\s+mahine|next\s+month|agle\s+mahine|next\s+2\s+months|next\s+3\s+months|agle\s+2\s+mahine|agle\s+3\s+mahine|next\s+90\s+days|90\s+din|next\s+quarter|few\s+weeks|kuch\s+hafte|1[\s–-]3\s+months)\b|इस\s+महीने|अगले\s+महीने|अगले\s+3\s+महीने|90\s+दिन/i.test(
      q
    )
  ) {
    return 'short_term';
  }
  if (
    /\b(?:this\s+year|is\s+saal|iss\s+saal|next\s+year|agle\s+saal|next\s+12\s+months|poore\s+saal|12\s+months|2026|2027|2028)\b|इस\s+साल|अगले\s+साल|पूरे\s+साल/i.test(
      q
    )
  ) {
    return 'year';
  }
  return 'default';
}

const DANGLING_VERDICT_END_RE =
  /(?:\b(?:and|or|but|for|to|in|on|at|of|with|by|from|the|a|an|that|which|who|where|when|if|because|while|as|so|than|then|very|more|most|also|aur|ya|par|lekin|ki|ke|ka|ko|se|mein|me|toh|bhi|sabse|bahut|thoda|abhi|jaise|agar|kyunki|isliye|period\s+job|dasha\s+job|clear\s+aur)|(?:और|या|पर|लेकिन|कि|के|की|का|को|से|में|तो|भी|सबसे|बहुत))$/i;

/**
 * Validates that "Seedha jawaab" (empathyLine / directAnswer) is a complete, grammatical
 * standalone verdict (1-2 clean sentences, never cut mid-sentence, no trailing ellipsis or
 * dangling conjunction/preposition).
 */
export function isCleanVerdictSentence(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (/(?:\.\.\.|…)\s*$/.test(trimmed)) return false;
  const quoteCount = (trimmed.match(/"/g) ?? []).length;
  if (quoteCount % 2 !== 0) return false;
  const openParens = (trimmed.match(/\(/g) ?? []).length;
  const closeParens = (trimmed.match(/\)/g) ?? []).length;
  if (openParens !== closeParens) return false;
  if (!/[.!?।]["')”’]?$/.test(trimmed)) return false;

  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length < 4) return false;

  const withoutTerminal = trimmed.replace(/[.!?।]["')”’]?$/, '').trim();
  if (!withoutTerminal) return false;
  if (/[,;:\-–—]$/.test(withoutTerminal)) return false;
  if (DANGLING_VERDICT_END_RE.test(withoutTerminal)) return false;

  return true;
}

const UNKNOWN_TIME_HOUSE_MENTION_PATTERNS: Array<{label: string; re: RegExp}> = [
  {
    label: 'ordinal house reference',
    re: /\b(?:1st|2nd|3rd|4th|5th|6th|7th|8th|9th|10th|11th|12th|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth)\s+(?:house|bhava?|bhav)\b/i,
  },
  {
    label: 'numbered house reference',
    re: /\b(?:house|bhava?|bhav)\s*(?:no\.?\s*)?(?:1[0-2]|[1-9])\b/i,
  },
  {
    label: 'house lord/ruler reference',
    re: /\b(?:house\s+(?:lord|ruler)|lord\s+of\s+(?:the\s+)?(?:1st|2nd|3rd|4th|5th|6th|7th|8th|9th|10th|11th|12th)\s+house|(?:1st|2nd|3rd|4th|5th|6th|7th|8th|9th|10th|11th|12th)\s+lord|lagnesh)\b/i,
  },
  {
    label: 'lagna/ascendant reference',
    re: /\b(?:lagna|ascendant|rising\s+sign)\b/i,
  },
  {
    label: 'Hindi lagna/bhav reference',
    re: /(?:लग्न|लग्नेश|(?:प्रथम|द्वितीय|तृतीय|चतुर्थ|पंचम|षष्ठ|सप्तम|अष्टम|नवम|दशम|एकादश|द्वादश|[1-9]|1[0-2])(?:वें|वां|वाँ|वे)?\s*भाव|भाव\s*(?:में|का|के|की|स्वामी))/i,
  },
];

/**
 * Returns a non-null violation label if text mentions houses, house numbers, house lords,
 * or Lagna/ascendant when birth time is unknown. Ignores the allowed suggestion line
 * ("add birth time for house-level detail" / "janam samay jodne par house-level detail").
 */
export function findHouseMentionForUnknownTime(text: string): string | null {
  if (!text) return null;
  // Mask out the single allowed suggestion clause asking the user to add birth time for house-level precision
  const masked = text
    .replace(
      /(?:add(?:ing)?\s+(?:your\s+)?(?:exact\s+)?birth\s+time|janam\s+(?:ka\s+)?samay\s+jod|birth\s+time\s+add|जन्म\s*(?:का\s*)?समय\s+जोड़)[^.!?।]*[.!?।]?/gi,
      ' '
    )
    .replace(/\bhouse[- ]level\s+(?:detail|precision|reading|clarity)\b/gi, ' ');
  for (const check of UNKNOWN_TIME_HOUSE_MENTION_PATTERNS) {
    if (check.re.test(masked)) {
      return check.label;
    }
  }
  return null;
}

/**
 * Safely strips/rewrites accidental house/lagna mentions when birth time is unknown.
 */
export function stripUnknownTimeHouseMentions(text: string, language: LanguageCode): string {
  if (!text) return '';
  if (!findHouseMentionForUnknownTime(text)) return text;
  let out = text
    .replace(
      /\bin\s+(?:the\s+|your\s+|their\s+|her\s+|his\s+)?(?:1st|2nd|3rd|4th|5th|6th|7th|8th|9th|10th|11th|12th|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth)\s+(?:house|bhava?|bhav)(?:\s+of\s+[^,.;!?]+)?/gi,
      ''
    )
    .replace(
      /\(\s*(?:1st|2nd|3rd|4th|5th|6th|7th|8th|9th|10th|11th|12th)\s+(?:house|bhava?|bhav)[^)]*\)/gi,
      ''
    )
    .replace(
      /\b(?:your|their|her|his|the)\s+(?:1st|2nd|3rd|4th|5th|6th|7th|8th|9th|10th|11th|12th)\s+(?:house\s+(?:lord|ruler)|lord)\b/gi,
      language === 'hi' ? 'प्रमुख ग्रह' : 'key planet'
    )
    .replace(
      /\b(?:[A-Z][a-z]+\s+)?(?:lagna|ascendant|rising\s+sign)\b/gi,
      language === 'hi' ? 'चंद्र राशि' : 'Moon sign'
    )
    .replace(/(?:प्रथम|द्वितीय|तृतीय|चतुर्थ|पंचम|षष्ठ|सप्तम|अष्टम|नवम|दशम|एकादश|द्वादश|[1-9]|1[0-2])(?:वें|वां|वाँ|वे)?\s*भाव/g, 'क्षेत्र')
    .replace(/लग्नेश|लग्न/g, 'चंद्र राशि')
    .replace(/भाव\s+को/g, 'क्षेत्र को')
    .replace(/\s+([,.;!?।])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  // Clean up accidental double punctuation
  out = out.replace(/,\s*,/g, ',').replace(/\.\s*\./g, '.');
  return out;
}

const EXTERNAL_STAT_OR_CITATION_PATTERNS: Array<{label: string; re: RegExp}> = [
  {
    label: 'external multiplier statistic',
    re: /\b\d+(?:\.\d+)?\s*(?:x|×|times)\s+(?:more|less|higher|lower|likely|faster)\b/i,
  },
  {
    label: 'external percentage statistic',
    re: /\b\d{1,3}(?:\.\d+)?%\s+(?:of\s+(?:people|candidates|employees|workers|applicants|companies|couples|marriages|startups|businesses)|higher|lower|more\s+likely|less\s+likely|increase|decrease)\b/i,
  },
  {
    label: 'external study or survey citation',
    re: /\b(?:according\s+to\s+(?:a\s+)?(?:study|survey|research|report|linkedin|harvard|mit|mckinsey|gallup|glassdoor|forbes|hbr)|(?:study|survey|research|report)\s+(?:found|shows?|by\s+[A-Z])|real[- ]world\s+data\s+(?:backs|bhi\s+yahi\s+dikhata|shows)|व्यावहारिक\s+आँकड़े\s+भी\s+यही\s+दिखाते)\b/i,
  },
  {
    label: 'external source name citation',
    re: /\b(?:LinkedIn\s+Talent(?:\s+Solutions)?|Harvard\s+Business\s+Review|McKinsey(?:\s+Global)?|Gallup\s+(?:poll|survey|report)|Glassdoor\s+(?:survey|report|data)|MIT\s+(?:study|research)|Stanford\s+(?:study|research)|Forbes\s+(?:report|survey))\b/i,
  },
  {
    label: 'parenthetical external source citation',
    re: /\((?:LinkedIn|Harvard|MIT|McKinsey|Gallup|Glassdoor|Forbes|HBR|WHO|RBI|SEBI|Pew\s+Research|NBER|BLS)[^)]*\)/i,
  },
];

/**
 * Returns a non-null label if text contains outside statistics, multipliers, studies,
 * or external source citations (e.g. "4x more likely (LinkedIn Talent Solutions)").
 */
export function findExternalStatOrCitation(text: string): string | null {
  if (!text) return null;
  for (const check of EXTERNAL_STAT_OR_CITATION_PATTERNS) {
    if (check.re.test(text)) return check.label;
  }
  return null;
}

/**
 * Strips any outside statistics or external citations if any slip into output prose.
 */
export function stripExternalStatsAndCitations(text: string): string {
  if (!text) return '';
  if (!findExternalStatOrCitation(text)) return text;
  const sentences = splitSentences(text);
  const kept = sentences.filter((s) => !findExternalStatOrCitation(s));
  if (kept.length > 0) return kept.join(' ').trim();
  return text
    .replace(/\((?:LinkedIn|Harvard|MIT|McKinsey|Gallup|Glassdoor|Forbes|HBR|WHO|RBI|SEBI|Pew\s+Research|NBER|BLS)[^)]*\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parses the start of a date range string (e.g., "15 Dec – 22 Dec", "Dec 2026 – Jan 2027",
 * "Dec 2026", "4 Jan") against todayIst ("YYYY-MM-DD") and returns true if that window
 * has ALREADY STARTED (start <= today).
 */
export function isWindowAlreadyRunning(dateRange: string, todayIst?: string): boolean {
  if (!dateRange || !todayIst) return false;
  const todayMatch = todayIst.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!todayMatch) return false;
  const todayY = Number.parseInt(todayMatch[1], 10);
  const todayM = Number.parseInt(todayMatch[2], 10) - 1;
  const todayD = Number.parseInt(todayMatch[3], 10);
  const todayUtc = Date.UTC(todayY, todayM, todayD);

  const firstPart = dateRange.split(/[–—-]|to/i)[0].trim();

  // Pattern 1: "Dec 2026" or "December 2026"
  const monYear = firstPart.match(/^([A-Za-z]+)\s+(\d{4})$/);
  if (monYear) {
    const mIdx = MONTH_NAME_TO_INDEX[monYear[1].toLowerCase()];
    const yr = Number.parseInt(monYear[2], 10);
    if (mIdx !== undefined) {
      return yr < todayY || (yr === todayY && mIdx <= todayM);
    }
  }

  // Pattern 2: "15 Dec 2026" or "15 Dec"
  const dayMon = firstPart.match(/^(?:[A-Za-z]{3,9}\s+)?(\d{1,2})\s+([A-Za-z]+)(?:\s+(\d{4}))?$/);
  if (dayMon) {
    const d = Number.parseInt(dayMon[1], 10);
    const mIdx = MONTH_NAME_TO_INDEX[dayMon[2].toLowerCase()];
    if (mIdx !== undefined) {
      let yr = dayMon[3] ? Number.parseInt(dayMon[3], 10) : todayY;
      // Handle Dec -> Jan year rollover for yearless dates like "4 Jan" when today is Dec
      if (!dayMon[3] && todayM >= 10 && mIdx <= 2) {
        yr = todayY + 1;
      }
      const startUtc = Date.UTC(yr, mIdx, d);
      return startUtc <= todayUtc;
    }
  }

  // Pattern 3: "Dec 15" or "Dec 15, 2026"
  const monDay = firstPart.match(/^([A-Za-z]+)\s+(\d{1,2})(?:,?\s+(\d{4}))?$/);
  if (monDay) {
    const mIdx = MONTH_NAME_TO_INDEX[monDay[1].toLowerCase()];
    const d = Number.parseInt(monDay[2], 10);
    if (mIdx !== undefined) {
      let yr = monDay[3] ? Number.parseInt(monDay[3], 10) : todayY;
      if (!monDay[3] && todayM >= 10 && mIdx <= 2) {
        yr = todayY + 1;
      }
      const startUtc = Date.UTC(yr, mIdx, d);
      return startUtc <= todayUtc;
    }
  }

  return false;
}

const DATE_RANGE_TOKEN_SRC =
  '(?:(?:[A-Za-z]{3,9}\\s+\\d{4}|\\d{1,2}\\s+[A-Za-z]{3,9}(?:\\s+\\d{4})?|[A-Za-z]{3,9}\\s+\\d{1,2}(?:,?\\s+\\d{4})?)(?:\\s*[–—-]\\s*(?:[A-Za-z]{3,9}\\s+\\d{4}|\\d{1,2}\\s+[A-Za-z]{3,9}(?:\\s+\\d{4})?|[A-Za-z]{3,9}\\s+\\d{1,2}(?:,?\\s+\\d{4})?))?)';

/**
 * Rewrites "before <window>" / "ahead of <window>" / "<window> se pehle" / "<window> से पहले"
 * whenever <window> has ALREADY started as of todayIst, so steps never say "before Dec 2026–Jan 2027"
 * while December 2026 is already underway.
 */
export function fixAlreadyRunningBeforePhrase(
  text: string,
  todayIst: string | undefined,
  language: LanguageCode
): string {
  if (!text || !todayIst) return text;
  let out = text;

  // English: "before (the) <range>" or "ahead of (the) <range>"
  const enRe = new RegExp(`\\b(before|ahead\\s+of)(\\s+the)?\\s+(${DATE_RANGE_TOKEN_SRC})`, 'gi');
  out = out.replace(enRe, (full, _prep: string, theWord: string | undefined, range: string) => {
    if (!isWindowAlreadyRunning(range, todayIst)) return full;
    return `during${theWord ?? ''} ${range}`;
  });

  // Hinglish: "<range> (ki khidki / ke samay) se pehle"
  const hinglishRe = new RegExp(
    `(${DATE_RANGE_TOKEN_SRC})(\\s+(?:ki\\s+khidki|ke\\s+samay|window))?\\s+se\\s+pehle\\b`,
    'gi'
  );
  out = out.replace(hinglishRe, (full, range: string, mid: string | undefined) => {
    if (!isWindowAlreadyRunning(range, todayIst)) return full;
    if (mid && /khidki/i.test(mid)) return `${range} ki active khidki mein`;
    return `${range} ke daur mein`;
  });

  // Hindi: "<range> (की खिड़की) से पहले"
  const hiRe = new RegExp(`(${DATE_RANGE_TOKEN_SRC})(\\s+की\\s+खिड़की)?\\s+से\\s+पहले`, 'gi');
  out = out.replace(hiRe, (full, range: string, mid: string | undefined) => {
    if (!isWindowAlreadyRunning(range, todayIst)) return full;
    if (mid) return `${range} की चल रही खिड़की के दौरान`;
    return `${range} के दौरान`;
  });

  // Ensure language param is referenced cleanly for future localized rules
  void language;
  return out;
}

/**
 * Groups contiguous FamilyDayCell stretches (from buildChartDayStrip) into clean dated windows
 * matching Home & Reports timing truth.
 */
export function groupContiguousDayWindows(
  cells: FamilyDayCell[],
  startIndex = 1
): ContiguousDayWindow[] {
  if (!Array.isArray(cells) || cells.length === 0) return [];
  const slice = cells.slice(Math.max(0, startIndex));
  if (slice.length === 0) return [];

  const windows: ContiguousDayWindow[] = [];
  let runStart = slice[0];
  let runEnd = slice[0];
  let runCount = 1;

  const pushRun = () => {
    const dateRange =
      runCount <= 1 || runStart.dateShort === runEnd.dateShort
        ? runStart.dateShort
        : `${runStart.dateShort} – ${runEnd.dateShort}`;
    windows.push({
      dateRange,
      startDateIst: runStart.dateIst,
      endDateIst: runEnd.dateIst,
      startDateShort: runStart.dateShort,
      endDateShort: runEnd.dateShort,
      status: runStart.status,
      daysCount: runCount,
      bestSlot: runStart.bestSlot,
      sampleAction: runStart.action,
    });
  };

  for (let i = 1; i < slice.length; i++) {
    const cell = slice[i];
    if (cell.status === runStart.status) {
      runEnd = cell;
      runCount++;
    } else {
      pushRun();
      runStart = cell;
      runEnd = cell;
      runCount = 1;
    }
  }
  pushRun();
  return windows;
}

const HINGLISH_MARKER_RE =
  /\b(kya|kab|kaise|mere|meri|mera|aap|aapka|aapke|aapki|karun|karein|karna|sahi|behtar|rahega|rahegi|hai|hain|mein|se|ke|ka|ki|hoga|hogi|chahiye|samay|shaadi|naukri|paisa|paise|rishta|rishte|agla|agle|abhi|kaunsa|kaunsi|kis|kyun|nahi|ya|par|aur|toh|bhi|pehle|baad|hafta|hafte|mahina|mahine|din|kadam|raasta|kundli|dasha|ghar|kaam|zyada|thoda|bada|chhota|achha|taiyaari|sambhal)\b/i;

const PURE_ENGLISH_START_RE =
  /^(?:go deeper|should i|which day|what is|when is|when does|how can i|does my|would it|could i|is it better|what are)\b/i;

function matchesExpectedFollowUpLanguage(text: string, language: LanguageCode): boolean {
  const cleaned = text.trim();
  if (!cleaned) return false;
  const hasDevanagari = /[\u0900-\u097F]/.test(cleaned);
  if (language === 'hi') {
    return hasDevanagari;
  }
  if (language === 'hinglish') {
    if (hasDevanagari) return false;
    if (PURE_ENGLISH_START_RE.test(cleaned)) return false;
    return HINGLISH_MARKER_RE.test(cleaned);
  }
  return !hasDevanagari;
}

function splitSentences(text: string): string[] {
  const cleaned = stripTildeBeforeDates(text);
  if (!cleaned) return [];
  return cleaned
    .split(/(?<=[.!?।])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Builds Section 1 ("Seedha jawaab") as a COMPLETE, self-contained 1–2 sentence verdict.
 * NEVER truncates mid-sentence at a fixed word count! Any extra sentences beyond 2
 * are returned in `overflow` so they stay preserved inside `whyTiming`.
 */
export function buildCompactDirectAnswer(
  empathyLine: string,
  timingAnswer: string,
  fallbackWindowRange?: string
): {directAnswer: string; overflow: string} {
  const empSentences = splitSentences(empathyLine);
  const timSentences = splitSentences(timingAnswer);

  const ensureTerminal = (s: string): string => {
    const trimmed = s.trim();
    if (!trimmed) return '';
    return /[.!?।]["')”’]?$/.test(trimmed) ? trimmed : `${trimmed}.`;
  };

  const countW = (s: string): number => s.trim().split(/\s+/).filter(Boolean).length;

  const line1Raw = empSentences[0] || timSentences[0] || '';
  const line1 = ensureTerminal(line1Raw);

  let line2Raw = '';
  if (empSentences[1] && empSentences[1] !== line1Raw) {
    line2Raw = empSentences[1];
  } else if (timSentences[0] && timSentences[0] !== line1Raw) {
    // Include timingAnswer's first complete sentence when line 1 alone is crisp and combined fits comfortably
    if (countW(line1) + countW(timSentences[0]) <= 46) {
      line2Raw = timSentences[0];
    }
  }

  let line2 = line2Raw ? ensureTerminal(line2Raw) : '';
  if (!line2 && fallbackWindowRange && !line1.includes(fallbackWindowRange)) {
    line2 = '';
  }

  const usedRaw = new Set([line1Raw, line2Raw].filter(Boolean));
  const overflowParts = [...empSentences, ...timSentences].filter((s) => !usedRaw.has(s));

  const lines = [line1, line2].filter(Boolean).slice(0, 2);
  return {
    directAnswer: lines.join('\n').trim(),
    overflow: overflowParts.join(' ').trim(),
  };
}

function getPlanetPosition(chart: ChartResult | null, key: 'Jupiter' | 'Saturn' | 'Moon') {
  if (!chart) return null;
  if (chart.planets && typeof chart.planets === 'object' && !Array.isArray(chart.planets)) {
    return chart.planets[key] ?? null;
  }
  if (Array.isArray(chart.planetList)) {
    return chart.planetList.find((p) => p.key === key) ?? null;
  }
  return null;
}

export function buildChartStripSummary(
  chart: ChartResult | null,
  timeUnknown: boolean,
  language: LanguageCode
): string {
  if (!chart) {
    return language === 'hi'
      ? 'आपकी जन्म तिथि और गोचर के आधार पर'
      : language === 'hinglish'
        ? 'Aapki kundli · current dasha aur transits'
        : 'Your birth chart · current dasha and transits';
  }
  const parts: string[] = [];
  if (!timeUnknown && chart.ascendant?.sign) {
    const asc = localizeSignNameServer(chart.ascendant.sign, language);
    parts.push(
      language === 'hi'
        ? `${asc} लग्न`
        : language === 'en'
          ? `${asc} rising`
          : `${asc} lagna`
    );
  }
  const moonPos = getPlanetPosition(chart, 'Moon');
  const moonSign = moonPos?.sign;
  const moonNakshatra = chart.moonNakshatra?.name ?? moonPos?.nakshatra?.name;
  if (moonSign) {
    const signLoc = localizeSignNameServer(moonSign, language);
    parts.push(
      language === 'hi'
        ? `${signLoc} राशि`
        : language === 'en'
          ? `${signLoc} Moon`
          : `${signLoc} rashi`
    );
  }
  if (moonNakshatra) {
    parts.push(localizeNakshatraNameServer(moonNakshatra, language));
  }
  const maha = chart.dasha?.currentMahadasha?.lord;
  const antar = chart.dasha?.currentAntardasha?.lord;
  if (maha && antar) {
    const mahaLoc = localizePlanetNameServer(maha, language);
    const antarLoc = localizePlanetNameServer(antar, language);
    parts.push(
      language === 'hi'
        ? `${mahaLoc}–${antarLoc} दशा`
        : `${mahaLoc}–${antarLoc} dasha`
    );
  } else if (maha) {
    const mahaLoc = localizePlanetNameServer(maha, language);
    parts.push(language === 'hi' ? `${mahaLoc} दशा` : `${mahaLoc} dasha`);
  }
  return parts.join(' · ');
}

function buildPersonalizedWindowReason(params: {
  status: 'good' | 'prepare' | 'careful';
  language: LanguageCode;
  moonSign?: string | null;
  dashaLabel: string;
  jupiterSign?: string | null;
  areaName: string;
  engineReason?: string | null;
  slotOrAction?: string | null;
  isDaySpecific?: boolean;
}): string {
  const {
    status,
    language,
    moonSign,
    dashaLabel,
    jupiterSign,
    areaName,
    engineReason,
    slotOrAction,
    isDaySpecific,
  } = params;
  const cleanEngineReason = stripTildeBeforeDates((engineReason || '').trim());
  const moonSignLoc = moonSign ? localizeSignNameServer(moonSign, language) : null;
  const jupSignLoc = jupiterSign ? localizeSignNameServer(jupiterSign, language) : null;
  const dashaLoc =
    language === 'hi'
      ? dashaLabel
          .replace(/\b(Sun|Moon|Mars|Mercury|Jupiter|Venus|Saturn|Rahu|Ketu)\b/gi, (m) =>
            localizePlanetNameServer(m, 'hi')
          )
          .replace(/\bdasha\b/gi, 'दशा')
          .replace(/\bperiod\b/gi, 'अवधि')
      : dashaLabel;
  const chartCue = [
    moonSignLoc
      ? language === 'hi'
        ? `${moonSignLoc} चंद्र`
        : `${moonSignLoc} Moon`
      : null,
    dashaLoc || null,
    jupSignLoc
      ? language === 'hi'
        ? `${jupSignLoc} में गुरु`
        : language === 'en'
          ? `Jupiter in ${jupSignLoc}`
          : `Jupiter ${jupSignLoc} mein`
      : null,
  ]
    .filter(Boolean)
    .slice(0, 2)
    .join(' + ');

  if (isDaySpecific && slotOrAction) {
    if (language === 'hi') {
      if (status === 'good') {
        return `${chartCue} का संयोग इस दिन ${areaName} की सीधी बातचीत को समर्थन देता है। ${slotOrAction}।`;
      }
      if (status === 'careful') {
        return `${chartCue} की धीमी लय में इस दिन बड़े वादे टालें। ${slotOrAction}।`;
      }
      return `${chartCue} के अनुसार यह दिन तैयारी और तथ्य जुटाने के लिए बेहतर है। ${slotOrAction}।`;
    }
    if (language === 'hinglish') {
      if (status === 'good') {
        return `${chartCue} ke alignment se is din ${areaName} baat seedhi aur receptive rehti hai. ${slotOrAction}.`;
      }
      if (status === 'careful') {
        return `${chartCue} mein is din friction badh sakta hai, so big calls hold karein. ${slotOrAction}.`;
      }
      return `${chartCue} ke hisaab se yeh din notes aur groundwork ready karne ke liye better hai. ${slotOrAction}.`;
    }
    if (status === 'good') {
      return `With ${chartCue} lining up cleanly, ${areaName} conversations land smoothly. ${slotOrAction}.`;
    }
    if (status === 'careful') {
      return `Lunar pace under ${chartCue} runs tense here, so avoid forcing big decisions. ${slotOrAction}.`;
    }
    return `Under ${chartCue}, this day rewards quiet prep and clear framing. ${slotOrAction}.`;
  }

  const reasonTail =
    language === 'hi'
      ? ''
      : cleanEngineReason && cleanEngineReason.length > 12
        ? cleanEngineReason.replace(/\s*—\s*/g, '. ')
        : '';
  if (language === 'hi') {
    if (status === 'good') {
      return `${chartCue} की अनुकूल गति से ${areaName} में निर्णायक कदम आगे बढ़ते हैं।`;
    }
    if (status === 'careful') {
      return `${chartCue} में दबाव बढ़ने से ${areaName} के बड़े वादों में ठहराव ज़रूरी है।`;
    }
    return `${chartCue} के बीच यह दौर ${areaName} की तैयारी, शोध और शर्तें तय करने के लिए उपयोगी है।`;
  }
  if (language === 'hinglish') {
    if (status === 'good') {
      return `${chartCue} ki supportive wave mein ${areaName} ke key conversations aur moves zyada traction pakadte hain.`;
    }
    if (status === 'careful') {
      return `${chartCue} mein pressure aur mixed signals reh sakte hain. ${areaName} ke irreversible calls delay karein.`;
    }
    return `${chartCue} ke is stretch mein ${areaName} ka groundwork, numbers aur options lock karna sabse smart rahega.`;
  }
  if (reasonTail) return `${chartCue}: ${reasonTail}`;
  if (status === 'good') {
    return `Under ${chartCue}, planetary momentum backs concrete ${areaName} moves and decisions.`;
  }
  if (status === 'careful') {
    return `Under ${chartCue}, friction rises in ${areaName}. Pause rushed commitments and double-check terms.`;
  }
  return `Under ${chartCue}, use this stretch to build groundwork and sharpen your ${areaName} plan.`;
}

function buildColorTimeline(input: BuildElaborateBundleInput): AskColorTimelineItemUi[] {
  const {
    twelveMonthTiming,
    language,
    dailyPayload,
    chart,
    horizon = 'default',
    profileNinetyDayCells,
  } = input;
  const items: AskColorTimelineItemUi[] = [];
  const seen = new Set<string>();

  const moonPos = getPlanetPosition(chart, 'Moon');
  const jupiterPos = getPlanetPosition(chart, 'Jupiter');
  const maha = chart?.dasha?.currentMahadasha?.lord;
  const antar = chart?.dasha?.currentAntardasha?.lord;
  const dashaLabel =
    maha && antar
      ? `${maha}–${antar} dasha`
      : twelveMonthTiming?.currentLifePeriod
        ? `${twelveMonthTiming.currentLifePeriod.lord} period`
        : 'current period';
  const areaName = twelveMonthTiming?.areaName || 'your focus area';

  const pushWin = (
    windowLabel: string,
    status: 'good' | 'prepare' | 'careful',
    why: string
  ) => {
    const key = windowLabel.toLowerCase();
    if (!windowLabel || seen.has(key)) return;
    seen.add(key);
    items.push({
      windowLabel: stripTildeBeforeDates(windowLabel),
      status,
      statusLabel: localizedStatusLabel(status, language),
      why: stripTildeBeforeDates(why),
    });
  };

  // 1) THIS WEEK horizon: strictly show specific upcoming days this week from the unified day strip
  if (horizon === 'this_week' && profileNinetyDayCells && profileNinetyDayCells.length > 1) {
    const weekCells = profileNinetyDayCells.slice(1, 8);
    const bestGood = weekCells.find((c) => c.status === 'good');
    const bestPrep = weekCells.find((c) => c.status === 'prepare');
    const bestCareful = weekCells.find((c) => c.status === 'careful');
    const selected = [bestGood, bestPrep, bestCareful].filter(Boolean) as FamilyDayCell[];
    // Fill up to 3 distinct days this week if only 1-2 statuses exist
    for (const c of weekCells) {
      if (selected.length >= 3) break;
      if (!selected.some((s) => s.dateIst === c.dateIst)) {
        selected.push(c);
      }
    }
    selected.sort((a, b) => a.dateIst.localeCompare(b.dateIst));
    for (const c of selected.slice(0, 3)) {
      const label = `${c.weekdayShort} ${c.dateShort}`;
      const slotHint = c.bestSlot ? `${c.bestSlot}: ${c.action}` : c.action;
      pushWin(
        label,
        c.status,
        buildPersonalizedWindowReason({
          status: c.status,
          language,
          moonSign: moonPos?.sign,
          dashaLabel,
          jupiterSign: jupiterPos?.sign,
          areaName,
          slotOrAction: slotHint,
          isDaySpecific: true,
        })
      );
    }
    if (items.length > 0) return items.slice(0, 3);
  }

  // 2) SHORT TERM (1-3 months) horizon: use the unified 90-day strip stretches (same truth as Home & Reports)
  if (
    (horizon === 'short_term' || horizon === 'default') &&
    profileNinetyDayCells &&
    profileNinetyDayCells.length >= 14
  ) {
    const stretches = groupContiguousDayWindows(profileNinetyDayCells, 1);
    const firstGood = stretches.find((w) => w.status === 'good');
    const firstPrep = stretches.find((w) => w.status === 'prepare');
    const firstCareful = stretches.find((w) => w.status === 'careful');
    const picked = [firstGood, firstPrep, firstCareful].filter(Boolean) as ContiguousDayWindow[];

    if (horizon === 'short_term' && picked.length > 0) {
      for (const w of picked.slice(0, 3)) {
        pushWin(
          w.dateRange,
          w.status,
          buildPersonalizedWindowReason({
            status: w.status,
            language,
            moonSign: moonPos?.sign,
            dashaLabel,
            jupiterSign: jupiterPos?.sign,
            areaName,
            slotOrAction: w.sampleAction,
            isDaySpecific: w.daysCount === 1,
          })
        );
      }
      if (items.length > 0) return items.slice(0, 3);
    }

    // For 'default' horizon, lead with the unified Home next good stretch so Ask & Home never contradict
    if (firstGood) {
      pushWin(
        firstGood.dateRange,
        'good',
        buildPersonalizedWindowReason({
          status: 'good',
          language,
          moonSign: moonPos?.sign,
          dashaLabel,
          jupiterSign: jupiterPos?.sign,
          areaName,
          engineReason: twelveMonthTiming?.goodWindows?.[0]?.reason,
        })
      );
    }
    if (firstPrep) {
      pushWin(
        firstPrep.dateRange,
        'prepare',
        buildPersonalizedWindowReason({
          status: 'prepare',
          language,
          moonSign: moonPos?.sign,
          dashaLabel,
          jupiterSign: jupiterPos?.sign,
          areaName,
        })
      );
    }
    if (firstCareful) {
      pushWin(
        firstCareful.dateRange,
        'careful',
        buildPersonalizedWindowReason({
          status: 'careful',
          language,
          moonSign: moonPos?.sign,
          dashaLabel,
          jupiterSign: jupiterPos?.sign,
          areaName,
          engineReason: twelveMonthTiming?.carefulWindows?.[0]?.reason,
        })
      );
    }
    if (items.length > 0) return items.slice(0, 3);
  }

  // 3) YEAR horizon (or fallback when 90-day strip wasn't supplied): use 12-month windows with personalized reasons
  const goodWindows = Array.isArray(twelveMonthTiming?.goodWindows) ? twelveMonthTiming.goodWindows : [];
  const carefulWindows = Array.isArray(twelveMonthTiming?.carefulWindows) ? twelveMonthTiming.carefulWindows : [];
  const allWindows = Array.isArray(twelveMonthTiming?.windows) ? twelveMonthTiming.windows : [];
  const goodRangeSet = new Set(goodWindows.map((w) => w.dateRange));
  const carefulRangeSet = new Set(carefulWindows.map((w) => w.dateRange));
  const prepareWindows = allWindows.filter(
    (w) => !goodRangeSet.has(w.dateRange) && !carefulRangeSet.has(w.dateRange)
  );

  for (const w of goodWindows.slice(0, 1)) {
    pushWin(
      w.dateRange,
      'good',
      buildPersonalizedWindowReason({
        status: 'good',
        language,
        moonSign: moonPos?.sign,
        dashaLabel,
        jupiterSign: jupiterPos?.sign,
        areaName,
        engineReason: w.reason,
      })
    );
  }

  for (const w of prepareWindows.slice(0, 1)) {
    pushWin(
      w.dateRange,
      'prepare',
      buildPersonalizedWindowReason({
        status: 'prepare',
        language,
        moonSign: moonPos?.sign,
        dashaLabel,
        jupiterSign: jupiterPos?.sign,
        areaName,
        engineReason: w.reason,
      })
    );
  }

  for (const w of carefulWindows.slice(0, 1)) {
    pushWin(
      w.dateRange,
      'careful',
      buildPersonalizedWindowReason({
        status: 'careful',
        language,
        moonSign: moonPos?.sign,
        dashaLabel,
        jupiterSign: jupiterPos?.sign,
        areaName,
        engineReason: w.reason,
      })
    );
  }

  if (items.length === 0) {
    const fallbackStatus: 'good' | 'prepare' | 'careful' =
      input.todayHomeStatus ??
      (dailyPayload.window.strength === 'supportive'
        ? 'good'
        : dailyPayload.window.strength === 'lower-energy'
          ? 'careful'
          : 'prepare');
    pushWin(
      dailyPayload.window.dateRange,
      fallbackStatus,
      buildPersonalizedWindowReason({
        status: fallbackStatus,
        language,
        moonSign: moonPos?.sign,
        dashaLabel,
        jupiterSign: jupiterPos?.sign,
        areaName,
      })
    );
  }

  return items.slice(0, 3);
}

function resolvePrimaryUpcomingWindow(
  input: BuildElaborateBundleInput,
  colorTimeline: AskColorTimelineItemUi[]
): string {
  const firstGoodTimeline = colorTimeline.find((w) => w.status === 'good');
  if (firstGoodTimeline?.windowLabel) return firstGoodTimeline.windowLabel;
  if (colorTimeline[0]?.windowLabel) return colorTimeline[0].windowLabel;
  return stripTildeBeforeDates(
    input.twelveMonthTiming.goodWindows[0]?.dateRange || input.dailyPayload.window.dateRange
  );
}

function buildKundliAadhar(
  input: BuildElaborateBundleInput,
  primaryWindowLabel: string
): AskKundliAadharUi {
  const {chart, timeUnknown, bestDaySlot, twelveMonthTiming, language} = input;
  const maha = chart?.dasha?.currentMahadasha?.lord;
  const antar = chart?.dasha?.currentAntardasha?.lord;
  const antarEnd = chart?.dasha?.currentAntardasha?.endDate;
  const mahaLoc = localizePlanetNameServer(maha, language);
  const antarLoc = localizePlanetNameServer(antar, language);
  const currentPeriodLoc = localizePlanetNameServer(twelveMonthTiming?.currentLifePeriod?.lord, language);
  const dashaLabel =
    maha && antar
      ? language === 'hi'
        ? `${mahaLoc}–${antarLoc} दशा`
        : `${mahaLoc}–${antarLoc} dasha`
      : twelveMonthTiming?.currentLifePeriod
        ? language === 'hi'
          ? `${currentPeriodLoc} अवधि`
          : `${currentPeriodLoc} period`
        : language === 'hi'
          ? 'वर्तमान ग्रह अवधि'
          : language === 'hinglish'
            ? 'Current grah avadhi'
            : 'Current planetary period';

  const jupiter = getPlanetPosition(chart, 'Jupiter');
  const saturn = getPlanetPosition(chart, 'Saturn');
  const moonPos = getPlanetPosition(chart, 'Moon');
  const jupSignLoc = localizeSignNameServer(jupiter?.sign, language);
  const satSignLoc = localizeSignNameServer(saturn?.sign, language);
  const moonSignLoc = localizeSignNameServer(moonPos?.sign, language);

  const transitSnippet = jupiter
    ? language === 'hi'
      ? `${jupSignLoc} में गुरु${!timeUnknown && jupiter.house ? ` (${jupiter.house}वें भाव में)` : ''}`
      : language === 'en'
        ? `Jupiter in ${jupSignLoc}${!timeUnknown && jupiter.house ? ` (${jupiter.house}th house)` : ''}`
        : `Jupiter ${jupSignLoc} mein${!timeUnknown && jupiter.house ? ` (${jupiter.house}th house)` : ''}`
    : saturn
      ? language === 'hi'
        ? `${satSignLoc} में शनि`
        : language === 'en'
          ? `Saturn in ${satSignLoc}`
          : `Saturn ${satSignLoc} mein`
      : language === 'hi'
        ? `${moonSignLoc || 'चंद्र'} गोचर`
        : `${moonSignLoc || 'Moon'} transit`;

  const antarEndPlain = localizeDateRangeString(formatPlainMonthYear(antarEnd), language);
  const primaryLoc = localizeDateRangeString(primaryWindowLabel, language);
  const bestSlotShort = localizeDateRangeString(
    stripTildeBeforeDates(bestDaySlot ? bestDaySlot.split('(')[0].trim() : primaryWindowLabel),
    language
  );
  const prefix =
    language === 'hi' ? 'कुंडली आधार' : language === 'en' ? 'Chart basis' : 'Kundli aadhar';
  const bestPrefix =
    language === 'hi' ? 'अगला स्पष्ट दिन' : language === 'hinglish' ? 'best din' : 'next clear slot';

  const summaryLine = stripTildeBeforeDates(
    `${prefix}: ${dashaLabel} · ${transitSnippet} · ${bestPrefix} ${bestSlotShort}`
  );

  const rows: Array<{label: string; value: string}> = [
    {
      label: language === 'hi' ? 'दशा' : 'Dasha',
      value: antarEndPlain
        ? language === 'hi'
          ? `${dashaLabel} (${antarEndPlain} तक)`
          : language === 'hinglish'
            ? `${dashaLabel} (${antarEndPlain} tak)`
            : `${dashaLabel} (until ${antarEndPlain})`
        : dashaLabel,
    },
    {
      label:
        language === 'hi'
          ? 'जन्म आधार'
          : language === 'hinglish'
            ? 'Kundli base'
            : 'Chart anchor',
      value: buildChartStripSummary(chart, timeUnknown, language),
    },
    {
      label:
        language === 'hi'
          ? 'गोचर और मुख्य खिड़की'
          : language === 'hinglish'
            ? 'Transit aur samay'
            : 'Transit and window',
      value: stripTildeBeforeDates(`${transitSnippet} · ${primaryLoc}`),
    },
    ...(bestDaySlot
      ? [
          {
            label:
              language === 'hi'
                ? 'अगला अनुकूल स्लॉट'
                : language === 'hinglish'
                  ? 'Agla achha din'
                  : 'Next clear slot',
            value: localizeDateRangeString(stripTildeBeforeDates(bestDaySlot), language),
          },
        ]
      : []),
  ];

  return {summaryLine, rows};
}

function buildBalanceScale(
  input: BuildElaborateBundleInput,
  primaryWindowLabel: string
): AskBalanceScaleUi | null {
  if (input.methodRoute.method !== 'choice_between') return null;

  const cb = input.routedPayload?.choiceBetweenAssessment;
  const rawScale =
    input.rawGemini?.balanceScale && typeof input.rawGemini.balanceScale === 'object'
      ? (input.rawGemini.balanceScale as Record<string, unknown>)
      : null;

  const optionA = cleanText(rawScale?.optionA, 60) || cb?.chosenOption || 'Option A';
  const optionB = cleanText(rawScale?.optionB, 60) || cb?.otherOption || 'Option B';
  const nextGood = primaryWindowLabel;
  const alreadyRunning = isWindowAlreadyRunning(nextGood, input.todayIst);

  const surakshaRaw =
    cleanText(rawScale?.suraksha, 260) ||
    (input.language === 'hi'
      ? alreadyRunning
        ? `अगर अभी सुरक्षा प्राथमिकता है, तो ${optionA} के साथ टिके रहें और ${nextGood} के दौरान वित्तीय या मानसिक जोखिम सीमित रखें।`
        : `अगर अभी सुरक्षा प्राथमिकता है, तो ${optionA} के साथ टिके रहें और ${nextGood} से पहले वित्तीय या मानसिक जोखिम सीमित रखें।`
      : input.language === 'hinglish'
        ? alreadyRunning
          ? `Agar abhi suraksha sabse zaroori hai, toh ${optionA} ko base banakar chalen aur ${nextGood} ke daur mein unnecessary risk na lein.`
          : `Agar abhi suraksha sabse zaroori hai, toh ${optionA} ko base banakar chalen aur ${nextGood} se pehle unnecessary risk na lein.`
        : alreadyRunning
          ? `If safety comes first right now, anchor on ${optionA} and protect your baseline during ${nextGood}.`
          : `If safety comes first right now, anchor on ${optionA} and protect your baseline before ${nextGood}.`);

  const balancedRaw =
    cleanText(rawScale?.balanced, 260) ||
    (input.language === 'hi'
      ? `संतुलित रास्ता यह है कि ${optionA} जारी रखते हुए ${nextGood} के दौरान ${optionB} का छोटा परीक्षण करें ताकि डेटा के साथ निर्णय हो सके।`
      : input.language === 'hinglish'
        ? `Balanced rasta yeh hai ki ${optionA} ko steady rakhte hue ${nextGood} ke daur mein ${optionB} ko chhote test par validate karein.`
        : alreadyRunning
          ? `The balanced path keeps ${optionA} steady while testing ${optionB} on a small scale during ${nextGood}.`
          : `The balanced path keeps ${optionA} steady while testing ${optionB} on a small scale before ${nextGood}.`);

  const growthRaw =
    cleanText(rawScale?.growth, 260) ||
    (input.language === 'hi'
      ? `अगर आप तेज़ विकास चुन रहे हैं, तो ${nextGood} की अच्छी खिड़की में ${optionB} की ओर स्पष्ट कदम बढ़ाएँ और पहले 90 दिन के लक्ष्य लिख लें।`
      : input.language === 'hinglish'
        ? `Agar growth priority hai, toh ${nextGood} ke achhe samay mein ${optionB} par focused step lein aur pehle 90 din ka concrete target set karein.`
        : `If growth is your priority, lean toward ${optionB} inside the stronger ${nextGood} window with clear 90-day milestones.`);

  const cleanLine = (s: string) =>
    stripExternalStatsAndCitations(
      fixAlreadyRunningBeforePhrase(s, input.todayIst, input.language)
    );

  return {
    optionA,
    optionB,
    leftLabel: input.language === 'hi' ? 'सुरक्षा' : input.language === 'en' ? 'Safety' : 'Suraksha',
    rightLabel: input.language === 'hi' ? 'विकास' : 'Growth',
    lines: {
      suraksha: cleanLine(surakshaRaw),
      balanced: cleanLine(balancedRaw),
      growth: cleanLine(growthRaw),
    },
  };
}

function buildFollowUpItems(
  input: BuildElaborateBundleInput,
  primaryWindowLabel: string
): AskFollowUpItemUi[] {
  const {
    language,
    pillar,
    methodRoute,
    rawGemini,
    profileMode,
    profileName,
    routedPayload,
    todayIst,
  } = input;
  const parsed: AskFollowUpItemUi[] = [];
  const isMember = profileMode === 'member' && Boolean(profileName?.trim());
  const isCouple = profileMode === 'couple';
  const subjectName = (profileName?.trim() || '').split(/\s+/)[0] || '';
  const topSector = routedPayload?.industrySignificationHints?.candidateIndustries?.[0]?.industry ?? '';
  const nextGoodWindow = stripTildeBeforeDates(primaryWindowLabel || '');
  const windowRunning = isWindowAlreadyRunning(nextGoodWindow, todayIst);

  if (Array.isArray(rawGemini?.followUpItems)) {
    for (const item of rawGemini.followUpItems) {
      if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        const q = fixAlreadyRunningBeforePhrase(cleanText(obj.question, 160), todayIst, language);
        const intent = cleanText(obj.intent, 40) || 'follow_up';
        if (
          q.length >= 8 &&
          matchesExpectedFollowUpLanguage(q, language) &&
          !parsed.some((p) => p.question.toLowerCase() === q.toLowerCase())
        ) {
          parsed.push({question: q, intent, isFree: parsed.length === 0});
        }
      }
      if (parsed.length >= 4) break;
    }
  }

  // Answer-specific contextual suggestions tailored to THIS answer and person
  const answerSpecific: Array<{question: string; intent: string}> = [];
  if (topSector && (pillar === 'dharma' || methodRoute.method === 'direction')) {
    const shortSector = topSector.split('&')[0].trim();
    if (isMember && subjectName) {
      answerSpecific.push(
        language === 'hi'
          ? {question: `${subjectName} के लिए ${shortSector} में शुरुआत करने का सबसे सही समय कब है?`, intent: 'when_timing'}
          : language === 'en'
            ? {question: `When is the best window for ${subjectName} to start in ${shortSector}?`, intent: 'when_timing'}
            : {question: `${subjectName} ke liye ${shortSector} mein shuruat karne ka sabse achha samay kab hai?`, intent: 'when_timing'}
      );
      answerSpecific.push(
        language === 'hi'
          ? {question: `${subjectName} के लिए नौकरी या खुद का व्यवसाय — कौन सा रास्ता बेहतर रहेगा?`, intent: 'choice_between'}
          : language === 'en'
            ? {question: `For ${subjectName}, does a job or independent business fit better right now?`, intent: 'choice_between'}
            : {question: `${subjectName} ke liye job ya apna business — kaunsa raasta behtar rahega?`, intent: 'choice_between'}
      );
    } else {
      answerSpecific.push(
        language === 'hi'
          ? {question: `${shortSector} में अगला कदम उठाने के लिए सबसे अच्छा समय कब है?`, intent: 'when_timing'}
          : language === 'en'
            ? {question: `When is my strongest window to move toward ${shortSector}?`, intent: 'when_timing'}
            : {question: `${shortSector} mein agla step lene ka sabse achha samay kab hai?`, intent: 'when_timing'}
      );
    }
  }
  const isBareSingleDayWindow =
    /^\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b|^(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}\b/i.test(
      nextGoodWindow
    );
  const allowWindowFollowUp =
    Boolean(nextGoodWindow) && !(input.horizon !== 'this_week' && isBareSingleDayWindow);
  if (allowWindowFollowUp) {
    if (isMember && subjectName) {
      answerSpecific.push(
        language === 'hi'
          ? {
              question: windowRunning
                ? `${nextGoodWindow} की खिड़की के दौरान ${subjectName} को कौन सा कदम पहले उठाना चाहिए?`
                : `${nextGoodWindow} की खिड़की से पहले ${subjectName} को क्या तैयारी करनी चाहिए?`,
              intent: 'follow_up',
            }
          : language === 'en'
            ? {
                question: windowRunning
                  ? `What should ${subjectName} focus on first during the ${nextGoodWindow} window?`
                  : `What should ${subjectName} prepare before the ${nextGoodWindow} window opens?`,
                intent: 'follow_up',
              }
            : {
                question: windowRunning
                  ? `${nextGoodWindow} ki active khidki mein ${subjectName} ko pehla step kya lena chahiye?`
                  : `${nextGoodWindow} ki khidki se pehle ${subjectName} ko kya taiyaari karni chahiye?`,
                intent: 'follow_up',
              }
      );
    } else if (isCouple) {
      answerSpecific.push(
        language === 'hi'
          ? {question: `${nextGoodWindow} में हम दोनों के लिए सबसे ज़रूरी बातचीत या निर्णय क्या होना चाहिए?`, intent: 'follow_up'}
          : language === 'en'
            ? {question: `What shared decision fits us best during ${nextGoodWindow}?`, intent: 'follow_up'}
            : {question: `${nextGoodWindow} mein hum dono ke liye sabse sahi shared decision kya rahega?`, intent: 'follow_up'}
      );
    } else {
      answerSpecific.push(
        language === 'hi'
          ? {
              question: windowRunning
                ? `${nextGoodWindow} के दौरान मुझे कौन सा एक कदम सबसे पहले उठाना चाहिए?`
                : `${nextGoodWindow} से पहले मुझे कौन सा एक कदम तैयार रखना चाहिए?`,
              intent: 'follow_up',
            }
          : language === 'en'
            ? {
                question: windowRunning
                  ? `What single step should I prioritise during ${nextGoodWindow}?`
                  : `What should I prepare ahead of the ${nextGoodWindow} window?`,
                intent: 'follow_up',
              }
            : {
                question: windowRunning
                  ? `${nextGoodWindow} ke daur mein mujhe sabse pehle kya karna chahiye?`
                  : `${nextGoodWindow} se pehle mujhe kya taiyaari karni chahiye?`,
                intent: 'follow_up',
              }
      );
    }
  }

  for (const item of answerSpecific) {
    if (parsed.length >= 4) break;
    if (!parsed.some((p) => p.question.toLowerCase() === item.question.toLowerCase())) {
      parsed.push({question: item.question, intent: item.intent, isFree: parsed.length === 0});
    }
  }

  const memberDefaultsByPillar: Record<PillarKey, Record<LanguageCode, Array<{question: string; intent: string}>>> = {
    dharma: {
      hinglish: [
        {question: `${subjectName} ke liye agle 7 din ka sabse clear pehla kadam kya hoga?`, intent: 'follow_up'},
        {question: `${subjectName} ke career ya business ke liye agla achha samay kab hai?`, intent: 'when_timing'},
        {question: `${subjectName} ko job mein growth milegi ya apna kaam zyada suit karega?`, intent: 'choice_between'},
        {question: `${subjectName} ki kundli ki sabse badi work strength kya hai?`, intent: 'self_nature'},
      ],
      en: [
        {question: `What is the clearest first move for ${subjectName} over the next 7 days?`, intent: 'follow_up'},
        {question: `When is ${subjectName}'s next strong window for career or business momentum?`, intent: 'when_timing'},
        {question: `Does ${subjectName}'s chart favour independent business or structured leadership?`, intent: 'choice_between'},
        {question: `What are ${subjectName}'s strongest work and earning strengths?`, intent: 'self_nature'},
      ],
      hi: [
        {question: `${subjectName} के लिए अगले 7 दिन का सबसे स्पष्ट पहला कदम क्या होगा?`, intent: 'follow_up'},
        {question: `${subjectName} के करियर या व्यवसाय का अगला अच्छा समय कब है?`, intent: 'when_timing'},
        {question: `${subjectName} के लिए नौकरी या अपना काम — क्या अधिक अनुकूल है?`, intent: 'choice_between'},
        {question: `${subjectName} की कुंडली की सबसे बड़ी कार्य शक्ति क्या है?`, intent: 'self_nature'},
      ],
    },
    kama: {
      hinglish: [
        {question: `${subjectName} ke liye rishte mein agla achha samay kab aayega?`, intent: 'when_timing'},
        {question: `${subjectName} ke liye parivaar aur rishte mein kis cheez ka dhyan rakhna chahiye?`, intent: 'follow_up'},
        {question: `${subjectName} ki compatibility aur partner dynamics kaise rahenge?`, intent: 'outlook'},
        {question: `${subjectName} ke liye agle 6 mahine mein kya bada shift ban raha hai?`, intent: 'outlook'},
      ],
      en: [
        {question: `When is ${subjectName}'s next supportive window for relationships and harmony?`, intent: 'when_timing'},
        {question: `What should ${subjectName} watch for first in close relationships?`, intent: 'follow_up'},
        {question: `How does ${subjectName}'s chart look for family peace over the next 6 months?`, intent: 'outlook'},
        {question: `What brings steadier clarity for ${subjectName} right now?`, intent: 'how_to_improve'},
      ],
      hi: [
        {question: `${subjectName} के लिए रिश्ते में अगला अच्छा समय कब आएगा?`, intent: 'when_timing'},
        {question: `${subjectName} को रिश्ते और परिवार में किस बात का ध्यान रखना चाहिए?`, intent: 'follow_up'},
        {question: `अगले 6 महीनों में ${subjectName} के पारिवारिक जीवन का रुझान कैसा रहेगा?`, intent: 'outlook'},
        {question: `${subjectName} के लिए स्पष्टता और संतुलन कैसे बढ़ेगा?`, intent: 'how_to_improve'},
      ],
    },
    artha: {
      hinglish: [
        {question: `${subjectName} ke liye savings aur cashflow ka agla achha samay kab hai?`, intent: 'when_timing'},
        {question: `${subjectName} ko abhi bada investment ya business kharch karna chahiye ya rukna chahiye?`, intent: 'should_i_action'},
        {question: `${subjectName} ke liye income badhane ka kaunsa direction best rahega?`, intent: 'career_direction'},
        {question: `Agle 3 mahine mein ${subjectName} ke paise aur stability kaisi rahegi?`, intent: 'outlook'},
      ],
      en: [
        {question: `When is ${subjectName}'s next supportive window for savings and cashflow?`, intent: 'when_timing'},
        {question: `Should ${subjectName} commit to a major expense now or wait for a clearer stretch?`, intent: 'should_i_action'},
        {question: `Which income direction suits ${subjectName}'s chart best?`, intent: 'career_direction'},
        {question: `How does ${subjectName}'s financial stability look over the next 3 months?`, intent: 'outlook'},
      ],
      hi: [
        {question: `${subjectName} के लिए बचत और आर्थिक स्थिरता का अगला अच्छा समय कब है?`, intent: 'when_timing'},
        {question: `क्या ${subjectName} को अभी बड़ा निवेश करना चाहिए या इंतज़ार करना चाहिए?`, intent: 'should_i_action'},
        {question: `${subjectName} के लिए आय बढ़ाने की सबसे सही दिशा कौन सी है?`, intent: 'career_direction'},
        {question: `अगले 3 महीनों में ${subjectName} की आर्थिक स्थिति कैसी रहेगी?`, intent: 'outlook'},
      ],
    },
    moksha: {
      hinglish: [
        {question: `${subjectName} ke liye agla halka aur clear daur kab shuru hoga?`, intent: 'when_timing'},
        {question: `Is mahine ${subjectName} ka sabse bada focus kis ek area par hona chahiye?`, intent: 'outlook'},
        {question: `${subjectName} ki kundli ki sabse badi strength kya hai?`, intent: 'self_nature'},
        {question: `${subjectName} ke liye is hafte ka sabse simple step kya rahega?`, intent: 'follow_up'},
      ],
      en: [
        {question: `When does ${subjectName}'s next lighter, steadier phase begin?`, intent: 'when_timing'},
        {question: `Which single life area deserves ${subjectName}'s focus this month?`, intent: 'outlook'},
        {question: `What are the core strengths shown in ${subjectName}'s chart?`, intent: 'self_nature'},
        {question: `What simple move helps ${subjectName} stay grounded this week?`, intent: 'follow_up'},
      ],
      hi: [
        {question: `${subjectName} के लिए अगला हल्का और स्पष्ट दौर कब शुरू होगा?`, intent: 'when_timing'},
        {question: `इस महीने ${subjectName} को किस एक क्षेत्र पर सबसे ज़्यादा ध्यान देना चाहिए?`, intent: 'outlook'},
        {question: `${subjectName} की कुंडली की सबसे बड़ी ताकत क्या है?`, intent: 'self_nature'},
        {question: `इस सप्ताह ${subjectName} के लिए सबसे सरल कदम क्या होगा?`, intent: 'follow_up'},
      ],
    },
    swasthya: {
      hinglish: [
        {question: `Agle 3 mahine mein ${subjectName} ki energy aur focus kaisi rahegi?`, intent: 'outlook'},
        {question: `${subjectName} ke routine reset karne ka agla calm stretch kab hai?`, intent: 'when_timing'},
        {question: `${subjectName} ke liye work aur rest ka balance kaise behtar rahega?`, intent: 'how_to_improve'},
        {question: `Is hafte ${subjectName} ko kis cheez mein pace slow rakhni chahiye?`, intent: 'follow_up'},
      ],
      en: [
        {question: `How does ${subjectName}'s energy and focus look over the next 3 months?`, intent: 'outlook'},
        {question: `When is ${subjectName}'s next calmer stretch for resetting daily routine?`, intent: 'when_timing'},
        {question: `How can ${subjectName} protect balance between work and rest?`, intent: 'how_to_improve'},
        {question: `Where should ${subjectName} keep a lighter pace this week?`, intent: 'follow_up'},
      ],
      hi: [
        {question: `अगले 3 महीनों में ${subjectName} की ऊर्जा और एकाग्रता कैसी रहेगी?`, intent: 'outlook'},
        {question: `${subjectName} की दिनचर्या संतुलित करने का अगला शांत समय कब है?`, intent: 'when_timing'},
        {question: `${subjectName} के लिए काम और आराम का संतुलन कैसे बेहतर रहेगा?`, intent: 'how_to_improve'},
        {question: `इस सप्ताह ${subjectName} को किस विषय में गति धीमी रखनी चाहिए?`, intent: 'follow_up'},
      ],
    },
  };

  const defaultsByPillar: Record<PillarKey, Record<LanguageCode, Array<{question: string; intent: string}>>> = {
    dharma: {
      hinglish: [
        {question: 'Isi jawaab mein mere liye sabse pehla 7-day step kya hoga?', intent: 'follow_up'},
        {question: 'Is hafte work conversation ke liye kaunsa din sabse clear hai?', intent: 'when_timing'},
        {question: 'Kya mujhe abhi current role mein growth milegi ya switch better rahega?', intent: 'choice_between'},
        {question: 'Mere career mein rukaawat kis wajah se aa rahi hai?', intent: 'why_situation'},
      ],
      en: [
        {question: 'Go deeper on this answer: what is my clearest move in the next 7 days?', intent: 'follow_up'},
        {question: 'Which day this week is strongest for an important work conversation?', intent: 'when_timing'},
        {question: 'Should I negotiate growth in my current role or prepare a switch?', intent: 'choice_between'},
        {question: 'What is holding back momentum in my career right now?', intent: 'why_situation'},
      ],
      hi: [
        {question: 'इसी जवाब को और गहराई से समझें: अगले 7 दिन में पहला ठोस कदम क्या हो?', intent: 'follow_up'},
        {question: 'इस सप्ताह काम की अहम बातचीत के लिए कौन सा दिन सबसे स्पष्ट है?', intent: 'when_timing'},
        {question: 'क्या मुझे वर्तमान भूमिका में आगे बढ़ना चाहिए या बदलाव की तैयारी करनी चाहिए?', intent: 'choice_between'},
        {question: 'मेरे करियर में अभी गति क्यों धीमी लग रही है?', intent: 'why_situation'},
      ],
    },
    kama: {
      hinglish: [
        {question: 'Isi jawaab par thoda aur batayein: mujhe kis cheez ka dhyan rakhna chahiye?', intent: 'follow_up'},
        {question: 'Shaadi ya commitment ke liye agla achha samay kab aayega?', intent: 'when_timing'},
        {question: 'Love marriage ya arranged marriage — meri kundli kya dikhati hai?', intent: 'choice_between'},
        {question: 'Rishte mein clarity aur trust kaise strong karein?', intent: 'how_to_improve'},
      ],
      en: [
        {question: 'Go deeper on this answer: what signal should I watch for first?', intent: 'follow_up'},
        {question: 'When is my next supportive window for marriage or commitment?', intent: 'when_timing'},
        {question: 'Does my chart lean more toward love or arranged marriage?', intent: 'choice_between'},
        {question: 'How can I bring calmer clarity into my relationship right now?', intent: 'how_to_improve'},
      ],
      hi: [
        {question: 'इसी जवाब को थोड़ा और समझें: मुझे सबसे पहले किस संकेत पर ध्यान देना चाहिए?', intent: 'follow_up'},
        {question: 'शादी या रिश्ते में प्रतिबद्धता का अगला अच्छा समय कब है?', intent: 'when_timing'},
        {question: 'मेरी कुंडली लव मैरिज या अरेंज्ड मैरिज में किसे अधिक सहयोग देती है?', intent: 'choice_between'},
        {question: 'रिश्ते में विश्वास और स्पष्टता कैसे बढ़ाऊँ?', intent: 'how_to_improve'},
      ],
    },
    artha: {
      hinglish: [
        {question: 'Isi jawaab par aur detail dein: agle mahine paise kaise plan karun?', intent: 'follow_up'},
        {question: 'Savings aur cashflow stable hone ka achha samay kab hai?', intent: 'when_timing'},
        {question: 'Kya abhi bada kharch ya property decision lena sahi hoga?', intent: 'should_i_action'},
        {question: 'Income badhane ke liye kaunsa direction mere chart ko suit karta hai?', intent: 'career_direction'},
      ],
      en: [
        {question: 'Go deeper on this answer: how should I pace my money decisions this month?', intent: 'follow_up'},
        {question: 'When is my next supportive window for steadier savings and cashflow?', intent: 'when_timing'},
        {question: 'Should I commit to a major purchase or wait for a clearer stretch?', intent: 'should_i_action'},
        {question: 'Which income stream or business model suits my chart best?', intent: 'career_direction'},
      ],
      hi: [
        {question: 'इसी जवाब पर और विस्तार दें: अगले महीने पैसों की योजना कैसे बनाऊँ?', intent: 'follow_up'},
        {question: 'बचत और आर्थिक स्थिरता का अगला अच्छा समय कब है?', intent: 'when_timing'},
        {question: 'क्या अभी बड़ा खर्च या प्रॉपर्टी का फैसला लेना ठीक रहेगा?', intent: 'should_i_action'},
        {question: 'आय बढ़ाने के लिए कौन सी दिशा मेरी कुंडली के अनुकूल है?', intent: 'career_direction'},
      ],
    },
    moksha: {
      hinglish: [
        {question: 'Isi jawaab ko aur samjhayein: is hafte mann ko shaant kaise rakhein?', intent: 'follow_up'},
        {question: 'Mere liye agla halka aur clear daur kab shuru hoga?', intent: 'when_timing'},
        {question: 'Is mahine mera sabse bada focus kis ek area par hona chahiye?', intent: 'outlook'},
        {question: 'Mere chart ki sabse badi strength kya hai?', intent: 'self_nature'},
      ],
      en: [
        {question: 'Go deeper on this answer: what should I pause this week to regain clarity?', intent: 'follow_up'},
        {question: 'When does my next lighter, steadier phase begin?', intent: 'when_timing'},
        {question: 'Which single life area deserves my focus this month?', intent: 'outlook'},
        {question: 'What are the core strengths shown in my birth chart?', intent: 'self_nature'},
      ],
      hi: [
        {question: 'इसी जवाब को और समझाएँ: इस सप्ताह मन को शांत रखने के लिए क्या करूँ?', intent: 'follow_up'},
        {question: 'मेरे लिए अगला हल्का और स्पष्ट दौर कब शुरू होगा?', intent: 'when_timing'},
        {question: 'इस महीने मुझे किस एक क्षेत्र पर सबसे ज़्यादा ध्यान देना चाहिए?', intent: 'outlook'},
        {question: 'मेरी कुंडली की सबसे बड़ी ताकत क्या है?', intent: 'self_nature'},
      ],
    },
    swasthya: {
      hinglish: [
        {question: 'Isi jawaab par thoda aur batayein: daily routine kaise steady rakhein?', intent: 'follow_up'},
        {question: 'Meri energy aur focus agle 3 mahine mein kaisi rahegi?', intent: 'outlook'},
        {question: 'Stress kam karne ke liye mera best time of day kya hai?', intent: 'when_timing'},
        {question: 'Work aur personal life ka balance kaise sudharein?', intent: 'how_to_improve'},
      ],
      en: [
        {question: 'Go deeper on this answer: how can I steady my daily energy this week?', intent: 'follow_up'},
        {question: 'How does my energy and focus look over the next 3 months?', intent: 'outlook'},
        {question: 'When is my next calmer stretch for resetting my routine?', intent: 'when_timing'},
        {question: 'How can I protect my balance between work and rest?', intent: 'how_to_improve'},
      ],
      hi: [
        {question: 'इसी जवाब पर थोड़ा और बताएँ: इस सप्ताह दिनचर्या कैसे स्थिर रखूँ?', intent: 'follow_up'},
        {question: 'अगले 3 महीनों में मेरी ऊर्जा और एकाग्रता कैसी रहेगी?', intent: 'outlook'},
        {question: 'तनाव कम करने और रूटीन सुधारने का अच्छा समय कब है?', intent: 'when_timing'},
        {question: 'काम और आराम के बीच संतुलन कैसे बेहतर करूँ?', intent: 'how_to_improve'},
      ],
    },
  };

  const activeDefaults = isMember && subjectName ? memberDefaultsByPillar : defaultsByPillar;
  const fallbackPool = activeDefaults[pillar]?.[language] ?? activeDefaults.dharma.hinglish;
  if (methodRoute.method === 'choice_between' && parsed.length === 0) {
    const q0 =
      language === 'hi'
        ? 'इन दोनों विकल्पों में पहले कदम के लिए सबसे सुरक्षित शुरुआत क्या होगी?'
        : language === 'en'
          ? 'Go deeper: what is the safest first step to test the preferred path?'
          : 'Isi jawaab par aage: preferred option test karne ka sabse safe pehla step kya hoga?';
    parsed.push({question: q0, intent: 'follow_up', isFree: true});
  }

  for (const item of fallbackPool) {
    if (parsed.length >= 4) break;
    if (!parsed.some((p) => p.question.toLowerCase() === item.question.toLowerCase())) {
      parsed.push({question: item.question, intent: item.intent, isFree: parsed.length === 0});
    }
  }

  return parsed.slice(0, 4).map((item, idx) => ({
    ...item,
    question: fixAlreadyRunningBeforePhrase(item.question, todayIst, language),
    isFree: idx === 0,
  }));
}

function buildLockedTeaser(
  input: BuildElaborateBundleInput,
  primaryWindowLabel: string
): AskLockedTeaserUi {
  const {pillar, chart, language} = input;
  const rawGoodWindow = stripTildeBeforeDates(primaryWindowLabel || '');
  const nextWindow =
    rawGoodWindow ||
    (language === 'hi' ? 'अगले 90 दिन' : language === 'hinglish' ? 'agle 90 din' : 'the next 90 days');
  const maha =
    chart?.dasha?.currentMahadasha?.lord ??
    (language === 'hi' ? 'वर्तमान' : language === 'hinglish' ? 'aapki active' : 'your active');
  const targetArea =
    pillar === 'dharma'
      ? language === 'hi'
        ? 'रिश्ते और पैसा'
        : language === 'hinglish'
          ? 'Rishte aur Paisa'
          : 'Relationships & Money'
      : language === 'hi'
        ? 'करियर और पैसा'
        : language === 'hinglish'
          ? 'Career aur Paisa'
          : 'Career & Money';

  if (language === 'hi') {
    return {
      areaLabel: targetArea,
      headline: `${maha} दशा में आपकी अगली बड़ी खिड़की (${nextWindow})`,
      blurredPreview: `आपकी कुंडली के अनुसार ${nextWindow} के आसपास ${targetArea} में एक अहम मोड़ बन रहा है — सही तारीख़ और कदम जानने के लिए खोलें।`,
      ctaLabel: '3 सवाल ₹199',
    };
  }
  if (language === 'en') {
    return {
      areaLabel: targetArea,
      headline: `Your next turning point in ${targetArea} (${nextWindow})`,
      blurredPreview: `Under your ${maha} period, your chart highlights a key shift around ${nextWindow} where timing your next move unlocks clear momentum.`,
      ctaLabel: '3 questions ₹199',
    };
  }
  return {
    areaLabel: targetArea,
    headline: `${maha} dasha mein ${targetArea} ka agla bada samay (${nextWindow})`,
    blurredPreview: `Aapki kundli mein ${nextWindow} ke aas-paas ${targetArea} ka ek zaroori mod ban raha hai — sahi din aur agla kadam jaanne ke liye unlock karein.`,
    ctaLabel: '3 sawaal ₹199',
  };
}

function appendUnknownTimeSuggestion(chartReading: string, language: LanguageCode): string {
  const alreadySuggests =
    /birth\s+time|janam\s+(?:ka\s+)?samay|जन्म\s*(?:का\s*)?समय/i.test(chartReading);
  if (alreadySuggests) return chartReading;
  const note =
    language === 'hi'
      ? 'घर-स्तरीय (हाउस) सटीकता के लिए बाद में जन्म समय जोड़ सकते हैं।'
      : language === 'en'
        ? 'Add birth time whenever available for house-level precision.'
        : 'House-level detail ke liye jab available ho, janam ka samay add kar sakte hain.';
  return `${chartReading.trim()} ${note}`.trim();
}

/**
 * Composes the 6-section elaborate Divyantar v2 answer strictly from Gemini's structured JSON,
 * engine-computed chart facts, and the unified Home/Reports timing strip (no external stats).
 */
export function buildElaborateAskBundle(input: BuildElaborateBundleInput): ElaborateAskBundle {
  const {
    language,
    chart,
    timeUnknown,
    dailyPayload,
    twelveMonthTiming,
    routedPayload,
    empathyLine,
    timingAnswer,
    practicalStep,
    rawGemini,
    todayIst,
    horizon = 'default',
  } = input;

  const isDosha = input.methodRoute.method === 'dosha_check';
  const sanitizeOutputProse = (text: string): string => {
    let out = stripTildeBeforeDates(text);
    out = stripExternalStatsAndCitations(out);
    out = fixAlreadyRunningBeforePhrase(out, todayIst, language);
    if (timeUnknown) {
      out = stripUnknownTimeHouseMentions(out, language);
    }
    return out;
  };

  const safeGeminiText = (val: unknown, maxLen: number): string => {
    const cleaned = cleanText(val, maxLen);
    if (!cleaned) return '';
    if (isDosha && findDoshaFearLanguage(cleaned)) return '';
    return sanitizeOutputProse(cleaned);
  };

  // Build unified horizon-aware timeline first so every section shares ONE timing truth
  const colorTimeline = buildColorTimeline(input);
  const primaryWindowLabel = resolvePrimaryUpcomingWindow(input, colorTimeline);

  // Section 1: Seedha jawaab — complete 1-2 sentence standalone verdict (never truncated mid-sentence)
  const compactLead = buildCompactDirectAnswer(
    sanitizeOutputProse(empathyLine),
    sanitizeOutputProse(timingAnswer),
    primaryWindowLabel
  );
  const directAnswer = compactLead.directAnswer;

  // Section 2: Aapki kundli kya keh rahi hai
  const maha = chart?.dasha?.currentMahadasha?.lord;
  const antar = chart?.dasha?.currentAntardasha?.lord;
  const antarEnd = chart?.dasha?.currentAntardasha?.endDate;
  const antarEndPlain = formatPlainMonthYear(antarEnd);
  const moonPos = getPlanetPosition(chart, 'Moon');
  const moonSign = moonPos?.sign;
  const moonNak = chart?.moonNakshatra?.name ?? moonPos?.nakshatra?.name;
  const ascSign = !timeUnknown ? chart?.ascendant?.sign : null;
  const jupiter = getPlanetPosition(chart, 'Jupiter');
  const saturn = getPlanetPosition(chart, 'Saturn');

  const fallbackChartReading = (() => {
    const dashaText =
      maha && antar
        ? `${maha}–${antar} dasha${
            antarEndPlain && !timeUnknown
              ? language === 'hi'
                ? ` (${antarEndPlain} तक)`
                : language === 'hinglish'
                  ? ` (${antarEndPlain} tak)`
                  : ` (until ${antarEndPlain})`
              : ''
          }`
        : twelveMonthTiming.currentLifePeriod
          ? `${twelveMonthTiming.currentLifePeriod.lord} period`
          : 'your active planetary period';
    const anchorText = [
      ascSign ? `${ascSign} lagna` : null,
      moonSign ? `${moonSign} Moon sign` : null,
      moonNak ? `${moonNak} nakshatra` : null,
    ]
      .filter(Boolean)
      .join(', ');
    const planetText = [
      jupiter
        ? `Jupiter (Guru) in ${jupiter.sign}${!timeUnknown && jupiter.house ? ` (${jupiter.house}th house)` : ''}`
        : null,
      saturn
        ? `Saturn (Shani) in ${saturn.sign}${!timeUnknown && saturn.house ? ` (${saturn.house}th house)` : ''}`
        : null,
    ]
      .filter(Boolean)
      .join(' and ');
    const whyDetail = timeUnknown
      ? stripUnknownTimeHouseMentions(stripTildeBeforeDates(routedPayload?.plainWhyDetail || ''), language)
      : stripTildeBeforeDates(routedPayload?.plainWhyDetail || '');

    if (language === 'hi') {
      const areaUnit = timeUnknown ? 'क्षेत्र' : 'भाव';
      return `आपकी कुंडली (${anchorText || 'जन्म विवरण'}) में अभी ${dashaText} चल रही है। ${planetText ? `${planetText} आपके ${twelveMonthTiming.areaName} ${areaUnit} को प्रभावित कर रहे हैं।` : ''} ${whyDetail ? `${whyDetail} ` : ''}इसका सरल अर्थ है कि सही तैयारी और सही समय पर लिया कदम टिकाऊ परिणाम देगा।`.trim();
    }
    if (language === 'en') {
      return `Your chart (${anchorText || 'birth profile'}) is in ${dashaText}. ${planetText ? `${planetText} directly shapes your ${twelveMonthTiming.areaName} themes right now.` : ''} ${whyDetail ? `${whyDetail} ` : ''}In plain terms, structured timing beats rushed moves here.`.trim();
    }
    return `Aapki kundli (${anchorText || 'birth details'}) mein abhi ${dashaText} chal rahi hai. ${planetText ? `${planetText} aapke ${twelveMonthTiming.areaName} decisions par seedha asar daal raha hai.` : ''} ${whyDetail ? `${whyDetail} ` : ''}Aasaan shabdon mein yeh daur taiyaari aur sahi timing ko reward karta hai.`.trim();
  })();

  let chartReading = sanitizeOutputProse(
    safeGeminiText(rawGemini?.chartReading, 720) || fallbackChartReading
  );
  if (timeUnknown) {
    chartReading = appendUnknownTimeSuggestion(chartReading, language);
  }

  // Section 3: Samay kyun
  const fallbackWhyTiming = (() => {
    const windowSummary = colorTimeline
      .map((w) => `${w.windowLabel} (${w.statusLabel}): ${w.why}`)
      .join(' ');
    const leadOverflow = compactLead.overflow ? `${compactLead.overflow} ` : '';
    if (language === 'hi') {
      return `${leadOverflow}${windowSummary} दशा और गोचर के बदलाव इन तारीख़ों को तय करते हैं, इसलिए अच्छे समय में मुख्य कदम रखें।`.trim();
    }
    if (language === 'en') {
      return `${leadOverflow}${windowSummary} Your active dasha and transits mark when momentum opens versus when preparation protects you.`.trim();
    }
    return `${leadOverflow}${windowSummary} Active dasha aur transits in dates ko mark karte hain — achhe samay mein main step lein aur taiyaari mein neev pakki karein.`.trim();
  })();

  const rawWhyTiming = safeGeminiText(rawGemini?.whyTiming, 680);
  const whyTiming = sanitizeOutputProse(
    rawWhyTiming
      ? compactLead.overflow && !rawWhyTiming.includes(compactLead.overflow.slice(0, 24))
        ? `${rawWhyTiming} ${compactLead.overflow}`.slice(0, 740)
        : rawWhyTiming
      : fallbackWhyTiming
  );

  // Section 4: Aapke liye iska matlab
  const carefulWindowLabel =
    colorTimeline.find((w) => w.status === 'careful')?.windowLabel ||
    twelveMonthTiming.carefulWindows[0]?.dateRange;
  const fallbackWhatItMeans = (() => {
    if (language === 'hi') {
      return `आपके लिए इसका मतलब है कि ${primaryWindowLabel} में सही क्रम से बढ़ने पर स्पष्ट बढ़त मिलेगी; जोखिम तभी है जब आप दबाव में जल्दबाज़ी करें${carefulWindowLabel ? ` (खासकर ${carefulWindowLabel} में)` : ''}।`;
    }
    if (language === 'en') {
      return `For your situation, sequencing matters most: upside peaks around ${primaryWindowLabel}, while the main risk is acting out of urgency${carefulWindowLabel ? `, especially around ${carefulWindowLabel}` : ''}.`;
    }
    return `Aapke liye iska matlab hai ki ${primaryWindowLabel} mein sahi sequence se clear traction milegi; risk tab hai jab aap pressure mein bina backup ke call lein${carefulWindowLabel ? ` (khaaskar ${carefulWindowLabel} mein)` : ''}.`;
  })();

  const whatItMeansForYou = sanitizeOutputProse(
    safeGeminiText(rawGemini?.whatItMeansForYou, 680) || fallbackWhatItMeans
  );

  // Section 5: Kya karein, aur kyun (2–3 concrete numbered steps — NO outside statistics/citations)
  const rawSteps: AskElaborateStep[] = [];
  if (Array.isArray(rawGemini?.whatToDoSteps)) {
    for (const s of rawGemini.whatToDoSteps) {
      if (s && typeof s === 'object') {
        const obj = s as Record<string, unknown>;
        const step = safeGeminiText(obj.step, 240);
        const why = safeGeminiText(obj.why, 280);
        if (step && why) rawSteps.push({step, why});
      }
      if (rawSteps.length >= 3) break;
    }
  }

  const step1WindowRef =
    horizon === 'this_week' && input.bestDaySlot
      ? stripTildeBeforeDates(input.bestDaySlot)
      : primaryWindowLabel;

  const stepsOut: AskElaborateStep[] = [];
  if (practicalStep) {
    const cleanStep1 = sanitizeOutputProse(practicalStep);
    const step1Why =
      language === 'hi'
        ? `यह पहला कदम आपके मुख्य समय (${step1WindowRef}) के साथ सीधे मेल खाता है।`
        : language === 'hinglish'
          ? `Yeh step aapke key window (${step1WindowRef}) ke saath seedha align hota hai.`
          : `This concrete move aligns directly with your key window (${step1WindowRef}).`;
    stepsOut.push({step: cleanStep1, why: sanitizeOutputProse(step1Why)});
  }

  for (const s of rawSteps) {
    if (stepsOut.length >= 3) break;
    if (!stepsOut.some((existing) => existing.step.toLowerCase() === s.step.toLowerCase())) {
      stepsOut.push(s);
    }
  }

  const goodWin = primaryWindowLabel;
  const goodWinRunning = isWindowAlreadyRunning(goodWin, todayIst);
  const isHealthFallbackTopic =
    input.pillar === 'swasthya' ||
    /\b(?:health|tired|fatigue|energy|sleep|headache|wellness|stamina|recovery|sehat|thakaan|neend|kamzori|bimari)\b|सेहत|स्वास्थ्य|थकान|नींद/i.test(
      `${input.area} ${input.question}`
    );

  const fallbackExtraSteps: AskElaborateStep[] = isHealthFallbackTopic
    ? language === 'hi'
      ? [
          {
            step: 'इस सप्ताह सोने-जागने का समय तय करें और हल्की दैनिक सैर या स्ट्रेचिंग शुरू करें।',
            why: 'नियमित नींद और हल्की सक्रियता ऊर्जा की लय को सबसे जल्दी स्थिर करती है।',
          },
          {
            step: 'लगातार थकान या कमज़ोरी बनी रहने पर योग्य डॉक्टर से सामान्य जांच और परामर्श लें।',
            why: 'समय पर चिकित्सीय जांच से वास्तविक कारण स्पष्ट होता है और अनावश्यक चिंता घटती है।',
          },
          {
            step: 'अगले दो सप्ताह नींद, पानी और शाम के स्क्रीन समय पर सरल ध्यान रखें।',
            why: 'रोज़ के छोटे बदलाव थकावट के पैटर्न को जल्दी पकड़ने में मदद करते हैं।',
          },
        ]
      : language === 'en'
        ? [
            {
              step: 'Set a consistent bedtime and light daily movement routine this week.',
              why: 'Regular sleep and gentle activity steady daytime energy faster than pushing harder.',
            },
            {
              step: 'Schedule a routine checkup with a qualified doctor if tiredness or low energy persists.',
              why: 'Checking basic health markers gives clear facts alongside chart timing.',
            },
            {
              step: 'Keep evening schedules lighter and track hydration, meals, and sleep for two weeks.',
              why: 'Tracking simple daily habits reveals what restores stamina quickest.',
            },
          ]
        : [
            {
              step: 'Is hafte sone-jaagne ka fixed time set karein aur roz halka walk ya stretching shuru karein.',
              why: 'Regular neend aur halka movement energy aur stamina ko sabse jaldi steady karta hai.',
            },
            {
              step: 'Agar thakaan ya kamzori bani rahe toh qualified doctor se routine checkup aur blood markers check karwayein.',
              why: 'Medical checkup se asli wajah saaf hoti hai aur sahi care jaldi shuru ho pati hai.',
            },
            {
              step: 'Agle 2 hafton tak shaam ka screen load kam rakhein aur neend, paani aur meals ka simple dhyan rakhein.',
              why: 'Chhoti daily habits track karne se pata chalta hai ki energy kab sabse zyada improve hoti hai.',
            },
          ]
    : language === 'hi'
      ? [
          {
            step: goodWinRunning
              ? `${goodWin} के दौरान अपनी प्राथमिकताएँ और शर्तें एक पन्ने पर स्पष्ट रखें।`
              : `${goodWin} से पहले अपनी प्राथमिकताएँ और शर्तें एक पन्ने पर लिख लें।`,
            why: 'स्पष्ट तैयारी से बातचीत सीधी और असरदार रहती है।',
          },
          {
            step: 'इस सप्ताह अपने विकल्पों के ठोस तथ्य और समयसीमा शांति से तुलना करें।',
            why: 'स्पष्ट तथ्यों से अगला कदम जल्दबाज़ी के बिना तय होता है।',
          },
        ]
      : language === 'en'
        ? [
            {
              step: goodWinRunning
                ? `Write down your key priorities and timeline to use during ${goodWin}.`
                : `Write down your key priorities and timeline ahead of ${goodWin}.`,
              why: 'Clear criteria keep conversations sharp inside your supportive window.',
            },
            {
              step: 'Compare concrete facts and expectations in writing this week before committing.',
              why: 'Grounded comparison pairs your chart timing with practical clarity.',
            },
          ]
        : [
            {
              step: goodWinRunning
                ? `${goodWin} ke daur mein apni main priorities aur backup plan likh kar clear rakhein.`
                : `${goodWin} se pehle apni main priorities aur backup plan likh kar clear rakhein.`,
              why: 'Clarity ready hone se baatcheet aur decision dono zyada strong rehte hain.',
            },
            {
              step: 'Is hafte apne top options ke facts aur timeline ek sheet par calmly compare karein.',
              why: 'Chart timing ke saath written clarity decision ko safe banati hai.',
            },
          ];

  for (const fb of fallbackExtraSteps) {
    if (stepsOut.length >= 3) break;
    stepsOut.push({
      step: sanitizeOutputProse(fb.step),
      why: sanitizeOutputProse(fb.why),
    });
  }

  // Section 6: Dhyan rakhein
  const fallbackWatchOut = (() => {
    if (language === 'hi') {
      return `${carefulWindowLabel ? `${carefulWindowLabel} के दौर में ` : ''}जल्दबाज़ी में बड़ा वादा या भावनात्मक फ़ैसला टालें — बड़े कदम से पहले 24 घंटे का ठहराव रखें।`;
    }
    if (language === 'en') {
      return `Avoid rushing into irreversible commitments or heated debates${carefulWindowLabel ? ` — especially during ${carefulWindowLabel}` : ''}. Take a calm 24-hour pause before big calls.`;
    }
    return `${carefulWindowLabel ? `${carefulWindowLabel} mein ` : ''}impulsive commitments ya heated arguments avoid karein — kisi bhi bade step se pehle 24 ghante ka calm pause lein.`;
  })();

  const watchOutFor = sanitizeOutputProse(
    safeGeminiText(rawGemini?.watchOutFor, 480) || fallbackWatchOut
  );

  return {
    chartStripSummary: buildChartStripSummary(chart, timeUnknown, language),
    elaborateSections: {
      directAnswer,
      chartReading,
      whyTiming,
      whatItMeansForYou,
      whatToDoSteps: stepsOut.slice(0, 3),
      watchOutFor,
    },
    kundliAadhar: buildKundliAadhar(input, primaryWindowLabel),
    colorTimeline,
    balanceScale: buildBalanceScale(input, primaryWindowLabel),
    followUpItems: buildFollowUpItems(input, primaryWindowLabel),
    lockedTeaser: buildLockedTeaser(input, primaryWindowLabel),
  };
}
