import crypto from 'crypto';
import type {ChartInput, ChartResult} from '../../src/types/chart.ts';
import type {PillarKey} from '../../src/types/compass.ts';
import type {LanguageCode, SituationKey} from '../../src/types/divtara.ts';
import type {
  ClarityPackRecord,
  PackPlanContent,
  PackReviewFilter,
} from '../../src/types/pack.ts';
import {buildChartInBrief} from '../../src/lib/chartInBrief.ts';
import {getCachedUserChart, saveUserChartCache} from '../chart/cache.ts';
import {toIsoDate} from '../chart/constants.ts';
import {buildChartInputHash, computeChart, validateChartInput} from '../chart/engine.ts';
import {mapSituationToPillar} from '../compass/pillars.ts';
import {
  getOrRebuildPersonalContext,
  redactPersonalContextForLlm,
} from '../personalContext/service.ts';
import {
  drawSeededTarotCards,
  getContentBundle,
  getContextLabelsAndChips,
  getPlaybookForSituationStage,
  getSituationRow,
} from '../content/store.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';
import {
  GUIDE_AUTHOR,
  formatChartTimingSummaryForGuide,
  sanitizeIntakeAnswersServer,
} from '../guidance/guideVoice.ts';
import {normalizeLanguage} from '../guidance/language.ts';
import {
  captureGuideEdits,
  syncTrainingExampleForPack,
} from '../guidance/learningLoop.ts';
import {getUserEntitlement, isTestingOpenReportEnabled} from '../orders/service.ts';
import {sendTypedPushToUser} from '../push/service.ts';
import {
  generateValidatedAstroNotes,
  type AstroNotesCaller,
} from './astroNotes.ts';
import {
  buildFallbackPackPlan,
  createSafetyRewriter,
  normalizePlanContent,
  writeClarityPackPlan,
  type PlanWriterHook,
} from './planWriter.ts';
import {
  enforcePackSafety,
  scanPackSafety,
  type PackSafetyRewriter,
} from './safety.ts';

const packsMemoryStore = new Map<string, ClarityPackRecord>();

export class EntitlementRequiredError extends Error {
  statusCode = 403;
  constructor(message = 'Clarity Pack entitlement is required before generating a plan.') {
    super(message);
    this.name = 'EntitlementRequiredError';
  }
}

export interface GeneratePackInput {
  uid: string;
  userName?: string;
  userPhone?: string;
  chartInput: ChartInput;
  situation: SituationKey;
  pillar?: PillarKey;
  contextAnswers: number[];
  intakeAnswers?: Record<string, string>;
  note?: string;
  language?: LanguageCode;
}

export interface GeneratePackTestHooks {
  packIdOverride?: string;
  astroNotesCaller?: AstroNotesCaller;
  planWriter?: PlanWriterHook;
  safetyRewriter?: PackSafetyRewriter;
  testingOpenReport?: boolean;
  forceRegenerate?: boolean;
}

export function computePackInputHash(params: {
  uid: string;
  chartInputHash: string;
  situation: SituationKey;
  pillar?: PillarKey;
  contextAnswers: number[];
  intakeAnswers: Record<string, string>;
  note: string;
  language: LanguageCode;
}): string {
  const sortedIntake = Object.keys(params.intakeAnswers)
    .sort()
    .map((k) => [k, params.intakeAnswers[k]]);
  return crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        u: params.uid,
        c: params.chartInputHash,
        s: params.situation,
        p: params.pillar ?? mapSituationToPillar(params.situation),
        ctx: params.contextAnswers,
        in: sortedIntake,
        n: params.note.trim().slice(0, 120),
        l: params.language,
      })
    )
    .digest('hex')
    .slice(0, 28);
}

export function addDaysIsoDate(isoTimestamp: string, days: number): string {
  const dt = new Date(isoTimestamp);
  const utc = Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate() + days);
  return new Date(utc).toISOString().slice(0, 10);
}

async function persistPack(
  pack: ClarityPackRecord
): Promise<{persistedToFirestore: boolean}> {
  packsMemoryStore.set(pack.id, pack);
  try {
    const db = getAdminDb();
    await db.collection('packs').doc(pack.id).set(pack, {merge: false});
    recordFirestoreWriteSuccess();
    return {persistedToFirestore: true};
  } catch (err) {
    handleFirestoreWriteError('packs.set', err);
    return {persistedToFirestore: false};
  }
}

/**
 * Strips internal astro notes, safety flags, and generation warnings before
 * sending a pack record to a standard end user (never expose raw jargon/notes).
 */
export function sanitizePackForUser(pack: ClarityPackRecord): ClarityPackRecord {
  return {
    ...pack,
    astroNotes: [],
    safetyFlags: [],
    generationWarnings: [],
    guideNotes: '',
    reviewFeedback: null,
  };
}

/**
 * Full Step 7C Clarity Pack server pipeline:
 * 1) Require entitlement & load cached chartFacts (computing if uncached)
 * 2) Gemini astro notes (JSON only, citing factIds)
 * 3) Validator drops unknown factIds / banned terms, retry once
 * 4) Pick playbook from content store by situation + stage
 * 5) Draw one deterministic seeded tarot card (seed = uid + packId)
 * 6) Practical plan writer: Claude ONLY (configured via CLAUDE_MODEL / CLAUDE_FAST_MODEL)
 * 7) Safety module: block medical/legal/financial certainty, death, fear, guarantees, jargon; rewrite once or flag
 * 8) Save packs/{id} with status "in_review"
 */
export async function generateClarityPack(
  input: GeneratePackInput,
  hooks?: GeneratePackTestHooks
): Promise<{pack: ClarityPackRecord; persistedToFirestore: boolean}> {
  const openReportMode =
    hooks?.testingOpenReport !== undefined
      ? hooks.testingOpenReport
      : isTestingOpenReportEnabled();

  const entitlement = await getUserEntitlement(input.uid);
  // Phase 1c: everything is free — never gate Clarity Pack generation behind payments.

  const warnings: string[] = [];

  // 1) Load cached chartFacts (compute + cache if not yet cached)
  const validChartInput = validateChartInput(input.chartInput);
  const asOfDay = validChartInput.asOfDate
    ? toIsoDate(new Date(validChartInput.asOfDate))
    : toIsoDate(new Date());
  const chartInputHash = buildChartInputHash(validChartInput, asOfDay);

  let chart: ChartResult;
  const cachedChart = await getCachedUserChart(input.uid, chartInputHash);
  if (cachedChart) {
    chart = cachedChart.chart;
  } else {
    chart = computeChart(validChartInput);
    await saveUserChartCache(input.uid, chart);
  }

  // Load content store & situation/context metadata
  const {bundle} = await getContentBundle(false);
  const situationRow = getSituationRow(bundle, input.situation);
  const ctxMeta = getContextLabelsAndChips(bundle, input.situation, input.contextAnswers);
  const userNote = (input.note ?? '').trim().slice(0, 120);
  const language = normalizeLanguage(input.language);
  const cleanIntakeAnswers = sanitizeIntakeAnswersServer(input.intakeAnswers);
  const resolvedPillar: PillarKey = input.pillar ?? mapSituationToPillar(input.situation);

  // Strong caching: never regenerate a report that already exists for the exact same user + pillar + inputs
  const packInputHash = computePackInputHash({
    uid: input.uid,
    chartInputHash,
    situation: input.situation,
    pillar: resolvedPillar,
    contextAnswers: input.contextAnswers,
    intakeAnswers: cleanIntakeAnswers,
    note: userNote,
    language,
  });

  if (!hooks?.packIdOverride && !hooks?.forceRegenerate) {
    const userPacks = await listUserPacks(input.uid);
    const existingMatch = userPacks.find(
      (p) => p.inputHash === packInputHash && p.status !== 'changes_requested'
    );
    if (existingMatch) {
      return {pack: existingMatch, persistedToFirestore: true};
    }
  }

  // 2 & 3) Gemini astro notes -> strict factIds & banned-term validator -> retry once
  const astroResult = await generateValidatedAstroNotes(
    {
      situation: input.situation,
      situationLabel: situationRow.label,
      contextPairs: ctxMeta.pairs,
      note: userNote,
      chartFacts: chart.chartFacts,
    },
    hooks?.astroNotesCaller
  );
  if (astroResult.warning) warnings.push(astroResult.warning);

  // 4) Pick playbook from content store by situation & stage
  const playbook = getPlaybookForSituationStage(bundle, input.situation, ctxMeta.userStatus);

  // 5) One seeded tarot card (seed = uid + packId, deterministic)
  const packId =
    hooks?.packIdOverride ??
    `pack_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const tarotSeed = `${input.uid}:${packId}`;
  const drawnCards = drawSeededTarotCards(bundle, tarotSeed, 1);
  const tarotRow = drawnCards[0];

  // 6) Practical plan writer (GEMINI ONLY via api/ai/config.ts, Divyantar guide voice)
  // A2: Never feed unconfirmed default [0, 0, 0] context answers ("New career offer", "0–3 years experience")
  // as user-stated facts when the user opened a timing report without filling intake or note.
  const hasConfirmedUserContext =
    Object.keys(cleanIntakeAnswers).length > 0 ||
    userNote.length > 0 ||
    input.contextAnswers.some((v) => v !== 0);
  const personalContext = await getOrRebuildPersonalContext(input.uid);
  const redactedContext = redactPersonalContextForLlm(personalContext);
  const timingSummary = formatChartTimingSummaryForGuide(chart.chartFacts, language);
  const planWriterInput = {
    situation: input.situation,
    situationLabel: situationRow.label,
    userStatus: hasConfirmedUserContext ? ctxMeta.userStatus : '',
    contextPairs: hasConfirmedUserContext ? ctxMeta.pairs : [],
    intakeAnswers: cleanIntakeAnswers,
    chartFacts: chart.chartFacts,
    bundle,
    userNote,
    astroNotes: astroResult.notes,
    playbook,
    tarotCard: tarotRow,
    language,
    personalContextSummary: redactedContext,
  };
  const fallbackPlan = buildFallbackPackPlan(planWriterInput);
  const written = hooks?.planWriter
    ? await hooks.planWriter(planWriterInput)
    : await writeClarityPackPlan(planWriterInput);
  if (written.warning) warnings.push(written.warning);

  // 7) Safety module (block medical/legal/financial certainty, death, fear, guarantees, jargon, generic fluff; rewrite once or flag)
  const rewriter = hooks?.safetyRewriter ?? createSafetyRewriter(fallbackPlan, undefined, language);
  const safeResult = await enforcePackSafety(written.plan, astroResult.notes, rewriter);

  // 8) Build deterministic "Your chart in brief" purely from chartFacts (zero LLM)
  const chartInBrief = buildChartInBrief(chart.chartFacts);
  const chartFactIds = Array.from(
    new Set([
      ...timingSummary.factIds,
      ...astroResult.notes.flatMap((n) => n.factIds ?? []),
    ])
  );

  // 9) Save packs/{id}: auto-release in TESTING_OPEN_REPORT mode, else status "in_review"
  const nowIso = new Date().toISOString();
  const pack: ClarityPackRecord = {
    id: packId,
    uid: input.uid,
    ...(input.userName ? {userName: input.userName.trim().slice(0, 80)} : {}),
    ...(input.userPhone ? {userPhone: input.userPhone.trim().slice(0, 24)} : {}),
    orderId: entitlement?.activeOrderId ?? 'auto_test_open',
    product: entitlement?.product ?? 'clarity_pack',
    situation: input.situation,
    situationLabel: situationRow.label,
    pillar: resolvedPillar,
    citedUserData: redactedContext.citedUserData,
    userStatus: ctxMeta.userStatus,
    contextChips: ctxMeta.chips,
    ...(Object.keys(cleanIntakeAnswers).length > 0 ? {intakeAnswers: cleanIntakeAnswers} : {}),
    userNote,
    language,
    status: openReportMode ? 'released' : 'in_review',
    chartInBrief,
    chartFactIds,
    astroNotes: astroResult.notes,
    droppedNotesCount: astroResult.droppedCount,
    astroRetried: astroResult.retried,
    playbookId: playbook.id,
    playbookCoachType: playbook.coach_type,
    tarotCard: {
      id: tarotRow.id,
      card: tarotRow.card,
      reflection: tarotRow.reflection,
      seed: tarotSeed,
    },
    plan: safeResult.plan,
    stepCompletions: [false, false, false, false, false],
    writerProvider: written.writerProvider,
    guideAuthorName: GUIDE_AUTHOR.name,
    guideAuthorInitials: GUIDE_AUTHOR.initials,
    guideAuthorRole: GUIDE_AUTHOR.role,
    safetyRewritten: safeResult.safetyRewritten,
    safetyFlags: safeResult.safetyFlags,
    generationWarnings: warnings,
    guideNotes: '',
    reviewFeedback: null,
    releasedBy: openReportMode ? 'auto-test' : null,
    releasedAt: openReportMode ? nowIso : null,
    checkInDate: openReportMode ? addDaysIsoDate(nowIso, 7) : null,
    inputHash: packInputHash,
    wouldActIntent: null,
    wouldActUpdatedAt: null,
    reportViewedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const {persistedToFirestore} = await persistPack(pack);
  if (pack.status === 'released') {
    await syncTrainingExampleForPack(pack);
  }
  return {pack, persistedToFirestore};
}

export async function getPackById(packId: string): Promise<ClarityPackRecord | null> {
  try {
    const db = getAdminDb();
    const snap = await db.collection('packs').doc(packId).get();
    if (snap.exists) {
      const data = snap.data() as ClarityPackRecord;
      packsMemoryStore.set(packId, data);
      return data;
    }
  } catch {
    // Graceful fallback to memory mirror
  }
  return packsMemoryStore.get(packId) ?? null;
}

export async function listUserPacks(uid: string): Promise<ClarityPackRecord[]> {
  const candidates = new Map<string, ClarityPackRecord>();

  for (const pack of packsMemoryStore.values()) {
    if (pack.uid === uid) {
      candidates.set(pack.id, pack);
    }
  }

  try {
    const db = getAdminDb();
    const snap = await db.collection('packs').where('uid', '==', uid).get();
    for (const docSnap of snap.docs) {
      const data = docSnap.data() as ClarityPackRecord;
      candidates.set(data.id || docSnap.id, data);
      packsMemoryStore.set(data.id || docSnap.id, data);
    }
  } catch {
    // Graceful fallback to memory mirror
  }

  return Array.from(candidates.values()).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
}

export async function getLatestUserPackForPillar(
  uid: string,
  pillar: PillarKey
): Promise<ClarityPackRecord | null> {
  const all = await listUserPacks(uid);
  return (
    all.find((p) => (p.pillar ?? mapSituationToPillar(p.situation)) === pillar) ?? null
  );
}

export async function getLatestUserPack(uid: string): Promise<ClarityPackRecord | null> {
  const sorted = await listUserPacks(uid);
  return sorted[0] ?? null;
}

export async function listPacksForReview(
  statusFilter: PackReviewFilter = 'in_review'
): Promise<ClarityPackRecord[]> {
  const merged = new Map<string, ClarityPackRecord>();

  for (const pack of packsMemoryStore.values()) {
    merged.set(pack.id, pack);
  }

  try {
    const db = getAdminDb();
    const snap = await db.collection('packs').get();
    for (const docSnap of snap.docs) {
      const data = docSnap.data() as ClarityPackRecord;
      merged.set(data.id || docSnap.id, data);
      packsMemoryStore.set(data.id || docSnap.id, data);
    }
  } catch {
    // Graceful fallback to memory mirror
  }

  return Array.from(merged.values())
    .filter((p) => {
      if (statusFilter === 'all') return true;
      if (statusFilter === 'auto_released') {
        return p.status === 'released' && p.releasedBy === 'auto-test';
      }
      return p.status === statusFilter;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function togglePackStepCompletion(
  uid: string,
  packId: string,
  stepIndex: number,
  done: boolean
): Promise<{pack: ClarityPackRecord; persistedToFirestore: boolean}> {
  if (!Number.isInteger(stepIndex) || stepIndex < 0 || stepIndex > 4) {
    throw new Error('stepIndex must be an integer between 0 and 4.');
  }
  const existing = await getPackById(packId);
  if (!existing) {
    throw new Error('Clarity Pack not found.');
  }
  if (existing.uid !== uid) {
    throw new Error('Forbidden: cannot update another user’s Clarity Pack.');
  }
  if (existing.status !== 'released') {
    throw new Error('Steps can only be ticked after your guide has released the plan.');
  }

  const nextCompletions = [...existing.stepCompletions] as [
    boolean,
    boolean,
    boolean,
    boolean,
    boolean,
  ];
  nextCompletions[stepIndex] = Boolean(done);

  const nextSteps = existing.plan.sevenDayPlan.map((step, idx) =>
    idx === stepIndex ? {...step, done: Boolean(done)} : step
  ) as PackPlanContent['sevenDayPlan'];

  const updated: ClarityPackRecord = {
    ...existing,
    stepCompletions: nextCompletions,
    plan: {
      ...existing.plan,
      sevenDayPlan: nextSteps,
    },
    updatedAt: new Date().toISOString(),
  };

  packsMemoryStore.set(packId, updated);
  await syncTrainingExampleForPack(updated);

  try {
    const db = getAdminDb();
    await db
      .collection('packs')
      .doc(packId)
      .set(
        {
          stepCompletions: updated.stepCompletions,
          plan: updated.plan,
          updatedAt: updated.updatedAt,
        },
        {merge: true}
      );
    recordFirestoreWriteSuccess();
    return {pack: updated, persistedToFirestore: true};
  } catch (err) {
    handleFirestoreWriteError('packs.toggleStep', err);
    return {pack: updated, persistedToFirestore: false};
  }
}

export async function setPackWouldActIntent(
  uid: string,
  packId: string,
  intent: 'yes' | 'maybe' | 'no'
): Promise<{pack: ClarityPackRecord; persistedToFirestore: boolean}> {
  if (intent !== 'yes' && intent !== 'maybe' && intent !== 'no') {
    throw new Error('Intent must be yes, maybe, or no.');
  }
  const existing = await getPackById(packId);
  if (!existing) {
    throw new Error('Clarity Pack not found.');
  }
  if (existing.uid !== uid) {
    throw new Error('Forbidden: cannot update another user’s Clarity Pack.');
  }
  const nowIso = new Date().toISOString();
  const updated: ClarityPackRecord = {
    ...existing,
    wouldActIntent: intent,
    wouldActUpdatedAt: nowIso,
    updatedAt: nowIso,
  };
  packsMemoryStore.set(packId, updated);
  try {
    const db = getAdminDb();
    await db
      .collection('packs')
      .doc(packId)
      .set(
        {wouldActIntent: intent, wouldActUpdatedAt: nowIso, updatedAt: nowIso},
        {merge: true}
      );
    recordFirestoreWriteSuccess();
    return {pack: updated, persistedToFirestore: true};
  } catch (err) {
    handleFirestoreWriteError('packs.wouldActIntent', err);
    return {pack: updated, persistedToFirestore: false};
  }
}

export async function markPackReportViewed(
  uid: string,
  packId: string
): Promise<{pack: ClarityPackRecord; persistedToFirestore: boolean}> {
  const existing = await getPackById(packId);
  if (!existing) {
    throw new Error('Clarity Pack not found.');
  }
  if (existing.uid !== uid) {
    throw new Error('Forbidden: cannot update another user’s Clarity Pack.');
  }
  if (existing.reportViewedAt) {
    return {pack: existing, persistedToFirestore: true};
  }
  const nowIso = new Date().toISOString();
  const updated: ClarityPackRecord = {
    ...existing,
    reportViewedAt: nowIso,
    updatedAt: nowIso,
  };
  packsMemoryStore.set(packId, updated);
  try {
    const db = getAdminDb();
    await db
      .collection('packs')
      .doc(packId)
      .set({reportViewedAt: nowIso, updatedAt: nowIso}, {merge: true});
    recordFirestoreWriteSuccess();
    return {pack: updated, persistedToFirestore: true};
  } catch (err) {
    handleFirestoreWriteError('packs.reportViewed', err);
    return {pack: updated, persistedToFirestore: false};
  }
}

export async function editPackInReview(
  packId: string,
  edits: {
    plan?: Partial<PackPlanContent>;
    guideNotes?: string;
  },
  editedBy = 'guide'
): Promise<{pack: ClarityPackRecord; persistedToFirestore: boolean}> {
  const existing = await getPackById(packId);
  if (!existing) {
    throw new Error('Clarity Pack not found.');
  }

  const mergedPlan = edits.plan
    ? normalizePlanContent({...existing.plan, ...edits.plan}, existing.plan)
    : existing.plan;

  // Preserve step completion booleans
  const planWithDone: PackPlanContent = {
    ...mergedPlan,
    sevenDayPlan: mergedPlan.sevenDayPlan.map((step, idx) => ({
      ...step,
      done: existing.stepCompletions[idx] ?? false,
    })) as PackPlanContent['sevenDayPlan'],
  };

  const safetyFlags = scanPackSafety(planWithDone, existing.astroNotes);
  const guideNotes =
    typeof edits.guideNotes === 'string'
      ? edits.guideNotes.trim().slice(0, 600)
      : existing.guideNotes;

  const updated: ClarityPackRecord = {
    ...existing,
    plan: planWithDone,
    safetyFlags,
    guideNotes,
    updatedAt: new Date().toISOString(),
  };

  const {persistedToFirestore} = await persistPack(updated);

  // Learning loop: capture section-level before/after diffs in guideEdits/{id}
  if (edits.plan) {
    await captureGuideEdits(existing, updated, editedBy);
  }
  await syncTrainingExampleForPack(updated);

  return {pack: updated, persistedToFirestore};
}

export async function approvePack(
  packId: string,
  reviewerUid: string,
  edits?: {plan?: Partial<PackPlanContent>; guideNotes?: string}
): Promise<{pack: ClarityPackRecord; persistedToFirestore: boolean}> {
  let base = await getPackById(packId);
  if (!base) {
    throw new Error('Clarity Pack not found.');
  }

  if (edits && (edits.plan || typeof edits.guideNotes === 'string')) {
    const edited = await editPackInReview(packId, edits, reviewerUid);
    base = edited.pack;
  }

  const nowIso = new Date().toISOString();
  const checkInDate = addDaysIsoDate(nowIso, 7);

  const released: ClarityPackRecord = {
    ...base,
    status: 'released',
    reviewFeedback: null,
    releasedBy: reviewerUid,
    releasedAt: nowIso,
    checkInDate,
    updatedAt: nowIso,
  };

  const {persistedToFirestore} = await persistPack(released);
  await syncTrainingExampleForPack(released);

  // Phase 1c push-only: notify user via web push when Disha plan is released
  await sendTypedPushToUser(released.uid, 'windowOpeningAlerts', {
    title: 'Your 90-day Disha plan is ready',
    body: released.plan.headline || 'Open Apni Disha to review your timing windows and next steps.',
    link: '/disha',
  });

  return {pack: released, persistedToFirestore};
}

export async function sendBackPack(
  packId: string,
  reviewerUid: string,
  feedback: string
): Promise<{pack: ClarityPackRecord; persistedToFirestore: boolean}> {
  const existing = await getPackById(packId);
  if (!existing) {
    throw new Error('Clarity Pack not found.');
  }

  const cleanFeedback = feedback.trim().slice(0, 400);
  const nowIso = new Date().toISOString();
  const updated: ClarityPackRecord = {
    ...existing,
    status: 'changes_requested',
    reviewFeedback: cleanFeedback || 'Needs revision before release.',
    guideNotes: existing.guideNotes
      ? existing.guideNotes
      : `Sent back by ${reviewerUid}: ${cleanFeedback || 'Needs revision.'}`,
    updatedAt: nowIso,
  };

  const {persistedToFirestore} = await persistPack(updated);
  return {pack: updated, persistedToFirestore};
}

export async function deleteUserPacks(uid: string): Promise<void> {
  for (const [id, pack] of packsMemoryStore.entries()) {
    if (pack.uid === uid) {
      packsMemoryStore.delete(id);
    }
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('packs').where('uid', '==', uid).get();
    for (const docSnap of snap.docs) {
      await docSnap.ref.delete();
    }
  } catch {
    // Best-effort cleanup
  }
}

export function resetPacksMemoryForTest(): void {
  packsMemoryStore.clear();
}
