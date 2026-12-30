import {ThinkingLevel} from '@google/genai';

/**
 * Single source of truth for all AI provider model IDs, env overrides,
 * capability checks, thinking/token budgets, and model-unavailability alert formatting.
 *
 * GEMINI-ONLY ARCHITECTURE (Owner Decision):
 * - ALL Ask answers, follow-ups, practical steps, rooms, Clarity Packs, and daily text
 *   use fast GEMINI ONLY (primary: GEMINI_MODEL defaulting to gemini-3.5-flash;
 *   15s fallback: GEMINI_FAST_MODEL defaulting to gemini-3.1-flash-lite).
 * - Long monthly/yearly reports run in the background on GEMINI_REPORT_MODEL
 *   (defaulting to gemini-4-hydrogen) with automatic fast Flash fallback.
 * - Legacy Claude/Anthropic env vars are kept unused for config compatibility only.
 */

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash';
export const DEFAULT_GEMINI_FAST_MODEL = 'gemini-3.1-flash-lite';
export const DEFAULT_GEMINI_REPORT_MODEL = 'gemini-4-hydrogen';
export const DEFAULT_CLAUDE_MODEL = 'claude-sonnet-5-5';
export const DEFAULT_CLAUDE_FAST_MODEL = 'claude-haiku-5-5';

export type AiProviderName = 'gemini' | 'claude';

export interface AiModelConfig {
  geminiModel: string;
  geminiFastModel: string;
  geminiReportModel: string;
  claudeModel: string;
  claudeFastModel: string;
}

export function getGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

export function getGeminiFastModel(): string {
  return process.env.GEMINI_FAST_MODEL?.trim() || DEFAULT_GEMINI_FAST_MODEL;
}

export function getGeminiReportModel(): string {
  return process.env.GEMINI_REPORT_MODEL?.trim() || DEFAULT_GEMINI_REPORT_MODEL;
}

/**
 * Resolves the other fast Gemini model to use as a 15s fallback for Ask/daily/reports.
 * Guarantees fallback is distinct from primary even if GEMINI_MODEL is overridden to flash-lite.
 */
export function getGeminiFallbackModel(primaryModel?: string): string {
  const primary = (primaryModel || getGeminiModel()).trim();
  const fast = getGeminiFastModel();
  if (fast !== primary) return fast;
  return DEFAULT_GEMINI_MODEL !== primary ? DEFAULT_GEMINI_MODEL : DEFAULT_GEMINI_FAST_MODEL;
}

export function getClaudeModel(): string {
  return (
    process.env.CLAUDE_MODEL?.trim() ||
    process.env.ANTHROPIC_PLAN_MODEL?.trim() ||
    DEFAULT_CLAUDE_MODEL
  );
}

export function getClaudeFastModel(): string {
  return process.env.CLAUDE_FAST_MODEL?.trim() || DEFAULT_CLAUDE_FAST_MODEL;
}

export function getAiModelConfig(): AiModelConfig {
  return {
    geminiModel: getGeminiModel(),
    geminiFastModel: getGeminiFastModel(),
    geminiReportModel: getGeminiReportModel(),
    claudeModel: getClaudeModel(),
    claudeFastModel: getClaudeFastModel(),
  };
}

export function getGeminiClientOptions(apiKey: string): {
  apiKey: string;
  httpOptions: {headers: Record<string, string>};
} {
  return {
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  };
}

/**
 * Gemini 4 family models reject deprecated sampling parameters like `temperature`, `topP`, `topK`.
 */
export function supportsGeminiTemperature(model: string): boolean {
  const m = model.trim().toLowerCase();
  return !/^gemini-4-(hydrogen|neon|argon|carbon)$/.test(m);
}

/**
 * Builds a safe `@google/genai` `config` object tuned for low latency:
 * - For Gemini 4 thinking models: uses `ThinkingLevel.LOW` (lowest valid level on Gemini 4;
 *   never `thinkingBudget` or `MINIMAL`), omits deprecated sampling params (`temperature`, `topP`, `topK`),
 *   and caps `maxOutputTokens` tightly to the requested answer format.
 * - For Gemini 3 models (including Flash-Lite): uses `ThinkingLevel.MINIMAL` on Flash-Lite and
 *   `ThinkingLevel.LOW` otherwise, with compact `maxOutputTokens`.
 * - For Gemini 2.5 thinking models (if set via env override): sets `thinkingBudget: 256`.
 */
export function buildGeminiGenerationConfig(
  model: string,
  options: {
    systemInstruction?: string;
    responseMimeType?: string;
    responseSchema?: Record<string, unknown>;
    maxOutputTokens?: number;
    strictMaxOutputTokens?: boolean;
  } = {}
): Record<string, unknown> {
  const m = model.trim().toLowerCase();
  const requestedMax = options.maxOutputTokens ?? 1024;
  const config: Record<string, unknown> = {};

  if (options.systemInstruction) {
    config.systemInstruction = options.systemInstruction;
  }
  if (options.responseMimeType) {
    config.responseMimeType = options.responseMimeType;
  }
  if (options.responseSchema) {
    config.responseSchema = options.responseSchema;
  }

  if (options.strictMaxOutputTokens) {
    if (/^gemini-4-(hydrogen|neon|argon|carbon)/.test(m)) {
      config.thinkingConfig = {thinkingLevel: ThinkingLevel.LOW};
    } else if (/^gemini-3/.test(m)) {
      config.thinkingConfig = {
        thinkingLevel: m.includes('flash-lite') ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
      };
    }
    config.maxOutputTokens = Math.max(64, requestedMax);
    return config;
  }

  const isCompactCall = requestedMax <= 256;

  if (/^gemini-4-(hydrogen|neon|argon|carbon)/.test(m)) {
    config.thinkingConfig = {thinkingLevel: ThinkingLevel.LOW};
    // Compact probes/classifiers stay small (512); full structured answers allow ThinkingLevel.LOW + full JSON without mid-string truncation.
    config.maxOutputTokens = isCompactCall
      ? Math.max(requestedMax + 384, 512)
      : Math.min(Math.max(requestedMax + 800, 1800), 2600);
  } else if (/^gemini-3/.test(m)) {
    config.thinkingConfig = {
      thinkingLevel: m.includes('flash-lite') ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
    };
    // Keep compact probes small, and give elaborate Ask/daily answers generous headroom so fast models stay thorough.
    config.maxOutputTokens = isCompactCall
      ? Math.max(requestedMax + 128, 384)
      : Math.min(Math.max(requestedMax + 512, 1800), 2600);
  } else if (/^gemini-2\.5/.test(m)) {
    config.thinkingConfig = {thinkingBudget: 256};
    config.maxOutputTokens = Math.min(Math.max(requestedMax + 384, 1024), 2048);
  } else {
    config.maxOutputTokens = Math.max(requestedMax, 512);
  }

  return config;
}

/**
 * Extracts visible text from a `@google/genai` GenerateContentResponse.
 * Falls back to joining non-thought candidate text parts if `.text` is empty,
 * and throws a descriptive error if no visible text was produced (so callers retry fast model).
 */
export function extractGeminiResponseText(
  response: unknown,
  model: string,
  contextLabel = 'Gemini'
): string {
  const res = response as {
    text?: string;
    candidates?: {
      finishReason?: string;
      content?: {parts?: {text?: string; thought?: boolean}[]};
    }[];
    usageMetadata?: {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
      thoughtsTokenCount?: number;
    };
  };

  let rawText = typeof res?.text === 'string' ? res.text.trim() : '';
  if (!rawText && Array.isArray(res?.candidates)) {
    const parts = res.candidates[0]?.content?.parts ?? [];
    rawText = parts
      .filter((p) => !p?.thought && typeof p?.text === 'string')
      .map((p) => p.text ?? '')
      .join('')
      .trim();
  }

  if (!rawText) {
    const finishReason = res?.candidates?.[0]?.finishReason ?? 'unknown';
    const thoughtsTokens = res?.usageMetadata?.thoughtsTokenCount;
    const detail =
      typeof thoughtsTokens === 'number'
        ? ` (finishReason=${finishReason}, thoughtsTokens=${thoughtsTokens})`
        : ` (finishReason=${finishReason})`;
    throw new Error(`${contextLabel} (${model}) returned empty text${detail}.`);
  }

  return rawText;
}

export function inferProviderFromModel(model: string): AiProviderName {
  const m = model.trim().toLowerCase();
  return m.includes('claude') || m.includes('anthropic') ? 'claude' : 'gemini';
}

export interface AiErrorStatusInfo {
  status: string;
  unavailable: boolean;
  isResponseSizeError?: boolean;
  rawMessage: string;
}

/**
 * Detects response-size / JSON truncation errors (e.g. max_tokens cutoff or malformed JSON).
 * These are NOT model-unavailability errors and must not trigger the AI health banner.
 */
export function isResponseSizeOrJsonError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('max_tokens') ||
    lower.includes('unterminated string') ||
    lower.includes('unexpected end of json') ||
    lower.includes('in json at position') ||
    lower.includes('expected property name') ||
    lower.includes('json.parse') ||
    lower.includes('response_truncated') ||
    lower.includes('truncated json')
  );
}

/**
 * Extracts HTTP/error status code and detects model-unavailable conditions
 * (404/retired/not_found, 402/credits depleted, 400 deprecated/invalid param,
 * 401/403 auth, 429/503/529 capacity).
 */
export function extractAiErrorStatus(err: unknown): AiErrorStatusInfo {
  const rawMessage =
    err instanceof Error ? err.message : typeof err === 'string' ? err : String(err ?? 'unknown');
  const lower = rawMessage.toLowerCase();

  if (isResponseSizeOrJsonError(rawMessage)) {
    return {
      status: 'response_truncated',
      unavailable: false,
      isResponseSizeError: true,
      rawMessage,
    };
  }

  const httpMatch =
    rawMessage.match(/\bHTTP\s+(\d{3})\b/i) ??
    rawMessage.match(/\b(400|401|402|403|404|429|500|502|503|504|529)\b/);
  const numericStatus = httpMatch?.[1] ?? null;

  if (
    numericStatus === '404' ||
    lower.includes('not_found') ||
    lower.includes('not found') ||
    lower.includes('was retired') ||
    lower.includes('retired on')
  ) {
    return {status: '404', unavailable: true, rawMessage};
  }

  if (
    numericStatus === '402' ||
    lower.includes('prepayment credits') ||
    lower.includes('credits are depleted') ||
    lower.includes('payment required') ||
    lower.includes('credit balance')
  ) {
    return {status: '402', unavailable: true, rawMessage};
  }

  if (numericStatus === '400') {
    return {status: '400', unavailable: true, rawMessage};
  }

  if (numericStatus === '401' || numericStatus === '403' || lower.includes('permission_denied')) {
    return {status: numericStatus ?? '403', unavailable: true, rawMessage};
  }

  if (
    numericStatus === '429' ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate_limit')
  ) {
    return {status: '429', unavailable: true, rawMessage};
  }

  if (numericStatus === '529' || lower.includes('overloaded')) {
    return {status: numericStatus ?? '529', unavailable: true, rawMessage};
  }

  if (numericStatus && Number(numericStatus) >= 500) {
    return {status: numericStatus, unavailable: true, rawMessage};
  }

  if (lower.includes('not configured') || lower.includes('missing api key')) {
    return {status: 'missing_key', unavailable: true, rawMessage};
  }

  if (
    lower.includes('empty text') ||
    lower.includes('empty response') ||
    lower.includes('empty daily note') ||
    lower.includes('empty ask')
  ) {
    return {status: 'empty_response', unavailable: true, rawMessage};
  }

  return {
    status: numericStatus ?? 'error',
    unavailable: false,
    rawMessage,
  };
}

export function formatModelUnavailableAlert(
  provider: AiProviderName,
  model: string,
  status: string
): string {
  return `AI model unavailable: ${provider} ${model} ${status}`;
}

export function logAiModelUnavailableAlert(
  provider: AiProviderName,
  model: string,
  err: unknown
): {
  alertLine: string;
  status: string;
  unavailable: boolean;
  isResponseSizeError: boolean;
  rawMessage: string;
} {
  const info = extractAiErrorStatus(err);
  if (info.isResponseSizeError) {
    const warnLine = `AI response truncated/JSON parse error: ${provider} ${model} (${info.rawMessage.slice(0, 180)})`;
    console.warn(warnLine);
    return {
      alertLine: warnLine,
      status: info.status,
      unavailable: false,
      isResponseSizeError: true,
      rawMessage: info.rawMessage,
    };
  }
  const alertLine = formatModelUnavailableAlert(provider, model, info.status);
  if (info.unavailable) {
    console.error(alertLine);
  } else {
    console.warn(`${alertLine} (${info.rawMessage.slice(0, 180)})`);
  }
  return {
    alertLine,
    status: info.status,
    unavailable: info.unavailable,
    isResponseSizeError: false,
    rawMessage: info.rawMessage,
  };
}
