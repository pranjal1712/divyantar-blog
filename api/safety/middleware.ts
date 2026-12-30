import crypto from 'node:crypto';
import type {NextFunction, Request, Response, Router} from 'express';
import type {LanguageCode} from '../../src/types/divtara.ts';
import {getAdminDb, verifyBearerToken} from '../firebaseAdmin.ts';
import {normalizeLanguage} from '../guidance/language.ts';
import {
  classifySafetyInput,
  logSafetyEvent,
  runDeterministicSafetyCheck,
  type SafetyResponsePayload,
} from './classifier.ts';
import {buildRedirectAnswerTrace} from '../ask/traceBuilder.ts';

/**
 * Operational / auth / admin routes that do NOT accept end-user narrative free text.
 * Every other POST / PUT / PATCH route under /api passes through the global safety gate
 * BEFORE auth-tier checks, quota, paywall, cache, and any LLM call.
 */
const SAFETY_GATE_EXEMPT_PREFIXES: readonly string[] = [
  '/auth/',
  '/admin/',
  '/console/',
  '/jobs/',
  '/places/',
  '/chart/',
  '/payments/',
  '/pricing/',
  '/push/',
  '/analytics/',
  '/dev/',
];

/**
 * Canonical registry of all user free-text endpoints that MUST pass through the global safety gate.
 * Verified by automated route-enumeration tests.
 */
export const USER_FREE_TEXT_ROUTES: readonly {method: 'POST' | 'PATCH' | 'PUT'; path: string}[] = [
  {method: 'POST', path: '/ask/question'},
  {method: 'POST', path: '/ask'},
  {method: 'POST', path: '/ask/:askId/rate'},
  {method: 'POST', path: '/moments'},
  {method: 'POST', path: '/moments/:id/outcome'},
  {method: 'POST', path: '/onboarding/intake'},
  {method: 'POST', path: '/onboarding/multi-intake'},
  {method: 'POST', path: '/onboarding/profile'},
  {method: 'POST', path: '/calls/request'},
  {method: 'POST', path: '/disha/ratings'},
  {method: 'POST', path: '/disha/focus'},
  {method: 'POST', path: '/disha/checkin'},
  {method: 'POST', path: '/disha/track-record'},
  {method: 'PATCH', path: '/disha/personal-context'},
  {method: 'POST', path: '/compass/ratings'},
  {method: 'POST', path: '/compass/focus'},
  {method: 'POST', path: '/compass/checkin'},
  {method: 'POST', path: '/compass/track-record'},
  {method: 'PATCH', path: '/compass/personal-context'},
  {method: 'POST', path: '/daily-note/rate'},
  {method: 'POST', path: '/feedback'},
  {method: 'POST', path: '/report-feedback'},
  {method: 'POST', path: '/surveys'},
  {method: 'POST', path: '/summary/generate'},
  {method: 'POST', path: '/packs/generate'},
  {method: 'POST', path: '/rooms/brain-dump'},
  {method: 'PATCH', path: '/rooms/open-loops/:loopId'},
  {method: 'POST', path: '/rooms/daily-move'},
  {method: 'POST', path: '/rooms/daily-move/:moveId/outcome'},
  {method: 'POST', path: '/rooms/money/runway'},
  {method: 'POST', path: '/rooms/money/decision-check'},
  {method: 'POST', path: '/rooms/decisions'},
  {method: 'POST', path: '/rooms/decisions/:decisionId/checkin'},
  {method: 'POST', path: '/rooms/career/day-ranker'},
  {method: 'POST', path: '/rooms/career/lock-date'},
  {method: 'POST', path: '/rooms/career/offer-compare'},
  {method: 'POST', path: '/rooms/career/pipeline'},
  {method: 'PATCH', path: '/rooms/career/pipeline/:itemId'},
  {method: 'POST', path: '/rooms/measure'},
];

const NON_TEXT_KEYS = new Set([
  'uid',
  'id',
  'packId',
  'momentId',
  'askId',
  'noteId',
  'windowId',
  'weekId',
  'actionId',
  'dateIst',
  'birthDate',
  'birthTime',
  'dob',
  'lat',
  'lng',
  'timezone',
  'language',
  'token',
  'phone',
  'userPhone',
  'code',
  'pillar',
  'toPillar',
  'secondaryPillar',
  'primaryFocus',
  'secondaryFocus',
  'activeHomeTab',
  'situation',
  'timeConfidence',
  'rating',
  'outcome',
  'mood',
  'source',
  'inputSource',
  'triggerReason',
  'eventType',
  'eventTime',
  'asOfDate',
  'utcOffsetMinutes',
  'tz',
  'chartInput',
  'area',
  'key',
  'loopId',
  'moveId',
  'decisionId',
  'itemId',
  'action',
  'decisionType',
  'decideByDate',
  'dateIso',
  'candidateDates',
  'stage',
  'feeling',
  'toolKey',
  'badge',
  'verdictChip',
  'linkedLoopId',
  'slotLabel',
  'chipKey',
  'dueDate',
]);

export function isRouteExemptFromSafetyGate(method: string, path: string): boolean {
  const upper = method.toUpperCase();
  if (upper !== 'POST' && upper !== 'PUT' && upper !== 'PATCH') {
    return true;
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return SAFETY_GATE_EXEMPT_PREFIXES.some((prefix) => normalizedPath.startsWith(prefix));
}

export function extractFreeTextFromBody(body: unknown, depth = 0): string[] {
  if (depth > 4 || body === null || body === undefined) return [];
  if (typeof body === 'string') {
    const trimmed = body.trim();
    return trimmed.length >= 2 ? [trimmed] : [];
  }
  if (Array.isArray(body)) {
    const out: string[] = [];
    for (const item of body.slice(0, 20)) {
      out.push(...extractFreeTextFromBody(item, depth + 1));
    }
    return out;
  }
  if (typeof body === 'object') {
    const out: string[] = [];
    for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
      if (NON_TEXT_KEYS.has(key)) continue;
      out.push(...extractFreeTextFromBody(value, depth + 1));
    }
    return out;
  }
  return [];
}

export function buildSafetyHttpPayload(
  reqPath: string,
  safety: SafetyResponsePayload,
  originalQuestion?: string
): Record<string, unknown> {
  const nowIso = new Date().toISOString();
  const base: Record<string, unknown> = {
    ok: true,
    safetyIntercepted: true,
    safetyKind: safety.kind,
    safetyResponse: safety,
    countedAgainstQuota: false,
    quotaExceeded: false,
    capReached: false,
    paywallSoftTrigger: false,
    paywallPlacement: null,
  };

  if (reqPath === '/ask/question' || reqPath === '/ask') {
    const askId = `ask_safety_${Date.now().toString(36)}`;
    const fullText = [
      safety.message,
      ...safety.rightNowSteps,
      ...safety.helplines.map((h) => `${h.name}: ${h.number} (${h.note})`),
    ].join('\n');

    return {
      ...base,
      // Legacy /api/ask shape
      q: originalQuestion || '',
      short: safety.message,
      why: [],
      steps: [],
      timing: '',
      // Canonical /api/ask/question shape (ZERO timing, ZERO Medium badge, ZERO ratings, ZERO upsell)
      ask: {
        id: askId,
        uid: 'safety',
        dateIst: nowIso.slice(0, 10),
        situation: 'stuck',
        pillar: 'moksha',
        topic: 'other',
        question: originalQuestion || '',
        normalizedQuestion: (originalQuestion || '').toLowerCase(),
        language: safety.language,
        answer: {
          empathyLine: safety.message,
          timingAnswer: '',
          onePracticalStep: '',
          basedOnLine: '',
          whatIsHappening: safety.message,
          oneThingToDo: '',
          whatToWatch: '',
          factIds: [],
          safetyIntercepted: true,
          safetyKind: safety.kind,
          safetyResponse: safety,
          astroWindow: null,
        },
        answerText: fullText,
        safetyIntercepted: true,
        safetyKind: safety.kind,
        safetyResponse: safety,
        countedAgainstQuota: false,
        usedFallback: false,
        model: `safety:${safety.source}`,
        createdAt: nowIso,
      },
      quota: {
        usedToday: 0,
        remainingToday: 3,
        dailyLimit: 3,
        countedAgainstQuota: false,
      },
    };
  }

  if (reqPath === '/moments' || reqPath.startsWith('/moments/')) {
    return {
      ...base,
      moment: null,
    };
  }

  if (reqPath === '/rooms/brain-dump' || reqPath.startsWith('/rooms/')) {
    return {
      ...base,
      loops: [],
      piles: {
        decide_this_week: [],
        wait_for_date: [],
        needs_person: [],
        not_in_hands: [],
      },
      verdict: null,
      ranked: [],
    };
  }

  return base;
}

/**
 * Single server-side safety middleware mounted at the very top of createApiRouter().
 * Runs BEFORE auth-tier checks, quota, paywall, cache, and any LLM call.
 */
export function globalSafetyGateMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (isRouteExemptFromSafetyGate(req.method, req.path)) {
    next();
    return;
  }

  const body = req.body;
  const texts = extractFreeTextFromBody(body);
  if (texts.length === 0) {
    next();
    return;
  }

  const combined = texts.join(' \n ');
  const preferredLang: LanguageCode | undefined =
    body && typeof body === 'object' && typeof (body as Record<string, unknown>).language === 'string'
      ? normalizeLanguage((body as Record<string, unknown>).language)
      : undefined;

  const originalQuestion =
    body && typeof body === 'object' && typeof (body as Record<string, unknown>).question === 'string'
      ? String((body as Record<string, unknown>).question)
      : texts[0];

  const persistSafetyRedirectAsk = async (
    kind: SafetyResponsePayload['kind'],
    safetyResponse: SafetyResponsePayload
  ): Promise<void> => {
    const cleanPath = req.path.split('?')[0];
    if (
      cleanPath !== '/ask' &&
      cleanPath !== '/ask/question' &&
      cleanPath !== '/ask/question/stream'
    ) {
      return;
    }
    try {
      const decoded = await verifyBearerToken(req.headers.authorization).catch(() => null);
      const bodyRec =
        body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
      const uid =
        decoded?.uid ||
        (typeof bodyRec.uid === 'string' && bodyRec.uid.trim() ? bodyRec.uid.trim() : 'anonymous');
      const nowIso = new Date().toISOString();
      const dateIst = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());
      const id = `ask_safety_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
      await getAdminDb()
        .collection('asks')
        .doc(id)
        .set({
          id,
          uid,
          dateIst,
          question: originalQuestion.trim().slice(0, 1000),
          normalizedQuestion: originalQuestion.trim().toLowerCase().slice(0, 1000),
          topic: 'off_topic',
          offTopic: true,
          offTopicReason: kind === 'crisis_self_harm' ? 'death_or_harm' : 'medical_diagnosis',
          countedAgainstQuota: false,
          redirectMessage: safetyResponse.message,
          answer: null,
          factIds: [],
          language: safetyResponse.language,
          source: 'redirect',
          writerModel: `safety_middleware_${kind}`,
          safetyIntercepted: true,
          safetyRedirect: true,
          safetyKind: kind,
          safetyResponse,
          forProfileId:
            typeof bodyRec.forProfileId === 'string' && bodyRec.forProfileId.trim()
              ? bodyRec.forProfileId.trim()
              : 'self',
          forProfileName:
            typeof bodyRec.forProfileName === 'string' && bodyRec.forProfileName.trim()
              ? bodyRec.forProfileName.trim()
              : 'You',
          latencyMs: 0,
          costUsd: 0,
          answerTrace: buildRedirectAnswerTrace({
            forProfileId:
              typeof bodyRec.forProfileId === 'string' && bodyRec.forProfileId.trim()
                ? bodyRec.forProfileId.trim()
                : 'self',
            relation: 'self',
            offTopic: true,
            offTopicReason: kind === 'crisis_self_harm' ? 'death_or_harm' : 'medical_diagnosis',
            safetyIntercepted: true,
            safetyRedirect: true,
            safetyKind: kind,
            redirectReason: `Global safety gate (${kind})`,
            model: `safety_middleware_${kind}`,
            totalLatencyMs: 0,
            recordedAt: nowIso,
          }),
          createdAt: nowIso,
        });
    } catch {
      // Non-fatal: never block safety response delivery
    }
  };

  classifySafetyInput(combined, preferredLang)
    .then((result) => {
      if (result.intercepted && result.response && result.kind) {
        void logSafetyEvent(result.kind);
        void persistSafetyRedirectAsk(result.kind, result.response);
        res.status(200).json(buildSafetyHttpPayload(req.path, result.response, originalQuestion));
        return;
      }
      next();
    })
    .catch((err) => {
      const deterministic = runDeterministicSafetyCheck(combined, preferredLang);
      if (deterministic.intercepted && deterministic.response && deterministic.kind) {
        void logSafetyEvent(deterministic.kind);
        void persistSafetyRedirectAsk(deterministic.kind, deterministic.response);
        res.status(200).json(buildSafetyHttpPayload(req.path, deterministic.response, originalQuestion));
        return;
      }
      const msg = err instanceof Error ? err.message : String(err ?? 'unknown');
      console.warn(
        `[safety] Safety middleware classifier error (${msg.slice(0, 160)}) — deterministic check passed, continuing.`
      );
      next();
    });
}

/**
 * Enumerates all mounted POST/PUT/PATCH routes on an Express Router (recursively)
 * for automated route-coverage verification tests.
 */
export function enumerateRouterMutationRoutes(
  router: Router,
  prefix = ''
): Array<{method: string; path: string}> {
  const routes: Array<{method: string; path: string}> = [];
  const stack = (router as unknown as {stack?: Array<Record<string, unknown>>}).stack ?? [];

  for (const layer of stack) {
    if (layer.route && typeof layer.route === 'object') {
      const route = layer.route as {path?: string; methods?: Record<string, boolean>};
      const routePath = typeof route.path === 'string' ? route.path : '';
      const fullPath = `${prefix}${routePath}`.replace(/\/+/g, '/');
      const methods = route.methods ?? {};
      for (const [m, enabled] of Object.entries(methods)) {
        if (!enabled) continue;
        const upper = m.toUpperCase();
        if (upper === 'POST' || upper === 'PUT' || upper === 'PATCH') {
          routes.push({method: upper, path: fullPath});
        }
      }
    } else if (layer.name === 'router' && layer.handle) {
      let subPrefix = prefix;
      const regexp = layer.regexp as RegExp | undefined;
      if (regexp) {
        const src = regexp.source;
        const match = /^\\\/([a-z0-9_-]+)\\\//i.exec(src);
        if (match) {
          subPrefix = `${prefix}/${match[1]}`;
        }
      }
      routes.push(...enumerateRouterMutationRoutes(layer.handle as Router, subPrefix));
    }
  }
  return routes;
}
