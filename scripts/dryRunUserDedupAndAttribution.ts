/**
 * READ-ONLY dry-run diagnostic for Console Users deduplication and attribution recovery.
 *
 * SAFETY GUARANTEES:
 * - Strictly READ-ONLY: performs zero writes, updates, merges, or deletes in Firestore.
 * - Zero PII output: prints aggregate counts and normalized channel names only (no phones, names, or UIDs).
 *
 * Usage:
 *   npx tsx scripts/dryRunUserDedupAndAttribution.ts
 */

import {fileURLToPath} from 'node:url';
import {
  hasAttributionData,
  isCreatedBeforeTrackingLive,
  normalizeAcquisitionSource,
  pickBestAttribution,
  TRACKING_LIVE_AT_ISO,
  type SourceAttributionInput,
} from '../config/sourceAttribution.ts';
import {extractExistingAttributionFromUserDoc} from '../api/auth/attributionServer.ts';
import {getAdminDb, normalizeE164Phone} from '../api/firebaseAdmin.ts';

export interface DryRunDocRecord {
  id: string;
  data: Record<string, unknown>;
}

export interface DryRunSummaryReport {
  readOnly: true;
  databaseId: string;
  trackingLiveAtIso: string;
  totalUserDocsScanned: number;
  excludedQaTestDocs: number;
  realUserDocsScanned: number;
  uniquePeopleByPhone: number;
  duplicatePhoneGroups: number;
  totalDocsInDuplicateGroups: number;
  duplicateRecordsToMerge: number;
  rawDocsSinceTrackingLive: number;
  uniquePeopleSinceTrackingLive: number;
  unknownDocsSinceTrackingLive: number;
  unknownPeopleSinceTrackingLive: number;
  unknownDocsRecoverableFromSiblingPhoneDoc: number;
  unknownDocsRecoverableFromStoredEvents: number;
  unknownPeopleRecoverableFromStoredEvents: number;
  unknownPeopleRemainingDirect: number;
  recoveredSourcesBreakdown: Record<string, number>;
}

function isQaTestDoc(uid: string, data: Record<string, unknown>): boolean {
  const clean = uid.trim().toLowerCase();
  if (clean.startsWith('qa_') || clean.startsWith('test_') || clean.startsWith('smoke_')) {
    return true;
  }
  return data.isTestAccount === true || data.isInternal === true || data.isStaff === true;
}

function toIsoSafe(val: unknown): string {
  if (typeof val === 'string') return val.trim();
  if (val && typeof val === 'object') {
    const ts = val as {toDate?: () => Date; seconds?: number; _seconds?: number};
    if (typeof ts.toDate === 'function') {
      try {
        return ts.toDate().toISOString();
      } catch {
        return '';
      }
    }
    const sec = typeof ts.seconds === 'number' ? ts.seconds : ts._seconds;
    if (typeof sec === 'number') {
      return new Date(sec * 1000).toISOString();
    }
  }
  return '';
}

function getCreatedIso(data: Record<string, unknown>): string {
  return (
    toIsoSafe(data.createdAt) ||
    toIsoSafe(data.signedUpAt) ||
    toIsoSafe(data.lastPhoneLoginAt) ||
    toIsoSafe(data.updatedAt) ||
    ''
  );
}

/**
 * Pure read-only analyzer: computes exact duplicate-phone merge counts and
 * attribution-recovery counts from stored user, analyticsEvents, and purchase records.
 */
export function analyzeUsersForDedupAndAttribution(input: {
  users: DryRunDocRecord[];
  analyticsEvents: DryRunDocRecord[];
  purchases?: DryRunDocRecord[];
  trackingLiveAtIso?: string;
  databaseId?: string;
}): DryRunSummaryReport {
  const trackingLiveAtIso = input.trackingLiveAtIso || TRACKING_LIVE_AT_ISO;
  const databaseId = input.databaseId || 'divyantar-prod';

  let excludedQaTestDocs = 0;
  const realUsers: DryRunDocRecord[] = [];
  for (const doc of input.users) {
    if (isQaTestDoc(doc.id, doc.data)) {
      excludedQaTestDocs += 1;
      continue;
    }
    realUsers.push(doc);
  }

  // Group real user docs by normalized E.164 phone number (else uid)
  const groupsByPerson = new Map<string, DryRunDocRecord[]>();
  const uidToPersonKey = new Map<string, string>();
  const visitorKeyToPersonKeys = new Map<string, Set<string>>();

  for (const doc of realUsers) {
    const rawPhone = String(doc.data.phone ?? doc.data.phoneNumber ?? '').trim();
    const normPhone = rawPhone ? normalizeE164Phone(rawPhone) : null;
    const personKey = normPhone ? `phone:${normPhone}` : `uid:${doc.id}`;
    uidToPersonKey.set(doc.id, personKey);

    const list = groupsByPerson.get(personKey);
    if (list) list.push(doc);
    else groupsByPerson.set(personKey, [doc]);

    const vk = typeof doc.data.visitorKey === 'string' ? doc.data.visitorKey.trim() : '';
    if (vk && vk !== 'anon') {
      const set = visitorKeyToPersonKeys.get(vk) ?? new Set<string>();
      set.add(personKey);
      visitorKeyToPersonKeys.set(vk, set);
    }
  }

  // First pass on analyticsEvents: link visitorKeys that appear with a known UID
  for (const ev of input.analyticsEvents) {
    const uid = typeof ev.data.uid === 'string' ? ev.data.uid.trim() : '';
    const vk = typeof ev.data.visitorKey === 'string' ? ev.data.visitorKey.trim() : '';
    if (!uid || !vk || vk === 'anon') continue;
    const personKey = uidToPersonKey.get(uid);
    if (!personKey) continue;
    const set = visitorKeyToPersonKeys.get(vk) ?? new Set<string>();
    set.add(personKey);
    visitorKeyToPersonKeys.set(vk, set);
  }

  // Index stored event & purchase attributions by uid and by personKey (chronological)
  const eventAttrsByUid = new Map<string, SourceAttributionInput[]>();
  const eventAttrsByPerson = new Map<string, SourceAttributionInput[]>();

  const pushAttr = (
    map: Map<string, SourceAttributionInput[]>,
    key: string,
    attr: SourceAttributionInput
  ) => {
    const list = map.get(key);
    if (list) list.push(attr);
    else map.set(key, [attr]);
  };

  const sortedEvents = [...input.analyticsEvents].sort((a, b) =>
    toIsoSafe(a.data.createdAt).localeCompare(toIsoSafe(b.data.createdAt))
  );
  for (const ev of sortedEvents) {
    const attr = extractExistingAttributionFromUserDoc(ev.data);
    if (!attr || !hasAttributionData(attr)) continue;
    const uid = typeof ev.data.uid === 'string' ? ev.data.uid.trim() : '';
    const vk = typeof ev.data.visitorKey === 'string' ? ev.data.visitorKey.trim() : '';
    if (uid) {
      pushAttr(eventAttrsByUid, uid, attr);
      const personKey = uidToPersonKey.get(uid);
      if (personKey) pushAttr(eventAttrsByPerson, personKey, attr);
    }
    if (vk && vk !== 'anon') {
      const linkedPeople = visitorKeyToPersonKeys.get(vk);
      if (linkedPeople) {
        for (const pk of linkedPeople) {
          pushAttr(eventAttrsByPerson, pk, attr);
        }
      }
    }
  }

  for (const purchase of input.purchases ?? []) {
    const attr = extractExistingAttributionFromUserDoc(purchase.data);
    if (!attr || !hasAttributionData(attr)) continue;
    const uid = typeof purchase.data.uid === 'string' ? purchase.data.uid.trim() : '';
    if (!uid) continue;
    pushAttr(eventAttrsByUid, uid, attr);
    const personKey = uidToPersonKey.get(uid);
    if (personKey) pushAttr(eventAttrsByPerson, personKey, attr);
  }

  let duplicatePhoneGroups = 0;
  let totalDocsInDuplicateGroups = 0;
  let duplicateRecordsToMerge = 0;
  let rawDocsSinceTrackingLive = 0;
  let uniquePeopleSinceTrackingLive = 0;
  let unknownDocsSinceTrackingLive = 0;
  let unknownPeopleSinceTrackingLive = 0;
  let unknownDocsRecoverableFromSiblingPhoneDoc = 0;
  let unknownDocsRecoverableFromStoredEvents = 0;
  let unknownPeopleRecoverableFromStoredEvents = 0;
  let unknownPeopleRemainingDirect = 0;
  const recoveredSourcesBreakdown: Record<string, number> = {};

  for (const [personKey, docs] of groupsByPerson.entries()) {
    if (personKey.startsWith('phone:') && docs.length > 1) {
      duplicatePhoneGroups += 1;
      totalDocsInDuplicateGroups += docs.length;
      duplicateRecordsToMerge += docs.length - 1;
    }

    const docAttrs = docs.map((d) => ({
      doc: d,
      createdAt: getCreatedIso(d.data),
      attr: extractExistingAttributionFromUserDoc(d.data),
    }));

    const bestGroupDocAttr = pickBestAttribution(docAttrs.map((x) => x.attr));
    const bestGroupEventAttr = pickBestAttribution(eventAttrsByPerson.get(personKey) ?? []);

    // Per-raw-doc counts since tracking went live
    for (const item of docAttrs) {
      const isSinceTracking =
        Boolean(item.createdAt) && !isCreatedBeforeTrackingLive(item.createdAt, trackingLiveAtIso);
      if (!isSinceTracking) continue;
      rawDocsSinceTrackingLive += 1;

      if (!item.attr) {
        unknownDocsSinceTrackingLive += 1;
        if (bestGroupDocAttr) {
          unknownDocsRecoverableFromSiblingPhoneDoc += 1;
        } else {
          const ownOrGroupEventAttr = pickBestAttribution([
            ...(eventAttrsByUid.get(item.doc.id) ?? []),
            bestGroupEventAttr,
          ]);
          if (ownOrGroupEventAttr) {
            unknownDocsRecoverableFromStoredEvents += 1;
          }
        }
      }
    }

    // Per-grouped-person counts since tracking went live
    const earliestCreatedAt = docAttrs
      .map((x) => x.createdAt)
      .filter(Boolean)
      .sort()[0];
    const personSinceTracking =
      Boolean(earliestCreatedAt) &&
      !isCreatedBeforeTrackingLive(earliestCreatedAt, trackingLiveAtIso);

    if (personSinceTracking) {
      uniquePeopleSinceTrackingLive += 1;
      if (!bestGroupDocAttr) {
        unknownPeopleSinceTrackingLive += 1;
        if (bestGroupEventAttr) {
          unknownPeopleRecoverableFromStoredEvents += 1;
          const recoveredSource = normalizeAcquisitionSource(bestGroupEventAttr, {
            createdAt: earliestCreatedAt,
          });
          recoveredSourcesBreakdown[recoveredSource] =
            (recoveredSourcesBreakdown[recoveredSource] ?? 0) + 1;
        } else {
          unknownPeopleRemainingDirect += 1;
        }
      }
    }
  }

  return {
    readOnly: true,
    databaseId,
    trackingLiveAtIso,
    totalUserDocsScanned: input.users.length,
    excludedQaTestDocs,
    realUserDocsScanned: realUsers.length,
    uniquePeopleByPhone: groupsByPerson.size,
    duplicatePhoneGroups,
    totalDocsInDuplicateGroups,
    duplicateRecordsToMerge,
    rawDocsSinceTrackingLive,
    uniquePeopleSinceTrackingLive,
    unknownDocsSinceTrackingLive,
    unknownPeopleSinceTrackingLive,
    unknownDocsRecoverableFromSiblingPhoneDoc,
    unknownDocsRecoverableFromStoredEvents,
    unknownPeopleRecoverableFromStoredEvents,
    unknownPeopleRemainingDirect,
    recoveredSourcesBreakdown,
  };
}

export async function runDryRunAgainstFirestore(): Promise<DryRunSummaryReport> {
  const db = getAdminDb();
  const [usersSnap, eventsSnap, purchasesSnap] = await Promise.all([
    db.collection('users').get(),
    db.collection('analyticsEvents').get(),
    db.collection('purchases').get(),
  ]);

  const users: DryRunDocRecord[] = usersSnap.docs.map((d) => ({
    id: d.id,
    data: (d.data() ?? {}) as Record<string, unknown>,
  }));
  const analyticsEvents: DryRunDocRecord[] = eventsSnap.docs.map((d) => ({
    id: d.id,
    data: (d.data() ?? {}) as Record<string, unknown>,
  }));
  const purchases: DryRunDocRecord[] = purchasesSnap.docs.map((d) => ({
    id: d.id,
    data: (d.data() ?? {}) as Record<string, unknown>,
  }));

  return analyzeUsersForDedupAndAttribution({
    users,
    analyticsEvents,
    purchases,
    trackingLiveAtIso: TRACKING_LIVE_AT_ISO,
    databaseId: process.env.FIRESTORE_DATABASE_ID || 'divyantar-prod',
  });
}

const isMainModule =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  fileURLToPath(import.meta.url) === process.argv[1];

if (isMainModule) {
  runDryRunAgainstFirestore()
    .then((report) => {
      // Aggregate counts only — zero PII
      console.log(JSON.stringify(report, null, 2));
    })
    .catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`Dry-run read failed (zero writes attempted): ${msg}`);
      process.exitCode = 1;
    });
}
