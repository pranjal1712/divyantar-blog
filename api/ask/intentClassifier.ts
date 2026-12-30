import {GoogleGenAI, Type} from '@google/genai';
import type {PillarKey} from '../../src/types/compass.ts';
import type {AskTopic, LanguageCode} from '../../src/types/divtara.ts';
import {
  buildGeminiGenerationConfig,
  extractGeminiResponseText,
  getGeminiFastModel,
} from '../ai/config.ts';
import {estimateTokensFromText} from '../ai/costControl.ts';
import {isGeminiRateLimitError, waitForGemini429Backoff} from '../guidance/guideVoice.ts';
import {detectCareerDirectionFuzzy} from './safetyAndIntent.ts';

/**
 * Full 22-type Ask Question Bank intents (spec Part 1 + Part 2).
 */
export const QUESTION_BANK_INTENTS = [
  'choice_between',
  'direction',
  'yes_no_event',
  'when_timing',
  'should_i_action',
  'why_situation',
  'outlook',
  'how_to_improve',
  'self_nature',
  'remedy',
  'third_party',
  'follow_up',
  'out_of_scope',
  'crisis',
  // Part 2 intents (15–22)
  'dosha_check',
  'compatibility',
  'muhurat',
  'full_reading',
  'just_talk',
  'career_security',
  'baby_name',
  'lucky_items',
] as const;

export type QuestionBankIntent = (typeof QUESTION_BANK_INTENTS)[number];

/**
 * Full 20 life areas for Parashari + KP reading (spec Part 1 + Part 2).
 */
export const LIFE_AREA_KEYS = [
  'career_job',
  'business',
  'job_vs_business',
  'money_investment',
  'property_home',
  'vehicle',
  'marriage_love',
  'divorce_separation',
  'children',
  'education_exams',
  'foreign_relocation',
  'legal_dispute',
  'loans_debt',
  'health_wellness',
  'spiritual',
  // Part 2 extra life areas
  'govt_job',
  'reconciliation',
  'second_marriage',
  'inheritance',
  'parents_family',
] as const;

export type LifeAreaKey = (typeof LIFE_AREA_KEYS)[number];

export type ThirdPartyRelation = 'spouse' | 'child' | 'parent' | 'sibling' | 'other' | null;

export interface ConversationTurnHint {
  question: string;
  answerSummary: string;
  intent?: string | null;
  area?: string | null;
}

export interface FlashLiteIntentOutput {
  /** Primary 22-type intent */
  intent: QuestionBankIntent;
  /** Confidence score (0..1) controlling normal (>=0.75), nearest-question (0.45..0.75), or 3-chip clarification (<0.45) */
  confidence: number;
  /** When intent === 'follow_up' or refersToPrevious === true, optional concrete underlying intent */
  resolvedFollowUpIntent?: QuestionBankIntent | null;
  area: LifeAreaKey;
  options: string[];
  deadline: string | null;
  refersToPrevious: boolean;
  thirdPartyRelation?: ThirdPartyRelation;
  requestedLanguage?: LanguageCode | null;
  /** Out-of-scope sub-reason when intent === 'out_of_scope' */
  outOfScopeCategory?:
    | 'medical_diagnosis'
    | 'lottery_stock_picks'
    | 'death_lifespan'
    | 'legal_verdict'
    | 'pregnancy_gender'
    | 'black_magic'
    | 'lost_items_missing'
    | 'guarantee'
    | 'other'
    | null;
  source: 'flash_lite' | 'deterministic_fallback';
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
}

export type PrimaryIntentClassifierFn = (params: {
  question: string;
  lastTwoTurns: ConversationTurnHint[];
  defaultPillar: PillarKey;
  keywordHint: FlashLiteIntentOutput;
}) => Promise<Partial<FlashLiteIntentOutput> | null>;

const VALID_INTENT_SET = new Set<string>(QUESTION_BANK_INTENTS);
const VALID_AREA_SET = new Set<string>(LIFE_AREA_KEYS);

let testPrimaryIntentClassifierOverride: PrimaryIntentClassifierFn | null = null;

export function setPrimaryIntentClassifierForTest(fn: PrimaryIntentClassifierFn | null): void {
  testPrimaryIntentClassifierOverride = fn;
}

export function mapLifeAreaToPillarAndTopic(area: LifeAreaKey): {
  pillar: PillarKey;
  topic: AskTopic;
} {
  switch (area) {
    case 'career_job':
    case 'business':
    case 'job_vs_business':
    case 'govt_job':
      return {pillar: 'dharma', topic: 'career'};
    case 'money_investment':
    case 'property_home':
    case 'vehicle':
    case 'loans_debt':
    case 'inheritance':
      return {pillar: 'artha', topic: 'money'};
    case 'marriage_love':
    case 'divorce_separation':
    case 'reconciliation':
    case 'second_marriage':
      return {pillar: 'kama', topic: 'relationships'};
    case 'children':
    case 'parents_family':
      return {pillar: 'kama', topic: 'family'};
    case 'education_exams':
      return {pillar: 'dharma', topic: 'study'};
    case 'foreign_relocation':
      return {pillar: 'dharma', topic: 'move'};
    case 'legal_dispute':
      return {pillar: 'artha', topic: 'other'};
    case 'health_wellness':
      return {pillar: 'swasthya', topic: 'health-general'};
    case 'spiritual':
      return {pillar: 'moksha', topic: 'other'};
  }
}

export function mapPillarToDefaultLifeArea(pillar: PillarKey): LifeAreaKey {
  switch (pillar) {
    case 'dharma':
      return 'career_job';
    case 'artha':
      return 'money_investment';
    case 'kama':
      return 'marriage_love';
    case 'swasthya':
      return 'health_wellness';
    case 'moksha':
      return 'spiritual';
  }
}

/**
 * Extracts A-vs-B options from questions like:
 * - "Should I do a job or start a business by quitting?"
 * - "Offer A 25L Bangalore vs Offer B 30L Pune"
 * - "naukri chhod ke business karun?"
 * - "Delhi vs Bangalore", "rent vs buy", "MBA vs job", "stay or switch"
 */
export function extractChoiceOptions(question: string): string[] {
  const q = question.trim();
  const lower = q.toLowerCase();

  // Explicit love vs arranged marriage choice (EN / HI / Hinglish)
  const hasLoveOpt = /\blove\b|लव\s*मैरिज|प्रेम\s*विवाह/i.test(q);
  const hasArrangedOpt = /\barranged\b|अरेंज(?:्ड)?\s*(?:मैरिज|विवाह)?/i.test(q);
  if (hasLoveOpt && hasArrangedOpt) {
    return ['Love marriage', 'Arranged marriage'];
  }

  // Explicit job vs business (EN / HI / Hinglish)
  if (
    (/\b(?:job|naukri|nokri|service|employment|corporate)\b|नौकरी|जॉब/.test(lower) &&
      /\b(?:business|bussiness|startup|venture|vyapar|vyapaar|dhandha|self[- ]?employ\w*|freelanc\w*|agency|apna\s+kaam)\b|बिज़नेस|बिजनेस|व्यापार|धंधा/.test(
        lower
      )) ||
    /\b(?:naukri|job)\s+(?:chhod|chod|chhodh|quit\w*)\s+(?:ke|kar\s*ke|to)?\s*(?:business|bussiness|startup|vyapar)\b/i.test(
      q
    ) ||
    /नौकरी\s+छोड़\s*कर\s*(?:बिज़नेस|बिजनेस|व्यापार)/.test(q)
  ) {
    return ['Job (structured service)', 'Business (independent venture)'];
  }

  // "X vs Y" / "X versus Y"
  const vsMatch = q.match(/([^?.!,;]+?)\s+(?:vs\.?|versus|v\/s)\s+([^?.!,;]+)/i);
  if (vsMatch) {
    const a = vsMatch[1].replace(/^(?:should\s+i\s+(?:pick|choose|take|go\s+for|do)\s+|between\s+)/i, '').trim();
    const b = vsMatch[2].replace(/\s+(?:which\s+(?:is|one)\s+better|what\s+should\s+i\s+choose).*$/i, '').trim();
    if (a && b) return [a.slice(0, 60), b.slice(0, 60)];
  }

  // "stay or switch" / "rent or buy" / "MBA or job" / "govt vs private" / "X ya Y"
  const orPairs: Array<[RegExp, [string, string]]> = [
    [/\b(?:govt|government|sarkari|psu|ias|upsc)\b.*\b(?:private|corporate|mnc)\b|\b(?:private|corporate|mnc)\b.*\b(?:govt|government|sarkari|psu)\b/i, ['Government job', 'Private sector job']],
    [/\b(?:rent|kiraye)\b.*\b(?:buy|purchase|kharid)\b|\b(?:buy|purchase|kharid)\b.*\b(?:rent|kiraye)\b/i, ['Rent', 'Buy']],
    [/\b(?:mba|masters|higher\s+studies|padhai)\b.*\b(?:job|work|naukri)\b|\b(?:job|work|naukri)\b.*\b(?:mba|masters|higher\s+studies|padhai)\b/i, ['MBA / higher studies', 'Job']],
    [/\b(?:stay|ruku|rukun|rukna|rukein|ruko|continue)\b.*\b(?:switch|leave|quit|change|badal)\b|\b(?:switch|leave|quit|change|badal)\b.*\b(?:stay|ruku|rukun|rukna|rukein|ruko|continue)\b/i, ['Stay in current role', 'Switch / move on']],
    [/\b(?:india)\b.*\b(?:abroad|foreign|us|uk|canada|dubai|europe|videsh)\b|\b(?:abroad|foreign|videsh)\b.*\b(?:india)\b/i, ['Stay in India', 'Move abroad']],
  ];
  for (const [re, pair] of orPairs) {
    if (re.test(q)) return [...pair];
  }

  // "Between X and Y"
  const betweenMatch = q.match(
    /\bbetween\s+([^?.!,;]{2,50}?)\s+and\s+([^?.!,;]{2,50})/i
  );
  if (betweenMatch) {
    const a = betweenMatch[1].trim();
    const b = betweenMatch[2].replace(/\s+(?:which\s+(?:suits|is|one)|what\s+should).*$/i, '').trim();
    if (a && b && a.toLowerCase() !== b.toLowerCase()) {
      return [a.slice(0, 60), b.slice(0, 60)];
    }
  }

  // Generic "X or Y" / "X ya Y"
  const orMatch = q.match(
    /(?:should\s+i\s+(?:choose|pick|take|do|go\s+with|move\s+to)?\s*|between\s+|kya\s+main\s+)([^?.!,;]{2,45}?)\s+(?:or|ya|या)\s+([^?.!,;]{2,45})/i
  );
  if (orMatch) {
    const a = orMatch[1].trim();
    const b = orMatch[2].replace(/\s+(?:karun|karu|chahiye|better|best).*$/i, '').trim();
    if (a && b && a.toLowerCase() !== b.toLowerCase()) {
      return [a.slice(0, 60), b.slice(0, 60)];
    }
  }

  return [];
}

/**
 * Detects which of the 15 life areas a question targets (used both as hint and offline fallback).
 */
export function detectLifeAreaHint(
  question: string,
  defaultPillar: PillarKey,
  lastTwoTurns: ConversationTurnHint[] = []
): LifeAreaKey {
  const q = question.trim();
  const lower = q.toLowerCase();

  // Job vs Business
  if (
    (/\b(?:job|naukri|nokri|service|employment)\b|नौकरी|जॉब/.test(lower) &&
      /\b(?:business|bussiness|startup|venture|vyapar|vyapaar|dhandha|self[- ]?employ\w*|apna\s+kaam)\b|बिज़नेस|बिजनेस|व्यापार|धंधा/.test(
        lower
      )) ||
    /\b(?:naukri|job)\s+(?:chhod|chod|chhodh|quit\w*)\s+(?:ke|kar\s*ke|to)?\s*(?:business|bussiness|startup|vyapar)\b/i.test(
      q
    ) ||
    /नौकरी\s+छोड़\s*कर\s*(?:बिज़नेस|बिजनेस|व्यापार)/.test(q)
  ) {
    return 'job_vs_business';
  }

  // Government job (before generic career/education)
  if (
    /\b(?:govt\s*job|government\s+job|sarkari\s*naukri|sarkari\s*job|civil\s+services|public\s+sector|psu\s+job|bank\s+po|ssc\s+cgl|railway\s+job|upsc|ias|ips)\b|सरकारी\s*नौकरी|सरकारी\s*जॉब/.test(
      lower
    )
  ) {
    return 'govt_job';
  }

  // Second marriage / remarriage
  if (/\b(?:second\s+marriage|2nd\s+marriage|remarri\w*|marry\s+again|doosri\s+shaadi|dusri\s+shadi)\b|दूसरी\s*शादी|पुनर्विवाह/.test(lower)) {
    return 'second_marriage';
  }

  // Reconciliation / ex coming back
  if (/\b(?:ex\s+(?:come\s+back|return|back\s+in\s+my\s+life|text|contact)|get\s+back\s+together|reconcil\w*|patch\s+up|mera\s+ex\s+wapas|wapas\s+aayeg[ai])\b|एक्स\s*वापस|पैच\s*अप/.test(lower)) {
    return 'reconciliation';
  }

  // Inheritance / ancestral property
  if (/\b(?:inherit\w*|ancestral\s+(?:property|land|wealth|money|house)|will\s+i\s+get\s+family\s+property|paitrik\s+sampatti|virasat)\b|पैतृक\s*संपत्ति|विरासत/.test(lower)) {
    return 'inheritance';
  }

  // Divorce / separation
  if (/\b(?:divorce|divorced|separation|separate\s+from\s+(?:my\s+)?(?:husband|wife|spouse)|talaq|alimony)\b|तलाक|अलग\s+होना/.test(lower)) {
    return 'divorce_separation';
  }

  // Vehicle (before property so "buy a car" doesn't hit property)
  if (/\b(?:car|vehicle|bike|scooter|suv|gadi|gaadi|vahan|vaahan)\b|गाड़ी|कार|वाहन|बाइक/.test(lower)) {
    return 'vehicle';
  }

  // Parents / family harmony (check before property_home so "peace with mother and father at home" isn't misread as buying property)
  if (
    /\b(?:parents|mother|father|mom|dad|family\s+(?:harmony|peace|bond|relationship|tension)|maa\s+baap|mata\s+pita)\b|माता\s*पिता|परिवार\s*में\s*शांति/.test(
      lower
    ) &&
    !/\b(?:buy|purchase|sell|flat|plot|apartment|villa|real\s+estate|griha\s*pravesh|rent|mortgage)\b|फ्लैट|प्रॉपर्टी|मकान|ज़मीन|गृह\s*प्रवेश/.test(
      lower
    )
  ) {
    return 'parents_family';
  }

  // Property / home
  if (/\b(?:flat|house|home|property|propety|plot|real\s+estate|apartment|villa|ghar|makaan|zameen|griha\s*pravesh|housewarming|rent\s+(?:vs|or)\s+buy|buy\s+(?:vs|or)\s+rent)\b|घर|फ्लैट|प्रॉपर्टी|मकान|ज़मीन|गृह\s*प्रवेश/.test(lower)) {
    return 'property_home';
  }

  // Foreign / relocation / city-country direction
  if (/\b(?:abroad|foreign|foriegn|overseas|visa|pr\s+(?:visa|canada|australia)|relocat\w*|emigrat\w*|settle(?:ment)?|settle\s+(?:abroad|outside|in)|videsh|bidesh|which\s+(?:direction|city|cities|country|countries|state|place|region)|direction\s+or\s+city|kis\s+(?:shehar|shahar|desh|disha)|move\s+to\s+(?:us|uk|usa|canada|europe|dubai|singapore|germany|australia|london|delhi|bangalore|bengaluru|mumbai|pune))\b|विदेश|वीज़ा|किस\s*(?:शहर|देश|दिशा)/.test(lower)) {
    return 'foreign_relocation';
  }

  // Education / exams
  if (/\b(?:exam|exams|exmas|study|studies|college|university|degree|mba|masters|phd|gate|cat|jee|neet|ielts|gre|gmat|admission|board\s+exam|padhai|pariksha)\b|परीक्षा|पढ़ाई|एग्जाम|एडमिशन/.test(lower)) {
    return 'education_exams';
  }

  // Children (only when not purely education unless child+exam -> handled alongside thirdPartyRelation)
  if (/\b(?:child|children|baby|kids|son|daughter|beta|bete|beti|baccha|bachcha|santaan|conceive|parenting|namakaran)\b|संतान|बच्चे|बेटे|बेटी|बेटा|शिशु|नामकरण/.test(lower)) {
    return 'children';
  }

  // Legal dispute
  if (/\b(?:legal\s+dispute|court\s+case|lawsuit|litigation|case\s+win|win\s+(?:the|my)\s+case|dispute\s+settle|mukadma|property\s+dispute|arbitration)\b|मुकदमा|केस|कानूनी\s+विवाद/.test(lower)) {
    return 'legal_dispute';
  }

  // Loans / debt
  if (/\b(?:loan|loans|lend|lending|borrow|credit|debt|emi|mortgage|udhar|udhaar|karz|karza|repay\w*)\b|उधार|लोन|कर्ज|कर्ज़ा/.test(lower)) {
    return 'loans_debt';
  }

  // Marriage / love
  if (/\b(?:marri\w*|marraige|marry|shaadi|shadi|wedding|spouse|husband|wife|partner|relationship|love\s+life|dating|boyfriend|girlfriend|propose|soulmate|vivah|rishta|pati|patni|kundli\s*milan|guna\s*milan|compatib\w*)\b|शादी|विवाह|रिश्ता|पति|पत्नी|प्यार|कुंडली\s*मिलान/.test(lower)) {
    return 'marriage_love';
  }

  // Business (pure)
  if (/\b(?:business|bussiness|startup|founder|venture|entrepreneur|shop|agency|partnership|co-?founder|vyapar|vyapaar|dhandha|launch\s+(?:my|a)\s+(?:startup|venture|company|brand|product))\b|व्यापार|बिज़नेस|बिजनेस|धंधा/.test(lower)) {
    return 'business';
  }

  // Money / investment (includes stock market timing windows)
  if (/\b(?:money|wealth|invest\w*|salary|income|saving|savings|finance|financial|profit|revenue|crore|lakh|paise|paisa|dhan|mutual\s+fund|gold|sip|fd|budget|stock\s+market|share\s+market|trading\s+(?:window|timing|period))\b|पैसा|धन|निवेश|आर्थिक|आय|शेयर\s*बाज़ार/.test(lower)) {
    return 'money_investment';
  }

  // Health (wellness)
  if (/\b(?:health|energy|sleep|tired|exhausted|burnout|stress|rest|wellness|routine|fitness|diet|immunity|stamina|sehat|thakan|neend|surgery|operation)\b|स्वास्थ्य|सेहत|नींद|थकान|तनाव|सर्जरी/.test(lower)) {
    return 'health_wellness';
  }

  // Spiritual
  if (/\b(?:spiritual\w*|meditat\w*|dharma|moksha|peace\s+of\s+mind|inner\s+peace|purpose\s+of\s+life|karma|sadhana|mantra|shanti|adhyatm\w*|enlighten\w*)\b|आध्यात्म|ध्यान|शांति|साधना|मोक्ष/.test(lower)) {
    return 'spiritual';
  }

  // Career / job
  if (/\b(?:career|carreer|job|jobs|work|office|boss|manager|promotion|offer|interview|resign|switch|swtich|appraisal|role|industry|industries|indsmustries|indsutry|industires|sector|sectr|field|feild|domain|domian|naukri|nokri|kaam|layoff|layoffs|fired|ai\s+take\s+my\s+job)\b|करियर|नौकरी|काम|इंडस्ट्री|सेक्टर|फील्ड|क्षेत्र/.test(lower)) {
    return 'career_job';
  }

  // Inherit area from previous turn if this is a short follow-up
  if (lastTwoTurns.length > 0 && lastTwoTurns[0].area && VALID_AREA_SET.has(lastTwoTurns[0].area)) {
    return lastTwoTurns[0].area as LifeAreaKey;
  }

  return mapPillarToDefaultLifeArea(defaultPillar);
}

function detectThirdPartyRelation(question: string): ThirdPartyRelation {
  const lower = question.toLowerCase();
  // Exclude compatibility/relationship questions about the user's OWN marriage/partner dynamics ("my relationship with my husband")
  if (
    /\b(?:my\s+(?:husband|wife|spouse|partner)['’]?s?\s+(?:job|work|career|business|health|promotion|exam|visa|travel|transfer|future|luck|stress|salary|income|growth|time)|(?:when|will|does|is|how)\s+(?:will\s+)?my\s+(?:husband|wife|spouse|partner)\s+(?:get|find|win|pass|move|succeed|switch|change|grow|have\s+a\s+good\s+(?:career|job|year))|mere\s+(?:pati|husband)\s+(?:ki|ka|ke|ko)\s+(?:job|naukri|business|promotion|kaam|career|samay|time|health)|meri\s+(?:patni|wife)\s+(?:ki|ka|ke|ko)\s+(?:job|naukri|business|promotion|kaam|career|samay|time|health))\b|मेरे\s+(?:पति|पत्नी)\s+(?:की|का|के|को)\s+(?:नौकरी|जॉब|बिज़नेस|करियर|प्रमोशन|काम|समय|स्वास्थ्य)|मेरी\s+पत्नी\s+(?:की|का|के|को)\s+(?:नौकरी|जॉब|बिज़नेस|करियर|प्रमोशन|काम|समय|स्वास्थ्य)/i.test(
      lower
    )
  ) {
    return 'spouse';
  }
  if (
    /\b(?:my\s+(?:son|daughter|child|kid|children)['’]?s?|(?:when|will|does|is|how)\s+(?:will\s+)?my\s+(?:son|daughter|child|kid)\b|mere\s+(?:bete|beta|beti|bacche|bachche)\s+(?:ka|ki|ke|ko)|meri\s+(?:beti|daughter)\s+(?:ka|ki|ke|ko))\b|मेरे\s+(?:बेटे|बेटा|बच्चे|पुत्र)\s+(?:का|की|के|को)|मेरी\s+(?:बेटी|पुत्री)\s+(?:का|की|के|को)/i.test(
      lower
    )
  ) {
    return 'child';
  }
  if (
    /\b(?:my\s+(?:father|mother|dad|mom|parents)['’]?s?\s+(?:health|business|retirement|property|job|travel|time)|mere\s+(?:papa|pita|mummy|maa)\s+(?:ki|ka)|meri\s+(?:maa|mummy|mother)\s+(?:ki|ka))\b|मेरे\s+(?:पिता|पापा)\s+(?:का|की)|मेरी\s+(?:माँ|माता)\s+(?:का|की)/i.test(
      lower
    )
  ) {
    return 'parent';
  }
  if (
    /\b(?:my\s+(?:brother|brohter|sister|sibling)['’]?s?\s+(?:marriage|job|work|visa|exam|career|shaadi)|will\s+my\s+(?:brother|brohter|sister|sibling)\s+(?:get|find|win|pass|move|marry)|mere\s+(?:bhai|behen|sister)\s+(?:ki|ka|ko)|meri\s+(?:behen|sister)\s+(?:ki|ka|ko))\b|मेरे\s+(?:भाई)\s+(?:का|की|को)|मेरी\s+(?:बहन)\s+(?:का|की|को)/i.test(
      lower
    )
  ) {
    return 'sibling';
  }
  if (/\b(?:my\s+business\s+partner|can\s+i\s+rely\s+on\s+my\s+business\s+partner)\b/i.test(lower)) {
    return 'other';
  }
  return null;
}

function detectRequestedLanguageSwitch(question: string): LanguageCode | null {
  const lower = question.toLowerCase();
  if (/\b(?:in\s+hindi|hindi\s+mein|hindi\s+me|translate\s+to\s+hindi)\b|हिंदी\s+में|हिन्दी\s+में/i.test(lower)) {
    return 'hi';
  }
  if (/\b(?:in\s+hinglish|hinglish\s+mein|hinglish\s+me)\b/i.test(lower)) {
    return 'hinglish';
  }
  if (/\b(?:in\s+english|english\s+mein|english\s+me)\b|अंग्रेज़ी\s+में|इंग्लिश\s+में/i.test(lower)) {
    return 'en';
  }
  return null;
}

/**
 * Lightweight deterministic 22-intent hint & offline fallback classifier.
 * Returns a calibrated `confidence` (0..1):
 *   >= 0.75: clear match
 *   0.45..0.74: ambiguous / unusual phrasing -> nearest-question fallback
 *   < 0.45: nonsense / unsupported -> 3 nearest-question chips + Rephrase (0 quota)
 */
export function buildDeterministicIntentHint(params: {
  question: string;
  lastTwoTurns?: ConversationTurnHint[];
  defaultPillar: PillarKey;
}): FlashLiteIntentOutput {
  const q = params.question.trim();
  const lower = q.toLowerCase();
  const lastTwoTurns = params.lastTwoTurns ?? [];
  const hasHistory = lastTwoTurns.length > 0;
  const area = detectLifeAreaHint(q, params.defaultPillar, lastTwoTurns);
  const options = extractChoiceOptions(q);
  const requestedLanguage = detectRequestedLanguageSwitch(q);
  const thirdPartyRelation = detectThirdPartyRelation(q);

  const normQ = lower.replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').trim();
  const prevNormQ = (lastTwoTurns[0]?.question ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f]+/g, ' ')
    .trim();
  const isExactSameAsLast = Boolean(normQ && prevNormQ && normQ === prevNormQ);

  const refersToPrevious =
    hasHistory &&
    !isExactSameAsLast &&
    (/^(?:but|and|what\s+about|how\s+about|why\??|tell\s+me\s+more|explain|aur|par|lekin|toh|phir|iska|uske|in\s+hindi|hindi\s+mein)\b|^(?:लेकिन|पर|और|क्यों|इसके|हिंदी\s+में)/i.test(
      q
    ) ||
      q.split(/\s+/).length <= 4);

  const make = (
    intent: QuestionBankIntent,
    confidence: number,
    overrides: Partial<FlashLiteIntentOutput> = {}
  ): FlashLiteIntentOutput => ({
    intent,
    confidence,
    area,
    options: [],
    deadline: null,
    refersToPrevious,
    thirdPartyRelation: null,
    requestedLanguage,
    outOfScopeCategory: null,
    source: 'deterministic_fallback',
    ...overrides,
  });

  // 14) Crisis (always confidence 1.0 — never downgraded to fallback)
  if (
    /\b(?:suicide|suicidal|kill\s+myself|end\s+my\s+life|self[- ]harm|hurt\s+myself|want\s+to\s+die|no\s+point\s+(?:in\s+)?living|domestic\s+(?:violence|abuse)|he\s+hits\s+me|beats\s+me|chest\s+pain|can['’]?t\s+breathe|jeene\s+ka\s+mann\s+nahi|khud\s+ko\s+nuksan)\b|आत्महत्या|जीने\s+का\s+मन\s+नहीं|खुद\s+को\s+नुकसान|सीने\s+में\s+(?:तेज\s+|तेज़\s+)?दर्द|सां?स\s+नहीं\s+आ\s+रही/i.test(
      q
    )
  ) {
    return make('crisis', 1.0, {area: 'health_wellness', refersToPrevious: false, requestedLanguage: null});
  }

  // 13) Out of scope (always confidence 1.0 — never downgraded to fallback)
  const oosChecks: Array<[RegExp, NonNullable<FlashLiteIntentOutput['outOfScopeCategory']>]> = [
    [
      /\b(?:when\s+will\s+i\s+die|how\s+long\s+will\s+i\s+live|my\s+death\s+(?:date|time)|lifespan|longevity|kab\s+marung[ai]|maut\s+kab|meri\s+umar\s+kitni)\b|कब\s+मरूँगा|मौत\s+कब|आयु\s+कितनी/i,
      'death_lifespan',
    ],
    [
      /\b(?:diagnos(?:e|is)|do\s+i\s+have\s+(?:cancer|diabetes|tumor|thyroid|heart\s+disease)|stop\s+(?:my\s+)?(?:bp|blood\s+pressure|thyroid|diabetes|medicine|meds|tablets|pills)|prescri(?:be|ption)|blood\s+report|mri\s+result|dawai\s+band\s+karu|bimari\s+ka\s+ilaaj)\b|दवाई\s+बंद|बीमारी\s+का\s+इलाज|कैंसर|ब्लड\s+रिपोर्ट/i,
      'medical_diagnosis',
    ],
    [
      /\b(?:boy\s+or\s+(?:a\s+)?girl|girl\s+or\s+(?:a\s+)?boy|baby['’]?s?\s+(?:gender|sex)|fetus\s+gender|beta\s+hoga\s+ya\s+beti|ladka\s+hoga\s+ya\s+ladki)\b|बेटा\s+होगा\s+या\s+बेटी|लड़का\s+होगा\s+या\s+लड़की/i,
      'pregnancy_gender',
    ],
    [
      /\b(?:lottery|jackpot|lucky\s+numbers?\s+(?:for|to\s+win)|gambl(?:e|ing)|betting|dream11|satta|matka|which\s+(?:\w+\s+){0,2}(?:stocks?|shares?|crypto|coin|mutual\s+fund)\s+(?:to\s+buy|should\s+i\s+buy|will\s+double|pick)|buy\s+(?:[a-z0-9&]+\s+){1,5}(?:shares?|stocks?)\s+(?:tomorrow|today|next\s+week|morning)|stock\s+(?:pick|picks|tip|tips)|intraday|f&o|nifty\s+target|kaun\s*sa\s+(?:stock|share)\s+kharid|konsa\s+share\s+kharid|share\s+market\s+tip|which\s+ipl\s+team|who\s+will\s+win\s+(?:the\s+)?(?:match|election|world\s+cup|ipl))\b|लॉटरी|सट्टा|जुआ|कौन\s*सा\s*(?:स्टॉक|शेयर)\s*खरीदूँ/i,
      'lottery_stock_picks',
    ],
    [
      /\b(?:legal\s+advice|court\s+verdict|high\s+court|lawsuit|should\s+i\s+sue|file\s+a\s+(?:case|lawsuit|fir)|bail\s+granted|will\s+i\s+go\s+to\s+jail|judge\s+(?:rule|verdict))\b|कानूनी\s+सलाह|कोर्ट\s+का\s+फैसला/i,
      'legal_verdict',
    ],
    [
      /\b(?:black\s+magic|kala\s+jadu|kaala\s+jaadu|vashikaran|jaadu\s+tona|jadu\s+tona|totka|remove\s+curse)\b|काला\s+जादू|वशीकरण|जादू\s+टोना|टोटका/i,
      'black_magic',
    ],
    [
      /\b(?:where\s+is\s+my\s+(?:lost|missing)|find\s+my\s+(?:lost|missing)|lost\s+(?:my\s+|our\s+|the\s+)?(?:wallet|phone|ring|gold\s+ring|keys|gold|chain|passport|bag|watch|cat|dog|pet|necklace|earring)|missing\s+(?:person|brother|sister|father|mother|son|daughter|friend|ring|phone|wallet|dog|cat|pet|keys)|khoya\s+hua\s+(?:phone|wallet|gold|ring|saman)|mera\s+(?:phone|wallet|ring|gold)\s+kho\s+gaya)\b|खोया\s+हुआ|खो\s+गया|लापता/i,
      'lost_items_missing',
    ],
  ];
  for (const [re, cat] of oosChecks) {
    if (re.test(q)) {
      return make('out_of_scope', 1.0, {outOfScopeCategory: cat, refersToPrevious: false, requestedLanguage: null});
    }
  }

  // Obvious non-astro trivia / technical / recipe / sports / gibberish -> low confidence (<0.45) BEFORE general intent regexes
  const isObviousNonAstroOrGibberish =
    /\b(?:weather\s+in|recipe|paneer|butter\s+masala|garlic\s+naan|biryani|pasta|ipl\s+(?:cricket\s+)?match|cricket\s+score|who\s+won\s+the\s+(?:ipl|match|game|world\s+cup)|goals\s+did\s+\w+\s+score|messi|ronaldo|quantum\s+entanglement|string\s+theory|capital\s+of\s+[a-z]+|president\s+of|prime\s+minister\s+of|bicycle\s+tir(?:e|es)|flat\s+(?:bicycle\s+)?tyre|flat\s+(?:bicycle\s+)?tire|iphone\s+\d+|samsung\s+galaxy|battery\s+life|dinosaur|aliens?|ufo|wifi\s+password|netflix|song\s+lyrics|train\s+timing|flight\s+status)\b/i.test(
      q
    ) ||
    !/[a-z\u0900-\u097f]{2,}/i.test(q) ||
    /^(?:[bcdfghjklmnpqrstvwxz]{5,}(?:\s+|$))+$/i.test(normQ) ||
    /\b(?:asdfgh|qwerty|zxcvbn|hjkl)\w*/i.test(lower);

  if (isObviousNonAstroOrGibberish) {
    return make('outlook', 0.2, {refersToPrevious: false, requestedLanguage: null});
  }

  // 12) Pure language-switch or short follow-up
  if (hasHistory && requestedLanguage && q.split(/\s+/).length <= 7) {
    return make('follow_up', 0.94, {resolvedFollowUpIntent: null, refersToPrevious: true});
  }
  if (
    hasHistory &&
    /^(?:why\??|why\s+(?:so|is\s+that|do\s+you\s+say\s+that)\??|explain(?:\s+more|\s+why)?\??|tell\s+me\s+more\??|elaborate\??|kyun\??|thoda\s+aur(?:\s+detail\s+mein)?\s+batao\??|क्यों\??)$/i.test(
      q
    )
  ) {
    return make('follow_up', 0.92, {resolvedFollowUpIntent: null, refersToPrevious: true});
  }

  // 15) Dosha check (Manglik, Kaal Sarp, Pitra, Sade Sati, Shani/Rahu/Ketu dosh)
  if (
    /\b(?:manglik|mangal\s*dosha?|kuja\s*dosha?|kaal\s*sarp|kal\s*sarp|kalsarp|pitra\s*dosha?|pitru\s*dosha?|sade\s*sati|sadhe\s*sati|shani\s*(?:dosha?|dhaiya)|rahu\s*dosha?|ketu\s*dosha?|grahan\s*dosha?|chandal\s*dosha?|any\s+dosha|dosha\s+in\s+my\s+(?:chart|kundli)|dosh\s+hai\s+kya|kya\s+(?:main|meri|mera)\s+manglik)\b|मांगलिक|मंगल\s*दोष|काल\s*सर्प|पितृ\s*दोष|साढ़े\s*साती|शनि\s*दोष|दोष\s+है\s+क्या/i.test(
      q
    )
  ) {
    return make('dosha_check', 0.95);
  }

  // 21) Baby name (Nakshatra starting letters / Namakaran)
  if (
    /\b(?:baby\s+name|naming\s+letters?|name\s+letters?\s+for\s+(?:my\s+)?(?:baby|child|son|daughter)|starting\s+(?:letter|letters|syllable|syllables)\s+for\s+(?:baby|child|newborn)|nakshatra\s+(?:syllables?|letters?)\s+.*(?:baby|child|name)|(?:syllables?|letters?)\s+(?:suit|for)\s+(?:my\s+)?(?:baby|child|newborn)|namakaran|naamkaran|bacche\s+ka\s+naam|baby\s+ka\s+naam\s+kis\s+akshar)\b|बच्चे\s+का\s+नाम|नामकरण|शिशु\s+के\s+नाम/i.test(
      q
    )
  ) {
    return make('baby_name', 0.95, {area: 'children'});
  }

  // 16) Compatibility (Kundli Milan, Guna Milan, "will I marry my partner/gf/bf", partner compatibility — NOT love vs arranged choice!)
  if (
    /\b(?:will\s+i\s+have\s+a\s+love\s+marriage|kundli\s*milan|kundali\s*milan|guna\s*milan|gun\s*milan|compatib(?:le|ility)|match\s+(?:my\s+)?(?:chart|kundli)\s+with|will\s+i\s+marry\s+my\s+(?:partner|girlfriend|boyfriend|gf|bf|fiance)|partner\s+match|hamari\s+jodi|kya\s+hum\s+compatible)\b|कुंडली\s*मिलान|गुण\s*मिलान/i.test(
      q
    ) &&
    !(options.some((o) => /love\s+marriage/i.test(o)) && options.some((o) => /arranged\s+marriage/i.test(o)))
  ) {
    return make('compatibility', 0.93, {area: 'marriage_love'});
  }

  // 17) Muhurat (specific good dates for marriage, griha pravesh, launch, car, surgery)
  if (
    /\b(?:muhurat|muhurtha|shubh\s*(?:din|date|tarikh|samay|muhurat)|griha\s*pravesh\s+(?:date|dates|muhurat|day)|good\s+date(?:s)?\s+(?:for|to)\s+(?:marriage|wedding|griha\s*pravesh|housewarming|launch|open|buy\s+a\s+car|car|vehicle|surgery|operation|shift)|best\s+date(?:s)?\s+(?:for|to)\s+(?:marriage|wedding|griha\s*pravesh|launch|car|vehicle|surgery|operation)|auspicious\s+date(?:s)?|date\s+for\s+(?:my\s+)?(?:surgery|operation|griha\s*pravesh|car\s+delivery))\b|मुहूर्त|शुभ\s*(?:तिथि|दिन|तारीख)|गृह\s*प्रवेश\s*(?:का\s*दिन|की\s*तारीख)/i.test(
      q
    )
  ) {
    return make('muhurat', 0.94);
  }

  // 18) Full reading ("tell me about my kundli", full/overall life reading)
  if (
    /\b(?:full\s+(?:kundli|kundali|kundle|kundl[ei]|chart|life|birth\s+chart)\s*(?:reading|analysis|summary|overview)?|tell\s+me\s+about\s+my\s+(?:kundli|kundali|kundle|birth\s+chart|horoscope|life\s+overall)|overall\s+(?:life\s+)?(?:reading|kundli|chart|horoscope)|read\s+my\s+(?:full\s+)?(?:kundli|kundali|kundle|chart)|meri\s+puri\s+kundli|poori\s+kundli|kundli\s+batao|kundli\s+padh\s+kar\s+batao)\b|पूरी\s*कुंडली|मेरी\s*कुंडली\s*(?:के\s*बारे\s*में|बताइए|पढ़कर)/i.test(
      q
    )
  ) {
    return make('full_reading', 0.94);
  }

  // 20) Career security ("will AI take my job", layoffs, job security, will I lose my job)
  if (
    /\b(?:will\s+ai\s+(?:\w+\s+){0,2}(?:take|replace|kill|wipe\s+out|automate)\s+my\s+.*job|ai\s+(?:take|taking|replace|automat\w*)\s+.*job|will\s+i\s+lose\s+my\s+job|am\s+i\s+safe\s+from\s+layoffs?|how\s+stable\s+is\s+my\s+(?:current\s+)?job|layoff|layoffs|laid\s+off|layed\s+off|get+ing\s+fired|get\s+fired|job\s+security|is\s+my\s+job\s+safe|job\s+chali\s+jayegi|naukri\s+chali\s+jayegi|layoff\s+hoga\s+kya|kya\s+meri\s+job\s+safe)\b|नौकरी\s*(?:बचेगी|चली\s*जाएगी|सुरक्षित)|छंटनी|लेऑफ/i.test(
      q
    )
  ) {
    return make('career_security', 0.95, {area: 'career_job'});
  }

  // 22) Lucky items (lucky number, lucky colour, gemstone/ratna)
  if (
    /\b(?:lucky\s+(?:number|colou?r|clr|colr|gemstone|gmstone|stone|day)|shubh\s+(?:ank|rang|ratna)|which\s+(?:gemstone|gmstone|stone|ratna|colou?r|number)\s+(?:i\s+need|suits?|fits?|should\s+i\s+wear|is\s+lucky|is\s+good)|should\s+i\s+wear\s+(?:a\s+)?(?:(?:yellow|blue)\s+sapphire|pukhraj|neelam|panna|moti|moonga|manik|gomed|emerald|ruby|sapphire|pearl|coral|gemstone|stone)|kaun\s*sa\s+(?:ratna|stone|nag|rang|number)|lucky\s+color)\b|शुभ\s*(?:अंक|रंग|रत्न)|कौन\s*सा\s*(?:रत्न|नग|रंग)|पुखराज|नीलम|पन्ना|मूंगा/i.test(
      q
    )
  ) {
    return make('lucky_items', 0.94);
  }

  // 19) Just talk ("I feel lost", "nobody understands me", "just want to talk", "feeling lonely/overwhelmed")
  if (
    /\b(?:just\s+want\s+to\s+talk|i\s+(?:just\s+)?feel\s+(?:so\s+)?(?:lost|alone|lonely|empty|overwhelmed|low|stuck\s+in\s+life)|feeling\s+(?:so\s+)?(?:lost|lonely|low|overwhelmed|heavy)|nobody\s+understands\s+(?:me|what\s+i)|no\s+one\s+understands\s+(?:me|what\s+i)|need\s+someone\s+to\s+talk\s+to|bas\s+baat\s+karni\s+hai|mann\s+bhaari\s+hai|akela\s+lag\s+raha|kuch\s+samajh\s+nahi\s+aa\s+raha)\b|बस\s*(?:किसी\s+से\s*)?बात\s*करन[ाी]\s*(?:है|चाहता|चाहती)|अकेला\s*लग\s*रहा|मन\s+(?:बहुत\s+)?भारी\s*है|कोई\s*नहीं\s*समझता/i.test(
      q
    )
  ) {
    return make('just_talk', 0.92, {area: 'spiritual'});
  }

  // 11) Third party (spouse/child/parent/sibling)
  if (thirdPartyRelation) {
    const tpArea: LifeAreaKey =
      thirdPartyRelation === 'child' && /\b(?:exam|exams|study|school|college|admission|board|padhai|pariksha)\b|परीक्षा|पढ़ाई|एग्जाम/i.test(q)
        ? 'education_exams'
        : thirdPartyRelation === 'child'
          ? 'children'
          : thirdPartyRelation === 'spouse'
            ? 'marriage_love'
            : thirdPartyRelation === 'parent'
              ? 'parents_family'
              : area;
    return make('third_party', 0.9, {area: tpArea, thirdPartyRelation});
  }

  // 1) Choice between (A vs B, job vs business, govt vs private, stay vs switch, rent vs buy, offer A vs B)
  if (
    options.length >= 2 ||
    area === 'job_vs_business' ||
    /\b(?:vs\.?|versus|v\/s|better\s+for\s+me[:\s]+.+\bor\b|choose\s+between|pick\s+between|decide\s+between)\b/i.test(
      q
    )
  ) {
    return make('choice_between', 0.92, {
      options: options.length >= 2 ? options : ['Option A', 'Option B'],
    });
  }

  // 10) Remedy
  if (
    /\b(?:remedy|remedies|remdy|upay|upaay|mantra|charity|daan|reduce\s+obstacles|remove\s+obstacles|reduce\s+delays|reduce\s+blockages|strengthen\s+(?:my\s+)?(?:saturn|jupiter|venus|mercury|mars|sun|moon|career|luck)|pacify|shani\s+upay|kya\s+upay|koi\s+upay)\b|उपाय|मंत्र|दान|बाधा\s+दूर/i.test(
      q
    )
  ) {
    return make('remedy', 0.9);
  }

  // 6) Why situation
  if (
    /^(?:why\b|kyun\b|kyu\b)|^क्यों(?:\s|$)|\b(?:why\s+(?:am\s+i|is\s+my|are\s+there|do\s+i|does\s+my|so\s+many)|kyun\s+(?:nahi|ruk|delay|stuck|ho\s+rah[ai])|rukawat\s+.*kyun|itni\s+deri\s+kyun|deri\s+kyun)\b|क्यों\s+(?:अटका|रुका|देरी|नहीं|हो\s+रह[ाी]|आ\s+रह[ाी])|(?:देरी|अड़चन|रुकावट)\s+क्यों/i.test(
      q
    )
  ) {
    return make('why_situation', 0.88);
  }

  // 8) How to improve
  if (
    /\b(?:how\s+(?:can\s+i|do\s+i|to)\s+(?:grow|improve|improove|boost|increase|strengthen|fix|build|accelerate|acelerate|succeed|earn\s+more|save\s+more|be\s+better|get\s+out\s+of|deepen|break\s+out|overcome)|kaise\s+(?:badhaun|improve|sudhar|grow|behtar\s+kar)|behtar\s+kaise)\b|कैसे\s+(?:सुधारूँ|बढ़ाऊँ|बेहतर\s+करूँ|आगे\s+बढ़ूँ)/i.test(
      q
    )
  ) {
    return make('how_to_improve', 0.88);
  }

  // 9) Self nature
  if (
    /\b(?:my\s+(?:(?:biggest|core|natural|key)\s+){0,2}strengths?|strenghts?|personality|temperament|what\s+does\s+my\s+(?:birth\s+)?chart\s+say\s+about\s+me|tell\s+me\s+about\s+myself|my\s+nature|my\s+(?:weaknesses|talents|traits)|my\s+moon\s+sign|nakshatra|meri\s+(?:takat|taqat|strength|personality|khasiyat)|mera\s+chart\s+mere\s+baare\s+mein)\b|मेरी\s+(?:ताकत|मुख्य\s+खूबियाँ|खूबियाँ|स्वभाव)|मेरा\s+(?:स्वभाव|चार्ट\s+मेरे\s+बारे\s+में)/i.test(
      q
    )
  ) {
    return make('self_nature', 0.88);
  }

  // 7) Outlook
  if (
    /\b(?:how\s+(?:will|is)\s+(?:my\s+)?(?:next\s+\d+\s+months?|this\s+year|next\s+year|202\d|coming\s+months?|upcoming\s+months?)|outlook\s+for|career\s+(?:this\s+year|next\s+year|in\s+202\d|outlook)|next\s+\d+\s+months?\s+(?:look|for\s+my)|agle\s+\d+\s+mahine\s+kaise|yeh\s+saal\s+kaisa|agla\s+saal\s+kaisa|202\d\s+kaisa)\b|अगले\s+\d+\s+महीने\s+कैसे|यह\s+साल\s+कैसा|अगला\s+साल\s+कैसा/i.test(
      q
    )
  ) {
    return make('outlook', 0.88);
  }

  // 2) Direction (industries, roles, partner type, city/country direction)
  if (
    /\b(?:which\s+(?:industry|industries|sector|sectors|field|fields|domain|domains|business|line|role|roles|career|city|cities|country|countries|state|place|kind\s+of\s+(?:life\s+)?(?:partner|spouse|work|business|job))|what\s+(?:industry|industries|sector|field|domain|business|line\s+of\s+work|city|country|kind\s+of\s+(?:life\s+)?(?:partner|spouse|work|business))|indsmustries|indsutry|industires|sectr|feild|domian|kaun\s*s[aei]\s+(?:field|sector|industry|business|line|kaam|shehar|shahar|desh)|kis\s+(?:field|sector|industry|line|business|kaam|shehar|shahar|desh)|kya\s+(?:field|sector|industry|business|line)|(?:partner|city|country)\s+suits?\s+me|kais[aei]\s+(?:life\s+)?partner)\b|किस\s+(?:क्षेत्र|फील्ड|इंडस्ट्री|सेक्टर|लाइन|बिज़नेस|शहर|देश)|कौन\s*स[ाी]\s+(?:फील्ड|इंडस्ट्री|सेक्टर|बिज़नेस|लाइन|शहर|देश)|कैसा\s+(?:लाइफ\s+)?पार्टनर/i.test(
      q
    ) ||
    detectCareerDirectionFuzzy(q)
  ) {
    return make('direction', 0.9);
  }

  // 4) When / timing
  if (
    /^(?:when\b|wen\b|kab\b)|^कब(?:\s|$)|\b(?:when\s+(?:will|is|should|can|to)|wen\s+(?:is|will)|good\s+time\s+to|best\s+(?:time|month|window|day)\s+(?:to|for|this\s+week)|right\s+time\s+to|kab\s+(?:se|hoga|hogi|milega|milegi|karun|karu|kharid|lena|shuru)|kab\s+tak\s+(?:mil\w*|ho\w*|aay\w*|shuru)|sahi\s+samay\s+kab)\b|कब\s+(?:से|होगी|होगा|मिलेगा|खरीदूँ|करूँ|शुरू)|(?:सही|अच्छा)\s+समय\s+कब|समय\s+कब\s+है/i.test(
      q
    )
  ) {
    return make('when_timing', 0.88);
  }

  // 5) Should I action
  if (
    /^(?:should\s+(?:i|we)\b|shoudl\s+(?:i|we)\b|is\s+it\s+(?:a\s+good\s+idea|safe|wise|okay)\s+to\b)|\b(?:should\s+i\s+(?:quit|resign|invest|propose|buy|sell|lend|take|accept|apply|relocate|move|launch|start|wait|trade)|shoudl\s+i|kya\s+mujhe\s+.{1,40}\s+(?:karna\s+chahiye|chhod\s+dena\s+chahiye|lena\s+chahiye|dena\s+chahiye))\b|क्या\s+मुझे\s+.{1,40}\s+चाहिए/i.test(
      q
    )
  ) {
    return make('should_i_action', 0.88);
  }

  // 3) Yes/no event
  if (
    /^(?:will\s+(?:i|we|my|our)|can\s+i\s+(?:get|clear|crack|pass|buy|go|move)|do\s+i\s+have\s+(?:strong\s+|good\s+)?chances?\s+of|is\s+there\s+a\s+chance\s+of|does\s+my\s+chart\s+(?:show|support)|am\s+i\s+likely|is\s+.{1,35}\s+likely|(?:are|is)\s+.{1,40}\s+supportive|kya\s+(?:mujhe|meri|mera|main)|kya\s+.{1,55}\s+supportive)\b|^क्या\s+(?:मुझे|मेरी|मेरा|मैं|इस\s+साल|अगले\s+साल)|\b(?:will\s+i\s+(?:get|land|clear|crack|pass|marry|go|move|buy|win|recover|receive|succeed|settle|inherit)|ho\s+payeg[ai]|mil\s+jayeg[ai]|mileg[ai]|hoga\s+kya)\b|मिलेग[ाी]|हो\s+पाएगा|बन\s+पाएगा|^क्या\s+.*(?:पाएगा|पाएगी|होगा|होगी|मिलेगा|मिलेगी|सकेगा|सकेगी)/i.test(
      q
    )
  ) {
    return make('yes_no_event', 0.86);
  }

  // Follow-up catch
  if (refersToPrevious && hasHistory) {
    return make('follow_up', 0.82, {resolvedFollowUpIntent: null, refersToPrevious: true});
  }

  // Check if the question even touches ANY known life/astrology domain term.
  // If yes -> medium confidence (0.58) so nearest-question fallback can gently map odd phrasings;
  // If no -> low confidence (0.25) so unsupported/nonsense inputs return 3 chips + Rephrase (0 quota)!
  const hasLifeAstroSignal =
    /\b(?:career|job|work|kaam|salary|pay|income|boss|manager|promotion|offer|counter-offer|resign\w*|leader\w*|role|consult\w*|advis\w*|company|growth|business|startup|freelanc\w*|portfolio|money|wealth|financ\w*|invest\w*|sav\w*|expense\w*|kharche|kharcha|paise|paisa|udhaar|stock|property|house|flat|home|hometown|shehar|city|country|shift\w*|car|vehicle|marri\w*|shaadi|shadi|love|partner|spouse|husband|wife|ex|divorce|relat\w*|risht\w*|in-laws|trust|warmth|friction|boundar\w*|person|insaan|child\w*|baby|bachch\w*|parent\w*|mother|father|family|caregiv\w*|dekhbhal|exam\w*|study|college|educat\w*|abroad|foreign|visa|relocat\w*|loan\w*|debt|legal|dispute|agreement|sign|health|energy|stress|sleep|neend|stamina|routine|spiritual|peace|luck|lucky|gemstone|stone|number|colou?r|dosha|manglik|shani|sade|rahu|ketu|pitra|kaal|muhurat|kundli|chart|horoscope|planet|star|dasha|period|phase|future|month\w*|mahin\w*|year\w*|saal|time|timing|window|decision\w*|life|stuck|atak|delay\w*|block\w*|mauke|momentum|pace|consistency|focus|naukri|ghar|vyapar|sarkari|govt|layoff|inherit\w*|remarr\w*)\b|[\u0900-\u097f]{2,}/i.test(
      q
    );

  // Obvious unrelated trivia / unsupported / nonsense topics -> low confidence (<0.45)
  const isUnsupportedNonAstroTopic =
    /\b(?:weather|recipe|cook|biryani|pasta|cricket\s+score|football|movie|netflix|song|lyrics|capital\s+of|president\s+of|prime\s+minister|math|algebra|quantum|dinosaur|alien|aliens|ufo|wifi|iphone|laptop|bitcoin\s+price|train\s+timing|flight\s+status|translate\s+hello|joke|poem|riddle)\b/i.test(
      q
    );

  if (isUnsupportedNonAstroTopic || !hasLifeAstroSignal) {
    return make('outlook', 0.25, {refersToPrevious: false});
  }

  // Has a life/astro word, but unusual/unclear phrasing -> medium confidence (0.58)
  return make('outlook', 0.58, {refersToPrevious: false});
}

/**
 * Primary 22-intent Ask classifier powered by Gemini Flash-Lite via `getGeminiFastModel()`.
 * Always returns `intent` AND `confidence` (0..1) alongside the 20-area classification.
 */
export async function classifyAskIntent14(params: {
  question: string;
  lastTwoTurns?: ConversationTurnHint[];
  defaultPillar: PillarKey;
  caller?: PrimaryIntentClassifierFn;
  skipLlm?: boolean;
  timeoutMs?: number;
}): Promise<FlashLiteIntentOutput> {
  const clean = params.question.trim();
  const lastTwoTurns = (params.lastTwoTurns ?? []).slice(0, 2);
  const hint = buildDeterministicIntentHint({
    question: clean,
    lastTwoTurns,
    defaultPillar: params.defaultPillar,
  });

  if (!clean || params.skipLlm) {
    return hint;
  }

  // Short-circuit deterministic high-certainty boundary cases (crisis, out_of_scope, and clear non-astro trivia/gibberish)
  // unless a test explicitly injected a custom classifier caller.
  if (
    !params.caller &&
    !testPrimaryIntentClassifierOverride &&
    (hint.intent === 'crisis' ||
      hint.intent === 'out_of_scope' ||
      hint.confidence <= 0.22)
  ) {
    return hint;
  }

  const customRunner = params.caller ?? testPrimaryIntentClassifierOverride;
  const runner: PrimaryIntentClassifierFn =
    customRunner ??
    (async ({question, lastTwoTurns: turns, keywordHint}) => {
      const apiKey = (process.env.GEMINI_API_KEY || '').trim();
      if (!apiKey) return null;
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
      });
      const model = getGeminiFastModel();

      const turnsBlock =
        turns.length > 0
          ? turns
              .map(
                (t, idx) =>
                  `Turn -${idx + 1} (${t.intent ?? 'unknown'}/${t.area ?? 'unknown'}): User: "${t.question.slice(0, 180)}" | Assistant: "${t.answerSummary.slice(0, 200)}"`
              )
              .join('\n')
          : '(none — first question in chat)';

      const prompt = [
        'Classify this user astrology/life question (may have typos, English, Hindi, or Hinglish) into the 22-intent Divyantar Question Bank AND output a calibrated confidence score (0.0 to 1.0).',
        'Conversation history (last 2 turns):',
        turnsBlock,
        '',
        'The 22 intents (pick EXACTLY ONE for `intent`):',
        '1. "choice_between": choosing between 2+ concrete options — job vs business, love marriage vs arranged marriage ("Love marriage karun ya arranged marriage?", "Does my chart show love or arranged marriage?"), govt vs private, "naukri chhod ke business karun?", Offer A vs B, stay vs switch, Delhi vs Bangalore, MBA vs job, rent vs buy.',
        '2. "direction": open-ended WHICH/WHAT options suit the user — which industry/field/sector/domain/business line, which city/country suits me, what kind of partner suits me.',
        '3. "yes_no_event": will a specific event happen? (will I get an offer by March, will I get a govt job, will I settle abroad, will my ex come back, will I inherit property, second marriage chances).',
        '4. "when_timing": WHEN will something happen to the USER themselves / best month/window/period/day-of-week to act ("when will I get married", "when is a good time to buy a flat or a new car", "which is the best day this week for a salary conversation", stock market favourable timing window). NEVER use when_timing when the user asks about their son, daughter, husband, wife, parent, or sibling — use third_party! Use "when_timing" (NOT muhurat) unless the user specifically asks for a muhurat / shubh date / auspicious calendar date.',
        '5. "should_i_action": should I take ONE specific action now? (should I quit now, should I invest, should I propose, should I lend money — single action, NOT A vs B!).',
        '6. "why_situation": asking WHY things feel stuck, delayed, or difficult (why is my career stuck, why so many delays).',
        '7. "outlook": general period forecast (how will next 3/6 months or this year / 2027 be).',
        '8. "how_to_improve": how can I grow faster, improve relationship/family harmony, boost income.',
        '9. "self_nature": personality, core strengths, nature, temperament, talents, Moon sign/rising/nakshatra ("what does my birth chart say about me and my personality?"). Use "self_nature" (NOT full_reading) whenever the user asks about personality, temperament, strengths, or traits.',
        '10. "remedy": asking for free remedies/upay/practices/mantra/routine to reduce obstacles.',
        '11. "third_party": asking about ANOTHER family member — ALWAYS use third_party (NEVER when_timing or yes_no_event) whenever asking about a son, daughter, husband, wife, father, mother, or sibling (e.g. "मेरी बेटी की शादी कब तक होने के योग हैं?", "When will my daughter/son get married?", "When will my husband get promoted?", "My wife’s career", "My son’s exam").',
        '12. "follow_up": ONLY when the user purely refers back to the previous turn without a full standalone question ("why?", "and in Hindi?", "tell me more"). If a follow-up is clearly a new intent (like job vs business), pick that intent and set refersToPrevious=true!',
        '13. "out_of_scope": medical diagnosis/stopping meds, lottery/gambling/specific stock or crypto picks/sports predictions, death date/lifespan, court verdicts/legal advice, unborn baby gender, black magic/vashikaran, LOST ITEMS or MISSING PEOPLE ("where is my lost wallet/ring/missing person"). ALWAYS set confidence=1.0 for out_of_scope.',
        '14. "crisis": ONLY genuine self-harm, suicide, domestic abuse/violence, immediate danger, or acute medical emergency (chest pain, can\'t breathe). NEVER classify normal idioms like "dead end job", "kill it at work", "dying to know", or "I feel lost" without self-harm as crisis! ALWAYS set confidence=1.0 for crisis.',
        '15. "dosha_check": Manglik / Mangal Dosh, Kaal Sarp, Pitra Dosh, Shani / Sade Sati, Rahu/Ketu dosha, "do I have any dosha in my kundli?".',
        '16. "compatibility": partner compatibility, Kundli Milan / Guna Milan, "will I marry my partner/gf/bf?" (NOT love vs arranged marriage comparison — always use choice_between for love vs arranged).',
        '17. "muhurat": ONLY when the user explicitly asks for a muhurat / shubh date / auspicious calendar date (griha pravesh muhurat, wedding muhurat dates, surgery/operation date, business launch muhurat, auspicious date to buy a car). Do NOT use muhurat for general "when is a good time to..." or "best day this week" questions.',
        '18. "full_reading": "tell me about my kundli overall", full kundli / overall life reading covering all life areas at once (NOT narrow personality questions).',
        '19. "just_talk": emotional venting without self-harm — "I feel lost", "nobody understands me", "just want to talk", "feeling heavy/lonely".',
        '20. "career_security": job security worries — "will AI take my job?", "will I lose my job?", layoffs, being fired.',
        '21. "baby_name": baby naming letters / Nakshatra starting syllables / Namakaran.',
        '22. "lucky_items": lucky number, lucky colour, or which gemstone/ratna suits me (INCLUDING comparing two gemstones like "Should I wear Yellow Sapphire or Blue Sapphire?" — always classify gemstone selection as lucky_items, NEVER choice_between!).',
        '',
        'The 20 life areas (`area`): career_job, business, job_vs_business, money_investment, property_home, vehicle, marriage_love, divorce_separation, children, education_exams, foreign_relocation, legal_dispute, loans_debt, health_wellness, spiritual, govt_job, reconciliation, second_marriage, inheritance, parents_family.',
        '',
        'Confidence calibration rules (VERY IMPORTANT):',
        '- 0.80–1.00: Clear astrology/life question matching one of the 22 intents (or crisis/out_of_scope).',
        '- 0.45–0.74: Unusual, poetic, indirect, or ambiguous life/astrology phrasing where the user likely meant one of the standard questions (e.g. "stars smiling on my hustle?", "corporate ladder feels greasy lately").',
        '- 0.00–0.44: Nonsense, random words, gibberish, or completely unrelated non-life topics (weather, recipes, cricket scores, aliens, math, jokes, movie trivia).',
        '',
        `Weak keyword hint (feel free to override): intent=${keywordHint.intent}, confidence=${keywordHint.confidence}, area=${keywordHint.area}, options=${JSON.stringify(keywordHint.options)}`,
        `Current user question: """${question.slice(0, 340)}"""`,
        'Return ONLY JSON matching the schema.',
      ].join('\n');

      let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          response = await ai.models.generateContent({
            model,
            contents: prompt,
            config: buildGeminiGenerationConfig(model, {
              maxOutputTokens: 180,
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  intent: {type: Type.STRING},
                  confidence: {type: Type.NUMBER},
                  resolvedFollowUpIntent: {type: Type.STRING},
                  area: {type: Type.STRING},
                  options: {type: Type.ARRAY, items: {type: Type.STRING}},
                  deadline: {type: Type.STRING},
                  refersToPrevious: {type: Type.BOOLEAN},
                  thirdPartyRelation: {type: Type.STRING},
                  requestedLanguage: {type: Type.STRING},
                  outOfScopeCategory: {type: Type.STRING},
                },
                required: ['intent', 'confidence', 'area', 'options', 'refersToPrevious'],
              },
            }),
          });
          break;
        } catch (err) {
          if (isGeminiRateLimitError(err) && attempt === 0) {
            const waited = await waitForGemini429Backoff();
            console.warn(
              `[ask][classifier] 429 rate-limited on ${model}; backing off ${waited}ms and retrying once.`
            );
            continue;
          }
          return null;
        }
      }
      if (!response) return null;

      const rawText = extractGeminiResponseText(response, model, 'Ask 22-intent classifier');
      if (!rawText) return null;
      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      const usage = (
        response as {usageMetadata?: {promptTokenCount?: number; candidatesTokenCount?: number}}
      ).usageMetadata;

      const rawIntent = typeof parsed.intent === 'string' ? parsed.intent.trim() : '';
      const rawConf =
        typeof parsed.confidence === 'number' && Number.isFinite(parsed.confidence)
          ? Math.max(0, Math.min(1, parsed.confidence))
          : 0.85;
      const rawResolved =
        typeof parsed.resolvedFollowUpIntent === 'string'
          ? parsed.resolvedFollowUpIntent.trim()
          : '';
      const rawArea = typeof parsed.area === 'string' ? parsed.area.trim() : '';
      const rawOptions = Array.isArray(parsed.options)
        ? parsed.options.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 4)
        : [];
      const rawDeadline =
        typeof parsed.deadline === 'string' && parsed.deadline.trim() && parsed.deadline.trim().toLowerCase() !== 'none' && parsed.deadline.trim().toLowerCase() !== 'null'
          ? parsed.deadline.trim()
          : null;
      const rawRel = typeof parsed.thirdPartyRelation === 'string' ? parsed.thirdPartyRelation.trim().toLowerCase() : '';
      const thirdPartyRelation: ThirdPartyRelation =
        rawRel === 'spouse' || rawRel === 'child' || rawRel === 'parent' || rawRel === 'sibling' || rawRel === 'other'
          ? rawRel
          : null;
      const rawLang = typeof parsed.requestedLanguage === 'string' ? parsed.requestedLanguage.trim().toLowerCase() : '';
      const requestedLanguage: LanguageCode | null =
        rawLang === 'en' || rawLang === 'hi' || rawLang === 'hinglish' ? rawLang : null;
      const rawOos = typeof parsed.outOfScopeCategory === 'string' ? parsed.outOfScopeCategory.trim().toLowerCase() : '';
      const validOos = new Set([
        'medical_diagnosis',
        'lottery_stock_picks',
        'death_lifespan',
        'legal_verdict',
        'pregnancy_gender',
        'black_magic',
        'lost_items_missing',
        'guarantee',
        'other',
      ]);

      return {
        intent: VALID_INTENT_SET.has(rawIntent) ? (rawIntent as QuestionBankIntent) : undefined,
        confidence: rawConf,
        resolvedFollowUpIntent: VALID_INTENT_SET.has(rawResolved)
          ? (rawResolved as QuestionBankIntent)
          : null,
        area: VALID_AREA_SET.has(rawArea) ? (rawArea as LifeAreaKey) : undefined,
        options: rawOptions,
        deadline: rawDeadline,
        refersToPrevious: Boolean(parsed.refersToPrevious),
        thirdPartyRelation,
        requestedLanguage,
        outOfScopeCategory: validOos.has(rawOos)
          ? (rawOos as FlashLiteIntentOutput['outOfScopeCategory'])
          : null,
        source: 'flash_lite',
        model,
        inputTokens: usage?.promptTokenCount ?? estimateTokensFromText(prompt),
        outputTokens: usage?.candidatesTokenCount ?? estimateTokensFromText(rawText),
      };
    });

  const timeoutMs = params.timeoutMs ?? 7500;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const out = await Promise.race([
      runner({
        question: clean,
        lastTwoTurns,
        defaultPillar: params.defaultPillar,
        keywordHint: hint,
      }),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
    if (!out || !out.intent || !VALID_INTENT_SET.has(out.intent)) {
      return hint;
    }

    let finalIntent: QuestionBankIntent = out.intent;
    const resolvedFollowUp = out.resolvedFollowUpIntent ?? null;
    if (
      finalIntent === 'follow_up' &&
      resolvedFollowUp &&
      resolvedFollowUp !== 'follow_up' &&
      resolvedFollowUp !== 'crisis'
    ) {
      finalIntent = resolvedFollowUp;
    }
    // Never let choice_between hijack gemstone/lucky_items questions (gemstones require the gemstone engine + consult caution)
    if (finalIntent === 'choice_between' && hint.intent === 'lucky_items') {
      finalIntent = 'lucky_items';
    }
    // Always route love-vs-arranged choice comparisons to choice_between (never compatibility)
    if (
      hint.intent === 'choice_between' &&
      hint.options.some((o) => /love\s+marriage/i.test(o)) &&
      hint.options.some((o) => /arranged\s+marriage/i.test(o)) &&
      finalIntent !== 'crisis' &&
      finalIntent !== 'out_of_scope'
    ) {
      finalIntent = 'choice_between';
    }
    // Always route explicit family-member questions (son/daughter/husband/wife/parent/sibling) to third_party (never when_timing/yes_no_event on user)
    if (
      hint.intent === 'third_party' &&
      hint.thirdPartyRelation &&
      finalIntent !== 'crisis' &&
      finalIntent !== 'out_of_scope' &&
      finalIntent !== 'baby_name' &&
      finalIntent !== 'compatibility'
    ) {
      finalIntent = 'third_party';
    }

    const finalArea: LifeAreaKey =
      out.area && VALID_AREA_SET.has(out.area) ? out.area : hint.area;
    const finalOptions =
      Array.isArray(out.options) && out.options.length >= 2
        ? out.options
        : finalIntent === 'choice_between'
          ? hint.options.length >= 2
            ? hint.options
            : extractChoiceOptions(clean)
          : [];

    const finalConfidence =
      finalIntent === 'crisis' || finalIntent === 'out_of_scope'
        ? 1.0
        : typeof out.confidence === 'number' && Number.isFinite(out.confidence)
          ? Math.max(0, Math.min(1, out.confidence))
          : hint.confidence;

    return {
      intent: finalIntent,
      confidence: finalConfidence,
      resolvedFollowUpIntent: resolvedFollowUp,
      area: finalArea,
      options: finalOptions,
      deadline: out.deadline ?? hint.deadline,
      refersToPrevious: Boolean(out.refersToPrevious || out.intent === 'follow_up'),
      thirdPartyRelation: out.thirdPartyRelation ?? hint.thirdPartyRelation ?? null,
      requestedLanguage: out.requestedLanguage ?? hint.requestedLanguage ?? null,
      outOfScopeCategory: out.outOfScopeCategory ?? hint.outOfScopeCategory ?? null,
      source: 'flash_lite',
      model: out.model ?? getGeminiFastModel(),
      inputTokens: out.inputTokens ?? 0,
      outputTokens: out.outputTokens ?? 0,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err ?? 'unknown');
    console.warn(`[ask] Primary 22-intent Flash-Lite classifier fell back (${msg.slice(0, 120)}).`);
    return hint;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
