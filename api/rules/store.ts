import {
  ASTRO_RULE_AREAS,
  type AreaGateState,
  type AreaShadowMetrics,
  type AstroRule,
  type AstroRuleArea,
  type AstroRuleSource,
  type AstroRuleStatus,
  type AstroRuleSystem,
  type AstroRuleVersion,
  type NightlyEvalReport,
  type RulesMode,
} from '../../src/types/astroRules.ts';
import {getAdminDb, isUsingIsolatedTestDb} from '../firebaseAdmin.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';
import {getInitialSeedRules} from './seedData.ts';

const RULES_COLLECTION = 'astro_rules';
const RULES_META_COLLECTION = 'astro_rules_meta';

let rulesCache: Map<string, AstroRule> | null = null;
let rulesCacheVersion = 0;
let hydratedFromFirestore = false;
let hydratingPromise: Promise<void> | null = null;

const versionsMemory = new Map<string, AstroRuleVersion[]>();
const areaGatesMemory = new Map<AstroRuleArea, AreaGateState>();
let areaGatesHydrated = false;

function makeDefaultShadowMetrics(area: AstroRuleArea): AreaShadowMetrics {
  return {
    area,
    totalAsks: 0,
    coveredAsks: 0,
    coverageRate: 0,
    avgMatchedRules: 0,
    lastAskAt: null,
  };
}

function makeDefaultAreaGate(area: AstroRuleArea): AreaGateState {
  return {
    area,
    mode: 'shadow',
    manualOverride: false,
    updatedBy: 'system-default',
    updatedAt: new Date(0).toISOString(),
    lastNightlyEval: null,
    shadowMetrics: makeDefaultShadowMetrics(area),
  };
}

function ensureBaseCache(): Map<string, AstroRule> {
  if (!rulesCache) {
    const map = new Map<string, AstroRule>();
    for (const seed of getInitialSeedRules()) {
      map.set(seed.id, seed);
    }
    rulesCache = map;
  }
  return rulesCache;
}

export function getRulesCacheVersion(): number {
  return rulesCacheVersion;
}

/**
 * Instant cache invalidation when any rule is added, edited, toggled, or auto-tuned.
 * In live Firestore mode, next read re-overlays Firestore overrides; memory map is also kept fresh.
 */
export function invalidateRulesCache(options?: {rehydrateFirestore?: boolean}): void {
  rulesCacheVersion += 1;
  if (options?.rehydrateFirestore) {
    hydratedFromFirestore = false;
    rulesCache = null;
  }
}

export function resetRulesMemoryForTest(): void {
  rulesCache = null;
  rulesCacheVersion = 0;
  hydratedFromFirestore = false;
  hydratingPromise = null;
  versionsMemory.clear();
  areaGatesMemory.clear();
  areaGatesHydrated = false;
}

async function hydrateRulesFromFirestoreIfNeeded(): Promise<void> {
  const base = ensureBaseCache();
  if (hydratedFromFirestore) return;
  if (hydratingPromise) {
    await hydratingPromise;
    return;
  }
  hydratingPromise = (async () => {
    try {
      const db = getAdminDb();
      const snap = await db.collection(RULES_COLLECTION).get();
      for (const doc of snap.docs) {
        const data = doc.data() as AstroRule | undefined;
        if (data && data.id && data.condition && data.system && data.area) {
          base.set(data.id, data);
        }
      }
      hydratedFromFirestore = true;
    } catch {
      // Fall back gracefully to seeded in-memory rules if Firestore is unreachable
      hydratedFromFirestore = true;
    } finally {
      hydratingPromise = null;
    }
  })();
  await hydratingPromise;
}

async function hydrateAreaGatesIfNeeded(): Promise<void> {
  if (areaGatesHydrated) return;
  for (const area of ASTRO_RULE_AREAS) {
    if (!areaGatesMemory.has(area)) {
      areaGatesMemory.set(area, makeDefaultAreaGate(area));
    }
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection(RULES_META_COLLECTION).get();
    for (const doc of snap.docs) {
      const data = doc.data() as AreaGateState | undefined;
      if (data && data.area && ASTRO_RULE_AREAS.includes(data.area)) {
        areaGatesMemory.set(data.area, {
          ...makeDefaultAreaGate(data.area),
          ...data,
          shadowMetrics: {
            ...makeDefaultShadowMetrics(data.area),
            ...(data.shadowMetrics ?? {}),
          },
        });
      }
    }
  } catch {
    // Keep defaults in memory
  }
  areaGatesHydrated = true;
}

export interface ListRulesFilter {
  system?: AstroRuleSystem;
  area?: AstroRuleArea;
  status?: AstroRuleStatus;
  source?: AstroRuleSource;
  search?: string;
}

export async function listAstroRules(filter?: ListRulesFilter): Promise<AstroRule[]> {
  await hydrateRulesFromFirestoreIfNeeded();
  const all = Array.from(ensureBaseCache().values());
  if (!filter) return all;

  const q = filter.search?.trim().toLowerCase() || '';
  return all.filter((r) => {
    if (filter.system && r.system !== filter.system) return false;
    if (filter.area && r.area !== filter.area) return false;
    if (filter.status && r.status !== filter.status) return false;
    if (filter.source && r.source !== filter.source) return false;
    if (q) {
      const hay = [
        r.id,
        r.area,
        r.system,
        r.classicalBasis,
        r.effect.hinglish,
        r.effect.en,
        r.timingHint,
        r.reviewReason ?? '',
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/**
 * Fast synchronous hot-cache read of active rules for a specific area (zero DB latency during Ask).
 * Triggers non-blocking Firestore hydration on first call if not yet hydrated.
 */
export function getActiveRulesForAreaCached(area: AstroRuleArea): AstroRule[] {
  const base = ensureBaseCache();
  if (!hydratedFromFirestore && !hydratingPromise) {
    void hydrateRulesFromFirestoreIfNeeded();
  }
  const out: AstroRule[] = [];
  for (const r of base.values()) {
    if (r.area === area && r.status === 'active') {
      out.push(r);
    }
  }
  return out;
}

export async function getAstroRuleById(id: string): Promise<AstroRule | null> {
  await hydrateRulesFromFirestoreIfNeeded();
  return ensureBaseCache().get(id) ?? null;
}

export async function saveAstroRule(
  rule: AstroRule,
  options?: {
    changedBy?: string;
    changeNote?: string;
    skipFirestore?: boolean;
  }
): Promise<AstroRule> {
  await hydrateRulesFromFirestoreIfNeeded();
  const cache = ensureBaseCache();
  const existing = cache.get(rule.id);
  const nowIso = new Date().toISOString();
  const nextVersion = existing ? Math.max(existing.version + 1, rule.version || 1) : Math.max(1, rule.version || 1);
  const changedBy = options?.changedBy || rule.updatedBy || 'system';
  const saved: AstroRule = {
    ...rule,
    weight: Math.max(1, Math.min(5, Math.round(rule.weight * 10) / 10)),
    confidence: Math.max(0, Math.min(1, Math.round(rule.confidence * 100) / 100)),
    version: nextVersion,
    updatedBy: changedBy,
    updatedAt: nowIso,
  };

  cache.set(saved.id, saved);
  invalidateRulesCache();

  const versionRecord: AstroRuleVersion = {
    ruleId: saved.id,
    version: saved.version,
    snapshot: structuredClone(saved),
    changedBy,
    changedAt: nowIso,
    changeNote: options?.changeNote || (existing ? 'Rule updated' : 'Rule created'),
  };
  const existingVersions = versionsMemory.get(saved.id) ?? [];
  existingVersions.push(versionRecord);
  versionsMemory.set(saved.id, existingVersions.slice(-50));

  if (!options?.skipFirestore) {
    try {
      const db = getAdminDb();
      const docRef = db.collection(RULES_COLLECTION).doc(saved.id);
      await docRef.set(saved, {merge: false});
      await docRef.collection('versions').doc(`v${saved.version}`).set(versionRecord);
      recordFirestoreWriteSuccess();
    } catch (err) {
      if (!isUsingIsolatedTestDb()) {
        try {
          handleFirestoreWriteError('saveAstroRule', err);
        } catch {
          // Non-fatal in preview/local without creds; cache stays consistent
        }
      }
    }
  }

  return saved;
}

export async function getRuleVersionHistory(ruleId: string): Promise<AstroRuleVersion[]> {
  const mem = versionsMemory.get(ruleId) ?? [];
  try {
    const db = getAdminDb();
    const snap = await db
      .collection(RULES_COLLECTION)
      .doc(ruleId)
      .collection('versions')
      .get();
    if (!snap.empty) {
      const list = snap.docs
        .map((d) => d.data() as AstroRuleVersion)
        .filter((v) => v && typeof v.version === 'number');
      list.sort((a, b) => b.version - a.version);
      return list;
    }
  } catch {
    // Fallback to memory versions
  }
  return [...mem].sort((a, b) => b.version - a.version);
}

/**
 * Exception queue sorted by how many users each rule affects (desc),
 * returning needs_review rules, conflicted rules, and low-rated rules.
 */
export async function listExceptionQueueRules(): Promise<AstroRule[]> {
  const all = await listAstroRules();
  const exceptions = all.filter((r) => {
    if (r.status === 'needs_review') return true;
    if (r.conflictWithIds && r.conflictWithIds.length > 0 && r.status !== 'off') return true;
    if (
      r.ratingStats &&
      r.ratingStats.total >= 5 &&
      r.ratingStats.avgScore < 0.45 &&
      r.status !== 'off'
    ) {
      return true;
    }
    return false;
  });

  exceptions.sort((a, b) => {
    const usersDiff = (b.affectedUsersCount ?? 0) - (a.affectedUsersCount ?? 0);
    if (usersDiff !== 0) return usersDiff;
    const ratingA = a.ratingStats?.avgScore ?? 0.5;
    const ratingB = b.ratingStats?.avgScore ?? 0.5;
    if (ratingA !== ratingB) return ratingA - ratingB;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
  return exceptions;
}

export async function incrementRulesAffectedUsers(ruleIds: string[]): Promise<void> {
  if (!ruleIds.length) return;
  const cache = ensureBaseCache();
  for (const id of ruleIds) {
    const r = cache.get(id);
    if (r) {
      r.affectedUsersCount = (r.affectedUsersCount ?? 0) + 1;
    }
  }
}

export async function getAreaGateState(area: AstroRuleArea): Promise<AreaGateState> {
  await hydrateAreaGatesIfNeeded();
  return areaGatesMemory.get(area) ?? makeDefaultAreaGate(area);
}

export function getAreaGateStateCached(area: AstroRuleArea): AreaGateState {
  if (!areaGatesHydrated) {
    void hydrateAreaGatesIfNeeded();
  }
  return areaGatesMemory.get(area) ?? makeDefaultAreaGate(area);
}

export async function listAllAreaGateStates(): Promise<AreaGateState[]> {
  await hydrateAreaGatesIfNeeded();
  return ASTRO_RULE_AREAS.map((area) => areaGatesMemory.get(area) ?? makeDefaultAreaGate(area));
}

async function persistAreaGateState(state: AreaGateState): Promise<void> {
  areaGatesMemory.set(state.area, state);
  try {
    const db = getAdminDb();
    await db.collection(RULES_META_COLLECTION).doc(state.area).set(state, {merge: false});
    recordFirestoreWriteSuccess();
  } catch {
    // Keep memory state
  }
}

export async function setAreaGateMode(input: {
  area: AstroRuleArea;
  mode: RulesMode;
  manualOverride: boolean;
  updatedBy: string;
}): Promise<AreaGateState> {
  const current = await getAreaGateState(input.area);
  const next: AreaGateState = {
    ...current,
    mode: input.mode,
    manualOverride: input.manualOverride,
    updatedBy: input.updatedBy,
    updatedAt: new Date().toISOString(),
  };
  await persistAreaGateState(next);
  return next;
}

export async function saveAreaNightlyEval(
  area: AstroRuleArea,
  report: NightlyEvalReport,
  nextMode: RulesMode
): Promise<AreaGateState> {
  const current = await getAreaGateState(area);
  const next: AreaGateState = {
    ...current,
    mode: current.manualOverride ? current.mode : nextMode,
    updatedBy: current.manualOverride ? current.updatedBy : 'nightly-quality-gate',
    updatedAt: new Date().toISOString(),
    lastNightlyEval: report,
  };
  await persistAreaGateState(next);
  return next;
}

export async function recordShadowAskMetric(input: {
  area: AstroRuleArea;
  matchedCount: number;
  coverageOk: boolean;
  matchedRuleIds: string[];
}): Promise<AreaShadowMetrics> {
  const gate = await getAreaGateState(input.area);
  const prev = gate.shadowMetrics;
  const totalAsks = prev.totalAsks + 1;
  const coveredAsks = prev.coveredAsks + (input.coverageOk ? 1 : 0);
  const avgMatchedRules =
    Math.round(((prev.avgMatchedRules * prev.totalAsks + input.matchedCount) / totalAsks) * 100) /
    100;
  const nextMetrics: AreaShadowMetrics = {
    area: input.area,
    totalAsks,
    coveredAsks,
    coverageRate: Math.round((coveredAsks / totalAsks) * 1000) / 1000,
    avgMatchedRules,
    lastAskAt: new Date().toISOString(),
  };

  await incrementRulesAffectedUsers(input.matchedRuleIds);
  const nextGate: AreaGateState = {
    ...gate,
    shadowMetrics: nextMetrics,
  };
  await persistAreaGateState(nextGate);
  return nextMetrics;
}

/**
 * Persists all seeded rules into Firestore `astro_rules` if they are not already present.
 */
export async function syncSeedRulesToFirestore(): Promise<{written: number; skipped: number}> {
  const db = getAdminDb();
  const existingSnap = await db.collection(RULES_COLLECTION).get();
  const existingIds = new Set(existingSnap.docs.map((d) => d.id));
  const seeds = getInitialSeedRules();
  let written = 0;
  let skipped = 0;

  for (const rule of seeds) {
    if (existingIds.has(rule.id)) {
      skipped += 1;
      continue;
    }
    await db.collection(RULES_COLLECTION).doc(rule.id).set(rule);
    written += 1;
  }
  return {written, skipped};
}
