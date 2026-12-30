import {Router} from 'express';
import {BRAND_NAME} from '../config/brand.ts';
import type {ContentBundle} from '../src/types/content.ts';
import type {
  AskAnswer,
  ContextQuestion,
  DailyNotePayload,
  HomeApiResponse,
  IntakeQuestionClient,
  OnboardingApiResponse,
  PayItemKey,
  PlanApiResponse,
  ReportKey,
  SituationKey,
} from '../src/types/divtara.ts';
import {selectAskBankChips} from './ask/askBankSelector.ts';
import {createChartRouter} from './chart/routes.ts';
import {createContentRouter} from './content/routes.ts';
import {getIstDateString} from './daily/ist.ts';
import {normalizeLanguage} from './guidance/language.ts';
import {
  drawSeededTarotCards,
  evaluateRatingsForRange,
  getActiveSituations,
  getContentBundle,
  getContextLabelsAndChips,
  getContextQuestionsForSituation,
  getFitLineForSituationStatus,
  getIntakeQuestionsForSituation,
  getPlaybookForSituationStage,
  getSituationRow,
  pickDailyNoteForDate,
} from './content/store.ts';
import {
  PAYMENT_ITEMS,
  SAMPLE_PROFILE,
  SITUATIONS,
  buildBirthChartResponse,
  buildEngineResponse,
  buildGuideResponse,
  buildReportResponse,
  buildRetreatResponse,
  buildServicesResponse,
  normalizeRange,
  normalizeSituation,
} from './mockData.ts';
import {AiDailyCapError} from './ai/costControl.ts';
import {triggerAiSelfTestInBackgroundIfStale} from './ai/selfTest.ts';
import {createAskRouter} from './ask/routes.ts';
import {createAuthAndHealthRouter} from './auth/routes.ts';
import {createCallsRouter} from './calls/routes.ts';
import {createCompassRouter} from './compass/routes.ts';
import {createConsoleRouter} from './console/routes.ts';
import {createDailyRouter} from './daily/routes.ts';
import {createMomentsRouter} from './moments/routes.ts';
import {createOnboardingRouter} from './onboarding/routes.ts';
import {createOrdersRouter} from './orders/routes.ts';
import {createPacksRouter} from './packs/routes.ts';
import {createPlacesSearchHandler} from './places.ts';
import {createPricingRouter} from './pricing/routes.ts';
import {createPushRouter} from './push/routes.ts';
import {mapSituationToPillar} from './compass/pillars.ts';
import {resolveFutureSlotForFocus} from './timing/futureIst.ts';
import {
  FirestorePersistenceError,
  isTransientFirestoreError,
  runWithRequestHost,
} from './storageHealth.ts';
import {createSummaryRouter} from './summary/routes.ts';
import {createSurveysRouter} from './surveys/routes.ts';
import {createWhatsappRouter} from './whatsapp/routes.ts';
import {createRoomsRouter} from './rooms/routes.ts';
import {createBillingRouter} from './billing/routes.ts';
import {createFamilyRouter} from './family/routes.ts';
import {createReportsRouter} from './reports/routes.ts';
import {createRulesRouter} from './rules/routes.ts';
import {globalSafetyGateMiddleware} from './safety/middleware.ts';
import {createRateLimitMiddleware} from './middleware/rateLimit.ts';
import {
  createErrorReportingRouter,
  expressErrorReportingMiddleware,
} from './observability/errorReporting.ts';

const VALID_REPORTS = new Set<ReportKey>(['year', 'match', 'timing']);
const VALID_PAY_ITEMS = new Set<PayItemKey>(Object.keys(PAYMENT_ITEMS) as PayItemKey[]);

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, maxLen);
}

function parseMood(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const n = Number.parseInt(String(raw), 10);
  return n === 0 || n === 1 || n === 2 ? n : null;
}

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatShortDate(isoDate: string): string {
  const dt = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return 'Today';
  return dt.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

function normalizeContextFromBundle(
  bundle: ContentBundle,
  sit: SituationKey,
  rawCtx: unknown
): number[] {
  const questions = getContextQuestionsForSituation(bundle, sit);
  const defaults = questions.map((q) => q.default_option ?? 0);
  let parsed = defaults.slice();

  if (typeof rawCtx === 'string' && rawCtx.length > 0) {
    const parts = rawCtx.split(',').map((v) => Number.parseInt(v, 10));
    if (parts.length === questions.length && parts.every((n) => Number.isFinite(n))) {
      parsed = parts;
    }
  } else if (Array.isArray(rawCtx) && rawCtx.length === questions.length) {
    const parts = rawCtx.map((v) => Number(v));
    if (parts.every((n) => Number.isInteger(n))) {
      parsed = parts;
    }
  }

  return questions.map((q, idx) => {
    const max = Math.max(0, q.options.length - 1);
    const val = parsed[idx] ?? defaults[idx] ?? 0;
    return Math.max(0, Math.min(max, val));
  });
}

function parseRatingConditions(query: Record<string, unknown>): string[] {
  const conditions: string[] = [];
  const tara = sanitizeText(query.taraQuality, 20).toLowerCase();
  if (tara === 'supportive') conditions.push('tara_supportive');
  if (tara === 'cautious') conditions.push('tara_cautious');
  if (query.chandrashtama === 'true' || query.chandrashtama === '1') {
    conditions.push('chandrashtama');
  }
  if (query.sadeSati === 'true' || query.sadeSati === '1') {
    conditions.push('sade_sati_active');
  }
  return conditions;
}

function buildDailyFromStore(
  bundle: ContentBundle,
  sit: SituationKey,
  ctx: number[],
  mood: number | null
): DailyNotePayload {
  const todayIso = getTodayIso();
  const note = pickDailyNoteForDate(bundle, sit, todayIso);
  const {chips} = getContextLabelsAndChips(bundle, sit, ctx);
  const firstChip = (chips[0] || 'here').toLowerCase();
  const act =
    mood === 0
      ? note.low_energy_action
      : mood === 2
        ? `${note.action} Then do one more.`
        : note.action;

  const futureHour = resolveFutureSlotForFocus({
    focus: mapSituationToPillar(sit),
    candidateHours: note.hour_window ? [note.hour_window] : undefined,
    now: new Date(),
  }).displaySlot;

  return {
    dateLabel: formatShortDate(todayIso),
    line: note.line,
    ins: `You told us you are ${firstChip}. ${note.insight}`,
    act,
    hour: futureHour,
    hl: note.good_hour_label,
    moods: [
      {emoji: '😔', label: 'Heavy'},
      {emoji: '🙂', label: 'Okay'},
      {emoji: '😄', label: 'Good'},
    ],
    rewardTitle: 'Weekly Disha streak',
    tomorrowLabel: 'Tomorrow, 8:00 AM',
    tomorrowText:
      'Your next note arrives as a quiet notification (9 PM – 8 AM IST quiet hours) or inside Apni Disha.',
  };
}

function buildOnboardingFromStore(bundle: ContentBundle): OnboardingApiResponse {
  const activeSits = getActiveSituations(bundle);
  const contextQuestions = {} as Record<SituationKey, ContextQuestion[]>;
  const intakeQuestions = {} as Record<SituationKey, IntakeQuestionClient[]>;
  const defaultContext = {} as Record<SituationKey, number[]>;

  for (const sitRow of activeSits) {
    const qs = getContextQuestionsForSituation(bundle, sitRow.key);
    contextQuestions[sitRow.key] = qs.map((q) => ({
      label: q.label,
      options: q.options.map((o) => ({label: o.label, chip: o.chip || o.label})),
      ...(q.multiSelect ? {multiSelect: true} : {}),
      ...(q.exclusiveOptions ? {exclusiveOptions: [...q.exclusiveOptions]} : {}),
      ...(q.fieldKey ? {fieldKey: q.fieldKey} : {}),
    }));
    defaultContext[sitRow.key] = qs.map((q) => q.default_option ?? 0);

    const iqs = getIntakeQuestionsForSituation(bundle, sitRow.key);
    intakeQuestions[sitRow.key] = iqs.map((q) => ({
      id: q.id,
      situation: q.situation,
      fieldKey: q.field_key,
      label: q.label,
      inputType: q.input_type,
      ...(q.options ? {options: [...q.options]} : {}),
      ...(q.placeholder ? {placeholder: q.placeholder} : {}),
      sortOrder: q.sort_order,
      isUniversal: q.situation === 'all',
    }));
  }

  return {
    brand: {
      name: BRAND_NAME,
      tagline: 'Apni Disha · Guidance, not guesswork',
      headline: 'Clear timing and practical guidance for your next step.',
      subtitle: 'Personal chart timing and practical steps — all in one calm space.',
    },
    valueProps: [
      {icon: 'user', title: 'Tell us about you', subtitle: 'Takes 2 minutes'},
      {
        icon: 'plan',
        title: 'Get a clear plan',
        subtitle: 'Practical steps and the best timing',
      },
      {icon: 'guide', title: 'Clear daily steps', subtitle: 'Calm guidance whenever you need it'},
    ],
    profile: SAMPLE_PROFILE,
    situations: activeSits.map((s) => ({
      key: s.key,
      label: s.label,
      icon: s.icon,
    })),
    contextQuestions,
    intakeQuestions,
    defaultContext,
    preparingSteps: [
      'Reading your birth chart',
      'Matching it to your situation',
      'Writing your summary',
    ],
  };
}

function buildHomeFromStore(
  bundle: ContentBundle,
  sit: SituationKey,
  ctx: number[],
  range: 'today' | 'week' | 'month',
  mood: number | null,
  conditions: string[],
  userName?: string
): HomeApiResponse {
  const sitRow = getSituationRow(bundle, sit);
  const {userStatus, chips} = getContextLabelsAndChips(bundle, sit, ctx);
  const playbook = getPlaybookForSituationStage(bundle, sit, userStatus);
  const displayName = (userName || SAMPLE_PROFILE.name).trim() || SAMPLE_PROFILE.name;
  const initial = displayName.slice(0, 1).toUpperCase();

  return {
    daily: buildDailyFromStore(bundle, sit, ctx, mood),
    rangeMetrics: evaluateRatingsForRange(bundle, range, conditions),
    people: [
      {name: 'You', initial, kind: 'self'},
      {
        name: 'Mom',
        initial: 'M',
        kind: 'match',
        gradient: 'linear-gradient(135deg,#CDD0EA,#9EA3D8)',
      },
      {
        name: 'Rohan',
        initial: 'R',
        kind: 'match',
        gradient: 'linear-gradient(135deg,#F2A93B,#E8863A)',
        textColor: '#fff',
      },
    ],
    headline: sitRow.headline_default,
    badges: ['Aquarius rising', 'Pisces Moon', 'Life number 4'],
    checkLine: getFitLineForSituationStatus(bundle, sit, userStatus, chips),
    bestWindow: 'Mid-April to June 2027',
    checkInDate: 'Check-in on 23 Dec',
    checkInText: 'We will ask how step one went.',
    circle: {
      badge: 'Guide Call',
      weekLabel: 'Optional 1-on-1 check-in',
      nextCallDate: 'Sun · 11:00 AM',
      nextCallSub: 'with a Divyantar guide · 20 minutes',
      practiceLabel: playbook.practice,
      roadAhead: [
        {
          date: '13 Dec',
          title: 'A reflective stretch begins',
          subtitle: 'Gather information, talk to people',
        },
        {
          date: '25 Jan',
          title: 'A supportive stretch opens',
          subtitle: 'A good time to ask for help',
        },
        {
          date: '13 Apr',
          title: 'Your window begins',
          subtitle: 'The steadier stretch to decide',
        },
        {
          date: '28 Jun',
          title: 'A lighter pace for many',
          subtitle: 'Saturn leaves your Moon sign for a while',
        },
      ],
      tvishaMessage: `Hi ${displayName}, 13 Dec starts a reflective stretch. A good week to ask more questions. Want a 10-minute call before it?`,
    },
  };
}

function buildPlanFromStore(
  bundle: ContentBundle,
  sit: SituationKey,
  ctx: number[],
  seedScope: string
): PlanApiResponse {
  const sitRow = getSituationRow(bundle, sit);
  const {userStatus, chips} = getContextLabelsAndChips(bundle, sit, ctx);
  const playbook = getPlaybookForSituationStage(bundle, sit, userStatus);
  const todayIso = getTodayIso();
  const drawnCards = drawSeededTarotCards(
    bundle,
    `${seedScope}:${sit}:${userStatus}:${todayIso}`,
    3
  );

  const phases: ('r' | 'b' | 'c' | 'm')[] = [
    'r',
    'r',
    'b',
    'b',
    'c',
    'c',
    'c',
    'm',
    'm',
    'm',
    'b',
    'b',
  ];
  const letters = 'DJFMAMJJASON'.split('');

  return {
    situationLabel: sitRow.label,
    headline: sitRow.headline_default,
    why: SITUATIONS[sit].why,
    contextChips: chips,
    checkLine: getFitLineForSituationStatus(bundle, sit, userStatus, chips),
    cards: drawnCards.map((c) => ({title: c.card, meaning: c.reflection})),
    season: {
      headline: 'A long season that rewards skill and patience.',
      longPhaseLabel: 'Long phase, until 2035',
      longPhasePct: 56,
      growthStretchLabel: 'Current growth stretch, until Jul 2028',
      growthStretchPct: 39,
    },
    steps: [
      {text: playbook.step_1, due: playbook.due_1},
      {text: playbook.step_2, due: playbook.due_2},
      {text: playbook.step_3, due: playbook.due_3},
    ],
    coachCredit: `From our ${playbook.coach_type} playbook, designed by our practice team. Your astrologer sets the timing.`,
    windowHeading: sitRow.win,
    windowRange: 'Mid-April to June 2027',
    months: letters.map((letter, idx) => ({letter, phase: phases[idx]})),
    checkInDate: 'Check-in on 23 Dec',
    checkInText: 'We will ask how step one went.',
  };
}

function buildAskAnswerFromStore(
  bundle: ContentBundle,
  sit: SituationKey,
  ctx: number[],
  idx: number,
  question: string
): AskAnswer {
  const safeIdx = idx === 1 || idx === 2 ? idx : 0;
  const {userStatus, chips} = getContextLabelsAndChips(bundle, sit, ctx);
  const playbook = getPlaybookForSituationStage(bundle, sit, userStatus);
  const facts = chips.slice(0, 2).join(', ').toLowerCase();

  const shorts = [
    'Prepare first, decide later. You are closer than it feels, but not ready to commit today.',
    'Your steadier stretch opens in the coming months. Use the weeks before to gather proof.',
    'This reads as a heavy season, not a verdict on you. It asks for smaller steps and more rest.',
  ];
  const whys = [
    [`You told us: ${facts}.`, `Playbook focus: ${playbook.practice.toLowerCase()}.`],
    [`You told us: ${facts}.`, 'Timing guidance: build proof first so your choice feels calm.'],
    [`You told us: ${facts}.`, 'Steady rhythm beats hurried moves in this phase.'],
  ];

  return {
    q: question,
    short: shorts[safeIdx],
    why: whys[safeIdx],
    steps: [playbook.step_1, playbook.step_2],
    timing: safeIdx === 1 ? 'Mid-April to June 2027' : 'Check in again on 23 Dec',
  };
}

export function createApiRouter(): Router {
  const router = Router();

  router.use((req, _res, next) => {
    const fwd = req.headers['x-forwarded-host'];
    const hostHeader =
      typeof fwd === 'string' && fwd.trim()
        ? fwd
        : Array.isArray(fwd) && fwd[0]
          ? fwd[0]
          : typeof req.headers.host === 'string'
            ? req.headers.host
            : undefined;
    runWithRequestHost(hostHeader, () => next());
  });

  // Lazy AI self-test inside real requests (avoids Cloud Run idle startup CPU throttling; cached 10 min)
  router.use((req, _res, next) => {
    if (
      process.env.NODE_ENV !== 'test' &&
      !process.env.VITEST &&
      req.path !== '/health'
    ) {
      triggerAiSelfTestInBackgroundIfStale();
    }
    next();
  });

  // Global Safety Gate: runs BEFORE auth-tier, quota, paywall, cache, and any LLM call
  router.use(globalSafetyGateMiddleware);

  // Per-IP / per-UID Firestore-backed rate limiting on high-value / auth / billing routes
  router.use('/auth', createRateLimitMiddleware('auth'));
  router.use('/ask', createRateLimitMiddleware('ask'));
  router.use('/reports', createRateLimitMiddleware('reports'));
  router.use('/billing', createRateLimitMiddleware('billing'));

  router.use(createErrorReportingRouter());
  router.use(createAuthAndHealthRouter());
  router.use(createOnboardingRouter());
  router.use(createChartRouter());
  router.use(createContentRouter());
  router.use(createSummaryRouter());
  router.use(createOrdersRouter());
  router.use(createPacksRouter());
  router.use(createCallsRouter());
  router.use(createWhatsappRouter());
  router.use(createPushRouter());
  router.use(createDailyRouter());
  router.use(createMomentsRouter());
  router.use(createAskRouter());
  router.use(createCompassRouter());
  router.use(createPricingRouter());
  router.use(createSurveysRouter());
  router.use(createRoomsRouter());
  router.use(createBillingRouter());
  router.use(createFamilyRouter());
  router.use(createReportsRouter());
  router.use(createRulesRouter());
  router.use(createConsoleRouter());

  router.get('/onboarding', async (_req, res) => {
    const {bundle} = await getContentBundle();
    res.json(buildOnboardingFromStore(bundle));
  });

  router.get('/profile', async (req, res) => {
    const {bundle} = await getContentBundle();
    const sit = normalizeSituation(req.query.situation);
    const ctx = normalizeContextFromBundle(bundle, sit, req.query.ctx);
    const {chips} = getContextLabelsAndChips(bundle, sit, ctx);
    res.json({
      profile: SAMPLE_PROFILE,
      contextChips: chips,
      privacyNote: 'Your birth details stay private. You can delete them any time.',
    });
  });

  router.post('/places/search', createPlacesSearchHandler());

  router.get('/home', async (req, res) => {
    const {bundle} = await getContentBundle();
    const sit = normalizeSituation(req.query.situation);
    const ctx = normalizeContextFromBundle(bundle, sit, req.query.ctx);
    const range = normalizeRange(req.query.range);
    const mood = parseMood(req.query.mood);
    const name = sanitizeText(req.query.name, 20);
    const conditions = parseRatingConditions(req.query as Record<string, unknown>);
    res.json(buildHomeFromStore(bundle, sit, ctx, range, mood, conditions, name || undefined));
  });

  router.get('/plan', async (req, res) => {
    const {bundle} = await getContentBundle();
    const sit = normalizeSituation(req.query.situation);
    const ctx = normalizeContextFromBundle(bundle, sit, req.query.ctx);
    const seedScope = sanitizeText(req.query.seed, 64) || 'guest';
    res.json(buildPlanFromStore(bundle, sit, ctx, seedScope));
  });

  router.get('/ask', async (req, res) => {
    const {bundle} = await getContentBundle();
    const sit = normalizeSituation(req.query.situation);
    const sitRow = getSituationRow(bundle, sit);
    const language = normalizeLanguage(req.query.language);
    const dob = typeof req.query.dob === 'string' ? req.query.dob : null;
    const userStatus = typeof req.query.userStatus === 'string' ? req.query.userStatus : null;
    const selection = selectAskBankChips({
      bundle,
      situation: sit,
      dob,
      userStatus,
      language,
      dateIst: getIstDateString(new Date()),
      count: 6,
    });
    res.json({
      situationLabel: sitRow.label,
      suggestions: selection.chips.map((c) => c.text),
      askBankChips: selection.chips,
      moreByTopic: selection.moreByTopic,
      ageBand: selection.ageBand,
    });
  });

  router.post('/ask', async (req, res) => {
    const {bundle} = await getContentBundle();
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const sit = normalizeSituation(body.situation);
    const ctx = normalizeContextFromBundle(bundle, sit, body.ctx);
    const question = sanitizeText(body.question, 120);
    if (!question) {
      res.status(400).json({error: 'Question is required.'});
      return;
    }
    const rawIndex = typeof body.suggestionIndex === 'number' ? body.suggestionIndex : 0;
    const answer = buildAskAnswerFromStore(bundle, sit, ctx, rawIndex, question);
    res.json(answer);
  });

  router.get('/guide', async (req, res) => {
    const {bundle} = await getContentBundle();
    const sit = normalizeSituation(req.query.situation);
    const sitRow = getSituationRow(bundle, sit);
    const name = sanitizeText(req.query.name, 20);
    const base = buildGuideResponse(sit, name || undefined);
    res.json({
      ...base,
      callNote: sitRow.call_note || base.callNote,
    });
  });

  router.get('/services', (_req, res) => {
    res.json(buildServicesResponse());
  });

  router.get('/chart', (_req, res) => {
    res.json(buildBirthChartResponse());
  });

  router.get('/today', async (req, res) => {
    const {bundle} = await getContentBundle();
    const sit = normalizeSituation(req.query.situation);
    const ctx = normalizeContextFromBundle(bundle, sit, req.query.ctx);
    const mood = parseMood(req.query.mood);
    res.json(buildDailyFromStore(bundle, sit, ctx, mood));
  });

  router.get('/engine', (_req, res) => {
    res.json(buildEngineResponse());
  });

  router.get('/reports/:reportKey', (req, res) => {
    const key = req.params.reportKey as ReportKey;
    if (!VALID_REPORTS.has(key)) {
      res.status(404).json({error: 'Report not found.'});
      return;
    }
    res.json(buildReportResponse(key));
  });

  router.get('/session', async (req, res) => {
    const {bundle} = await getContentBundle();
    const sit = normalizeSituation(req.query.situation);
    const ctx = normalizeContextFromBundle(bundle, sit, req.query.ctx);
    const sitRow = getSituationRow(bundle, sit);
    const {userStatus} = getContextLabelsAndChips(bundle, sit, ctx);
    const playbook = getPlaybookForSituationStage(bundle, sit, userStatus);
    const coachTitle =
      playbook.coach_type.charAt(0).toUpperCase() + playbook.coach_type.slice(1);
    res.json({
      question: sitRow.decision_question,
      lean: [sitRow.lean_left, sitRow.lean_right],
      experts: [
        {initials: 'SA', title: 'Senior astrologer', subtitle: 'Reads your timing'},
        {initials: 'CC', title: coachTitle, subtitle: 'Tests the options', gold: true},
      ],
      agenda: [
        {minutes: '0–10', label: 'Your story and what matters most'},
        {minutes: '10–30', label: 'What your chart says about timing'},
        {minutes: '30–50', label: 'Both paths, side by side'},
        {minutes: '50–60', label: 'Your decision checklist'},
      ],
      disclaimer:
        'You get a written summary within 24 hours and a follow-up at 30 days. We compare paths. We do not predict outcomes.',
      priceLabel: 'Request-based · Free',
    });
  });

  router.get('/retreat', (req, res) => {
    const name = sanitizeText(req.query.name, 20);
    res.json(buildRetreatResponse(name || undefined));
  });

  router.get('/call', async (req, res) => {
    const {bundle} = await getContentBundle();
    const sit = normalizeSituation(req.query.situation);
    const sitRow = getSituationRow(bundle, sit);
    res.json({
      guideInitials: 'DG',
      guideName: 'Divyantar Guide',
      initialSeconds: 522,
      totalSeconds: 1200,
      planNote: sitRow.call_note,
    });
  });

  router.get('/payments/items', (_req, res) => {
    res.json({items: PAYMENT_ITEMS});
  });

  router.post('/payments/confirm', (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const item = body.item as PayItemKey;
    if (!VALID_PAY_ITEMS.has(item)) {
      res.status(400).json({error: 'Unknown item.'});
      return;
    }
    const method =
      typeof body.method === 'number' && body.method >= 0 && body.method <= 2 ? body.method : 0;
    const catalogItem = PAYMENT_ITEMS[item];
    res.json({
      ok: true,
      item,
      method,
      label: catalogItem.label,
      amount: catalogItem.amount,
    });
  });

  router.use((err: unknown, _req: unknown, res: import('express').Response, next: import('express').NextFunction) => {
    if (err instanceof AiDailyCapError) {
      res.status(err.statusCode).json({
        error: err.message,
        code: err.code,
      });
      return;
    }
    if (err instanceof FirestorePersistenceError) {
      res.status(err.statusCode).json({
        error: "Couldn't save right now — please try again.",
        code: err.code,
        retryable: true,
        storageMode: 'memory',
      });
      return;
    }
    if (isTransientFirestoreError(err)) {
      res.status(503).json({
        error: "Couldn't save right now — please try again.",
        code: 'STORAGE_UNAVAILABLE',
        retryable: true,
        storageMode: 'memory',
      });
      return;
    }
    next(err);
  });

  router.use(expressErrorReportingMiddleware);

  return router;
}
