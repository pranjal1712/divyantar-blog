import type {Firestore} from 'firebase-admin/firestore';
import type {
  AskAnswerParts,
  AskAnswerTrace,
  ConsoleAskAnswerFeedback,
  ConsoleAskRuleFeedbackItem,
  SafetyResponseUi,
} from '../../src/types/dailyAsk.ts';
import type {AstroRule, AstroRuleArea} from '../../src/types/astroRules.ts';
import type {PlanetKey} from '../../src/types/chart.ts';
import type {
  ConsoleAskFeedbackPayload,
  ConsoleAskFeedbackResponse,
  ConsoleAskThreadItem,
  ConsoleCountBreakdown,
  ConsoleFamilyMemberDetail,
  ConsoleOverviewResponse,
  ConsoleQuestionsResponse,
  ConsoleRole,
  ConsoleSafetyLogItem,
  ConsoleSafetyLogResponse,
  ConsoleSourceDb,
  ConsoleUserDetailResponse,
  ConsoleUserRow,
  ConsoleUserSortField,
  ConsoleUsersResponse,
  ConsoleVerdictAuditFailure,
  ConsoleVerdictAuditResponse,
} from '../../src/types/consoleData.ts';
import {
  extractNormalizedUserAttribution,
  pickBestAttribution,
  scoreAttributionRichness,
  type SourceAttributionInput,
} from '../../config/sourceAttribution.ts';
import type {LanguageCode} from '../../src/types/divtara.ts';
import {getAiCostSummary} from '../ai/costControl.ts';
import {USD_TO_INR_RATE} from '../ask/traceBuilder.ts';
import {validateVerdictTextConsistency} from '../ask/verdictConsistency.ts';
import {extractExistingAttributionFromUserDoc} from '../auth/attributionServer.ts';
import {getIstDateString} from '../daily/ist.ts';
import {getAdminDb, getLegacyAdminDb, normalizeE164Phone} from '../firebaseAdmin.ts';
import {getAstroRuleById, saveAstroRule} from '../rules/store.ts';
import {listAllFunnelEvents} from '../surveys/service.ts';
import {
  buildConsoleDataCsv,
  maskAskItemForRole,
  maskUserDetailForRole,
  maskUserRowForRole,
} from './dataMasking.ts';

// ---------------------------------------------------------------------------
// Legacy DB (read-only) reachability probe — cached 5 minutes
// ---------------------------------------------------------------------------

let legacyReachableCache: {checkedAt: number; available: boolean} | null = null;
let legacyDbTestOverride: Firestore | null | undefined = undefined;

export function setLegacyAdminDbForTest(db: Firestore | null | undefined): void {
  legacyDbTestOverride = db;
  legacyReachableCache = null;
}

function resolveLegacyReadOnlyDb(): Firestore | null {
  if (legacyDbTestOverride !== undefined) {
    return legacyDbTestOverride;
  }
  return getLegacyAdminDb();
}

export async function isLegacyDbReachable(): Promise<boolean> {
  const now = Date.now();
  if (legacyReachableCache && now - legacyReachableCache.checkedAt < 5 * 60 * 1000) {
    return legacyReachableCache.available;
  }
  const legacyDb = resolveLegacyReadOnlyDb();
  if (!legacyDb) {
    legacyReachableCache = {checkedAt: now, available: false};
    return false;
  }
  try {
    const probe = legacyDb.collection('users').limit(1).get();
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('legacy_probe_timeout')), 2500)
    );
    await Promise.race([probe, timeout]);
    legacyReachableCache = {checkedAt: now, available: true};
    return true;
  } catch {
    legacyReachableCache = {checkedAt: now, available: false};
    return false;
  }
}

// ---------------------------------------------------------------------------
// Helpers: test-account filter, timestamps, cursors, document normalizers
// ---------------------------------------------------------------------------

export function isQaTestAccount(uid: string | null | undefined, raw?: Record<string, unknown>): boolean {
  const cleanUid = String(uid ?? '').trim().toLowerCase();
  if (
    cleanUid.startsWith('qa_') ||
    cleanUid.startsWith('test_') ||
    cleanUid.startsWith('smoke_')
  ) {
    return true;
  }
  if (raw && raw.isTestAccount === true) {
    return true;
  }
  return false;
}

function toIsoStringSafe(value: unknown): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return '';
    return trimmed;
  }
  if (value && typeof value === 'object') {
    const asTs = value as {toDate?: () => Date; seconds?: number; _seconds?: number};
    if (typeof asTs.toDate === 'function') {
      try {
        return asTs.toDate().toISOString();
      } catch {
        return '';
      }
    }
    const sec = typeof asTs.seconds === 'number' ? asTs.seconds : asTs._seconds;
    if (typeof sec === 'number') {
      return new Date(sec * 1000).toISOString();
    }
  }
  return '';
}

function getIstStartOfDayIso(daysAgo = 0): string {
  const now = new Date();
  const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  const istDate = new Date(istMs);
  istDate.setUTCDate(istDate.getUTCDate() - daysAgo);
  istDate.setUTCHours(0, 0, 0, 0);
  const utcStartMs = istDate.getTime() - 5.5 * 60 * 60 * 1000;
  return new Date(utcStartMs).toISOString();
}

function normalizeDateBound(input: string | undefined, endOfDay: boolean): string | null {
  const raw = String(input ?? '').trim();
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return endOfDay ? `${raw}T23:59:59.999Z` : `${raw}T00:00:00.000Z`;
  }
  const parsed = Date.parse(raw);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString();
}

interface CursorPayload {
  createdAt: string;
  id: string;
  sourceDb?: ConsoleSourceDb;
  offset?: number;
}

export function encodeConsoleCursor(payload: CursorPayload): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodeConsoleCursor(cursor: string | undefined): CursorPayload | null {
  if (!cursor || typeof cursor !== 'string') return null;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as Partial<CursorPayload>;
    if (typeof parsed.createdAt === 'string' && typeof parsed.id === 'string') {
      return {
        createdAt: parsed.createdAt,
        id: parsed.id,
        sourceDb: parsed.sourceDb === 'beta1' ? 'beta1' : 'prod',
        ...(typeof parsed.offset === 'number' && Number.isFinite(parsed.offset) && parsed.offset >= 0
          ? {offset: Math.floor(parsed.offset)}
          : {}),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function formatLanguageLabel(code: string): string {
  const lower = code.trim().toLowerCase();
  if (lower === 'hi' || lower === 'hindi') return 'Hindi';
  if (lower === 'hinglish') return 'Hinglish';
  if (lower === 'en' || lower === 'english') return 'English';
  return lower || 'Unknown';
}

function formatAreaLabel(area: string): string {
  const map: Record<string, string> = {
    career: 'Career & Work',
    work: 'Career & Work',
    marriage: 'Marriage & Love',
    relationships: 'Marriage & Love',
    love: 'Marriage & Love',
    money: 'Money & Finance',
    finance: 'Money & Finance',
    health: 'Health & Energy',
    'health-general': 'Health & Energy',
    family: 'Family & Home',
    education: 'Education',
    travel: 'Travel & Relocation',
    property: 'Property & Assets',
    timing: 'Timing & Decisions',
    general: 'General Guidance',
    off_topic: 'Off-topic / Redirect',
  };
  const key = area.trim().toLowerCase();
  return map[key] || (key ? key.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : 'General');
}

function extractUserBirthTime(data: Record<string, unknown>): string {
  const timeKnown = data.birthTimeKnown;
  const confidence = String(data.timeConfidence ?? '').trim().toLowerCase();
  const rawTime = String(data.birthTime ?? '').trim();
  if (timeKnown === false || confidence === 'unknown' || !rawTime) {
    return 'unknown';
  }
  return rawTime;
}

function extractAttributionFromUserData(
  data: Record<string, unknown>
): SourceAttributionInput | null {
  return extractExistingAttributionFromUserDoc(data);
}

function getRawPhoneFromUserData(data: Record<string, unknown>): string {
  return String(data.phone ?? data.phoneNumber ?? '').trim();
}

function getDocSignedUpAtIso(data: Record<string, unknown>): string {
  return (
    toIsoStringSafe(data.createdAt) ||
    toIsoStringSafe(data.signedUpAt) ||
    toIsoStringSafe(data.lastPhoneLoginAt) ||
    toIsoStringSafe(data.updatedAt) ||
    ''
  );
}

function getDocLastActiveAtIso(data: Record<string, unknown>, fallbackSignedUpAt: string): string {
  const candidates = [
    toIsoStringSafe(data.lastActiveAt),
    toIsoStringSafe(data.updatedAt),
    toIsoStringSafe(data.lastPhoneLoginAt),
    fallbackSignedUpAt,
  ].filter(Boolean);
  if (candidates.length === 0) return '';
  candidates.sort((a, b) => b.localeCompare(a));
  return candidates[0];
}

function scoreUserDocPrimaryness(data: Record<string, unknown>): number {
  let score = 0;
  if (data.onboardingCompleted === true) score += 100;
  if (String(data.name ?? data.displayName ?? '').trim()) score += 40;
  if (String(data.birthDate ?? data.dob ?? '').trim()) score += 40;
  if (data.consent && typeof data.consent === 'object') score += 20;
  const attr = extractAttributionFromUserData(data);
  if (attr) score += 15 + Math.min(35, scoreAttributionRichness(attr));
  if (toIsoStringSafe(data.createdAt)) score += 10;
  return score;
}

interface GroupedPersonUser {
  groupKey: string;
  primaryUid: string;
  uids: string[];
  mergedData: Record<string, unknown>;
  bestDocAttribution: SourceAttributionInput | null;
  signedUpAt: string;
  lastActiveAt: string;
  isTestAccount: boolean;
}

/**
 * Strictly read-only in-memory grouping of user documents by normalized E.164 phone number.
 * Never mutates or merges any Firestore documents.
 */
function groupUserDocsByPhone(
  rawDocs: Array<{id: string; data: Record<string, unknown>}>,
  includeTestData: boolean
): GroupedPersonUser[] {
  const buckets = new Map<string, Array<{id: string; data: Record<string, unknown>}>>();

  for (const entry of rawDocs) {
    if (!includeTestData && isQaTestAccount(entry.id, entry.data)) {
      continue;
    }
    const rawPhone = getRawPhoneFromUserData(entry.data);
    const normPhone = rawPhone ? normalizeE164Phone(rawPhone) : null;
    const groupKey = normPhone ? `phone:${normPhone}` : `uid:${entry.id}`;
    const list = buckets.get(groupKey);
    if (list) {
      list.push(entry);
    } else {
      buckets.set(groupKey, [entry]);
    }
  }

  const grouped: GroupedPersonUser[] = [];
  for (const [groupKey, docs] of buckets.entries()) {
    const sorted = [...docs].sort((a, b) => {
      const scoreDiff = scoreUserDocPrimaryness(b.data) - scoreUserDocPrimaryness(a.data);
      if (scoreDiff !== 0) return scoreDiff;
      const ca = getDocSignedUpAtIso(a.data) || '9999';
      const cb = getDocSignedUpAtIso(b.data) || '9999';
      return ca.localeCompare(cb) || a.id.localeCompare(b.id);
    });

    const primary = sorted[0];
    const mergedData: Record<string, unknown> = {...primary.data};
    const uids = Array.from(new Set(sorted.map((d) => d.id)));

    let earliestSignedUp = '';
    let latestActive = '';
    let anyTestAccount = false;
    const attrCandidates: Array<SourceAttributionInput | null> = [];

    for (const d of sorted) {
      if (isQaTestAccount(d.id, d.data)) anyTestAccount = true;
      attrCandidates.push(extractAttributionFromUserData(d.data));

      const sAt = getDocSignedUpAtIso(d.data);
      if (sAt && (!earliestSignedUp || sAt < earliestSignedUp)) {
        earliestSignedUp = sAt;
      }
      const lAt = getDocLastActiveAtIso(d.data, sAt);
      if (lAt && (!latestActive || lAt > latestActive)) {
        latestActive = lAt;
      }

      // Backfill blank display fields from sibling docs in memory only
      if (!String(mergedData.name ?? mergedData.displayName ?? '').trim()) {
        const siblingName = String(d.data.name ?? d.data.displayName ?? '').trim();
        if (siblingName) mergedData.name = siblingName;
      }
      if (!getRawPhoneFromUserData(mergedData)) {
        const siblingPhone = getRawPhoneFromUserData(d.data);
        if (siblingPhone) mergedData.phone = siblingPhone;
      }
      if (!String(mergedData.birthDate ?? mergedData.dob ?? '').trim()) {
        const siblingDob = String(d.data.birthDate ?? d.data.dob ?? '').trim();
        if (siblingDob) mergedData.birthDate = siblingDob;
      }
      if (!String(mergedData.birthPlace ?? mergedData.birthCity ?? mergedData.placeOfBirth ?? '').trim()) {
        const siblingPlace = String(d.data.birthPlace ?? d.data.birthCity ?? d.data.placeOfBirth ?? '').trim();
        if (siblingPlace) mergedData.birthPlace = siblingPlace;
      }
      if (extractUserBirthTime(mergedData) === 'unknown' && extractUserBirthTime(d.data) !== 'unknown') {
        mergedData.birthTime = d.data.birthTime;
        mergedData.birthTimeKnown = d.data.birthTimeKnown;
        mergedData.timeConfidence = d.data.timeConfidence;
      }
      if (!String(mergedData.gender ?? '').trim()) {
        const siblingGender = String(d.data.gender ?? '').trim();
        if (siblingGender) mergedData.gender = siblingGender;
      }
      if (!String(mergedData.language ?? '').trim() && String(d.data.language ?? '').trim()) {
        mergedData.language = d.data.language;
      }
    }

    const bestDocAttribution = pickBestAttribution(attrCandidates);
    grouped.push({
      groupKey,
      primaryUid: primary.id,
      uids,
      mergedData,
      bestDocAttribution,
      signedUpAt: earliestSignedUp,
      lastActiveAt: latestActive || earliestSignedUp,
      isTestAccount: anyTestAccount,
    });
  }

  return grouped;
}

function normalizeUserRow(
  uid: string,
  data: Record<string, unknown>,
  sourceDb: ConsoleSourceDb,
  enrichment?: {
    questionsCount?: number;
    familyMembersCount?: number;
    purchasesCount?: number;
    revenueInr?: number;
    fallbackAttribution?: SourceAttributionInput | null;
    bestDocAttribution?: SourceAttributionInput | null;
    signedUpAtOverride?: string;
    lastActiveAtOverride?: string;
    isTestAccountOverride?: boolean;
  }
): ConsoleUserRow {
  const birthPlace =
    String(data.birthPlace ?? data.birthCity ?? data.placeOfBirth ?? '').trim() || '—';
  const dob = String(data.birthDate ?? data.dob ?? '').trim() || '—';
  const signedUpAt = enrichment?.signedUpAtOverride ?? getDocSignedUpAtIso(data);
  const lastActiveAt =
    enrichment?.lastActiveAtOverride ?? getDocLastActiveAtIso(data, signedUpAt);

  const docAttr =
    enrichment?.bestDocAttribution !== undefined
      ? enrichment.bestDocAttribution
      : extractAttributionFromUserData(data);
  const attrInput = pickBestAttribution([docAttr, enrichment?.fallbackAttribution ?? null]);
  const attr = extractNormalizedUserAttribution(attrInput, {
    createdAt: signedUpAt || undefined,
  });

  return {
    uid,
    sourceDb,
    name: String(data.name ?? data.displayName ?? '').trim() || '—',
    phone: getRawPhoneFromUserData(data) || '—',
    dob,
    birthTime: extractUserBirthTime(data),
    birthPlace,
    gender: String(data.gender ?? '').trim() || '—',
    language: String(data.language ?? 'hinglish').trim().toLowerCase() || 'hinglish',
    signedUpAt,
    lastActiveAt,
    questionsCount: enrichment?.questionsCount ?? 0,
    familyMembersCount: enrichment?.familyMembersCount ?? 0,
    source: attr.source,
    campaign: attr.campaign,
    adName: attr.adName,
    landingPage: attr.landingPage,
    purchasesCount: enrichment?.purchasesCount ?? 0,
    revenueInr: Math.round((enrichment?.revenueInr ?? 0) * 100) / 100,
    isTestAccount: enrichment?.isTestAccountOverride ?? isQaTestAccount(uid, data),
  };
}

function normalizeFamilyMember(
  id: string,
  data: Record<string, unknown>
): ConsoleFamilyMemberDetail {
  const confidence = String(data.timeConfidence ?? '').trim().toLowerCase();
  const rawTime = String(data.birthTime ?? '').trim();
  const birthTime =
    data.birthTimeKnown === false || confidence === 'unknown' || !rawTime
      ? 'unknown'
      : rawTime;

  return {
    id,
    name: String(data.name ?? '').trim() || '—',
    relation: String(data.relation ?? data.relationship ?? 'Family').trim() || 'Family',
    dob: String(data.birthDate ?? data.dob ?? '').trim() || '—',
    birthTime,
    birthPlace: String(data.birthPlace ?? data.birthCity ?? '').trim() || '—',
    gender: String(data.gender ?? '').trim() || '—',
    timeConfidence: confidence || (birthTime === 'unknown' ? 'unknown' : 'exact'),
  };
}

function normalizeAskItem(
  id: string,
  data: Record<string, unknown>,
  sourceDb: ConsoleSourceDb,
  userLookup?: {name: string; phone: string}
): ConsoleAskThreadItem {
  const answer =
    data.answer && typeof data.answer === 'object'
      ? (data.answer as AskAnswerParts)
      : null;
  const safetyResponse =
    data.safetyResponse && typeof data.safetyResponse === 'object'
      ? (data.safetyResponse as SafetyResponseUi)
      : null;
  const rawArea =
    String(
      data.rulesArea ??
        answer?.lifeArea ??
        data.pillar ??
        data.topic ??
        'general'
    )
      .trim()
      .toLowerCase() || 'general';
  const verdict =
    typeof answer?.verdictChip === 'string' && answer.verdictChip.trim()
      ? answer.verdictChip.trim()
      : data.safetyRedirect === true || data.safetyIntercepted === true
        ? 'Safety redirect'
        : data.offTopic === true
          ? 'Off-topic'
          : null;

  const rawRating = data.userRating;
  const userRating =
    rawRating === 'accurate' || rawRating === 'partly' || rawRating === 'not_really'
      ? rawRating
      : null;

  const safetyKindRaw = data.safetyKind;
  const safetyKind =
    safetyKindRaw === 'crisis_self_harm' || safetyKindRaw === 'medical_symptom'
      ? safetyKindRaw
      : null;

  const answerTrace =
    data.answerTrace && typeof data.answerTrace === 'object'
      ? (data.answerTrace as AskAnswerTrace)
      : null;
  const consoleFeedback =
    data.consoleFeedback && typeof data.consoleFeedback === 'object'
      ? (data.consoleFeedback as ConsoleAskAnswerFeedback)
      : null;

  const costUsd =
    typeof data.costUsd === 'number' && Number.isFinite(data.costUsd)
      ? data.costUsd
      : typeof answerTrace?.generation?.costUsd === 'number'
        ? answerTrace.generation.costUsd
        : null;
  const costInr =
    typeof answerTrace?.generation?.costInr === 'number' && Number.isFinite(answerTrace.generation.costInr)
      ? answerTrace.generation.costInr
      : costUsd !== null
        ? Math.round(costUsd * USD_TO_INR_RATE * 10000) / 10000
        : null;

  const rulesMatchedCount =
    answerTrace && typeof answerTrace.rules?.matchedCount === 'number'
      ? answerTrace.rules.matchedCount
      : null;
  const engineVerdict =
    answerTrace && typeof answerTrace.rules?.engineVerdict === 'string'
      ? answerTrace.rules.engineVerdict
      : null;
  const llmVerdict =
    answerTrace && typeof answerTrace.rules?.llmVerdict === 'string'
      ? answerTrace.rules.llmVerdict
      : verdict;
  const verdictAgreement =
    answerTrace && typeof answerTrace.rules?.agreement === 'boolean'
      ? answerTrace.rules.agreement
      : null;
  const validationPassed =
    answerTrace && typeof answerTrace.validation?.allPassed === 'boolean'
      ? answerTrace.validation.allPassed
      : null;

  return {
    id: typeof data.id === 'string' && data.id ? data.id : id,
    uid: typeof data.uid === 'string' ? data.uid : 'unknown',
    sourceDb,
    userName: userLookup?.name || '—',
    userPhone: userLookup?.phone || '—',
    forProfileId: typeof data.forProfileId === 'string' && data.forProfileId ? data.forProfileId : 'self',
    forProfileName:
      typeof data.forProfileName === 'string' && data.forProfileName.trim()
        ? data.forProfileName.trim()
        : 'You',
    question: typeof data.question === 'string' ? data.question : '',
    area: rawArea,
    pillar: typeof data.pillar === 'string' ? data.pillar : null,
    language: String(data.language ?? 'hinglish').trim().toLowerCase() || 'hinglish',
    verdict,
    answer,
    redirectMessage: typeof data.redirectMessage === 'string' ? data.redirectMessage : null,
    model:
      typeof data.writerModel === 'string' && data.writerModel
        ? data.writerModel
        : typeof data.astroModel === 'string' && data.astroModel
          ? data.astroModel
          : String(data.source ?? '—'),
    latencyMs: typeof data.latencyMs === 'number' && Number.isFinite(data.latencyMs) ? data.latencyMs : null,
    costUsd,
    userRating,
    userRatingComment: typeof data.userRatingComment === 'string' ? data.userRatingComment : null,
    offTopic: data.offTopic === true,
    offTopicReason: typeof data.offTopicReason === 'string' ? data.offTopicReason : null,
    safetyIntercepted: data.safetyIntercepted === true,
    safetyRedirect: data.safetyRedirect === true || data.safetyIntercepted === true,
    safetyKind,
    safetyResponse,
    answerTrace,
    consoleFeedback,
    rulesMatchedCount,
    engineVerdict,
    llmVerdict,
    verdictAgreement,
    validationPassed,
    costInr,
    createdAt: toIsoStringSafe(data.createdAt),
  };
}

async function safeCount(query: FirebaseFirestore.Query): Promise<number> {
  try {
    const agg = await query.count().get();
    return Number(agg.data().count ?? 0);
  } catch {
    return 0;
  }
}

async function batchLookupUsers(
  db: Firestore,
  uids: string[]
): Promise<Map<string, {name: string; phone: string}>> {
  const unique = Array.from(new Set(uids.filter((u) => u && u !== 'anonymous' && u !== 'unknown')));
  const map = new Map<string, {name: string; phone: string}>();
  if (unique.length === 0) return map;

  const chunkSize = 50;
  for (let i = 0; i < unique.length; i += chunkSize) {
    const chunk = unique.slice(i, i + chunkSize);
    const refs = chunk.map((uid) => db.collection('users').doc(uid));
    try {
      const docs = await db.getAll(...refs);
      for (const doc of docs) {
        if (!doc.exists) continue;
        const data = (doc.data() ?? {}) as Record<string, unknown>;
        map.set(doc.id, {
          name: String(data.name ?? data.displayName ?? '').trim() || '—',
          phone: String(data.phone ?? data.phoneNumber ?? '').trim() || '—',
        });
      }
    } catch {
      // Best-effort parallel doc gets if getAll is unavailable
      const fallback = await Promise.all(refs.map((r) => r.get().catch(() => null)));
      for (const doc of fallback) {
        if (!doc || !doc.exists) continue;
        const data = (doc.data() ?? {}) as Record<string, unknown>;
        map.set(doc.id, {
          name: String(data.name ?? data.displayName ?? '').trim() || '—',
          phone: String(data.phone ?? data.phoneNumber ?? '').trim() || '—',
        });
      }
    }
  }
  return map;
}

async function getActiveDatabases(includeBeta1: boolean): Promise<Array<{db: Firestore; sourceDb: ConsoleSourceDb}>> {
  const list: Array<{db: Firestore; sourceDb: ConsoleSourceDb}> = [
    {db: getAdminDb(), sourceDb: 'prod'},
  ];
  if (includeBeta1) {
    const reachable = await isLegacyDbReachable();
    const legacy = resolveLegacyReadOnlyDb();
    if (reachable && legacy) {
      list.push({db: legacy, sourceDb: 'beta1'});
    }
  }
  return list;
}

// ---------------------------------------------------------------------------
// 1. OVERVIEW (uses .count().get() aggregations + bounded .select() sample)
// ---------------------------------------------------------------------------

export async function getConsoleDataOverview(options: {
  includeTestData?: boolean;
  includeBeta1?: boolean;
}): Promise<ConsoleOverviewResponse> {
  const includeTestData = options.includeTestData === true;
  const includeBeta1 = options.includeBeta1 === true;
  const dbs = await getActiveDatabases(includeBeta1);

  const todayStartIso = getIstStartOfDayIso(0);
  const weekStartIso = getIstStartOfDayIso(6);

  let totalUsers = 0;
  let newUsersToday = 0;
  let newUsers7d = 0;
  let questionsAll = 0;
  let questionsToday = 0;
  let questions7d = 0;
  let unknownBirthTimesCount = 0;
  let safetyRedirectsCount = 0;

  const areaCounts = new Map<string, number>();
  const langCounts = new Map<string, number>();
  const ratingBreakdown = {accurate: 0, partly: 0, not_really: 0};
  let costSum = 0;
  let costSampleSize = 0;

  for (const {db} of dbs) {
    const usersCol = db.collection('users');
    const asksCol = db.collection('asks');

    // Aggregation counts (zero document body reads)
    const [
      uAll,
      uToday,
      u7d,
      uUnknownTimeFalse,
      uUnknownTimeEmpty,
      qAll,
      qToday,
      q7d,
      qSafetyFlag,
    ] = await Promise.all([
      safeCount(usersCol),
      safeCount(usersCol.where('createdAt', '>=', todayStartIso)),
      safeCount(usersCol.where('createdAt', '>=', weekStartIso)),
      safeCount(usersCol.where('birthTimeKnown', '==', false)),
      safeCount(usersCol.where('timeConfidence', '==', 'unknown')),
      safeCount(asksCol),
      safeCount(asksCol.where('createdAt', '>=', todayStartIso)),
      safeCount(asksCol.where('createdAt', '>=', weekStartIso)),
      safeCount(asksCol.where('safetyRedirect', '==', true)),
    ]);

    let qaUsersAll = 0;
    let qaUsersToday = 0;
    let qaUsers7d = 0;
    let qaAsksAll = 0;
    let qaAsksToday = 0;
    let qaAsks7d = 0;

    if (!includeTestData) {
      // Bounded .select() scan for qa_ exclusions on small/medium collections and prefix count
      const [qaAsksCnt, qaUsersSample, qaAsksRecentSample] = await Promise.all([
        safeCount(asksCol.where('uid', '>=', 'qa_').where('uid', '<', 'qa`')),
        usersCol.select('createdAt', 'birthTimeKnown', 'timeConfidence', 'birthTime').orderBy('createdAt', 'desc').limit(500).get().catch(() => null),
        asksCol.select('uid', 'createdAt', 'safetyRedirect', 'safetyIntercepted').orderBy('createdAt', 'desc').limit(500).get().catch(() => null),
      ]);
      qaAsksAll = qaAsksCnt;

      if (qaUsersSample) {
        let sampleQaUnknown = 0;
        for (const doc of qaUsersSample.docs) {
          const d = (doc.data() ?? {}) as Record<string, unknown>;
          if (!isQaTestAccount(doc.id, d)) continue;
          qaUsersAll += 1;
          const ts = toIsoStringSafe(d.createdAt);
          if (ts >= todayStartIso) qaUsersToday += 1;
          if (ts >= weekStartIso) qaUsers7d += 1;
          if (d.birthTimeKnown === false || String(d.timeConfidence ?? '').toLowerCase() === 'unknown') {
            sampleQaUnknown += 1;
          }
        }
        unknownBirthTimesCount += Math.max(0, Math.max(uUnknownTimeFalse, uUnknownTimeEmpty) - sampleQaUnknown);
      } else {
        unknownBirthTimesCount += Math.max(uUnknownTimeFalse, uUnknownTimeEmpty);
      }

      if (qaAsksRecentSample) {
        let sampleQaSafety = 0;
        for (const doc of qaAsksRecentSample.docs) {
          const d = (doc.data() ?? {}) as Record<string, unknown>;
          if (!isQaTestAccount(String(d.uid ?? ''), d)) continue;
          const ts = toIsoStringSafe(d.createdAt);
          if (ts >= todayStartIso) qaAsksToday += 1;
          if (ts >= weekStartIso) qaAsks7d += 1;
          if (d.safetyRedirect === true || d.safetyIntercepted === true) {
            sampleQaSafety += 1;
          }
        }
        safetyRedirectsCount += Math.max(0, qSafetyFlag - sampleQaSafety);
      } else {
        safetyRedirectsCount += qSafetyFlag;
      }
    } else {
      unknownBirthTimesCount += Math.max(uUnknownTimeFalse, uUnknownTimeEmpty);
      safetyRedirectsCount += qSafetyFlag;
    }

    totalUsers += Math.max(0, uAll - qaUsersAll);
    newUsersToday += Math.max(0, uToday - qaUsersToday);
    newUsers7d += Math.max(0, u7d - qaUsers7d);
    questionsAll += Math.max(0, qAll - qaAsksAll);
    questionsToday += Math.max(0, qToday - qaAsksToday);
    questions7d += Math.max(0, q7d - qaAsks7d);

    // Bounded .select() read of latest 500 asks for area split, language split, rating & avg cost
    const askSampleSnap = await asksCol
      .select(
        'uid',
        'rulesArea',
        'pillar',
        'topic',
        'language',
        'userRating',
        'costUsd',
        'safetyRedirect',
        'safetyIntercepted'
      )
      .orderBy('createdAt', 'desc')
      .limit(500)
      .get()
      .catch(() => null);

    if (askSampleSnap) {
      for (const doc of askSampleSnap.docs) {
        const d = (doc.data() ?? {}) as Record<string, unknown>;
        if (!includeTestData && isQaTestAccount(String(d.uid ?? ''), d)) {
          continue;
        }
        const area =
          String(d.rulesArea ?? d.pillar ?? d.topic ?? 'general').trim().toLowerCase() || 'general';
        areaCounts.set(area, (areaCounts.get(area) ?? 0) + 1);

        const lang = String(d.language ?? 'hinglish').trim().toLowerCase() || 'hinglish';
        langCounts.set(lang, (langCounts.get(lang) ?? 0) + 1);

        if (d.userRating === 'accurate') ratingBreakdown.accurate += 1;
        else if (d.userRating === 'partly') ratingBreakdown.partly += 1;
        else if (d.userRating === 'not_really') ratingBreakdown.not_really += 1;

        if (typeof d.costUsd === 'number' && Number.isFinite(d.costUsd) && d.costUsd > 0) {
          costSum += d.costUsd;
          costSampleSize += 1;
        }
      }
    }

    // Fallback to aiUsage daily rollups (max 30 docs) if individual asks don't have costUsd yet
    if (costSampleSize === 0) {
      const usageSnap = await db
        .collection('aiUsage')
        .limit(30)
        .get()
        .catch(() => null);
      if (usageSnap) {
        for (const doc of usageSnap.docs) {
          const d = (doc.data() ?? {}) as Record<string, unknown>;
          const totalCost = typeof d.totalCostUsd === 'number' ? d.totalCostUsd : 0;
          const totalCalls = typeof d.totalCalls === 'number' ? d.totalCalls : 0;
          if (totalCost > 0 && totalCalls > 0) {
            costSum += totalCost;
            costSampleSize += totalCalls;
          }
        }
      }
    }
  }

  const questionsByArea: ConsoleCountBreakdown[] = Array.from(areaCounts.entries())
    .map(([key, count]) => ({key, label: formatAreaLabel(key), count}))
    .sort((a, b) => b.count - a.count);

  const languageSplit: ConsoleCountBreakdown[] = Array.from(langCounts.entries())
    .map(([key, count]) => ({key, label: formatLanguageLabel(key), count}))
    .sort((a, b) => b.count - a.count);

  const ratedQuestionsCount =
    ratingBreakdown.accurate + ratingBreakdown.partly + ratingBreakdown.not_really;
  // Weighted 1..5 scale: accurate = 5, partly = 3, not_really = 1
  const avgRatingScore =
    ratedQuestionsCount > 0
      ? Number(
          (
            (ratingBreakdown.accurate * 5 +
              ratingBreakdown.partly * 3 +
              ratingBreakdown.not_really * 1) /
            ratedQuestionsCount
          ).toFixed(2)
        )
      : null;

  const avgCostPerQuestionUsd =
    costSampleSize > 0 ? Number((costSum / costSampleSize).toFixed(6)) : null;

  const todayIst = getIstDateString(new Date());
  let launchHealth = {
    dateIst: todayIst,
    asksToday: questionsToday,
    failuresToday: 0,
    geminiCostInrToday: 0,
    otpsSentToday: 0,
    globalSoftAlert: false,
    softAlertMessage: null as string | null,
  };
  try {
    const [aiCost, funnelEvents] = await Promise.all([
      getAiCostSummary({now: new Date()}).catch(() => null),
      listAllFunnelEvents().catch(() => []),
    ]);
    const todayEvents = funnelEvents.filter((ev) => ev.dateIst === todayIst);
    const failuresToday = todayEvents.filter(
      (ev) =>
        ev.event === 'ask_failed' ||
        ev.event === 'client_error' ||
        ev.event === 'onboarding_save_failed' ||
        ev.event === 'payment_failed'
    ).length;
    const otpsSentToday = todayEvents.filter((ev) => ev.event === 'otp_sent').length;
    launchHealth = {
      dateIst: todayIst,
      asksToday: questionsToday,
      failuresToday,
      geminiCostInrToday: aiCost ? Number(aiCost.todayCostInr.toFixed(2)) : 0,
      otpsSentToday,
      globalSoftAlert: Boolean(aiCost?.globalSoftAlert),
      softAlertMessage: aiCost?.softAlertMessage ?? null,
    };
  } catch {
    // Non-fatal: keep baseline launchHealth
  }

  return {
    generatedAt: new Date().toISOString(),
    includeTestData,
    includeBeta1,
    totalUsers,
    newUsersToday,
    newUsers7d,
    questionsToday,
    questions7d,
    questionsAll,
    questionsByArea,
    languageSplit,
    avgRatingScore,
    ratedQuestionsCount,
    ratingBreakdown,
    avgCostPerQuestionUsd,
    costSampleSize,
    unknownBirthTimesCount,
    safetyRedirectsCount,
    launchHealth,
  };
}

// ---------------------------------------------------------------------------
// 2. USERS LIST (cursor pagination, 50/page, server-side role masking)
// ---------------------------------------------------------------------------

export interface ListUsersParams {
  role: ConsoleRole;
  cursor?: string;
  pageSize?: number;
  search?: string;
  from?: string;
  to?: string;
  language?: string;
  source?: string;
  campaign?: string;
  sortBy?: ConsoleUserSortField;
  sortDir?: 'asc' | 'desc';
  includeTestData?: boolean;
  includeBeta1?: boolean;
}

async function fetchUserPurchaseStatsAndFallbackAttr(
  db: Firestore,
  uids: string | string[],
  needsAttrFallback: boolean
): Promise<{
  purchasesCount: number;
  revenueInr: number;
  fallbackAttribution: SourceAttributionInput | null;
}> {
  const uidList = Array.from(
    new Set((Array.isArray(uids) ? uids : [uids]).map((u) => u.trim()).filter(Boolean))
  );
  if (uidList.length === 0) {
    return {purchasesCount: 0, revenueInr: 0, fallbackAttribution: null};
  }

  const [purchaseSnaps, eventSnaps] = await Promise.all([
    Promise.all(
      uidList.map((uid) =>
        db
          .collection('purchases')
          .where('uid', '==', uid)
          .limit(100)
          .get()
          .catch(() => null)
      )
    ),
    needsAttrFallback
      ? Promise.all(
          uidList.map((uid) =>
            db
              .collection('analyticsEvents')
              .where('uid', '==', uid)
              .limit(15)
              .get()
              .catch(() => null)
          )
        )
      : Promise.resolve([]),
  ]);

  let purchasesCount = 0;
  let revenueInr = 0;
  const seenPurchaseIds = new Set<string>();
  const purchaseAttrs: SourceAttributionInput[] = [];

  for (const snap of purchaseSnaps) {
    if (!snap) continue;
    for (const d of snap.docs) {
      if (seenPurchaseIds.has(d.id)) continue;
      seenPurchaseIds.add(d.id);
      const data = (d.data() ?? {}) as Record<string, unknown>;
      const attr = extractAttributionFromUserData(data);
      if (attr) purchaseAttrs.push(attr);
      const status = String(data.status ?? '').trim().toLowerCase();
      if (status === 'paid') {
        purchasesCount += 1;
        const amt =
          typeof data.amountInr === 'number' && Number.isFinite(data.amountInr)
            ? data.amountInr
            : typeof data.amountPaise === 'number' && Number.isFinite(data.amountPaise)
              ? data.amountPaise / 100
              : 0;
        revenueInr += amt;
      }
    }
  }

  const allEventDocs: FirebaseFirestore.QueryDocumentSnapshot[] = [];
  for (const snap of eventSnaps) {
    if (snap) allEventDocs.push(...snap.docs);
  }
  const eventAttrs: SourceAttributionInput[] = [];
  if (allEventDocs.length > 0) {
    allEventDocs.sort((a, b) => {
      const ta = toIsoStringSafe((a.data() as Record<string, unknown>)?.createdAt);
      const tb = toIsoStringSafe((b.data() as Record<string, unknown>)?.createdAt);
      return ta.localeCompare(tb);
    });
    for (const d of allEventDocs) {
      const attr = extractAttributionFromUserData((d.data() ?? {}) as Record<string, unknown>);
      if (attr) eventAttrs.push(attr);
    }
  }

  return {
    purchasesCount,
    revenueInr: Math.round(revenueInr * 100) / 100,
    fallbackAttribution: pickBestAttribution([...eventAttrs, ...purchaseAttrs]),
  };
}

async function countAsksAndMembersForUids(
  db: Firestore,
  uids: string[]
): Promise<{questionsCount: number; familyMembersCount: number}> {
  const uniqueUids = Array.from(new Set(uids.filter(Boolean)));
  if (uniqueUids.length === 0) return {questionsCount: 0, familyMembersCount: 0};
  const counts = await Promise.all(
    uniqueUids.map(async (uid) => {
      const [qCnt, mCnt] = await Promise.all([
        safeCount(db.collection('asks').where('uid', '==', uid)),
        safeCount(db.collection('users').doc(uid).collection('members')),
      ]);
      return {qCnt, mCnt};
    })
  );
  return {
    questionsCount: counts.reduce((sum, c) => sum + c.qCnt, 0),
    familyMembersCount: counts.reduce((sum, c) => sum + c.mCnt, 0),
  };
}

function sortConsoleUserRows(
  rows: ConsoleUserRow[],
  sortBy?: ConsoleUserSortField,
  sortDir: 'asc' | 'desc' = 'desc'
): ConsoleUserRow[] {
  const field: ConsoleUserSortField = sortBy ?? 'signedUpAt';
  const dir = sortDir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    switch (field) {
      case 'source':
        return a.source.localeCompare(b.source) * dir || b.signedUpAt.localeCompare(a.signedUpAt);
      case 'campaign':
        return a.campaign.localeCompare(b.campaign) * dir || b.signedUpAt.localeCompare(a.signedUpAt);
      case 'questionsCount':
        return (a.questionsCount - b.questionsCount) * dir || b.signedUpAt.localeCompare(a.signedUpAt);
      case 'purchasesCount':
        return (a.purchasesCount - b.purchasesCount) * dir || b.signedUpAt.localeCompare(a.signedUpAt);
      case 'revenueInr':
        return (a.revenueInr - b.revenueInr) * dir || b.signedUpAt.localeCompare(a.signedUpAt);
      case 'lastActiveAt':
        return a.lastActiveAt.localeCompare(b.lastActiveAt) * dir;
      case 'signedUpAt':
      default:
        return a.signedUpAt.localeCompare(b.signedUpAt) * dir || a.uid.localeCompare(b.uid);
    }
  });
}

async function fetchUserPageFromDb(
  db: Firestore,
  sourceDb: ConsoleSourceDb,
  params: ListUsersParams,
  cursorObj: CursorPayload | null,
  targetCount: number
): Promise<{
  rows: ConsoleUserRow[];
  nextCursor: CursorPayload | null;
  hasMore: boolean;
  availableSources: string[];
}> {
  const fromIso = normalizeDateBound(params.from, false);
  const toIso = normalizeDateBound(params.to, true);
  const langFilter = String(params.language ?? '').trim().toLowerCase();
  const sourceFilter = String(params.source ?? '').trim().toLowerCase();
  const campaignFilter = String(params.campaign ?? '').trim().toLowerCase();
  const searchRaw = String(params.search ?? '').trim().toLowerCase();
  const searchDigits = searchRaw.replace(/\D/g, '');
  const includeTestData = params.includeTestData === true;
  const hasSourceOrCampaignFilter =
    (Boolean(sourceFilter) && sourceFilter !== 'all') || Boolean(campaignFilter);

  // Bounded read of users so sibling docs sharing a phone number (including stub docs without createdAt)
  // are always grouped into a single row on read without touching Firestore records.
  const snap = await db.collection('users').limit(3000).get();
  const rawDocs = snap.docs.map((doc) => ({
    id: doc.id,
    data: (doc.data() ?? {}) as Record<string, unknown>,
  }));
  const groupedPeople = groupUserDocsByPhone(rawDocs, includeTestData);

  // Default order: newest signup first (tie-broken by primaryUid)
  groupedPeople.sort(
    (a, b) => b.signedUpAt.localeCompare(a.signedUpAt) || a.primaryUid.localeCompare(b.primaryUid)
  );

  const seenSources = new Set<string>();
  const filtered: Array<{
    person: GroupedPersonUser;
    row: ConsoleUserRow;
    preloadedPurchaseMeta?: {
      purchasesCount: number;
      revenueInr: number;
      fallbackAttribution: SourceAttributionInput | null;
    };
  }> = [];

  for (const person of groupedPeople) {
    if (fromIso && (!person.signedUpAt || person.signedUpAt < fromIso)) continue;
    if (toIso && (!person.signedUpAt || person.signedUpAt > toIso)) continue;

    let row = normalizeUserRow(person.primaryUid, person.mergedData, sourceDb, {
      bestDocAttribution: person.bestDocAttribution,
      signedUpAtOverride: person.signedUpAt,
      lastActiveAtOverride: person.lastActiveAt,
      isTestAccountOverride: person.isTestAccount,
    });

    if (langFilter && langFilter !== 'all' && row.language !== langFilter) {
      continue;
    }

    if (searchRaw) {
      const maskedForSearch = maskUserRowForRole(row, params.role);
      // Analyst can only search masked fields (initials / masked phone / uid) so raw PII cannot be oracle-probed
      const haystackName =
        params.role === 'analyst' ? maskedForSearch.name.toLowerCase() : row.name.toLowerCase();
      const haystackPhone =
        params.role === 'owner' ? row.phone.replace(/\D/g, '') : maskedForSearch.phone.toLowerCase();
      const matchName = haystackName.includes(searchRaw);
      const matchUid = person.uids.some((u) => u.toLowerCase().includes(searchRaw));
      const matchPhone =
        params.role === 'owner'
          ? searchDigits.length > 0 && haystackPhone.includes(searchDigits)
          : haystackPhone.includes(searchRaw) ||
            (searchDigits.length >= 2 &&
              row.phone.replace(/\D/g, '').endsWith(searchDigits) &&
              params.role === 'astrologer');
      if (!matchName && !matchUid && !matchPhone) {
        continue;
      }
    }

    let preloadedPurchaseMeta:
      | {
          purchasesCount: number;
          revenueInr: number;
          fallbackAttribution: SourceAttributionInput | null;
        }
      | undefined;

    // If filtering by source/campaign and user docs lack strong attribution, check fallback events/purchases
    if (hasSourceOrCampaignFilter && scoreAttributionRichness(person.bestDocAttribution) < 15) {
      preloadedPurchaseMeta = await fetchUserPurchaseStatsAndFallbackAttr(db, person.uids, true);
      if (preloadedPurchaseMeta.fallbackAttribution) {
        row = normalizeUserRow(person.primaryUid, person.mergedData, sourceDb, {
          bestDocAttribution: person.bestDocAttribution,
          fallbackAttribution: preloadedPurchaseMeta.fallbackAttribution,
          purchasesCount: preloadedPurchaseMeta.purchasesCount,
          revenueInr: preloadedPurchaseMeta.revenueInr,
          signedUpAtOverride: person.signedUpAt,
          lastActiveAtOverride: person.lastActiveAt,
          isTestAccountOverride: person.isTestAccount,
        });
      }
    }

    seenSources.add(row.source);

    if (sourceFilter && sourceFilter !== 'all' && row.source.toLowerCase() !== sourceFilter) {
      continue;
    }
    if (campaignFilter && !row.campaign.toLowerCase().includes(campaignFilter)) {
      continue;
    }

    filtered.push({person, row, preloadedPurchaseMeta});
  }

  // Resolve starting offset from cursor cleanly (zero duplicates, zero skipped rows)
  let startIndex = 0;
  if (cursorObj) {
    if (typeof cursorObj.offset === 'number') {
      startIndex = Math.min(filtered.length, Math.max(0, cursorObj.offset));
    } else {
      const exactIdx = filtered.findIndex(
        (item) => item.row.uid === cursorObj.id && item.row.signedUpAt === cursorObj.createdAt
      );
      if (exactIdx >= 0) {
        startIndex = exactIdx + 1;
      } else {
        const afterIdx = filtered.findIndex((item) => item.row.signedUpAt < cursorObj.createdAt);
        startIndex = afterIdx >= 0 ? afterIdx : filtered.length;
      }
    }
  }

  const pageSlice = filtered.slice(startIndex, startIndex + targetCount);
  const hasMore = startIndex + targetCount < filtered.length;
  const lastRow = pageSlice[pageSlice.length - 1]?.row;
  const nextCursor: CursorPayload | null =
    hasMore && lastRow
      ? {
          createdAt: lastRow.signedUpAt,
          id: lastRow.uid,
          sourceDb,
          offset: startIndex + pageSlice.length,
        }
      : null;

  // Enrich page rows (<= 50 grouped people) with summed counts, purchases, revenue, and fallback attribution across all sibling UIDs
  const enriched = await Promise.all(
    pageSlice.map(async ({person, preloadedPurchaseMeta}) => {
      const needsFallback = scoreAttributionRichness(person.bestDocAttribution) < 15;
      const [counts, purchaseMeta] = await Promise.all([
        countAsksAndMembersForUids(db, person.uids),
        preloadedPurchaseMeta
          ? Promise.resolve(preloadedPurchaseMeta)
          : fetchUserPurchaseStatsAndFallbackAttr(db, person.uids, needsFallback),
      ]);
      const fullRow = normalizeUserRow(person.primaryUid, person.mergedData, sourceDb, {
        bestDocAttribution: person.bestDocAttribution,
        questionsCount: counts.questionsCount,
        familyMembersCount: counts.familyMembersCount,
        purchasesCount: purchaseMeta.purchasesCount,
        revenueInr: purchaseMeta.revenueInr,
        fallbackAttribution: purchaseMeta.fallbackAttribution,
        signedUpAtOverride: person.signedUpAt,
        lastActiveAtOverride: person.lastActiveAt,
        isTestAccountOverride: person.isTestAccount,
      });
      seenSources.add(fullRow.source);
      return maskUserRowForRole(fullRow, params.role);
    })
  );

  const sorted =
    params.sortBy && (params.sortBy !== 'signedUpAt' || params.sortDir === 'asc')
      ? sortConsoleUserRows(enriched, params.sortBy, params.sortDir ?? 'desc')
      : enriched;

  return {
    rows: sorted,
    nextCursor,
    hasMore,
    availableSources: Array.from(seenSources).sort(),
  };
}

export async function listConsoleUsers(params: ListUsersParams): Promise<ConsoleUsersResponse> {
  const pageSize = Math.max(1, Math.min(params.pageSize ?? 50, 50));
  const cursorObj = decodeConsoleCursor(params.cursor);
  const dbs = await getActiveDatabases(params.includeBeta1 === true);

  if (dbs.length === 1) {
    const res = await fetchUserPageFromDb(dbs[0].db, dbs[0].sourceDb, params, cursorObj, pageSize);
    return {
      items: res.rows,
      nextCursor: res.nextCursor ? encodeConsoleCursor(res.nextCursor) : null,
      pageSize,
      hasMore: res.hasMore,
      role: params.role,
      availableSources: res.availableSources,
    };
  }

  // Merged prod + beta-1 read-only view (deduplicated by phone when available, else uid, preferring prod)
  const [prodRes, legacyRes] = await Promise.all([
    fetchUserPageFromDb(dbs[0].db, 'prod', params, cursorObj, pageSize),
    fetchUserPageFromDb(dbs[1].db, 'beta1', params, cursorObj, pageSize),
  ]);

  const byPerson = new Map<string, ConsoleUserRow>();
  const getKey = (r: ConsoleUserRow) => {
    const norm = r.phone && r.phone !== '—' ? normalizeE164Phone(r.phone) : null;
    return norm ? `phone:${norm}` : `uid:${r.uid}`;
  };
  for (const r of prodRes.rows) byPerson.set(getKey(r), r);
  for (const r of legacyRes.rows) {
    const key = getKey(r);
    if (!byPerson.has(key)) byPerson.set(key, r);
  }
  const merged = sortConsoleUserRows(
    Array.from(byPerson.values()),
    params.sortBy ?? 'signedUpAt',
    params.sortDir ?? 'desc'
  );
  const hasMore = merged.length > pageSize || prodRes.hasMore || legacyRes.hasMore;
  const pageItems = merged.slice(0, pageSize);
  const last = pageItems[pageItems.length - 1];
  const availableSources = Array.from(
    new Set([...prodRes.availableSources, ...legacyRes.availableSources])
  ).sort();

  return {
    items: pageItems,
    nextCursor:
      hasMore && last
        ? encodeConsoleCursor({createdAt: last.signedUpAt, id: last.uid, sourceDb: last.sourceDb})
        : null,
    pageSize,
    hasMore,
    role: params.role,
    availableSources,
  };
}

// ---------------------------------------------------------------------------
// 3. USER DETAIL (profile, family members, chronological Q&A thread)
// ---------------------------------------------------------------------------

export async function getConsoleUserDetail(params: {
  uid: string;
  role: ConsoleRole;
  sourceDb?: ConsoleSourceDb;
}): Promise<ConsoleUserDetailResponse | null> {
  const uid = params.uid.trim();
  if (!uid) return null;

  let db = getAdminDb();
  let actualSourceDb: ConsoleSourceDb = 'prod';
  if (params.sourceDb === 'beta1') {
    const legacy = resolveLegacyReadOnlyDb();
    if (legacy && (await isLegacyDbReachable())) {
      db = legacy;
      actualSourceDb = 'beta1';
    }
  }

  let userSnap = await db.collection('users').doc(uid).get();
  if (!userSnap.exists && actualSourceDb === 'prod') {
    const legacy = resolveLegacyReadOnlyDb();
    if (legacy && (await isLegacyDbReachable())) {
      const legacySnap = await legacy.collection('users').doc(uid).get();
      if (legacySnap.exists) {
        userSnap = legacySnap;
        db = legacy;
        actualSourceDb = 'beta1';
      }
    }
  }

  if (!userSnap.exists) {
    return null;
  }

  const primaryRawData = (userSnap.data() ?? {}) as Record<string, unknown>;
  const rawPhone = getRawPhoneFromUserData(primaryRawData);
  const normPhone = rawPhone ? normalizeE164Phone(rawPhone) : null;

  // Read-only sibling lookup by normalized phone so a person's combined history & best attribution show together
  const groupDocs: Array<{id: string; data: Record<string, unknown>}> = [
    {id: uid, data: primaryRawData},
  ];
  if (normPhone) {
    const [byPhoneSnap, byPhoneNumSnap] = await Promise.all([
      db.collection('users').where('phone', '==', normPhone).limit(10).get().catch(() => null),
      db.collection('users').where('phoneNumber', '==', normPhone).limit(5).get().catch(() => null),
    ]);
    const seenIds = new Set<string>([uid]);
    for (const snap of [byPhoneSnap, byPhoneNumSnap]) {
      if (!snap) continue;
      for (const d of snap.docs) {
        if (seenIds.has(d.id)) continue;
        seenIds.add(d.id);
        groupDocs.push({id: d.id, data: (d.data() ?? {}) as Record<string, unknown>});
      }
    }
  }

  const grouped = groupUserDocsByPhone(groupDocs, true)[0];
  const mergedData = grouped?.mergedData ?? primaryRawData;
  const allUids = grouped?.uids ?? [uid];
  const bestDocAttr = grouped?.bestDocAttribution ?? extractAttributionFromUserData(primaryRawData);

  const userLookup = {
    name: String(mergedData.name ?? mergedData.displayName ?? '').trim() || '—',
    phone: getRawPhoneFromUserData(mergedData) || '—',
  };

  const needsFallback = scoreAttributionRichness(bestDocAttr) < 15;
  const [membersSnaps, asksSnaps, purchaseMeta] = await Promise.all([
    Promise.all(
      allUids.map((u) =>
        db.collection('users').doc(u).collection('members').limit(50).get().catch(() => null)
      )
    ),
    Promise.all(
      allUids.map((u) =>
        db
          .collection('asks')
          .where('uid', '==', u)
          .orderBy('createdAt', 'asc')
          .limit(200)
          .get()
          .catch(() =>
            db.collection('asks').where('uid', '==', u).limit(200).get().catch(() => null)
          )
      )
    ),
    fetchUserPurchaseStatsAndFallbackAttr(db, allUids, needsFallback),
  ]);

  const seenMemberIds = new Set<string>();
  const familyMembers: ConsoleFamilyMemberDetail[] = [];
  for (const snap of membersSnaps) {
    if (!snap) continue;
    for (const d of snap.docs) {
      if (seenMemberIds.has(d.id)) continue;
      seenMemberIds.add(d.id);
      familyMembers.push(normalizeFamilyMember(d.id, (d.data() ?? {}) as Record<string, unknown>));
    }
  }
  familyMembers.sort((a, b) => a.name.localeCompare(b.name));

  const seenAskIds = new Set<string>();
  const asks: ConsoleAskThreadItem[] = [];
  for (const snap of asksSnaps) {
    if (!snap) continue;
    for (const d of snap.docs) {
      if (seenAskIds.has(d.id)) continue;
      seenAskIds.add(d.id);
      asks.push(
        normalizeAskItem(d.id, (d.data() ?? {}) as Record<string, unknown>, actualSourceDb, userLookup)
      );
    }
  }
  asks.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const profile = normalizeUserRow(uid, mergedData, actualSourceDb, {
    bestDocAttribution: bestDocAttr,
    questionsCount: asks.length,
    familyMembersCount: familyMembers.length,
    purchasesCount: purchaseMeta.purchasesCount,
    revenueInr: purchaseMeta.revenueInr,
    fallbackAttribution: purchaseMeta.fallbackAttribution,
    signedUpAtOverride: grouped?.signedUpAt,
    lastActiveAtOverride: grouped?.lastActiveAt,
    isTestAccountOverride: grouped?.isTestAccount,
  });

  return maskUserDetailForRole({profile, familyMembers, asks}, params.role);
}

// ---------------------------------------------------------------------------
// 4. QUESTIONS FEED (cursor pagination, 50/page, role masking)
// ---------------------------------------------------------------------------

export interface ListQuestionsParams {
  role: ConsoleRole;
  cursor?: string;
  pageSize?: number;
  from?: string;
  to?: string;
  area?: string;
  language?: string;
  flaggedOnly?: boolean;
  disagreementsOnly?: boolean;
  rating?: string;
  includeTestData?: boolean;
  includeBeta1?: boolean;
}

async function fetchQuestionsPageFromDb(
  db: Firestore,
  sourceDb: ConsoleSourceDb,
  params: ListQuestionsParams,
  cursorObj: CursorPayload | null,
  targetCount: number
): Promise<{items: ConsoleAskThreadItem[]; nextCursor: CursorPayload | null; hasMore: boolean}> {
  const fromIso = normalizeDateBound(params.from, false);
  const toIso = normalizeDateBound(params.to, true);
  const areaFilter = String(params.area ?? '').trim().toLowerCase();
  const langFilter = String(params.language ?? '').trim().toLowerCase();
  const ratingFilter = String(params.rating ?? '').trim().toLowerCase();
  const flaggedOnly = params.flaggedOnly === true;
  const disagreementsOnly = params.disagreementsOnly === true;
  const includeTestData = params.includeTestData === true;

  const rawMatched: Array<{id: string; data: Record<string, unknown>}> = [];
  let scanCursorCreatedAt: string | null = cursorObj?.createdAt ?? null;
  let scanCursorId: string | null = cursorObj?.id ?? null;
  let exhausted = false;
  const maxBatches = 6;
  const batchLimit = Math.max(targetCount + 10, 60);

  for (let batch = 0; batch < maxBatches && rawMatched.length < targetCount + 1 && !exhausted; batch++) {
    let q: FirebaseFirestore.Query = db.collection('asks');
    if (fromIso) q = q.where('createdAt', '>=', fromIso);
    if (toIso) q = q.where('createdAt', '<=', toIso);
    q = q.orderBy('createdAt', 'desc');
    if (scanCursorCreatedAt !== null) {
      q = q.startAfter(scanCursorCreatedAt);
    }
    q = q.limit(batchLimit);

    const snap = await q.get();
    if (snap.docs.length === 0) {
      exhausted = true;
      break;
    }

    for (const doc of snap.docs) {
      const data = (doc.data() ?? {}) as Record<string, unknown>;
      const createdAt = toIsoStringSafe(data.createdAt);
      if (scanCursorCreatedAt !== null && createdAt === scanCursorCreatedAt && doc.id === scanCursorId) {
        continue;
      }

      scanCursorCreatedAt = createdAt;
      scanCursorId = doc.id;

      const uid = String(data.uid ?? '');
      if (!includeTestData && isQaTestAccount(uid, data)) {
        continue;
      }

      const item = normalizeAskItem(doc.id, data, sourceDb);
      if (areaFilter && areaFilter !== 'all' && item.area !== areaFilter && item.pillar !== areaFilter) {
        continue;
      }
      if (langFilter && langFilter !== 'all' && item.language !== langFilter) {
        continue;
      }
      if (flaggedOnly && !item.offTopic && !item.safetyRedirect && !item.safetyIntercepted) {
        continue;
      }
      if (disagreementsOnly && item.verdictAgreement !== false) {
        continue;
      }
      if (ratingFilter && ratingFilter !== 'all') {
        if (ratingFilter === 'unrated') {
          if (item.userRating !== null) continue;
        } else if (item.userRating !== ratingFilter) {
          continue;
        }
      }

      rawMatched.push({id: doc.id, data});
      if (rawMatched.length >= targetCount + 1) {
        break;
      }
    }

    if (snap.docs.length < batchLimit) {
      exhausted = true;
    }
  }

  const hasMore = rawMatched.length > targetCount;
  const pageRaw = hasMore ? rawMatched.slice(0, targetCount) : rawMatched;

  const userMap = await batchLookupUsers(
    db,
    pageRaw.map((r) => String(r.data.uid ?? ''))
  );

  const items = pageRaw.map(({id, data}) => {
    const uid = String(data.uid ?? '');
    const normalized = normalizeAskItem(id, data, sourceDb, userMap.get(uid));
    return maskAskItemForRole(normalized, params.role);
  });

  const last = items[items.length - 1];
  const nextCursor =
    hasMore && last
      ? {createdAt: last.createdAt, id: last.id, sourceDb}
      : null;

  return {items, nextCursor, hasMore};
}

export async function listConsoleQuestions(
  params: ListQuestionsParams
): Promise<ConsoleQuestionsResponse> {
  const pageSize = Math.max(1, Math.min(params.pageSize ?? 50, 50));
  const cursorObj = decodeConsoleCursor(params.cursor);
  const dbs = await getActiveDatabases(params.includeBeta1 === true);

  if (dbs.length === 1) {
    const res = await fetchQuestionsPageFromDb(dbs[0].db, dbs[0].sourceDb, params, cursorObj, pageSize);
    return {
      items: res.items,
      nextCursor: res.nextCursor ? encodeConsoleCursor(res.nextCursor) : null,
      pageSize,
      hasMore: res.hasMore,
      role: params.role,
    };
  }

  const [prodRes, legacyRes] = await Promise.all([
    fetchQuestionsPageFromDb(dbs[0].db, 'prod', params, cursorObj, pageSize),
    fetchQuestionsPageFromDb(dbs[1].db, 'beta1', params, cursorObj, pageSize),
  ]);

  const byId = new Map<string, ConsoleAskThreadItem>();
  for (const item of prodRes.items) byId.set(item.id, item);
  for (const item of legacyRes.items) {
    if (!byId.has(item.id)) byId.set(item.id, item);
  }
  const merged = Array.from(byId.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const hasMore = merged.length > pageSize || prodRes.hasMore || legacyRes.hasMore;
  const pageItems = merged.slice(0, pageSize);
  const last = pageItems[pageItems.length - 1];

  return {
    items: pageItems,
    nextCursor:
      hasMore && last
        ? encodeConsoleCursor({createdAt: last.createdAt, id: last.id, sourceDb: last.sourceDb})
        : null,
    pageSize,
    hasMore,
    role: params.role,
  };
}

// ---------------------------------------------------------------------------
// 5. SAFETY LOG (owner only)
// ---------------------------------------------------------------------------

export async function listConsoleSafetyLog(params: {
  cursor?: string;
  pageSize?: number;
  includeTestData?: boolean;
  includeBeta1?: boolean;
}): Promise<ConsoleSafetyLogResponse> {
  const pageSize = Math.max(1, Math.min(params.pageSize ?? 50, 50));
  const cursorObj = decodeConsoleCursor(params.cursor);
  const includeTestData = params.includeTestData === true;
  const dbs = await getActiveDatabases(params.includeBeta1 === true);

  const collected: ConsoleSafetyLogItem[] = [];

  for (const {db, sourceDb} of dbs) {
    let snap: FirebaseFirestore.QuerySnapshot;
    try {
      let q: FirebaseFirestore.Query = db
        .collection('asks')
        .where('safetyRedirect', '==', true)
        .orderBy('createdAt', 'desc');
      if (cursorObj?.createdAt) {
        q = q.startAfter(cursorObj.createdAt);
      }
      snap = await q.limit(pageSize + 20).get();
    } catch {
      // Fallback when composite index (safetyRedirect, createdAt) is not created yet
      snap = await db
        .collection('asks')
        .where('safetyRedirect', '==', true)
        .limit(200)
        .get();
    }

    const docs = snap.docs
      .map((d) => ({id: d.id, data: (d.data() ?? {}) as Record<string, unknown>}))
      .filter(({data}) => {
        if (!includeTestData && isQaTestAccount(String(data.uid ?? ''), data)) {
          return false;
        }
        const createdAt = toIsoStringSafe(data.createdAt);
        if (cursorObj?.createdAt && createdAt >= cursorObj.createdAt) {
          return false;
        }
        return true;
      });

    const userMap = await batchLookupUsers(
      db,
      docs.map((d) => String(d.data.uid ?? ''))
    );

    for (const {id, data} of docs) {
      const uid = String(data.uid ?? 'anonymous');
      const u = userMap.get(uid);
      const kind =
        data.safetyKind === 'crisis_self_harm' || data.safetyKind === 'medical_symptom'
          ? data.safetyKind
          : 'safety_redirect';
      collected.push({
        id: typeof data.id === 'string' && data.id ? data.id : id,
        uid,
        sourceDb,
        userName: u?.name || '—',
        userPhone: u?.phone || '—',
        forProfileName:
          typeof data.forProfileName === 'string' && data.forProfileName.trim()
            ? data.forProfileName.trim()
            : 'You',
        question: typeof data.question === 'string' ? data.question : '',
        language: String(data.language ?? 'hinglish').trim().toLowerCase() || 'hinglish',
        safetyKind: kind,
        redirectMessage: typeof data.redirectMessage === 'string' ? data.redirectMessage : null,
        safetyResponse:
          data.safetyResponse && typeof data.safetyResponse === 'object'
            ? (data.safetyResponse as SafetyResponseUi)
            : null,
        createdAt: toIsoStringSafe(data.createdAt),
      });
    }
  }

  collected.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const hasMore = collected.length > pageSize;
  const pageItems = collected.slice(0, pageSize);
  const last = pageItems[pageItems.length - 1];

  return {
    items: pageItems,
    nextCursor:
      hasMore && last
        ? encodeConsoleCursor({createdAt: last.createdAt, id: last.id, sourceDb: last.sourceDb})
        : null,
    pageSize,
    hasMore,
  };
}

// ---------------------------------------------------------------------------
// 6. CSV EXPORTS (owner & astrologer; analyst blocked at route layer)
// ---------------------------------------------------------------------------

const MAX_EXPORT_ROWS = 2000;

async function collectUsersForExport(params: ListUsersParams): Promise<ConsoleUserRow[]> {
  const rows: ConsoleUserRow[] = [];
  let cursor: string | undefined = undefined;
  while (rows.length < MAX_EXPORT_ROWS) {
    const page = await listConsoleUsers({
      ...params,
      cursor,
      pageSize: 50,
    });
    rows.push(...page.items);
    if (!page.hasMore || !page.nextCursor) break;
    cursor = page.nextCursor;
  }
  return rows.slice(0, MAX_EXPORT_ROWS);
}

async function collectQuestionsForExport(
  params: ListQuestionsParams
): Promise<ConsoleAskThreadItem[]> {
  const rows: ConsoleAskThreadItem[] = [];
  let cursor: string | undefined = undefined;
  while (rows.length < MAX_EXPORT_ROWS) {
    const page = await listConsoleQuestions({
      ...params,
      cursor,
      pageSize: 50,
    });
    rows.push(...page.items);
    if (!page.hasMore || !page.nextCursor) break;
    cursor = page.nextCursor;
  }
  return rows.slice(0, MAX_EXPORT_ROWS);
}

export async function exportConsoleUsersCsv(
  params: ListUsersParams,
  options?: {bom?: boolean}
): Promise<{csv: string; rowCount: number; filename: string}> {
  const rows = await collectUsersForExport(params);
  const headers = [
    'UID',
    'Source DB',
    'Name',
    'Phone',
    'DOB',
    'Birth Time',
    'Birth Place',
    'Gender',
    'Language',
    'Source',
    'Campaign',
    'Ad Name',
    'Landing Page',
    'Signed Up',
    'Last Active',
    'Questions Count',
    'Purchases',
    'Revenue (INR)',
    'Family Members Count',
  ];
  const dataRows = rows.map((u) => [
    u.uid,
    u.sourceDb,
    u.name,
    u.phone,
    u.dob,
    u.birthTime,
    u.birthPlace,
    u.gender,
    u.language,
    u.source,
    u.campaign,
    u.adName || '—',
    u.landingPage,
    u.signedUpAt,
    u.lastActiveAt,
    u.questionsCount,
    u.purchasesCount,
    u.revenueInr,
    u.familyMembersCount,
  ]);
  const stamp = new Date().toISOString().slice(0, 10);
  return {
    csv: buildConsoleDataCsv(headers, dataRows, {bom: options?.bom}),
    rowCount: rows.length,
    filename: `divyantar-users-${stamp}.csv`,
  };
}

export async function exportConsoleQuestionsCsv(
  params: ListQuestionsParams,
  options?: {bom?: boolean}
): Promise<{csv: string; rowCount: number; filename: string}> {
  const rows = await collectQuestionsForExport(params);
  const headers = [
    'Ask ID',
    'Source DB',
    'Timestamp',
    'User UID',
    'User Name',
    'User Phone',
    'For Whom',
    'Area',
    'Pillar',
    'Language',
    'Question',
    'Verdict',
    'Rules Matched',
    'Rules Count',
    'Engine Verdict',
    'LLM Verdict',
    'Agreement',
    'Validation Pass',
    'Direct Answer',
    'Rating',
    'Off Topic',
    'Safety Redirect',
    'Safety Kind',
    'Model',
    'Latency (ms)',
    'Cost (INR)',
    'Cost (USD)',
  ];
  const dataRows = rows.map((q) => [
    q.id,
    q.sourceDb,
    q.createdAt,
    q.uid,
    q.userName,
    q.userPhone,
    q.forProfileName,
    q.area,
    q.pillar ?? '',
    q.language,
    q.question,
    q.verdict ?? '',
    q.answerTrace?.rules?.matched?.length
      ? q.answerTrace.rules.matched.map((r) => `${r.name} (${r.weight})`).join('; ')
      : '',
    q.rulesMatchedCount ?? '',
    q.engineVerdict ?? '',
    q.llmVerdict ?? '',
    q.verdictAgreement === true ? 'Yes' : q.verdictAgreement === false ? 'No' : '',
    q.validationPassed === true ? 'Pass' : q.validationPassed === false ? 'Fail' : '',
    q.answer?.elaborateSections?.directAnswer ||
      q.answer?.whatIsHappening ||
      q.redirectMessage ||
      '',
    q.userRating ?? '',
    q.offTopic ? 'true' : 'false',
    q.safetyRedirect ? 'true' : 'false',
    q.safetyKind ?? '',
    q.model,
    q.latencyMs ?? '',
    q.costInr ?? '',
    q.costUsd ?? '',
  ]);
  const stamp = new Date().toISOString().slice(0, 10);
  return {
    csv: buildConsoleDataCsv(headers, dataRows, {bom: options?.bom}),
    rowCount: rows.length,
    filename: `divyantar-questions-${stamp}.csv`,
  };
}

/**
 * Owner-only Excel-ready UTF-8 with BOM export combining Users + Questions cleanly for Hindi/Devanagari.
 */
export async function exportConsoleAllExcelCsv(params: {
  includeTestData?: boolean;
  includeBeta1?: boolean;
}): Promise<{csv: string; rowCount: number; filename: string}> {
  const [users, questions] = await Promise.all([
    collectUsersForExport({
      role: 'owner',
      includeTestData: params.includeTestData,
      includeBeta1: params.includeBeta1,
    }),
    collectQuestionsForExport({
      role: 'owner',
      includeTestData: params.includeTestData,
      includeBeta1: params.includeBeta1,
    }),
  ]);

  const headers = [
    'Record Type',
    'Source DB',
    'Timestamp',
    'UID',
    'Record ID',
    'Name',
    'Phone',
    'DOB',
    'Birth Time',
    'Birth Place',
    'Gender',
    'Language',
    'For Whom',
    'Area',
    'Question',
    'Verdict',
    'Direct Answer',
    'Rating',
    'Off Topic',
    'Safety Redirect',
    'Model',
    'Latency (ms)',
    'Cost (USD)',
    'Questions Count',
    'Family Members Count',
  ];

  const userRows = users.map((u) => [
    'user',
    u.sourceDb,
    u.signedUpAt,
    u.uid,
    u.uid,
    u.name,
    u.phone,
    u.dob,
    u.birthTime,
    u.birthPlace,
    u.gender,
    u.language,
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    u.questionsCount,
    u.familyMembersCount,
  ]);

  const askRows = questions.map((q) => [
    'question',
    q.sourceDb,
    q.createdAt,
    q.uid,
    q.id,
    q.userName,
    q.userPhone,
    '',
    '',
    '',
    '',
    q.language,
    q.forProfileName,
    q.area,
    q.question,
    q.verdict ?? '',
    q.answer?.elaborateSections?.directAnswer ||
      q.answer?.whatIsHappening ||
      q.redirectMessage ||
      '',
    q.userRating ?? '',
    q.offTopic ? 'true' : 'false',
    q.safetyRedirect ? 'true' : 'false',
    q.model,
    q.latencyMs ?? '',
    q.costUsd ?? '',
    '',
    '',
  ]);

  const stamp = new Date().toISOString().slice(0, 10);
  const allRows = [...userRows, ...askRows];
  return {
    csv: buildConsoleDataCsv(headers, allRows, {bom: true}),
    rowCount: allRows.length,
    filename: `divyantar-all-excel-${stamp}.csv`,
  };
}

// ---------------------------------------------------------------------------
// 7. ASTROLOGER / OWNER FEEDBACK ON ANSWERS & RULES (pushes wrong/missing to Rules Studio queue)
// ---------------------------------------------------------------------------

const VALID_RULE_AREAS = new Set<AstroRuleArea>([
  'career',
  'marriage',
  'money',
  'health-general',
  'family',
  'education',
  'travel',
  'property',
  'timing',
]);

const VALID_PLANETS = new Set<PlanetKey>([
  'Sun',
  'Moon',
  'Mars',
  'Mercury',
  'Jupiter',
  'Venus',
  'Saturn',
  'Rahu',
  'Ketu',
]);

function mapAreaToValidAstroRuleArea(rawArea: string | null | undefined): AstroRuleArea {
  const lower = String(rawArea ?? '').trim().toLowerCase();
  if (VALID_RULE_AREAS.has(lower as AstroRuleArea)) return lower as AstroRuleArea;
  if (lower === 'work' || lower === 'dharma' || lower === 'career_job' || lower === 'business') return 'career';
  if (lower === 'love' || lower === 'relationships' || lower === 'kama') return 'marriage';
  if (lower === 'finance' || lower === 'artha') return 'money';
  if (lower === 'health' || lower === 'swasthya') return 'health-general';
  return 'timing';
}

export async function submitConsoleAskFeedback(params: {
  askId: string;
  actorEmail: string;
  payload: ConsoleAskFeedbackPayload;
}): Promise<ConsoleAskFeedbackResponse> {
  const askId = params.askId.trim();
  if (!askId) {
    throw new Error('Ask ID is required.');
  }
  if (params.payload.sourceDb === 'beta1') {
    throw new Error('Legacy beta-1 records are read-only.');
  }

  const db = getAdminDb();
  const askRef = db.collection('asks').doc(askId);
  const snap = await askRef.get();
  if (!snap.exists) {
    throw new Error('Ask record not found.');
  }

  const data = (snap.data() ?? {}) as Record<string, unknown>;
  const trace =
    data.answerTrace && typeof data.answerTrace === 'object'
      ? (data.answerTrace as AskAnswerTrace)
      : null;
  const existingFeedback =
    data.consoleFeedback && typeof data.consoleFeedback === 'object'
      ? (data.consoleFeedback as ConsoleAskAnswerFeedback)
      : null;

  const nowIso = new Date().toISOString();
  const rulesMap: Record<string, ConsoleAskRuleFeedbackItem> = {
    ...(existingFeedback?.rules ?? {}),
  };

  let exceptionRuleId: string | null = null;
  const verdict = params.payload.verdict;
  const cleanNote =
    typeof params.payload.note === 'string' ? params.payload.note.trim().slice(0, 400) : '';

  if (verdict) {
    if (verdict !== 'right' && verdict !== 'wrong' && verdict !== 'missing_rule') {
      throw new Error('Feedback verdict must be right, wrong, or missing_rule.');
    }

    const area = mapAreaToValidAstroRuleArea(
      trace?.route?.area ?? (typeof data.rulesArea === 'string' ? data.rulesArea : null)
    );
    const inferredDasha =
      trace?.chartFacts?.dasha?.mahadasha && VALID_PLANETS.has(trace.chartFacts.dasha.mahadasha as PlanetKey)
        ? (trace.chartFacts.dasha.mahadasha as PlanetKey)
        : 'Jupiter';

    if (verdict === 'wrong') {
      const targetRuleId = String(params.payload.ruleId ?? '').trim();
      if (!targetRuleId) {
        throw new Error('ruleId is required when marking a rule wrong.');
      }
      const existingRule = await getAstroRuleById(targetRuleId);
      const reviewReason = `Flagged wrong on ask ${askId} by ${params.actorEmail}${cleanNote ? `: ${cleanNote}` : ''}`;

      if (existingRule) {
        const updated = await saveAstroRule(
          {
            ...existingRule,
            status: 'needs_review',
            reviewReason,
          },
          {
            changedBy: params.actorEmail,
            changeNote: reviewReason,
          }
        );
        exceptionRuleId = updated.id;
      } else {
        const stubRule: AstroRule = {
          id: targetRuleId,
          system: params.payload.ruleSchool === 'KP' ? 'kp' : 'vedic',
          area,
          condition: {dashaLord: inferredDasha},
          effect: {
            en: params.payload.ruleName || `Flagged rule ${targetRuleId}`,
            hinglish: params.payload.ruleName || `Flagged rule ${targetRuleId}`,
          },
          polarity: 'mixed',
          weight: 2,
          timingHint: 'Needs astrologer review',
          classicalBasis: params.payload.ruleName || `Console review (${targetRuleId})`,
          source: 'astrologer',
          confidence: 0.5,
          status: 'needs_review',
          reviewReason,
          version: 1,
          updatedBy: params.actorEmail,
          updatedAt: nowIso,
        };
        const created = await saveAstroRule(stubRule, {
          changedBy: params.actorEmail,
          changeNote: reviewReason,
        });
        exceptionRuleId = created.id;
      }

      rulesMap[targetRuleId] = {
        ruleId: targetRuleId,
        ruleName: params.payload.ruleName || existingRule?.classicalBasis || targetRuleId,
        verdict: 'wrong',
        note: cleanNote || null,
        exceptionRuleId,
        updatedBy: params.actorEmail,
        updatedAt: nowIso,
      };
    } else if (verdict === 'missing_rule') {
      const baseRuleId = String(params.payload.ruleId ?? '').trim();
      const safeSuffix = Date.now().toString(36);
      const createdId = `missing_${askId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)}_${safeSuffix}`;
      const reviewReason = `Missing rule flagged on ask ${askId} by ${params.actorEmail}${baseRuleId ? ` (near ${baseRuleId})` : ''}${cleanNote ? `: ${cleanNote}` : ''}`;
      const questionSnippet = String(data.question ?? '').trim().slice(0, 120);

      const missingRule: AstroRule = {
        id: createdId,
        system: params.payload.ruleSchool === 'KP' ? 'kp' : 'vedic',
        area,
        condition: {dashaLord: inferredDasha},
        effect: {
          en: cleanNote || `Missing rule needed for: ${questionSnippet || askId}`,
          hinglish: cleanNote || `Missing rule flagged for: ${questionSnippet || askId}`,
        },
        polarity: 'mixed',
        weight: 3,
        timingHint: 'Drafted from Console Why tab — edit condition & activate',
        classicalBasis: params.payload.ruleName
          ? `Missing rule near: ${params.payload.ruleName}`
          : `Missing rule from ask ${askId}`,
        source: 'astrologer',
        confidence: 0.6,
        status: 'needs_review',
        reviewReason,
        version: 1,
        updatedBy: params.actorEmail,
        updatedAt: nowIso,
      };
      const savedMissing = await saveAstroRule(missingRule, {
        changedBy: params.actorEmail,
        changeNote: reviewReason,
      });
      exceptionRuleId = savedMissing.id;

      const mapKey = baseRuleId || createdId;
      rulesMap[mapKey] = {
        ruleId: mapKey,
        ruleName: params.payload.ruleName || 'Missing rule',
        verdict: 'missing_rule',
        note: cleanNote || null,
        exceptionRuleId,
        updatedBy: params.actorEmail,
        updatedAt: nowIso,
      };
    } else if (verdict === 'right') {
      const targetRuleId = String(params.payload.ruleId ?? '').trim();
      if (!targetRuleId) {
        throw new Error('ruleId is required when marking a rule right.');
      }
      rulesMap[targetRuleId] = {
        ruleId: targetRuleId,
        ruleName: params.payload.ruleName || targetRuleId,
        verdict: 'right',
        note: cleanNote || null,
        exceptionRuleId: null,
        updatedBy: params.actorEmail,
        updatedAt: nowIso,
      };
    }
  }

  const nextAnswerNote =
    params.payload.answerNote !== undefined
      ? params.payload.answerNote.trim().slice(0, 800) || null
      : (existingFeedback?.answerNote ?? null);

  const nextFeedback: ConsoleAskAnswerFeedback = {
    rules: rulesMap,
    answerNote: nextAnswerNote,
    updatedBy: params.actorEmail,
    updatedAt: nowIso,
  };

  await askRef.set({consoleFeedback: nextFeedback}, {merge: true});

  return {
    askId,
    consoleFeedback: nextFeedback,
    exceptionRuleId,
  };
}

// ---------------------------------------------------------------------------
// 9. STORED-ANSWER VERDICT CONSISTENCY AUDIT
// ---------------------------------------------------------------------------

export interface RawStoredAskForVerdictAudit {
  id: string;
  sourceDb?: ConsoleSourceDb;
  createdAt?: unknown;
  language?: unknown;
  question?: unknown;
  offTopic?: unknown;
  safetyIntercepted?: unknown;
  answer?: AskAnswerParts | null;
  answerTrace?: AskAnswerTrace | null;
}

export function auditAskRecordForVerdictConsistency(
  raw: RawStoredAskForVerdictAudit
): {
  status: 'pass' | 'fail' | 'skip';
  failure?: ConsoleVerdictAuditFailure;
} {
  if (raw.offTopic || raw.safetyIntercepted || !raw.answer) {
    return {status: 'skip'};
  }
  const storedVerdict = (
    raw.answer.verdictChip ||
    (raw.answerTrace?.rules?.llmVerdict && raw.answerTrace.rules.llmVerdict !== '—'
      ? raw.answerTrace.rules.llmVerdict
      : '') ||
    ''
  ).trim();
  if (!storedVerdict) {
    return {status: 'skip'};
  }

  const primaryOpening =
    raw.answer.v3?.shortAnswer?.lines ||
    raw.answer.empathyLine ||
    raw.answer.whatIsHappening ||
    '';
  const secondaryOpening = raw.answer.empathyLine || raw.answer.whatIsHappening || '';
  const langRaw = String(raw.language || 'en').toLowerCase();
  const language: LanguageCode =
    langRaw === 'hi' || langRaw === 'hinglish' ? langRaw : 'en';

  const check = validateVerdictTextConsistency({
    verdict: storedVerdict,
    openingText: primaryOpening,
    secondaryText: secondaryOpening,
    language,
  });

  if (!check.expectedBucket) {
    return {status: 'skip'};
  }
  if (check.valid) {
    return {status: 'pass'};
  }

  const createdAt =
    typeof raw.createdAt === 'string'
      ? raw.createdAt
      : raw.createdAt && typeof raw.createdAt === 'object' && 'toDate' in raw.createdAt
        ? (raw.createdAt as {toDate: () => Date}).toDate().toISOString()
        : '';

  return {
    status: 'fail',
    failure: {
      id: raw.id,
      sourceDb: raw.sourceDb ?? 'prod',
      createdAt,
      language,
      question: String(raw.question || '').trim().slice(0, 160),
      storedVerdict,
      expectedBucket: check.expectedBucket,
      actualBucket: check.actualBucket ?? 'go',
      matchedPhrase: check.matchedPhrase,
      openingSnippet: primaryOpening.trim().slice(0, 200),
      storedValidationPassed:
        typeof raw.answerTrace?.validation?.allPassed === 'boolean'
          ? raw.answerTrace.validation.allPassed
          : null,
      reason:
        check.reason ||
        `Verdict "${storedVerdict}" conflicts with opening advice "${check.matchedPhrase || check.actualBucket}"`,
    },
  };
}

export async function auditStoredAnswersForVerdictConsistency(options?: {
  includeTestData?: boolean;
  includeBeta1?: boolean;
  limit?: number;
}): Promise<ConsoleVerdictAuditResponse> {
  const includeTestData = options?.includeTestData === true;
  const includeBeta1 = options?.includeBeta1 === true;
  const maxLimit = Math.max(1, Math.min(options?.limit ?? 5000, 10_000));
  const dbs = await getActiveDatabases(includeBeta1);

  const failures: ConsoleVerdictAuditFailure[] = [];
  const seenIds = new Set<string>();
  let scannedCount = 0;
  let passedCount = 0;
  let skippedCount = 0;

  for (const {db, sourceDb} of dbs) {
    const snap = await db.collection('asks').orderBy('createdAt', 'desc').limit(maxLimit).get();
    for (const docSnap of snap.docs) {
      if (seenIds.has(docSnap.id)) continue;
      seenIds.add(docSnap.id);

      const data = docSnap.data() as Record<string, unknown>;
      const uid = typeof data.uid === 'string' ? data.uid : '';
      if (!includeTestData && isQaTestAccount(uid, data)) continue;

      scannedCount += 1;
      const result = auditAskRecordForVerdictConsistency({
        id: docSnap.id,
        sourceDb,
        createdAt: data.createdAt,
        language: data.language,
        question: data.question,
        offTopic: data.offTopic,
        safetyIntercepted: data.safetyIntercepted,
        answer: (data.answer as AskAnswerParts | null) ?? null,
        answerTrace: (data.answerTrace as AskAnswerTrace | null) ?? null,
      });

      if (result.status === 'fail' && result.failure) {
        failures.push(result.failure);
      } else if (result.status === 'pass') {
        passedCount += 1;
      } else {
        skippedCount += 1;
      }
    }
  }

  return {
    auditedAt: new Date().toISOString(),
    scannedCount,
    passedCount,
    failedCount: failures.length,
    skippedCount,
    failures,
  };
}

