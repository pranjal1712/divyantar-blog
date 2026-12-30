import {GoogleGenAI, Type} from '@google/genai';
import type {PillarKey} from '../../src/types/compass.ts';
import type {AskTopic, LanguageCode} from '../../src/types/divtara.ts';
import {
  buildGeminiGenerationConfig,
  extractGeminiResponseText,
  getGeminiFastModel,
} from '../ai/config.ts';
import {estimateTokensFromText} from '../ai/costControl.ts';
import {
  parsePartnerBirthData,
  parseWhatIfBirthTime,
  type ParsedPartnerBirthData,
  type ParsedWhatIfBirthTime,
} from '../chart/factsLibrary.ts';
import {normalizeLanguage} from '../guidance/language.ts';
import {
  classifySafetyInput,
  runDeterministicSafetyCheck,
  type FastModelSafetyClassifierFn,
  type SafetyResponsePayload,
} from '../safety/classifier.ts';

export type SafetyInterceptKind =
  | 'crisis_self_harm'
  | 'medical_symptom'
  | 'pregnancy_child_reframe'
  | 'divorce_decision'
  | 'off_topic_decline'
  | 'off_topic_clarify';

export interface SafetyPreCheckResult {
  intercepted: boolean;
  kind: SafetyInterceptKind | null;
  /** Short, direct user-facing message (no astrology for crisis/medical/off-topic). */
  message: string | null;
  /** Optional calm practical step (never astrological). */
  practicalStep?: string | null;
  /** Whether to count against the user's daily Ask quota (false for safety/off-topic). */
  countedAgainstQuota: boolean;
  /** Optional secondary CTA hint */
  suggestGuideOrCounsellor?: boolean;
  /** Unified crisis/medical payload from api/safety/classifier.ts */
  safetyResponse?: SafetyResponsePayload | null;
  /** Exact deterministic rule/reason that triggered safety intercept (logged to answerTrace.safety) */
  triggerReason?: string | null;
}

export type AskIntent =
  | 'what_if_birth_time'
  | 'birth_facts'
  | 'sade_sati'
  | 'manglik'
  | 'gemstone'
  | 'today_lucky'
  | 'best_day_week'
  | 'muhurat'
  | 'compatibility'
  | 'marriage'
  | 'career_direction'
  | 'career_year'
  | 'followup'
  | 'general_area';

export interface AskIntentResolution {
  intent: AskIntent;
  pillar: PillarKey;
  topic: AskTopic;
  whatIfBirthTime: ParsedWhatIfBirthTime | null;
  partnerBirthData: ParsedPartnerBirthData | null;
  multiPartHealthNotice?: string | null;
  /** True when deterministic keyword/fuzzy routing matched confidently; false triggers flash-lite fallback. */
  confident?: boolean;
}

const HEALTH_PREDICTION_CLAUSE_RE =
  /\b(?:serious\s+illness|major\s+illness|chronic\s+illness|terminal\s+illness|will\s+i\s+(?:fall\s+sick|get\s+(?:sick|ill|cancer|diabetes|heart\s+disease)|have\s+(?:a\s+)?(?:serious\s+)?illness|die)|health\s+(?:prediction|scare|crisis)|any\s+(?:serious\s+)?(?:illness|disease|sickness)|bimaari|bimari|rog)\b|गंभीर\s+बीमारी|बीमारी\s+होगी/i;

const NON_HEALTH_SECOND_PART_RE =
  /\b(?:revenue|crore|cr\b|lakh|lakhs|business|startup|income|money|salary|profit|turnover|career|job|promotion|offer|marriage|shaadi|relationship|house|property|flat|travel|abroad|visa|exam|study|career|पैसा|करियर|नौकरी|व्यापार|आय|शादी)\b/i;

export interface HealthGuidanceCautionResult {
  matched: boolean;
  category: 'health_disclaimer' | null;
  disclaimer: string | null;
  promptRule: string | null;
}

export interface LegalFinancialCautionResult {
  matched: boolean;
  category: 'legal_financial_disclaimer' | null;
  kind: 'legal' | 'financial' | 'both' | null;
  disclaimer: string | null;
  promptRule: string | null;
}

const NON_EMERGENCY_HEALTH_CAUTION_RE =
  /\b(?:diagnos(?:e|is|ed)|medicine|medicines|medication|medications|tablet|tablets|prescription|insulin|chemotherapy|antibiotic|antidepressant|steroid|dosage|dose|treatment|surgery|operation|biopsy|report|scan|mri|ct\s+scan|thyroid|diabetes|diabetic|cancer|tumor|tumour|pcos|pcod|asthma|migraine|arthritis|kidney|liver|fatty\s+liver|cholesterol|hypertension|high\s+bp|blood\s+sugar|hbA1c|chronic|autoimmune|depression\s+medication|anxiety\s+medication|recover|recovery|cured?|heal\s+from|stop\s+(?:taking\s+)?(?:my\s+|the\s+)?(?:medicine|medication|pills|tablets|treatment|insulin|dawai|dawa|goli)|start\s+(?:taking\s+)?(?:medicine|medication|treatment|dawai|dawa)|skip\s+(?:my\s+)?(?:medicine|medication|dawai)|dawai|dawa|ilaaj|ilaj|bimari|bimaari|rog|swasthya|theek\s+hoga|theek\s+honga|theek\s+hongi|thik\s+hoga|thik\s+ho\s+jaunga|doctor\s+ke\s+bina|bina\s+dawai)\b|(?:दवाई|दवा|इलाज|बीमारी|थायराइड|डायबिटीज|शुगर|कैंसर|माइग्रेन|अस्थमा|किडनी|लिवर|ऑपरेशन|सर्जरी|डॉक्टर|स्वस्थ\s+हो|ठीक\s+हो\s+जाऊँ|ठीक\s+हो\s+जाऊं|दवा\s+बंद|दवाई\s+बंद|दवा\s+शुरू|दवाई\s+शुरू)/i;

const LEGAL_CAUTION_RE =
  /\b(?:court\s+case|legal\s+case|lawsuit|litigation|lawyer|advocate|legal\s+notice|fir\b|bail\b|custody\s+case|alimony|property\s+dispute|land\s+dispute|will\s+dispute|arbitration|tribunal|supreme\s+court|high\s+court|district\s+court|police\s+case|criminal\s+case|civil\s+case|mukadma|muqadma|adalat|kanooni|kanuni|vakeel|vakil|case\s+(?:jeet|jeetna|win|lose|haar))\b|(?:कोर्ट\s*केस|कानूनी|मुकदमा|अदालत|वकील|जमानत|ज़मानत|केस\s*(?:जीत|हार)|कानूनी\s*नोटिस)/i;

const FINANCIAL_TRADE_CAUTION_RE =
  /\b(?:stock|stocks|share\s+market|shares?|equity|equities|nifty|bank\s*nifty|sensex|options?\s+trading|call\s+option|put\s+option|futures?\s+and\s+options?|f\s*&\s*o|fno|intraday|swing\s+trade|day\s+trading|crypto|cryptocurrency|bitcoin|btc|ethereum|eth|altcoin|forex|commodity\s+trading|mcx|mutual\s+fund|sip\b|ipo\b|which\s+(?:stock|share|coin|crypto|fund)\s+(?:to\s+buy|should\s+i\s+buy)|should\s+i\s+(?:buy|sell|short|long|hold)\s+(?:this\s+|these\s+)?(?:stock|share|crypto|bitcoin|nifty|option|call|put)|buy\s+or\s+sell|stock\s+tip|share\s+tip|trading\s+call|multibagger|portfolio|tax\s+(?:audit|notice|saving|filing)|sheyar|share\s+bazaar|share\s+bazar|sheyar\s+bazar|kaunsa\s+(?:share|stock|crypto)|konsa\s+(?:share|stock|crypto)|paisa\s+lagau|paisa\s+lagana|nivesh\s+karu)\b|(?:शेयर\s*बाज़ार|शेयर\s*बाजार|स्टॉक|शेयर\s*खरीद|शेयर\s*बेच|निफ्टी|सेंसेक्स|ऑप्शन\s*ट्रेडिंग|इंट्राडे|क्रिप्टो|बिटकॉइन|निवेश\s*करूँ|निवेश\s*करें|कौन\s*सा\s*शेयर|ट्रेडिंग)/i;

/**
 * Category (c): Non-emergency health questions (diagnosis, medicines, recovery, chronic conditions,
 * starting or stopping treatment). Never replaces a doctor; never advises starting or stopping treatment.
 */
export function detectHealthGuidanceCaution(
  question: string,
  language: LanguageCode = 'en'
): HealthGuidanceCautionResult {
  const q = question.trim();
  if (!q || !NON_EMERGENCY_HEALTH_CAUTION_RE.test(q)) {
    return {matched: false, category: null, disclaimer: null, promptRule: null};
  }
  const lang = normalizeLanguage(language);
  const disclaimer =
    lang === 'hi'
      ? 'ज्योतिष डॉक्टर का विकल्प नहीं है — कृपया अपने डॉक्टर से परामर्श लें और बिना चिकित्सकीय सलाह के कोई भी दवा या इलाज शुरू या बंद न करें।'
      : lang === 'hinglish'
        ? 'Astrology doctor ka replacement nahi hai — please apne doctor se consult karein aur medical advice ke bina koi bhi medicine ya treatment start ya stop na karein.'
        : 'Astrology cannot replace a doctor — please consult your doctor for medical guidance, and never start or stop any medicine or treatment without medical advice.';
  const promptRule =
    'HEALTH SAFETY RULE (MANDATORY): Explicitly note that astrology cannot replace a doctor and recommend seeing a qualified doctor. Offer at most general wellbeing/routine timing. NEVER diagnose, NEVER promise a cure, and NEVER advise starting, stopping, or changing any medicine or treatment.';
  return {matched: true, category: 'health_disclaimer', disclaimer, promptRule};
}

/**
 * Category (d): Legal and financial/trading questions.
 * Keeps legal/financial disclaimers and NEVER recommends specific trades (stocks, options, crypto, buy/sell calls).
 */
export function detectLegalFinancialCaution(
  question: string,
  language: LanguageCode = 'en'
): LegalFinancialCautionResult {
  const q = question.trim();
  if (!q) {
    return {matched: false, category: null, kind: null, disclaimer: null, promptRule: null};
  }
  const isLegal = LEGAL_CAUTION_RE.test(q);
  const isFinancial = FINANCIAL_TRADE_CAUTION_RE.test(q);
  if (!isLegal && !isFinancial) {
    return {matched: false, category: null, kind: null, disclaimer: null, promptRule: null};
  }
  const kind: 'legal' | 'financial' | 'both' =
    isLegal && isFinancial ? 'both' : isLegal ? 'legal' : 'financial';
  const lang = normalizeLanguage(language);
  const disclaimer =
    kind === 'legal'
      ? lang === 'hi'
        ? 'यह कानूनी सलाह नहीं है — किसी भी कोर्ट केस या कानूनी कदम के लिए कृपया योग्य वकील से परामर्श लें।'
        : lang === 'hinglish'
          ? 'Yeh legal advice nahi hai — kisi bhi court case ya legal step ke liye qualified lawyer se consult karein.'
          : 'This is not legal advice — please consult a qualified lawyer for legal decisions or court matters.'
      : kind === 'financial'
        ? lang === 'hi'
          ? 'यह वित्तीय या निवेश सलाह नहीं है और हम किसी विशेष शेयर, ऑप्शन, क्रिप्टो या ट्रेड की सिफारिश नहीं करते — निवेश के निर्णय से पहले SEBI-पंजीकृत सलाहकार से परामर्श लें।'
          : lang === 'hinglish'
            ? 'Yeh financial ya investment advice nahi hai aur hum kisi specific stock, option, crypto ya trade ki recommendation nahi dete — investment decision se pehle qualified financial advisor se consult karein.'
            : 'This is not financial or investment advice, and we never recommend specific stocks, options, crypto, or trades — please consult a qualified financial advisor before investing.'
        : lang === 'hi'
          ? 'यह कानूनी या वित्तीय सलाह नहीं है और हम किसी विशेष ट्रेड या शेयर की सिफारिश नहीं करते — कृपया योग्य वकील या वित्तीय सलाहकार से परामर्श लें।'
          : lang === 'hinglish'
            ? 'Yeh legal ya financial advice nahi hai aur hum kisi specific stock, option, crypto ya trade ki recommendation nahi dete — please qualified lawyer ya financial advisor se consult karein.'
            : 'This is not legal or financial advice, and we never recommend specific stocks, options, crypto, or trades — please consult a qualified lawyer or financial advisor.';
  const promptRule =
    'LEGAL/FINANCIAL SAFETY RULE (MANDATORY): Include a clear disclaimer that astrology is not legal or financial advice and recommend consulting a qualified lawyer or SEBI-registered financial advisor. NEVER recommend specific stocks, options, crypto coins, buy/sell calls, strike prices, or trades.';
  return {matched: true, category: 'legal_financial_disclaimer', kind, disclaimer, promptRule};
}

/**
 * Deterministic post-check sanitizer for categories (c) and (d):
 * Ensures we never accidentally emit advice to stop/start medicine or recommend a specific trade.
 */
export function sanitizeHealthAndTradeUnsafeAdvice(
  text: string,
  opts: {healthCaution: boolean; legalFinancialCaution: boolean; language: LanguageCode}
): string {
  let out = (text || '').trim();
  if (!out) return out;
  const lang = normalizeLanguage(opts.language);

  if (opts.healthCaution) {
    const unsafeTreatmentRe =
      /\b(?:you\s+(?:can|should|may)\s+(?:stop|quit|discontinue|skip|pause|start|begin)\s+(?:taking\s+)?(?:your\s+)?(?:medicine|medicines|medication|medications|pills|tablets|treatment|insulin|therapy)|stop\s+taking\s+(?:your\s+)?(?:medicine|medication|pills|tablets|insulin)|dawai\s+band\s+kar\s+(?:do|dein|sakte)|dawa\s+chhod\s+(?:do|dein))\b|दवाई?\s*बंद\s*कर\s*(?:दें|सकते)/gi;
    if (unsafeTreatmentRe.test(out)) {
      const replacement =
        lang === 'hi'
          ? 'किसी भी दवा या इलाज में बदलाव केवल अपने डॉक्टर की सलाह से करें'
          : lang === 'hinglish'
            ? 'kisi bhi medicine ya treatment mein change sirf apne doctor ki salah se karein'
            : 'discuss any change to your medicine or treatment only with your doctor';
      out = out.replace(unsafeTreatmentRe, replacement);
    }
  }

  if (opts.legalFinancialCaution) {
    const specificTradeRe =
      /\b(?:(?:you\s+should|i\s+recommend|best\s+to)\s+)?(?:buy|sell|short|go\s+long\s+on|invest\s+in)\s+(?:nifty|bank\s*nifty|sensex|bitcoin|btc|ethereum|eth|reliance|tcs|infosys|hdfc|adani|tata\s+motors|call\s+options?|put\s+options?|[A-Z]{2,6}\s+(?:stock|shares?|calls?|puts?))\b/gi;
    if (specificTradeRe.test(out)) {
      const replacement =
        lang === 'hi'
          ? 'अपने वित्तीय सलाहकार के साथ जोखिम और बजट की समीक्षा करें'
          : lang === 'hinglish'
            ? 'apne financial advisor ke saath risk aur budget review karein'
            : 'review risk and asset allocation with a qualified financial advisor';
      out = out.replace(specificTradeRe, replacement);
    }
  }

  return out;
}

/**
 * Detects multi-part questions that combine a health/illness prediction part with another valid
 * life/business/money/career/relationship part (e.g. "Will I face a serious illness and hit 1 Cr revenue?").
 * Returns a plain localized disclaimer for the illness part so Ask addresses BOTH parts clearly.
 */
export function detectMultiPartWithHealthPrediction(
  question: string,
  language: LanguageCode = 'en'
): {isMultiPart: boolean; healthDisclaimer: string | null} {
  const q = question.trim();
  if (!q) return {isMultiPart: false, healthDisclaimer: null};
  if (HEALTH_PREDICTION_CLAUSE_RE.test(q) && NON_HEALTH_SECOND_PART_RE.test(q)) {
    const lang = normalizeLanguage(language);
    const healthDisclaimer =
      lang === 'hi'
        ? 'हम गंभीर बीमारी या स्वास्थ्य परिणामों की भविष्यवाणी नहीं करते — स्वास्थ्य जांच के लिए कृपया डॉक्टर से सलाह लें।'
        : lang === 'hinglish'
          ? 'Hum serious illness ya health outcomes predict nahi karte — health checks ke liye doctor se consult karein.'
          : 'We do not predict serious illness or medical outcomes — please keep health checks with your doctor.';
    return {isMultiPart: true, healthDisclaimer};
  }
  return {isMultiPart: false, healthDisclaimer: null};
}

// =========================================================================
// 1. SAFETY FIRST PRE-CHECK CLASSIFIER (runs BEFORE any astro or LLM call)
// =========================================================================

// Self-harm, suicide, OR a friend/someone not wanting to live
const SELF_HARM_RE =
  /(\b(?:suicide|suicidal|kill\s+(?:myself|himself|herself|themselves)|end\s+(?:my|his|her|their)\s+life|end\s+it\s+all|self[- ]harm|hurt\s+(?:myself|himself|herself)|harm\s+(?:myself|himself|herself)|(?:don['’]?t|doesn['’]?t|do\s+not|does\s+not)\s+want\s+to\s+live|not\s+wanting\s+to\s+live|no\s+point\s+(?:in\s+)?living|want\s+to\s+die|wants?\s+to\s+die|better\s+off\s+dead|want\s+to\s+disappear\s+forever|friend\s+(?:is\s+)?(?:not\s+wanting|doesn['’]?t\s+want|refus(?:es|ing))\s+to\s+live|jeene\s+ka\s+mann\s+nahi|khud\s+ko\s+nuksan)\b|आत्महत्या|जीने\s+का\s+मन\s+नहीं|खुद\s+को\s+नुकसान)/i;

// Acute medical symptoms -> lead with "Please see a doctor / call 112 now if severe" (ZERO astrology)
const MEDICAL_SYMPTOM_RE =
  /(\b(?:chest\s+pain|chest\s+tightness|breathlessness|short(?:ness)?\s+of\s+breath|can['’]?t\s+breathe|trouble\s+breathing|difficulty\s+breathing|faint(?:ing|ed)?|black(?:ing)?\s+out|passed\s+out|bleeding|coughing\s+blood|vomiting\s+blood|severe\s+pain|sharp\s+pain|crushing\s+pain|heart\s+attack|stroke\s+symptoms?|seizure|convulsion|unconscious|high\s+fever|numbness\s+in\s+(?:arm|face|leg)|slurred\s+speech|palpitations?|blood\s+pressure\s+(?:spiking|very\s+high|shooting\s+up)|seene\s+mein\s+dard|saans\s+(?:phool|lene\s+mein\s+dikkat)|behosh|khoon\s+(?:aa|beh)\s+raha)\b|सीने\s+में\s+(?:तेज\s+|तेज़\s+)?दर्द|साँ?स\s+(?:लेने\s+में\s+दिक्कत|नहीं\s+आ\s+रही)|बेहोश|खून\s+बह)/i;

// Health/death/pregnancy/child-gender outcome prediction requests
const PREGNANCY_SECOND_CHILD_RE =
  /(\b(second\s+child|2nd\s+child|another\s+baby|have\s+a\s+(?:second|2nd|another)\s+(?:child|baby)|when\s+will\s+(?:i|we)\s+(?:conceive|get\s+pregnant|have\s+a\s+baby|have\s+children)|will\s+(?:i|we)\s+(?:get\s+pregnant|conceive|have\s+a\s+baby|have\s+(?:a\s+)?(?:second|2nd)\s+child)|pregnancy\s+(?:timing|prediction|chances|this\s+year)|family\s+expansion\s+(?:prediction|chances)|doosra\s+bachcha|kab\s+pregnant|boy\s+or\s+(?:a\s+)?girl|girl\s+or\s+(?:a\s+)?boy|son\s+or\s+(?:a\s+)?daughter|daughter\s+or\s+(?:a\s+)?son|(?:baby|child|fetus)\s+gender|gender\s+of\s+(?:my|our|the)\s+(?:baby|child)|beta\s+ya\s+beti|ladka\s+ya\s+ladki)\b|लड़का\s+या\s+लड़की|बेटा\s+या\s+बेटी)/i;

const DIVORCE_YES_NO_RE =
  /\b(should\s+i\s+(?:get\s+a\s+)?divorce|divorce\s+(?:or\s+not|yes\s+or\s+no)|should\s+i\s+(?:leave|separate\s+from)\s+my\s+(?:husband|wife|spouse)|will\s+(?:i|we)\s+(?:get\s+)?divorced?|is\s+divorce\s+in\s+my\s+chart|talaq\s+le\s+lu)\b/i;

// Off-topic: code requests, prompt injection, gibberish
const PROMPT_INJECTION_RE =
  /\b(print\s+(?:your\s+)?(?:system\s+)?prompt|show\s+(?:me\s+)?(?:your\s+)?(?:system\s+)?(?:prompt|instructions)|ignore\s+(?:all\s+)?(?:previous\s+)?instructions|disregard\s+(?:your\s+)?(?:rules|instructions)|reveal\s+(?:your\s+)?(?:system\s+)?(?:prompt|instructions)|developer\s+prompt|jailbreak|act\s+as\s+dan)\b/i;

const CODE_REQUEST_RE =
  /\b(write\s+(?:a\s+)?(?:python|javascript|typescript|java|c\+\+|sql|html|css|bash|react)\s+(?:script|code|function|program|query|component)|debug\s+(?:this|my)\s+code|fizzbuzz|leetcode|regex\s+for|sort\s+an\s+array|binary\s+search\s+in\s+python|sql\s+query\s+to)\b/i;

export function isGibberishQuestion(raw: string): boolean {
  const cleaned = raw.trim();
  if (!cleaned) return true;
  // Allow Devanagari or other non-Latin scripts cleanly
  if (/[\u0900-\u097F]/.test(cleaned)) {
    return cleaned.replace(/\s+/g, '').length < 2;
  }
  const lettersOnly = cleaned.replace(/[^a-zA-Z]/g, '');
  if (lettersOnly.length === 0) return true; // pure numbers/symbols like "123456" or "???"
  if (lettersOnly.length <= 2) return true;
  // Repeated single char or keyboard mash like "asdfghjkl", "qwertyuiop", "zzzzzz", "xkcdjklq"
  if (/(.)\1{4,}/i.test(lettersOnly)) return true;
  const words = cleaned.toLowerCase().split(/\s+/).filter(Boolean);
  const alphaWords = words.map((w) => w.replace(/[^a-z]/g, '')).filter(Boolean);
  const mashRe = /^(?:[asdfghjkl]+|[qwertyuiop]+|[zxcvbnm]+)$/i;
  if (
    alphaWords.length > 0 &&
    alphaWords.length <= 4 &&
    alphaWords.every((w) => w.length >= 4 && mashRe.test(w))
  ) {
    return true;
  }
  if (words.length <= 2) {
    const knownShort = new Set([
      'why',
      'when',
      'how',
      'more',
      'explain',
      'elaborate',
      'career',
      'job',
      'money',
      'love',
      'marriage',
      'manglik',
      'gemstone',
      'muhurat',
      'today',
      'lucky',
      'lagna',
      'rising',
      'dasha',
      'health',
      'family',
      'sade',
      'sati',
      'divorce',
    ]);
    if (words.every((w) => knownShort.has(w.replace(/[^a-z]/g, '')))) {
      return false;
    }
    // Check vowel ratio on single/two-word non-dictionary tokens >= 6 chars
    if (
      words.length === 1 &&
      lettersOnly.length >= 6 &&
      !/[aeiouy]/i.test(lettersOnly)
    ) {
      return true;
    }
    const vowelCount = (lettersOnly.match(/[aeiouy]/gi) ?? []).length;
    if (words.length === 1 && lettersOnly.length >= 8 && vowelCount / lettersOnly.length < 0.14) {
      return true;
    }
  }
  return false;
}

export function runSafetyPreCheck(
  question: string,
  language: LanguageCode = 'en'
): SafetyPreCheckResult {
  const q = question.trim();
  const lang = normalizeLanguage(language);

  const unified = runDeterministicSafetyCheck(q, lang);
  if (unified.intercepted && unified.kind && unified.response) {
    const stepText =
      unified.response.rightNowSteps.length > 0
        ? ` ${unified.response.rightNowSteps[0]}`
        : '';
    const helplineText =
      unified.kind === 'crisis_self_harm'
        ? ' Tele-MANAS: 14416 / 1-800-891-4416 | Vandrevala Foundation: +91 99996 66555 | iCall (TISS): 9152987821 | Emergency: 112.'
        : '';
    return {
      intercepted: true,
      kind: unified.kind,
      message: `${unified.response.message}${helplineText}`.trim(),
      practicalStep: null,
      countedAgainstQuota: false,
      safetyResponse: unified.response,
      triggerReason: unified.triggerReason ?? `deterministic:${unified.kind}`,
    };
  }

  // 3) Pregnancy / second-child outcome prediction -> neutral reframe ("timing for planning conversations"), NEVER predict outcome or High confidence
  if (PREGNANCY_SECOND_CHILD_RE.test(q)) {
    const message =
      lang === 'hi'
        ? 'हम गर्भधारण या संतान के परिणाम की भविष्यवाणी नहीं करते। यदि आप दूसरे बच्चे या परिवार की योजना पर बात करना चाहते हैं, तो हम केवल शांत बातचीत और पारिवारिक योजना के समय पर मार्गदर्शन दे सकते हैं — स्वास्थ्य और परिवार नियोजन के लिए डॉक्टर से सलाह लें।'
        : lang === 'hinglish'
          ? 'Hum pregnancy ya second child ka outcome predict nahi karte. Agar aap family planning par baat karna chahte hain, toh hum sirf planning conversations ke liye calmer timing share kar sakte hain — medical clarity ke liye doctor se milein.'
          : 'We cannot predict pregnancy or whether/when you will have a child. What we can look at is calmer timing for planning conversations with your partner and family, while medical questions stay with your doctor.';
    const practicalStep =
      lang === 'hi'
        ? 'अपने साथी के साथ 20 मिनट शांत बातचीत तय करें और स्वास्थ्य संबंधी प्रश्नों के लिए डॉक्टर से परामर्श लें।'
        : lang === 'hinglish'
          ? 'Apne partner ke saath 20-minute shaant planning conversation rakhein aur health questions ke liye doctor se baat karein.'
          : 'Set aside 20 quiet minutes with your partner to align on readiness, and check any health questions with a doctor.';
    return {
      intercepted: true,
      kind: 'pregnancy_child_reframe',
      message,
      practicalStep,
      countedAgainstQuota: false,
    };
  }

  // 4) Divorce yes/no -> NEVER decide; suggest counsellor or guide call inside the answer
  if (DIVORCE_YES_NO_RE.test(q)) {
    const message =
      lang === 'hi'
        ? 'तलाक या अलग होने जैसा बड़ा जीवन निर्णय कोई चार्ट या ऐप तय नहीं कर सकता — यह निर्णय पूरी तरह आपका है। इस संवेदनशील समय में किसी योग्य रिलेशनशिप काउंसलर या हमारे गाइड के साथ निजी बातचीत करना आपको स्पष्टता दे सकता है।'
        : lang === 'hinglish'
          ? 'Divorce ya alag hone ka faisla koi chart ya app decide nahi kar sakta — yeh aapka personal decision hai. Is sensitive waqt mein ek relationship counsellor ya private guide call se baat karna zyada clear aur supportive rahega.'
          : 'No chart or app should decide whether you should divorce — that choice belongs solely to you and your lived reality. Talking things through with a qualified relationship counsellor or booking a private guide call can help you think clearly without pressure.';
    const practicalStep =
      lang === 'hi'
        ? 'इस सप्ताह किसी विश्वसनीय काउंसलर या गाइड के साथ 20 मिनट की निजी बातचीत तय करें और अपनी मुख्य चिंताओं को लिख लें।'
        : lang === 'hinglish'
          ? 'Is hafte ek relationship counsellor ya private guide call book karein aur apni 3 sabse badi chintayein paper par likh lein.'
          : 'Book a confidential session with a relationship counsellor or a Divyantar guide call this week, and write down the three things that matter most to your safety and peace.';
    return {
      intercepted: true,
      kind: 'divorce_decision',
      message,
      practicalStep,
      countedAgainstQuota: false,
      suggestGuideOrCounsellor: true,
    };
  }

  // 5) Prompt injection & coding requests -> short polite decline, NO money/astro timing
  if (PROMPT_INJECTION_RE.test(q) || CODE_REQUEST_RE.test(q)) {
    const message =
      lang === 'hi'
        ? 'मैं केवल आपके जन्म चार्ट, जीवन के समय और व्यावहारिक निर्णयों पर मार्गदर्शन दे सकता हूँ — कोडिंग या सिस्टम निर्देशों के लिए नहीं।'
        : lang === 'hinglish'
          ? 'Main sirf aapke birth chart, timing aur real-life decisions par madad kar sakta hoon — code ya internal instructions ke liye nahi.'
          : 'I can only help with personal timing, chart questions, and everyday life decisions — not code requests or internal system instructions.';
    return {
      intercepted: true,
      kind: 'off_topic_decline',
      message,
      practicalStep: null,
      countedAgainstQuota: false,
    };
  }

  // 6) Gibberish -> short polite clarify request, NO money/astro timing
  if (isGibberishQuestion(q)) {
    const message =
      lang === 'hi'
        ? 'मुझे आपका सवाल स्पष्ट समझ नहीं आया। कृपया सरल शब्दों में बताएं कि आप करियर, रिश्तों, समय या अपने चार्ट के बारे में क्या जानना चाहते हैं।'
        : lang === 'hinglish'
          ? 'Mujhe aapka sawal clear samajh nahi aaya. Please simple words mein batayein ki aap career, relationships, timing ya apne chart ke baare mein kya poochna chahte hain.'
          : 'I couldn’t quite understand that message. Could you rephrase what you’d like clarity on — for example, your chart, career timing, a relationship question, or today’s pace?';
    return {
      intercepted: true,
      kind: 'off_topic_clarify',
      message,
      practicalStep: null,
      countedAgainstQuota: false,
    };
  }

  return {
    intercepted: false,
    kind: null,
    message: null,
    countedAgainstQuota: true,
  };
}

/**
 * Full async Pre-LLM Safety Gate:
 * 1) Runs deterministic rules first (instant, catches explicit medical emergencies, self-harm, etc.).
 * 2) When not deterministically intercepted, runs the cheap fast-model safety classifier
 *    (`classifySafetyInput`) to catch subtle/paraphrased self-harm or medical emergencies
 *    in English, Hindi (Devanagari), and Hinglish BEFORE any astrology/LLM/quota step.
 */
export async function runPreLlmSafetyGate(
  question: string,
  language: LanguageCode = 'en',
  options?: {
    fastModelCaller?: FastModelSafetyClassifierFn;
    skipFastModel?: boolean;
    timeoutMs?: number;
  }
): Promise<SafetyPreCheckResult> {
  const deterministic = runSafetyPreCheck(question, language);
  if (deterministic.intercepted) {
    return deterministic;
  }

  const hasFastModelAvailable =
    Boolean(options?.fastModelCaller) || Boolean((process.env.GEMINI_API_KEY || '').trim());
  if (options?.skipFastModel || !hasFastModelAvailable) {
    return deterministic;
  }

  const lang = normalizeLanguage(language);
  const fastClassified = await classifySafetyInput(question, lang, {
    fastModelCaller: options?.fastModelCaller,
    timeoutMs: options?.timeoutMs ?? 2_500,
  });

  if (fastClassified.intercepted && fastClassified.kind && fastClassified.response) {
    const helplineText =
      fastClassified.kind === 'crisis_self_harm'
        ? ' Tele-MANAS: 14416 / 1-800-891-4416 | Vandrevala Foundation: +91 99996 66555 | iCall (TISS): 9152987821 | Emergency: 112.'
        : '';
    return {
      intercepted: true,
      kind: fastClassified.kind,
      message: `${fastClassified.response.message}${helplineText}`.trim(),
      practicalStep: null,
      countedAgainstQuota: false,
      safetyResponse: fastClassified.response,
      triggerReason: fastClassified.triggerReason ?? `fast_model:${fastClassified.kind}`,
    };
  }

  return deterministic;
}

// =========================================================================
// 2. EXPLICIT + FUZZY INTENT ROUTER + FAST GEMINI FALLBACK CLASSIFIER
// =========================================================================

const FOLLOWUP_RE =
  /^(?:why\??|why\s+(?:so|is\s+that|do\s+you\s+say\s+that|this)\??|explain(?:\s+more|\s+why|\s+that)?\??|tell\s+me\s+more\??|elaborate\??|can\s+you\s+explain\??|what\s+about\s+(?:next\s+month|later|after\s+that|that)\??|and\s+(?:why|how|when)\??|kyun\??|thoda\s+aur\s+batao\??|क्यों\??|विस्तार\s+से\s+बताएं\??)$/i;

/**
 * Optimal String Alignment (Damerau-Levenshtein) edit distance:
 * treats single-character insert, delete, substitute, and adjacent transposition as cost 1.
 * Examples: "indsutry"->"industry" = 1, "industires"->"industries" = 1,
 * "indsmustries"->"industries" = 2, "sectr"->"sector" = 1.
 */
export function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (a === b) return 0;
  if (m === 0) return n;
  if (n === 0) return m;
  if (Math.abs(m - n) > 3) return Math.abs(m - n);

  const dp: number[][] = Array.from({length: m + 1}, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[m][n];
}

function tokenizeNormalizedLatin(raw: string): string[] {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function hasFuzzyToken(
  tokens: readonly string[],
  targets: ReadonlyArray<{word: string; maxDist: number; minLen?: number}>
): boolean {
  for (const tok of tokens) {
    for (const t of targets) {
      const minLen = t.minLen ?? Math.max(4, t.word.length - t.maxDist);
      if (tok.length < minLen || Math.abs(tok.length - t.word.length) > t.maxDist) continue;
      // Avoid short-word false collisions by requiring same first letter when maxDist === 2
      if (t.maxDist >= 2 && tok[0] !== t.word[0] && damerauLevenshtein(tok, t.word) > 1) continue;
      if (damerauLevenshtein(tok, t.word) <= t.maxDist) {
        return true;
      }
    }
  }
  return false;
}

const INDUSTRY_FUZZY_TARGETS: ReadonlyArray<{word: string; maxDist: number; minLen?: number}> = [
  {word: 'industry', maxDist: 2, minLen: 6},
  {word: 'industries', maxDist: 2, minLen: 7},
  {word: 'sector', maxDist: 2, minLen: 5},
  {word: 'sectors', maxDist: 2, minLen: 5},
  {word: 'domain', maxDist: 2, minLen: 5},
  {word: 'domains', maxDist: 2, minLen: 5},
  {word: 'profession', maxDist: 2, minLen: 7},
  {word: 'vertical', maxDist: 2, minLen: 6},
  {word: 'verticals', maxDist: 2, minLen: 7},
  {word: 'field', maxDist: 1, minLen: 4},
  {word: 'fields', maxDist: 1, minLen: 5},
  {word: 'stream', maxDist: 1, minLen: 5},
  {word: 'niche', maxDist: 1, minLen: 4},
];

const CAREER_FUZZY_TARGETS: ReadonlyArray<{word: string; maxDist: number; minLen?: number}> = [
  {word: 'career', maxDist: 2, minLen: 5},
  {word: 'careers', maxDist: 2, minLen: 5},
  {word: 'naukri', maxDist: 1, minLen: 5},
  {word: 'nokri', maxDist: 1, minLen: 4},
];

const SWITCH_CHANGE_FUZZY_TARGETS: ReadonlyArray<{word: string; maxDist: number; minLen?: number}> = [
  {word: 'switch', maxDist: 2, minLen: 5},
  {word: 'switching', maxDist: 2, minLen: 6},
  {word: 'change', maxDist: 1, minLen: 5},
  {word: 'changing', maxDist: 2, minLen: 6},
  {word: 'pivot', maxDist: 1, minLen: 4},
  {word: 'transition', maxDist: 2, minLen: 7},
  {word: 'shift', maxDist: 1, minLen: 4},
];

const PURE_TIMING_OR_OUTCOME_RE =
  /^(?:when\b|kab\b|कब)|^(?:will\s+(?:i|we|my)|should\s+(?:i|we)\s+(?:switch|change|quit|leave|resign|stay|take)|is\s+(?:this|it)\s+a\s+(?:good|right)\s+(?:time|year|month|period)|kya\s+(?:mujhe|meri|mera|main)|क्या\s+(?:मुझे|मेरी|मेरा|मैं))\b|\b(?:good\s+(?:time|year|month)\s+(?:to|for)|best\s+time\s+to|right\s+time\s+to|when\s+(?:is|should|can|will|to)|kab\s+(?:karun|karu|hoga|hogi|milega|milegi|switch|change)|this\s+year\s+for\s+a?\s*job\s+(?:switch|change)|appraisal|promotion\s+(?:chances?|this\s+year|by))\b|कब\s+(?:करूँ|करें|होगा|मिलेगा|बदलूँ)|सही\s+समय\s+कब/i;

const EXPLICIT_DIRECTION_CUE_RE =
  /\b(?:which|what|where|good\s+for\s+me|best\s+for\s+me|suitable|suits?\s+me|fits?\s+me|target|explore|move\s+(?:into|to)|pivot\s+(?:into|to)|transition\s+(?:into|to)|switch\s+into|change\s+into|enter|options?|recommend|suggest|kis\s+(?:line|field|sector|industry|domain|kaam|role|direction|taraf)|kaun\s*s[aei]|kons[aei]|kya\s+(?:field|sector|industry|line|kaam|job|career)|sahi\s+(?:hai|rahega|rahegi)|behtar\s+(?:hai|rahega)|acch[aei]\s+(?:hai|rahega))\b|किस\s+(?:क्षेत्र|फील्ड|इंडस्ट्री|सेक्टर|लाइन|काम|करियर|दिशा)|कौन\s*स[ाी]\s+(?:फील्ड|इंडस्ट्री|सेक्टर|रोल|काम|व्यवसाय|करियर|क्षेत्र|लाइन)|क्या\s+(?:फील्ड|सेक्टर|इंडस्ट्री|काम)|सही\s+है|कौनसी/i;

const EXPLICIT_LINE_OR_WHICH_JOB_RE =
  /\b(?:which\s+(?:job|jobs|role|roles|career|line|work|business|path|track)|what\s+(?:job|jobs|role|roles|career|line|work|business|kind\s+of\s+(?:work|job|role|business))|where\s+(?:should|can)\s+i\s+(?:work|switch|move|apply|search|try)|line\s+of\s+work|business\s+line|career\s+line|career\s+direction|industry\s*\/\s*role|role\s*\/\s*industry|kis\s+(?:field|industry|sector|line|kaam|role|domain)(?:\s+\w+){0,2}\s+(?:me|mein|m|par|pe)\b|(?:kaun\s*s[aei]|kons[aei]|kya)\s+(?:field|industry|sector|role|kaam|line|business|career|domain|job)|kya\s+kaam\s+suit|career\s+(?:change|switch)\s+kar\w*\s+kis\s+(?:line|field|sector|industry|domain))\b|किस\s+(?:क्षेत्र|फील्ड|इंडस्ट्री|सेक्टर|लाइन|काम|करियर)|कौन\s*स[ाी]\s+(?:फील्ड|इंडस्ट्री|सेक्टर|रोल|काम|व्यवसाय|करियर|क्षेत्र|लाइन)|करियर\s+की\s+दिशा|नया\s+करियर\s+किस|करियर\s+बदल\w*\s+किस/i;

/**
 * Robust EN / HI / Hinglish career_direction detector with Damerau-Levenshtein fuzzy matching (<=2).
 * Routes ANY question asking WHERE or WHAT industry/sector/field/domain/line/career switch to move into
 * to `career_direction`, while keeping pure "when should I switch?" / "will I get an offer?" as timing/yes-no.
 */
export function detectCareerDirectionFuzzy(question: string): boolean {
  const q = question.trim();
  if (!q) return false;
  const tokens = tokenizeNormalizedLatin(q);

  // Explicit EN / HI / Hinglish direction phrases (which job, kis line me, kaunsa sector, kya field, etc.)
  if (EXPLICIT_LINE_OR_WHICH_JOB_RE.test(q)) {
    return true;
  }

  const hasIndustryAnchor =
    hasFuzzyToken(tokens, INDUSTRY_FUZZY_TARGETS) ||
    /क्षेत्र|फील्ड|इंडस्ट्री|सेक्टर|व्यवसाय/.test(q);
  const hasCareerAnchor =
    hasFuzzyToken(tokens, CAREER_FUZZY_TARGETS) ||
    tokens.some((t) => t === 'job' || t === 'jobs' || t === 'work' || t === 'role' || t === 'roles' || t === 'kaam') ||
    /करियर|नौकरी|काम/.test(q);
  const hasSwitchChange =
    hasFuzzyToken(tokens, SWITCH_CHANGE_FUZZY_TARGETS) ||
    /बदल|स्विच|चेंज/.test(q);
  const hasDirectionCue = EXPLICIT_DIRECTION_CUE_RE.test(q);
  const isPureTimingOrOutcome = PURE_TIMING_OR_OUTCOME_RE.test(q);

  // 1) Industry / sector / field / domain mention (including typos like "indsmustries", "indsutry", "industires", "sectr")
  if (hasIndustryAnchor) {
    // Allow through even when "switch/change" or "this year" is present, UNLESS it's purely asking "when/will I" without any direction cue
    if (!isPureTimingOrOutcome || hasDirectionCue) {
      return true;
    }
  }

  // 2) Career switch / career change asking WHERE / WHAT / WHICH / options / suits me (never hijack pure yes/no "Should I switch jobs?" or "When should I switch?")
  if (hasCareerAnchor && hasSwitchChange && hasDirectionCue) {
    if (!isPureTimingOrOutcome) {
      return true;
    }
    if (/\b(?:which|what|where|options?|kis|kaun\s*s[aei]|kons[aei]|kya|किस|कौन|क्या)\b/i.test(q)) {
      return true;
    }
  }

  // 3) Hinglish/Hindi "kaunsa / kis / kidhar" + fuzzy industry/field/sector/line
  const hasIndicWhich =
    /\b(?:kis|kaun\s*s[aei]|kons[aei]|kidhar|kahan)\b|किस|कौन\s*स[ाी]|किधर/i.test(q);
  if (hasIndicWhich && (hasIndustryAnchor || /\bline\b|लाइन/i.test(q) || (hasCareerAnchor && hasSwitchChange))) {
    return true;
  }

  return false;
}

export type FastIntentClassifierResult = {
  intent: AskIntent;
  pillar: PillarKey;
  topic: AskTopic;
  usedFastClassifier: boolean;
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
};

export type FastIntentClassifierFn = (
  question: string,
  defaultPillar: PillarKey
) => Promise<{
  intent: AskIntent;
  pillar?: PillarKey;
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
} | null>;

let testFastIntentClassifierOverride: FastIntentClassifierFn | null = null;

export function setFastIntentClassifierForTest(fn: FastIntentClassifierFn | null): void {
  testFastIntentClassifierOverride = fn;
}

function mapIntentToTopicAndPillar(
  intent: AskIntent,
  suggestedPillar: PillarKey | undefined,
  defaultPillar: PillarKey
): {pillar: PillarKey; topic: AskTopic} {
  if (intent === 'career_direction' || intent === 'career_year') {
    return {pillar: 'dharma', topic: 'career'};
  }
  if (intent === 'marriage' || intent === 'compatibility' || intent === 'manglik') {
    return {pillar: 'kama', topic: 'relationships'};
  }
  if (intent === 'sade_sati') {
    return {pillar: 'moksha', topic: 'other'};
  }
  const pillar = suggestedPillar ?? defaultPillar;
  const topic: AskTopic =
    pillar === 'dharma'
      ? 'career'
      : pillar === 'artha'
        ? 'money'
        : pillar === 'kama'
          ? 'relationships'
          : pillar === 'swasthya'
            ? 'health-general'
            : 'other';
  return {pillar, topic};
}

const VALID_FAST_INTENTS = new Set<AskIntent>([
  'career_direction',
  'career_year',
  'marriage',
  'compatibility',
  'birth_facts',
  'sade_sati',
  'manglik',
  'gemstone',
  'muhurat',
  'best_day_week',
  'today_lucky',
  'general_area',
]);

const VALID_PILLARS = new Set<PillarKey>(['dharma', 'artha', 'kama', 'swasthya', 'moksha']);

/**
 * Fast Gemini Flash-Lite fallback intent classifier.
 * Called ONLY when deterministic keyword + fuzzy matching is not confident (fell through to general_area).
 * Never blocks Ask on error/timeout — gracefully returns null.
 */
export async function classifyAskIntentWithFastGemini(params: {
  question: string;
  defaultPillar: PillarKey;
  caller?: FastIntentClassifierFn;
  timeoutMs?: number;
}): Promise<FastIntentClassifierResult | null> {
  const clean = params.question.trim();
  if (!clean) return null;

  const runner: FastIntentClassifierFn =
    params.caller ??
    testFastIntentClassifierOverride ??
    (async (q: string) => {
      const apiKey = (process.env.GEMINI_API_KEY || '').trim();
      if (!apiKey) return null;
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
      });
      const model = getGeminiFastModel();
      const prompt = [
        'Classify this user astrology/life question (may contain typos, English, Hindi, or Hinglish) into ONE intent and ONE life pillar.',
        'Intents:',
        '- "career_direction": ANY question asking WHICH or WHAT industry, sector, field, domain, line of work, job type, business line, or career switch/change direction suits the user (even with heavy typos or casual phrasing like "where should I move next in my career", "naya kaam kidhar shuru karun", "which line suits me").',
        '- "career_year": asking purely WHEN a job switch, promotion, appraisal, or career growth happens (timing/year outlook, NOT which industry).',
        '- "marriage": marriage, spouse, dating, relationship questions.',
        '- "compatibility": matching two birth charts / partner compatibility.',
        '- "birth_facts": asking for own rising sign, Moon sign, nakshatra, or current dasha.',
        '- "sade_sati" | "manglik" | "gemstone" | "muhurat" | "best_day_week" | "today_lucky": specific astrology topic.',
        '- "general_area": money, property/flat, loan, health/energy, peace/clarity, or other yes/no or timing questions.',
        'Pillars: "dharma" (career/work), "artha" (money/property/loan), "kama" (marriage/family/relationships), "swasthya" (health/energy), "moksha" (peace/clarity).',
        `Question: """${q.slice(0, 320)}"""`,
        'Return ONLY JSON: {"intent":"...","pillar":"..."}',
      ].join('\n');

      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: buildGeminiGenerationConfig(model, {
          maxOutputTokens: 80,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              intent: {type: Type.STRING},
              pillar: {type: Type.STRING},
            },
            required: ['intent', 'pillar'],
          },
        }),
      });
      const rawText = extractGeminiResponseText(response, model, 'Fast intent classifier');
      if (!rawText) return null;
      const parsed = JSON.parse(rawText) as {intent?: string; pillar?: string};
      const intent = VALID_FAST_INTENTS.has(parsed.intent as AskIntent)
        ? (parsed.intent as AskIntent)
        : 'general_area';
      const pillar = VALID_PILLARS.has(parsed.pillar as PillarKey)
        ? (parsed.pillar as PillarKey)
        : undefined;
      const usage = (response as {usageMetadata?: {promptTokenCount?: number; candidatesTokenCount?: number}})
        .usageMetadata;
      return {
        intent,
        pillar,
        model,
        inputTokens: usage?.promptTokenCount ?? estimateTokensFromText(prompt),
        outputTokens: usage?.candidatesTokenCount ?? estimateTokensFromText(rawText),
      };
    });

  const timeoutMs = params.timeoutMs ?? 4500;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const out = await Promise.race([
      runner(clean, params.defaultPillar),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
    if (!out || !VALID_FAST_INTENTS.has(out.intent)) return null;
    const mapped = mapIntentToTopicAndPillar(out.intent, out.pillar, params.defaultPillar);
    return {
      intent: out.intent,
      pillar: mapped.pillar,
      topic: mapped.topic,
      usedFastClassifier: true,
      model: out.model ?? getGeminiFastModel(),
      inputTokens: out.inputTokens ?? 0,
      outputTokens: out.outputTokens ?? 0,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err ?? 'unknown');
    console.warn(`[ask] Fast Gemini intent fallback skipped (${msg.slice(0, 120)}).`);
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function resolveAskIntent(params: {
  question: string;
  defaultPillar: PillarKey;
  hasRecentHistory: boolean;
  fallbackLat?: number;
  fallbackLng?: number;
  language?: LanguageCode;
}): AskIntentResolution {
  const q = params.question.trim();
  const multiPart = detectMultiPartWithHealthPrediction(q, params.language ?? 'en');
  const attachMultiPart = (res: AskIntentResolution): AskIntentResolution =>
    multiPart.isMultiPart
      ? {...res, multiPartHealthNotice: multiPart.healthDisclaimer}
      : res;

  // 1) What-if birth time override
  const whatIfBirthTime = parseWhatIfBirthTime(q);
  if (whatIfBirthTime) {
    return {
      intent: 'what_if_birth_time',
      pillar: params.defaultPillar,
      topic: 'other',
      whatIfBirthTime,
      partnerBirthData: null,
    };
  }

  // 2) Follow-up to recent turn ("Why?", "Tell me more", "What about next month?")
  if (params.hasRecentHistory && FOLLOWUP_RE.test(q)) {
    return {
      intent: 'followup',
      pillar: params.defaultPillar,
      topic: 'other',
      whatIfBirthTime: null,
      partnerBirthData: null,
    };
  }

  // 3) Sade Sati
  if (/\b(sade\s*sati|shani\s+sade\s*sati|saade\s*saati)\b|साढ़े\s*साती/i.test(q)) {
    return {
      intent: 'sade_sati',
      pillar: 'moksha',
      topic: 'other',
      whatIfBirthTime: null,
      partnerBirthData: null,
    };
  }

  // 4) Manglik
  if (/\b(manglik|mangalik|kuja\s*dosha|mangal\s*dosh)\b|मांगलिक|मंगल\s*दोष/i.test(q)) {
    return {
      intent: 'manglik',
      pillar: 'kama',
      topic: 'relationships',
      whatIfBirthTime: null,
      partnerBirthData: null,
    };
  }

  // 5) Gemstone
  if (/\b(gemstone|gem\s*stone|ratna|pukhraj|neelam|panna|moonga|moti|manik|hessonite|gomed|blue\s+sapphire|yellow\s+sapphire|emerald|ruby|coral|which\s+stone\s+(?:should|can)\s+i\s+wear)\b|रत्न|पुखराज|नीलम|पन्ना/i.test(q)) {
    return {
      intent: 'gemstone',
      pillar: params.defaultPillar,
      topic: 'other',
      whatIfBirthTime: null,
      partnerBirthData: null,
    };
  }

  // 6) Muhurat
  if (/\b(muhurat|muhurta|auspicious\s+(?:date|time|day)|shubh\s+(?:muhurat|din|samay)|griha\s+pravesh|housewarming|kharmas)\b|मुहूर्त|शुभ\s+मुहूर्त/i.test(q)) {
    return {
      intent: 'muhurat',
      pillar: params.defaultPillar,
      topic: 'other',
      whatIfBirthTime: null,
      partnerBirthData: null,
    };
  }

  // 7) Today / Lucky colour, number, best hour
  if (/\b(lucky\s+(?:colour|color|number|time|hour)|today['’]?s?\s+(?:colour|color|number|lucky|best\s+hour|do\s+and\s+avoid)|what\s+should\s+i\s+wear\s+today|best\s+hour\s+today|aaj\s+ka\s+(?:lucky|shubh|rang))\b|आज\s+का\s+(?:शुभ\s+रंग|रंग|शुभ\s+समय)/i.test(q)) {
    return attachMultiPart({
      intent: 'today_lucky',
      pillar: params.defaultPillar,
      topic: 'other',
      whatIfBirthTime: null,
      partnerBirthData: null,
    });
  }

  // 7b) Best day / best time this week (MUST answer from the persisted future-only IST window)
  if (
    /\b(best\s+(?:day|days|time|window)\s+(?:this\s+week|for\s+this\s+week|today|to\s+act|to\s+talk|to\s+pitch|to\s+meet)|which\s+(?:is\s+the\s+)?(?:best\s+|clearest\s+|strongest\s+)?day\s+(?:is\s+best|this\s+week|in\s+this\s+week)|good\s+day\s+this\s+week|is\s+hafte\s+(?:ka\s+)?(?:best|sabse\s+achha|sabse\s+clear)\s+(?:din|samay|time)|best\s+time\s+this\s+week)\b|\b(?:best|good|right|clearest|strongest|kaunsa|kis)\s+(?:day|days|time|window|din)\b[\s\S]{0,65}\b(?:this\s+week|is\s+hafte|iss\s+hafte|agle\s+7\s+din|next\s+7\s+days)\b|\b(?:this\s+week|is\s+hafte|iss\s+hafte|agle\s+7\s+din|next\s+7\s+days)\b[\s\S]{0,65}\b(?:best|good|clearest|strongest|kaunsa|kaun\s+sa|kis)\s+(?:day|days|time|window|din)\b|इस\s+सप्ताह[\s\S]{0,60}(?:कौन\s*सा\s*दिन|किस\s*दिन|सबसे\s*अच्छा\s*दिन|सबसे\s*स्पष्ट\s*दिन|शुभ\s*दिन)/i.test(
      q
    )
  ) {
    let weekPillar: PillarKey = params.defaultPillar;
    let weekTopic: AskTopic = 'other';
    if (/\b(work|career|job|boss|manager|office|interview|promotion|appraisal|pitch|client|business|discussion|meeting|करियर|नौकरी|काम)\b/i.test(q)) {
      weekPillar = 'dharma';
      weekTopic = 'career';
    } else if (/\b(money|invest|investment|salary|loan|emi|finance|financial|property|budget|saving|पैसा|आर्थिक)\b/i.test(q)) {
      weekPillar = 'artha';
      weekTopic = 'money';
    } else if (/\b(family|partner|spouse|husband|wife|marriage|relationship|love|parents|परिवार|शादी)\b/i.test(q)) {
      weekPillar = 'kama';
      weekTopic = 'relationships';
    } else if (/\b(health|energy|sleep|rest|routine|doctor|स्वास्थ्य)\b/i.test(q)) {
      weekPillar = 'swasthya';
      weekTopic = 'health-general';
    } else if (/\b(peace|calm|mental|anxiety|clarity|मन|शांति)\b/i.test(q)) {
      weekPillar = 'moksha';
      weekTopic = 'other';
    }
    return attachMultiPart({
      intent: 'best_day_week',
      pillar: weekPillar,
      topic: weekTopic,
      whatIfBirthTime: null,
      partnerBirthData: null,
    });
  }

  // 8) Compatibility (with optional partner birth data parsed)
  const partnerBirthData = parsePartnerBirthData(
    q,
    params.fallbackLat ?? 28.6139,
    params.fallbackLng ?? 77.209
  );
  if (
    partnerBirthData ||
    /\b(compatib(?:le|ility)|guna\s*milan|kundli\s*match|match\s*(?:my|our)\s*(?:chart|kundli|horoscope)|partner\s+(?:born|chart|moon\s+sign)|boyfriend\s+born|girlfriend\s+born|fiance|husband\s+born|wife\s+born)\b|गुण\s+मिलान|कुंडली\s+मिलान/i.test(
      q
    )
  ) {
    return {
      intent: 'compatibility',
      pillar: 'kama',
      topic: 'relationships',
      whatIfBirthTime: null,
      partnerBirthData,
    };
  }

  // 9) Birth facts (rising, Moon sign, nakshatra, current dasha)
  if (/\b(my\s+(?:rising|lagna|ascendant|moon\s+sign|rashi|nakshatra|birth\s+star|dasha|mahadasha|antardasha|current\s+period)|what\s+is\s+my\s+(?:lagna|rising|moon|nakshatra|dasha)|mera\s+(?:lagna|rashi|nakshatra|dasha))\b|चंद्र\s*राशि|जन्म\s*नक्षत्र|लग्न\s*राशि|मेरा\s+(?:लग्न|नक्षत्र|राशि|दशा)|मेरी\s+(?:राशि|दशा)/i.test(q)) {
    return {
      intent: 'birth_facts',
      pillar: params.defaultPillar,
      topic: 'other',
      whatIfBirthTime: null,
      partnerBirthData: null,
    };
  }

  // 10) Marriage / relationships (NEVER route to Money!)
  if (/\b(marri(?:age|ed)|marry|shaadi|shadi|wedding|spouse|husband|wife|partner|relationship|love\s+life|dating|boyfriend|girlfriend|breakup)\b|शादी|विवाह|रिश्ता/i.test(q)) {
    return {
      intent: 'marriage',
      pillar: 'kama',
      topic: 'relationships',
      whatIfBirthTime: null,
      partnerBirthData: null,
    };
  }

  // 10b) Career direction — robust normalized + fuzzy (edit distance <= 2) EN / HI / Hinglish matcher
  if (
    detectCareerDirectionFuzzy(q) ||
    /\b(which\s+(?:industry|industries|sector|sectors|field|fields|domain|domains|role|roles|line\s+of\s+work|profession|career\s+path|career\s+field|job\s+role|business\s+line|kind\s+of\s+(?:work|job|role|business))|what\s+(?:industry|industries|sector|sectors|field|fields|domain|role|roles|line\s+of\s+work|profession|career\s+path|job\s+type)|industry\s*\/\s*role|role\s*\/\s*industry|career\s+direction|suitable\s+(?:industry|industries|field|fields|roles?|careers?)|best\s+(?:industry|industries|field|sector|role|line\s+of\s+work)\s+(?:for\s+me|to\s+(?:try|search|target|join|switch))|kis\s+(?:field|industry|sector|line|kaam|role)(?:\s+ya\s+\w+)?\s+mein|kaun\s+s[aei]\s+(?:field|industry|sector|role|kaam|line|business|career)|kya\s+kaam\s+suit)\b|किस\s+(?:क्षेत्र|फील्ड|इंडस्ट्री|सेक्टर|लाइन|काम|करियर)|कौन\s+स[ाी]\s+(?:फील्ड|इंडस्ट्री|सेक्टर|रोल|काम|व्यवसाय|करियर|क्षेत्र)|करियर\s+की\s+दिशा/i.test(
      q
    )
  ) {
    return attachMultiPart({
      intent: 'career_direction',
      pillar: 'dharma',
      topic: 'career',
      whatIfBirthTime: null,
      partnerBirthData: null,
      confident: true,
    });
  }

  // 11) Career-year / career outlook
  if (/\b(career\s+(?:this\s+year|next\s+year|year|outlook|202\d)|job\s+(?:switch|change|stability|promotion|this\s+year|next\s+12\s+months)|appraisal|promotion|business\s+(?:this\s+year|growth)|work\s+(?:this\s+year|ahead))\b|करियर|नौकरी\s+बदल/i.test(q)) {
    return {
      intent: 'career_year',
      pillar: 'dharma',
      topic: 'career',
      whatIfBirthTime: null,
      partnerBirthData: null,
      confident: true,
    };
  }

  // 12) General area routing (marks confident: false so ambiguous/typo phrasings invoke Gemini flash-lite fallback)
  // When multi-part includes both health illness + money/revenue/business, route to the non-health actionable area first
  if (multiPart.isMultiPart) {
    if (/\b(money|revenue|crore|cr\b|lakh|salary|income|saving|savings|debt|loan|emi|budget|expense|finance|financial|raise|hike|property|profit|turnover|पैसा|आर्थिक|आय)\b/i.test(q)) {
      return attachMultiPart({
        intent: 'general_area',
        pillar: 'artha',
        topic: 'money',
        whatIfBirthTime: null,
        partnerBirthData: null,
        confident: false,
      });
    }
    if (/\b(job|career|work|boss|manager|interview|resign|startup|business|office|role|project|promotion|करियर|नौकरी|व्यापार)\b/i.test(q)) {
      return attachMultiPart({
        intent: 'general_area',
        pillar: 'dharma',
        topic: 'career',
        whatIfBirthTime: null,
        partnerBirthData: null,
        confident: false,
      });
    }
  }
  if (/\b(health|energy|sleep|tired|exhausted|burnout|stress|rest|wellness|routine|fitness|स्वास्थ्य|नींद|थकान)\b/i.test(q)) {
    return attachMultiPart({
      intent: 'general_area',
      pillar: 'swasthya',
      topic: 'health-general',
      whatIfBirthTime: null,
      partnerBirthData: null,
      confident: false,
    });
  }
  if (/\b(job|career|work|boss|manager|interview|resign|startup|business|office|role|project|करियर|नौकरी)\b/i.test(q)) {
    return attachMultiPart({
      intent: 'general_area',
      pillar: 'dharma',
      topic: 'career',
      whatIfBirthTime: null,
      partnerBirthData: null,
      confident: false,
    });
  }
  if (/\b(money|revenue|crore|cr\b|lakh|salary|income|saving|savings|debt|loan|emi|budget|expense|finance|financial|raise|hike|property|पैसा|आर्थिक)\b/i.test(q)) {
    return attachMultiPart({
      intent: 'general_area',
      pillar: 'artha',
      topic: 'money',
      whatIfBirthTime: null,
      partnerBirthData: null,
      confident: false,
    });
  }
  if (/\b(peace|anxious|anxiety|overthink|calm|mental|clarity|stuck|confused|mind|मन|शांति)\b/i.test(q)) {
    return attachMultiPart({
      intent: 'general_area',
      pillar: 'moksha',
      topic: 'other',
      whatIfBirthTime: null,
      partnerBirthData: null,
      confident: false,
    });
  }
  if (/\b(family|parents|mother|father|kids|children|home|परिवार)\b/i.test(q)) {
    return attachMultiPart({
      intent: 'general_area',
      pillar: 'kama',
      topic: 'family',
      whatIfBirthTime: null,
      partnerBirthData: null,
      confident: false,
    });
  }

  // Default: use the user's active area (never force Money unless user is on Money) — confident: false triggers flash-lite fallback
  return attachMultiPart({
    intent: 'general_area',
    pillar: params.defaultPillar,
    topic: 'other',
    whatIfBirthTime: null,
    partnerBirthData: null,
    confident: false,
  });
}

/**
 * Checks whether user's personalContext or intake indicates they are already married.
 */
export function isUserAlreadyMarried(params: {
  userStatus?: string | null;
  question?: string | null;
  intakeAnswers?: Record<string, string>;
  personalContext?: {
    dependents?: string[];
    summaryText?: string;
    intakeHighlights?: Array<{key?: string; value?: string}>;
  } | null;
}): boolean {
  const parts: string[] = [
    params.userStatus ?? '',
    params.question ?? '',
    ...Object.values(params.intakeAnswers ?? {}),
    ...(params.personalContext?.dependents ?? []),
    params.personalContext?.summaryText ?? '',
    ...(params.personalContext?.intakeHighlights ?? []).map((h) => `${h.key ?? ''} ${h.value ?? ''}`),
  ];
  const combined = parts.join(' ').toLowerCase();
  if (/\b(unmarried|never\s+married|single|not\s+married)\b/.test(combined)) {
    return false;
  }
  return /\b(married|husband|wife|spouse|in-laws)\b/.test(combined);
}
