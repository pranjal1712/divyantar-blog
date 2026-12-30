import type {AiPricingRow} from '../../src/types/content.ts';
import type {AiHealthAlertView, AiHealthProviderView, AiHealthSummaryView} from '../../src/types/insights.ts';
import {
  getAiGlobalEmergencyHardCap,
  getAiGlobalSoftAlertCalls,
  getAiGlobalSoftAlertInr,
  getAiUserDailyCap,
} from '../config/launchFlags.ts';
import {getIstDateString} from '../daily/ist.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';
import {
  DEFAULT_CLAUDE_FAST_MODEL,
  DEFAULT_CLAUDE_MODEL,
  DEFAULT_GEMINI_FAST_MODEL,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_REPORT_MODEL,
  extractAiErrorStatus,
  formatModelUnavailableAlert,
  getAiModelConfig,
  inferProviderFromModel,
  isResponseSizeOrJsonError,
  type AiProviderName,
} from './config.ts';

export const DEFAULT_AI_DAILY_CAP = 300;
export const AI_DAILY_CAP_MESSAGE = 'Our guides are resting for today, back tomorrow';

export const MAX_PLAN_OUTPUT_TOKENS = 2600;
export const MAX_ASK_OUTPUT_TOKENS = 700;
export const MAX_DAILY_OUTPUT_TOKENS = 400;
export const MAX_SUMMARY_OUTPUT_TOKENS = 400;
export const MAX_INSIGHTS_OUTPUT_TOKENS = 900;

export type AiFeatureKey =
  | 'clarity_pack_plan'
  | 'clarity_pack_astro_notes'
  | 'clarity_pack_safety_rewrite'
  | 'ask'
  | 'daily_note'
  | 'free_summary'
  | 'your_season'
  | 'disha_plan_wording'
  | 'insights_summary'
  | 'suggested_questions'
  | 'today_moment_astro'
  | 'today_moment_practical';

export interface AiModelUsageBucket {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostInr: number;
}

export interface AiFailureLogEntry {
  feature: AiFeatureKey;
  provider?: AiProviderName;
  model: string;
  status?: string;
  alertLine?: string;
  unavailable?: boolean;
  error: string;
  fallbackUsed: boolean;
  uid?: string;
  timestamp: string;
}

export interface AiUsageDailyRecord {
  dateIst: string;
  totalCalls: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostInr: number;
  byModel: Record<string, AiModelUsageBucket>;
  byFeature: Record<string, AiModelUsageBucket>;
  fallbackCount: number;
  claudeAttemptCount: number;
  safetyFlagCount: number;
  genericBlockCount: number;
  placeholderHitCount: number;
  errorCount?: number;
  recentErrors?: AiFailureLogEntry[];
  activeUids: string[];
  byUid?: Record<string, number>;
  updatedAt: string;
}

export interface AiCostSummarySnapshot {
  dateIst: string;
  dailyCap: number;
  todayCalls: number;
  remainingToday: number;
  todayCostInr: number;
  last7DaysCalls: number;
  last7DaysCostInr: number;
  totalCalls: number;
  totalCostInr: number;
  costPerTesterInr: number;
  costPerActiveDayInr: number;
  activeDaysCount: number;
  byModel: Record<string, AiModelUsageBucket>;
  byFeature: Record<string, AiModelUsageBucket>;
  fallbackCount: number;
  claudeAttemptCount: number;
  fallbackRatePct: number;
  safetyFlagCount: number;
  genericBlockCount: number;
  placeholderHitCount: number;
  globalSoftAlert?: boolean;
  softAlertMessage?: string | null;
  aiHealth: AiHealthSummaryView;
}

export class AiDailyCapError extends Error {
  statusCode = 429;
  code = 'ai_daily_cap_reached';
  constructor(message = AI_DAILY_CAP_MESSAGE) {
    super(message);
    this.name = 'AiDailyCapError';
  }
}

export const DEFAULT_AI_PRICING_ROWS: readonly AiPricingRow[] = [
  {
    id: 'price_claude_primary',
    model: DEFAULT_CLAUDE_MODEL,
    label: 'Claude Primary (Practical Steps & Clarity Pack Plans)',
    input_inr_per_1m: 255,
    output_inr_per_1m: 1275,
    status: 'ACTIVE',
  },
  {
    id: 'price_claude_fast',
    model: DEFAULT_CLAUDE_FAST_MODEL,
    label: 'Claude Fast (Practical Retry & Daily Action)',
    input_inr_per_1m: 68,
    output_inr_per_1m: 340,
    status: 'ACTIVE',
  },
  {
    id: 'price_gemini_primary',
    model: DEFAULT_GEMINI_MODEL,
    label: 'Gemini Flash Primary (Ask Answers, Follow-ups & Daily Text)',
    input_inr_per_1m: 15,
    output_inr_per_1m: 60,
    status: 'ACTIVE',
  },
  {
    id: 'price_gemini_fast',
    model: DEFAULT_GEMINI_FAST_MODEL,
    label: 'Gemini Fast Fallback (15s Ask Fallback, Practical Steps, Intent)',
    input_inr_per_1m: 8.5,
    output_inr_per_1m: 34,
    status: 'ACTIVE',
  },
  {
    id: 'price_gemini_report',
    model: DEFAULT_GEMINI_REPORT_MODEL,
    label: 'Gemini Reports-Only (Background Monthly/Yearly Deep Reports)',
    input_inr_per_1m: 25,
    output_inr_per_1m: 100,
    status: 'ACTIVE',
  },
];

const aiUsageMemory = new Map<string, AiUsageDailyRecord>();
let customPricingOverride: AiPricingRow[] | null = null;

export function setAiPricingRowsForCostCalculator(rows: AiPricingRow[] | null): void {
  customPricingOverride = rows;
}

export function getAiDailyCap(raw?: string): number {
  if (raw !== undefined && raw.trim() !== '') {
    const parsed = Number.parseInt(raw.trim(), 10);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed;
    }
  }
  const hardCap = getAiGlobalEmergencyHardCap();
  if (hardCap !== null) return hardCap;
  return DEFAULT_AI_DAILY_CAP;
}

export function estimateTokensFromText(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

export function detectPlaceholderArtifacts(text: string): boolean {
  if (!text || !text.trim()) return true;
  return /(\[(?:name|user|city|date|sign|planet|placeholder|insert[^\]]*)\]|\{\{[a-zA-Z0-9_]+\}\}|\bTODO\b|\bTBD\b|lorem ipsum)/i.test(
    text
  );
}

export function computeEstimatedInrCost(
  model: string,
  inputTokens: number,
  outputTokens: number,
  pricingRows?: readonly AiPricingRow[]
): number {
  const rows = (pricingRows ?? customPricingOverride ?? DEFAULT_AI_PRICING_ROWS).filter(
    (r) => r.status !== 'INACTIVE'
  );
  const normalized = model.trim().toLowerCase();
  const match =
    rows.find((r) => r.model.trim().toLowerCase() === normalized) ||
    rows.find((r) => normalized.includes(r.model.trim().toLowerCase())) ||
    (normalized.includes('haiku')
      ? DEFAULT_AI_PRICING_ROWS[1]
      : normalized.includes('claude')
        ? DEFAULT_AI_PRICING_ROWS[0]
        : normalized.includes('lite')
          ? DEFAULT_AI_PRICING_ROWS[3]
          : DEFAULT_AI_PRICING_ROWS[2]);

  const inRate = Number.isFinite(match.input_inr_per_1m) ? match.input_inr_per_1m : 10;
  const outRate = Number.isFinite(match.output_inr_per_1m) ? match.output_inr_per_1m : 40;
  const cost =
    (Math.max(0, inputTokens) / 1_000_000) * inRate +
    (Math.max(0, outputTokens) / 1_000_000) * outRate;
  return Number(cost.toFixed(6));
}

export const INR_PER_USD_ESTIMATE = 85;

export interface AskModelCostBucket {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  costInr: number;
}

export interface AskQuestionCostEntry {
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  costInr: number;
}

export interface AskQuestionCostRecord {
  uid: string;
  dateIst: string;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCostUsd: number;
  totalCostInr: number;
  models: AskQuestionCostEntry[];
  excludedFromStats?: boolean;
  createdAt: string;
}

export interface AskTodayCostSummary {
  dateIst: string;
  questionCount: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCostUsd: number;
  totalCostInr: number;
  avgCostPerQuestionUsd: number;
  avgCostPerQuestionINR: number;
  byModel: Record<string, AskModelCostBucket>;
}

const askCostDailyMemory = new Map<string, AskQuestionCostRecord[]>();
const realAskCostRollingMemory: AskQuestionCostRecord[] = [];

export function isQaTestUid(uid: string | undefined | null): boolean {
  const s = (uid ?? '').trim().toLowerCase();
  return s.startsWith('qa_') || s.startsWith('eval_') || s.startsWith('test_');
}

export function computeEstimatedUsdCost(
  model: string,
  inputTokens: number,
  outputTokens: number,
  pricingRows?: readonly AiPricingRow[]
): number {
  const inr = computeEstimatedInrCost(model, inputTokens, outputTokens, pricingRows);
  return Number((inr / INR_PER_USD_ESTIMATE).toFixed(6));
}

export function recordAskQuestionCost(params: {
  uid: string;
  dateIst?: string;
  calls: Array<{model: string; inputTokens: number; outputTokens: number}>;
  now?: Date;
}): AskQuestionCostRecord {
  const now = params.now ?? new Date();
  const dateIst = params.dateIst ?? getIstDateString(now);
  const byModelMap = new Map<string, AskQuestionCostEntry>();
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalCostUsd = 0;
  let totalCostInr = 0;

  for (const call of params.calls) {
    const model = (call.model || 'unknown').trim() || 'unknown';
    const inTok = Math.max(0, Math.round(Number(call.inputTokens) || 0));
    const outTok = Math.max(0, Math.round(Number(call.outputTokens) || 0));
    const costInr = computeEstimatedInrCost(model, inTok, outTok);
    const costUsd = Number((costInr / INR_PER_USD_ESTIMATE).toFixed(6));
    const existing = byModelMap.get(model);
    if (existing) {
      existing.inputTokens += inTok;
      existing.outputTokens += outTok;
      existing.costUsd = Number((existing.costUsd + costUsd).toFixed(6));
      existing.costInr = Number((existing.costInr + costInr).toFixed(4));
    } else {
      byModelMap.set(model, {
        model,
        inputTokens: inTok,
        outputTokens: outTok,
        costUsd,
        costInr: Number(costInr.toFixed(4)),
      });
    }
    totalInputTokens += inTok;
    totalOutputTokens += outTok;
    totalCostUsd += costUsd;
    totalCostInr += costInr;
  }

  const excluded = isQaTestUid(params.uid);
  const record: AskQuestionCostRecord = {
    uid: params.uid,
    dateIst,
    totalInputTokens,
    totalOutputTokens,
    totalCostUsd: Number(totalCostUsd.toFixed(6)),
    totalCostInr: Number(totalCostInr.toFixed(4)),
    models: Array.from(byModelMap.values()),
    ...(excluded ? {excludedFromStats: true} : {}),
    createdAt: now.toISOString(),
  };

  if (!excluded) {
    const list = askCostDailyMemory.get(dateIst) ?? [];
    list.push(record);
    if (list.length > 5000) {
      list.splice(0, list.length - 5000);
    }
    askCostDailyMemory.set(dateIst, list);

    realAskCostRollingMemory.push(record);
    if (realAskCostRollingMemory.length > 200) {
      realAskCostRollingMemory.splice(0, realAskCostRollingMemory.length - 200);
    }
    avgCostCache.clear();

    // Best-effort Firestore log for real users only (never write qa_ UIDs to Firestore)
    const db = getAdminDb();
    if (db) {
      const docId = `askcost_${now.getTime()}_${Math.random().toString(36).slice(2, 8)}`;
      void db
        .collection('askCostLogs')
        .doc(docId)
        .set({
          dateIst: record.dateIst,
          totalInputTokens: record.totalInputTokens,
          totalOutputTokens: record.totalOutputTokens,
          totalCostUsd: record.totalCostUsd,
          totalCostInr: record.totalCostInr,
          models: record.models,
          createdAt: record.createdAt,
        })
        .then(() => recordFirestoreWriteSuccess())
        .catch((err) => handleFirestoreWriteError('askCostLogs', err));
    }
  }

  return record;
}

const AVG_COST_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes — avoids 100 Firestore reads per /api/health call
const avgCostCache = new Map<number, {value: number; cachedAtMs: number}>();
const avgCostInFlight = new Map<number, Promise<number>>();
const ALL_USAGE_CACHE_TTL_MS = 2 * 60 * 1000;
let allUsageCache: {records: AiUsageDailyRecord[]; cachedAtMs: number} | null = null;
const dailyUsageInFlight = new Map<string, Promise<AiUsageDailyRecord>>();

export async function getAvgCostPerQuestionINR(limit = 100): Promise<number> {
  const safeLimit = Math.max(1, Math.min(200, Math.round(limit)));
  const now = Date.now();
  const cached = avgCostCache.get(safeLimit);
  if (cached && now - cached.cachedAtMs < AVG_COST_CACHE_TTL_MS) {
    return cached.value;
  }
  const existingFlight = avgCostInFlight.get(safeLimit);
  if (existingFlight) {
    return existingFlight;
  }

  const queryPromise = (async (): Promise<number> => {
    const db = getAdminDb();
    if (db) {
      try {
        const snap = await db
          .collection('askCostLogs')
          .orderBy('createdAt', 'desc')
          .limit(safeLimit)
          .get();
        if (!snap.empty) {
          let sum = 0;
          let count = 0;
          for (const doc of snap.docs) {
            const data = doc.data() as {totalCostInr?: unknown; uid?: unknown};
            if (typeof data.uid === 'string' && isQaTestUid(data.uid)) continue;
            const val = Number(data.totalCostInr);
            if (Number.isFinite(val) && val >= 0) {
              sum += val;
              count += 1;
            }
          }
          if (count > 0) {
            const avg = Number((sum / count).toFixed(4));
            avgCostCache.set(safeLimit, {value: avg, cachedAtMs: Date.now()});
            return avg;
          }
        }
      } catch {
        // Fallback cleanly to in-memory rolling buffer
      }
    }

    const slice = realAskCostRollingMemory.slice(-safeLimit);
    const val =
      slice.length === 0
        ? 0
        : Number(
            (slice.reduce((acc, r) => acc + (Number(r.totalCostInr) || 0), 0) / slice.length).toFixed(
              4
            )
          );
    avgCostCache.set(safeLimit, {value: val, cachedAtMs: Date.now()});
    return val;
  })().finally(() => {
    avgCostInFlight.delete(safeLimit);
  });

  avgCostInFlight.set(safeLimit, queryPromise);
  return queryPromise;
}

export function resetAskCostRollingMemoryForTests(): void {
  askCostDailyMemory.clear();
  realAskCostRollingMemory.length = 0;
  avgCostCache.clear();
  avgCostInFlight.clear();
  allUsageCache = null;
  dailyUsageInFlight.clear();
}

export function getTodayAskCostSummary(now: Date = new Date()): AskTodayCostSummary {
  const dateIst = getIstDateString(now);
  const records = (askCostDailyMemory.get(dateIst) ?? []).filter((r) => !isQaTestUid(r.uid));
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalCostUsd = 0;
  let totalCostInr = 0;
  const byModel: Record<string, AskModelCostBucket> = {};

  for (const rec of records) {
    totalInputTokens += rec.totalInputTokens;
    totalOutputTokens += rec.totalOutputTokens;
    totalCostUsd += rec.totalCostUsd;
    totalCostInr += rec.totalCostInr ?? rec.totalCostUsd * INR_PER_USD_ESTIMATE;
    for (const m of rec.models) {
      const bucket = byModel[m.model] ?? {
        calls: 0,
        inputTokens: 0,
        outputTokens: 0,
        costUsd: 0,
        costInr: 0,
      };
      bucket.calls += 1;
      bucket.inputTokens += m.inputTokens;
      bucket.outputTokens += m.outputTokens;
      bucket.costUsd = Number((bucket.costUsd + m.costUsd).toFixed(6));
      bucket.costInr = Number((bucket.costInr + (m.costInr ?? m.costUsd * INR_PER_USD_ESTIMATE)).toFixed(4));
      byModel[m.model] = bucket;
    }
  }

  const questionCount = records.length;
  const avgCostPerQuestionUsd =
    questionCount > 0 ? Number((totalCostUsd / questionCount).toFixed(6)) : 0;
  const avgCostPerQuestionINR =
    questionCount > 0 ? Number((totalCostInr / questionCount).toFixed(4)) : 0;

  return {
    dateIst,
    questionCount,
    totalInputTokens,
    totalOutputTokens,
    totalCostUsd: Number(totalCostUsd.toFixed(6)),
    totalCostInr: Number(totalCostInr.toFixed(4)),
    avgCostPerQuestionUsd,
    avgCostPerQuestionINR,
    byModel,
  };
}

export function resetAskCostMemoryForTest(): void {
  askCostDailyMemory.clear();
  avgCostCache.clear();
  allUsageCache = null;
}

function emptyUsageRecord(dateIst: string): AiUsageDailyRecord {
  return {
    dateIst,
    totalCalls: 0,
    inputTokens: 0,
    outputTokens: 0,
    estimatedCostInr: 0,
    byModel: {},
    byFeature: {},
    fallbackCount: 0,
    claudeAttemptCount: 0,
    safetyFlagCount: 0,
    genericBlockCount: 0,
    placeholderHitCount: 0,
    errorCount: 0,
    recentErrors: [],
    activeUids: [],
    byUid: {},
    updatedAt: new Date().toISOString(),
  };
}

function normalizeUsageDoc(dateIst: string, raw: Record<string, unknown>): AiUsageDailyRecord {
  const rawErrors = Array.isArray(raw.recentErrors) ? raw.recentErrors : [];
  const recentErrors: AiFailureLogEntry[] = rawErrors
    .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
    .map((e) => {
      const model = typeof e.model === 'string' ? e.model : 'unknown';
      const provider: AiProviderName =
        e.provider === 'gemini' || e.provider === 'claude'
          ? e.provider
          : inferProviderFromModel(model);
      const error = typeof e.error === 'string' ? e.error : 'Unknown error';
      const parsedStatus = extractAiErrorStatus(error);
      const status = typeof e.status === 'string' ? e.status : parsedStatus.status;
      const alertLine =
        typeof e.alertLine === 'string'
          ? e.alertLine
          : formatModelUnavailableAlert(provider, model, status);
      return {
        feature: (typeof e.feature === 'string' ? e.feature : 'ask') as AiFeatureKey,
        provider,
        model,
        status,
        alertLine,
        unavailable:
          typeof e.unavailable === 'boolean' ? e.unavailable : parsedStatus.unavailable,
        error,
        fallbackUsed: Boolean(e.fallbackUsed),
        ...(typeof e.uid === 'string' ? {uid: e.uid} : {}),
        timestamp: typeof e.timestamp === 'string' ? e.timestamp : new Date().toISOString(),
      };
    })
    .slice(-30);

  return {
    dateIst: typeof raw.dateIst === 'string' ? raw.dateIst : dateIst,
    totalCalls: typeof raw.totalCalls === 'number' ? raw.totalCalls : 0,
    inputTokens: typeof raw.inputTokens === 'number' ? raw.inputTokens : 0,
    outputTokens: typeof raw.outputTokens === 'number' ? raw.outputTokens : 0,
    estimatedCostInr: typeof raw.estimatedCostInr === 'number' ? raw.estimatedCostInr : 0,
    byModel:
      raw.byModel && typeof raw.byModel === 'object'
        ? (raw.byModel as Record<string, AiModelUsageBucket>)
        : {},
    byFeature:
      raw.byFeature && typeof raw.byFeature === 'object'
        ? (raw.byFeature as Record<string, AiModelUsageBucket>)
        : {},
    fallbackCount: typeof raw.fallbackCount === 'number' ? raw.fallbackCount : 0,
    claudeAttemptCount: typeof raw.claudeAttemptCount === 'number' ? raw.claudeAttemptCount : 0,
    safetyFlagCount: typeof raw.safetyFlagCount === 'number' ? raw.safetyFlagCount : 0,
    genericBlockCount: typeof raw.genericBlockCount === 'number' ? raw.genericBlockCount : 0,
    placeholderHitCount:
      typeof raw.placeholderHitCount === 'number' ? raw.placeholderHitCount : 0,
    errorCount: typeof raw.errorCount === 'number' ? raw.errorCount : recentErrors.length,
    recentErrors,
    activeUids: Array.isArray(raw.activeUids)
      ? raw.activeUids.filter((x): x is string => typeof x === 'string')
      : [],
    byUid:
      raw.byUid && typeof raw.byUid === 'object'
        ? (raw.byUid as Record<string, number>)
        : {},
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
  };
}

export async function loadAiUsageForDate(dateIst: string): Promise<AiUsageDailyRecord> {
  const mem = aiUsageMemory.get(dateIst);
  if (process.env.VITEST === 'true') {
    return mem ?? emptyUsageRecord(dateIst);
  }
  if (mem) {
    const ageMs = Date.now() - Date.parse(mem.updatedAt);
    if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < 60_000) {
      return mem;
    }
  }
  const existingFlight = dailyUsageInFlight.get(dateIst);
  if (existingFlight) {
    return existingFlight;
  }
  const p = (async (): Promise<AiUsageDailyRecord> => {
    try {
      const db = getAdminDb();
      const snap = await db.collection('aiUsage').doc(dateIst).get();
      if (snap.exists) {
        const remote = normalizeUsageDoc(dateIst, (snap.data() ?? {}) as Record<string, unknown>);
        if (!mem || remote.totalCalls >= mem.totalCalls) {
          aiUsageMemory.set(dateIst, remote);
          return remote;
        }
      }
    } catch {
      // Fall back to memory
    }
    return mem ?? emptyUsageRecord(dateIst);
  })().finally(() => {
    dailyUsageInFlight.delete(dateIst);
  });
  dailyUsageInFlight.set(dateIst, p);
  return p;
}

export async function loadAllAiUsageRecords(): Promise<AiUsageDailyRecord[]> {
  if (allUsageCache && Date.now() - allUsageCache.cachedAtMs < ALL_USAGE_CACHE_TTL_MS) {
    return allUsageCache.records;
  }
  const byDate = new Map<string, AiUsageDailyRecord>();
  for (const [dateIst, rec] of aiUsageMemory.entries()) {
    byDate.set(dateIst, rec);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('aiUsage').limit(365).get();
    for (const docSnap of snap.docs) {
      const rec = normalizeUsageDoc(docSnap.id, (docSnap.data() ?? {}) as Record<string, unknown>);
      const existing = byDate.get(rec.dateIst);
      if (!existing || rec.totalCalls >= existing.totalCalls) {
        byDate.set(rec.dateIst, rec);
      }
    }
  } catch {
    // Use memory records
  }
  const sorted = Array.from(byDate.values()).sort((a, b) => b.dateIst.localeCompare(a.dateIst));
  allUsageCache = {records: sorted, cachedAtMs: Date.now()};
  return sorted;
}

/**
 * Checks per-user daily AI cap + optional global emergency hard cap.
 * - Global soft alert (calls >= AI_GLOBAL_SOFT_ALERT_CALLS or INR >= AI_GLOBAL_SOFT_ALERT_INR)
 *   logs a warning and surfaces in Console Launch Health, NEVER locking out paying users.
 * - Global hard cap is ONLY enforced when `AI_GLOBAL_EMERGENCY_HARD_CAP` (or explicit `AI_DAILY_CAP` / `capOverride`) is set.
 * - Per-user daily cap (`AI_USER_DAILY_CAP`, default 60) blocks runaway single-user abuse.
 */
export async function assertAiDailyCapAvailable(options?: {
  now?: Date;
  capOverride?: number;
  uid?: string;
  isPaidUser?: boolean;
}): Promise<{
  used: number;
  cap: number;
  remaining: number;
  dateIst: string;
  softAlertTriggered?: boolean;
}> {
  const dateIst = getIstDateString(options?.now ?? new Date());
  const record = await loadAiUsageForDate(dateIst);

  // 1) Explicit global emergency hard cap (or explicit test capOverride / AI_DAILY_CAP)
  const emergencyHardCap =
    options?.capOverride !== undefined ? options.capOverride : getAiGlobalEmergencyHardCap();
  if (emergencyHardCap !== null && record.totalCalls >= emergencyHardCap) {
    throw new AiDailyCapError(AI_DAILY_CAP_MESSAGE);
  }

  // 2) Per-user daily cap
  if (options?.uid) {
    const userCap = getAiUserDailyCap();
    const userCalls = record.byUid?.[options.uid] ?? 0;
    if (userCalls >= userCap) {
      throw new AiDailyCapError(
        'You have reached your daily AI guidance safety limit. Please try again tomorrow.'
      );
    }
  }

  // 3) Global soft alert (never blocks paying users)
  const softCallThreshold = getAiGlobalSoftAlertCalls();
  const softInrThreshold = getAiGlobalSoftAlertInr();
  const softAlertTriggered =
    record.totalCalls >= softCallThreshold || record.estimatedCostInr >= softInrThreshold;
  if (softAlertTriggered && process.env.VITEST !== 'true') {
    console.warn(
      `[Divyantar AI Soft Alert] ${dateIst}: ${record.totalCalls} calls / ₹${record.estimatedCostInr.toFixed(2)} (threshold: ${softCallThreshold} calls / ₹${softInrThreshold}).`
    );
  }

  const effectiveCap = emergencyHardCap ?? softCallThreshold;
  return {
    used: record.totalCalls,
    cap: effectiveCap,
    remaining: Math.max(0, effectiveCap - record.totalCalls),
    dateIst,
    softAlertTriggered,
  };
}

export interface RecordAiUsageInput {
  model: string;
  provider?: AiProviderName;
  feature: AiFeatureKey;
  inputTokens: number;
  outputTokens: number;
  uid?: string;
  fellBackFromClaude?: boolean;
  attemptedClaude?: boolean;
  safetyFlagsCount?: number;
  genericBlocksCount?: number;
  placeholderHit?: boolean;
  isError?: boolean;
  errorMessage?: string;
  errorStatus?: string;
  alertLine?: string;
  unavailable?: boolean;
  fallbackUsed?: boolean;
  now?: Date;
  pricingRows?: readonly AiPricingRow[];
}

export async function recordAiUsage(input: RecordAiUsageInput): Promise<AiUsageDailyRecord> {
  const now = input.now ?? new Date();
  const dateIst = getIstDateString(now);
  const current = await loadAiUsageForDate(dateIst);

  const inTok = Math.max(0, Math.round(input.inputTokens));
  const outTok = Math.max(0, Math.round(input.outputTokens));
  const costInr = input.isError
    ? 0
    : computeEstimatedInrCost(input.model, inTok, outTok, input.pricingRows);

  const nextByModel: Record<string, AiModelUsageBucket> = {...current.byModel};
  const nextByFeature: Record<string, AiModelUsageBucket> = {...current.byFeature};

  if (!input.isError) {
    const modelBucket = nextByModel[input.model] ?? {
      calls: 0,
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostInr: 0,
    };
    nextByModel[input.model] = {
      calls: modelBucket.calls + 1,
      inputTokens: modelBucket.inputTokens + inTok,
      outputTokens: modelBucket.outputTokens + outTok,
      estimatedCostInr: Number((modelBucket.estimatedCostInr + costInr).toFixed(6)),
    };

    const featBucket = nextByFeature[input.feature] ?? {
      calls: 0,
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostInr: 0,
    };
    nextByFeature[input.feature] = {
      calls: featBucket.calls + 1,
      inputTokens: featBucket.inputTokens + inTok,
      outputTokens: featBucket.outputTokens + outTok,
      estimatedCostInr: Number((featBucket.estimatedCostInr + costInr).toFixed(6)),
    };
  }

  const uidSet = new Set(current.activeUids);
  if (input.uid && uidSet.size < 500) {
    uidSet.add(input.uid);
  }

  const prevErrors = Array.isArray(current.recentErrors) ? current.recentErrors : [];
  let nextErrors = prevErrors;
  if (input.isError) {
    const errText = (input.errorMessage || 'LLM generation failed').slice(0, 300);
    const provider: AiProviderName = input.provider ?? inferProviderFromModel(input.model);
    const statusInfo = extractAiErrorStatus(errText);
    const status = input.errorStatus || statusInfo.status;
    const alertLine =
      input.alertLine || formatModelUnavailableAlert(provider, input.model, status);
    nextErrors = [
      ...prevErrors,
      {
        feature: input.feature,
        provider,
        model: input.model,
        status,
        alertLine,
        unavailable: input.unavailable ?? statusInfo.unavailable,
        error: errText,
        fallbackUsed: Boolean(input.fallbackUsed ?? input.fellBackFromClaude),
        ...(input.uid ? {uid: input.uid} : {}),
        timestamp: now.toISOString(),
      },
    ].slice(-30);
  }

  const nextByUid: Record<string, number> = {...(current.byUid ?? {})};
  if (input.uid && !input.isError) {
    nextByUid[input.uid] = (nextByUid[input.uid] ?? 0) + 1;
  }

  const updated: AiUsageDailyRecord = {
    dateIst,
    totalCalls: current.totalCalls + (input.isError ? 0 : 1),
    inputTokens: current.inputTokens + inTok,
    outputTokens: current.outputTokens + outTok,
    estimatedCostInr: Number((current.estimatedCostInr + costInr).toFixed(6)),
    byModel: nextByModel,
    byFeature: nextByFeature,
    fallbackCount:
      current.fallbackCount + (input.fellBackFromClaude || input.fallbackUsed ? 1 : 0),
    claudeAttemptCount:
      current.claudeAttemptCount +
      (input.attemptedClaude || input.fellBackFromClaude || input.model.includes('claude') ? 1 : 0),
    safetyFlagCount: current.safetyFlagCount + Math.max(0, input.safetyFlagsCount ?? 0),
    genericBlockCount: current.genericBlockCount + Math.max(0, input.genericBlocksCount ?? 0),
    placeholderHitCount: current.placeholderHitCount + (input.placeholderHit ? 1 : 0),
    errorCount: (current.errorCount ?? 0) + (input.isError ? 1 : 0),
    recentErrors: nextErrors,
    activeUids: Array.from(uidSet),
    byUid: nextByUid,
    updatedAt: now.toISOString(),
  };

  aiUsageMemory.set(dateIst, updated);
  allUsageCache = null;

  try {
    const db = getAdminDb();
    await db.collection('aiUsage').doc(dateIst).set(updated, {merge: false});
    recordFirestoreWriteSuccess();
  } catch (err) {
    handleFirestoreWriteError('aiUsage.set', err);
  }

  return updated;
}

export async function getAiCostSummary(options?: {
  now?: Date;
  testerCount?: number;
}): Promise<AiCostSummarySnapshot> {
  const now = options?.now ?? new Date();
  const todayIst = getIstDateString(now);
  const dailyCap = getAiDailyCap();
  const records = await loadAllAiUsageRecords();

  const last7Dates = new Set<string>();
  for (let i = 0; i < 7; i++) {
    const dt = new Date(now.getTime() - i * 86_400_000);
    last7Dates.add(getIstDateString(dt));
  }

  let todayCalls = 0;
  let todayCostInr = 0;
  let last7DaysCalls = 0;
  let last7DaysCostInr = 0;
  let totalCalls = 0;
  let totalCostInr = 0;
  let fallbackCount = 0;
  let claudeAttemptCount = 0;
  let safetyFlagCount = 0;
  let genericBlockCount = 0;
  let placeholderHitCount = 0;
  let activeDaysCount = 0;

  const byModel: Record<string, AiModelUsageBucket> = {};
  const byFeature: Record<string, AiModelUsageBucket> = {};
  const distinctUids = new Set<string>();

  for (const rec of records) {
    if (rec.totalCalls > 0) activeDaysCount++;
    totalCalls += rec.totalCalls;
    totalCostInr += rec.estimatedCostInr;
    fallbackCount += rec.fallbackCount;
    claudeAttemptCount += rec.claudeAttemptCount;
    safetyFlagCount += rec.safetyFlagCount;
    genericBlockCount += rec.genericBlockCount;
    placeholderHitCount += rec.placeholderHitCount;
    for (const u of rec.activeUids) distinctUids.add(u);

    if (rec.dateIst === todayIst) {
      todayCalls += rec.totalCalls;
      todayCostInr += rec.estimatedCostInr;
    }
    if (last7Dates.has(rec.dateIst)) {
      last7DaysCalls += rec.totalCalls;
      last7DaysCostInr += rec.estimatedCostInr;
    }

    for (const [m, bucket] of Object.entries(rec.byModel)) {
      const prev = byModel[m] ?? {calls: 0, inputTokens: 0, outputTokens: 0, estimatedCostInr: 0};
      byModel[m] = {
        calls: prev.calls + bucket.calls,
        inputTokens: prev.inputTokens + bucket.inputTokens,
        outputTokens: prev.outputTokens + bucket.outputTokens,
        estimatedCostInr: Number((prev.estimatedCostInr + bucket.estimatedCostInr).toFixed(4)),
      };
    }

    for (const [f, bucket] of Object.entries(rec.byFeature)) {
      const prev = byFeature[f] ?? {
        calls: 0,
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostInr: 0,
      };
      byFeature[f] = {
        calls: prev.calls + bucket.calls,
        inputTokens: prev.inputTokens + bucket.inputTokens,
        outputTokens: prev.outputTokens + bucket.outputTokens,
        estimatedCostInr: Number((prev.estimatedCostInr + bucket.estimatedCostInr).toFixed(4)),
      };
    }
  }

  const effectiveTesters =
    options?.testerCount !== undefined && options.testerCount > 0
      ? options.testerCount
      : Math.max(1, distinctUids.size);

  const costPerTesterInr =
    totalCostInr > 0 ? Number((totalCostInr / effectiveTesters).toFixed(2)) : 0;
  const costPerActiveDayInr =
    activeDaysCount > 0 ? Number((totalCostInr / activeDaysCount).toFixed(2)) : 0;
  const fallbackRatePct =
    claudeAttemptCount > 0 ? Math.round((fallbackCount / claudeAttemptCount) * 100) : 0;

  const cfg = getAiModelConfig();
  const allErrors: AiFailureLogEntry[] = [];
  for (const rec of records) {
    if (Array.isArray(rec.recentErrors)) {
      for (const err of rec.recentErrors) {
        // Response-size / JSON parse errors are NOT model-unavailability outages
        if (err.status === 'response_truncated' || isResponseSizeOrJsonError(err.error)) {
          continue;
        }
        allErrors.push(err);
      }
    }
  }
  allErrors.sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  const buildProviderHealth = (
    provider: AiProviderName,
    role: string,
    model: string,
    fastModel: string
  ): AiHealthProviderView => {
    const providerErrors = allErrors.filter(
      (e) => (e.provider ?? inferProviderFromModel(e.model)) === provider
    );
    const latest = providerErrors[0] ?? null;
    const isRecent =
      latest !== null && now.getTime() - Date.parse(latest.timestamp) <= 24 * 60 * 60 * 1000;
    const status: 'ok' | 'degraded' | 'unavailable' =
      latest && isRecent ? (latest.unavailable ? 'unavailable' : 'degraded') : 'ok';
    return {
      provider,
      role,
      model,
      fastModel,
      status,
      lastError: latest?.error ?? null,
      lastErrorStatus: latest?.status ?? null,
      lastErrorAt: latest?.timestamp ?? null,
      lastAlertLine: latest?.alertLine ?? null,
    };
  };

  const geminiHealth = buildProviderHealth(
    'gemini',
    'Astrology & Timing Layer',
    cfg.geminiModel,
    cfg.geminiFastModel
  );
  const claudeHealth = buildProviderHealth(
    'claude',
    'Practical Advice Layer',
    cfg.claudeModel,
    cfg.claudeFastModel
  );

  const recentAlerts: AiHealthAlertView[] = allErrors.slice(0, 8).map((e) => {
    const provider = e.provider ?? inferProviderFromModel(e.model);
    const status = e.status ?? extractAiErrorStatus(e.error).status;
    return {
      provider,
      model: e.model,
      status,
      alertLine: e.alertLine ?? formatModelUnavailableAlert(provider, e.model, status),
      error: e.error,
      feature: e.feature,
      timestamp: e.timestamp,
    };
  });

  const overallHealthStatus: 'healthy' | 'degraded' | 'unavailable' =
    geminiHealth.status === 'unavailable' || claudeHealth.status === 'unavailable'
      ? 'unavailable'
      : geminiHealth.status === 'degraded' || claudeHealth.status === 'degraded'
        ? 'degraded'
        : 'healthy';

  const aiHealth: AiHealthSummaryView = {
    status: overallHealthStatus,
    lastErrorAt: allErrors[0]?.timestamp ?? null,
    recentAlerts,
    providers: {
      gemini: geminiHealth,
      claude: claudeHealth,
    },
  };

  const softCalls = getAiGlobalSoftAlertCalls();
  const softInr = getAiGlobalSoftAlertInr();
  const globalSoftAlert = todayCalls >= softCalls || todayCostInr >= softInr;
  const softAlertMessage = globalSoftAlert
    ? `Daily AI usage crossed soft alert threshold (${todayCalls} calls, ₹${todayCostInr.toFixed(2)} today). Paying users remain unblocked.`
    : null;

  return {
    dateIst: todayIst,
    dailyCap,
    todayCalls,
    remainingToday: Math.max(0, dailyCap - todayCalls),
    todayCostInr: Number(todayCostInr.toFixed(2)),
    last7DaysCalls,
    last7DaysCostInr: Number(last7DaysCostInr.toFixed(2)),
    totalCalls,
    totalCostInr: Number(totalCostInr.toFixed(2)),
    costPerTesterInr,
    costPerActiveDayInr,
    activeDaysCount,
    byModel,
    byFeature,
    fallbackCount,
    claudeAttemptCount,
    fallbackRatePct,
    safetyFlagCount,
    genericBlockCount,
    placeholderHitCount,
    globalSoftAlert,
    softAlertMessage,
    aiHealth,
  };
}

export function resetAiUsageMemoryForTest(): void {
  aiUsageMemory.clear();
  askCostDailyMemory.clear();
  avgCostCache.clear();
  avgCostInFlight.clear();
  allUsageCache = null;
  dailyUsageInFlight.clear();
  customPricingOverride = null;
}
