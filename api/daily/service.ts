import {GoogleGenAI, Type} from '@google/genai';
import type {ChartFact, ChartInput, ChartResult} from '../../src/types/chart.ts';
import type {PillarKey} from '../../src/types/compass.ts';
import type {ContentBundle} from '../../src/types/content.ts';
import {
  MOOD_OPTIONS,
  type DailyNoteRecord,
  type DailyStatusResponse,
  type MoodLabel,
  type MoodRecord,
  type OpenDailyNoteResponse,
  type SaveMoodResponse,
} from '../../src/types/dailyAsk.ts';
import type {LanguageCode, SituationKey} from '../../src/types/divtara.ts';
import {isWindowFutureInIst} from '../../src/lib/istTime.ts';
import {mapSituationToPillar} from '../compass/pillars.ts';
import {resolveFutureSlotForFocus} from '../timing/futureIst.ts';
import {
  getOrRebuildPersonalContext,
  redactPersonalContextForLlm,
} from '../personalContext/service.ts';
import {
  getAnyCachedUserChart,
  getCachedUserChart,
  saveUserChartCache,
} from '../chart/cache.ts';
import {buildChartInputHash, computeChart, validateChartInput} from '../chart/engine.ts';
import {
  getContentBundle,
  getContextLabelsAndChips,
  getSituationRow,
  pickDailyNoteForDate,
} from '../content/store.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';
import {
  MAX_DAILY_OUTPUT_TOKENS,
  assertAiDailyCapAvailable,
  detectPlaceholderArtifacts,
  estimateTokensFromText,
  recordAiUsage,
} from '../ai/costControl.ts';
import {
  DEFAULT_CLAUDE_FAST_MODEL,
  DEFAULT_GEMINI_FAST_MODEL,
  DEFAULT_GEMINI_MODEL,
  buildGeminiGenerationConfig,
  extractGeminiResponseText,
  getClaudeFastModel,
  getGeminiFastModel,
  getGeminiModel,
  logAiModelUnavailableAlert,
} from '../ai/config.ts';
import {
  buildGuideVoiceSystemPrompt,
  formatIntakeAnswersLines,
  runClaudePracticalJson,
  sanitizeIntakeAnswersServer,
  type JsonModelCaller,
} from '../guidance/guideVoice.ts';
import {buildLanguageInstructionBlock, normalizeLanguage} from '../guidance/language.ts';
import {scanTextSafety} from '../packs/safety.ts';
import {countWords, findForbiddenTerm, findUngroundedClaim} from '../summary/validator.ts';
import {
  buildIstWeekDots,
  computeConsecutiveStreak,
  formatIstDateLabel,
  getIstDateString,
} from './ist.ts';
import {
  deleteUserDailyPayloadData,
  getOrCreateDailyPayload,
} from './payloadService.ts';

export const GEMINI_DAILY_MODEL = DEFAULT_GEMINI_FAST_MODEL;
export const GEMINI_DAILY_PRIMARY_MODEL = DEFAULT_GEMINI_MODEL;
export const CLAUDE_DAILY_ACTION_MODEL = DEFAULT_CLAUDE_FAST_MODEL;
export const GEMINI_DAILY_TEMPERATURE = 0.4;
export const STREAK_REWARD_DAYS = 7;

const MOOD_SET = new Set<string>(MOOD_OPTIONS);

const dailyNotesMemory = new Map<string, DailyNoteRecord>();
const moodsMemory = new Map<string, MoodRecord>();
const timingRewardMemory = new Set<string>();

export interface RawDailyNotePayload {
  title?: unknown;
  body?: unknown;
  action?: unknown;
  reflectionQuestion?: unknown;
  factIds?: unknown;
}

export type DailyNoteGeminiCaller = (
  userPrompt: string
) => Promise<{payload: RawDailyNotePayload; model: string}>;

export interface OpenDailyNoteInput {
  uid: string;
  situation: SituationKey;
  pillar?: PillarKey;
  contextAnswers?: number[];
  intakeAnswers?: Record<string, string>;
  chartInput?: ChartInput;
  language?: LanguageCode;
  now?: Date;
}

export interface DailyNoteHooks {
  /** GEMINI ONLY daily timing note caller */
  geminiCaller?: DailyNoteGeminiCaller;
  /** CLAUDE ONLY practical one-small-action callers */
  claudeActionCaller?: JsonModelCaller;
  claudeFastActionCaller?: JsonModelCaller;
  /** Deprecated: kept for signature compatibility; daily practical action is CLAUDE ONLY. */
  geminiActionCaller?: JsonModelCaller;
}

const DAILY_NOTE_SYSTEM_PROMPT = `You write Divyantar's daily morning note for one person on one specific day, like a thoughtful human astrologer speaking directly to them.

STRICT RULES:
1. Ground every astrological observation ONLY in the provided "chartFacts" and "todayTransits". Never invent or guess any sign, planet, or date.
2. Output ONLY valid JSON:
   {
     "title": "max 8 words, warm, grounded",
     "body": ["short line 1", "short line 2", "optional short line 3"],
     "action": "one small, concrete, low-pressure action for today",
     "reflectionQuestion": "one calm reflection question for today",
     "factIds": ["EXACT_FACT_ID"]
   }
3. Real life comes first: acknowledge the user's situation and recent moods directly without sounding clinical or dramatic. Never open with filler like "Great question" or "Based on your chart, here are some insights".
4. Keep "title" at most 8 words. Keep "body" to 2 or 3 short lines (1 sentence per line). Never use em dashes (—).
5. Cite 1 to 3 exact fact IDs from "chartFacts" in "factIds".
6. NEVER use banned brochure words: seamless, elevate, unlock, journey, empower, holistic, transparent, clarity, insights, tailored, delve, navigate, embark, cutting-edge, data-based, robust, zero hidden fees.
7. NEVER name any astrology system or raw jargon: no Vedic, Jyotish, Sidereal, Lahiri, Tropical, Western, Vimshottari, Parashari, Jaimini, KP, Ayanamsa, Whole-sign, Nakshatra, Dasha, Mahadasha, Antardasha, Pratyantardasha, Sade Sati, Tara Bala, Chandrashtama, Kundli, Dosha, Manglik, Tarot.
8. NEVER use fear words, guarantees ("will", "guaranteed", "destined"), or medical/legal/financial predictions. Write ALL string values strictly in the requested target language.`;

const SITUATION_REFLECTIONS: Record<SituationKey, string[]> = {
  career: [
    'Which single task today would make the rest of the week feel lighter?',
    'What piece of work deserves your calmest hour before messages start?',
    'Who is one person whose honest perspective could sharpen your next move?',
  ],
  love: [
    'What small truth feels easier to say gently today than to hold inside?',
    'Where can you listen with curiosity before deciding what something means?',
    'What kind of warmth would help you feel most grounded this evening?',
  ],
  money: [
    'Which one number or bill would bring instant relief if you looked at it calmly today?',
    'What purchase or commitment can wait 24 hours without costing you anything?',
    'What steady habit matters more than a quick win this week?',
  ],
  family: [
    'Where can you stay kind and steady without trying to fix everyone’s mood?',
    'What boundary would protect your energy while keeping the door warm?',
    'Which small shared moment would mean more than a long explanation today?',
  ],
  decision: [
    'Which small experiment could test your leading option before you commit?',
    'What would you choose if you did not have to justify it to anyone else?',
    'What single fact is still missing before this choice feels clear?',
  ],
  stuck: [
    'What is the smallest, easiest step that would gently restart your momentum?',
    'What can you put down today so you have room to breathe?',
    'When did you last feel even slightly at ease, and what was present then?',
  ],
};

export function isValidMoodLabel(value: unknown): value is MoodLabel {
  return typeof value === 'string' && MOOD_SET.has(value);
}

export function buildDailyDocId(
  uid: string,
  dateIst: string,
  language: LanguageCode = 'en'
): string {
  const lang = normalizeLanguage(language);
  return lang === 'en' ? `${uid}_${dateIst}` : `${uid}_${dateIst}_${lang}`;
}

function summarizeChartFactsForPrompt(
  chart: ChartResult | null
): Record<string, string | number | boolean | null> {
  if (!chart) return {};
  const subset: Record<string, string | number | boolean | null> = {};
  const priorityPrefixes = [
    'ASC_SIGN',
    'MOON_SIGN',
    'DAILY_',
    'TRANSIT_JUPITER_CURRENT',
    'TRANSIT_SATURN_CURRENT',
    'TRANSIT_RAHU_CURRENT',
    'DASHA_CURRENT',
    'LIFE_PATH_NUMBER',
    'SADE_SATI_ACTIVE',
  ];

  for (const [id, fact] of Object.entries(chart.chartFacts)) {
    if (priorityPrefixes.some((p) => id === p || id.startsWith(p))) {
      subset[id] = fact.value;
    }
  }

  return subset;
}

export interface DailyNoteValidationResult {
  valid: boolean;
  reason: string | null;
  cleaned?: {
    title: string;
    body: string[];
    action: string;
    reflectionQuestion: string;
    factIds: string[];
  };
}

export function validateDailyNotePayload(
  raw: RawDailyNotePayload,
  chartFacts: Record<string, ChartFact>
): DailyNoteValidationResult {
  const title = typeof raw.title === 'string' ? raw.title.trim().replace(/\s+/g, ' ') : '';
  const bodyRaw = Array.isArray(raw.body)
    ? raw.body
        .filter((line): line is string => typeof line === 'string')
        .map((line) => line.trim().replace(/\s+/g, ' '))
        .filter(Boolean)
    : [];
  const action = typeof raw.action === 'string' ? raw.action.trim().replace(/\s+/g, ' ') : '';
  const reflectionQuestion =
    typeof raw.reflectionQuestion === 'string'
      ? raw.reflectionQuestion.trim().replace(/\s+/g, ' ')
      : '';
  const factIdsRaw = Array.isArray(raw.factIds)
    ? raw.factIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    : [];

  if (!title) return {valid: false, reason: 'title is empty'};
  if (countWords(title) > 8) {
    return {valid: false, reason: `title exceeds 8 words (${countWords(title)} words)`};
  }
  if (bodyRaw.length < 2 || bodyRaw.length > 3) {
    return {valid: false, reason: `body must have 2 to 3 lines (got ${bodyRaw.length})`};
  }
  if (!action || action.length > 220) {
    return {valid: false, reason: 'action is empty or too long'};
  }
  if (!reflectionQuestion || reflectionQuestion.length > 220) {
    return {valid: false, reason: 'reflectionQuestion is empty or too long'};
  }

  const validFactKeySet = new Set(Object.keys(chartFacts));
  const hasChartFacts = validFactKeySet.size > 0;
  const uniqueFactIds = Array.from(new Set(factIdsRaw));

  if (hasChartFacts) {
    if (uniqueFactIds.length === 0) {
      return {valid: false, reason: 'missing factIds'};
    }
    const unknownId = uniqueFactIds.find((id) => !validFactKeySet.has(id));
    if (unknownId) {
      return {valid: false, reason: `unknown factId "${unknownId}"`};
    }
  }

  const fieldMap: Record<string, string> = {
    title,
    action,
    reflectionQuestion,
  };
  bodyRaw.forEach((line, idx) => {
    fieldMap[`body[${idx}]`] = line;
  });

  // Safety module scan (medical, legal, financial, death/harm, fear, guarantee, jargon)
  const safetyFlags = scanTextSafety(fieldMap);
  if (safetyFlags.length > 0) {
    return {
      valid: false,
      reason: `safety violation [${safetyFlags[0].category}]: "${safetyFlags[0].matchedTerm}"`,
    };
  }

  // Summary validator checks (forbidden terms + ungrounded astrological claims)
  for (const [field, text] of Object.entries(fieldMap)) {
    const forbidden = findForbiddenTerm(text);
    if (forbidden) {
      return {valid: false, reason: `${field} ${forbidden}`};
    }
    if (hasChartFacts) {
      const ungrounded = findUngroundedClaim(text, chartFacts);
      if (ungrounded) {
        return {valid: false, reason: `${field} ${ungrounded}`};
      }
    }
  }

  return {
    valid: true,
    reason: null,
    cleaned: {
      title,
      body: bodyRaw,
      action,
      reflectionQuestion,
      factIds: uniqueFactIds,
    },
  };
}

export async function callGeminiDailyNoteApi(
  userPrompt: string
): Promise<{payload: RawDailyNotePayload; model: string}> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured.');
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

  let lastErr: unknown = null;
  for (const model of modelsToTry) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: userPrompt,
        config: buildGeminiGenerationConfig(model, {
          systemInstruction: DAILY_NOTE_SYSTEM_PROMPT,
          responseMimeType: 'application/json',
          maxOutputTokens: MAX_DAILY_OUTPUT_TOKENS,
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: {
                type: Type.STRING,
                description: 'Max 8 words, warm and grounded title for today.',
              },
              body: {
                type: Type.ARRAY,
                items: {type: Type.STRING},
                description: '2 to 3 short, calm real-life-first sentences.',
              },
              action: {
                type: Type.STRING,
                description: 'Brief neutral placeholder; practical step is written separately by Claude.',
              },
              reflectionQuestion: {
                type: Type.STRING,
                description: 'One calm reflection question for today.',
              },
              factIds: {
                type: Type.ARRAY,
                items: {type: Type.STRING},
                description: '1 to 3 exact fact IDs from chartFacts.',
              },
            },
            required: ['title', 'body', 'action', 'reflectionQuestion', 'factIds'],
          },
        }),
      });

      const rawText = extractGeminiResponseText(response, model, 'Gemini daily note');

      const parsed = JSON.parse(rawText) as RawDailyNotePayload;
      return {payload: parsed, model};
    } catch (err) {
      lastErr = err;
      const alert = logAiModelUnavailableAlert('gemini', model, err);
      await recordAiUsage({
        provider: 'gemini',
        model,
        feature: 'daily_note',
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

  throw lastErr instanceof Error ? lastErr : new Error('Gemini daily note failed.');
}

function trimTitleTo8Words(text: string): string {
  const words = text.trim().replace(/[.!?]+$/, '').split(/\s+/).filter(Boolean);
  if (words.length <= 8) return words.join(' ');
  return words.slice(0, 8).join(' ');
}

function pickFallbackReflection(situation: SituationKey, dateIst: string): string {
  const list = SITUATION_REFLECTIONS[situation] ?? SITUATION_REFLECTIONS.career;
  const seed = dateIst.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  return list[seed % list.length];
}

function buildFallbackDailyNoteContent(
  bundle: ContentBundle,
  situation: SituationKey,
  dateIst: string,
  recentMoods: MoodRecord[],
  chartFacts: Record<string, ChartFact>,
  language: LanguageCode = 'en',
  now: Date = new Date()
): {
  title: string;
  body: string[];
  action: string;
  reflectionQuestion: string;
  goodHour: string;
  goodHourLabel: string;
  factIds: string[];
} {
  const lang = normalizeLanguage(language);
  const row = pickDailyNoteForDate(bundle, situation, dateIst);
  const latestMood = recentMoods[0]?.mood ?? null;
  const isLowEnergy = latestMood === 'Low' || latestMood === 'Stretched';
  const pillar = mapSituationToPillar(situation);
  const futureFallbackHour = resolveFutureSlotForFocus({
    focus: pillar,
    candidateHours: row.hour_window ? [row.hour_window] : undefined,
    language: lang,
    now,
  }).displaySlot;

  const factIds: string[] = [];
  if (chartFacts.DAILY_MOON_SIGN) factIds.push('DAILY_MOON_SIGN');
  if (chartFacts.MOON_SIGN) factIds.push('MOON_SIGN');

  if (lang === 'hinglish') {
    const title = isLowEnergy
      ? 'Aaj pace halka aur clear rakhein'
      : 'Aaj ek seedha, practical step lein';
    const body = isLowEnergy
      ? [
          'Pichle kuch din thode heavy rahe hain, isliye aaj khud par extra pressure mat daaliye.',
          'Sirf ek chhota, clear kaam poora karna aaj ke liye kaafi hai.',
        ]
      : [
          'Aaj ka din guesswork ke bajay ek seedhi baat ya number verify karne ke liye accha hai.',
          'Bade faisle ko chhote step mein baantkar aage badhein.',
        ];
    const action = isLowEnergy
      ? 'Sirf 10 minute nikaalkar apna sabse zaroori ek kaam paper par likhein aur baaki agle din par chhod dein.'
      : 'Agle clear slot mein ek zaroori person ko clear message bhejein ya apna key number sheet mein verify karein.';
    return {
      title,
      body,
      action,
      reflectionQuestion: 'Kaun sa ek chhota kaam poora hone se baaki hafta halka lagega?',
      goodHour: futureFallbackHour,
      goodHourLabel: 'Shaant baat-cheet ke liye accha samay',
      factIds,
    };
  }

  if (lang === 'hi') {
    const title = isLowEnergy
      ? 'आज गति हल्की और स्पष्ट रखें'
      : 'आज एक सीधा व्यावहारिक कदम उठाएं';
    const body = isLowEnergy
      ? [
          'पिछले कुछ दिन थोड़े भारी रहे हैं, इसलिए आज स्वयं पर अनावश्यक दबाव न डालें।',
          'आज केवल एक छोटा और स्पष्ट काम पूरा करना पर्याप्त है।',
        ]
      : [
          'आज का दिन अनुमान के बजाय एक सीधी बातचीत या आंकड़ा जांचने के लिए उपयुक्त है।',
          'बड़े निर्णय को छोटे कदमों में बाँटकर आगे बढ़ें।',
        ];
    const action = isLowEnergy
      ? 'केवल 10 मिनट निकालकर अपना सबसे ज़रूरी एक काम कागज़ पर लिखें और बाकी अगले दिन के लिए छोड़ दें।'
      : 'अगले अनुकूल समय में एक महत्वपूर्ण व्यक्ति को स्पष्ट संदेश भेजें या अपने मुख्य आंकड़े की पुष्टि करें।';
    return {
      title,
      body,
      action,
      reflectionQuestion: 'कौन-सा एक छोटा काम पूरा होने से आपका सप्ताह हल्का महसूस होगा?',
      goodHour: futureFallbackHour,
      goodHourLabel: 'शांत बातचीत के लिए उपयुक्त समय',
      factIds,
    };
  }

  const body: string[] = [row.insight];
  if (isLowEnergy) {
    body.push('You have been carrying a heavier stretch lately, so keep your pace gentle today.');
  } else if (latestMood === 'Hopeful' || latestMood === 'Calm') {
    body.push('Your steadier energy lately makes this a good day for one clear, unhurried move.');
  } else {
    body.push('Take today one quiet step at a time rather than trying to settle everything at once.');
  }

  return {
    title: trimTitleTo8Words(row.line),
    body,
    action: isLowEnergy ? row.low_energy_action : row.action,
    reflectionQuestion: pickFallbackReflection(situation, dateIst),
    goodHour: futureFallbackHour,
    goodHourLabel: row.good_hour_label || 'Best for a calm conversation',
    factIds,
  };
}

async function persistDailyNote(note: DailyNoteRecord): Promise<boolean> {
  dailyNotesMemory.set(note.id, note);
  try {
    const db = getAdminDb();
    await db.collection('dailyNotes').doc(note.id).set(note, {merge: false});
    recordFirestoreWriteSuccess();
    return true;
  } catch (err) {
    handleFirestoreWriteError('dailyNotes.set', err);
    return false;
  }
}

async function persistMood(record: MoodRecord): Promise<boolean> {
  moodsMemory.set(record.id, record);
  try {
    const db = getAdminDb();
    await db.collection('moods').doc(record.id).set(record, {merge: false});
    recordFirestoreWriteSuccess();
    return true;
  } catch (err) {
    handleFirestoreWriteError('moods.set', err);
    return false;
  }
}

async function getDailyNoteById(docId: string): Promise<DailyNoteRecord | null> {
  const mem = dailyNotesMemory.get(docId);
  if (mem) return mem;

  try {
    const db = getAdminDb();
    const snap = await db.collection('dailyNotes').doc(docId).get();
    if (snap.exists) {
      const data = snap.data() as DailyNoteRecord;
      dailyNotesMemory.set(docId, data);
      return data;
    }
  } catch {
    // Graceful fallback when Admin Firestore IAM is unavailable in preview
  }
  return null;
}

async function loadUserDailyNotes(uid: string): Promise<DailyNoteRecord[]> {
  const merged = new Map<string, DailyNoteRecord>();
  for (const note of dailyNotesMemory.values()) {
    if (note.uid === uid) {
      merged.set(note.id, note);
    }
  }

  try {
    const db = getAdminDb();
    const snap = await db.collection('dailyNotes').where('uid', '==', uid).get();
    for (const docSnap of snap.docs) {
      const data = docSnap.data() as DailyNoteRecord;
      const id = data.id || docSnap.id;
      merged.set(id, data);
      dailyNotesMemory.set(id, data);
    }
  } catch {
    // Graceful memory fallback
  }

  return Array.from(merged.values()).sort((a, b) => b.dateIst.localeCompare(a.dateIst));
}

async function loadUserMoods(uid: string): Promise<MoodRecord[]> {
  const merged = new Map<string, MoodRecord>();
  for (const rec of moodsMemory.values()) {
    if (rec.uid === uid) {
      merged.set(rec.id, rec);
    }
  }

  try {
    const db = getAdminDb();
    const snap = await db.collection('moods').where('uid', '==', uid).get();
    for (const docSnap of snap.docs) {
      const data = docSnap.data() as MoodRecord;
      const id = data.id || docSnap.id;
      merged.set(id, data);
      moodsMemory.set(id, data);
    }
  } catch {
    // Graceful memory fallback
  }

  return Array.from(merged.values()).sort((a, b) => b.dateIst.localeCompare(a.dateIst));
}

async function resolveChartForDailyNote(
  uid: string,
  dateIst: string,
  chartInput?: ChartInput
): Promise<ChartResult | null> {
  if (chartInput) {
    try {
      const validInput = validateChartInput({...chartInput, asOfDate: dateIst});
      const inputHash = buildChartInputHash(validInput, dateIst);
      const cached = await getCachedUserChart(uid, inputHash);
      if (cached) return cached.chart;
      const computed = computeChart(validInput);
      await saveUserChartCache(uid, computed);
      return computed;
    } catch {
      // Fall back to any cached chart
    }
  }

  const existing = await getAnyCachedUserChart(uid);
  if (!existing) return null;

  // Recompute daily transits cleanly if cached chart is from another day
  if (existing.asOfDate !== dateIst && existing.input) {
    try {
      const updated = computeChart({...existing.input, asOfDate: dateIst});
      await saveUserChartCache(uid, updated);
      return updated;
    } catch {
      return existing;
    }
  }

  return existing;
}

export async function getDailyStatus(
  uid: string,
  now: Date = new Date(),
  language: LanguageCode = 'en'
): Promise<DailyStatusResponse> {
  const lang = normalizeLanguage(language);
  const todayIst = getIstDateString(now);
  const [notes, moods] = await Promise.all([loadUserDailyNotes(uid), loadUserMoods(uid)]);

  const openedDates = Array.from(
    new Set(notes.filter((n) => Boolean(n.readAt)).map((n) => n.dateIst))
  );
  const streak = computeConsecutiveStreak(openedDates, todayIst);
  if (streak >= STREAK_REWARD_DAYS) {
    timingRewardMemory.add(uid);
  }

  const weekDots = buildIstWeekDots(openedDates, now);
  const todayDocId = buildDailyDocId(uid, todayIst, lang);
  const rawTodayNote =
    notes.find((n) => n.id === todayDocId) ??
    notes.find((n) => n.dateIst === todayIst && normalizeLanguage(n.language) === lang) ??
    null;
  const todayNote =
    rawTodayNote && !isWindowFutureInIst(rawTodayNote.goodHour, now)
      ? {
          ...rawTodayNote,
          goodHour: resolveFutureSlotForFocus({
            focus: rawTodayNote.pillar ?? mapSituationToPillar(rawTodayNote.situation),
            language: lang,
            now,
          }).displaySlot,
        }
      : rawTodayNote;
  const todayMood = moods.find((m) => m.dateIst === todayIst) ?? null;
  const recentMoods = moods.slice(0, 3);
  const timingCheckUnlocked = streak >= STREAK_REWARD_DAYS || timingRewardMemory.has(uid);

  return {
    todayIst,
    todayDateLabel: formatIstDateLabel(todayIst),
    todayNote,
    todayMood,
    recentMoods,
    streak,
    weekDots,
    timingCheckUnlocked,
    daysToReward: timingCheckUnlocked ? 0 : Math.max(0, STREAK_REWARD_DAYS - streak),
  };
}

export async function openOrGenerateDailyNote(
  input: OpenDailyNoteInput,
  hooks?: DailyNoteHooks
): Promise<OpenDailyNoteResponse> {
  const now = input.now ?? new Date();
  const dateIst = getIstDateString(now);
  const language = normalizeLanguage(input.language);
  const docId = buildDailyDocId(input.uid, dateIst, language);

  // 1. Check cache first (one note per user per IST day per language)
  const existing = await getDailyNoteById(docId);
  if (existing) {
    let note = existing;
    if (!note.readAt) {
      note = {
        ...note,
        readAt: now.toISOString(),
        updatedAt: now.toISOString(),
      };
      await persistDailyNote(note);
    }
    if (!isWindowFutureInIst(note.goodHour, now)) {
      note = {
        ...note,
        goodHour: resolveFutureSlotForFocus({
          focus: note.pillar ?? mapSituationToPillar(note.situation),
          language,
          now,
        }).displaySlot,
      };
    }
    const status = await getDailyStatus(input.uid, now, language);
    return {note, cached: true, status};
  }

  // 2. Gather inputs: chartFacts + today's transits + situation + last 3 moods + personalContext
  const [{bundle}, chart, allMoods, personalContext] = await Promise.all([
    getContentBundle(false),
    resolveChartForDailyNote(input.uid, dateIst, input.chartInput),
    loadUserMoods(input.uid),
    getOrRebuildPersonalContext(input.uid),
  ]);

  const resolvedPillar: PillarKey = input.pillar ?? mapSituationToPillar(input.situation);
  const redactedPersonalContext = redactPersonalContextForLlm(personalContext);
  const recentMoods = allMoods.filter((m) => m.dateIst < dateIst).slice(0, 3);
  const situationRow = getSituationRow(bundle, input.situation);
  const ctxMeta = getContextLabelsAndChips(bundle, input.situation, input.contextAnswers ?? [0, 0, 0]);
  const chartFacts = chart?.chartFacts ?? {};

  // Single persisted daily payload per uid + focus + IST date + language (shared with Home/Disha/Ask/Push)
  const unifiedDailyPayload = await getOrCreateDailyPayload({
    uid: input.uid,
    focus: resolvedPillar,
    language,
    chart,
    personalContext,
    now,
  });

  const rawFallback = buildFallbackDailyNoteContent(
    bundle,
    input.situation,
    dateIst,
    recentMoods,
    chartFacts,
    language,
    now
  );
  const fallbackContent = {
    ...rawFallback,
    title: trimTitleTo8Words(unifiedDailyPayload.note.title || rawFallback.title),
    body:
      (unifiedDailyPayload.note.body?.length ?? 0) >= 2
        ? unifiedDailyPayload.note.body
        : rawFallback.body,
    action: unifiedDailyPayload.calmStep || rawFallback.action,
    goodHour: unifiedDailyPayload.bestHour || rawFallback.goodHour,
  };

  let chosen = fallbackContent;
  let source: 'claude' | 'gemini' | 'content_fallback' = 'content_fallback';
  let modelUsed: string | null = null;
  let actionWriterModel: string | null = null;

  const cleanIntakeAnswers = sanitizeIntakeAnswersServer(input.intakeAnswers);
  const intakeLines = formatIntakeAnswersLines(cleanIntakeAnswers);
  const caller =
    hooks?.geminiCaller ?? (process.env.GEMINI_API_KEY?.trim() ? callGeminiDailyNoteApi : null);

  if (caller) {
    const promptPayload = {
      dateIst,
      language,
      pillar: resolvedPillar,
      situation: situationRow.label,
      contextChips: ctxMeta.chips,
      intakeAnswers: intakeLines,
      personalContext: redactedPersonalContext,
      last3Moods: recentMoods.map((m) => ({date: m.dateIst, mood: m.mood})),
      todayTransits: chart
        ? {
            moonSign: chart.daily.moonSign,
            supportiveDay: chart.daily.taraBala.quality === 'supportive',
            cautiousMoonDay: chart.daily.chandrashtama,
            sadeSatiActive: chart.transits.sadeSati.active,
          }
        : null,
      chartFacts: summarizeChartFactsForPrompt(chart),
    };

    const userPrompt = [
      buildLanguageInstructionBlock(language),
      'Write today’s calm daily note using ONLY these inputs:',
      JSON.stringify(promptPayload, null, 2),
      'Return ONLY valid JSON with title (max 8 words), body (2-3 short lines), action, reflectionQuestion, and factIds.',
    ].join('\n\n');

    try {
      await assertAiDailyCapAvailable({now});
      const result = await caller(userPrompt);
      const validation = validateDailyNotePayload(result.payload, chartFacts);
      const serialized = JSON.stringify(result.payload ?? {});
      await recordAiUsage({
        provider: 'gemini',
        model: result.model || getGeminiModel(),
        feature: 'daily_note',
        inputTokens: estimateTokensFromText(`${DAILY_NOTE_SYSTEM_PROMPT}\n${userPrompt}`),
        outputTokens: estimateTokensFromText(serialized),
        uid: input.uid,
        safetyFlagsCount: validation.reason?.includes('safety violation') ? 1 : 0,
        placeholderHit: detectPlaceholderArtifacts(serialized),
        now,
      });
      if (validation.valid && validation.cleaned) {
        chosen = {
          ...fallbackContent,
          ...validation.cleaned,
        };
        source = 'gemini';
        modelUsed = result.model;
        actionWriterModel = result.model;
      }
    } catch {
      // Fall back cleanly to content store row (including when AI_DAILY_CAP is reached)
    }
  }

  // GEMINI-ONLY (owner decision): Daily note's practical action uses GEMINI_FAST_MODEL.
  const shouldRunPracticalActionWriter =
    source === 'gemini' &&
    Boolean(
      hooks?.claudeActionCaller ||
        hooks?.claudeFastActionCaller ||
        (!hooks?.geminiCaller && process.env.GEMINI_API_KEY?.trim())
    );

  if (shouldRunPracticalActionWriter) {
    try {
      await assertAiDailyCapAvailable({now});
      const queryText = [
        situationRow.label,
        chosen.title,
        ...ctxMeta.chips,
        ...Object.values(cleanIntakeAnswers),
      ].join(' ');
      const {systemPrompt} = buildGuideVoiceSystemPrompt(
        bundle,
        'daily_action',
        input.situation,
        queryText,
        language
      );
      const actionPrompt = JSON.stringify({
        dateIst,
        situation: situationRow.label,
        contextChips: ctxMeta.chips,
        intakeAnswers: intakeLines,
        last3Moods: recentMoods.map((m) => ({date: m.dateIst, mood: m.mood})),
        noteTitle: chosen.title,
        noteBody: chosen.body,
        draftAction: chosen.action,
      });

      const actionRun = await runClaudePracticalJson({
        systemPrompt,
        userPrompt: `Write ONE concrete practical action for today as a Divyantar guide (never change astro facts or dates):\n${actionPrompt}\nReturn ONLY valid JSON: { "action": "..." }`,
        maxTokens: MAX_DAILY_OUTPUT_TOKENS,
        preferFastOnly: true,
        claudeCaller: hooks?.claudeActionCaller,
        claudeFastCaller: hooks?.claudeFastActionCaller,
      });

      for (const f of actionRun.failures) {
        await recordAiUsage({
          provider: 'gemini',
          model: f.model,
          feature: 'daily_note',
          inputTokens: 0,
          outputTokens: 0,
          uid: input.uid,
          attemptedClaude: false,
          isError: true,
          errorMessage: f.errorMessage,
          errorStatus: f.status,
          alertLine: f.alertLine,
          unavailable: f.unavailable,
          now,
        });
      }

      if (actionRun.provider === 'gemini') {
        await recordAiUsage({
          provider: 'gemini',
          model: actionRun.model || getGeminiFastModel(),
          feature: 'daily_note',
          inputTokens: actionRun.inputTokens,
          outputTokens: actionRun.outputTokens,
          uid: input.uid,
          attemptedClaude: false,
          placeholderHit: detectPlaceholderArtifacts(JSON.stringify(actionRun.parsed ?? {})),
          now,
        });
      }

      const rawAction =
        actionRun.parsed &&
        typeof actionRun.parsed === 'object' &&
        typeof (actionRun.parsed as Record<string, unknown>).action === 'string'
          ? ((actionRun.parsed as Record<string, unknown>).action as string)
              .trim()
              .replace(/\s+/g, ' ')
          : '';

      if (rawAction && rawAction.length <= 220) {
        const actionFlags = scanTextSafety({action: rawAction});
        const forbidden = findForbiddenTerm(rawAction);
        const ungrounded =
          Object.keys(chartFacts).length > 0 ? findUngroundedClaim(rawAction, chartFacts) : null;
        if (actionFlags.length === 0 && !forbidden && !ungrounded) {
          chosen = {...chosen, action: rawAction};
          actionWriterModel = actionRun.model || getGeminiFastModel();
          if (source === 'content_fallback') {
            source = 'gemini';
          }
        }
      }
    } catch {
      // Cap reached or transient error: keep fallback/previous action cleanly
    }
  }

  const nowIso = now.toISOString();
  const record: DailyNoteRecord = {
    id: docId,
    uid: input.uid,
    dateIst,
    dateLabel: formatIstDateLabel(dateIst),
    situation: input.situation,
    pillar: resolvedPillar,
    language,
    title: chosen.title,
    body: chosen.body,
    action: chosen.action,
    reflectionQuestion: chosen.reflectionQuestion,
    goodHour: chosen.goodHour,
    goodHourLabel: chosen.goodHourLabel,
    factIds: chosen.factIds,
    citedUserData: redactedPersonalContext.citedUserData,
    source,
    model: modelUsed,
    actionWriterModel: actionWriterModel ?? (source === 'content_fallback' ? 'content_fallback' : modelUsed),
    readAt: nowIso,
    userRating: null,
    userRatingComment: null,
    userRatedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await persistDailyNote(record);
  const status = await getDailyStatus(input.uid, now, language);
  return {note: record, cached: false, status};
}

export async function rateDailyNote(
  uid: string,
  docId: string,
  rating: 'accurate' | 'partly' | 'not_really',
  comment = ''
): Promise<DailyNoteRecord> {
  if (rating !== 'accurate' && rating !== 'partly' && rating !== 'not_really') {
    throw new Error('Rating must be accurate, partly, or not_really.');
  }
  const existing = await getDailyNoteById(docId);
  if (!existing || existing.uid !== uid) {
    throw new Error('Daily note not found.');
  }
  const nowIso = new Date().toISOString();
  const updated: DailyNoteRecord = {
    ...existing,
    userRating: rating,
    userRatingComment: comment.trim().slice(0, 300) || null,
    userRatedAt: nowIso,
    updatedAt: nowIso,
  };
  await persistDailyNote(updated);
  return updated;
}

export async function saveDailyMood(
  uid: string,
  mood: MoodLabel,
  now: Date = new Date()
): Promise<SaveMoodResponse> {
  if (!isValidMoodLabel(mood)) {
    throw new Error(`Invalid mood. Choose one of: ${MOOD_OPTIONS.join(', ')}.`);
  }

  const dateIst = getIstDateString(now);
  const docId = buildDailyDocId(uid, dateIst);
  const nowIso = now.toISOString();

  const existing = moodsMemory.get(docId);
  const record: MoodRecord = {
    id: docId,
    uid,
    dateIst,
    mood,
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };

  await persistMood(record);
  const status = await getDailyStatus(uid, now);
  return {mood: record, status};
}

export async function listAllDailyNotes(): Promise<DailyNoteRecord[]> {
  const merged = new Map<string, DailyNoteRecord>();
  for (const note of dailyNotesMemory.values()) {
    merged.set(note.id, note);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('dailyNotes').get();
    for (const docSnap of snap.docs) {
      const data = docSnap.data() as DailyNoteRecord;
      const id = data.id || docSnap.id;
      const rec = {...data, id};
      merged.set(id, rec);
      dailyNotesMemory.set(id, rec);
    }
  } catch {
    // Graceful memory fallback
  }
  return Array.from(merged.values()).sort((a, b) => b.dateIst.localeCompare(a.dateIst));
}

export async function listAllMoods(): Promise<MoodRecord[]> {
  const merged = new Map<string, MoodRecord>();
  for (const mood of moodsMemory.values()) {
    merged.set(mood.id, mood);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('moods').get();
    for (const docSnap of snap.docs) {
      const data = docSnap.data() as MoodRecord;
      const id = data.id || docSnap.id;
      const rec = {...data, id};
      merged.set(id, rec);
      moodsMemory.set(id, rec);
    }
  } catch {
    // Graceful memory fallback
  }
  return Array.from(merged.values()).sort((a, b) => b.dateIst.localeCompare(a.dateIst));
}

export async function listUserMoodsLastNDays(
  uid: string,
  days = 14,
  now: Date = new Date()
): Promise<MoodRecord[]> {
  const moods = await loadUserMoods(uid);
  const cutoffDate = new Date(now.getTime() - (days - 1) * 24 * 60 * 60 * 1000);
  const cutoffIst = getIstDateString(cutoffDate);
  return moods.filter((m) => m.dateIst >= cutoffIst);
}

export async function deleteUserDailyData(uid: string): Promise<void> {
  for (const [id, note] of dailyNotesMemory.entries()) {
    if (note.uid === uid) dailyNotesMemory.delete(id);
  }
  for (const [id, mood] of moodsMemory.entries()) {
    if (mood.uid === uid) moodsMemory.delete(id);
  }
  timingRewardMemory.delete(uid);

  await deleteUserDailyPayloadData(uid);

  try {
    const db = getAdminDb();
    const [noteSnap, moodSnap] = await Promise.all([
      db.collection('dailyNotes').where('uid', '==', uid).get(),
      db.collection('moods').where('uid', '==', uid).get(),
    ]);
    for (const d of noteSnap.docs) await d.ref.delete();
    for (const d of moodSnap.docs) await d.ref.delete();
  } catch {
    // Best-effort cleanup
  }
}

export function resetDailyMemoryForTest(): void {
  dailyNotesMemory.clear();
  moodsMemory.clear();
  timingRewardMemory.clear();
}
