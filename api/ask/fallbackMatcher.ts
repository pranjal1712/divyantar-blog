import crypto from 'crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {GoogleGenAI} from '@google/genai';
import {getIstDateString} from '../daily/ist.ts';
import {getAdminDb, isUsingIsolatedTestDb} from '../firebaseAdmin.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';
import {CANONICAL_QUESTION_BANK, type CanonicalBankEntry} from './canonicalBank.ts';

export const EMBEDDING_MODEL = 'gemini-embedding-2';
const EMBEDDING_CACHE_PATH = path.resolve(process.cwd(), '.cache/canonical_bank_embeddings_v1.json');

export interface NearestCanonicalMatch {
  entry: CanonicalBankEntry;
  score: number;
  lexicalScore: number;
  embeddingScore: number | null;
}

export interface QaFallbackRecord {
  id: string;
  uid: string;
  dateIst: string;
  question: string;
  confidence: number;
  mode: 'medium_nearest_answer' | 'low_clarify_chips';
  topMatches: Array<{
    id: string;
    canonicalQuestion: string;
    intent: string;
    area: string;
    score: number;
  }>;
  answeredCanonicalQuestion: string | null;
  pickedQuestion: string | null;
  createdAt: string;
  updatedAt?: string;
}

const qaFallbacksMemory = new Map<string, QaFallbackRecord>();

// Multilingual domain synonym normalization so odd/poetic/Hinglish phrasings map accurately even offline
const SEMANTIC_EXPANSIONS: Array<[RegExp, string[]]> = [
  [/\b(?:hustle|grind|cubicle|livelihood|gig|paycheck|9\s*to\s*5|desk\s+job|corporate|ladder|boss|desk|naukri|kaam|office)\b/i, ['career', 'job', 'work']],
  [/\b(?:venture|founder|shop|agency|self\s*employ\w*|dhandha|vyapar|startup|clients|profit|revenue)\b/i, ['business', 'startup', 'venture']],
  [/\b(?:sarkari|civil\s+service|civil\s+services|ias|ips|upsc|ssc|psu|public\s+sector|govt|government)\b/i, ['government', 'govt', 'exam', 'job']],
  [/\b(?:fired|pink\s+slip|downsiz\w*|automat\w*|robots?|ai\s+replace|steal\s+my\s+livelihood|chatgpt|layoff|laid\s+off|job\s+safe|job\s+security|chhatni)\b/i, ['layoff', 'ai', 'job', 'security', 'lose']],
  [/\b(?:knot|tying\s+the\s+knot|wed|wedding|shaadi|shadi|vivah|rishta|matrimony|hitch|band\s+baja|bride|groom|spouse|hubby|wifey)\b/i, ['marriage', 'partner', 'spouse']],
  [/\b(?:jodi|milan|guna|gun|match\s+score|compatib\w*|kundli\s*milan|love\s+vs\s+arranged|parents\s+choose)\b/i, ['compatibility', 'kundli', 'milan', 'arranged', 'marriage']],
  [/\b(?:ex\b|old\s+flame|former\s+(?:partner|gf|bf)|re-?enter|patch\s*up|reconcil\w*|wapas\s+aayeg)\b/i, ['ex', 'reconciliation', 'back', 'relationship']],
  [/\b(?:remarr\w*|second\s+marriage|2nd\s+marriage|marry\s+again|doosri\s+shaadi)\b/i, ['second', 'marriage', 'remarriage']],
  [/\b(?:manglik|mangal|mars|kuja|kaal\s*sarp|kal\s*sarp|pitra|pitru|sade\s*sati|shani|dhaiya|rahu|ketu|dosha|dosh)\b/i, ['dosha', 'manglik', 'kundli', 'check']],
  [/\b(?:muhurat|auspicious|calendar\s+slot|entering\s+our\s+.*house|shubh\s*(?:din|tarikh|date)|griha\s*pravesh|housewarming|surgery|operation|car\s+delivery)\b/i, ['muhurat', 'date', 'auspicious', 'griha', 'pravesh']],
  [/\b(?:flat|house|home|apartment|plot|real\s+estate|ghar|makaan|zameen|roof\s+over\s+head)\b/i, ['property', 'house', 'flat', 'buy']],
  [/\b(?:wheels|ride|car|bike|suv|gaadi|gadi|vehicle)\b/i, ['car', 'vehicle', 'buy']],
  [/\b(?:cash|bank\s+balance|wealth|paisa|paise|dhan|savings|invest\w*|sip|mutual\s+fund|stock\s+market|share\s+market)\b/i, ['money', 'finances', 'savings', 'invest']],
  [/\b(?:debt|emi|loan|mortgage|karz|udhaar|credit|borrow|lend)\b/i, ['loan', 'debt', 'repayment']],
  [/\b(?:inherit\w*|ancestral|paitrik|virasat|will\s+from\s+grandfather|family\s+land)\b/i, ['inheritance', 'ancestral', 'property']],
  [/\b(?:abroad|overseas|across\s+the\s+ocean|foreign|visa|pr\b|emigrat\w*|videsh|passport|relocat\w*|city|country|shehar|desh)\b/i, ['abroad', 'foreign', 'relocation', 'city', 'country']],
  [/\b(?:baby|newborn|infant|little\s+one|namakaran|naamkaran|naming|syllable|syllables|akshar|bacche\s+ka\s+naam)\b/i, ['baby', 'name', 'letters', 'nakshatra']],
  [/\b(?:lucky|shubh|gemstone|ratna|pukhraj|neelam|panna|moti|moonga|manik|colou?r|hue|dress\s+up|rang|number|ank|numerology)\b/i, ['lucky', 'number', 'colour', 'gemstone']],
  [/\b(?:full\s+kundli|full\s+snapshot|hangs\s+together|poori\s+kundli|entire\s+chart|whole\s+horoscope|overall\s+life|overview|big\s+picture)\b/i, ['full', 'kundli', 'overall', 'reading']],
  [/\b(?:lost|adrift|quiet\s+listener|lonely|alone|heavy\s+heart|overwhelmed|sad|vent|talk|nobody\s+understands|mann\s+bhaari|akela)\b/i, ['lost', 'talk', 'heavy', 'lonely', 'reassurance']],
  [/\b(?:stuck|weird|stalled|blocked|cursed\s+luck|delays|jammed|going\s+nowhere|rukawat|deri)\b/i, ['why', 'stuck', 'delays']],
  [/\b(?:upay|remedy|remedies|zero-?cost|spiritual\s+routine|mantra|charity|daan|ritual|habit)\b/i, ['remedy', 'free', 'practice', 'upay']],
  [/\b(?:mom|dad|mother|father|parents|mata|pita|in-?laws|family\s+peace|ghar\s+mein\s+shanti)\b/i, ['parents', 'family', 'harmony']],
  [/\b(?:sleep|tired|exhausted|burnout|energy|stamina|wellness|health|sehat|thakan)\b/i, ['energy', 'sleep', 'wellness', 'health']],
  [/\b(?:stars?\s+smiling|planets?\s+favour|cosmic|destiny|fortune|future|coming\s+months|horizon)\b/i, ['outlook', 'months', 'timing']],
];

function tokenizeNormalized(text: string): string[] {
  const base = text
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 2);

  const stop = new Set([
    'the', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'to', 'of', 'in', 'on', 'for',
    'at', 'by', 'with', 'a', 'an', 'and', 'or', 'my', 'me', 'i', 'do', 'does', 'did',
    'it', 'this', 'that', 'from', 'about', 'into', 'can', 'could', 'would', 'please',
    'tell', 'give', 'kya', 'hai', 'hain', 'mein', 'me', 'ka', 'ki', 'ke', 'ko', 'se', 'aur',
  ]);

  const tokens = base.filter((w) => !stop.has(w));
  for (const [re, extras] of SEMANTIC_EXPANSIONS) {
    if (re.test(text)) {
      tokens.push(...extras);
    }
  }
  return tokens;
}

function charTrigrams(text: string): Set<string> {
  const clean = text.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').trim();
  const out = new Set<string>();
  if (clean.length < 3) {
    if (clean) out.add(clean);
    return out;
  }
  for (let i = 0; i <= clean.length - 3; i++) {
    out.add(clean.slice(i, i + 3));
  }
  return out;
}

interface LexicalIndexEntry {
  entry: CanonicalBankEntry;
  tokenWeights: Map<string, number>;
  tokenNorm: number;
  trigrams: Set<string>;
}

let cachedLexicalIndex: LexicalIndexEntry[] | null = null;

function getLexicalIndex(): LexicalIndexEntry[] {
  if (cachedLexicalIndex) return cachedLexicalIndex;
  const docFreq = new Map<string, number>();
  const rawDocs = CANONICAL_QUESTION_BANK.map((entry) => {
    const combined = `${entry.canonicalQuestion} ${entry.variants.join(' ')} ${entry.area.replace(/_/g, ' ')} ${entry.intent.replace(/_/g, ' ')}`;
    const tokens = tokenizeNormalized(combined);
    const uniq = new Set(tokens);
    for (const t of uniq) {
      docFreq.set(t, (docFreq.get(t) ?? 0) + 1);
    }
    return {entry, tokens, trigrams: charTrigrams(`${entry.canonicalQuestion} ${entry.variants.join(' ')}`)};
  });

  const N = rawDocs.length;
  cachedLexicalIndex = rawDocs.map(({entry, tokens, trigrams}) => {
    const tf = new Map<string, number>();
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
    const weights = new Map<string, number>();
    let sqSum = 0;
    for (const [t, count] of tf.entries()) {
      const idf = Math.log((N + 1) / ((docFreq.get(t) ?? 0) + 1)) + 1;
      const w = (1 + Math.log(count)) * idf;
      weights.set(t, w);
      sqSum += w * w;
    }
    return {
      entry,
      tokenWeights: weights,
      tokenNorm: Math.sqrt(sqSum) || 1,
      trigrams,
    };
  });
  return cachedLexicalIndex;
}

function scoreLexicalMatch(query: string, doc: LexicalIndexEntry): number {
  const qTokens = tokenizeNormalized(query);
  if (qTokens.length === 0) return 0;

  const qTf = new Map<string, number>();
  for (const t of qTokens) qTf.set(t, (qTf.get(t) ?? 0) + 1);

  let dot = 0;
  let qSq = 0;
  for (const [t, c] of qTf.entries()) {
    const qw = 1 + Math.log(c);
    qSq += qw * qw;
    const dw = doc.tokenWeights.get(t);
    if (dw) {
      dot += qw * dw;
    } else if (t.length >= 4) {
      // Prefix / stem soft match (e.g. "investing" -> "invest", "marrying" -> "marry")
      const stem = t.slice(0, Math.min(t.length - 1, 5));
      for (const [dt, w] of doc.tokenWeights.entries()) {
        if (dt.startsWith(stem) || t.startsWith(dt.slice(0, 5))) {
          dot += qw * w * 0.55;
          break;
        }
      }
    }
  }
  const tokenCos = dot / ((Math.sqrt(qSq) || 1) * doc.tokenNorm);

  const qTris = charTrigrams(query);
  let triOverlap = 0;
  for (const g of qTris) {
    if (doc.trigrams.has(g)) triOverlap++;
  }
  const triJaccard = qTris.size > 0 ? triOverlap / (qTris.size + doc.trigrams.size * 0.25) : 0;

  return Math.min(1, tokenCos * 0.78 + triJaccard * 0.32);
}

// =========================================================================
// Gemini Embedding 2 (batched & cached, with automatic offline fallback)
// =========================================================================

let bankEmbeddingsPromise: Promise<Map<string, number[]> | null> | null = null;
const queryEmbeddingCache = new Map<string, number[]>();

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 0 ? dot / denom : 0;
}

function shouldUseLiveEmbeddings(explicit?: boolean): boolean {
  if (explicit === false) return false;
  if (process.env.VITEST || process.env.NODE_ENV === 'test') return explicit === true;
  if (process.env.DIVTARA_DISABLE_EMBEDDINGS === '1') return false;
  return Boolean((process.env.GEMINI_API_KEY || '').trim());
}

async function embedTextsWithGemini(texts: string[]): Promise<number[][] | null> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || texts.length === 0) return null;
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
  });
  try {
    const res = await ai.models.embedContent({
      model: EMBEDDING_MODEL,
      contents: texts,
    });
    const list = res.embeddings?.map((e) => e.values ?? []) ?? [];
    if (list.length !== texts.length || list.some((v) => v.length === 0)) return null;
    return list;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err ?? 'unknown');
    console.warn(`[ask][embeddings] ${EMBEDDING_MODEL} unavailable (${msg.slice(0, 120)}); using lexical fallback.`);
    return null;
  }
}

async function loadOrBuildBankEmbeddings(): Promise<Map<string, number[]> | null> {
  if (bankEmbeddingsPromise) return bankEmbeddingsPromise;
  bankEmbeddingsPromise = (async () => {
    // 1) Try warm disk cache first
    try {
      const raw = await fs.readFile(EMBEDDING_CACHE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as {
        model?: string;
        count?: number;
        vectors?: Record<string, number[]>;
      };
      if (
        parsed.model === EMBEDDING_MODEL &&
        parsed.count === CANONICAL_QUESTION_BANK.length &&
        parsed.vectors
      ) {
        return new Map(Object.entries(parsed.vectors));
      }
    } catch {
      // Cache miss — compute once
    }

    const out = new Map<string, number[]>();
    const batchSize = 60;
    for (let i = 0; i < CANONICAL_QUESTION_BANK.length; i += batchSize) {
      const slice = CANONICAL_QUESTION_BANK.slice(i, i + batchSize);
      const inputs = slice.map(
        (e) => `${e.canonicalQuestion} (${e.variants.slice(0, 3).join('; ')})`
      );
      const vecs = await embedTextsWithGemini(inputs);
      if (!vecs) return null;
      for (let j = 0; j < slice.length; j++) {
        out.set(slice[j].id, vecs[j]);
      }
    }

    try {
      await fs.mkdir(path.dirname(EMBEDDING_CACHE_PATH), {recursive: true});
      await fs.writeFile(
        EMBEDDING_CACHE_PATH,
        JSON.stringify({
          model: EMBEDDING_MODEL,
          count: CANONICAL_QUESTION_BANK.length,
          vectors: Object.fromEntries(out.entries()),
        }),
        'utf8'
      );
    } catch {
      // Disk cache is best-effort
    }
    return out;
  })();

  const result = await bankEmbeddingsPromise;
  if (!result) {
    // Allow retry later if transient
    bankEmbeddingsPromise = null;
  }
  return result;
}

/**
 * Finds the top-K nearest canonical questions in the ~300-question bank.
 * Uses `gemini-embedding-2` fused with multilingual lexical similarity when live,
 * and falls back seamlessly to fast deterministic lexical+trigram scoring offline/in tests.
 */
export async function matchNearestCanonicalQuestions(
  question: string,
  options?: {topK?: number; useEmbeddings?: boolean}
): Promise<NearestCanonicalMatch[]> {
  const topK = options?.topK ?? 3;
  const clean = question.trim();
  const lexIndex = getLexicalIndex();

  let qVec: number[] | null = null;
  let bankVecs: Map<string, number[]> | null = null;
  if (clean && shouldUseLiveEmbeddings(options?.useEmbeddings)) {
    const normKey = clean.toLowerCase();
    const cachedQ = queryEmbeddingCache.get(normKey);
    bankVecs = await loadOrBuildBankEmbeddings();
    if (bankVecs) {
      if (cachedQ) {
        qVec = cachedQ;
      } else {
        const res = await embedTextsWithGemini([clean]);
        if (res && res[0]) {
          qVec = res[0];
          if (queryEmbeddingCache.size > 500) queryEmbeddingCache.clear();
          queryEmbeddingCache.set(normKey, qVec);
        }
      }
    }
  }

  const scored: NearestCanonicalMatch[] = lexIndex.map((doc) => {
    const lexicalScore = scoreLexicalMatch(clean, doc);
    let embeddingScore: number | null = null;
    if (qVec && bankVecs) {
      const bVec = bankVecs.get(doc.entry.id);
      if (bVec) {
        embeddingScore = Math.max(0, cosineSimilarity(qVec, bVec));
      }
    }
    const score =
      embeddingScore !== null
        ? embeddingScore * 0.65 + lexicalScore * 0.35
        : lexicalScore;
    return {
      entry: doc.entry,
      score: Math.round(score * 1000) / 1000,
      lexicalScore: Math.round(lexicalScore * 1000) / 1000,
      embeddingScore: embeddingScore !== null ? Math.round(embeddingScore * 1000) / 1000 : null,
    };
  });

  scored.sort((a, b) => b.score - a.score);

  // Deduplicate near-identical canonical questions so the 3 chips are distinct and helpful
  const picked: NearestCanonicalMatch[] = [];
  const seenIntentArea = new Set<string>();
  for (const item of scored) {
    if (picked.length >= topK) break;
    const key = `${item.entry.intent}:${item.entry.area}`;
    // Allow same intent+area only if we have few strong candidates
    if (picked.length === 0 || !seenIntentArea.has(key) || item.score >= 0.6) {
      picked.push(item);
      seenIntentArea.add(key);
    }
  }

  // If the question was completely empty/gibberish (all scores ~0), return 3 broadly popular Indian starter questions
  if (picked.length === 0 || picked[0].score < 0.04) {
    const defaults = [
      CANONICAL_QUESTION_BANK.find((e) => e.id === 'cb_001'),
      CANONICAL_QUESTION_BANK.find((e) => e.intent === 'full_reading'),
      CANONICAL_QUESTION_BANK.find((e) => e.intent === 'outlook' && e.area === 'career_job'),
    ].filter((e): e is CanonicalBankEntry => Boolean(e));
    return defaults.slice(0, topK).map((entry) => ({
      entry,
      score: 0.05,
      lexicalScore: 0.05,
      embeddingScore: null,
    }));
  }

  return picked;
}

// =========================================================================
// qa_fallbacks logging + daily counter for /api/health
// Respects P0 Data Safety (DIVTARA_TEST_DB=memory never writes to live Firestore)
// =========================================================================

export async function logQaFallback(params: {
  uid: string;
  question: string;
  confidence: number;
  mode: 'medium_nearest_answer' | 'low_clarify_chips';
  topMatches: NearestCanonicalMatch[];
  answeredCanonicalQuestion?: string | null;
  now?: Date;
}): Promise<QaFallbackRecord> {
  const now = params.now ?? new Date();
  const dateIst = getIstDateString(now);
  const id = `qaf_${crypto.randomBytes(6).toString('hex')}`;
  const record: QaFallbackRecord = {
    id,
    uid: params.uid,
    dateIst,
    question: params.question.slice(0, 280),
    confidence: Math.round(params.confidence * 1000) / 1000,
    mode: params.mode,
    topMatches: params.topMatches.slice(0, 3).map((m) => ({
      id: m.entry.id,
      canonicalQuestion: m.entry.canonicalQuestion,
      intent: m.entry.intent,
      area: m.entry.area,
      score: m.score,
    })),
    answeredCanonicalQuestion: params.answeredCanonicalQuestion ?? null,
    pickedQuestion: null,
    createdAt: now.toISOString(),
  };

  qaFallbacksMemory.set(id, record);

  if (!isUsingIsolatedTestDb()) {
    try {
      const db = getAdminDb();
      await db.collection('qa_fallbacks').doc(id).set(record);
      recordFirestoreWriteSuccess();
    } catch (err) {
      try {
        handleFirestoreWriteError('qa_fallbacks.create', err);
      } catch {
        // Fallback analytics logging must never block the user's Ask response
      }
    }
  }

  return record;
}

export async function recordQaFallbackPick(params: {
  fallbackId: string;
  uid: string;
  pickedQuestion: string;
}): Promise<QaFallbackRecord | null> {
  const existing = qaFallbacksMemory.get(params.fallbackId);
  const updatedAt = new Date().toISOString();
  const cleanPicked = params.pickedQuestion.trim().slice(0, 280);
  if (existing && existing.uid === params.uid) {
    existing.pickedQuestion = cleanPicked;
    existing.updatedAt = updatedAt;
  }

  if (!isUsingIsolatedTestDb()) {
    try {
      const db = getAdminDb();
      const ref = db.collection('qa_fallbacks').doc(params.fallbackId);
      const snap = await ref.get();
      if (snap.exists && (snap.data() as {uid?: string})?.uid === params.uid) {
        await ref.update({pickedQuestion: cleanPicked, updatedAt});
        recordFirestoreWriteSuccess();
      }
    } catch (err) {
      try {
        handleFirestoreWriteError('qa_fallbacks.pick', err);
      } catch {
        // Non-blocking
      }
    }
  }

  return existing ?? null;
}

export async function getQaFallbacksCountToday(now: Date = new Date()): Promise<number> {
  const dateIst = getIstDateString(now);
  let memCount = 0;
  for (const r of qaFallbacksMemory.values()) {
    if (r.dateIst === dateIst) memCount++;
  }
  if (isUsingIsolatedTestDb()) {
    return memCount;
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('qa_fallbacks').where('dateIst', '==', dateIst).get();
    return Math.max(memCount, snap.size);
  } catch {
    return memCount;
  }
}

export function listQaFallbacksMemoryForTest(): QaFallbackRecord[] {
  return Array.from(qaFallbacksMemory.values());
}

export function resetQaFallbacksMemoryForTest(): void {
  qaFallbacksMemory.clear();
}
