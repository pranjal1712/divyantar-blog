import {GoogleGenAI} from '@google/genai';
import {
  type AiProviderName,
  buildGeminiGenerationConfig,
  extractGeminiResponseText,
  getAiModelConfig,
} from './config.ts';

export interface AiSelfTestItemResult {
  provider: AiProviderName;
  model: string;
  role: 'primary' | 'fast' | 'reports-only';
  status: 'ok' | 'failed' | 'reports-only';
  ok: boolean;
  latencyMs: number;
  error: string | null;
}

export interface AiSelfTestSnapshot {
  ranAt: string | null;
  allOk: boolean;
  results: AiSelfTestItemResult[];
}

export type SelfTestProviderProbe = (
  provider: AiProviderName,
  model: string,
  timeoutMs?: number
) => Promise<{text: string}>;

let lastSnapshot: AiSelfTestSnapshot = {
  ranAt: null,
  allOk: false,
  results: [],
};
let lastRanAtMs = 0;
let inFlightSelfTest: Promise<AiSelfTestSnapshot> | null = null;

export const SELF_TEST_CACHE_TTL_MS = 10 * 60_000;

export function getLastAiSelfTestSnapshot(): AiSelfTestSnapshot {
  return lastSnapshot;
}

export function isAiSelfTestFresh(
  nowMs = Date.now(),
  ttlMs = SELF_TEST_CACHE_TTL_MS
): boolean {
  return lastRanAtMs > 0 && nowMs - lastRanAtMs < ttlMs;
}

export function resetAiSelfTestSnapshotForTest(): void {
  lastSnapshot = {
    ranAt: null,
    allOk: false,
    results: [],
  };
  lastRanAtMs = 0;
  inFlightSelfTest = null;
}

const TINY_SELF_TEST_PROMPT = 'Reply with JSON {"ok":true} and nothing else.';
export const SELF_TEST_PRIMARY_TIMEOUT_MS = 10_000;

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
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

async function defaultProbeModel(
  _provider: AiProviderName,
  model: string,
  timeoutMs = SELF_TEST_PRIMARY_TIMEOUT_MS
): Promise<{text: string}> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured');
  }
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  const response = await withTimeout(
    ai.models.generateContent({
      model,
      contents: TINY_SELF_TEST_PROMPT,
      config: buildGeminiGenerationConfig(model, {
        responseMimeType: 'application/json',
        maxOutputTokens: 64,
      }),
    }),
    timeoutMs,
    `Gemini self-test (${model})`
  );
  const text = extractGeminiResponseText(response, model, 'Gemini self-test');
  return {text};
}

/**
 * Runs a lightweight Gemini-only startup self-test:
 * - Probes primary + fast fallback models with a 10s timeout.
 * - Probes the background reports-only model (GEMINI_REPORT_MODEL) separately as role="reports-only";
 *   if it times out or fails, it is reported as status="reports-only" and NEVER marks allOk false.
 * - Claude is intentionally NOT probed (Gemini-only policy).
 */
export async function runAiStartupSelfTest(options?: {
  probe?: SelfTestProviderProbe;
}): Promise<AiSelfTestSnapshot> {
  const cfg = getAiModelConfig();
  const targets: {
    provider: AiProviderName;
    model: string;
    role: 'primary' | 'fast' | 'reports-only';
    timeoutMs: number;
  }[] = [
    {
      provider: 'gemini',
      model: cfg.geminiModel,
      role: 'primary',
      timeoutMs: SELF_TEST_PRIMARY_TIMEOUT_MS,
    },
  ];
  if (cfg.geminiFastModel !== cfg.geminiModel) {
    targets.push({
      provider: 'gemini',
      model: cfg.geminiFastModel,
      role: 'fast',
      timeoutMs: SELF_TEST_PRIMARY_TIMEOUT_MS,
    });
  }
  if (
    cfg.geminiReportModel &&
    cfg.geminiReportModel !== cfg.geminiModel &&
    cfg.geminiReportModel !== cfg.geminiFastModel
  ) {
    targets.push({
      provider: 'gemini',
      model: cfg.geminiReportModel,
      role: 'reports-only',
      timeoutMs: SELF_TEST_PRIMARY_TIMEOUT_MS,
    });
  }

  const probe = options?.probe ?? defaultProbeModel;

  const results = await Promise.all(
    targets.map(async (target): Promise<AiSelfTestItemResult> => {
      const start = Date.now();
      try {
        const res = await probe(target.provider, target.model, target.timeoutMs);
        const text = (res?.text ?? '').trim();
        if (!text) {
          throw new Error('empty text');
        }
        const latencyMs = Date.now() - start;
        console.log(`AI self-test ok: ${target.provider} ${target.model}`);
        return {
          provider: target.provider,
          model: target.model,
          role: target.role,
          status: target.role === 'reports-only' ? 'reports-only' : 'ok',
          ok: true,
          latencyMs,
          error: null,
        };
      } catch (err) {
        const latencyMs = Date.now() - start;
        const reason =
          err instanceof Error ? err.message : typeof err === 'string' ? err : String(err);
        if (target.role === 'reports-only') {
          console.warn(
            `AI self-test reports-only: ${target.provider} ${target.model} (${reason.slice(0, 180)})`
          );
          return {
            provider: target.provider,
            model: target.model,
            role: 'reports-only',
            status: 'reports-only',
            ok: false,
            latencyMs,
            error: reason.slice(0, 240),
          };
        }
        console.error(
          `AI self-test failed: ${target.provider} ${target.model} (${reason.slice(0, 180)})`
        );
        return {
          provider: target.provider,
          model: target.model,
          role: target.role,
          status: 'failed',
          ok: false,
          latencyMs,
          error: reason.slice(0, 240),
        };
      }
    })
  );

  const requiredResults = results.filter((r) => r.role !== 'reports-only');
  const snapshot: AiSelfTestSnapshot = {
    ranAt: new Date().toISOString(),
    allOk: requiredResults.length > 0 && requiredResults.every((r) => r.ok),
    results,
  };
  lastSnapshot = snapshot;
  lastRanAtMs = Date.now();
  return snapshot;
}

/**
 * Runs the Gemini self-test lazily inside an active request and caches the result
 * for 10 minutes (SELF_TEST_CACHE_TTL_MS). Concurrent callers share the in-flight probe.
 */
export async function ensureAiSelfTestLazy(options?: {
  force?: boolean;
  probe?: SelfTestProviderProbe;
  ttlMs?: number;
  nowMs?: number;
}): Promise<AiSelfTestSnapshot> {
  const nowMs = options?.nowMs ?? Date.now();
  const ttlMs = options?.ttlMs ?? SELF_TEST_CACHE_TTL_MS;
  if (!options?.force && isAiSelfTestFresh(nowMs, ttlMs)) {
    return lastSnapshot;
  }
  if (inFlightSelfTest && !options?.probe) {
    return inFlightSelfTest;
  }
  const runPromise = runAiStartupSelfTest({probe: options?.probe}).finally(() => {
    if (inFlightSelfTest === runPromise) {
      inFlightSelfTest = null;
    }
  });
  if (!options?.probe) {
    inFlightSelfTest = runPromise;
  }
  return runPromise;
}

/**
 * Non-blocking lazy trigger used by the first real API request when cached self-test is stale.
 */
export function triggerAiSelfTestInBackgroundIfStale(options?: {
  probe?: SelfTestProviderProbe;
  ttlMs?: number;
}): boolean {
  if (!options?.probe && !process.env.GEMINI_API_KEY?.trim()) {
    return false;
  }
  if (isAiSelfTestFresh(Date.now(), options?.ttlMs ?? SELF_TEST_CACHE_TTL_MS)) {
    return false;
  }
  if (inFlightSelfTest) {
    return false;
  }
  void ensureAiSelfTestLazy(options).catch((err) => {
    console.error(
      'AI lazy self-test runner error:',
      err instanceof Error ? err.message : String(err)
    );
  });
  return true;
}
