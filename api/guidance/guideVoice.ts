import {GoogleGenAI} from '@google/genai';
import type {ChartFact} from '../../src/types/chart.ts';
import type {ContentBundle, GuideExampleRow, IntakeQuestionRow} from '../../src/types/content.ts';
import type {AskAnswerParts} from '../../src/types/dailyAsk.ts';
import type {LanguageCode, SituationKey} from '../../src/types/divtara.ts';
import type {PackPlanContent} from '../../src/types/pack.ts';
import {buildChartInBrief} from '../../src/lib/chartInBrief.ts';
import {getGuideVoiceRows, selectRelevantGuideExamples} from '../content/store.ts';
import {estimateTokensFromText} from '../ai/costControl.ts';
import {
  DEFAULT_CLAUDE_FAST_MODEL,
  DEFAULT_CLAUDE_MODEL,
  DEFAULT_GEMINI_FAST_MODEL,
  DEFAULT_GEMINI_MODEL,
  buildGeminiGenerationConfig,
  extractAiErrorStatus,
  extractGeminiResponseText,
  getClaudeFastModel,
  getClaudeModel,
  getGeminiFallbackModel,
  getGeminiFastModel,
  getGeminiModel,
  logAiModelUnavailableAlert,
} from '../ai/config.ts';
import {
  MULTILINGUAL_BANNED_GENERIC_PATTERN,
  buildLanguageInstructionBlock,
  localizeDateRangeString,
  localizePlanetNameServer,
  localizeSignNameServer,
  normalizeLanguage,
} from './language.ts';

export const GUIDE_AUTHOR = {
  name: 'Divyantar Guide',
  initials: 'DG',
  role: 'Divyantar Guide',
} as const;

export const CLAUDE_WRITER_MODEL = DEFAULT_CLAUDE_MODEL;
export const CLAUDE_FAST_WRITER_MODEL = DEFAULT_CLAUDE_FAST_MODEL;
export const GEMINI_ASTRO_MODEL = DEFAULT_GEMINI_MODEL;
export const GEMINI_FALLBACK_MODEL = DEFAULT_GEMINI_FAST_MODEL;

/**
 * Generic self-help clichés banned from every Divyantar plan, Ask answer, and daily action
 * across English, Hinglish, and Hindi.
 */
export const BANNED_GENERIC_PHRASES_PATTERN = MULTILINGUAL_BANNED_GENERIC_PATTERN;

const BANNED_GENERIC_PHRASES_GLOBAL = new RegExp(
  BANNED_GENERIC_PHRASES_PATTERN.source,
  'gi'
);

export function findBannedGenericPhrases(text: string): string[] {
  if (!text) return [];
  const matches: string[] = [];
  BANNED_GENERIC_PHRASES_GLOBAL.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = BANNED_GENERIC_PHRASES_GLOBAL.exec(text)) !== null) {
    matches.push(m[0]);
  }
  return Array.from(new Set(matches));
}

const CONCRETE_VERB_RE =
  /(\b(?:email|mail|message|call|text|ask|write|list|calculate|compare|check|book|schedule|block|send|share|pull|audit|draft|confirm|negotiate|review|put|sit|tell|meet|open|set|read|propose|speak|reply|request|verify|track|map|prepare|document|cut|split|model|price|apply|bhejo|bhejein|bhejiye|pucho|poochho|poochhein|poocho|likho|likhein|likhiye|baat\s+kar|baat\s+karein|baat\s+kijiye|karo|karein|kijiye|dekho|dekhein|dekhie|nikalo|nikalein|banao|banayein|rakho|rakhein|taya?\s+kar|fix\s+kar|note\s+kar|milkar|baithkar)\b|भेजें|भेजिए|पूछें|पूछिए|लिखें|लिखिए|बात\s*करें|तुलना\s*करें|जांचें|जाँचें|बुक\s*करें|तय\s*करें|बनाएं|बनाएँ|मिलाएं|चेक\s*करें|कॉल\s*करें|ईमेल|संदेश|मैसेज|पूछकर)/i;

const CONCRETE_ANCHOR_RE =
  /("[^"]{6,}"|'[^']{6,}'|₹\s?\d|\d+\s?(?:min|mins|minutes|hour|hours|hr|hrs|day|days|week|weeks|month|months|year|years|%|lakh|lakhs|cr|k|pm|am|st|nd|rd|th|din|hafte|mahine|saal|ghante|baje|दिन|सप्ताह|हफ्ते|महीने|साल|घंटे|मिनट|बजे|लाख|हज़ार)|\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tomorrow|tonight|this week|this weekend|aaj|kal|parson|is hafte|is weekend|by [a-z]+|before [a-z]+)\b|(?:आज|कल|परसों|सोमवार|मंगलवार|बुधवार|गुरुवार|शुक्रवार|शनिवार|रविवार|इस\s*सप्ताह|इस\s*हफ्ते)|\b(?:manager|recruiter|hr|partner|spouse|parents?|mother|father|mom|dad|sibling|brother|sister|friend|mentor|colleague|alumni|lawyer|bank|sales|client|founder|vp|lead|boss|ex-employee|teammate|doctor|counsellor|advisor|broker|landlord|gharwale|parivar|dost|pati|patni|bhai|behen|mummy|papa)\b|(?:मैनेजर|रिक्रूटर|पार्टनर|जीवनसाथी|माता-पिता|परिवार|दोस्त|बॉस|सहकर्मी|मेंटर)|\b(?:offer letter|offer|ctc|fixed|variable|notice period|buyout|emi|budget|sheet|table|column|clause|calendar|resume|cv|marksheet|rera|loan|fd|sip|deposit|lease|script|email|linkedin|whatsapp|account|runway|salary|pay|rent|flight|visa|in-hand|savings|kharcha|bajat)\b|(?:सैलरी|वेतन|ऑफ़र|बजट|शीट|सूची|कैलेंडर|ईएमआई|बचत|किराया|कागज़|नोटिस))/i;

const VAGUE_PLATITUDE_RE =
  /^(?:be\s+patient|stay\s+calm|keep\s+going|focus\s+on\s+yourself|take\s+it\s+easy|reflect\s+on\s+your\s+feelings|think\s+positively|let\s+go\s+of\s+worry|stay\s+open\s+to\s+change|positive\s+raho|shant\s+raho|sabr\s+rakho|धैर्य\s*रखें|शांत\s*रहें|सकारात्मक\s*रहें)\.?$/i;

/**
 * Checks whether a weekly action step is concrete (includes a real action verb plus
 * a specific script line in quotes, number, date/day, person to contact, or tangible artifact).
 */
export function isConcreteStep(stepText: string): boolean {
  const cleaned = stepText.trim().replace(/\s+/g, ' ');
  if (cleaned.length < 24) return false;
  if (VAGUE_PLATITUDE_RE.test(cleaned)) return false;
  if (findBannedGenericPhrases(cleaned).length > 0) return false;
  const hasQuotedScript = /["“][^"”]{8,}["”]/.test(cleaned);
  if (hasQuotedScript) return true;
  return CONCRETE_VERB_RE.test(cleaned) && CONCRETE_ANCHOR_RE.test(cleaned);
}

export interface GuidanceStructureValidation {
  valid: boolean;
  issues: string[];
}

/**
 * Validates that a Clarity Pack plan satisfies all 6 parts of Divtara's guide structure,
 * has concrete steps, and contains zero banned generic self-help phrases.
 */
export function validatePlanGuidanceStructure(plan: PackPlanContent): GuidanceStructureValidation {
  const issues: string[] = [];

  if (!plan.headline || plan.headline.trim().length < 8) {
    issues.push('Missing headline.');
  }

  // 1) What we see in your life now
  const nonEmptyHappening = (plan.whatIsHappening ?? []).filter(
    (line) => typeof line === 'string' && line.trim().length >= 16
  );
  if (nonEmptyHappening.length < 2) {
    issues.push('Section 1 (What we see in your life now) needs at least 2 concrete lines.');
  }

  // 2) What the timing supports
  const timingLines = (plan.whatTimingSupports ?? []).filter(
    (line) => typeof line === 'string' && line.trim().length >= 16
  );
  if (timingLines.length < 1) {
    issues.push('Section 2 (What the timing supports) is missing.');
  }

  // 3) Your real options (2-3, each with tradeOff and whoItSuits)
  const options = plan.options ?? [];
  if (options.length < 2 || options.length > 3) {
    issues.push('Section 3 (Your real options) must have 2 to 3 options.');
  }
  options.forEach((opt, idx) => {
    if (!opt.title?.trim()) issues.push(`Option ${idx + 1} is missing title.`);
    if (!opt.tradeOff?.trim() || opt.tradeOff.trim().length < 10) {
      issues.push(`Option ${idx + 1} is missing tradeOff.`);
    }
    if (!opt.whoItSuits?.trim() || opt.whoItSuits.trim().length < 10) {
      issues.push(`Option ${idx + 1} is missing whoItSuits.`);
    }
  });

  // 4) This week (3-5 concrete steps)
  const steps = plan.sevenDayPlan ?? [];
  if (steps.length < 3 || steps.length > 5) {
    issues.push('Section 4 (This week) must have 3 to 5 steps.');
  }
  steps.forEach((step, idx) => {
    if (!isConcreteStep(step.text)) {
      issues.push(`Step ${idx + 1} is not concrete enough (needs a specific script, number, person, or date).`);
    }
  });

  // 5) What to watch
  const watchLines = (plan.whatToAvoid ?? []).filter(
    (line) => typeof line === 'string' && line.trim().length >= 12
  );
  if (watchLines.length < 1) {
    issues.push('Section 5 (What to watch) is missing.');
  }

  // 6) When to talk to a guide
  if (!plan.whenToTalkToGuide || plan.whenToTalkToGuide.trim().length < 16) {
    issues.push('Section 6 (When to talk to a guide) is missing.');
  }

  // Generic fluff check across entire plan
  const allText = [
    plan.headline,
    ...(plan.whatIsHappening ?? []),
    ...(plan.whatTimingSupports ?? []),
    ...(plan.options ?? []).flatMap((o) => [o.title, o.summary, o.upside, o.tradeOff, o.whoItSuits ?? '']),
    ...(plan.sevenDayPlan ?? []).map((s) => s.text),
    ...(plan.whatToAvoid ?? []),
    plan.whenToTalkToGuide ?? '',
    plan.checkInQuestion,
  ].join('\n');

  const fluff = findBannedGenericPhrases(allText);
  if (fluff.length > 0) {
    issues.push(`Contains banned generic phrase(s): ${fluff.join(', ')}.`);
  }

  return {valid: issues.length === 0, issues};
}

/**
 * Validates that an Ask answer follows the 6-part Divyantar Guide structure with concrete steps
 * and zero banned generic phrases.
 */
export function validateAskGuidanceStructure(answer: AskAnswerParts): GuidanceStructureValidation {
  const issues: string[] = [];

  if (!answer.whatWeSee || answer.whatWeSee.trim().length < 16) {
    issues.push('Section 1 (What we see in your life now) is missing.');
  }
  if (!answer.whatTimingSupports || answer.whatTimingSupports.trim().length < 16) {
    issues.push('Section 2 (What the timing supports) is missing.');
  }
  const options = answer.realOptions ?? [];
  if (options.length < 2 || options.length > 3) {
    issues.push('Section 3 (Your real options) must have 2 to 3 options.');
  }
  options.forEach((opt, idx) => {
    if (!opt.title?.trim() || !opt.tradeOff?.trim() || !opt.whoItSuits?.trim()) {
      issues.push(`Ask option ${idx + 1} must include title, tradeOff, and whoItSuits.`);
    }
  });

  const steps = answer.thisWeekSteps ?? [];
  if (steps.length < 3 || steps.length > 5) {
    issues.push('Section 4 (This week) must have 3 to 5 concrete steps.');
  }
  steps.forEach((step, idx) => {
    if (!isConcreteStep(step)) {
      issues.push(`Ask step ${idx + 1} is not concrete enough.`);
    }
  });

  if (!answer.whatToWatch || answer.whatToWatch.trim().length < 12) {
    issues.push('Section 5 (What to watch) is missing.');
  }
  if (!answer.whenToTalkToGuide || answer.whenToTalkToGuide.trim().length < 16) {
    issues.push('Section 6 (When to talk to a guide) is missing.');
  }

  const allText = [
    answer.whatIsHappening,
    answer.oneThingToDo,
    answer.whatToWatch,
    answer.whatWeSee ?? '',
    answer.whatTimingSupports ?? '',
    ...options.flatMap((o) => [o.title, o.tradeOff, o.whoItSuits]),
    ...steps,
    answer.whenToTalkToGuide ?? '',
  ].join('\n');

  const fluff = findBannedGenericPhrases(allText);
  if (fluff.length > 0) {
    issues.push(`Contains banned generic phrase(s): ${fluff.join(', ')}.`);
  }

  return {valid: issues.length === 0, issues};
}

export function sanitizeIntakeAnswersServer(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 12) break;
    const key = k.trim();
    if (!/^[a-z0-9_]{1,40}$/.test(key)) continue;
    if (typeof v !== 'string') continue;
    const val = v.trim().replace(/\s+/g, ' ').slice(0, 160);
    if (!val) continue;
    out[key] = val;
    count++;
  }
  return out;
}

export function formatIntakeAnswersLines(
  intakeAnswers: Record<string, string> | undefined,
  questions?: IntakeQuestionRow[]
): string[] {
  if (!intakeAnswers) return [];
  const labelMap = new Map<string, string>();
  for (const q of questions ?? []) {
    labelMap.set(q.field_key, q.label);
  }
  return Object.entries(intakeAnswers)
    .filter(([, value]) => typeof value === 'string' && value.trim().length > 0)
    .map(([key, value]) => {
      const label = labelMap.get(key) ?? key.replace(/_/g, ' ');
      return `- ${label}: ${value.trim()}`;
    });
}

/**
 * Extracts plain-language timing facts purely from chartFacts (zero LLM hallucination).
 */
export function formatChartTimingSummaryForGuide(
  chartFacts: Record<string, ChartFact>,
  language: LanguageCode = 'en'
): {
  lines: string[];
  factIds: string[];
  currentMainLabel: string | null;
  currentSubLabel: string | null;
  nextSubLabel: string | null;
} {
  if (!chartFacts || Object.keys(chartFacts).length === 0) {
    return {
      lines: [],
      factIds: [],
      currentMainLabel: null,
      currentSubLabel: null,
      nextSubLabel: null,
    };
  }

  const lang = normalizeLanguage(language);
  const brief = buildChartInBrief(chartFacts);
  const lines: string[] = [];
  const factIds: string[] = [];

  if (chartFacts.ASC_SIGN) factIds.push('ASC_SIGN');
  if (chartFacts.MOON_SIGN) factIds.push('MOON_SIGN');
  if (chartFacts.MOON_NAKSHATRA) factIds.push('MOON_NAKSHATRA');

  let currentMainLabel: string | null = null;
  let currentSubLabel: string | null = null;
  let nextSubLabel: string | null = null;

  if (brief.currentMainPeriod.lord && brief.currentMainPeriod.lord !== 'Unknown') {
    const mahaName = localizePlanetNameServer(brief.currentMainPeriod.lord, lang);
    const mahaUntil = localizeDateRangeString(brief.currentMainPeriod.untilLabel, lang);
    currentMainLabel =
      lang === 'hinglish'
        ? `Current life period: ${mahaName}, ${mahaUntil} tak`
        : lang === 'hi'
          ? `वर्तमान मुख्य अवधि: ${mahaName}, ${mahaUntil} तक`
          : `Current life period: ${mahaName}, until ${mahaUntil}`;
    lines.push(currentMainLabel);
    if (chartFacts.DASHA_CURRENT_MD) factIds.push('DASHA_CURRENT_MD');
  }

  if (brief.currentSubPeriod.lord && brief.currentSubPeriod.lord !== 'Unknown') {
    const subName = localizePlanetNameServer(brief.currentSubPeriod.lord, lang);
    const subUntil = localizeDateRangeString(brief.currentSubPeriod.untilLabel, lang);
    currentSubLabel =
      lang === 'hinglish'
        ? `Current sub-period: ${subName}, ${subUntil} tak`
        : lang === 'hi'
          ? `वर्तमान उप-अवधि: ${subName}, ${subUntil} तक`
          : `Current sub-period: ${subName}, until ${subUntil}`;
    lines.push(currentSubLabel);
    if (chartFacts.DASHA_CURRENT_AD) factIds.push('DASHA_CURRENT_AD');
  }

  if (brief.nextSubPeriod && brief.nextSubPeriod.lord !== 'Unknown') {
    const nextName = localizePlanetNameServer(brief.nextSubPeriod.lord, lang);
    const nextWin = localizeDateRangeString(brief.nextSubPeriod.windowLabel, lang);
    nextSubLabel =
      lang === 'hinglish'
        ? `Next sub-period: ${nextName} (${nextWin})`
        : lang === 'hi'
          ? `अगली उप-अवधि: ${nextName} (${nextWin})`
          : `Next sub-period: ${nextName} (${nextWin})`;
    lines.push(nextSubLabel);
    if (chartFacts.DASHA_NEXT_AD_1) factIds.push('DASHA_NEXT_AD_1');
  }

  const jupTransitSign = chartFacts.TRANSIT_JUPITER_CURRENT_SIGN?.value;
  const jupTransitHouse = chartFacts.TRANSIT_JUPITER_CURRENT_HOUSE?.value;
  if (typeof jupTransitSign === 'string' && jupTransitSign) {
    const jupSignLoc = localizeSignNameServer(jupTransitSign, lang);
    if (lang === 'hinglish') {
      lines.push(
        typeof jupTransitHouse === 'number'
          ? `Abhi Jupiter ${jupSignLoc} (aapke chart ka house ${jupTransitHouse}) se guzar raha hai, jo steady growth aur right mentors ko support karta hai.`
          : `Abhi Jupiter ${jupSignLoc} mein hai, jo steady growth ko support karta hai.`
      );
    } else if (lang === 'hi') {
      lines.push(
        typeof jupTransitHouse === 'number'
          ? `अभी गुरु ${jupSignLoc} राशि (आपके चार्ट का भाव ${jupTransitHouse}) में है, जो स्थिर प्रगति और सही मार्गदर्शन का समर्थन करता है।`
          : `अभी गुरु ${jupSignLoc} राशि में है, जो स्थिर प्रगति का समर्थन करता है।`
      );
    } else {
      lines.push(
        typeof jupTransitHouse === 'number'
          ? `Jupiter is currently moving through ${jupSignLoc} (house ${jupTransitHouse} in your chart), supporting structured growth and trusted mentors.`
          : `Jupiter is currently moving through ${jupSignLoc}, supporting structured growth.`
      );
    }
    factIds.push('TRANSIT_JUPITER_CURRENT_SIGN');
    if (chartFacts.TRANSIT_JUPITER_CURRENT_HOUSE) factIds.push('TRANSIT_JUPITER_CURRENT_HOUSE');
  }

  const satTransitSign = chartFacts.TRANSIT_SATURN_CURRENT_SIGN?.value;
  const satTransitHouse = chartFacts.TRANSIT_SATURN_CURRENT_HOUSE?.value;
  if (typeof satTransitSign === 'string' && satTransitSign) {
    const satSignLoc = localizeSignNameServer(satTransitSign, lang);
    if (lang === 'hinglish') {
      lines.push(
        typeof satTransitHouse === 'number'
          ? `Abhi Saturn ${satSignLoc} (house ${satTransitHouse}) mein hai, isliye jaldi decision lene ke bajay written terms aur steady pace zaroori hai.`
          : `Abhi Saturn ${satSignLoc} mein hai, isliye written terms aur steady pace zaroori hai.`
      );
    } else if (lang === 'hi') {
      lines.push(
        typeof satTransitHouse === 'number'
          ? `अभी शनि ${satSignLoc} राशि (भाव ${satTransitHouse}) में है, इसलिए जल्दबाज़ी के बजाय लिखित शर्तें और संतुलित गति बेहतर रहती है।`
          : `अभी शनि ${satSignLoc} राशि में है, इसलिए लिखित शर्तें और संतुलित गति बेहतर रहती है।`
      );
    } else {
      lines.push(
        typeof satTransitHouse === 'number'
          ? `Saturn is currently moving through ${satSignLoc} (house ${satTransitHouse} in your chart), asking for verified paperwork and steady pacing over rushed leaps.`
          : `Saturn is currently moving through ${satSignLoc}, asking for verified terms and steady pacing.`
      );
    }
    factIds.push('TRANSIT_SATURN_CURRENT_SIGN');
    if (chartFacts.TRANSIT_SATURN_CURRENT_HOUSE) factIds.push('TRANSIT_SATURN_CURRENT_HOUSE');
  }

  if (chartFacts.SADE_SATI_ACTIVE?.value === true) {
    const moonSignLoc = localizeSignNameServer(brief.moonSign, lang);
    if (lang === 'hinglish') {
      lines.push(
        `Aapka Moon sign ${moonSignLoc} hai aur Saturn abhi Moon ke paas se guzar raha hai, isliye noise kam karna aur exact numbers check karna aapki energy bachata hai.`
      );
    } else if (lang === 'hi') {
      lines.push(
        `आपकी चंद्र राशि ${moonSignLoc} है और शनि अभी चंद्रमा के पास से गुज़र रहा है, इसलिए अनावश्यक शोर कम करना और सटीक आंकड़े जांचना आपकी ऊर्जा बचाता है।`
      );
    } else {
      lines.push(
        `Saturn is currently passing close to your ${moonSignLoc} Moon, so cutting noise and checking exact numbers protects your energy.`
      );
    }
    factIds.push('SADE_SATI_ACTIVE');
  }

  if (chartFacts.DAILY_TARA_BALA?.value) {
    factIds.push('DAILY_TARA_BALA');
  }

  return {
    lines,
    factIds: Array.from(new Set(factIds)),
    currentMainLabel,
    currentSubLabel,
    nextSubLabel,
  };
}

function formatFewShotExamplesBlock(examples: GuideExampleRow[]): string {
  if (examples.length === 0) return '';
  return [
    'FEW-SHOT EXAMPLES OF DIVYANTAR GUIDE VOICE & CONCRETE SPECIFICITY (match this directness, Indian context, and zero-fluff quality — never copy names/numbers from examples):',
    ...examples.map(
      (ex, idx) =>
        `--- EXAMPLE ${idx + 1} (${ex.topic}: ${ex.title}) ---\nIntake: ${ex.intake_summary}\nChart timing: ${ex.chart_timing_note}\nGuide output:\n${ex.example_output}`
    ),
  ].join('\n\n');
}

/**
 * Builds the editable Guide Voice system prompt from the content store's `guide_voice`
 * collection plus the 3 most relevant few-shot `guide_examples`.
 */
export function buildGuideVoiceSystemPrompt(
  bundle: ContentBundle,
  mode: 'pack' | 'ask' | 'ask_astro' | 'ask_practical' | 'daily_action',
  situation: SituationKey,
  queryText = '',
  language: LanguageCode = 'en'
): {systemPrompt: string; examplesUsed: GuideExampleRow[]} {
  const lang = normalizeLanguage(language);
  const voiceRows = getGuideVoiceRows(bundle);
  const examplesUsed =
    mode === 'ask_astro'
      ? []
      : mode === 'daily_action'
        ? selectRelevantGuideExamples(bundle, situation, queryText, 2)
        : selectRelevantGuideExamples(bundle, situation, queryText, 3);

  const voiceText = voiceRows.map((row) => `[${row.label}]\n${row.body}`).join('\n\n');
  const languageBlock = buildLanguageInstructionBlock(lang);

  const modeRules =
    mode === 'pack'
      ? `OUTPUT FORMAT (Clarity Pack Practical Layer — COMPACT VALID JSON ONLY, no markdown fences, no commentary before or after):
IMPORTANT:
- Keep every field concise and tight (1 short sentence per field, <= 24 words each; options summary/upside/tradeOff/whoItSuits <= 18 words each) so the full JSON stays compact and never truncates.
- The astrological timing notes (astroNotes / verifiedChartTiming) were prepared separately. NEVER alter, contradict, or invent any astrological dates, signs, or periods — echo verified timing cleanly and focus your judgment on practical options, trade-offs, and concrete 7-day steps.
{
  "headline": "max 14 words, direct and specific to their exact situation",
  "whatIsHappening": ["Line 1 echoing their own intake facts/numbers", "Line 2 naming the real core tension", "Line 3 framing what actually moves the needle"],
  "whatTimingSupports": ["Plain-language note echoing current life period & sub-period end dates from verifiedChartTiming", "Plain-language note on current Jupiter/Saturn transit from verifiedChartTiming"],
  "options": [
    { "title": "Specific Option 1", "summary": "1 concise sentence", "upside": "Concrete upside", "tradeOff": "Honest trade-off", "whoItSuits": "Who this suits" },
    { "title": "Specific Option 2", "summary": "...", "upside": "...", "tradeOff": "...", "whoItSuits": "..." },
    { "title": "Specific Option 3", "summary": "...", "upside": "...", "tradeOff": "...", "whoItSuits": "..." }
  ],
  "sevenDayPlan": [
    { "dayLabel": "Day 1", "text": "Concrete step with an exact script line in quotes, number to check, person to ask, or date" },
    { "dayLabel": "Day 2", "text": "..." },
    { "dayLabel": "Days 3–4", "text": "..." },
    { "dayLabel": "Day 5", "text": "..." },
    { "dayLabel": "Days 6–7", "text": "..." }
  ],
  "whatToAvoid": ["3 short, specific pitfalls to watch this week"],
  "whenToTalkToGuide": "1 short sentence naming the exact trigger when a 20-minute guide call helps most.",
  "checkInQuestion": "1 short grounded question to revisit on day 7."
}`
      : mode === 'ask_astro'
        ? `OUTPUT FORMAT (Ask Astrological & Timing Layer, JSON ONLY, no markdown fences):
{
  "empathyLine": "1 short, warm, natural sentence written specifically for THIS exact question (never a stock opener like 'Great question' or 'Based on your chart, here are some insights'; vary it to match what they asked).",
  "timingAnswer": "Direct astrological timing answer to THIS exact question using ONLY the deterministicTiming (current life period, sub-period, and next 12 months of Good/Steady/Careful windows) and chartFacts provided. Include concrete month/date ranges and confidence (High/Medium/Low). If they ask 'when' (e.g. job switch timing), name the best Good window month ranges and one concise line on why. If they ask 'how stable' or outlook, give a clear read for the period and explicitly name the Careful windows to handle gently.",
  "basedOnLine": "One plain-language line naming their Moon sign, current life period, and this area's 12-month timing (use simple area names like Career & Work, Money, Love & Family, Peace of Mind, Health; ZERO Sanskrit jargon).",
  "factIds": ["1 to 3 exact fact IDs from chartFacts"]
}

CRITICAL ASTRO-LAYER RULES:
- Do NOT write or include a practical step or to-do advice; a separate practical layer handles that.
- TOTAL combined word count across empathyLine + timingAnswer + basedOnLine MUST be <= 74 words (aim for 48 to 68 words).
- EVERY field MUST be a complete, natural sentence ending with proper punctuation (., !, ?, or ।). NEVER cut off mid-sentence.
- NEVER reuse the same opening line across different questions, and NEVER open with "Great question" or "Based on your chart, here are some insights".
- NEVER invent offers, recruiters, bosses, managers, salaries, or deadlines not present in the member's question or context.
- NEVER mix unrelated short dates onto the life period line. Use ONLY the real dates and month ranges in deterministicTiming.`
        : mode === 'ask_practical'
          ? `OUTPUT FORMAT (Ask Practical Layer, JSON ONLY, no markdown fences):
{
  "practicalStep": "ONE clear, practical, complete sentence (<= 24 words) giving a concrete next step or if-then move for THIS exact question, grounded in the deterministic timing summary."
}

CRITICAL PRACTICAL-LAYER RULES:
- NEVER write, alter, or invent astrological facts, zodiac signs, planets, transits, life periods, or timing dates that are not in the provided timing summary. Stay strictly on the practical step.
- Keep practicalStep to ONE complete sentence strictly <= 24 words ending with proper punctuation (., !, ?, or ।).
- NEVER invent offers, recruiters, hiring managers, bosses, salaries, notice periods, or deadlines unless the member explicitly mentioned them in their question or intake.
- Ground the practicality in the supplied guide examples, ask_bank benchmarks, and top-rated learning-loop patterns. Zero vague self-help cliches.`
          : mode === 'ask'
            ? `OUTPUT FORMAT (Ask Answer, JSON ONLY, no markdown fences):
{
  "empathyLine": "1 short, warm, natural sentence written specifically for THIS exact question (never a stock opener like 'Great question'; vary it to match what they asked).",
  "timingAnswer": "Direct answer to THIS exact question using ONLY the deterministicTiming (current life period, sub-period, and next 12 months of Good/Steady/Careful windows) and chartFacts provided. Include concrete month/date ranges and confidence (High/Medium/Low).",
  "onePracticalStep": "ONE clear, practical, complete sentence for THIS question. NEVER invent offers, recruiters, hiring managers, bosses, salaries, notice periods, or deadlines unless the member explicitly mentioned them in their question or intake.",
  "basedOnLine": "One plain-language line naming their Moon sign, current life period, and this area's 12-month timing (use simple area names like Career & Work, Money, Love & Family, Peace of Mind, Health; ZERO Sanskrit jargon).",
  "factIds": ["1 to 3 exact fact IDs from chartFacts"]
}

CRITICAL ASK QUALITY RULES:
- TOTAL combined word count across empathyLine + timingAnswer + onePracticalStep + basedOnLine MUST be <= 100 words (aim for 65 to 90 words).
- EVERY field MUST be a complete, natural sentence ending with proper punctuation (., !, ?, or ।). NEVER cut off mid-sentence.
- NEVER reuse the same opening line across different questions.
- NEVER assume or invent people, offers, recruiters, bosses, managers, salaries, or deadlines that the member did not state in their question or context.`
            : `OUTPUT FORMAT (Daily Note 'One Small Action', JSON ONLY, no markdown fences):
{
  "action": "One concrete, 10-to-20-minute practical action for today written as a thoughtful human guide. Must contain a specific script, number to check, person to message, or calendar action for their situation and intake answers. NEVER write or change astrological facts or dates. Max 200 characters. Zero cliches."
}`;

  const safetyRules = `HARD SAFETY, HUMAN VOICE & TERMINOLOGY RULES:
- Speak like a thoughtful human astrologer talking directly to one person: give concrete dates/windows and concrete if-then actions (e.g. "If the offer comes before 18 Dec, negotiate written terms; after, wait till Jan") instead of vague advice.
- NEVER name any astrology system or raw jargon: NO Vedic, Jyotish, Sidereal, Lahiri, Tropical, Western astrology, Vimshottari, Parashari, Jaimini, KP, Ayanamsa, Whole-sign, Nakshatra, Dasha, Mahadasha, Antardasha, Pratyantardasha, Sade Sati, Tara Bala, Chandrashtama, Kundli, Dosha, Manglik, Kaal Sarp, Tarot.
- Plain sign names (Aquarius, Pisces or मेष..मीन in Hindi), planet names (Venus, Jupiter, Saturn or शुक्र, गुरु, शनि in Hindi), house numbers (1st house..12th house), and birth-star names ARE allowed ONLY when present in chartFacts.
- If the member asks whether something in their chart is "blocking" them or causing delays: answer calmly with real-life friction, timing windows, and practical steps. NEVER mention doshas, remedies, gemstones, pujas, totkas, evil eye, or fear-based explanations.
- NEVER give medical diagnoses/cures, legal verdicts, stock/crypto picks, death/accident warnings, fear words, blame, caste/religion remarks, or guarantees ("you will", "guaranteed", "destined", "100% pakka").
- NEVER use generic self-help fluff in ANY language ("trust the process", "believe in yourself", "everything happens for a reason", "stay positive", "the universe", "meant to be", "good vibes", "manifest", "you've got this", "sab theek ho jayega", "kismat mein likha hai", "सब ठीक हो जाएगा", "किस्मत में लिखा है").`;

  const systemPrompt = [
    voiceText,
    languageBlock,
    safetyRules,
    formatFewShotExamplesBlock(examplesUsed),
    modeRules,
  ]
    .filter(Boolean)
    .join('\n\n');

  return {systemPrompt, examplesUsed};
}

export function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced) return fenced[1].trim();
  // Also handle unclosed opening fence if model hit max_tokens mid-block
  return trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
}

/**
 * Defensively parses JSON returned by an LLM:
 * 1. Strips markdown fences.
 * 2. Tries direct JSON.parse.
 * 3. Extracts outermost `{ ... }` or `[ ... ]` block if surrounded by commentary.
 * 4. Removes trailing commas before `}` / `]` and retries.
 */
export function parseJsonDefensively(raw: string): unknown {
  const cleaned = stripJsonFences(raw);
  try {
    return JSON.parse(cleaned);
  } catch (firstErr) {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const slice = cleaned.slice(firstBrace, lastBrace + 1);
      try {
        return JSON.parse(slice);
      } catch {
        // Try removing trailing commas before closing brackets/braces
        const noTrailingCommas = slice.replace(/,\s*([}\]])/g, '$1');
        try {
          return JSON.parse(noTrailingCommas);
        } catch {
          // fall through to throw original error
        }
      }
    }
    throw firstErr;
  }
}

export async function callClaudeJson(
  systemPrompt: string,
  userPrompt: string,
  apiKey: string,
  maxTokens = 2600,
  modelOverride?: string
): Promise<{parsed: unknown; model: string; inputTokens: number; outputTokens: number}> {
  const model = modelOverride?.trim() || getClaudeModel();
  // Keep a generous floor so models with internal thinking never exhaust max_tokens before emitting text
  const baseMaxTokens = Math.max(1600, maxTokens);
  const retryMaxTokens = Math.min(Math.max(Math.round(baseMaxTokens * 2), baseMaxTokens + 1600), 6400);
  const attempts: Array<{limit: number; prompt: string; disableThinking: boolean}> = [
    {limit: baseMaxTokens, prompt: userPrompt, disableThinking: true},
    ...(retryMaxTokens > baseMaxTokens
      ? [
          {
            limit: retryMaxTokens,
            prompt: `${userPrompt}\n\nIMPORTANT: Return COMPACT valid JSON only (keep every field concise so the complete JSON fits comfortably).`,
            disableThinking: true,
          },
        ]
      : []),
  ];

  let lastErr: unknown = null;
  let thinkingParamUnsupported = false;

  for (let i = 0; i < attempts.length; i++) {
    const attempt = attempts[i];
    const sendRequest = async (includeThinkingDisabled: boolean, tokenLimit: number) => {
      const reqBody: Record<string, unknown> = {
        model,
        max_tokens: tokenLimit,
        system: systemPrompt,
        messages: [{role: 'user', content: attempt.prompt}],
      };
      if (includeThinkingDisabled) {
        reqBody.thinking = {type: 'disabled'};
      }
      return fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
        },
        body: JSON.stringify(reqBody),
      });
    };

    let effectiveLimit = attempt.limit;
    let response = await sendRequest(attempt.disableThinking && !thinkingParamUnsupported, effectiveLimit);

    if (!response.ok) {
      let errDetail = '';
      try {
        const bodyText = await response.text();
        errDetail = bodyText.trim().replace(/\s+/g, ' ').slice(0, 220);
      } catch {
        // ignore body read error
      }
      // If this model/API version rejects `thinking: { type: 'disabled' }`, retry immediately without it + higher max_tokens
      if (
        response.status === 400 &&
        attempt.disableThinking &&
        !thinkingParamUnsupported &&
        /thinking/i.test(errDetail)
      ) {
        thinkingParamUnsupported = true;
        effectiveLimit = Math.min(Math.max(effectiveLimit * 2, 3200), 6400);
        response = await sendRequest(false, effectiveLimit);
        if (!response.ok) {
          let retryDetail = '';
          try {
            retryDetail = (await response.text()).trim().replace(/\s+/g, ' ').slice(0, 220);
          } catch {
            // ignore
          }
          throw new Error(
            `Claude API (${model}) returned HTTP ${response.status}${retryDetail ? `: ${retryDetail}` : ''}.`
          );
        }
      } else {
        throw new Error(
          `Claude API (${model}) returned HTTP ${response.status}${errDetail ? `: ${errDetail}` : ''}.`
        );
      }
    }

    const data = (await response.json()) as {
      stop_reason?: string;
      content?: {type?: string; text?: string}[];
      usage?: {input_tokens?: number; output_tokens?: number};
    };
    const combinedText = (data.content ?? [])
      .filter((b) => b.type === 'text' && typeof b.text === 'string' && b.text.trim().length > 0)
      .map((b) => b.text!.trim())
      .join('\n')
      .trim();
    const hitMaxTokens = data.stop_reason === 'max_tokens';

    if (!combinedText) {
      const blockTypes = (data.content ?? []).map((b) => b.type ?? 'unknown').join(',') || 'none';
      const emptyErr = new Error(
        `Claude (${model}) returned an empty response (stop_reason=${data.stop_reason ?? 'unknown'}, blocks=${blockTypes}, max_tokens=${effectiveLimit}).`
      );
      lastErr = emptyErr;
      if (i < attempts.length - 1) {
        // If thinking consumed the token budget, guarantee a generous retry ceiling
        if (blockTypes.includes('thinking') && attempts[i + 1].limit < 4096) {
          attempts[i + 1].limit = 4096;
        }
        console.warn(
          `Claude (${model}) returned empty text (stop_reason=${data.stop_reason ?? 'unknown'}, blocks=${blockTypes}) at max_tokens=${effectiveLimit}; retrying once with max_tokens=${attempts[i + 1].limit}.`
        );
        continue;
      }
      throw emptyErr;
    }

    if (hitMaxTokens && i < attempts.length - 1) {
      console.warn(
        `Claude (${model}) hit stop_reason=max_tokens at ${effectiveLimit}; retrying once with max_tokens=${attempts[i + 1].limit}.`
      );
      continue;
    }

    const textBlock = {text: combinedText};

    try {
      const parsed = parseJsonDefensively(textBlock.text);
      const inputTokens =
        typeof data.usage?.input_tokens === 'number'
          ? data.usage.input_tokens
          : estimateTokensFromText(`${systemPrompt}\n${attempt.prompt}`);
      const outputTokens =
        typeof data.usage?.output_tokens === 'number'
          ? data.usage.output_tokens
          : estimateTokensFromText(textBlock.text);

      return {
        parsed,
        model,
        inputTokens,
        outputTokens,
      };
    } catch (parseErr) {
      const errMsg = parseErr instanceof Error ? parseErr.message : String(parseErr);
      lastErr = new Error(
        hitMaxTokens
          ? `Claude (${model}) response_truncated at max_tokens=${effectiveLimit}: ${errMsg}`
          : `Claude (${model}) JSON parse error (${errMsg})`
      );
      if (i < attempts.length - 1) {
        console.warn(
          `Claude (${model}) returned incomplete JSON at max_tokens=${effectiveLimit}; retrying once with max_tokens=${attempts[i + 1].limit}.`
        );
        continue;
      }
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error(`Claude (${model}) response_truncated while generating JSON.`);
}

export const GEMINI_FIRST_CHUNK_TIMEOUT_MS = 15_000;

export type GeminiStreamChunkCallback = (info: {
  deltaText: string;
  fullText: string;
  model: string;
  isFirstChunk: boolean;
  firstChunkMs?: number;
}) => void;

function withTimeoutPromise<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage: string
): Promise<T> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return promise;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function extractVisibleDeltaFromChunk(chunk: unknown): string {
  const c = chunk as {
    text?: string;
    candidates?: Array<{
      content?: {parts?: Array<{text?: string; thought?: boolean}>};
    }>;
  };
  const parts = c?.candidates?.[0]?.content?.parts;
  if (Array.isArray(parts) && parts.length > 0) {
    const visible = parts
      .filter((p) => !p?.thought && typeof p?.text === 'string' && p.text.length > 0)
      .map((p) => p.text ?? '')
      .join('');
    if (visible) return visible;
    // If all parts in this chunk are thought parts, emit nothing visible
    if (parts.some((p) => p?.thought)) return '';
  }
  return typeof c?.text === 'string' ? c.text : '';
}

export async function callGeminiJsonStream(
  systemPrompt: string,
  userPrompt: string,
  apiKey: string,
  options: {
    responseSchema?: Record<string, unknown>;
    maxOutputTokens?: number;
    modelOverride?: string;
    strictMaxOutputTokens?: boolean;
    firstChunkTimeoutMs?: number;
    onChunk?: GeminiStreamChunkCallback;
  } = {}
): Promise<{
  parsed: unknown;
  model: string;
  inputTokens: number;
  outputTokens: number;
  firstChunkMs: number | null;
}> {
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const model = options.modelOverride?.trim() || getGeminiModel();
  const maxOutputTokens = options.maxOutputTokens ?? 1200;
  const firstChunkTimeoutMs = options.firstChunkTimeoutMs ?? GEMINI_FIRST_CHUNK_TIMEOUT_MS;
  const startedAt = Date.now();

  const streamPromise = ai.models.generateContentStream({
    model,
    contents: userPrompt,
    config: buildGeminiGenerationConfig(model, {
      systemInstruction: systemPrompt,
      responseMimeType: 'application/json',
      maxOutputTokens,
      responseSchema: options.responseSchema,
      strictMaxOutputTokens: options.strictMaxOutputTokens,
    }),
  });

  const stream = await withTimeoutPromise(
    streamPromise,
    firstChunkTimeoutMs,
    `Gemini (${model}) stream open timed out after ${firstChunkTimeoutMs}ms`
  );

  const iterator = stream[Symbol.asyncIterator]();
  let fullText = '';
  let firstChunkMs: number | null = null;
  let inputTokensFromMeta: number | null = null;
  let outputTokensFromMeta: number | null = null;

  while (true) {
    const remainingToFirst =
      firstChunkMs === null ? Math.max(250, firstChunkTimeoutMs - (Date.now() - startedAt)) : 0;
    const nextStep =
      firstChunkMs === null
        ? await withTimeoutPromise(
            iterator.next(),
            remainingToFirst,
            `Gemini (${model}) timed out waiting for first chunk after ${firstChunkTimeoutMs}ms`
          )
        : await iterator.next();

    if (nextStep.done) break;
    const chunk = nextStep.value as {
      usageMetadata?: {promptTokenCount?: number; candidatesTokenCount?: number};
    };
    if (typeof chunk?.usageMetadata?.promptTokenCount === 'number') {
      inputTokensFromMeta = chunk.usageMetadata.promptTokenCount;
    }
    if (typeof chunk?.usageMetadata?.candidatesTokenCount === 'number') {
      outputTokensFromMeta = chunk.usageMetadata.candidatesTokenCount;
    }
    const delta = extractVisibleDeltaFromChunk(chunk);
    if (delta) {
      const isFirstChunk = firstChunkMs === null;
      if (isFirstChunk) {
        firstChunkMs = Date.now() - startedAt;
      }
      fullText += delta;
      options.onChunk?.({
        deltaText: delta,
        fullText,
        model,
        isFirstChunk,
        firstChunkMs: firstChunkMs ?? undefined,
      });
    }
  }

  const trimmed = fullText.trim();
  if (!trimmed) {
    throw new Error(`Gemini (${model}) stream returned empty text.`);
  }

  const inputTokens =
    inputTokensFromMeta ?? estimateTokensFromText(`${systemPrompt}\n${userPrompt}`);
  const outputTokens = outputTokensFromMeta ?? estimateTokensFromText(trimmed);

  return {
    parsed: parseJsonDefensively(trimmed),
    model,
    inputTokens,
    outputTokens,
    firstChunkMs,
  };
}

export async function callGeminiJson(
  systemPrompt: string,
  userPrompt: string,
  apiKey: string,
  responseSchema?: Record<string, unknown>,
  maxOutputTokens = 1200,
  modelOverride?: string,
  strictMaxOutputTokens = false,
  timeoutMs?: number
): Promise<{parsed: unknown; model: string; inputTokens: number; outputTokens: number}> {
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const model = modelOverride?.trim() || getGeminiModel();
  const effectiveTimeout =
    typeof timeoutMs === 'number' ? timeoutMs : GEMINI_FIRST_CHUNK_TIMEOUT_MS;

  const response = await withTimeoutPromise(
    ai.models.generateContent({
      model,
      contents: userPrompt,
      config: buildGeminiGenerationConfig(model, {
        systemInstruction: systemPrompt,
        responseMimeType: 'application/json',
        maxOutputTokens,
        responseSchema,
        strictMaxOutputTokens,
      }),
    }),
    effectiveTimeout,
    `Gemini (${model}) timed out after ${effectiveTimeout}ms`
  );

  const rawText = extractGeminiResponseText(response, model, 'Gemini');
  const usageMeta = (response as unknown as {
    usageMetadata?: {promptTokenCount?: number; candidatesTokenCount?: number};
  }).usageMetadata;
  const inputTokens =
    typeof usageMeta?.promptTokenCount === 'number'
      ? usageMeta.promptTokenCount
      : estimateTokensFromText(`${systemPrompt}\n${userPrompt}`);
  const outputTokens =
    typeof usageMeta?.candidatesTokenCount === 'number'
      ? usageMeta.candidatesTokenCount
      : estimateTokensFromText(rawText);

  return {
    parsed: parseJsonDefensively(rawText),
    model,
    inputTokens,
    outputTokens,
  };
}

export type JsonModelCaller = (
  systemPrompt: string,
  userPrompt: string
) => Promise<{parsed: unknown; model: string; inputTokens?: number; outputTokens?: number}>;

export interface ProviderAttemptFailure {
  provider: 'gemini' | 'claude';
  model: string;
  status: string;
  alertLine: string;
  unavailable: boolean;
  errorMessage: string;
}

export interface ProviderOnlyRunResult {
  parsed: unknown | null;
  provider: 'gemini' | 'claude' | 'none';
  model: string | null;
  warning: string | null;
  inputTokens: number;
  outputTokens: number;
  retriedWithFast: boolean;
  failures: ProviderAttemptFailure[];
  lastError: string | null;
  firstChunkMs?: number | null;
}

export function isGeminiRateLimitError(err: unknown): boolean {
  if (!err) return false;
  const obj = err as {status?: number | string; code?: number | string; message?: string};
  if (obj.status === 429 || obj.status === '429' || obj.code === 429 || obj.code === '429') {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return /\b429\b|RESOURCE_EXHAUSTED|Too\s+Many\s+Requests|rate[- ]?limit|quota\s+exceeded/i.test(msg);
}

export async function waitForGemini429Backoff(overrideMs?: number): Promise<number> {
  if (typeof overrideMs === 'number') {
    if (overrideMs > 0) {
      await new Promise((r) => setTimeout(r, overrideMs));
    }
    return overrideMs;
  }
  // Keep unit tests fast unless explicitly overridden
  if (process.env.VITEST) {
    return 0;
  }
  const delayMs = 650 + Math.floor(Math.random() * 650); // 650–1300ms jitter
  await new Promise((r) => setTimeout(r, delayMs));
  return delayMs;
}

/**
 * GEMINI ONLY runner for all astrology & guidance answers.
 * - Supports streaming (`stream: true` + `onChunk`) with a 25s first-chunk timeout on GEMINI_MODEL.
 * - If GEMINI_MODEL times out before first chunk, rate-limits (after 1 jitter retry), or errors,
 *   automatically falls back to GEMINI_FAST_MODEL with the exact same format.
 * - NEVER calls Claude.
 */
export async function runGeminiAstroJson(params: {
  systemPrompt: string;
  userPrompt: string;
  maxOutputTokens?: number;
  strictMaxOutputTokens?: boolean;
  geminiSchema?: Record<string, unknown>;
  preferFastOnly?: boolean;
  primaryModelOverride?: string;
  geminiCaller?: JsonModelCaller;
  geminiFastCaller?: JsonModelCaller;
  rateLimitBackoffMs?: number;
  stream?: boolean;
  firstChunkTimeoutMs?: number;
  onChunk?: GeminiStreamChunkCallback;
}): Promise<ProviderOnlyRunResult> {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const maxOut = params.maxOutputTokens ?? 1400;
  const strictMax = Boolean(params.strictMaxOutputTokens);
  const primaryModel = params.primaryModelOverride?.trim()
    ? params.primaryModelOverride.trim()
    : params.preferFastOnly
      ? getGeminiFastModel()
      : getGeminiModel();
  const fastModel = getGeminiFallbackModel(primaryModel);
  const firstChunkTimeoutMs = params.firstChunkTimeoutMs ?? GEMINI_FIRST_CHUNK_TIMEOUT_MS;
  const useStream = Boolean(params.stream || params.onChunk);
  let observedFirstChunkMs: number | null = null;

  const wrapStreamingChunk: GeminiStreamChunkCallback | undefined = params.onChunk
    ? (info) => {
        if (info.isFirstChunk && typeof info.firstChunkMs === 'number') {
          observedFirstChunkMs = info.firstChunkMs;
        }
        params.onChunk?.(info);
      }
    : undefined;

  const primaryFn: JsonModelCaller | null = params.geminiCaller
    ? async (sys, usr) =>
        withTimeoutPromise(
          params.geminiCaller!(sys, usr),
          firstChunkTimeoutMs,
          `Gemini (${primaryModel}) timed out after ${firstChunkTimeoutMs}ms`
        )
    : geminiKey
      ? (sys, usr) =>
          useStream
            ? callGeminiJsonStream(sys, usr, geminiKey, {
                responseSchema: params.geminiSchema,
                maxOutputTokens: maxOut,
                modelOverride: primaryModel,
                strictMaxOutputTokens: strictMax,
                firstChunkTimeoutMs,
                onChunk: wrapStreamingChunk,
              }).then((r) => {
                if (typeof r.firstChunkMs === 'number') observedFirstChunkMs = r.firstChunkMs;
                return r;
              })
            : callGeminiJson(
                sys,
                usr,
                geminiKey,
                params.geminiSchema,
                maxOut,
                primaryModel,
                strictMax,
                firstChunkTimeoutMs
              )
      : null;

  const fastFn: JsonModelCaller | null = params.geminiFastCaller
    ? params.geminiFastCaller
    : !params.preferFastOnly && geminiKey && fastModel !== primaryModel
      ? (sys, usr) =>
          useStream
            ? callGeminiJsonStream(sys, usr, geminiKey, {
                responseSchema: params.geminiSchema,
                maxOutputTokens: maxOut,
                modelOverride: fastModel,
                strictMaxOutputTokens: strictMax,
                firstChunkTimeoutMs,
                onChunk: wrapStreamingChunk,
              }).then((r) => {
                if (typeof r.firstChunkMs === 'number') observedFirstChunkMs = r.firstChunkMs;
                return r;
              })
            : callGeminiJson(
                sys,
                usr,
                geminiKey,
                params.geminiSchema,
                maxOut,
                fastModel,
                strictMax,
                firstChunkTimeoutMs
              )
      : null;

  if (!primaryFn && !fastFn) {
    const alert = logAiModelUnavailableAlert(
      'gemini',
      primaryModel,
      new Error('GEMINI_API_KEY is not configured.')
    );
    return {
      parsed: null,
      provider: 'none',
      model: null,
      warning: 'No GEMINI_API_KEY configured.',
      inputTokens: 0,
      outputTokens: 0,
      retriedWithFast: false,
      failures: [
        {
          provider: 'gemini',
          model: primaryModel,
          status: alert.status,
          alertLine: alert.alertLine,
          unavailable: alert.unavailable,
          errorMessage: alert.rawMessage,
        },
      ],
      lastError: alert.rawMessage,
      firstChunkMs: null,
    };
  }

  const failures: ProviderAttemptFailure[] = [];

  const runWithSingle429Retry = async (
    fn: JsonModelCaller,
    modelLabel: string
  ): Promise<{parsed: unknown; model: string; inputTokens: number; outputTokens: number} | null> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fn(params.systemPrompt, params.userPrompt);
        const inputTokens =
          typeof res.inputTokens === 'number'
            ? res.inputTokens
            : estimateTokensFromText(`${params.systemPrompt}\n${params.userPrompt}`);
        const outputTokens =
          typeof res.outputTokens === 'number'
            ? res.outputTokens
            : estimateTokensFromText(JSON.stringify(res.parsed ?? {}));
        return {
          parsed: res.parsed,
          model: res.model || modelLabel,
          inputTokens,
          outputTokens,
        };
      } catch (err) {
        const is429 = isGeminiRateLimitError(err);
        if (is429 && attempt === 0) {
          const waited = await waitForGemini429Backoff(params.rateLimitBackoffMs);
          console.warn(
            `[gemini] 429 rate-limited on ${modelLabel}; backing off ${waited}ms and retrying once.`
          );
          continue;
        }
        const alert = logAiModelUnavailableAlert('gemini', modelLabel, err);
        failures.push({
          provider: 'gemini',
          model: modelLabel,
          status: alert.status,
          alertLine: alert.alertLine,
          unavailable: alert.unavailable,
          errorMessage: alert.rawMessage,
        });
        return null;
      }
    }
    return null;
  };

  if (primaryFn) {
    const primaryRes = await runWithSingle429Retry(primaryFn, primaryModel);
    if (primaryRes) {
      return {
        parsed: primaryRes.parsed,
        provider: 'gemini',
        model: primaryRes.model,
        warning: null,
        inputTokens: primaryRes.inputTokens,
        outputTokens: primaryRes.outputTokens,
        retriedWithFast: false,
        failures,
        lastError: null,
        firstChunkMs: observedFirstChunkMs,
      };
    }
  }

  // Automatic fallback to GEMINI_FAST_MODEL (e.g. after 25s first-chunk timeout or primary failure)
  if (fastFn) {
    const fastRes = await runWithSingle429Retry(fastFn, fastModel);
    if (fastRes) {
      return {
        parsed: fastRes.parsed,
        provider: 'gemini',
        model: fastRes.model,
        warning:
          failures.length > 0
            ? `Primary Gemini (${primaryModel}) failed or timed out; succeeded on fast Gemini (${fastModel}).`
            : null,
        inputTokens: fastRes.inputTokens,
        outputTokens: fastRes.outputTokens,
        retriedWithFast: failures.length > 0,
        failures,
        lastError: null,
        firstChunkMs: observedFirstChunkMs,
      };
    }
  }

  const lastFailure = failures[failures.length - 1];
  return {
    parsed: null,
    provider: 'none',
    model: null,
    warning: lastFailure?.alertLine ?? 'Gemini astrological generation failed.',
    inputTokens: 0,
    outputTokens: 0,
    retriedWithFast: failures.length > 1,
    failures,
    lastError: lastFailure?.errorMessage ?? 'Gemini astrological generation failed.',
    firstChunkMs: observedFirstChunkMs,
  };
}

/**
 * Practical-step JSON runner — GEMINI-ONLY in production (owner decision).
 * Uses GEMINI_FAST_MODEL for fast sub-2s practical steps.
 * Never makes live calls to Anthropic/Claude; optional caller hooks remain supported for unit tests.
 */
export async function runClaudePracticalJson(params: {
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
  preferFastOnly?: boolean;
  claudeCaller?: JsonModelCaller;
  claudeFastCaller?: JsonModelCaller;
  geminiCaller?: JsonModelCaller;
  geminiFastCaller?: JsonModelCaller;
}): Promise<ProviderOnlyRunResult> {
  // If explicit test stubs are NOT provided, ALWAYS run Gemini Fast (zero live Anthropic calls).
  if (!params.claudeCaller && !params.claudeFastCaller) {
    return runGeminiAstroJson({
      systemPrompt: params.systemPrompt,
      userPrompt: params.userPrompt,
      maxOutputTokens: params.maxTokens ?? 320,
      preferFastOnly: true,
      geminiCaller: params.geminiCaller,
      geminiFastCaller: params.geminiFastCaller,
    });
  }

  const primaryModel = params.preferFastOnly ? getGeminiFastModel() : getGeminiModel();
  const fastModel = getGeminiFastModel();
  const failures: ProviderAttemptFailure[] = [];

  if (params.claudeCaller) {
    try {
      const res = await params.claudeCaller(params.systemPrompt, params.userPrompt);
      const inputTokens =
        typeof res.inputTokens === 'number'
          ? res.inputTokens
          : estimateTokensFromText(`${params.systemPrompt}\n${params.userPrompt}`);
      const outputTokens =
        typeof res.outputTokens === 'number'
          ? res.outputTokens
          : estimateTokensFromText(JSON.stringify(res.parsed ?? {}));
      return {
        parsed: res.parsed,
        provider: 'gemini',
        model: res.model || primaryModel,
        warning: null,
        inputTokens,
        outputTokens,
        retriedWithFast: false,
        failures,
        lastError: null,
      };
    } catch (err) {
      const alert = logAiModelUnavailableAlert('gemini', primaryModel, err);
      failures.push({
        provider: 'gemini',
        model: primaryModel,
        status: alert.status,
        alertLine: alert.alertLine,
        unavailable: alert.unavailable,
        errorMessage: alert.rawMessage,
      });
    }
  }

  if (params.claudeFastCaller) {
    try {
      const res = await params.claudeFastCaller(params.systemPrompt, params.userPrompt);
      const inputTokens =
        typeof res.inputTokens === 'number'
          ? res.inputTokens
          : estimateTokensFromText(`${params.systemPrompt}\n${params.userPrompt}`);
      const outputTokens =
        typeof res.outputTokens === 'number'
          ? res.outputTokens
          : estimateTokensFromText(JSON.stringify(res.parsed ?? {}));
      return {
        parsed: res.parsed,
        provider: 'gemini',
        model: res.model || fastModel,
        warning:
          failures.length > 0
            ? `Primary practical model (${primaryModel}) failed; succeeded on fast Gemini (${fastModel}).`
            : null,
        inputTokens,
        outputTokens,
        retriedWithFast: failures.length > 0,
        failures,
        lastError: null,
      };
    } catch (fastErr) {
      const alert = logAiModelUnavailableAlert('gemini', fastModel, fastErr);
      failures.push({
        provider: 'gemini',
        model: fastModel,
        status: alert.status,
        alertLine: alert.alertLine,
        unavailable: alert.unavailable,
        errorMessage: alert.rawMessage,
      });
    }
  }

  const lastFailure = failures[failures.length - 1];
  return {
    parsed: null,
    provider: 'none',
    model: null,
    warning: lastFailure?.alertLine ?? 'Gemini practical generation failed.',
    inputTokens: 0,
    outputTokens: 0,
    retriedWithFast: failures.length > 1,
    failures,
    lastError: lastFailure?.errorMessage ?? 'Gemini practical generation failed.',
  };
}

/**
 * Runs Gemini Flash-Lite ONLY (never Claude) for low-cost summaries and astro-adjacent tasks.
 */
export async function runGeminiFlashLiteJson(params: {
  systemPrompt: string;
  userPrompt: string;
  maxOutputTokens?: number;
  geminiSchema?: Record<string, unknown>;
  geminiCaller?: JsonModelCaller;
}): Promise<{
  parsed: unknown | null;
  provider: 'gemini' | 'none';
  model: string | null;
  warning: string | null;
  inputTokens: number;
  outputTokens: number;
}> {
  const fastModel = getGeminiFastModel();
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const maxOut = params.maxOutputTokens ?? 250;
  const geminiFn: JsonModelCaller | null = params.geminiCaller
    ? params.geminiCaller
    : geminiKey
      ? (sys, usr) =>
          callGeminiJson(
            sys,
            usr,
            geminiKey,
            params.geminiSchema,
            maxOut,
            fastModel
          )
      : null;

  if (!geminiFn) {
    return {
      parsed: null,
      provider: 'none',
      model: null,
      warning: 'No GEMINI_API_KEY configured.',
      inputTokens: 0,
      outputTokens: 0,
    };
  }

  try {
    const gemRes = await geminiFn(params.systemPrompt, params.userPrompt);
    const inputTokens =
      typeof gemRes.inputTokens === 'number'
        ? gemRes.inputTokens
        : estimateTokensFromText(`${params.systemPrompt}\n${params.userPrompt}`);
    const outputTokens =
      typeof gemRes.outputTokens === 'number'
        ? gemRes.outputTokens
        : estimateTokensFromText(JSON.stringify(gemRes.parsed ?? {}));
    return {
      parsed: gemRes.parsed,
      provider: 'gemini',
      model: gemRes.model || fastModel,
      warning: null,
      inputTokens,
      outputTokens,
    };
  } catch (gemErr) {
    const alert = logAiModelUnavailableAlert('gemini', fastModel, gemErr);
    return {
      parsed: null,
      provider: 'none',
      model: null,
      warning: `${alert.alertLine} (${extractAiErrorStatus(gemErr).rawMessage})`,
      inputTokens: 0,
      outputTokens: 0,
    };
  }
}

/**
 * Legacy helper preserved for backwards-compatible callers/tests: runs configured CLAUDE_MODEL
 * with CLAUDE_FAST_MODEL retry and optional Gemini caller fallback only if explicitly passed.
 */
export async function runClaudeFirstJson(params: {
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
  geminiSchema?: Record<string, unknown>;
  claudeCaller?: JsonModelCaller;
  claudeFastCaller?: JsonModelCaller;
  geminiCaller?: JsonModelCaller;
}): Promise<{
  parsed: unknown | null;
  provider: 'claude' | 'gemini' | 'none';
  model: string | null;
  warning: string | null;
  inputTokens: number;
  outputTokens: number;
  claudeAttempted: boolean;
  geminiAttempted: boolean;
  fellBackFromClaude: boolean;
  claudeError: string | null;
  geminiError: string | null;
  failures: ProviderAttemptFailure[];
}> {
  const anthropicKey = process.env.ANTHROPIC_API_KEY?.trim();
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const maxOut = params.maxTokens ?? 1200;
  const claudePrimary = getClaudeModel();
  const geminiFast = getGeminiFastModel();

  if (params.claudeCaller || anthropicKey) {
    const claudeRes = await runClaudePracticalJson({
      systemPrompt: params.systemPrompt,
      userPrompt: params.userPrompt,
      maxTokens: maxOut,
      claudeCaller: params.claudeCaller,
      claudeFastCaller: params.claudeFastCaller,
    });
    if (claudeRes.parsed && claudeRes.provider === 'claude') {
      return {
        parsed: claudeRes.parsed,
        provider: 'claude',
        model: claudeRes.model || claudePrimary,
        warning: claudeRes.warning,
        inputTokens: claudeRes.inputTokens,
        outputTokens: claudeRes.outputTokens,
        claudeAttempted: true,
        geminiAttempted: false,
        fellBackFromClaude: false,
        claudeError: null,
        geminiError: null,
        failures: claudeRes.failures,
      };
    }

    if (params.geminiCaller) {
      try {
        const gemRes = await params.geminiCaller(params.systemPrompt, params.userPrompt);
        const inputTokens =
          typeof gemRes.inputTokens === 'number'
            ? gemRes.inputTokens
            : estimateTokensFromText(`${params.systemPrompt}\n${params.userPrompt}`);
        const outputTokens =
          typeof gemRes.outputTokens === 'number'
            ? gemRes.outputTokens
            : estimateTokensFromText(JSON.stringify(gemRes.parsed ?? {}));
        return {
          parsed: gemRes.parsed,
          provider: 'gemini',
          model: gemRes.model || geminiFast,
          warning: `Claude failed (${claudeRes.lastError ?? 'error'}); fell back to Gemini.`,
          inputTokens,
          outputTokens,
          claudeAttempted: true,
          geminiAttempted: true,
          fellBackFromClaude: true,
          claudeError: claudeRes.lastError,
          geminiError: null,
          failures: claudeRes.failures,
        };
      } catch (gemErr) {
        const alert = logAiModelUnavailableAlert('gemini', geminiFast, gemErr);
        return {
          parsed: null,
          provider: 'none',
          model: null,
          warning: `Claude failed (${claudeRes.lastError}) and Gemini fallback failed (${alert.rawMessage}).`,
          inputTokens: 0,
          outputTokens: 0,
          claudeAttempted: true,
          geminiAttempted: true,
          fellBackFromClaude: true,
          claudeError: claudeRes.lastError,
          geminiError: alert.rawMessage,
          failures: [
            ...claudeRes.failures,
            {
              provider: 'gemini',
              model: geminiFast,
              status: alert.status,
              alertLine: alert.alertLine,
              unavailable: alert.unavailable,
              errorMessage: alert.rawMessage,
            },
          ],
        };
      }
    }

    return {
      parsed: null,
      provider: 'none',
      model: null,
      warning: claudeRes.warning ?? 'Claude failed.',
      inputTokens: 0,
      outputTokens: 0,
      claudeAttempted: true,
      geminiAttempted: false,
      fellBackFromClaude: false,
      claudeError: claudeRes.lastError,
      geminiError: null,
      failures: claudeRes.failures,
    };
  }

  if (params.geminiCaller || geminiKey) {
    const gemRun = await runGeminiAstroJson({
      systemPrompt: params.systemPrompt,
      userPrompt: params.userPrompt,
      maxOutputTokens: maxOut,
      geminiSchema: params.geminiSchema,
      preferFastOnly: true,
      geminiCaller: params.geminiCaller,
    });
    if (gemRun.parsed && gemRun.provider === 'gemini') {
      return {
        parsed: gemRun.parsed,
        provider: 'gemini',
        model: gemRun.model || geminiFast,
        warning: gemRun.warning,
        inputTokens: gemRun.inputTokens,
        outputTokens: gemRun.outputTokens,
        claudeAttempted: false,
        geminiAttempted: true,
        fellBackFromClaude: false,
        claudeError: null,
        geminiError: null,
        failures: gemRun.failures,
      };
    }
    return {
      parsed: null,
      provider: 'none',
      model: null,
      warning: gemRun.warning,
      inputTokens: 0,
      outputTokens: 0,
      claudeAttempted: false,
      geminiAttempted: true,
      fellBackFromClaude: false,
      claudeError: null,
      geminiError: gemRun.lastError,
      failures: gemRun.failures,
    };
  }

  return {
    parsed: null,
    provider: 'none',
    model: null,
    warning: 'No ANTHROPIC_API_KEY or GEMINI_API_KEY configured.',
    inputTokens: 0,
    outputTokens: 0,
    claudeAttempted: false,
    geminiAttempted: false,
    fellBackFromClaude: false,
    claudeError: 'No ANTHROPIC_API_KEY configured.',
    geminiError: 'No GEMINI_API_KEY configured.',
    failures: [],
  };
}
