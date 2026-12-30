import crypto from 'crypto';
import {GoogleGenAI, Type} from '@google/genai';
import type {ChartInput, ChartResult} from '../../src/types/chart.ts';
import type {
  FeedbackRecord,
  FeedbackSubmission,
  FreeSummaryRecord,
  SummaryWhyFact,
} from '../../src/types/content.ts';
import type {LanguageCode, SituationKey} from '../../src/types/divtara.ts';
import {getCachedUserChart, saveUserChartCache} from '../chart/cache.ts';
import {toIsoDate} from '../chart/constants.ts';
import {buildChartInputHash, computeChart, validateChartInput} from '../chart/engine.ts';
import {
  getContentBundle,
  getContextLabelsAndChips,
  getFitLineForSituationStatus,
  getSituationRow,
} from '../content/store.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';
import {
  MAX_SUMMARY_OUTPUT_TOKENS,
  assertAiDailyCapAvailable,
  estimateTokensFromText,
  recordAiUsage,
} from '../ai/costControl.ts';
import {
  DEFAULT_GEMINI_MODEL,
  buildGeminiGenerationConfig,
  extractGeminiResponseText,
  getGeminiFastModel,
  getGeminiModel,
  logAiModelUnavailableAlert,
} from '../ai/config.ts';
import {normalizeLanguage} from '../guidance/language.ts';
import {buildPatternUserPrompt, GEMINI_PATTERN_SYSTEM_PROMPT} from './prompt.ts';
import {validatePatternOutput, type RawGeminiPatternPayload} from './validator.ts';

export const GEMINI_SUMMARY_MODEL = DEFAULT_GEMINI_MODEL;
export const GEMINI_SUMMARY_TEMPERATURE = 0.3;

const summaryMemoryCache = new Map<string, FreeSummaryRecord>();
const feedbackMemoryStore: FeedbackRecord[] = [];

export interface GenerateSummaryInput {
  uid: string;
  chartInput: ChartInput;
  situation: SituationKey;
  contextAnswers: number[];
  note?: string;
  language?: LanguageCode;
  forceRegenerate?: boolean;
}

export type GeminiPatternCaller = (
  userPrompt: string
) => Promise<{payload: RawGeminiPatternPayload; model: string}>;

export function buildSummaryChips(
  chart: ChartResult,
  language: LanguageCode = 'en'
): [string, string, string] {
  const lang = normalizeLanguage(language);
  const risingChip =
    chart.input.timeConfidence === 'unknown'
      ? lang === 'hinglish'
        ? 'Rising · birth time chahiye'
        : lang === 'hi'
          ? 'लग्न · जन्म समय आवश्यक'
          : 'Rising · time needed'
      : chart.input.timeConfidence === 'approximate'
        ? lang === 'hinglish'
          ? `${chart.ascendant.sign} rising (approx.)`
          : lang === 'hi'
            ? `${chart.ascendant.sign} लग्न (अनुमानित)`
            : `${chart.ascendant.sign} rising (approx.)`
        : lang === 'hi'
          ? `${chart.ascendant.sign} लग्न`
          : `${chart.ascendant.sign} rising`;
  const moonChip =
    lang === 'hi' ? `${chart.planets.Moon.sign} चंद्र राशि` : `${chart.planets.Moon.sign} Moon`;
  const lifeChip =
    lang === 'hi'
      ? `जीवन अंक ${chart.lifePath.number}`
      : `Life number ${chart.lifePath.number}`;
  return [risingChip, moonChip, lifeChip];
}

function buildSummaryInputHash(params: {
  chartInputHash: string;
  situation: SituationKey;
  contextAnswers: number[];
  note: string;
  language: LanguageCode;
}): string {
  return crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        c: params.chartInputHash,
        s: params.situation,
        a: params.contextAnswers,
        n: params.note.trim().slice(0, 90),
        l: params.language,
      })
    )
    .digest('hex')
    .slice(0, 24);
}

function getLocalizedFallbackSummary(
  situation: SituationKey,
  englishDefaultHeadline: string,
  englishFitLine: string,
  language: LanguageCode
): {headline: string; fitLine: string} {
  if (language === 'hinglish') {
    const map: Record<SituationKey, string> = {
      career: 'Pehle fixed numbers aur role confirm karein, phir agla career step lein.',
      love: 'Seedhi aur shaant baat abhi guesswork se zyada clarity degi.',
      money: 'Pehle monthly cash flow aur buffer dekhein, phir bada commitment lein.',
      family: 'Ghar mein shaant boundaries aur ek seedhi baat tension kam karegi.',
      decision: 'Jaldi haan ya na bolne se pehle dono options paper par compare karein.',
      stuck: 'Chhote, concrete steps se is hafte apna rhythm wapas shuru karein.',
    };
    return {
      headline: map[situation] ?? englishDefaultHeadline,
      fitLine: 'Aapki real-life details aur chart timing ke hisaab se yeh summary aapki situation se match karti hai?',
    };
  }
  if (language === 'hi') {
    const map: Record<SituationKey, string> = {
      career: 'पहले स्पष्ट आंकड़े और भूमिका जांचें, फिर अगला करियर कदम उठाएं।',
      love: 'सीधी और शांत बातचीत इस समय अनुमान से अधिक स्पष्टता देगी।',
      money: 'पहले मासिक नकदी और बचत जांचें, फिर बड़ा आर्थिक निर्णय लें।',
      family: 'परिवार में शांत सीमाएँ और एक सीधी बातचीत तनाव कम करेगी।',
      decision: 'जल्दबाज़ी में हाँ या ना कहने से पहले दोनों विकल्प कागज़ पर तुलना करें।',
      stuck: 'छोटे, व्यावहारिक कदमों से इस सप्ताह अपनी गति फिर से शुरू करें।',
    };
    return {
      headline: map[situation] ?? englishDefaultHeadline,
      fitLine: 'क्या यह सारांश आपकी वर्तमान स्थिति और प्राथमिकताओं से मेल खाता है?',
    };
  }
  return {headline: englishDefaultHeadline, fitLine: englishFitLine};
}

/**
 * Default server-side Gemini caller using @google/genai SDK with temperature 0.3 and JSON schema.
 */
export async function callGeminiPatternApi(
  userPrompt: string
): Promise<{payload: RawGeminiPatternPayload; model: string}> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured in Secrets yet. Add GEMINI_API_KEY in Settings > Secrets to generate personalized Gemini pattern summaries.'
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const primaryModel = getGeminiModel();
  const fastModel = getGeminiFastModel();
  const modelsToTry = fastModel !== primaryModel ? [primaryModel, fastModel] : [primaryModel];

  await assertAiDailyCapAvailable();

  let lastErr: unknown = null;
  for (const model of modelsToTry) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: userPrompt,
        config: buildGeminiGenerationConfig(model, {
          systemInstruction: GEMINI_PATTERN_SYSTEM_PROMPT,
          responseMimeType: 'application/json',
          maxOutputTokens: MAX_SUMMARY_OUTPUT_TOKENS,
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headline: {
                type: Type.STRING,
                description: 'Max 14 words, warm, calm, practical, no fear, no astrology system names.',
              },
              whyFacts: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    text: {
                      type: Type.STRING,
                      description: 'Plain-language sentence grounded only in the cited chartFacts.',
                    },
                    factIds: {
                      type: Type.ARRAY,
                      items: {type: Type.STRING},
                      description: 'Exact fact IDs from chartFacts supporting this sentence.',
                    },
                  },
                  required: ['text', 'factIds'],
                },
              },
              chips: {
                type: Type.ARRAY,
                items: {type: Type.STRING},
                description: 'Exactly 3 chips: [rising, moon, life number].',
              },
            },
            required: ['headline', 'whyFacts', 'chips'],
          },
        }),
      });

      const rawText = extractGeminiResponseText(response, model, 'Gemini pattern summary');

      const usageMeta = (response as unknown as {
        usageMetadata?: {promptTokenCount?: number; candidatesTokenCount?: number};
      }).usageMetadata;
      await recordAiUsage({
        provider: 'gemini',
        model,
        feature: 'free_summary',
        inputTokens:
          typeof usageMeta?.promptTokenCount === 'number'
            ? usageMeta.promptTokenCount
            : estimateTokensFromText(`${GEMINI_PATTERN_SYSTEM_PROMPT}\n${userPrompt}`),
        outputTokens:
          typeof usageMeta?.candidatesTokenCount === 'number'
            ? usageMeta.candidatesTokenCount
            : estimateTokensFromText(rawText),
      });

      const parsed = JSON.parse(rawText) as RawGeminiPatternPayload;
      return {payload: parsed, model};
    } catch (err) {
      lastErr = err;
      const alert = logAiModelUnavailableAlert('gemini', model, err);
      await recordAiUsage({
        provider: 'gemini',
        model,
        feature: 'free_summary',
        inputTokens: 0,
        outputTokens: 0,
        isError: true,
        errorMessage: alert.rawMessage,
        errorStatus: alert.status,
        alertLine: alert.alertLine,
        unavailable: alert.unavailable,
      });
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('Gemini summary failed.');
}

function summaryCacheKey(uid: string, language: LanguageCode): string {
  return language === 'en' ? uid : `${uid}_${language}`;
}

export async function getSavedUserSummary(
  uid: string,
  language: LanguageCode = 'en'
): Promise<FreeSummaryRecord | null> {
  const lang = normalizeLanguage(language);
  const key = summaryCacheKey(uid, lang);
  const memHit = summaryMemoryCache.get(key);
  if (memHit) return memHit;

  try {
    const db = getAdminDb();
    const docSnap = await db.collection('summaries').doc(key).get();
    if (docSnap.exists) {
      const data = docSnap.data() as FreeSummaryRecord;
      summaryMemoryCache.set(key, data);
      return data;
    }
    // Backwards-compatible fallback to uid doc when querying default English
    if (key !== uid) {
      const baseSnap = await db.collection('summaries').doc(uid).get();
      if (baseSnap.exists) {
        const data = baseSnap.data() as FreeSummaryRecord;
        if (normalizeLanguage(data.language) === lang) {
          summaryMemoryCache.set(key, data);
          return data;
        }
      }
    }
  } catch {
    // Graceful fallback to memory cache in preview if Admin IAM is unavailable
  }

  return summaryMemoryCache.get(key) ?? null;
}

async function persistUserSummary(
  summary: FreeSummaryRecord
): Promise<{persistedToFirestore: boolean}> {
  const lang = normalizeLanguage(summary.language);
  const key = summaryCacheKey(summary.uid, lang);
  summaryMemoryCache.set(key, summary);
  try {
    const db = getAdminDb();
    await db.collection('summaries').doc(key).set(summary, {merge: false});
    recordFirestoreWriteSuccess();
    return {persistedToFirestore: true};
  } catch (err) {
    handleFirestoreWriteError('summaries.set', err);
    return {persistedToFirestore: false};
  }
}

export async function deleteUserSummaryCache(uid: string): Promise<void> {
  for (const key of Array.from(summaryMemoryCache.keys())) {
    if (key === uid || key.startsWith(`${uid}_`)) {
      summaryMemoryCache.delete(key);
    }
  }
  try {
    const db = getAdminDb();
    await Promise.all([
      db.collection('summaries').doc(uid).delete(),
      db.collection('summaries').doc(`${uid}_hinglish`).delete(),
      db.collection('summaries').doc(`${uid}_hi`).delete(),
    ]);
  } catch {
    // Best-effort cleanup
  }
}

/**
 * Full Step 6 pipeline:
 * 1. Compute (or fetch cached) deterministic chart via chart engine.
 * 2. Check summaries/{uid} cache for matching inputHash (same chart + situation + context = same answer).
 * 3. Call Gemini "pattern" call (temperature 0.3, JSON schema).
 * 4. Validate output: drop whyFacts with missing factIds; if headline fails validation,
 *    regenerate ONCE, then fall back to situations.headline_default.
 * 5. Save summaries/{uid} and return {chart, summary, cached, persistedToFirestore}.
 */
export async function generateFreeSummary(
  input: GenerateSummaryInput,
  customCaller?: GeminiPatternCaller
): Promise<{
  chart: ChartResult;
  summary: FreeSummaryRecord;
  cached: boolean;
  persistedToFirestore: boolean;
}> {
  const validChartInput = validateChartInput(input.chartInput);
  const asOfDay = validChartInput.asOfDate
    ? toIsoDate(new Date(validChartInput.asOfDate))
    : toIsoDate(new Date());
  const chartInputHash = buildChartInputHash(validChartInput, asOfDay);

  // Step 1: Chart engine (reuse cached charts/{uid} when hash matches)
  let chart: ChartResult;
  const cachedChart = await getCachedUserChart(input.uid, chartInputHash);
  if (cachedChart) {
    chart = cachedChart.chart;
  } else {
    chart = computeChart(validChartInput);
    await saveUserChartCache(input.uid, chart);
  }

  // Load content store (situations, context_questions, fit_lines)
  const language = normalizeLanguage(input.language);
  const {bundle} = await getContentBundle(false);
  const situationRow = getSituationRow(bundle, input.situation);
  const ctxMeta = getContextLabelsAndChips(bundle, input.situation, input.contextAnswers);
  const baseFitLine = getFitLineForSituationStatus(
    bundle,
    input.situation,
    ctxMeta.userStatus,
    ctxMeta.chips
  );
  const localizedFallback = getLocalizedFallbackSummary(
    input.situation,
    situationRow.headline_default,
    baseFitLine,
    language
  );
  const fitLine = localizedFallback.fitLine;
  const chips = buildSummaryChips(chart, language);
  const note = (input.note ?? '').trim().slice(0, 90);

  const summaryHash = buildSummaryInputHash({
    chartInputHash,
    situation: input.situation,
    contextAnswers: input.contextAnswers,
    note,
    language,
  });

  // Step 2: Cache check (same user + same chart + same context + same language = same answer)
  if (!input.forceRegenerate && !customCaller) {
    const existing = await getSavedUserSummary(input.uid, language);
    if (existing && existing.inputHash === summaryHash && existing.source === 'gemini') {
      // Refresh fitLine in case content admin updated fit_lines
      const updatedExisting: FreeSummaryRecord = {
        ...existing,
        language,
        fitLine,
        chips,
      };
      return {
        chart,
        summary: updatedExisting,
        cached: true,
        persistedToFirestore: true,
      };
    }
  }

  // Step 3 & 4: Gemini pattern call -> Validator -> Regenerate once -> Fallback to localized default headline
  const caller = customCaller ?? callGeminiPatternApi;
  let headline = localizedFallback.headline;
  let whyFacts: SummaryWhyFact[] = [];
  let source: 'gemini' | 'fallback_default' = 'fallback_default';
  let regenerated = false;
  let droppedWhyFactsCount = 0;
  let modelUsed = GEMINI_SUMMARY_MODEL;
  let geminiWarning: string | null = null;

  try {
    const firstPrompt = buildPatternUserPrompt({
      situation: input.situation,
      situationLabel: situationRow.label,
      contextPairs: ctxMeta.pairs,
      note,
      chips,
      chartFacts: chart.chartFacts,
      language,
    });

    const firstResp = await caller(firstPrompt);
    modelUsed = firstResp.model;
    let validation = validatePatternOutput(firstResp.payload, chart.chartFacts);
    droppedWhyFactsCount += validation.droppedWhyFactsCount;

    if (!validation.headlineValid) {
      // Regenerate ONCE when headline mentions anything outside chartFacts or fails rules
      regenerated = true;
      const retryPrompt = buildPatternUserPrompt({
        situation: input.situation,
        situationLabel: situationRow.label,
        contextPairs: ctxMeta.pairs,
        note,
        chips,
        chartFacts: chart.chartFacts,
        language,
        retryReason: validation.headlineFailureReason ?? 'Headline failed fact validation.',
      });

      const retryResp = await caller(retryPrompt);
      modelUsed = retryResp.model;
      const retryValidation = validatePatternOutput(retryResp.payload, chart.chartFacts);
      droppedWhyFactsCount += retryValidation.droppedWhyFactsCount;
      validation = retryValidation;
    }

    if (validation.headlineValid) {
      headline = validation.sanitizedHeadline;
      source = 'gemini';
    } else {
      // Fall back to localized situation headline after regeneration still fails
      headline = localizedFallback.headline;
      source = 'fallback_default';
    }

    whyFacts = validation.validWhyFacts;
  } catch (err) {
    geminiWarning =
      err instanceof Error
        ? err.message
        : 'Gemini summary service unavailable; showing default situation headline.';
    headline = localizedFallback.headline;
    whyFacts = [];
    source = 'fallback_default';
  }

  const nowIso = new Date().toISOString();
  const summary: FreeSummaryRecord = {
    uid: input.uid,
    inputHash: summaryHash,
    situation: input.situation,
    userStatus: ctxMeta.userStatus,
    contextChips: ctxMeta.chips,
    language,
    headline,
    whyFacts,
    chips,
    fitLine,
    source,
    regenerated,
    droppedWhyFactsCount,
    model: modelUsed,
    geminiWarning,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  // Step 5: Save summaries/{uid} (or summaries/{uid}_{lang})
  const {persistedToFirestore} = await persistUserSummary(summary);
  return {
    chart,
    summary,
    cached: false,
    persistedToFirestore,
  };
}

/**
 * Persist user fit feedback ("Yes, it fits" / "Not quite" + comment) into Firestore feedback/{id}.
 */
export async function saveFeedbackRecord(
  uid: string,
  raw: FeedbackSubmission
): Promise<{record: FeedbackRecord; persistedToFirestore: boolean}> {
  const id = `fb_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const record: FeedbackRecord = {
    id,
    uid,
    situation: raw.situation,
    userStatus: raw.userStatus.trim().slice(0, 60),
    fit: raw.fit === 'yes' ? 'yes' : 'no',
    comment: raw.comment.trim().slice(0, 300),
    fitLine: raw.fitLine.trim().slice(0, 320),
    summaryHeadline: raw.summaryHeadline.trim().slice(0, 180),
    createdAt: new Date().toISOString(),
  };

  feedbackMemoryStore.push(record);
  if (feedbackMemoryStore.length > 200) {
    feedbackMemoryStore.shift();
  }

  try {
    const db = getAdminDb();
    await db.collection('feedback').doc(id).set(record);
    recordFirestoreWriteSuccess();
    return {record, persistedToFirestore: true};
  } catch (err) {
    handleFirestoreWriteError('feedback.set', err);
    return {record, persistedToFirestore: false};
  }
}

export async function listAllSummaries(): Promise<FreeSummaryRecord[]> {
  const merged = new Map<string, FreeSummaryRecord>();
  for (const [uid, rec] of summaryMemoryCache.entries()) {
    merged.set(uid, rec);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('summaries').get();
    for (const docSnap of snap.docs) {
      const data = docSnap.data() as FreeSummaryRecord;
      const uid = data.uid || docSnap.id;
      const rec = {...data, uid};
      merged.set(uid, rec);
      summaryMemoryCache.set(uid, rec);
    }
  } catch {
    // Graceful fallback to memory store
  }
  return Array.from(merged.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function listAllFeedback(): Promise<FeedbackRecord[]> {
  const merged = new Map<string, FeedbackRecord>();
  for (const item of feedbackMemoryStore) {
    merged.set(item.id, item);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('feedback').get();
    for (const docSnap of snap.docs) {
      const data = docSnap.data() as FeedbackRecord;
      const id = data.id || docSnap.id;
      merged.set(id, {...data, id});
    }
  } catch {
    // Graceful fallback to memory store
  }
  return Array.from(merged.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function deleteUserFeedback(uid: string): Promise<void> {
  for (let i = feedbackMemoryStore.length - 1; i >= 0; i--) {
    if (feedbackMemoryStore[i].uid === uid) {
      feedbackMemoryStore.splice(i, 1);
    }
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('feedback').where('uid', '==', uid).get();
    for (const d of snap.docs) await d.ref.delete();
  } catch {
    // Best-effort cleanup
  }
}

export function resetSummaryMemoryForTest(): void {
  summaryMemoryCache.clear();
  feedbackMemoryStore.length = 0;
}
