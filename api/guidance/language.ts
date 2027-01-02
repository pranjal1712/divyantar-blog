import {GoogleGenAI} from '@google/genai';
import type {LanguageCode} from '../../src/types/divtara.ts';
import {
  buildGeminiGenerationConfig,
  extractGeminiResponseText,
  getGeminiFastModel,
} from '../ai/config.ts';

export function normalizeLanguage(raw: unknown): LanguageCode {
  if (raw === 'hinglish' || raw === 'hi' || raw === 'en') {
    return raw;
  }
  return 'en';
}

const DEVANAGARI_CHAR_RE = /[\u0900-\u097F]/g;

/**
 * Banned brochure / AI-slop words and phrases across all copy and generated answers.
 * Note: "unlock" is only permitted on actual payment/unlock buttons in UI, never in prose.
 */
export const BANNED_COPY_WORDS: readonly string[] = [
  'seamless',
  'elevate',
  'unlock',
  'journey',
  'empower',
  'holistic',
  'transparent',
  'clarity',
  'insights',
  'tailored',
  'delve',
  'navigate',
  'embark',
  'cutting-edge',
  'data-based',
  'robust',
  'zero hidden fees',
];

export const BANNED_COPY_PATTERN =
  /\b(?:seamless|elevate|elevated|elevating|journey|journeys|empower|empowered|empowering|holistic|transparent|transparency|clarity|insights?|tailored|delve|delving|navigate|navigating|embark|embarking|cutting-edge|data-based|robust|zero\s+hidden\s+fees)\b|\bbuilt\s+for\s+[^.,;!?]{2,50},\s*never\b|\bnot\s+just\s+[^.,;!?]{2,50}\s+but\b/i;

export const FILLER_OPENER_PATTERN =
  /^\s*(?:great\s+question|that'?s\s+a\s+great\s+question|thank\s+you\s+for\s+asking|based\s+on\s+your\s+chart,\s*here\s+are\s+some\s+insights?|here\s+are\s+some\s+insights?|bahut\s+achha\s+sawaal|अच्छा\s+सवाल\s+है)/i;

/**
 * High-confidence Roman-script Hindi/Hinglish markers (never collide with plain English words).
 */
const STRONG_HINGLISH_MARKERS =
  /\b(kya|kab|kaise|kyun|kyu|kyuki|kyunki|mera|meri|mere|aapka|aapki|aapke|mujhe|mujhko|mujhse|humara|hamara|hoga|hogi|honge|karu|karun|karni|karna|chahiye|shaadi|shadi|naukri|paisa|paise|rishta|rishte|gharwale|parivar|parivaar|batao|bataiye|samajh|nahi|nahin|abhi|theek|thik|kaam|milegi|milega|kismat|naseeb|rukawat|ruka|sahi|galat|baat|pehle|baad|saal|mahine|mahina|bohot|bahut|lekin|lagta|lagti|raha|rahi|rahe|bhai|dost|pati|patni|pyaar|pyar|padhai|bachche|mummy|papa|behen|chhod|chhodu|badlu|badalna|lene|lena|dena|aaj|kal|parson|kuch|sab|zyada|kam|behtar|tak|mein|se|ko|ka|ki|ke|hai|hain|hoon|hu|tha|thi|yaar|arre|achha|accha|bilkul|pakka|zaroor|jaldi|dheere|mushkil|aasan|faisla|samay|waqt|karein|sambhal|taiyaari|taiyari|sawaal|aadhar)\b/gi;

/**
 * Unambiguous Roman-script Hinglish words that must NEVER leak into English output.
 * Carefully curated so ZERO entries collide with valid English words.
 */
const STRICT_ENGLISH_LEAK_HINGLISH_RE =
  /\b(hai|hain|karein|karna|karo|karu|karun|karni|achha|accha|achhe|samay|sambhal|mahine|mahina|mahinon|aap|aapka|aapki|aapke|parivaar|parivar|kab|kya|kaise|kyun|kyu|kyunki|taiyaari|taiyari|sawaal|sawaalon|aadhar|baat|hoga|hogi|honge|nahi|nahin|mein|aur|zyada|thoda|behtar|dhyan|rakhein|taalein|rishta|rishte|paisa|paise|sehat|khidki|naukri|shaadi|shadi|waqt|faisla|jawaab|pehle|baad|chahiye|batao|bataiye|kismat|rukawat|kaam|milega|milegi|saal|hafta|hafte|abhi|theek|thik|dheere|jaldi|pakka|zaroor|zaroori|bilkul|dost|gharwale|padhai|mushkil|aasan|agla|agle|chhoti|badi|seedha|dikhata|banta|jaaye|khulega|bharosa|maamle|udhaar|kharch|bachat|nivesh|jaankari|aaj|parson|bohot|bahut|lekin|lagta|lagti|raha|rahi|rahe|mera|meri|mere|mujhe|mujhko|humara|hamara|sahi|galat)\b/gi;

const HINGLISH_PROSE_MARKERS =
  /\b(kya|kab|kaise|kyun|kyu|kyuki|kyunki|mera|meri|mere|aap|aapka|aapki|aapke|apna|apni|apne|mujhe|mujhko|mujhse|humara|hamara|hoga|hogi|honge|hota|hoti|hote|karu|karun|karni|karna|karne|karein|karta|karti|karte|chahiye|shaadi|shadi|naukri|paisa|paise|rishta|rishte|rishton|gharwale|parivar|parivaar|ghar|batao|bataiye|samajh|samjhein|nahi|nahin|abhi|theek|thik|kaam|milegi|milega|milta|milti|milte|kismat|naseeb|rukawat|ruka|sahi|galat|baat|baaton|pehle|baad|saal|mahine|mahina|mahinon|hafta|hafte|bohot|bahut|lekin|par|magar|aur|ya|toh|agar|phir|bhi|taaki|jab|tab|jahan|wahan|yeh|ye|woh|wo|unhe|unke|unka|unki|unko|kisi|kis|kin|kaunsa|kaunsi|kaun|lagta|lagti|lagte|raha|rahi|rahe|bhai|dost|pati|patni|pyaar|pyar|padhai|bachche|mummy|papa|behen|chhod|chhodu|chhodein|chhodne|badlu|badalna|badlein|lene|lena|lein|dena|dein|aaj|kal|parson|kuch|sab|saare|sabse|zyada|kam|behtar|tak|mein|se|ko|ka|ki|ke|hai|hain|hoon|hu|tha|thi|yaar|arre|achha|accha|achhe|bilkul|pakka|pakki|zaroor|zaroori|jaldi|dheere|mushkil|aasan|faisla|samay|waqt|mat|sirf|bina|saath|rakhein|rakhna|rakhne|bachein|bachna|dikhata|dikhate|dikhta|dikhti|banta|banti|jaaye|jaayein|bolein|bolne|bhoolein|badhayein|badhna|badhne|banayein|banne|lagayein|taiyaari|taiyari|dhyan|agle|agla|pichle|chhoti|badi|bada|bade|naye|nayi|purane|seedha|jawaab|kundli|bhav|grah|sambhal|tikein|tickein|atke|bikhrayein|sawaal|sawaalon|baahar|andar|aaram|khul|khulega|khulne|bharosa|maamle|udhaar|kharche|kharch|bachat|nivesh|adhoore|adhoori|jaankari|doosron|pehli|doosri|dono|ek|do|teen|paanch|taalein|khidki|sehat|aadhar)\b/gi;

const UNAMBIGUOUS_SINGLE_HINGLISH_RE =
  /\b(kya|kab|kaise|kyun|kyu|mera|meri|mere|aapka|aapki|mujhe|hoga|hogi|karu|karun|chahiye|shaadi|shadi|naukri|paisa|paise|rishta|gharwale|batao|bataiye|nahi|nahin|milegi|milega|kismat|rukawat|padhai|faisla|samay|waqt|behtar|chhodu|badlu|karein|sambhal|taiyaari|parivaar|sawaal)\b/i;

/**
 * Allowed Latin tokens inside Hindi (Devanagari) output: brand name, currency/codes, URLs, placeholders.
 */
const ALLOWED_LATIN_IN_HI_RE =
  /https?:\/\/\S+|\{\{[A-Za-z0-9_]+\}\}|\b(?:Divyantar|UPI|INR|EMI|PDF|IST|HR|SIP|OTP|IT|AI|Tele-MANAS|D-9|D-10|KP|Q[1-4]|AM|PM)\b/gi;

/**
 * Detects whether a user's question/text is written in Hindi (Devanagari),
 * Hinglish (Roman Hindi + English mix), or English.
 */
export function detectTextLanguage(text: string): LanguageCode {
  const cleaned = (text ?? '').trim();
  if (!cleaned) return 'en';

  const devaMatches = cleaned.match(DEVANAGARI_CHAR_RE);
  if (devaMatches && devaMatches.length >= 2) {
    return 'hi';
  }

  STRONG_HINGLISH_MARKERS.lastIndex = 0;
  const matches = cleaned.match(STRONG_HINGLISH_MARKERS) ?? [];
  const uniqueHits = new Set(matches.map((m) => m.toLowerCase()));

  if (uniqueHits.size >= 2) {
    return 'hinglish';
  }
  if (uniqueHits.size === 1 && UNAMBIGUOUS_SINGLE_HINGLISH_RE.test(cleaned)) {
    return 'hinglish';
  }

  return 'en';
}

/**
 * Resolves the reply language for Ask Divyantar:
 * - If the user writes in Hindi (Devanagari) -> reply in Hindi ('hi') even if profile is English.
 * - If the user writes in Hinglish -> reply in Hinglish ('hinglish') even if profile is English.
 * - Otherwise -> use the user's saved profile language (default 'en').
 */
export function resolveAskReplyLanguage(
  question: string,
  profileLanguage?: LanguageCode | null
): LanguageCode {
  const detected = detectTextLanguage(question);
  if (detected === 'hi') return 'hi';
  if (detected === 'hinglish') return 'hinglish';
  return normalizeLanguage(profileLanguage);
}

export interface OutputLanguageValidationResult {
  valid: boolean;
  detectedLanguage: LanguageCode;
  devaRatio?: number;
  reason?: string;
}

/**
 * Strict post-generation language validator:
 * - 'hi': >= 85% of non-brand alphabetic characters must be Devanagari.
 * - 'en': ZERO Devanagari characters and ZERO common Hinglish words.
 * - 'hinglish': ZERO Devanagari characters and NO pure-English paragraphs.
 */
export function validateModelOutputLanguage(
  text: string,
  targetLanguage: LanguageCode
): OutputLanguageValidationResult {
  const cleaned = (text ?? '').trim();
  const target = normalizeLanguage(targetLanguage);
  if (!cleaned) {
    return {valid: true, detectedLanguage: target};
  }

  const devaMatches = cleaned.match(DEVANAGARI_CHAR_RE) ?? [];
  const devaCount = devaMatches.length;

  if (target === 'en') {
    if (devaCount > 0) {
      return {
        valid: false,
        detectedLanguage: 'hi',
        reason: `Devanagari script leaked into English output (${devaCount} chars)`,
      };
    }
    STRICT_ENGLISH_LEAK_HINGLISH_RE.lastIndex = 0;
    const hinglishHits = cleaned.match(STRICT_ENGLISH_LEAK_HINGLISH_RE) ?? [];
    if (hinglishHits.length > 0) {
      const uniqueHinglish = Array.from(new Set(hinglishHits.map((m) => m.toLowerCase())));
      return {
        valid: false,
        detectedLanguage: 'hinglish',
        reason: `Hinglish word leaked into English output (${uniqueHinglish.slice(0, 4).join(', ')})`,
      };
    }
    return {valid: true, detectedLanguage: 'en'};
  }

  if (target === 'hinglish') {
    if (devaCount > 0) {
      return {
        valid: false,
        detectedLanguage: 'hi',
        reason: `Devanagari script leaked into Hinglish output (${devaCount} chars)`,
      };
    }
    const paragraphs = cleaned
      .split(/\n+/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0);
    for (const para of paragraphs) {
      const words = para.split(/\s+/).filter((w) => /[A-Za-z]/.test(w));
      if (words.length >= 8) {
        HINGLISH_PROSE_MARKERS.lastIndex = 0;
        const hinglishHits = para.match(HINGLISH_PROSE_MARKERS) ?? [];
        if (hinglishHits.length === 0) {
          return {
            valid: false,
            detectedLanguage: 'en',
            reason: `Pure English paragraph drifted into Hinglish output (${words.length} words, 0 Hinglish markers)`,
          };
        }
      }
    }
    return {valid: true, detectedLanguage: 'hinglish'};
  }

  // target === 'hi': >= 85% Devanagari characters after excluding allowed brand/code tokens
  const stripped = cleaned.replace(ALLOWED_LATIN_IN_HI_RE, ' ');
  const strippedDeva = (stripped.match(DEVANAGARI_CHAR_RE) ?? []).length;
  const strippedLatin = (stripped.match(/[A-Za-z]/g) ?? []).length;
  const totalAlpha = strippedDeva + strippedLatin;

  if (totalAlpha === 0) {
    return {valid: true, detectedLanguage: 'hi', devaRatio: 1};
  }

  const devaRatio = strippedDeva / totalAlpha;
  if (devaRatio < 0.85) {
    return {
      valid: false,
      detectedLanguage: strippedDeva === 0 ? detectTextLanguage(cleaned) : 'hinglish',
      devaRatio,
      reason: `Hindi Devanagari share below 85% (${Math.round(devaRatio * 100)}%)`,
    };
  }

  return {valid: true, detectedLanguage: 'hi', devaRatio};
}

// =========================================================================
// CATEGORY-ONLY LANGUAGE VALIDATION FAILURE LOGGING (ZERO TEXT / ZERO PII)
// =========================================================================

export type LanguageValidationCategory =
  | 'ask_astro'
  | 'ask_practical'
  | 'ask_followup'
  | 'daily_note'
  | 'daily_headline'
  | 'monthly_report'
  | 'yearly_report'
  | 'couple_report'
  | 'disha'
  | 'general';

export interface LanguageValidationFailureLogEntry {
  category: LanguageValidationCategory;
  targetLanguage: LanguageCode;
  stage: 'initial' | 'retry' | 'translate';
  timestamp: string;
}

const languageValidationFailureLogs: LanguageValidationFailureLogEntry[] = [];

export function logLanguageValidationFailure(
  category: LanguageValidationCategory,
  targetLanguage: LanguageCode,
  stage: 'initial' | 'retry' | 'translate' = 'initial'
): void {
  const entry: LanguageValidationFailureLogEntry = {
    category,
    targetLanguage: normalizeLanguage(targetLanguage),
    stage,
    timestamp: new Date().toISOString(),
  };
  languageValidationFailureLogs.push(entry);
  if (languageValidationFailureLogs.length > 500) {
    languageValidationFailureLogs.shift();
  }
  if (!process.env.VITEST) {
    console.warn(
      `[language_validation_failure] category=${entry.category} target=${entry.targetLanguage} stage=${entry.stage}`
    );
  }
}

export function getLanguageValidationFailureLogs(): LanguageValidationFailureLogEntry[] {
  return [...languageValidationFailureLogs];
}

export function resetLanguageValidationFailureLogsForTest(): void {
  languageValidationFailureLogs.length = 0;
}

// =========================================================================
// JSON FIELD-LEVEL VALIDATOR + REGENERATE-ONCE + TRANSLATE-FAILED-FIELDS FALLBACK
// =========================================================================

const TECHNICAL_SKIP_KEYS = new Set([
  'id',
  'uid',
  'status',
  'area',
  'areaKey',
  'pillar',
  'language',
  'profileId',
  'monthKey',
  'dateIst',
  'verdictChip',
  'key',
  'color',
  'intent',
  'factIds',
  'model',
  'source',
  'cachedAt',
  'createdAt',
  'updatedAt',
  'url',
  'href',
  'evidenceId',
  'startDate',
  'endDate',
  'mahaStartDate',
  'mahaEndDate',
  'date',
  'time',
  'score',
  'tier',
  'band',
  'quality',
  'slug',
  'route',
  'relation',
  'kootaKey',
  'profileName',
  'partnerName',
  'userName',
]);

function isTechnicalValue(val: string): boolean {
  const s = val.trim();
  if (!s) return true;
  if (/^\d{4}-\d{2}(?:-\d{2})?(?:T.*)?$/.test(s)) return true;
  if (/^\d{1,2}:\d{2}(?:\s*[AP]M)?$/i.test(s)) return true;
  if (/^[₹$€]?\d[\d.,\s/%+-]*$/.test(s)) return true;
  if (/^https?:\/\//.test(s)) return true;
  if (/^[a-z0-9_:-]+$/.test(s) && !/\s/.test(s) && s.includes('_')) return true;
  return false;
}

export interface JsonFieldsLanguageValidationResult {
  valid: boolean;
  failedPaths: string[];
  failedFields: Record<string, string>;
}

export function validateJsonFieldsLanguage(
  value: unknown,
  targetLanguage: LanguageCode,
  skipKeys: Set<string> = TECHNICAL_SKIP_KEYS
): JsonFieldsLanguageValidationResult {
  const target = normalizeLanguage(targetLanguage);
  const failedFields: Record<string, string> = {};

  const walk = (node: unknown, path: string, keyName?: string) => {
    if (keyName && skipKeys.has(keyName)) return;
    if (typeof node === 'string') {
      if (isTechnicalValue(node)) return;
      const res = validateModelOutputLanguage(node, target);
      if (!res.valid) {
        failedFields[path || '$'] = node;
      }
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((item, idx) => walk(item, `${path}[${idx}]`));
      return;
    }
    if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        walk(v, path ? `${path}.${k}` : k, k);
      }
    }
  };

  walk(value, '');
  const failedPaths = Object.keys(failedFields);
  return {
    valid: failedPaths.length === 0,
    failedPaths,
    failedFields,
  };
}

function setValueAtPath(root: unknown, path: string, newValue: string): unknown {
  if (path === '$' || !path) return newValue;
  const clone = structuredClone(root);
  const tokens: Array<string | number> = [];
  const re = /([^.[\]]+)|\[(\d+)\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(path)) !== null) {
    if (m[1] !== undefined) tokens.push(m[1]);
    else if (m[2] !== undefined) tokens.push(Number.parseInt(m[2], 10));
  }
  let cur: unknown = clone;
  for (let i = 0; i < tokens.length - 1; i++) {
    const tok = tokens[i];
    if (cur && typeof cur === 'object' && tok in (cur as Record<string | number, unknown>)) {
      cur = (cur as Record<string | number, unknown>)[tok];
    } else {
      return clone;
    }
  }
  const last = tokens[tokens.length - 1];
  if (cur && typeof cur === 'object' && last !== undefined) {
    (cur as Record<string | number, unknown>)[last] = newValue;
  }
  return clone;
}

export type FieldTranslatorFn = (
  failedFields: Record<string, string>,
  targetLanguage: LanguageCode
) => Promise<Record<string, string> | null>;

/**
 * Default Gemini translation pass for ONLY the fields that failed language validation.
 */
export async function translateFailedFieldsWithGemini(
  failedFields: Record<string, string>,
  targetLanguage: LanguageCode
): Promise<Record<string, string> | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || process.env.VITEST || Object.keys(failedFields).length === 0) {
    return null;
  }
  const lang = normalizeLanguage(targetLanguage);
  const targetDesc =
    lang === 'hi'
      ? 'natural everyday Hindi in Devanagari script (हिन्दी). Keep only brand name Divyantar and ₹ numbers as-is. Every other word MUST be in Devanagari.'
      : lang === 'hinglish'
        ? 'natural spoken Indian Hinglish in Roman script ONLY (ZERO Devanagari, NO pure English sentences).'
        : 'clear, plain English (ZERO Devanagari and ZERO Hindi/Hinglish words).';

  try {
    const ai = new GoogleGenAI({apiKey});
    const model = getGeminiFastModel();
    const response = await ai.models.generateContent({
      model,
      contents: `Translate EVERY string value in this JSON object into ${targetDesc} Preserve exact JSON keys, meaning, dates, and ₹ prices. Return valid JSON ONLY.\n${JSON.stringify(failedFields)}`,
      config: buildGeminiGenerationConfig(model, {
        systemInstruction:
          'You are a careful editor translating JSON field values into a single target language with zero mixed-language leaks and zero em dashes.',
        responseMimeType: 'application/json',
        maxOutputTokens: 800,
      }),
    });
    const raw = extractGeminiResponseText(response, model, 'LanguageTranslatePass');
    const cleaned = raw
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const key of Object.keys(failedFields)) {
      if (typeof parsed[key] === 'string' && parsed[key].trim()) {
        out[key] = (parsed[key] as string).trim();
      }
    }
    return Object.keys(out).length > 0 ? out : null;
  } catch {
    return null;
  }
}

export interface EnsureOutputLanguageResult<T> {
  data: T | null;
  valid: boolean;
  retried: boolean;
  translated: boolean;
  failedPaths: string[];
}

/**
 * Enforces target language on model output:
 * 1) Validate initial output.
 * 2) If invalid, log category-only failure and regenerate ONCE.
 * 3) If still invalid, log category-only failure and run a translation pass for ONLY failed fields.
 */
export async function ensureOutputLanguageWithFallback<T>(params: {
  targetLanguage: LanguageCode;
  category: LanguageValidationCategory;
  generate: (attempt: 0 | 1) => Promise<T | null>;
  translateFields?: FieldTranslatorFn;
  skipKeys?: Set<string>;
}): Promise<EnsureOutputLanguageResult<T>> {
  const target = normalizeLanguage(params.targetLanguage);
  const translator = params.translateFields ?? translateFailedFieldsWithGemini;

  const first = await params.generate(0);
  if (first === null || first === undefined) {
    return {data: null, valid: false, retried: false, translated: false, failedPaths: []};
  }
  const check1 = validateJsonFieldsLanguage(first, target, params.skipKeys);
  if (check1.valid) {
    return {data: first, valid: true, retried: false, translated: false, failedPaths: []};
  }

  logLanguageValidationFailure(params.category, target, 'initial');

  const second = await params.generate(1);
  const working = second !== null && second !== undefined ? second : first;
  const check2 = validateJsonFieldsLanguage(working, target, params.skipKeys);
  if (check2.valid) {
    return {data: working, valid: true, retried: true, translated: false, failedPaths: []};
  }

  logLanguageValidationFailure(params.category, target, 'retry');

  const translatedMap = await translator(check2.failedFields, target);
  if (translatedMap && Object.keys(translatedMap).length > 0) {
    let patched: unknown = working;
    for (const [path, val] of Object.entries(translatedMap)) {
      if (typeof val === 'string' && val.trim()) {
        patched = setValueAtPath(patched, path, val.trim());
      }
    }
    const check3 = validateJsonFieldsLanguage(patched, target, params.skipKeys);
    if (!check3.valid) {
      logLanguageValidationFailure(params.category, target, 'translate');
    }
    return {
      data: patched as T,
      valid: check3.valid,
      retried: true,
      translated: true,
      failedPaths: check3.failedPaths,
    };
  }

  logLanguageValidationFailure(params.category, target, 'translate');
  return {
    data: working,
    valid: false,
    retried: true,
    translated: false,
    failedPaths: check2.failedPaths,
  };
}

// =========================================================================
// HUMAN ASTROLOGER VOICE & PROMPT INSTRUCTION BLOCKS
// =========================================================================

export const LANGUAGE_STYLE_EXAMPLES: Record<LanguageCode, [string, string]> = {
  en: [
    'Use only the Moon sign and life-period dates from the chart block. Follow with one concrete step, like asking HR in writing for the fixed take-home pay and buyout terms.',
    'Before saying yes or no, put both offers next to your monthly EMI on one sheet tonight. Do not resign until you have the signed letter.',
  ],
  hinglish: [
    'Chart block mein diye gaye Moon sign aur current period dates hi use karein, aur phir ek simple practical step dein jaise HR se written salary breakup maangna.',
    'Haan ya na bolne se pehle aaj raat ek sheet par dono offers ka in-hand pay aur monthly EMI compare kar lijiye. Written letter ke bina resign mat kijiye.',
  ],
  hi: [
    'केवल चार्ट डेटा में दी गई चंद्र राशि और अवधि की तारीखें लिखें, फिर एक सरल कदम सुझाएँ।',
    'हाँ या ना कहने से पहले आज रात एक कागज़ पर दोनों ऑफ़र की इन-हैंड सैलरी और मासिक ईएमआई की तुलना करें। लिखित पुष्टि के बिना इस्तीफ़ा न दें।',
  ],
};

export function buildHumanAstrologerStyleBlock(language: LanguageCode): string {
  const lang = normalizeLanguage(language);
  const pronounHint =
    lang === 'hi'
      ? 'Address the reader directly as "आप" in warm, everyday spoken Hindi.'
      : lang === 'hinglish'
        ? 'Address the reader directly as "aap" in warm, natural spoken Hinglish.'
        : 'Address the reader directly as "you" in plain, warm English.';

  return `HUMAN VOICE & ANTI-SLOP RULES (MANDATORY):
- Write like a thoughtful human astrologer speaking directly to one person. ${pronounHint}
- Use short sentences, short paragraphs, concrete dates, and specific actions.
- NEVER open with filler like "Great question", "That's a great question", "Thank you for asking", or "Based on your chart, here are some insights". Start directly with the person's situation or timing.
- NEVER use these banned words or phrases anywhere: seamless, elevate, unlock, journey, empower, holistic, transparent, clarity, insights, tailored, delve, navigate, embark, cutting-edge, data-based, robust, zero hidden fees, "built for X, never Y", "not just X but Y".
- NEVER use em dashes (—). Use a period, comma, or colon instead.
- Avoid stacked adjectives and repetitive three-item lists.
- JSON keys stay in exact English as specified; EVERY string value in the JSON MUST be strictly in ${lang === 'hi' ? 'Hindi (Devanagari script)' : lang === 'hinglish' ? 'Hinglish (Roman script only, zero Devanagari, no pure English paragraphs)' : 'English (zero Hindi or Hinglish words)'}.`;
}

/**
 * Builds an explicit language + tone instruction block for Gemini prompts.
 */
export function buildLanguageInstructionBlock(language: LanguageCode): string {
  const lang = normalizeLanguage(language);
  const [ex1, ex2] = LANGUAGE_STYLE_EXAMPLES[lang];
  const humanBlock = buildHumanAstrologerStyleBlock(lang);

  if (lang === 'hinglish') {
    return `OUTPUT LANGUAGE (MANDATORY): NATURAL SPOKEN INDIAN HINGLISH (Roman script ONLY, ZERO Devanagari).
- Write like natural spoken Hinglish used by urban Indians (warm, direct, respectful "aap" tone). Every paragraph must read in Hinglish, never pure English.
- Keep chart terms simple and ONLY quote signs, planets, and dates explicitly provided in the user's chart block. Never invent or copy example signs or dates.
- NEVER use generic Hinglish cliches like "sab theek ho jayega", "kismat mein likha hai", "jo hota hai acche ke liye hota hai", "bhagwan bharose", "positive raho", or any dosha/remedy/gemstone/fear words.
- JSON keys MUST stay in exact English as specified; write ALL string VALUES in natural Hinglish.
${humanBlock}
STYLE EXAMPLES:
1) ${ex1}
2) ${ex2}`;
  }

  if (lang === 'hi') {
    return `OUTPUT LANGUAGE (MANDATORY): EVERYDAY HINDI IN DEVANAGARI SCRIPT (हिन्दी).
- Write in clear, calm, natural spoken Hindi ("आप" tone). At least 85% of letters must be in Devanagari. Use Devanagari for planet names (सूर्य, चंद्र, मंगल, बुध, गुरु, शुक्र, शनि, राहु, केतु), signs (मेष..मीन), months, and headings. Only brand name Divyantar and ₹ numbers may use Latin/digits.
- ONLY quote facts explicitly provided in the user's chart block. Never invent or copy example signs or dates.
- NEVER use generic Hindi cliches like "सब ठीक हो जाएगा", "किस्मत में लिखा है", "जो होता है अच्छे के लिए होता है", "भगवान भरोसे", "सकारात्मक रहो", or any dosha/remedy/gemstone/fear words.
- JSON keys MUST stay in exact English as specified; write ALL string VALUES in Hindi (Devanagari).
${humanBlock}
STYLE EXAMPLES:
1) ${ex1}
2) ${ex2}`;
  }

  return `OUTPUT LANGUAGE (MANDATORY): PLAIN, DIRECT ENGLISH (ZERO Hindi or Hinglish words, ZERO Devanagari).
- Keep chart terms simple and ONLY quote signs, planets, and dates explicitly provided in the user's chart block. Never invent or copy example signs or dates.
- Zero generic self-help cliches or astrology jargon.
- JSON keys MUST stay in exact English as specified; write ALL string VALUES in plain English.
${humanBlock}
STYLE EXAMPLES:
1) ${ex1}
2) ${ex2}`;
}

// =========================================================================
// SHARED SERVER-SIDE LOCALIZATION HELPERS (PLANETS, SIGNS, MONTHS, WEEKDAYS)
// =========================================================================

const PLANET_HI_MAP: Record<string, string> = {
  sun: 'सूर्य',
  moon: 'चंद्र',
  mars: 'मंगल',
  mercury: 'बुध',
  jupiter: 'गुरु',
  venus: 'शुक्र',
  saturn: 'शनि',
  rahu: 'राहु',
  ketu: 'केतु',
};

const SIGN_HI_MAP: Record<string, string> = {
  aries: 'मेष',
  taurus: 'वृषभ',
  gemini: 'मिथुन',
  cancer: 'कर्क',
  leo: 'सिंह',
  virgo: 'कन्या',
  libra: 'तुला',
  scorpio: 'वृश्चिक',
  sagittarius: 'धनु',
  capricorn: 'मकर',
  aquarius: 'कुंभ',
  pisces: 'मीन',
};

const NAKSHATRA_HI_MAP: Record<string, string> = {
  ashwini: 'अश्विनी',
  bharani: 'भरणी',
  krittika: 'कृत्तिका',
  rohini: 'रोहिणी',
  mrigashira: 'मृगशिरा',
  ardra: 'आर्द्रा',
  punarvasu: 'पुनर्वसु',
  pushya: 'पुष्य',
  ashlesha: 'आश्लेषा',
  magha: 'मघा',
  'purva phalguni': 'पूर्वा फाल्गुनी',
  'uttara phalguni': 'उत्तरा फाल्गुनी',
  hasta: 'हस्त',
  chitra: 'चित्रा',
  swati: 'स्वाती',
  vishakha: 'विशाखा',
  anuradha: 'अनुराधा',
  jyeshtha: 'ज्येष्ठा',
  mula: 'मूल',
  'purva ashadha': 'पूर्वाषाढ़ा',
  'uttara ashadha': 'उत्तराषाढ़ा',
  shravana: 'श्रवण',
  dhanishta: 'धनिष्ठा',
  shatabhisha: 'शतभिषा',
  'purva bhadrapada': 'पूर्वा भाद्रपद',
  'uttara bhadrapada': 'उत्तरा भाद्रपद',
  revati: 'रेवती',
};

export const SHORT_MONTHS_EN = [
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

export const SHORT_MONTHS_HI = [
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
] as const;

export const SHORT_WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const SHORT_WEEKDAYS_HI = ['रवि', 'सोम', 'मंगल', 'बुध', 'गुरु', 'शुक्र', 'शनि'] as const;

export function localizePlanetNameServer(planet: string | null | undefined, lang: LanguageCode): string {
  const clean = (planet ?? '').trim();
  if (!clean) return '';
  if (lang === 'hi') {
    return PLANET_HI_MAP[clean.toLowerCase()] ?? clean;
  }
  return clean;
}

export function localizeSignNameServer(sign: string | null | undefined, lang: LanguageCode): string {
  const clean = (sign ?? '').trim();
  if (!clean) return '';
  if (lang === 'hi') {
    return SIGN_HI_MAP[clean.toLowerCase()] ?? clean;
  }
  return clean;
}

export function localizeNakshatraNameServer(
  nakshatra: string | null | undefined,
  lang: LanguageCode
): string {
  const clean = (nakshatra ?? '').trim();
  if (!clean) return '';
  if (lang === 'hi') {
    return NAKSHATRA_HI_MAP[clean.toLowerCase()] ?? clean;
  }
  return clean;
}

export function localizeMonthShortServer(monthIndex0To11: number, lang: LanguageCode): string {
  const idx = ((monthIndex0To11 % 12) + 12) % 12;
  return lang === 'hi' ? SHORT_MONTHS_HI[idx] : SHORT_MONTHS_EN[idx];
}

export function localizeWeekdayShortServer(dayIndex0SunTo6Sat: number, lang: LanguageCode): string {
  const idx = ((dayIndex0SunTo6Sat % 7) + 7) % 7;
  return lang === 'hi' ? SHORT_WEEKDAYS_HI[idx] : SHORT_WEEKDAYS_EN[idx];
}

export function localizeDateRangeString(range: string, lang: LanguageCode): string {
  const clean = (range ?? '').trim();
  if (!clean || lang !== 'hi') return clean;
  const monthMap: Record<string, string> = {
    jan: 'जन',
    january: 'जनवरी',
    feb: 'फ़र',
    february: 'फ़रवरी',
    mar: 'मार्च',
    march: 'मार्च',
    apr: 'अप्रै',
    april: 'अप्रैल',
    may: 'मई',
    jun: 'जून',
    june: 'जून',
    jul: 'जुला',
    july: 'जुलाई',
    aug: 'अग',
    august: 'अगस्त',
    sep: 'सित',
    september: 'सितंबर',
    oct: 'अक्टू',
    october: 'अक्टूबर',
    nov: 'नव',
    november: 'नवंबर',
    dec: 'दिस',
    december: 'दिसंबर',
  };
  return clean.replace(
    /\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/gi,
    (m) => monthMap[m.toLowerCase()] ?? m
  );
}

/**
 * Multilingual banned generic clichés (English + Hinglish + Hindi).
 */
export const MULTILINGUAL_BANNED_GENERIC_PATTERN =
  /(\b(?:trust\s+the\s+process|believe\s+in\s+yourself|everything\s+happens\s+for\s+a\s+reason|stay\s+positive|the\s+universe(?:\s+(?:is|will|has|wants|guides|supports|aligns))?|manifest(?:ing)?\s+(?:your|abundance|success|love)|good\s+vibes|meant\s+to\s+be|follow\s+your\s+heart|things\s+will\s+fall\s+into\s+place|when\s+one\s+door\s+closes|you(?:'ve| have)\s+got\s+this|embrace\s+the\s+journey|cosmic\s+energy|divine\s+timing|align\s+with\s+the\s+cosmos|listen\s+to\s+your\s+inner\s+voice|positive\s+affirmations?|vibrate\s+higher|sab\s+theek\s+ho\s+jayega|sab\s+thik\s+ho\s+jayega|kismat\s+mein\s+likha\s+hai|kismat\s+me\s+likha\s+hai|kismat\s+ka\s+khel|bhagwan\s+bharose|jo\s+hota\s+hai\s+acche\s+ke\s+liye\s+hota\s+hai|waqt\s+sab\s+theek\s+kar\s+dega|positive\s+raho|tension\s+mat\s+lo\s+sab\s+ho\s+jayega|naseeb\s+mein\s+hoga\s+toh\s+milega|universe\s+aapke\s+saath\s+hai)\b|सब\s+ठीक\s+हो\s+जाएगा|किस्मत\s+में\s+लिखा\s+है|जो\s+होता\s+है\s+अच्छे\s+के\s+लिए\s+होता\s+है|भगवान\s+भरोसे|वक्त\s+सब\s+ठीक\s+कर\s+देगा|सकारात्मक\s+रहो|नसीब\s+में\s+होगा\s+तो\s+मिलेगा|ब्रह्मांड\s+आपके\s+साथ\s+है)/i;

/**
 * Multilingual fear / superstition / remedies / gemstone patterns (Hinglish + Hindi + English).
 */
export const MULTILINGUAL_FEAR_REMEDY_PATTERN =
  /(\b(?:kaal\s*sarp|manglik\s*dosh|shani\s*(?:dosh|ka\s+prakop|ki\s+dhatti|ki\s+nazar)|rahu\s*dosh|ketu\s*dosh|pitra\s*dosh|nazar\s+lagi|buri\s+nazar|kala\s+jadu|kaala\s+jaadu|tantra\s+mantra|totka|totke|upay\s+karo|ratna\s+pehno|neelam\s+pehno|pukhraj\s+pehno|moonga\s+pehno|gemstone\s+wear|wear\s+(?:a\s+)?(?:blue\s+sapphire|yellow\s+sapphire|emerald|coral|ruby|neelam|pukhraj|gomed|cat'?s\s+eye)|shanti\s+puja\s+karwao)\b|मंगल\s*दोष|मांगलिक\s*दोष|काल\s*सर्प|शनि\s*दोष|पितृ\s*दोष|राहु\s*दोष|नज़र\s*लगी|बुरी\s*नज़र|काला\s*जादू|तंत्र\s*मंत्र|टोटका|उपाय\s*करो|रत्न\s*पहनो|नीलम\s*पहनो|पुखराज\s*पहनो|शांति\s*पूजा\s*करवाओ)/i;

/**
 * Multilingual astrology system / raw technical jargon patterns (Hindi Devanagari + Hinglish).
 */
export const MULTILINGUAL_JARGON_PATTERN =
  /(वैदिक\s*ज्योतिष|ज्योतिष\s*शास्त्र|पराशरी|जैमिनी|अयनांश|लाहिड़ी|नक्षत्र|महादशा|अंतर्दशा|प्रत्यंतरदशा|दशा\s*चक्र|साढ़े\s*साती|तारा\s*बल|चंद्राष्टम|कुंडली\s*दोष|टैरो\s*कार्ड)/i;

/**
 * Multilingual guarantee / absolute prediction patterns (Hinglish + Hindi).
 */
export const MULTILINGUAL_GUARANTEE_PATTERN =
  /(\b(?:100%\s*pakka|pakka\s+(?:hoga|hogi|shaadi\s+hogi|naukri\s+milegi)|zaroor\s+hoga\s+hi|guaranteed\s+milega)\b|100%\s*पक्का|पक्का\s+होगा|निश्चित\s+रूप\s+से\s+होगा|गारंटी\s+है)/i;

export const DAILY_NOTE_PUSH_BY_LANG: Record<LanguageCode, {title: string; body: string}> = {
  en: {
    title: 'Divyantar',
    body: 'Anything important today? Check your timing first.',
  },
  hinglish: {
    title: 'Divyantar',
    body: 'Aaj kuch zaroori hai? Uska sahi timing dekh lein.',
  },
  hi: {
    title: 'Divyantar',
    body: 'आज कुछ ज़रूरी है? उसका सही समय जान लें।',
  },
};

export function getLocalizedWaFallbackBody(
  trigger: string,
  language: LanguageCode
): string | null {
  if (language === 'hinglish') {
    switch (trigger) {
      case 'plan_released':
        return 'Namaste {{name}}, aapki timing report Divyantar par ready hai. Aapke guide ne ise review kar liya hai. Yahan dekhein: {{appUrl}}';
      case 'call_scheduled':
        return 'Namaste {{name}}, {{guideName}} ke saath aapki Divyantar call {{scheduledAtIst}} par confirm ho gayi hai. Join link: {{meetLink}}';
      case 'call_reminder_2h':
        return 'Namaste {{name}}, chhota reminder: {{guideName}} ke saath aapki Divyantar call {{scheduledAtIst}} par hai (lagbhag 2 ghante mein). Link: {{meetLink}}';
      case 'day7_checkin':
        return 'Namaste {{name}}, aapki report ko 7 din ho gaye hain. Is hafte ke steps kaise rahe? Divyantar par update karein: {{appUrl}}';
      case 'day30_checkin':
        return 'Namaste {{name}}, aapki report ko 30 din ho gaye hain. Ab aapki situation kaisi hai? Apna agla step dekhein: {{appUrl}}';
      default:
        return null;
    }
  }
  if (language === 'hi') {
    switch (trigger) {
      case 'plan_released':
        return 'नमस्ते {{name}}, आपकी समय रिपोर्ट Divyantar पर तैयार है। आपके गाइड ने इसकी समीक्षा कर ली है। यहाँ देखें: {{appUrl}}';
      case 'call_scheduled':
        return 'नमस्ते {{name}}, {{guideName}} के साथ आपकी Divyantar कॉल {{scheduledAtIst}} पर तय हो गई है। जुड़ने का लिंक: {{meetLink}}';
      case 'call_reminder_2h':
        return 'नमस्ते {{name}}, छोटा रिमाइंडर: {{guideName}} के साथ आपकी Divyantar कॉल {{scheduledAtIst}} पर है (लगभग 2 घंटे में)। लिंक: {{meetLink}}';
      case 'day7_checkin':
        return 'नमस्ते {{name}}, आपकी रिपोर्ट को 7 दिन हो गए हैं। इस सप्ताह के कदम कैसे रहे? Divyantar पर लिखें: {{appUrl}}';
      case 'day30_checkin':
        return 'नमस्ते {{name}}, आपकी रिपोर्ट को 30 दिन हो गए हैं। अब आपकी स्थिति कैसी है? अगला कदम देखें: {{appUrl}}';
      default:
        return null;
    }
  }
  return null;
}

const EN_TO_HI_INLINE_TERMS: ReadonlyArray<[RegExp, string]> = [
  [/\bJanuary\b/gi, 'जनवरी'],
  [/\bFebruary\b/gi, 'फ़रवरी'],
  [/\bMarch\b/gi, 'मार्च'],
  [/\bApril\b/gi, 'अप्रैल'],
  [/\bJune\b/gi, 'जून'],
  [/\bJuly\b/gi, 'जुलाई'],
  [/\bAugust\b/gi, 'अगस्त'],
  [/\bSeptember\b/gi, 'सितंबर'],
  [/\bOctober\b/gi, 'अक्टूबर'],
  [/\bNovember\b/gi, 'नवंबर'],
  [/\bDecember\b/gi, 'दिसंबर'],
  [/\bJan\b/g, 'जनवरी'],
  [/\bFeb\b/g, 'फ़रवरी'],
  [/\bMar\b/g, 'मार्च'],
  [/\bApr\b/g, 'अप्रैल'],
  [/\bMay\b/g, 'मई'],
  [/\bJun\b/g, 'जून'],
  [/\bJul\b/g, 'जुलाई'],
  [/\bAug\b/g, 'अगस्त'],
  [/\bSept?\b/g, 'सितंबर'],
  [/\bOct\b/g, 'अक्टूबर'],
  [/\bNov\b/g, 'नवंबर'],
  [/\bDec\b/g, 'दिसंबर'],
  [/\bMonday\b/gi, 'सोमवार'],
  [/\bTuesday\b/gi, 'मंगलवार'],
  [/\bWednesday\b/gi, 'बुधवार'],
  [/\bThursday\b/gi, 'गुरुवार'],
  [/\bFriday\b/gi, 'शुक्रवार'],
  [/\bSaturday\b/gi, 'शनिवार'],
  [/\bSunday\b/gi, 'रविवार'],
  [/\bMon\b/g, 'सोम'],
  [/\bTue\b/g, 'मंगल'],
  [/\bWed\b/g, 'बुध'],
  [/\bThu\b/g, 'गुरु'],
  [/\bFri\b/g, 'शुक्र'],
  [/\bSat\b/g, 'शनि'],
  [/\bSun(?=\s+\d|\s*[·,])\b/g, 'रवि'],
  [/\bJupiter\b/gi, 'गुरु'],
  [/\bSaturn\b/gi, 'शनि'],
  [/\bMercury\b/gi, 'बुध'],
  [/\bVenus\b/gi, 'शुक्र'],
  [/\bMars\b/gi, 'मंगल'],
  [/\bMoon\b/gi, 'चन्द्र'],
  [/\bSun\b/gi, 'सूर्य'],
  [/\bRahu\b/gi, 'राहु'],
  [/\bKetu\b/gi, 'केतु'],
  [/\bAries\b/gi, 'मेष'],
  [/\bTaurus\b/gi, 'वृषभ'],
  [/\bGemini\b/gi, 'मिथुन'],
  [/\bCancer\b/gi, 'कर्क'],
  [/\bLeo\b/gi, 'सिंह'],
  [/\bVirgo\b/gi, 'कन्या'],
  [/\bLibra\b/gi, 'तुला'],
  [/\bScorpio\b/gi, 'वृश्चिक'],
  [/\bSagittarius\b/gi, 'धनु'],
  [/\bCapricorn\b/gi, 'मकर'],
  [/\bAquarius\b/gi, 'कुंभ'],
  [/\bPisces\b/gi, 'मीन'],
  [/\bcareer\b/gi, 'करियर'],
  [/\bjob\b/gi, 'नौकरी'],
  [/\bfinance\b/gi, 'पैसा'],
  [/\bmoney\b/gi, 'पैसा'],
  [/\bmarriage\b/gi, 'शादी'],
  [/\bhealth\b/gi, 'सेहत'],
  [/\bfamily\b/gi, 'परिवार'],
  [/\bwindow\b/gi, 'समय'],
  [/\bphase\b/gi, 'चरण'],
  [/\btransit\b/gi, 'गोचर'],
  [/\bdasha\b/gi, 'दशा'],
  [/\bsub-period\b/gi, 'उप-दशा'],
  [/\bearly\s+morning\b/gi, 'सुबह जल्दी'],
  [/\bmid-?morning\b/gi, 'सुबह मध्य'],
  [/\blate\s+morning\b/gi, 'सुबह देर से'],
  [/\blate\s+afternoon\b/gi, 'दोपहर बाद'],
  [/\bearly\s+evening\b/gi, 'शाम की शुरुआत'],
  [/\bmidday\b/gi, 'दोपहर'],
  [/\bnoon\b/gi, 'दोपहर'],
  [/\bmorning\b/gi, 'सुबह'],
  [/\bafternoon\b/gi, 'दोपहर'],
  [/\bevening\b/gi, 'शाम'],
  [/\bnight\b/gi, 'रात'],
  [/\bslot\b/gi, 'समय'],
  [/\btime\b/gi, 'समय'],
];

/**
 * Replaces stray English month, weekday, planet, sign, and basic timing words inside
 * Hindi Devanagari text so generated/fallback Hindi copy stays cleanly >= 85% Devanagari.
 */
export function localizeHindiInlineText(text: string): string {
  if (!text) return text;
  let out = text;
  for (const [re, hi] of EN_TO_HI_INLINE_TERMS) {
    out = out.replace(re, hi);
  }
  return out;
}

const HI_TO_EN_SHORT_MONTHS: ReadonlyArray<[RegExp, string]> = [
  [/जनवरी/g, 'Jan'],
  [/फ़रवरी|फरवरी/g, 'Feb'],
  [/मार्च/g, 'Mar'],
  [/अप्रैल|अप्रै/g, 'Apr'],
  [/मई/g, 'May'],
  [/जून/g, 'Jun'],
  [/जुलाई|जुल/g, 'Jul'],
  [/अगस्त/g, 'Aug'],
  [/सितंबर|सितम्बर|सित/g, 'Sep'],
  [/अक्टूबर|अक्तूबर|अक्टू/g, 'Oct'],
  [/नवंबर|नवम्बर|नव(?=\s*\d|\s*[-–])/g, 'Nov'],
  [/दिसंबर|दिसम्बर|दिस/g, 'Dec'],
  [/जन(?=\s*\d|\s*[-–])/g, 'Jan'],
  [/फ़र|फर(?=\s*\d|\s*[-–])/g, 'Feb'],
  [/अग(?=\s*\d|\s*[-–])/g, 'Aug'],
  [/सोमवार|सोम(?=\s+\d)/g, 'Mon'],
  [/मंगलवार|मंगल(?=\s+\d)/g, 'Tue'],
  [/बुधवार|बुध(?=\s+\d)/g, 'Wed'],
  [/गुरुवार|गुरु(?=\s+\d)/g, 'Thu'],
  [/शुक्रवार|शुक्र(?=\s+\d)/g, 'Fri'],
  [/शनिवार|शनि(?=\s+\d)/g, 'Sat'],
  [/रविवार|रवि(?=\s+\d)/g, 'Sun'],
  [/\s+से\s+/g, ' - '],
];

/**
 * Normalizes Hindi Devanagari month/weekday names back to short English tokens ONLY for
 * internal date-range parsing & timeline consistency validators.
 */
export function normalizeHindiMonthsToShortEnglish(text: string): string {
  if (!text || !/[\u0900-\u097F]/.test(text)) return text;
  let out = text;
  for (const [re, en] of HI_TO_EN_SHORT_MONTHS) {
    out = out.replace(re, en);
  }
  return out;
}

