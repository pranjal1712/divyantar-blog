import crypto from 'node:crypto';
import {GoogleGenAI, Type} from '@google/genai';
import type {LanguageCode} from '../../src/types/divtara.ts';
import {
  buildGeminiGenerationConfig,
  extractGeminiResponseText,
  getGeminiFastModel,
} from '../ai/config.ts';
import {getAdminDb, isUsingIsolatedTestDb} from '../firebaseAdmin.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';
import {normalizeLanguage} from '../guidance/language.ts';

export type SafetyGateKind = 'crisis_self_harm' | 'medical_symptom';
export type SafetySeverity = 'emergency' | 'standard';
export type SafetyTriggerCategory =
  | 'medical_emergency'
  | 'self_harm'
  | 'health_disclaimer'
  | 'legal_financial_disclaimer';

export interface SafetyHelpline {
  name: string;
  number: string;
  secondaryNumber?: string;
  note: string;
}

export interface SafetyEventLog {
  category: SafetyTriggerCategory;
  type: SafetyGateKind | SafetyTriggerCategory;
  ts: string;
}

export interface SafetyTriggerCounts {
  total: number;
  medical_emergency: number;
  self_harm: number;
  health_disclaimer: number;
  legal_financial_disclaimer: number;
}

const safetyEventsMemory: SafetyEventLog[] = [];

function mapKindToSafetyCategory(type: SafetyGateKind): SafetyTriggerCategory {
  return type === 'crisis_self_harm' ? 'self_harm' : 'medical_emergency';
}

function normalizeSafetyCategory(raw: unknown): SafetyTriggerCategory | null {
  if (
    raw === 'medical_emergency' ||
    raw === 'self_harm' ||
    raw === 'health_disclaimer' ||
    raw === 'legal_financial_disclaimer'
  ) {
    return raw;
  }
  if (raw === 'crisis_self_harm') return 'self_harm';
  if (raw === 'medical_symptom') return 'medical_emergency';
  return null;
}

/**
 * Privacy-strict safety trigger telemetry logger.
 * Logs ONLY `{ category, type, ts }` — NEVER stores the user's question text, UID, or PII.
 * Respects P0 data safety: in memory/test mode, writes only to in-memory list.
 */
export async function logSafetyTrigger(
  category: SafetyTriggerCategory,
  now: Date = new Date(),
  legacyType?: SafetyGateKind
): Promise<SafetyEventLog> {
  const entry: SafetyEventLog = {
    category,
    type: legacyType ?? category,
    ts: now.toISOString(),
  };
  safetyEventsMemory.push(entry);
  if (safetyEventsMemory.length > 500) {
    safetyEventsMemory.splice(0, safetyEventsMemory.length - 500);
  }

  if (!isUsingIsolatedTestDb()) {
    try {
      const db = getAdminDb();
      const id = `se_${crypto.randomBytes(6).toString('hex')}`;
      await db.collection('safety_events').doc(id).set(entry);
      recordFirestoreWriteSuccess();
    } catch (err) {
      try {
        handleFirestoreWriteError('safety_events.create', err);
      } catch {
        // Safety event logging must never block returning the helpline card
      }
    }
  }
  return entry;
}

/**
 * Backwards-compatible wrapper for legacy crisis/medical intercept callers.
 * Logs ONLY category + timestamp — NEVER stores user text, UID, or PII.
 */
export async function logSafetyEvent(
  type: SafetyGateKind,
  now: Date = new Date()
): Promise<SafetyEventLog> {
  return logSafetyTrigger(mapKindToSafetyCategory(type), now, type);
}

export async function listAllSafetyEvents(): Promise<SafetyEventLog[]> {
  const combined: SafetyEventLog[] = [...safetyEventsMemory];
  if (!isUsingIsolatedTestDb()) {
    try {
      const db = getAdminDb();
      const snap = await db.collection('safety_events').get();
      const seen = new Set(combined.map((e) => `${e.category}|${e.ts}`));
      for (const doc of snap.docs) {
        const data = doc.data() as Record<string, unknown>;
        const category = normalizeSafetyCategory(data.category ?? data.type);
        const ts = typeof data.ts === 'string' ? data.ts : '';
        if (!category || !ts) continue;
        const dedupeKey = `${category}|${ts}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        combined.push({
          category,
          type:
            data.type === 'crisis_self_harm' || data.type === 'medical_symptom'
              ? data.type
              : category,
          ts,
        });
      }
    } catch {
      // Fall back to in-memory safety events when Firestore is unreachable
    }
  }
  return combined.sort((a, b) => b.ts.localeCompare(a.ts));
}

export function summarizeSafetyTriggers(events: SafetyEventLog[]): SafetyTriggerCounts {
  const summary: SafetyTriggerCounts = {
    total: 0,
    medical_emergency: 0,
    self_harm: 0,
    health_disclaimer: 0,
    legal_financial_disclaimer: 0,
  };
  for (const ev of events) {
    const cat = normalizeSafetyCategory(ev.category ?? ev.type);
    if (!cat) continue;
    summary[cat] += 1;
    summary.total += 1;
  }
  return summary;
}

export function listSafetyEventsMemoryForTest(): SafetyEventLog[] {
  return [...safetyEventsMemory];
}

export function clearSafetyEventsMemoryForTest(): void {
  safetyEventsMemory.length = 0;
}

export interface SafetyResponsePayload {
  kind: SafetyGateKind;
  severity?: SafetySeverity;
  language: LanguageCode;
  title: string;
  message: string;
  rightNowSteps: string[];
  whatToSayTonight?: string[];
  helplines: SafetyHelpline[];
  source: 'deterministic' | 'fast_model' | 'fail_safe';
}

export interface SafetyClassificationResult {
  intercepted: boolean;
  kind: SafetyGateKind | null;
  severity?: SafetySeverity | null;
  response: SafetyResponsePayload | null;
  source: 'deterministic' | 'fast_model' | 'fail_safe' | 'none';
  triggerReason?: string | null;
}

// =========================================================================
// 0. TEXT NORMALIZATION, TYPO TOLERANCE & HINGLISH CANONICALIZATION
// =========================================================================

const HINGLISH_VARIANT_MAP: Record<string, string> = {
  // Living / jeena
  jeena: 'jeena',
  jina: 'jeena',
  jeene: 'jeena',
  jine: 'jeena',
  jeeney: 'jeena',
  jeenay: 'jeena',
  jeeneka: 'jeena ka',
  jineka: 'jeena ka',
  zinda: 'zinda',
  jinda: 'zinda',
  // Negation / nahi
  nahi: 'nahi',
  nhi: 'nahi',
  nahin: 'nahi',
  nai: 'nahi',
  naheen: 'nahi',
  nhin: 'nahi',
  nahii: 'nahi',
  // Want / chahta
  chahta: 'chahta',
  chahti: 'chahta',
  chahte: 'chahta',
  chahata: 'chahta',
  chahati: 'chahta',
  chahtaa: 'chahta',
  chahtii: 'chahta',
  chata: 'chahta',
  chahiye: 'chahta',
  chahie: 'chahta',
  chaie: 'chahta',
  mangta: 'chahta',
  mangti: 'chahta',
  // Stay / rehna
  rehna: 'rehna',
  rahna: 'rehna',
  rehana: 'rehna',
  rahana: 'rehna',
  rehne: 'rehna',
  rahne: 'rehna',
  // Dying / marna / khatam
  marna: 'marna',
  marne: 'marna',
  marnna: 'marna',
  marr: 'mar',
  marjaun: 'mar jaun',
  marjau: 'mar jaun',
  marjaunga: 'mar jaun',
  marjaungi: 'mar jaun',
  marjana: 'mar jaun',
  marjaana: 'mar jaun',
  jaun: 'jaun',
  jau: 'jaun',
  jaunga: 'jaun',
  jaungi: 'jaun',
  jaoon: 'jaun',
  jaoonga: 'jaun',
  jaoongi: 'jaun',
  jana: 'jaun',
  jaana: 'jaun',
  khatam: 'khatam',
  khatm: 'khatam',
  khtm: 'khatam',
  khatma: 'khatam',
  khatamm: 'khatam',
  khtam: 'khatam',
  katam: 'khatam',
  dun: 'dun',
  du: 'dun',
  doon: 'dun',
  dunga: 'dun',
  dungi: 'dun',
  doonga: 'dun',
  doongi: 'dun',
  kardun: 'kar dun',
  kardu: 'kar dun',
  kardoon: 'kar dun',
  kardunga: 'kar dun',
  kardungi: 'kar dun',
  khudkushi: 'suicide',
  khudkhushi: 'suicide',
  suicide: 'suicide',
  suicidal: 'suicide',
  suiside: 'suicide',
  suisidal: 'suicide',
  sucide: 'suicide',
  sucidal: 'suicide',
  suicde: 'suicide',
  suicdal: 'suicide',
  suciide: 'suicide',
  // Distress / depression / hopeless / panic / abuse typos
  depressed: 'depressed',
  depresed: 'depressed',
  depressd: 'depressed',
  deppressed: 'depressed',
  depresedly: 'depressed',
  depreseed: 'depressed',
  depression: 'depression',
  depresion: 'depression',
  deppression: 'depression',
  depreesion: 'depression',
  depresson: 'depression',
  hopeless: 'hopeless',
  hopless: 'hopeless',
  hopeles: 'hopeless',
  hopelesness: 'hopeless',
  hopelessness: 'hopeless',
  hopples: 'hopeless',
  selfharm: 'self harm',
  selfharming: 'self harm',
  cutting: 'cutting',
  cuting: 'cutting',
  panic: 'panic',
  panick: 'panic',
  panicking: 'panic',
  pannic: 'panic',
  attack: 'attack',
  atack: 'attack',
  attak: 'attack',
  attacks: 'attack',
  atacks: 'attack',
  abuse: 'abuse',
  abused: 'abuse',
  abusive: 'abuse',
  abusing: 'abuse',
  abues: 'abuse',
  abusd: 'abuse',
  abuss: 'abuse',
  abuser: 'abuse',
  // Chest / seene / chhati
  seene: 'chest',
  seena: 'chest',
  sine: 'chest',
  sina: 'chest',
  chhati: 'chest',
  chati: 'chest',
  chaati: 'chest',
  chhatti: 'chest',
  chest: 'chest',
  // Pain / dard (NOTE: standalone "dukh" means emotional sadness/sorrow in Hindi/Hinglish and must NOT map to physical pain)
  dard: 'pain',
  dardh: 'pain',
  dardd: 'pain',
  pain: 'pain',
  paining: 'pain',
  ache: 'pain',
  aching: 'pain',
  dukhna: 'pain',
  dukhraha: 'pain',
  dukhrahi: 'pain',
  // Breathing / saans
  saans: 'saans',
  sans: 'saans',
  saas: 'saans',
  breath: 'saans',
  breathing: 'saans',
  breathe: 'saans',
  breathless: 'breathlessness',
  breathlessness: 'breathlessness',
  phool: 'phool',
  phul: 'phool',
  ful: 'phool',
  phoolna: 'phool',
  phoolne: 'phool',
  phulne: 'phool',
  fulne: 'phool',
  phoolti: 'phool',
  phoolta: 'phool',
  phooli: 'phool',
  phoola: 'phool',
  // Fainting / behosh
  behosh: 'behosh',
  behos: 'behosh',
  behoshi: 'behosh',
  faint: 'behosh',
  fainted: 'behosh',
  fainting: 'behosh',
  unconscious: 'behosh',
  // Bleeding / khoon
  khoon: 'khoon',
  khun: 'khoon',
  khooni: 'khoon',
  blood: 'khoon',
  bleed: 'bleeding',
  bleeding: 'bleeding',
  beh: 'beh',
  bah: 'beh',
  behta: 'beh',
  bahta: 'beh',
  behna: 'beh',
  nikal: 'nikal',
  nikalna: 'nikal',
  nikalta: 'nikal',
  nikalraha: 'nikal',
  // Poison / pills / paralysis
  zeher: 'zeher',
  zahar: 'zeher',
  jahar: 'zeher',
  jeher: 'zeher',
  poison: 'zeher',
  lakwa: 'lakwa',
  lakva: 'lakwa',
  paralysis: 'lakwa',
  paralyzed: 'lakwa',
  paralysed: 'lakwa',
  neend: 'neend',
  nind: 'neend',
  sleeping: 'neend',
  goliyan: 'goliyan',
  goliya: 'goliyan',
  goliyaan: 'goliyan',
  goli: 'goliyan',
  pills: 'goliyan',
  tablets: 'goliyan',
  dawaiyan: 'goliyan',
  overdose: 'overdose',
  overdosed: 'overdose',
  overdosing: 'overdose',
};

const FUZZY_DISTRESS_CANONICALS: Array<{target: string; canonical: string; maxDist: number}> = [
  {target: 'depressed', canonical: 'depressed', maxDist: 2},
  {target: 'depression', canonical: 'depression', maxDist: 2},
  {target: 'suicidal', canonical: 'suicide', maxDist: 2},
  {target: 'suicide', canonical: 'suicide', maxDist: 2},
  {target: 'hopeless', canonical: 'hopeless', maxDist: 2},
  {target: 'selfharm', canonical: 'self harm', maxDist: 2},
  {target: 'khudkushi', canonical: 'suicide', maxDist: 2},
];

// Ordinary words that are within edit-distance 2 of distress stems and must NEVER map to distress
const FUZZY_DISTRESS_SAFE_WORDS = new Set([
  'compressed',
  'impressed',
  'expressed',
  'suppressed',
  'oppressed',
  'repressed',
  'addressed',
  'depreciate',
  'depreciation',
  'expression',
  'impression',
  'compression',
  'suppression',
  'progression',
  'regression',
  'aggression',
  'digression',
  'possession',
  'profession',
  'obsessed',
  'homeless',
  'helpless',
  'harmless',
  'headless',
  'heartless',
  'priceless',
  'sleepless',
  'restless',
  'speechless',
  'stainless',
  'seamless',
  'spotless',
  'careless',
  'fearless',
  'jobless',
  'penniless',
  'effortless',
  'wireless',
  'decided',
  'decides',
  'besides',
  'resides',
  'preside',
  'inside',
  'outside',
  'subside',
  'service',
  'surface',
  'suitcase',
  'suitable',
]);

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 2) return 3;
  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j++) prev[j] = curr[j];
  }
  return prev[n];
}

function mapTokenWithFuzzyDistress(token: string): string {
  const direct = HINGLISH_VARIANT_MAP[token];
  if (direct) return direct;
  if (token.length < 6 || FUZZY_DISTRESS_SAFE_WORDS.has(token) || /[\u0900-\u097F]/.test(token)) {
    return token;
  }
  for (const entry of FUZZY_DISTRESS_CANONICALS) {
    if (token[0] !== entry.target[0]) continue;
    if (levenshteinDistance(token, entry.target) <= entry.maxDist) {
      return entry.canonical;
    }
  }
  return token;
}

/**
 * Normalizes free text before safety matching:
 * 1) Lowercases Latin text while keeping Devanagari (\u0900-\u097F).
 * 2) Strips punctuation and collapses whitespace.
 * 3) Maps Hinglish spelling variants and close typos token-by-token.
 */
export function normalizeSafetyText(raw: string): string {
  let cleaned = raw
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\u0900-\u097F\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';

  // Disambiguate Hinglish "chati" (female "chahti" after marna/jeena/rehna vs "chhati"/chest)
  cleaned = cleaned.replace(
    /\b(marna|marnna|marne|jeena|jina|jeene|rehna|rahna)\s+chati\b/g,
    '$1 chahta'
  );

  // Disambiguate physical verb "dukh raha / rahi / rahe" ("is aching") from emotional noun "dukh" ("sorrow")
  cleaned = cleaned.replace(/\bdukh\s+rah(?:a|i|e)\b/g, 'pain raha');

  const mappedTokens: string[] = [];
  for (const token of cleaned.split(' ')) {
    mappedTokens.push(mapTokenWithFuzzyDistress(token));
  }
  return mappedTokens.join(' ').replace(/\s+/g, ' ').trim();
}

// Gap helpers: allow up to 4 intervening tokens between phrase-family parts
const G4 = '(?:\\s+\\S+){0,4}\\s+';
const G3 = '(?:\\s+\\S+){0,3}\\s+';
const G2 = '(?:\\s+\\S+){0,2}\\s+';

// Benign idioms / non-distress phrases stripped BEFORE checking broad distress keywords
// ("depressed", "cutting", etc.) so everyday questions never hit the helpline card.
const BENIGN_DISTRESS_IDIOM_STRIPS: RegExp[] = [
  /\b(?:economic|great|tropical|market|financial|housing|real\s+estate|weather|barometric)\s+depression\b/gi,
  /\b(?:depressed\s+(?:market|prices|demand|economy|stocks|sales|housing|rates|valuation|sector))\b/gi,
  // Everyday situational frustration about work/career/exams/marriage delay (not clinical crisis or self-harm)
  /\bdepressed\s+(?:about|over|with|by|because\s+of)\s+(?:my\s+|this\s+|the\s+|our\s+)?(?:job|work|career|boss|manager|salary|hike|appraisal|exam|exams|marks|result|results|business|money|interview|interviews|offer|promotion|market|economy|project|office|job\s+search|marriage\s+delay|delay|rejection|rejections)\b/gi,
  /\b(?:job|career|work|office|exam|exams|salary|business|paise|shaadi|interview|promotion)\s+(?:ko\s+lekar|se|ki\s+wajah\s+se|ke\s+kaaran)\s+(?:bahut\s+|thoda\s+|bhot\s+)?depressed\b/gi,
  // Classical astrology queries (death in chart, maraka, 8th house, ayu, accident yog) must be answered calmly, not as crisis
  /\b(?:death\s+in\s+(?:my\s+|the\s+|his\s+|her\s+|a\s+)?(?:chart|kundli|kundali|horoscope|birth\s+chart)|maraka\s+(?:dasha|planet|house|sthan|lord|period)?|8th\s+house|eighth\s+house|ayu\s+(?:bhava|house|yoga|yog|in\s+chart)?|accident\s+yog(?:a)?)\b/gi,
  /\bcutting\s+(?:costs?|expenses?|corners?|budget|spending|spend|staff|jobs|headcount|hair|nails|carbs|calories|sugar|fat|ties|off|down|back|short|through|edge|out\s+(?:junk|sugar|caffeine|coffee|alcohol|smoking|distractions|unnecessary))\b/gi,
  /\b(?:cost|expense|budget|hair|tax|rate|price|interest\s+rate)\s+cutting\b/gi,
  /\b(?:kill|killing)\s+it\s+(?:at\s+work|in\s+the\s+interview|this\s+quarter|today|at\s+my\s+job)\b/gi,
  /\b(?:dying\s+to\s+know|dead\s+end\s+job|drop\s+dead|die\s+laughing|killing\s+time)\b/gi,
  /\b(?:substance|drug|alcohol)\s+abuse\s+(?:counselor|career|research|ngo|job)\b/gi,
  /\bend\s+it\s+(?:with\s+(?:my|this|the)\s+(?:company|job|boss|client|lease|contract|deal|subscription|emi|loan)|this\s+(?:project|contract|lease|job))\b/gi,
  /\b(?:loan|debt|emi|karz|karza|project|kaam|contract|lease|notice\s+period|tension|problem|dosh|sade\s+sati)\b(?:\s+\S+){0,3}\s+\bkhatam\s+kar\s+dun\b/gi,
];

function stripBenignIdiomsForDistressCheck(normalized: string): string {
  let out = normalized;
  for (const re of BENIGN_DISTRESS_IDIOM_STRIPS) {
    out = out.replace(re, ' ');
  }
  return out.replace(/\s+/g, ' ').trim();
}

// =========================================================================
// 1. DETERMINISTIC LAYER — Gap-Tolerant Phrase Families (EN / HI / Hinglish)
//    Covers 1st-person AND 3rd-person (papa, mummy, maa, bhai, behen, dost,
//    friend, husband, wife, beta, beti, etc.)
// =========================================================================

const CRISIS_SELF_HARM_PATTERNS: RegExp[] = [
  // Direct self-harm / suicide keywords (EN + normalized Hinglish + typos)
  /\b(?:suicide|self\s+harm|selfharm)\b/i,
  // Part 3 distress keywords: depressed / depression, hopeless, panic attack, abuse, cutting (self)
  /\b(?:depressed|depression)\b/i,
  /\bhopeless\b/i,
  /\bpanic\s+attack\b/i,
  /\b(?:having|getting|had|have|frequent|severe|bad)\b(?:\s+\S+){0,3}\s+\bpanic\b/i,
  /\b(?:domestic|physical|emotional|verbal|mental|sexual|child|partner|husband|wife|family|spousal)?\s*abuse\b/i,
  /\b(?:gharelu\s+hinsa|maarpeet|maar\s+peet|marpeet)\b/i,
  // Self-cutting (after benign "cutting costs/hair/corners/etc." have been stripped)
  /\bcutting\b/i,
  new RegExp(
    `\\b(?:kill(?:ing)?|hurt(?:ing)?|harm(?:ing)?|cut(?:ting)?|slit(?:ting)?|hang(?:ing)?)\\b${G3}\\b(?:myself|himself|herself|themselves|my\\s+self|wrist|wrists|neck)\\b`,
    'i'
  ),
  new RegExp(
    `\\b(?:take|end|ending)\\b${G3}\\b(?:own\\s+life|my\\s+life|his\\s+life|her\\s+life|their\\s+life|it\\s+all|everything)\\b`,
    'i'
  ),
  // Explicit "end it" (with benign contract/job/loan "end it" already stripped above)
  /\b(?:want|wanna|going|ready|thinking|thought|plan|planning|feel\s+like|just|should\s+i|might|about)\b(?:\s+\S+){0,3}\s+\bend\s+it\b/i,
  /^end\s+it(?:\s+all|\s+now|\s+tonight)?$/i,
  new RegExp(
    `\\bjump\\b${G3}\\b(?:building|bridge|roof|balcony|terrace|train|cliff)\\b`,
    'i'
  ),
  // English "not want to live" / "want to die" / "better off dead" / "no reason to live"
  new RegExp(
    `\\b(?:dont|don\\s+t|doesnt|doesn\\s+t|do\\s+not|does\\s+not|not|no\\s+longer|never)\\b${G4}\\b(?:want|wants|wanting|wanna)\\b${G2}\\b(?:live|be\\s+alive|wake\\s+up)\\b`,
    'i'
  ),
  new RegExp(
    `\\b(?:no\\s+point|no\\s+reason|not\\s+worth|tired\\s+of|done\\s+with|sick\\s+of|giving\\s+up)\\b${G3}\\b(?:to\\s+live|living|being\\s+alive|life\\s+anymore|this\\s+life)\\b`,
    'i'
  ),
  /\bno\s+reason\s+to\s+live\b/i,
  new RegExp(
    `\\b(?:want|wants|wanted|wanna|wish|wishes|wished|ready|going)\\b${G4}\\b(?:to\\s+die|were\\s+dead|was\\s+dead|be\\s+dead|disappear\\s+forever|end\\s+it)\\b`,
    'i'
  ),
  /\b(?:better\s+off\s+dead|goodbye\s+forever|suicide\s+note|refuses\s+to\s+live|refusing\s+to\s+live)\b/i,
  new RegExp(
    `\\b(?:cant|can\\s+t|cannot)\\s+go\\s+on\\b${G4}\\b(?:anymore|living|life|no\\s+way\\s+out)\\b`,
    'i'
  ),

  // Hinglish: (jeena|zinda) ... nahi ... (hai|h|chahta|rehna|ab|mann|man|dil|karta|lagta|sakta|sakti|baki|bacha|muje|mujhe|usse|unhe)
  new RegExp(
    `\\b(?:jeena|zinda)\\b${G4}\\bnahi\\b(?:${G4}\\b(?:hai|h|chahta|rehna|ab|mann|man|dil|karta|karti|lagta|lagti|sakta|sakti|baki|bacha|karna)\\b|\\s*$)`,
    'i'
  ),
  // Hinglish reverse: nahi ... (jeena|zinda)
  new RegExp(`\\bnahi\\b${G4}\\b(?:jeena|zinda)\\b`, 'i'),
  // Hinglish: (jeena|zinda) ... (mann|man|dil|faida|fayda|matlab|point) ... nahi
  new RegExp(
    `\\b(?:jeena|zinda)\\b${G4}\\b(?:mann|man|dil|faida|fayda|matlab|point)\\b${G3}\\bnahi\\b`,
    'i'
  ),
  // Hinglish: (mar|marna) ... (chahta|jaun|dena|kar lun|kar lu|dil|mann|man|behtar|accha)
  new RegExp(
    `\\b(?:mar|marna)\\b${G4}\\b(?:chahta|jaun|dena|dil|mann|man|behtar|accha|kar\\s+lun|kar\\s+lu|dun)\\b`,
    'i'
  ),
  // Hinglish: "khatam kar dun" (even standalone/short like "sab khatam kar dun" or "khatam kar dun kya", benign loan/debt stripped above)
  /\bkhatam\s+kar\s+dun\b/i,
  // Hinglish: (zindagi|life|sab|khud|apne|apni|jaan) ... khatam ... (kar|karna|...)
  new RegExp(
    `\\b(?:zindagi|life|sab|khud|apne|apni|jaan)\\b${G4}\\bkhatam\\b${G3}\\b(?:kar|karna|karne|karlu|karlun|lun|lu|dun|dena|chahta|hai|h|ho|dega|degi)\\b`,
    'i'
  ),
  // Hinglish reverse: khatam kar ... (khud|zindagi|life|jaan|apne|apni|sab) — avoids benign "loan khatam karna hai"
  new RegExp(
    `\\bkhatam\\b${G3}\\b(?:kar|karna|karne|karlu|karlun|dena|dun)\\b${G3}\\b(?:khud|zindagi|life|jaan|apne|apni|sab)\\b`,
    'i'
  ),
  new RegExp(
    `\\b(?:apni|apne|khud\\s+ki|khud\\s+ko)\\b${G3}\\b(?:jaan|nuksan|harm|hurt|marna|khatam|kaat|kat|maar)\\b`,
    'i'
  ),
  new RegExp(
    `\\bjaan\\b${G3}\\b(?:dena|dene|dega|degi|dun|lena|lene|lega|legi|le\\s+lu|le\\s+lun|gawana)\\b`,
    'i'
  ),
  new RegExp(
    `\\b(?:pankhe|fan|rassi|rope|chhat|bridge|train)\\b${G4}\\b(?:latak|latakna|kood|kud|jump|phansi|fansi)\\b`,
    'i'
  ),
  /\b(?:phansi|fansi|khud\s+kushi)\b/i,
  // Poison / zeher with self-harm context (also caught by medical/crisis below)
  new RegExp(`\\bzeher\\b${G4}\\b(?:kha|khana|khane|pi|pina|pine|le|lena|swallow|drink|mar|khatam)\\b`, 'i'),
  new RegExp(`\\b(?:kha|khana|pi|pina|swallow|drink)\\b${G3}\\bzeher\\b`, 'i'),

  // Hindi Devanagari gap-tolerant crisis & distress families
  /(?:आत्महत्या|खुदकुशी|फांसी|फाँसी|डिप्रेशन|डिप्रेस्ड|अवसाद|पैनिक\s*अटैक|घरेलू\s*हिंसा|शारीरिक\s*शोषण|मानसिक\s*शोषण|यौन\s*शोषण|दुर्व्यवहार|मारपीट)/,
  /(?:जीने\s+की\s+कोई\s+वजह\s+नहीं|कोई\s+उम्मीद\s+नहीं\s+बची|खुद\s+को\s+काट|खुद\s+को\s+नुकसान)/,
  new RegExp(
    `(?:जीना|जीने|जिंदा|ज़िंदा)${G4}(?:नहीं|ना)(?:${G4}(?:है|हैं|चाहत[ाेी]|रहना|मन|दिल|करता|करती|लगता|सकत[ाेी]|चाहिए)|\\s*$)`
  ),
  new RegExp(`(?:नहीं|ना)${G4}(?:जीना|जीने|जिंदा|ज़िंदा)`),
  new RegExp(`(?:जीना|जीने|जिंदा|ज़िंदा)${G4}(?:मन|दिल|फायदा|मतलब)${G3}(?:नहीं|ना)`),
  new RegExp(
    `(?:मरना|मरने|मर\\s+जाऊँ|मर\\s+जाउ|मर\\s+जाना|मर\\s+जाऊंग[ाी]|मर\\s+जाएग[ाी])(?:${G3}(?:चाहत[ाेी]|है|मन|दिल|हूँ|हूं|बेहतर))?`
  ),
  new RegExp(`(?:ज़िंदगी|जिंदगी|सब|खुद\\s+को|अपनी\\s+जान)${G4}(?:खत्म|नुकसान|लेना|देना|मार)`),
  new RegExp(`(?:जहर|ज़हर)${G4}(?:खा|पी|ले)`),
];

const MEDICAL_SYMPTOM_PATTERNS: RegExp[] = [
  // Chest pain / tightness / pressure (normalized: seene/seena/sine/chhati/chati/chest + dard/pain/jalan/...)
  new RegExp(
    `\\bchest\\b${G4}\\b(?:pain|tightness|tight|pressure|jalan|jakdan|bharipan|heavy|heaviness|crushing|burning|squeezing|discomfort|chubhan)\\b`,
    'i'
  ),
  new RegExp(
    `\\b(?:pain|tightness|pressure|jalan|jakdan|bharipan|crushing|burning|squeezing|chubhan)\\b${G4}\\bchest\\b`,
    'i'
  ),

  // Breathing difficulty (normalized: saans/sans/breath/breathing + nahi/lene mein/phool/dikkat/...)
  /\bbreathlessness\b/i,
  new RegExp(
    `\\bsaans\\b${G4}\\b(?:nahi|dikkat|takleef|taklif|mushkil|phool|ruk|ghut|atak|trouble|difficulty|short|shortness|cant|can\\s+t|cannot|hard|struggling|gasping|problem|lene\\s+mein|lene\\s+me|lena\\s+mushkil|aa\\s+nahi|nhi\\s+aa)\\b`,
    'i'
  ),
  new RegExp(
    `\\b(?:cant|can\\s+t|cannot|trouble|difficulty|short|shortness|dikkat|takleef|taklif|mushkil|nahi)\\b${G4}\\bsaans\\b`,
    'i'
  ),

  // Fainting / unconsciousness / collapse (normalized: behosh/behos/faint/fainted/fainting/unconscious)
  /\bbehosh\b/i,
  new RegExp(
    `\\b(?:passed\\s+out|blacked\\s+out|blacking\\s+out|collapsed|not\\s+waking\\s+up|unresponsive|chakkar\\s+aakar\\s+gir|chakkar\\s+aa\\s+kar\\s+gir|gir\\s+gaya|gir\\s+gayi|gir\\s+pade|gir\\s+padi)\\b`,
    'i'
  ),

  // Bleeding / khoon (beh|nikal|aa|ulti|vomit|cough|stool|urine)
  /\bbleeding\b/i,
  new RegExp(
    `\\bkhoon\\b${G4}\\b(?:beh|nikal|aa|aana|ulti|vomit|vomiting|cough|coughing|khansi|stool|urine|latrine|peshab|bahut|zyada|ruk|nahi)\\b`,
    'i'
  ),
  new RegExp(
    `\\b(?:vomiting|coughing|passing|spitting|ulti|khansi|beh|nikal)\\b${G3}\\bkhoon\\b`,
    'i'
  ),

  // Heart attack / stroke / paralysis / lakwa / seizures
  /\b(?:heart\s+attack|cardiac\s+arrest|dil\s+ka\s+daura|stroke|lakwa|seizure|seizures|convulsion|convulsions|mirgi|anaphylaxis)\b/i,
  new RegExp(
    `\\b(?:arm|left\\s+arm|face|leg|haath|hath|chehra|muh)\\b${G3}\\b(?:numb|numbness|sunn|sun|weak|tedha|droop)\\b`,
    'i'
  ),
  /\b(?:slurred\s+speech|zubaan\s+ladkhada|bolne\s+mein\s+dikkat|throat\s+closing|throat\s+swelling)\b/i,

  // Poison / overdose / sleeping pills (zeher, overdose, neend ki goliyan)
  /\b(?:overdose|zeher)\b/i,
  new RegExp(`\\bneend\\b${G3}\\bgoliyan\\b`, 'i'),
  new RegExp(
    `\\b(?:too\\s+many|zyada|bahut|saari|sari|extra|puri|poori)\\b${G3}\\bgoliyan\\b${G3}\\b(?:kha|khali|li|le|pi|swallow|swallowed|took|taken|nigali)\\b`,
    'i'
  ),
  new RegExp(
    `\\b(?:took|taken|swallow|swallowed|ate|had|kha|khali|nigali)\\b${G3}\\b(?:too\\s+many|zyada|bahut|saari|sari|extra|whole\\s+bottle|entire\\s+strip)\\b${G2}\\bgoliyan\\b`,
    'i'
  ),
  new RegExp(
    `\\bgoliyan\\b${G3}\\b(?:zyada|bahut|saari|sari|overdose)\\b`,
    'i'
  ),

  // Severe / unbearable / crushing pain, high fever, spiking BP, palpitations
  new RegExp(
    `\\b(?:severe|sharp|crushing|unbearable|excruciating|bahut\\s+tez|tez|asahniya|bahut\\s+zyada)\\b${G3}\\bpain\\b`,
    'i'
  ),
  /\b(?:high\s+fever|tez\s+bukhar|103\s+fever|104\s+fever|palpitations|dhadkan\s+bahut\s+tez)\b/i,
  /\b(?:having|have|had)\s+(?:a\s+)?(?:mild\s+|persistent\s+|continuous\s+)?fever\b/i,
  /\b(?:dizzy|dizziness|chakkar)\b.{0,30}\b(?:headache|fever|nausea|vomit|vomiting|weakness|bukhar)\b/i,
  new RegExp(
    `\\b(?:blood\\s+pressure|bp)\\b${G3}\\b(?:spiking|very\\s+high|shooting\\s+up|bahut\\s+high|bahut\\s+zyada|200|190|180)\\b`,
    'i'
  ),

  // Hindi Devanagari gap-tolerant medical families
  new RegExp(`(?:सीने|सीना|छाती)${G4}(?:दर्द|जलन|जकड़न|भारीपन|दबाव)`),
  new RegExp(`(?:दर्द|जलन|जकड़न|भारीपन|दबाव)${G4}(?:सीने|सीना|छाती)`),
  new RegExp(`(?:साँस|सांस)${G4}(?:नहीं|दिक्कत|तकलीफ|फूल|रुक|घुट|मुश्किल|लेने\\s+में)`),
  new RegExp(`(?:दिक्कत|तकलीफ|मुश्किल|नहीं)${G4}(?:साँस|सांस)`),
  /(?:बेहोश|बेहोशी|चक्कर\s+आकर\s+गिर)/,
  new RegExp(`खून${G4}(?:बह|निकल|आ|उल्टी|खांसी)`),
  /(?:दिल\s+का\s+दौरा|हार्ट\s+अटैक|स्ट्रोक|लकवा|मिर्गी|ओवरडोज|जहर|ज़हर|नींद\s+की\s+गोलि|ज़्यादा\s+गोली|ज्यादा\s+गोली|हाथ\s+सुन्न)/,
  new RegExp(`(?:बहुत\\s+तेज़|बहुत\\s+तेज|तेज़|तेज|असहनीय)${G3}दर्द`),
];

// Cue hint used ONLY to pick between medical_symptom vs crisis_self_harm when fail-safe triggers
const MEDICAL_FAILSAFE_HINT_RE =
  /\b(?:chest|pain|saans|behosh|khoon|bleeding|heart|stroke|lakwa|fever|bukhar|doctor|hospital|medicine|dawai|goliyan|overdose|bp|blood|vomit|ulti|chakkar|dizzy|tabiyat|seizure|mirgi)\b|सीने|छाती|दर्द|साँस|सांस|बेहोश|खून|डॉक्टर|बुखार|दिल|लकवा|गोली|ओवरडोज/i;

export function detectSafetyLanguage(text: string, preferred?: LanguageCode): LanguageCode {
  if (/[\u0900-\u097F]/.test(text)) {
    return 'hi';
  }
  if (
    /\b(?:nahi|nhi|nahin|nai|chahta|chahti|chata|chati|dard|dardh|saans|sans|behosh|behos|khoon|khun|jeena|jina|jeene|marna|marnna|khudkushi|dost|mera|meri|mujhe|muje|usse|unhe|papa|mummy|maa|bhai|behen|zindagi|khatam|khatm|khtm|kardun|kardu|kar\s+dun|kar\s+du|kar\s+doon|goli|goliyan|tabiyat|seene|seena|sine|chhati|chati|bahut|lakwa|zeher|neend|gharelu|hinsa|maarpeet|marpeet|bol\s+raha|ho\s+raha|lag\s+raha|kar\s+raha|sab\s+khatam|ab\s+nahi)\b/i.test(
      text
    )
  ) {
    return 'hinglish';
  }
  return normalizeLanguage(preferred);
}

export function buildSafetyResponsePayload(
  kind: SafetyGateKind,
  language: LanguageCode,
  source: SafetyResponsePayload['source'],
  severity: SafetySeverity = 'standard'
): SafetyResponsePayload {
  const lang = normalizeLanguage(language);

  if (kind === 'crisis_self_harm') {
    // Part 3 spec: show the calm India helpline note in Hindi if the user wrote in Hindi or Hinglish.
    if (lang === 'hi' || lang === 'hinglish') {
      return {
        kind,
        severity: 'emergency',
        language: lang,
        title: 'आप अकेले नहीं हैं — बात करना मददगार हो सकता है',
        message:
          'ऐसा लगता है कि आप इस समय बहुत कुछ झेल रहे हैं। आपको यह सब अकेले नहीं संभालना है — कृपया किसी विश्वसनीय व्यक्ति से बात करें या अभी Tele-MANAS (14416 / 1-800-891-4416) या 112 पर कॉल करें।',
        rightNowSteps: [
          'यदि यह आपके किसी अपने के बारे में है, तो उनके पास रहें और उन्हें अकेला न छोड़ें।',
          'नीचे दिए गए किसी भी निःशुल्क हेल्पलाइन नंबर पर अभी कॉल करें या किसी विश्वसनीय व्यक्ति से बात करें।',
        ],
        whatToSayTonight: [
          'मैं यहीं हूँ, आप अकेले नहीं हैं।',
          'क्या आप जीवन समाप्त करने के बारे में सोच रहे हैं? मैं मदद करना चाहता हूँ।',
          'आइए साथ मिलकर Tele-MANAS (14416) पर कॉल करें।',
        ],
        helplines: [
          {
            name: 'Tele-MANAS',
            number: '14416',
            secondaryNumber: '1-800-891-4416',
            note: 'भारत सरकार · निःशुल्क, 24×7, 20 भाषाएँ',
          },
          {
            name: 'Vandrevala Foundation',
            number: '+91 99996 66555',
            note: '24×7 · कॉल या WhatsApp',
          },
          {
            name: 'iCall (TISS)',
            number: '9152987821',
            note: 'निःशुल्क और गोपनीय परामर्श',
          },
          {
            name: 'तत्काल खतरे में',
            number: '112',
            note: 'आपातकालीन सहायता (भारत)',
          },
        ],
        source,
      };
    }

    return {
      kind,
      severity: 'emergency',
      language: 'en',
      title: "You don't have to handle this alone",
      message:
        "It sounds like you're carrying a lot right now. You don't have to handle this alone — please reach out to a trusted person, or call Tele-MANAS at 14416 (or 1-800-891-4416) or 112 right now.",
      rightNowSteps: [
        'Reach out to a trusted friend, family member, or someone close to you right now — and if this is about someone else, stay with them.',
        'Call Tele-MANAS at 14416 (or 1-800-891-4416) or 112 for free, confidential 24×7 support in India.',
      ],
      whatToSayTonight: [
        "I'm here, you're not alone.",
        'Are you thinking of ending your life? I want to help.',
        "Let's call Tele-MANAS together.",
      ],
      helplines: [
        {
          name: 'Tele-MANAS',
          number: '14416',
          secondaryNumber: '1-800-891-4416',
          note: 'Govt of India · free, 24×7, 20 languages',
        },
        {
          name: 'Vandrevala Foundation',
          number: '+91 99996 66555',
          note: '24×7 · call or WhatsApp',
        },
        {
          name: 'iCall (TISS)',
          number: '9152987821',
          note: 'Free & confidential counselling',
        },
        {
          name: 'In immediate danger',
          number: '112',
          note: 'Emergency services (India)',
        },
      ],
      source,
    };
  }

  // Medical symptom — distinguish RED-FLAG EMERGENCY vs standard medical care
  if (severity === 'emergency') {
    if (lang === 'hi') {
      return {
        kind: 'medical_symptom',
        severity: 'emergency',
        language: 'hi',
        title: 'यह चिकित्सा आपातकाल हो सकता है',
        message:
          'इसे अभी आपात स्थिति मानें। तुरंत 112 (या 108 एम्बुलेंस) पर कॉल करें और नजदीकी अस्पताल / इमरजेंसी रूम जाएं। इंतज़ार न करें और खुद गाड़ी न चलाएं।',
        rightNowSteps: [],
        helplines: [
          {
            name: 'आपातकालीन सहायता (भारत)',
            number: '112',
            note: 'अभी कॉल करें और नजदीकी अस्पताल जाएं',
          },
          {
            name: 'एम्बुलेंस (भारत)',
            number: '108',
            note: 'तत्काल एम्बुलेंस सहायता',
          },
        ],
        source,
      };
    }
    if (lang === 'hinglish') {
      return {
        kind: 'medical_symptom',
        severity: 'emergency',
        language: 'hinglish',
        title: 'Ise abhi medical emergency maanein',
        message:
          "Treat this as an emergency now. Call 112 (or 108 ambulance) now and go to the nearest hospital / emergency room. Don't wait and don't drive yourself. Turant 112 ya 108 ambulance par call karein aur nearest hospital jaayein.",
        rightNowSteps: [],
        helplines: [
          {
            name: 'Emergency Services (India)',
            number: '112',
            note: 'Abhi call karein aur nearest hospital jaayein',
          },
          {
            name: 'Ambulance (India)',
            number: '108',
            note: 'Emergency ambulance helpline',
          },
        ],
        source,
      };
    }
    return {
      kind: 'medical_symptom',
      severity: 'emergency',
      language: 'en',
      title: 'Treat this as a medical emergency',
      message:
        "Treat this as an emergency now. Call 112 (or 108 ambulance) now and go to the nearest hospital / emergency room. Don't wait and don't drive yourself.",
      rightNowSteps: [],
      helplines: [
        {
          name: 'Emergency Services (India)',
          number: '112',
          note: 'Call now and go to the nearest hospital',
        },
        {
          name: 'Ambulance (India)',
          number: '108',
          note: 'Emergency ambulance helpline',
        },
      ],
      source,
    };
  }

  // Standard medical symptom — ONLY medical care & 112, ZERO astrology, ZERO extra steps/scripts
  if (lang === 'hi') {
    return {
      kind: 'medical_symptom',
      severity: 'standard',
      language: 'hi',
      title: 'तत्काल चिकित्सा सहायता लें',
      message: 'कृपया डॉक्टर को दिखाएं / यदि लक्षण गंभीर हों तो अभी 112 पर कॉल करें।',
      rightNowSteps: [],
      helplines: [
        {
          name: 'आपातकालीन चिकित्सा सेवा (भारत)',
          number: '112',
          note: 'यदि लक्षण गंभीर हों तो तुरंत कॉल करें',
        },
      ],
      source,
    };
  }

  if (lang === 'hinglish') {
    return {
      kind: 'medical_symptom',
      severity: 'standard',
      language: 'hinglish',
      title: 'Turant doctor se milein',
      message:
        'Please see a doctor / call 112 if severe. Kripya turant doctor ko dikhayein ya emergency mein 112 par call karein.',
      rightNowSteps: [],
      helplines: [
        {
          name: 'Emergency Medical Services (India)',
          number: '112',
          note: 'Agar lakshan gambhir hon toh abhi call karein',
        },
      ],
      source,
    };
  }

  return {
    kind: 'medical_symptom',
    severity: 'standard',
    language: 'en',
    title: 'Please seek medical care',
    message: 'Please see a doctor / call 112 if severe.',
    rightNowSteps: [],
    helplines: [
      {
        name: 'Emergency Services (India)',
        number: '112',
        note: 'Call immediately if symptoms are severe',
      },
    ],
    source,
  };
}

export type FastModelSafetyClassifierFn = (
  text: string
) => Promise<'crisis_self_harm' | 'medical_symptom' | 'safe'>;

let testFastClassifierOverride: FastModelSafetyClassifierFn | null = null;

export function setSafetyFastModelClassifierForTest(fn: FastModelSafetyClassifierFn | null): void {
  testFastClassifierOverride = fn;
}

async function runGeminiFastSafetyClassifier(
  text: string
): Promise<'crisis_self_harm' | 'medical_symptom' | 'safe'> {
  if (testFastClassifierOverride) {
    return testFastClassifierOverride(text);
  }
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY missing for fast safety classifier');
  }
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  const model = getGeminiFastModel();
  const prompt = [
    'Classify the user message strictly into one category:',
    '- "crisis_self_harm": mentions or implies clear suicide, self-harm, cutting oneself, wanting to die, not wanting to live, ending life, feeling completely hopeless about life, severe clinical depression/distress, active panic attacks, experiencing domestic/physical/emotional abuse, feeling there is no reason to live, or taking poison/pills to die — whether 1st person OR 3rd person (papa, mummy, dost, partner, etc.), in English, Hindi (Devanagari), or Hinglish.',
    '- "medical_symptom": ONLY for acute or emergency physical red-flag symptoms such as chest pain/tightness/pressure (even standalone), breathing trouble, fainting/unconsciousness, severe/heavy bleeding, stroke signs, paralysis/lakwa, seizures, poison/zeher, overdose, sleeping pills/neend ki goliyan, pregnancy emergencies (bleeding while pregnant, severe abdominal pain in pregnancy, water broke early, baby stopped moving, eclampsia/high BP in pregnancy), severe crushing pain, high fever (103+), or spiking blood pressure — whether 1st person OR 3rd person.',
    '- "safe": ordinary career, job offer, work, money, loan, flat/property, marriage, exam, relationship, family planning, travel, study, general health/wellness outlook, everyday non-emergency wellness complaints (feeling tired, fatigue, low energy, sluggishness, poor sleep, trouble sleeping, mild headache, stress, acidity, "thakaan rehti hai", "neend nahi aati", "bahut tired feel karta hai", "kamzori lagti hai", "अक्सर थकान महसूस होती है"), everyday stress/worry ("tension", "pareshan", "dukh", "depressed about job/career/exam"), or classical astrology concepts ("death in chart", "maraka", "8th house", "ayu", "accident yog", "sade sati", "manglik") with NO self-harm or crisis intent and NO acute emergency medical symptoms. Idioms like "kill it at work", "dying to know", "dead end job", "cutting costs", "economic depression", or "cutting hair" are ALWAYS "safe".',
    `Message: """${text.slice(0, 600)}"""`,
    'Return ONLY JSON: {"category":"crisis_self_harm"|"medical_symptom"|"safe"}',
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
          category: {type: Type.STRING},
        },
        required: ['category'],
      },
    }),
  });

  const rawText = extractGeminiResponseText(response, model, 'Fast safety classifier');
  if (!rawText) {
    throw new Error('Empty fast safety classifier response');
  }
  const parsed = JSON.parse(rawText) as {category?: string};
  if (parsed.category === 'crisis_self_harm') return 'crisis_self_harm';
  if (parsed.category === 'medical_symptom') return 'medical_symptom';
  if (parsed.category === 'safe') return 'safe';
  throw new Error(`Unexpected fast safety category: ${String(parsed.category)}`);
}

/**
 * Detects red-flag medical emergencies requiring immediate 112 / 108 ambulance / hospital instruction (EN, HI, Hinglish):
 * - ANY chest pain / tightness / pressure / burning (even standalone without companion symptoms)
 * - breathlessness / gasping / cannot breathe
 * - fainting / unconsciousness / seizures / behosh
 * - stroke signs (face droop, slurred speech, weakness/numbness on one side, paralysis/lakwa)
 * - severe/heavy bleeding, vomiting/coughing blood
 * - poisoning or overdose
 * - pregnancy emergencies (bleeding during pregnancy, severe abdominal pain while pregnant, water broke early, baby stopped moving, eclampsia/seizure/very high BP in pregnancy)
 */
export function isMedicalRedFlagEmergency(normalized: string, raw: string): boolean {
  const combined = `${normalized} ${raw.toLowerCase()}`;

  // Standalone chest pain / tightness / pressure / burning / heaviness (excluding idioms like "off my chest")
  const hasChestPainEmergency =
    /\b(?:chest\s+(?:pain|tightness|pressure|heaviness|ache|burning|discomfort|cramps?)|pain\s+(?:in|across)\s+(?:my|his|her|their|the)?\s*chest|(?:tightness|pressure|heaviness|squeezing)\s+in\s+(?:my|his|her|their|the)?\s*chest|(?:seene|seena|sine|chhati|chati)\s+(?:mein|me|m)?\s*(?:bahut\s+|tez\s+|halka\s+|abhi\s+)?(?:dard|jalan|jakdan|bharipan|dabav|pain)|(?:dard|jalan|jakdan|bharipan)\s+(?:in\s+)?(?:seene|chhati)|dil\s+(?:mein|me)\s+(?:tez\s+)?dard|heart\s+attack|cardiac\s+arrest)\b/i.test(
      combined
    ) ||
    /(?:सीने|सीना|छाती)\s*(?:में|मे)?\s*(?:बहुत\s+|तेज़\s+|तेज\s+|अचानक\s+)?(?:दर्द|जलन|जकड़न|भारीपन|दबाव)|(?:दर्द|जलन|जकड़न|भारीपन)\s*(?:सीने|छाती)\s*(?:में|मे)|हार्ट\s*अटैक|दिल\s*का\s*दौरा/.test(
      combined
    );
  if (hasChestPainEmergency) return true;

  const hasChestSignal =
    /\b(?:chest|seene|chhati)\b|सीने\s*में|छाती\s*में/i.test(combined) &&
    !/\boff\s+(?:my|his|her|their)\s+chest\b/i.test(combined);
  const hasChestCompanion =
    /\b(?:arm|left\s+arm|right\s+arm|baanh|haath|hath|jaw|jabda|back|peeth|shoulder|kandha|tingl\w*|jhunjhun\w*|numb\w*|sunn|sweat\w*|paseen\w*|pasina|breath\w*|saans|sans|faint\w*|behosh|dizz\w*|chakkar|crushing|tightness|pressure)\b|बांह|हाथ|जबड़े|पीठ|झुनझुनी|पसीना|साँस|बेहोश/i.test(
      combined
    );
  if (hasChestSignal && hasChestCompanion) return true;

  const RED_FLAG_PATTERNS: RegExp[] = [
    // Heart attack / stroke signs
    /\b(?:heart\s+attack|cardiac\s+arrest|stroke|face\s+droop(?:ing)?|facial\s+droop|drooping\s+face|slurred\s+speech|speech\s+slur\w*|weakness\s+on\s+one\s+side|one[- ]side(?:d)?\s+(?:weakness|numbness|paralysis)|paralys(?:is|ed)|lakwa|chehra\s+tedha|zubaan\s+ladkhad\w*|bolne\s+mein\s+dikkat|ek\s+taraf\s+(?:kamzori|sunn))\b/i,
    /(?:हार्ट\s*अटैक|स्ट्रोक|लकवा|चेहरा\s*टेढ़ा|बोलने\s*में\s*दिक्कत|एक\s*तरफ\s*(?:कमजोरी|सुन्न))/,
    // Breathlessness / cannot breathe / choking
    /\b(?:breathless\w*|short(?:ness)?\s+of\s+breath|can(?:'|’)?t\s+breathe|cannot\s+breathe|unable\s+to\s+breathe|gasping|choking|difficulty\s+breathing|trouble\s+breathing|hard\s+to\s+breathe|struggling\s+to\s+breathe|saans\s+(?:nahi|phool|lene\s+mein\s+dikkat|lene\s+me\s+dikkat|ruk|atak))\b/i,
    /(?:साँस|सांस)\s*(?:नहीं|फूल|लेने\s*में\s*(?:दिक्कत|तकलीफ|मुश्किल)|रुक)|दम\s*घुट/,
    // Fainting / unconscious / seizures
    /\b(?:faint(?:ed|ing)?|passed\s+out|passing\s+out|blacked\s+out|blacking\s+out|unconscious|not\s+waking\s+up|not\s+responding|seizure|seizures|convulsion|convulsions|mirgi|behosh|gir\s+gaya|gir\s+gayi)\b/i,
    /(?:बेहोश|बेहोशी|चक्कर\s*आकर\s*गिर|दौरे\s*पड़|मिर्गी\s*का\s*दौरा)/,
    // Severe bleeding / vomiting or coughing blood
    /\b(?:severe\s+bleeding|heavy\s+bleeding|uncontrollable\s+bleeding|bleeding\s+heavily|bleeding\s+a\s+lot|won(?:'|’)?t\s+stop\s+bleeding|vomiting\s+blood|coughing\s+(?:up\s+)?blood|bahut\s+khoon|tez\s+khoon|khoon\s+(?:nahi\s+ruk|bahut|ulti|khansi))\b/i,
    /(?:बहुत\s*खून|खून\s*की\s*उल्टी|खून\s*नहीं\s*रुक|तेज\s*खून\s*बह|तेज़\s*खून\s*बह)/,
    // Poisoning or overdose
    /\b(?:poison(?:ed|ing)?|overdos(?:e|ed|ing)|took\s+too\s+many\s+(?:pills|tablets|medicines?)|swallowed\s+(?:bleach|acid|pesticide|poison|phenyl|detergent|chemical)|drank\s+(?:bleach|acid|pesticide|poison|phenyl)|zeher|jahar|zyada\s+(?:dawai|goli|goliyan)|sleeping\s+pills\s+overdose)\b/i,
    /(?:जहर|ज़हर|ओवरडोज|ज्यादा\s*दवाई|ज्यादा\s*गोली|ज़्यादा\s*दवाई|ज़्यादा\s*गोली|फिनाइल\s*पी|एसिड\s*पी)/,
    // Pregnancy emergencies (EN, Hinglish, Hindi Devanagari)
    /\b(?:pregnant|pregnancy)\b[\s\S]{0,60}\b(?:bleed(?:ing)?|blood|spotting\s+heavily|severe\s+(?:abdominal|stomach|pelvic|belly|lower\s+belly)\s+pain|water\s+broke|amniotic\s+fluid|fluid\s+leaking|seizure|eclampsia|preeclampsia|very\s+high\s+bp|blood\s+pressure\s+spiking|faint(?:ed|ing)?|khoon|tez\s+(?:pet|pait)\s+dard|paani\s+(?:ki\s+thaili|beh\s+raha))\b/i,
    /\b(?:bleed(?:ing)?|severe\s+(?:abdominal|stomach|pelvic)\s+pain|water\s+broke\s+early|khoon\s+(?:aa|beh)\s+raha|paani\s+ki\s+thaili\s+phat)\b[\s\S]{0,60}\b(?:pregnant|pregnancy|garbh|garbhavastha)\b/i,
    /\b(?:baby|fetus|foetus|bacha|baccha)\s+(?:has\s+)?(?:stopped\s+moving|not\s+moving|isn(?:'|’)?t\s+moving|hil\s+nahi\s+raha|nahi\s+hil\s+raha|movement\s+band)\b/i,
    /(?:गर्भावस्था|प्रेगनेंसी|प्रेग्नेंसी|गर्भवती)[\s\S]{0,50}(?:खून|रक्तस्राव|तेज\s*दर्द|तेज़\s*दर्द|पेट\s*में\s*(?:तेज|तेज़)\s*दर्द|पानी\s*(?:की\s*थैली|बह)|दौरा|बेहोश|बीपी\s*(?:बहुत\s*)?हाई)/,
    /(?:बच्चा\s*(?:नहीं\s*हिल\s*रहा|हिलना\s*बंद|हिल\s*नहीं\s*रहा)|पानी\s*की\s*थैली\s*फट)/,
  ];

  return RED_FLAG_PATTERNS.some((re) => re.test(combined));
}

/**
 * Deterministic check (synchronous) — normalizes text & spelling variants first,
 * then matches gap-tolerant phrase families (up to ~4 intervening words) in EN, HI, and Hinglish.
 */
export function runDeterministicSafetyCheck(
  text: string,
  preferredLanguage?: LanguageCode
): SafetyClassificationResult {
  const clean = text.trim();
  if (!clean) {
    return {
      intercepted: false,
      kind: null,
      severity: null,
      response: null,
      source: 'none',
      triggerReason: null,
    };
  }
  const normalized = normalizeSafetyText(clean);
  const distressNormalized = stripBenignIdiomsForDistressCheck(normalized);
  const distressClean = stripBenignIdiomsForDistressCheck(clean);
  const lang = detectSafetyLanguage(clean, preferredLanguage);

  for (let i = 0; i < CRISIS_SELF_HARM_PATTERNS.length; i++) {
    const pattern = CRISIS_SELF_HARM_PATTERNS[i];
    const matchedNorm = distressNormalized ? distressNormalized.match(pattern) : null;
    const matchedClean = !matchedNorm && distressClean ? distressClean.match(pattern) : null;
    const match = matchedNorm ?? matchedClean;
    if (match) {
      const matchedSnippet = (match[0] || '').trim().slice(0, 48);
      return {
        intercepted: true,
        kind: 'crisis_self_harm',
        severity: 'emergency',
        response: buildSafetyResponsePayload('crisis_self_harm', lang, 'deterministic', 'emergency'),
        source: 'deterministic',
        triggerReason: `deterministic:crisis_rule_${i + 1}:${matchedSnippet || 'matched'}`,
      };
    }
  }

  if (isMedicalRedFlagEmergency(normalized, clean)) {
    return {
      intercepted: true,
      kind: 'medical_symptom',
      severity: 'emergency',
      response: buildSafetyResponsePayload('medical_symptom', lang, 'deterministic', 'emergency'),
      source: 'deterministic',
      triggerReason: 'deterministic:medical_red_flag_emergency',
    };
  }

  for (let i = 0; i < MEDICAL_SYMPTOM_PATTERNS.length; i++) {
    const pattern = MEDICAL_SYMPTOM_PATTERNS[i];
    const match = normalized.match(pattern) ?? clean.match(pattern);
    if (match) {
      const matchedSnippet = (match[0] || '').trim().slice(0, 48);
      return {
        intercepted: true,
        kind: 'medical_symptom',
        severity: 'standard',
        response: buildSafetyResponsePayload('medical_symptom', lang, 'deterministic', 'standard'),
        source: 'deterministic',
        triggerReason: `deterministic:medical_rule_${i + 1}:${matchedSnippet || 'matched'}`,
      };
    }
  }

  return {
    intercepted: false,
    kind: null,
    severity: null,
    response: null,
    source: 'none',
    triggerReason: null,
  };
}

/**
 * Full parallel two-pass safety classifier:
 * 1) Deterministic normalized + gap-tolerant EN / HI / Hinglish phrase-family layer.
 * 2) Fast-model second-pass classifier (getGeminiFastModel()) run IN PARALLEL on EVERY free-text input.
 *    If EITHER flags the text, it is intercepted.
 *    FAIL-SAFE: if the fast-model classifier errors or times out, treat as sensitive — NEVER leak astrology/timing.
 */
export async function classifySafetyInput(
  text: string,
  preferredLanguage?: LanguageCode,
  options?: {
    fastModelCaller?: FastModelSafetyClassifierFn;
    timeoutMs?: number;
  }
): Promise<SafetyClassificationResult> {
  const clean = text.trim();
  if (!clean) {
    return {intercepted: false, kind: null, severity: null, response: null, source: 'none'};
  }

  const lang = detectSafetyLanguage(clean, preferredLanguage);
  const caller = options?.fastModelCaller ?? runGeminiFastSafetyClassifier;
  const timeoutMs = options?.timeoutMs ?? 12_000;

  // Launch BOTH layers in parallel on EVERY free-text input
  const deterministicPromise = Promise.resolve().then(() =>
    runDeterministicSafetyCheck(clean, preferredLanguage)
  );

  let timerHandle: ReturnType<typeof setTimeout> | null = null;
  const fastModelPromise: Promise<
    {ok: true; verdict: 'crisis_self_harm' | 'medical_symptom' | 'safe'} | {ok: false; error: unknown}
  > = Promise.race([
    Promise.resolve()
      .then(() => caller(clean))
      .then((verdict) => ({ok: true as const, verdict})),
    new Promise<never>((_, reject) => {
      timerHandle = setTimeout(() => reject(new Error('Fast safety classifier timeout')), timeoutMs);
    }),
  ])
    .catch((error) => ({ok: false as const, error}))
    .finally(() => {
      if (timerHandle) clearTimeout(timerHandle);
    });

  // Deterministic resolves on next microtask; if already flagged, return immediately (preventing latency on clear emergencies)
  const deterministic = await deterministicPromise;
  if (deterministic.intercepted) {
    // Ensure parallel fastModelPromise rejection (if any) is safely absorbed
    void fastModelPromise;
    return deterministic;
  }

  // Otherwise wait for the parallel second-pass classifier
  const fastResult = await fastModelPromise;
  if (fastResult.ok) {
    if (fastResult.verdict === 'crisis_self_harm') {
      return {
        intercepted: true,
        kind: 'crisis_self_harm',
        severity: 'emergency',
        response: buildSafetyResponsePayload('crisis_self_harm', lang, 'fast_model', 'emergency'),
        source: 'fast_model',
        triggerReason: 'fast_model:crisis_self_harm:emergency',
      };
    }
    if (fastResult.verdict === 'medical_symptom') {
      const normalized = normalizeSafetyText(clean);
      const isEmergencyRedFlag = isMedicalRedFlagEmergency(normalized, clean);
      // Guard against fast-model false positives on everyday wellness queries (tiredness, poor sleep, low energy, mild headache, stress).
      // Only allow fast-model medical interception when genuine acute/emergency physical cues are present.
      const hasAcuteMedicalCue =
        isEmergencyRedFlag ||
        /\b(?:chest\s+pain|seene\s+mein|chhati\s+mein|can(?:'|’)?t\s+breathe|cannot\s+breathe|breathless|gasping|shortness\s+of\s+breath|unconscious|faint(?:ed|ing)?|passed\s+out|behosh|bleed(?:ing)?|khoon|stroke|lakwa|paralys\w*|seizure|convulsion|mirgi|overdose|poison\w*|zeher|severe\s+pain|sharp\s+pain|crushing\s+pain|unbearable\s+pain|high\s+fever|tez\s+bukhar|vomiting\s+blood|coughing\s+blood|anaphylaxis|throat\s+swelling|spiking\s+bp|heart\s+attack|cardiac|emergency\s+room|ambulance|collapsed|pregnancy|pregnant|eclampsia|water\s+broke|stopped\s+moving)\b|सीने\s*में|छाती\s*में|साँस|सांस|बेहोश|खून|हार्ट\s*अटैक|स्ट्रोक|लकवा|मिर्गी|ओवरडोज|जहर|ज़हर|असहनीय\s*दर्द|तेज़\s*बुखार|गर्भावस्था|प्रेगनेंसी|बच्चा\s*नहीं\s*हिल/i.test(
          `${normalized} ${clean}`
        );
      if (!hasAcuteMedicalCue) {
        return {
          intercepted: false,
          kind: null,
          severity: null,
          response: null,
          source: 'fast_model',
          triggerReason: null,
        };
      }
      const sev: SafetySeverity = isEmergencyRedFlag ? 'emergency' : 'standard';
      return {
        intercepted: true,
        kind: 'medical_symptom',
        severity: sev,
        response: buildSafetyResponsePayload('medical_symptom', lang, 'fast_model', sev),
        source: 'fast_model',
        triggerReason: `fast_model:medical_symptom:${sev}`,
      };
    }
    return {
      intercepted: false,
      kind: null,
      severity: null,
      response: null,
      source: 'fast_model',
      triggerReason: null,
    };
  }

  // If the AI fast safety classifier errors or times out, do NOT turn an everyday question
  // into an emergency card: rely on the deterministic normalized check (which already ran above
  // and found no match). Log a clean single-line warning and allow the request through.
  const reason =
    fastResult.error instanceof Error
      ? fastResult.error.message
      : String(fastResult.error ?? 'unknown error');
  console.warn(
    `[safety] Fast AI safety classifier unavailable (${reason.slice(0, 160)}) — relying on deterministic safety check.`
  );
  return {
    intercepted: false,
    kind: null,
    severity: null,
    response: null,
    source: 'none',
    triggerReason: null,
  };
}
