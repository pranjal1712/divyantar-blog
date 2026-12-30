import crypto from 'crypto';
import type {GuideEditRecord, TrainingExampleRecord} from '../../src/types/console.ts';
import type {GuideExampleRow, GuideExampleTopic} from '../../src/types/content.ts';
import type {SituationKey} from '../../src/types/divtara.ts';
import type {ClarityPackRecord, PackPlanContent} from '../../src/types/pack.ts';
import {reloadContentCache, upsertContentRow} from '../content/store.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {listAllReportFeedback} from '../packs/reportFeedback.ts';

const guideEditsMemory = new Map<string, GuideEditRecord>();
const trainingExamplesMemory = new Map<string, TrainingExampleRecord>();

function mapSituationToExampleTopic(
  situation: SituationKey,
  intakeAnswers: Record<string, string>
): GuideExampleTopic {
  const joined = Object.values(intakeAnswers).join(' ').toLowerCase();
  if (/\b(mba|exam|upsc|study|college|masters|degree|admit)\b/.test(joined)) return 'study';
  if (/\b(relocat|abroad|london|canada|move|city|jaipur|mumbai|transfer)\b/.test(joined)) {
    return 'move';
  }
  switch (situation) {
    case 'career':
      return 'career';
    case 'money':
      return 'money';
    case 'love':
      return 'relationship';
    case 'family':
      return 'family';
    case 'decision':
      return 'move';
    case 'stuck':
      return 'study';
  }
}

export function renderPlanAsStructuredText(plan: PackPlanContent): string {
  const parts: string[] = [];
  parts.push(`Headline: ${plan.headline}`);
  parts.push(`1) What we see in your life now:\n${plan.whatIsHappening.map((l) => `- ${l}`).join('\n')}`);
  if (plan.whatTimingSupports?.length) {
    parts.push(
      `2) What the timing supports:\n${plan.whatTimingSupports.map((l) => `- ${l}`).join('\n')}`
    );
  }
  parts.push(
    `3) Your real options:\n${plan.options
      .map(
        (o) =>
          `- ${o.title}: ${o.summary} | Trade-off: ${o.tradeOff}${o.whoItSuits ? ` | Who it suits: ${o.whoItSuits}` : ''}`
      )
      .join('\n')}`
  );
  parts.push(
    `4) This week:\n${plan.sevenDayPlan.map((s) => `- ${s.dayLabel}: ${s.text}`).join('\n')}`
  );
  parts.push(`5) What to watch:\n${plan.whatToAvoid.map((w) => `- ${w}`).join('\n')}`);
  if (plan.whenToTalkToGuide) {
    parts.push(`6) When to talk to a guide:\n${plan.whenToTalkToGuide}`);
  }
  return parts.join('\n\n');
}

function serializeSectionForDiff(plan: PackPlanContent): Record<string, string> {
  return {
    headline: plan.headline,
    whatIsHappening: plan.whatIsHappening.join('\n'),
    whatTimingSupports: (plan.whatTimingSupports ?? []).join('\n'),
    options: plan.options
      .map(
        (o, idx) =>
          `[${idx + 1}] ${o.title} | ${o.summary} | Upside: ${o.upside} | Trade-off: ${o.tradeOff} | Suits: ${o.whoItSuits ?? ''}`
      )
      .join('\n'),
    sevenDayPlan: plan.sevenDayPlan.map((s) => `${s.dayLabel}: ${s.text}`).join('\n'),
    whatToAvoid: plan.whatToAvoid.join('\n'),
    whenToTalkToGuide: plan.whenToTalkToGuide ?? '',
    checkInQuestion: plan.checkInQuestion,
  };
}

async function persistGuideEdit(edit: GuideEditRecord): Promise<boolean> {
  guideEditsMemory.set(edit.id, edit);
  try {
    const db = getAdminDb();
    await db.collection('guideEdits').doc(edit.id).set(edit, {merge: false});
    return true;
  } catch {
    return false;
  }
}

async function persistTrainingExample(record: TrainingExampleRecord): Promise<boolean> {
  trainingExamplesMemory.set(record.id, record);
  try {
    const db = getAdminDb();
    await db.collection('trainingExamples').doc(record.id).set(record, {merge: false});
    return true;
  } catch {
    return false;
  }
}

/**
 * Diffs a Clarity Pack before and after a guide's edit and writes one guideEdits/{id}
 * record per modified section.
 */
export async function captureGuideEdits(
  beforePack: ClarityPackRecord,
  afterPack: ClarityPackRecord,
  editedBy: string
): Promise<GuideEditRecord[]> {
  const beforeMap = serializeSectionForDiff(beforePack.plan);
  const afterMap = serializeSectionForDiff(afterPack.plan);
  const cleanEditor = editedBy.trim().slice(0, 120) || 'guide';
  const nowIso = new Date().toISOString();
  const created: GuideEditRecord[] = [];

  for (const section of Object.keys(afterMap)) {
    const beforeVal = (beforeMap[section] ?? '').trim();
    const afterVal = (afterMap[section] ?? '').trim();
    if (beforeVal === afterVal) continue;

    const edit: GuideEditRecord = {
      id: `gedit_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
      packId: afterPack.id,
      uid: afterPack.uid,
      situation: afterPack.situation,
      section,
      before: beforeVal.slice(0, 2000),
      after: afterVal.slice(0, 2000),
      editedBy: cleanEditor,
      createdAt: nowIso,
    };
    await persistGuideEdit(edit);
    created.push(edit);
  }

  return created;
}

export async function listGuideEdits(packId?: string): Promise<GuideEditRecord[]> {
  const merged = new Map<string, GuideEditRecord>();
  for (const item of guideEditsMemory.values()) {
    merged.set(item.id, item);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('guideEdits').get();
    for (const docSnap of snap.docs) {
      const data = docSnap.data() as GuideEditRecord;
      const id = data.id || docSnap.id;
      const rec = {...data, id};
      merged.set(id, rec);
      guideEditsMemory.set(id, rec);
    }
  } catch {
    // Graceful memory fallback
  }

  return Array.from(merged.values())
    .filter((e) => !packId || e.packId === packId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function computeTrainingQualityScore(params: {
  accurate: number;
  partly: number;
  notReally: number;
  guideEditedCount: number;
  stepCompletionPct: number;
  hasCheckIn: boolean;
}): number {
  const ratingScore = params.accurate * 20 + params.partly * 6 - params.notReally * 15;
  const editBonus = params.guideEditedCount > 0 ? 18 : 0;
  const completionBonus = Math.round(params.stepCompletionPct * 0.25);
  const checkInBonus = params.hasCheckIn ? 10 : 0;
  return Math.max(0, ratingScore + editBonus + completionBonus + checkInBonus);
}

/**
 * Combines a Clarity Pack with its reportFeedback ratings, guideEdits count, step completion %,
 * and 7/30-day check-in outcomes into trainingExamples/{packId}.
 */
export async function syncTrainingExampleForPack(
  pack: ClarityPackRecord,
  outcomeOverride?: {day7CheckIn?: string | null; day30CheckIn?: string | null}
): Promise<{example: TrainingExampleRecord; persistedToFirestore: boolean}> {
  const [allFeedback, packEdits] = await Promise.all([
    listAllReportFeedback(),
    listGuideEdits(pack.id),
  ]);

  const packFeedback = allFeedback.filter((f) => f.packId === pack.id);
  let accurate = 0;
  let partly = 0;
  let notReally = 0;
  const comments: string[] = [];

  for (const item of packFeedback) {
    if (item.rating === 'accurate') accurate += 1;
    else if (item.rating === 'partly') partly += 1;
    else if (item.rating === 'not_really') notReally += 1;
    if (item.comment.trim()) {
      comments.push(`[${item.section}] ${item.comment.trim()}`);
    }
  }

  const existing = await getTrainingExampleById(pack.id);
  const totalSteps = pack.stepCompletions.length || 5;
  const completedSteps = pack.stepCompletions.filter(Boolean).length;
  const stepCompletionPct = Math.round((completedSteps / totalSteps) * 100);

  const day7CheckIn =
    outcomeOverride && 'day7CheckIn' in outcomeOverride
      ? outcomeOverride.day7CheckIn ?? null
      : existing?.outcome.day7CheckIn ?? null;
  const day30CheckIn =
    outcomeOverride && 'day30CheckIn' in outcomeOverride
      ? outcomeOverride.day30CheckIn ?? null
      : existing?.outcome.day30CheckIn ?? null;

  const chartFactIds = Array.from(
    new Set([
      ...(pack.chartFactIds ?? []),
      ...pack.astroNotes.flatMap((n) => n.factIds ?? []),
    ])
  ).slice(0, 30);

  const nowIso = new Date().toISOString();
  const qualityScore = computeTrainingQualityScore({
    accurate,
    partly,
    notReally,
    guideEditedCount: packEdits.length,
    stepCompletionPct,
    hasCheckIn: Boolean(day7CheckIn || day30CheckIn),
  });

  const example: TrainingExampleRecord = {
    id: pack.id,
    packId: pack.id,
    uid: pack.uid,
    situation: pack.situation,
    situationLabel: pack.situationLabel,
    userStatus: pack.userStatus,
    chartFactIds,
    intakeAnswers: {...(pack.intakeAnswers ?? {})},
    finalText: renderPlanAsStructuredText(pack.plan),
    planSnapshot: pack.plan,
    writerProvider: pack.writerProvider,
    ratings: {
      accurate,
      partly,
      notReally,
      total: packFeedback.length,
      comments: comments.slice(0, 12),
    },
    outcome: {
      day7CheckIn,
      day30CheckIn,
      stepCompletionPct,
    },
    guideEditedCount: packEdits.length,
    qualityScore,
    promotedToExampleId: existing?.promotedToExampleId ?? null,
    createdAt: existing?.createdAt ?? pack.createdAt ?? nowIso,
    updatedAt: nowIso,
  };

  const persistedToFirestore = await persistTrainingExample(example);
  return {example, persistedToFirestore};
}

export async function getTrainingExampleById(id: string): Promise<TrainingExampleRecord | null> {
  const mem = trainingExamplesMemory.get(id);
  if (mem) return mem;
  try {
    const db = getAdminDb();
    const snap = await db.collection('trainingExamples').doc(id).get();
    if (snap.exists) {
      const data = snap.data() as TrainingExampleRecord;
      const rec = {...data, id: data.id || snap.id};
      trainingExamplesMemory.set(rec.id, rec);
      return rec;
    }
  } catch {
    // Graceful memory fallback
  }
  return null;
}

export async function listTrainingExamples(): Promise<TrainingExampleRecord[]> {
  const merged = new Map<string, TrainingExampleRecord>();
  for (const item of trainingExamplesMemory.values()) {
    merged.set(item.id, item);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('trainingExamples').get();
    for (const docSnap of snap.docs) {
      const data = docSnap.data() as TrainingExampleRecord;
      const id = data.id || docSnap.id;
      const rec = {...data, id};
      merged.set(id, rec);
      trainingExamplesMemory.set(id, rec);
    }
  } catch {
    // Graceful memory fallback
  }

  return Array.from(merged.values()).sort(
    (a, b) => b.qualityScore - a.qualityScore || b.updatedAt.localeCompare(a.updatedAt)
  );
}

export async function updateTrainingExampleOutcome(
  exampleId: string,
  outcome: {day7CheckIn?: string | null; day30CheckIn?: string | null}
): Promise<{example: TrainingExampleRecord; persistedToFirestore: boolean}> {
  const existing = await getTrainingExampleById(exampleId);
  if (!existing) {
    throw new Error('Training example not found.');
  }

  const day7CheckIn =
    'day7CheckIn' in outcome
      ? outcome.day7CheckIn?.trim().slice(0, 400) || null
      : existing.outcome.day7CheckIn;
  const day30CheckIn =
    'day30CheckIn' in outcome
      ? outcome.day30CheckIn?.trim().slice(0, 400) || null
      : existing.outcome.day30CheckIn;

  const qualityScore = computeTrainingQualityScore({
    accurate: existing.ratings.accurate,
    partly: existing.ratings.partly,
    notReally: existing.ratings.notReally,
    guideEditedCount: existing.guideEditedCount,
    stepCompletionPct: existing.outcome.stepCompletionPct,
    hasCheckIn: Boolean(day7CheckIn || day30CheckIn),
  });

  const updated: TrainingExampleRecord = {
    ...existing,
    outcome: {
      ...existing.outcome,
      day7CheckIn,
      day30CheckIn,
    },
    qualityScore,
    updatedAt: new Date().toISOString(),
  };

  const persistedToFirestore = await persistTrainingExample(updated);
  return {example: updated, persistedToFirestore};
}

/**
 * One-click "Use as few-shot example": copies a high-rated trainingExample into
 * the `guide_examples` content store collection and marks it ACTIVE.
 */
export async function promoteTrainingExampleToFewShot(
  exampleId: string
): Promise<{
  guideExample: GuideExampleRow;
  trainingExample: TrainingExampleRecord;
  storageMode: 'firestore' | 'memory';
}> {
  const training = await getTrainingExampleById(exampleId);
  if (!training) {
    throw new Error('Training example not found.');
  }

  const topic = mapSituationToExampleTopic(training.situation, training.intakeAnswers);
  const intakeSummary =
    Object.entries(training.intakeAnswers)
      .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`)
      .join('; ')
      .slice(0, 580) ||
    `${training.situationLabel} (${training.userStatus || 'member context'})`;

  const chartTimingNote =
    (training.planSnapshot.whatTimingSupports ?? []).join(' ').slice(0, 390) ||
    `Grounded in chart facts: ${training.chartFactIds.slice(0, 6).join(', ') || 'natal & transit timing'}`;

  const exampleRowId =
    training.promotedToExampleId ||
    `gex_learn_${training.packId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40)}`;

  const {row, storageMode} = await upsertContentRow('guide_examples', {
    id: exampleRowId,
    situation: training.situation,
    topic,
    title: `${training.situationLabel} — ${training.planSnapshot.headline}`.slice(0, 138),
    intake_summary: intakeSummary,
    chart_timing_note: chartTimingNote,
    example_output: training.finalText.slice(0, 3550),
    source: 'learning_loop',
    status: 'ACTIVE',
  });

  await reloadContentCache();

  const updatedTraining: TrainingExampleRecord = {
    ...training,
    promotedToExampleId: row.id,
    updatedAt: new Date().toISOString(),
  };
  await persistTrainingExample(updatedTraining);

  return {
    guideExample: row as GuideExampleRow,
    trainingExample: updatedTraining,
    storageMode,
  };
}

export async function deleteUserLearningData(uid: string): Promise<void> {
  for (const [id, item] of guideEditsMemory.entries()) {
    if (item.uid === uid) guideEditsMemory.delete(id);
  }
  for (const [id, item] of trainingExamplesMemory.entries()) {
    if (item.uid === uid) trainingExamplesMemory.delete(id);
  }
  try {
    const db = getAdminDb();
    const [editSnap, trainSnap] = await Promise.all([
      db.collection('guideEdits').where('uid', '==', uid).get(),
      db.collection('trainingExamples').where('uid', '==', uid).get(),
    ]);
    for (const d of editSnap.docs) await d.ref.delete();
    for (const d of trainSnap.docs) await d.ref.delete();
  } catch {
    // Best-effort cleanup
  }
}

export function resetLearningLoopMemoryForTest(): void {
  guideEditsMemory.clear();
  trainingExamplesMemory.clear();
}
