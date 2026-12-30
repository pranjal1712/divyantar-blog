import crypto from 'crypto';
import type {PillarKey} from '../../src/types/compass.ts';
import type {PricingPlanRow} from '../../src/types/content.ts';
import type {
  PricingConfigResponse,
  PricingEventRecord,
  PricingEventType,
  PricingPlacementKey,
  PricingPlanConfig,
  PricingPlanKey,
  SimulatedPlanUnlock,
} from '../../src/types/pricing.ts';
import {getAskFreeDailyLimit} from '../ask/service.ts';
import {isPillarKey} from '../compass/pillars.ts';
import {SEED_PRICING_PLANS} from '../content/pricingSeedData.ts';
import {getContentBundle} from '../content/store.ts';
import {getIstDateString} from '../daily/ist.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';

export const ASK_SOFT_PAYWALL_AFTER = 25;
export const PRICING_TEST_BADGE = 'Test mode – no charge';
export const PRICING_UNLOCKED_BADGE = 'Unlocked';

const pricingEventsMemory = new Map<string, PricingEventRecord>();
const pricingUnlocksMemory = new Map<string, SimulatedPlanUnlock>();

export const VALID_PRICING_PLACEMENTS: readonly PricingPlacementKey[] = [
  'ask_quota_3',
  'disha_week_2',
  'detailed_report',
  'guide_call',
] as const;

export const VALID_PRICING_PLANS: readonly PricingPlanKey[] = [
  'disha_plus',
  'guide_plan',
  'guide_call',
] as const;

export const VALID_PRICING_EVENTS: readonly PricingEventType[] = [
  'paywall_view',
  'plan_selected',
  'unlock_click',
  'dismiss',
] as const;

export function sanitizePricingCopyLine(text: string): string {
  return String(text ?? '')
    .replace(/reviewed\s+by\s+a\s+(?:real\s+)?guide/gi, 'grounded in your birth chart and timing windows')
    .replace(/checked\s+by\s+a\s+(?:real\s+)?guide/gi, 'grounded in your birth chart and timing windows')
    .replace(/guides?\s+check\s+(?:each|every)\s+(?:answer|report|plan)/gi, 'prepared directly from your birth chart and context')
    .replace(/with\s+guide\s+review/gi, 'and translated into plain everyday language')
    .replace(/human\s+reviews?/gi, 'structured timing review')
    .replace(/90-din\s+ki\s+Disha/gi, '90-day Disha')
    .replace(/\bTvisha\s*R\.?/gi, 'a Divyantar guide')
    .replace(/\b12\s+years\b/gi, 'experienced')
    .replace(/\bHigh\s+confidence\b/gi, 'Stronger timing signal')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function sanitizePricingPlanRow(row: PricingPlanRow): PricingPlanRow {
  return {
    ...row,
    name: sanitizePricingCopyLine(row.name),
    tagline: sanitizePricingCopyLine(row.tagline),
    features: (row.features ?? []).map((f) => sanitizePricingCopyLine(f)),
  };
}

let legacyPricingMigrated = false;

export async function migrateLegacyPricingDocsInFirestore(): Promise<number> {
  if (legacyPricingMigrated) return 0;
  legacyPricingMigrated = true;
  let updated = 0;
  try {
    const db = getAdminDb();
    const snap = await db.collection('pricing').get();
    for (const doc of snap.docs) {
      const data = doc.data() as PricingPlanRow;
      const sanitized = sanitizePricingPlanRow(data);
      const changed =
        sanitized.name !== data.name ||
        sanitized.tagline !== data.tagline ||
        JSON.stringify(sanitized.features) !== JSON.stringify(data.features ?? []);
      if (changed) {
        await doc.ref.set(
          {
            name: sanitized.name,
            tagline: sanitized.tagline,
            features: sanitized.features,
            updatedAt: new Date().toISOString(),
          },
          {merge: true}
        );
        updated += 1;
      }
    }
  } catch {
    // Firestore unavailable in test/offline environments
  }
  return updated;
}

function toPlanConfig(rawRow: PricingPlanRow): PricingPlanConfig {
  const row = sanitizePricingPlanRow(rawRow);
  return {
    id: row.id,
    planKey: row.planKey,
    name: row.name,
    tagline: row.tagline,
    priceInr: row.priceInr,
    billingCycle: row.billingCycle,
    priceLabel: row.priceLabel,
    features: [...row.features],
    placements: [...row.placements],
    variant: row.variant || 'A',
    cohorts: [...(row.cohorts ?? [])],
    sort_order: row.sort_order,
  };
}

/**
 * Resolves the active price variant for a user's cohort using Firestore pricing rows:
 * - If any active pricing row explicitly targets the user's cohort (case-insensitive), pick that variant.
 * - Otherwise default to 'A' (or the lowest sort_order variant available).
 */
export function resolvePricingVariant(
  rows: PricingPlanRow[],
  cohort: string | null | undefined,
  explicitVariant?: string | null
): string {
  const usable = rows.filter((r) => r.status !== 'INACTIVE');
  if (explicitVariant && explicitVariant.trim()) {
    const target = explicitVariant.trim().toUpperCase();
    if (usable.some((r) => (r.variant || 'A').toUpperCase() === target)) {
      return target;
    }
  }
  const normalizedCohort = (cohort ?? '').trim().toLowerCase();
  if (normalizedCohort) {
    const cohortMatch = usable.find((r) =>
      (r.cohorts ?? []).some((c) => c.trim().toLowerCase() === normalizedCohort)
    );
    if (cohortMatch) {
      return (cohortMatch.variant || 'A').toUpperCase();
    }
  }
  if (usable.some((r) => (r.variant || 'A').toUpperCase() === 'A')) {
    return 'A';
  }
  return (usable[0]?.variant || 'A').toUpperCase();
}

export async function listUserSimulatedUnlocks(
  uid: string
): Promise<Partial<Record<PricingPlanKey, SimulatedPlanUnlock>>> {
  const result: Partial<Record<PricingPlanKey, SimulatedPlanUnlock>> = {};
  for (const unlock of pricingUnlocksMemory.values()) {
    if (unlock.uid === uid) {
      result[unlock.planKey] = unlock;
    }
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('pricingUnlocks').where('uid', '==', uid).get();
    for (const d of snap.docs) {
      const data = d.data() as SimulatedPlanUnlock;
      const rec: SimulatedPlanUnlock = {
        ...data,
        id: data.id || d.id,
        simulated: true,
      };
      pricingUnlocksMemory.set(rec.id, rec);
      result[rec.planKey] = rec;
    }
  } catch {
    // memory mirror fallback
  }
  return result;
}

export async function listAllPricingUnlocks(): Promise<SimulatedPlanUnlock[]> {
  const merged = new Map<string, SimulatedPlanUnlock>();
  for (const rec of pricingUnlocksMemory.values()) {
    merged.set(rec.id, rec);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('pricingUnlocks').get();
    for (const d of snap.docs) {
      const data = d.data() as SimulatedPlanUnlock;
      const rec: SimulatedPlanUnlock = {...data, id: data.id || d.id, simulated: true};
      merged.set(rec.id, rec);
      pricingUnlocksMemory.set(rec.id, rec);
    }
  } catch {
    // memory fallback
  }
  return Array.from(merged.values());
}

/**
 * Pure helper to resolve the effective plans list from content-store pricing rows,
 * prioritizing published ACTIVE rows, then DRAFT rows, and falling back to
 * SEED_PRICING_PLANS defaults so testers always see all 4 paywall placements with zero admin setup.
 */
export function resolveEffectivePricingPlans(params: {
  storeRows: PricingPlanRow[];
  cohort: string;
  explicitVariant?: string | null;
}): {variant: string; plans: PricingPlanConfig[]} {
  const activeOrDraft = (params.storeRows ?? []).filter((r) => r.status !== 'INACTIVE');
  const sourceRows = activeOrDraft.length > 0 ? activeOrDraft : SEED_PRICING_PLANS;
  const variant = resolvePricingVariant(sourceRows, params.cohort, params.explicitVariant);

  // Pick one plan per planKey:
  // 1) Store ACTIVE matching variant -> 2) Store DRAFT matching variant ->
  // 3) Store ACTIVE/DRAFT any variant -> 4) Default seed fallback matching variant -> 5) Default seed 'A'
  const byKey = new Map<PricingPlanKey, PricingPlanRow>();
  const sortedStore = [...activeOrDraft].sort((a, b) => {
    if (a.status === 'ACTIVE' && b.status !== 'ACTIVE') return -1;
    if (b.status === 'ACTIVE' && a.status !== 'ACTIVE') return 1;
    return (a.sort_order ?? 0) - (b.sort_order ?? 0);
  });

  for (const row of sortedStore) {
    const rowVariant = (row.variant || 'A').toUpperCase();
    if (rowVariant === variant && !byKey.has(row.planKey)) {
      byKey.set(row.planKey, row);
    }
  }
  for (const row of sortedStore) {
    if (!byKey.has(row.planKey)) {
      byKey.set(row.planKey, row);
    }
  }

  // Fallback to default seed plans for any missing planKey (ensures all 4 placements always render)
  const sortedSeed = [...SEED_PRICING_PLANS].sort(
    (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)
  );
  for (const row of sortedSeed) {
    const rowVariant = (row.variant || 'A').toUpperCase();
    if (rowVariant === variant && !byKey.has(row.planKey)) {
      byKey.set(row.planKey, row);
    }
  }
  for (const row of sortedSeed) {
    if (!byKey.has(row.planKey)) {
      byKey.set(row.planKey, row);
    }
  }

  const plans = Array.from(byKey.values())
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
    .map(toPlanConfig);

  return {variant, plans};
}

export async function getPricingConfigForUser(params: {
  uid?: string | null;
  cohort?: string | null;
  explicitVariant?: string | null;
}): Promise<PricingConfigResponse> {
  void migrateLegacyPricingDocsInFirestore();
  const {bundle} = await getContentBundle(false);
  let cohort = (params.cohort ?? '').trim();

  if (!cohort && params.uid) {
    try {
      const db = getAdminDb();
      const userSnap = await db.collection('users').doc(params.uid).get();
      if (userSnap.exists) {
        const data = userSnap.data() as Record<string, unknown>;
        if (typeof data.cohort === 'string' && data.cohort.trim()) {
          cohort = data.cohort.trim();
        }
      }
    } catch {
      // default cohort fallback
    }
  }
  if (!cohort) cohort = 'default';

  const {variant, plans} = resolveEffectivePricingPlans({
    storeRows: bundle.pricing ?? [],
    cohort,
    explicitVariant: params.explicitVariant,
  });

  const unlockedPlans = params.uid ? await listUserSimulatedUnlocks(params.uid) : {};
  const {dailyLimit} = getAskFreeDailyLimit();

  return {
    testMode: true,
    testBadge: PRICING_TEST_BADGE,
    askSoftPaywallAfter: dailyLimit,
    askDailyTestingLimit: dailyLimit,
    cohort,
    priceVariant: variant,
    plans,
    unlockedPlans,
  };
}

export async function recordPricingEvent(input: {
  uid?: string | null;
  event: PricingEventType;
  placement: PricingPlacementKey;
  planKey: PricingPlanKey;
  priceVariant?: string | null;
  priceInr?: number | null;
  cohort?: string | null;
  pillar?: PillarKey | string | null;
  timeToDecisionMs?: number | null;
  now?: Date;
}): Promise<{record: PricingEventRecord; persistedToFirestore: boolean}> {
  const now = input.now ?? new Date();
  const id = `pe_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const pillar: PillarKey | null = isPillarKey(input.pillar) ? input.pillar : null;
  const timeToDecisionMs =
    typeof input.timeToDecisionMs === 'number' &&
    Number.isFinite(input.timeToDecisionMs) &&
    input.timeToDecisionMs >= 0
      ? Math.min(3_600_000, Math.round(input.timeToDecisionMs))
      : null;

  const record: PricingEventRecord = {
    id,
    uid: input.uid ?? null,
    event: input.event,
    placement: input.placement,
    planKey: input.planKey,
    priceVariant: (input.priceVariant ?? 'A').trim().toUpperCase() || 'A',
    priceInr:
      typeof input.priceInr === 'number' && Number.isFinite(input.priceInr) && input.priceInr >= 0
        ? Math.round(input.priceInr)
        : 0,
    cohort: (input.cohort ?? 'default').trim() || 'default',
    pillar,
    timeToDecisionMs,
    dateIst: getIstDateString(now),
    createdAt: now.toISOString(),
  };

  pricingEventsMemory.set(id, record);
  let persisted = false;
  try {
    const db = getAdminDb();
    await db.collection('pricingEvents').doc(id).set(record, {merge: false});
    recordFirestoreWriteSuccess();
    persisted = true;
  } catch (err) {
    handleFirestoreWriteError('pricingEvents.set', err);
  }

  return {record, persistedToFirestore: persisted};
}

export async function unlockPlanSimulated(input: {
  uid: string;
  planKey: PricingPlanKey;
  placement: PricingPlacementKey;
  priceVariant?: string | null;
  priceInr?: number | null;
  cohort?: string | null;
  pillar?: PillarKey | string | null;
  timeToDecisionMs?: number | null;
  logEvent?: boolean;
  now?: Date;
}): Promise<{
  unlock: SimulatedPlanUnlock;
  unlockedPlans: Partial<Record<PricingPlanKey, SimulatedPlanUnlock>>;
  badge: string;
  persistedToFirestore: boolean;
}> {
  const now = input.now ?? new Date();
  const docId = `${input.uid}_${input.planKey}`;
  const pillar: PillarKey | null = isPillarKey(input.pillar) ? input.pillar : null;

  // Resolve price from config if not provided
  let resolvedVariant = (input.priceVariant ?? '').trim().toUpperCase();
  let resolvedPriceInr =
    typeof input.priceInr === 'number' && Number.isFinite(input.priceInr) && input.priceInr >= 0
      ? Math.round(input.priceInr)
      : -1;
  let resolvedCohort = (input.cohort ?? '').trim();

  if (!resolvedVariant || resolvedPriceInr < 0 || !resolvedCohort) {
    const cfg = await getPricingConfigForUser({uid: input.uid, cohort: resolvedCohort || undefined});
    resolvedCohort = resolvedCohort || cfg.cohort;
    resolvedVariant = resolvedVariant || cfg.priceVariant;
    const plan = cfg.plans.find((p) => p.planKey === input.planKey);
    if (resolvedPriceInr < 0) {
      resolvedPriceInr = plan?.priceInr ?? 0;
    }
  }

  const unlock: SimulatedPlanUnlock = {
    id: docId,
    uid: input.uid,
    planKey: input.planKey,
    placement: input.placement,
    priceVariant: resolvedVariant || 'A',
    priceInr: Math.max(0, resolvedPriceInr),
    cohort: resolvedCohort || 'default',
    pillar,
    simulated: true,
    unlockedAt: now.toISOString(),
  };

  pricingUnlocksMemory.set(docId, unlock);
  let persisted = false;
  try {
    const db = getAdminDb();
    await db.collection('pricingUnlocks').doc(docId).set(unlock, {merge: false});
    recordFirestoreWriteSuccess();
    persisted = true;
  } catch (err) {
    handleFirestoreWriteError('pricingUnlocks.set', err);
  }

  if (input.logEvent !== false) {
    await recordPricingEvent({
      uid: input.uid,
      event: 'unlock_click',
      placement: input.placement,
      planKey: input.planKey,
      priceVariant: unlock.priceVariant,
      priceInr: unlock.priceInr,
      cohort: unlock.cohort,
      pillar: unlock.pillar,
      timeToDecisionMs: input.timeToDecisionMs ?? null,
      now,
    });
  }

  const unlockedPlans = await listUserSimulatedUnlocks(input.uid);
  return {
    unlock,
    unlockedPlans,
    badge: PRICING_UNLOCKED_BADGE,
    persistedToFirestore: persisted,
  };
}

export async function listAllPricingEvents(): Promise<PricingEventRecord[]> {
  const merged = new Map<string, PricingEventRecord>();
  for (const ev of pricingEventsMemory.values()) {
    merged.set(ev.id, ev);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('pricingEvents').get();
    for (const d of snap.docs) {
      const data = d.data() as PricingEventRecord;
      const rec: PricingEventRecord = {...data, id: data.id || d.id};
      merged.set(rec.id, rec);
      pricingEventsMemory.set(rec.id, rec);
    }
  } catch {
    // memory fallback
  }
  return Array.from(merged.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function deleteUserPricingData(uid: string): Promise<string[]> {
  for (const [id, ev] of pricingEventsMemory.entries()) {
    if (ev.uid === uid) pricingEventsMemory.delete(id);
  }
  for (const [id, unl] of pricingUnlocksMemory.entries()) {
    if (unl.uid === uid) pricingUnlocksMemory.delete(id);
  }
  try {
    const db = getAdminDb();
    const [evSnap, unlSnap] = await Promise.all([
      db.collection('pricingEvents').where('uid', '==', uid).get(),
      db.collection('pricingUnlocks').where('uid', '==', uid).get(),
    ]);
    for (const d of evSnap.docs) await d.ref.delete();
    for (const d of unlSnap.docs) await d.ref.delete();
  } catch {
    // best-effort cleanup
  }
  return ['pricingEvents', 'pricingUnlocks'];
}

export function resetPricingMemoryForTest(): void {
  pricingEventsMemory.clear();
  pricingUnlocksMemory.clear();
}
