import crypto from 'node:crypto';
import {getAuth} from 'firebase-admin/auth';
import type {
  ConsolePrivacyAuthSummary,
  ConsolePrivacyEraseResponse,
  ConsolePrivacyFailedStep,
  ConsolePrivacyLookupResponse,
  ConsolePrivacyPreviewCounts,
  ConsoleRole,
} from '../../src/types/consoleData.ts';
import {deleteUserAskChipClicks} from '../ask/chipClicks.ts';
import {deleteUserAsks} from '../ask/service.ts';
import {deleteUserSuggestedCache} from '../ask/suggestedQuestions.ts';
import {clearPhoneOtpRateLimitForPhone} from '../auth/firebasePhoneService.ts';
import {deriveStablePhoneUid} from '../auth/fixedCode.ts';
import {
  clearPhoneFreeQuestionAllowance,
  deleteUserBillingStateAndCredits,
  hasPhoneFreeQuestionAllowance,
} from '../billing/service.ts';
import {deleteUserCallRequests} from '../calls/service.ts';
import {deleteUserChartCache} from '../chart/cache.ts';
import {deleteUserDailyData} from '../daily/service.ts';
import {deleteUserFamilyMembers} from '../family/service.ts';
import {firebaseAppletConfig, getAdminApp, getAdminDb} from '../firebaseAdmin.ts';
import {deleteUserLearningData} from '../guidance/learningLoop.ts';
import {deleteUserMoments} from '../moments/service.ts';
import {deleteUserOnboardingMemory} from '../onboarding/service.ts';
import {anonymiseUserOrders, deleteUserEntitlementOnly} from '../orders/service.ts';
import {deleteUserReportFeedback} from '../packs/reportFeedback.ts';
import {deleteUserPacks} from '../packs/service.ts';
import {deleteUserCompassData} from '../personalContext/service.ts';
import {deleteUserPricingData} from '../pricing/service.ts';
import {deleteUserFcmTokens} from '../push/service.ts';
import {deleteUserReportsData} from '../reports/service.ts';
import {deleteUserV2RoomData} from '../rooms/service.ts';
import {deleteUserFeedback, deleteUserSummaryCache} from '../summary/service.ts';
import {deleteUserSurveysAndEvents} from '../surveys/service.ts';
import {deleteUserWaQueueItems} from '../whatsapp/service.ts';
import {
  anonymiseUserRefundRequests,
  clearTestUserMemoryForUid,
  deleteGuideNote,
} from './service.ts';

export class PrivacyValidationError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 400, code = 'PRIVACY_VALIDATION_ERROR') {
    super(message);
    this.name = 'PrivacyValidationError';
    this.status = status;
    this.code = code;
  }
}

export interface PrivacyAuthAdapter {
  getUserByPhoneNumber(phone: string): Promise<ConsolePrivacyAuthSummary | null>;
  deleteUser(uid: string): Promise<'deleted' | 'not_found'>;
}

const defaultAuthAdapter: PrivacyAuthAdapter = {
  async getUserByPhoneNumber(phone: string): Promise<ConsolePrivacyAuthSummary | null> {
    try {
      const user = await getAuth(getAdminApp()).getUserByPhoneNumber(phone);
      return {
        uid: user.uid,
        phoneNumber: user.phoneNumber ?? null,
        displayName: user.displayName ?? null,
        createdAt: user.metadata?.creationTime ?? null,
        lastSignInAt: user.metadata?.lastSignInTime ?? null,
      };
    } catch (err: unknown) {
      const code = (err as {code?: string} | null)?.code;
      if (code === 'auth/user-not-found') {
        return null;
      }
      throw err;
    }
  },
  async deleteUser(uid: string): Promise<'deleted' | 'not_found'> {
    try {
      await getAuth(getAdminApp()).deleteUser(uid);
      return 'deleted';
    } catch (err: unknown) {
      const code = (err as {code?: string} | null)?.code;
      if (code === 'auth/user-not-found') {
        return 'not_found';
      }
      throw err;
    }
  },
};

let activeAuthAdapter: PrivacyAuthAdapter = defaultAuthAdapter;
let stepFailureInjector: ((step: string) => void) | null = null;

export function setPrivacyAuthAdapterForTest(adapter: PrivacyAuthAdapter | null): void {
  activeAuthAdapter = adapter ?? defaultAuthAdapter;
}

export function setPrivacyStepFailureInjectorForTest(
  injector: ((step: string) => void) | null
): void {
  stepFailureInjector = injector;
}

const STRICT_E164_RE = /^\+[1-9]\d{7,14}$/;

export function validateStrictE164Phone(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new PrivacyValidationError(
      'Enter a valid phone number in E.164 format (for example +919876543210).',
      400,
      'INVALID_PHONE_E164'
    );
  }
  const trimmed = raw.trim();
  if (!STRICT_E164_RE.test(trimmed)) {
    throw new PrivacyValidationError(
      'Phone number must be in strict E.164 format starting with + and country code (for example +919876543210).',
      400,
      'INVALID_PHONE_E164'
    );
  }
  return trimmed;
}

function getPrivacyHashSalt(): string {
  const configured = process.env.PRIVACY_HASH_SALT?.trim();
  if (configured) return configured;
  return `${firebaseAppletConfig.projectId}:divyantar-privacy-erasure-v1`;
}

export function computePrivacyHash(value: string): string {
  return crypto
    .createHash('sha256')
    .update(`${getPrivacyHashSalt()}:${value}`)
    .digest('hex');
}

function toIsoStringMaybe(val: unknown): string | null {
  if (!val) return null;
  if (typeof val === 'string') return val.trim() || null;
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'object' && typeof (val as {toDate?: unknown}).toDate === 'function') {
    try {
      return (val as {toDate: () => Date}).toDate().toISOString();
    } catch {
      return null;
    }
  }
  return null;
}

interface DiscoveredUserTarget {
  phone: string;
  stableUid: string;
  authUser: ConsolePrivacyAuthSummary | null;
  authLookupWarning: string | null;
  matchedUids: string[];
  authUids: string[];
  primaryUid: string | null;
  name: string | null;
  createdAt: string | null;
  hasFirestoreUserDoc: boolean;
}

async function discoverUserTargetByPhone(phone: string): Promise<DiscoveredUserTarget> {
  const db = getAdminDb();
  const stableUid = deriveStablePhoneUid(phone);

  let authUser: ConsolePrivacyAuthSummary | null = null;
  let authLookupWarning: string | null = null;
  try {
    authUser = await activeAuthAdapter.getUserByPhoneNumber(phone);
  } catch (err) {
    authLookupWarning =
      err instanceof Error ? err.message : 'Firebase Auth lookup unavailable.';
  }

  const matchedUserDocs = new Map<string, Record<string, unknown>>();
  const [byPhoneSnap, stableSnap, authDocSnap] = await Promise.all([
    db.collection('users').where('phone', '==', phone).get(),
    db.collection('users').doc(stableUid).get(),
    authUser && authUser.uid !== stableUid
      ? db.collection('users').doc(authUser.uid).get()
      : Promise.resolve(null),
  ]);

  for (const d of byPhoneSnap.docs) {
    matchedUserDocs.set(d.id, (d.data() ?? {}) as Record<string, unknown>);
  }
  if (stableSnap.exists) {
    matchedUserDocs.set(stableSnap.id, (stableSnap.data() ?? {}) as Record<string, unknown>);
  }
  if (authDocSnap && authDocSnap.exists) {
    matchedUserDocs.set(authDocSnap.id, (authDocSnap.data() ?? {}) as Record<string, unknown>);
  }

  const matchedUidSet = new Set<string>(matchedUserDocs.keys());
  if (authUser?.uid) {
    matchedUidSet.add(authUser.uid);
  }

  const authUidSet = new Set<string>();
  if (authUser?.uid) {
    authUidSet.add(authUser.uid);
  }
  for (const data of matchedUserDocs.values()) {
    if (typeof data.firebaseAuthUid === 'string' && data.firebaseAuthUid.trim()) {
      authUidSet.add(data.firebaseAuthUid.trim());
    }
  }

  const matchedUids = Array.from(matchedUidSet);
  const primaryUid =
    matchedUserDocs.has(stableUid)
      ? stableUid
      : matchedUids[0] ?? null;

  let name: string | null = null;
  let createdAt: string | null = null;
  for (const data of matchedUserDocs.values()) {
    if (!name && typeof data.name === 'string' && data.name.trim()) {
      name = data.name.trim();
    }
    if (!createdAt) {
      createdAt =
        toIsoStringMaybe(data.createdAt) ??
        toIsoStringMaybe(data.testerSince) ??
        toIsoStringMaybe(data.updatedAt);
    }
  }
  if (!name && authUser?.displayName) {
    name = authUser.displayName;
  }
  if (!createdAt && authUser?.createdAt) {
    createdAt = authUser.createdAt;
  }

  return {
    phone,
    stableUid,
    authUser,
    authLookupWarning,
    matchedUids,
    authUids: Array.from(authUidSet),
    primaryUid,
    name,
    createdAt,
    hasFirestoreUserDoc: matchedUserDocs.size > 0,
  };
}

async function countUserPreview(
  uids: string[],
  phone: string
): Promise<ConsolePrivacyPreviewCounts> {
  const db = getAdminDb();
  const counts: ConsolePrivacyPreviewCounts = {
    asks: 0,
    reports: 0,
    familyMembers: 0,
    packs: 0,
    questionCredits: 0,
    subscriptionCredits: 0,
    activeSubscription: 'free',
    freeFirstQuestionUsed: false,
    hasFreePhoneAllowance: await hasPhoneFreeQuestionAllowance(phone),
    orders: 0,
    purchases: 0,
    subscriptions: 0,
    refundRequests: 0,
    callRequests: 0,
    dailyData: 0,
  };

  for (const uid of uids) {
    const userRef = db.collection('users').doc(uid);
    const [
      asksSnap,
      reportsSnap,
      dailyCheckinsSnap,
      stepProgressSnap,
      membersSnap,
      packsSnap,
      planStateSnap,
      ordersSnap,
      purchasesSnap,
      subscriptionsSnap,
      refundRequestsSnap,
      callRequestsSnap,
      dailyNotesSnap,
      moodsSnap,
      checkInsSnap,
      dailyMovesSnap,
    ] = await Promise.all([
      db.collection('asks').where('uid', '==', uid).get(),
      userRef.collection('reports').get(),
      userRef.collection('dailyCheckins').get(),
      userRef.collection('stepProgress').get(),
      userRef.collection('members').get(),
      db.collection('packs').where('uid', '==', uid).get(),
      userRef.collection('planState').doc('current').get(),
      db.collection('orders').where('uid', '==', uid).get(),
      db.collection('purchases').where('uid', '==', uid).get(),
      db.collection('subscriptions').where('uid', '==', uid).get(),
      db.collection('refundRequests').where('uid', '==', uid).get(),
      db.collection('callRequests').where('uid', '==', uid).get(),
      db.collection('dailyNotes').where('uid', '==', uid).get(),
      db.collection('moods').where('uid', '==', uid).get(),
      db.collection('checkIns').where('uid', '==', uid).get(),
      db.collection('dailyMoves').where('uid', '==', uid).get(),
    ]);

    counts.asks += asksSnap.size;
    counts.reports += reportsSnap.size + dailyCheckinsSnap.size + stepProgressSnap.size;
    counts.familyMembers += membersSnap.size;
    counts.packs += packsSnap.size;
    counts.orders += ordersSnap.size;
    counts.purchases += purchasesSnap.size;
    counts.subscriptions += subscriptionsSnap.size;
    counts.refundRequests += refundRequestsSnap.size;
    counts.callRequests += callRequestsSnap.size;
    counts.dailyData +=
      dailyNotesSnap.size + moodsSnap.size + checkInsSnap.size + dailyMovesSnap.size;

    if (planStateSnap.exists) {
      const ps = (planStateSnap.data() ?? {}) as Record<string, unknown>;
      if (typeof ps.questionCredits === 'number' && Number.isFinite(ps.questionCredits)) {
        counts.questionCredits += ps.questionCredits;
      }
      if (typeof ps.subscriptionCredits === 'number' && Number.isFinite(ps.subscriptionCredits)) {
        counts.subscriptionCredits += ps.subscriptionCredits;
      }
      if (typeof ps.activeSubscription === 'string' && ps.activeSubscription !== 'free') {
        counts.activeSubscription = ps.activeSubscription;
      }
      if (ps.freeFirstQuestionUsed === true) {
        counts.freeFirstQuestionUsed = true;
      }
    }
  }

  return counts;
}

export async function lookupUserForPrivacyErasure(
  rawPhone: unknown
): Promise<ConsolePrivacyLookupResponse> {
  const phone = validateStrictE164Phone(rawPhone);
  const target = await discoverUserTargetByPhone(phone);

  // If no user doc or Auth user matched, still check stableUid for any leftover partial-erasure records
  const uidsToCount =
    target.matchedUids.length > 0 ? target.matchedUids : [target.stableUid];
  const counts = await countUserPreview(uidsToCount, phone);

  const hasAnyOrphanData =
    counts.asks > 0 ||
    counts.reports > 0 ||
    counts.familyMembers > 0 ||
    counts.packs > 0 ||
    counts.questionCredits > 0 ||
    counts.subscriptionCredits > 0 ||
    counts.hasFreePhoneAllowance ||
    counts.orders > 0 ||
    counts.purchases > 0 ||
    counts.subscriptions > 0 ||
    counts.refundRequests > 0 ||
    counts.callRequests > 0 ||
    counts.dailyData > 0;

  const found =
    target.hasFirestoreUserDoc || Boolean(target.authUser) || hasAnyOrphanData;
  const effectiveMatchedUids =
    target.matchedUids.length > 0
      ? target.matchedUids
      : hasAnyOrphanData
        ? [target.stableUid]
        : [];

  return {
    phone,
    found,
    primaryUid: target.primaryUid ?? (hasAnyOrphanData ? target.stableUid : null),
    matchedUids: effectiveMatchedUids,
    authUser: target.authUser,
    name: target.name,
    createdAt: target.createdAt,
    counts,
    ...(target.authLookupWarning ? {authLookupWarning: target.authLookupWarning} : {}),
  };
}

function buildAnonymisedPurchaseDoc(
  raw: Record<string, unknown>,
  erasedUid: string,
  nowIso: string
): Record<string, unknown> {
  const kept: Record<string, unknown> = {
    purchaseId: raw.purchaseId,
    uid: erasedUid,
    productId: raw.productId,
    productTitle: raw.productTitle,
    amountPaise: raw.amountPaise,
    amountInr: raw.amountInr,
    currency: typeof raw.currency === 'string' && raw.currency.trim() ? raw.currency : 'INR',
    status: raw.status,
    mode: raw.mode,
    createdAt: raw.createdAt ?? nowIso,
    updatedAt: nowIso,
    anonymisedAt: nowIso,
    erased: true,
  };
  for (const key of [
    'razorpayOrderId',
    'razorpayPaymentId',
    'razorpayRefundId',
    'razorpaySubscriptionId',
    'paidAt',
    'refundedAt',
    'fulfilledAt',
    'cycleKey',
  ] as const) {
    if (raw[key] !== undefined && raw[key] !== null) {
      kept[key] = raw[key];
    }
  }
  return kept;
}

function buildAnonymisedSubscriptionDoc(
  raw: Record<string, unknown>,
  erasedUid: string,
  nowIso: string
): Record<string, unknown> {
  const kept: Record<string, unknown> = {
    id: raw.id,
    uid: erasedUid,
    planKey: raw.planKey,
    itemKey: raw.itemKey,
    planTitle: raw.planTitle,
    planId: raw.planId,
    razorpaySubscriptionId: raw.razorpaySubscriptionId,
    status: raw.status,
    amountInr: raw.amountInr,
    amountPaise: raw.amountPaise,
    currency: typeof raw.currency === 'string' && raw.currency.trim() ? raw.currency : 'INR',
    mode: raw.mode,
    createdAt: raw.createdAt ?? nowIso,
    updatedAt: nowIso,
    anonymisedAt: nowIso,
    erased: true,
  };
  for (const key of [
    'extraMembers',
    'baseAmountInr',
    'addonAmountInr',
    'paidCount',
    'lastGrantedPaymentId',
    'lastGrantedCycleKey',
    'currentStart',
    'currentEnd',
    'chargeAt',
    'cancelledAt',
  ] as const) {
    if (raw[key] !== undefined && raw[key] !== null) {
      kept[key] = raw[key];
    }
  }
  return kept;
}

async function anonymiseUserPurchases(
  uid: string,
  erasedUid: string,
  nowIso: string
): Promise<number> {
  const db = getAdminDb();
  const snap = await db.collection('purchases').where('uid', '==', uid).get();
  let count = 0;
  for (const docSnap of snap.docs) {
    const raw = (docSnap.data() ?? {}) as Record<string, unknown>;
    const purchaseId =
      typeof raw.purchaseId === 'string' && raw.purchaseId ? raw.purchaseId : docSnap.id;
    const cleaned = buildAnonymisedPurchaseDoc({...raw, purchaseId}, erasedUid, nowIso);
    await docSnap.ref.set(cleaned, {merge: false});
    count += 1;
  }
  return count;
}

async function anonymiseUserSubscriptions(
  uid: string,
  erasedUid: string,
  nowIso: string
): Promise<number> {
  const db = getAdminDb();
  const snap = await db.collection('subscriptions').where('uid', '==', uid).get();
  let count = 0;
  for (const docSnap of snap.docs) {
    const raw = (docSnap.data() ?? {}) as Record<string, unknown>;
    const id = typeof raw.id === 'string' && raw.id ? raw.id : docSnap.id;
    const cleaned = buildAnonymisedSubscriptionDoc({...raw, id}, erasedUid, nowIso);
    await docSnap.ref.set(cleaned, {merge: false});
    count += 1;
  }
  return count;
}

async function deleteCollectionByUid(collectionName: string, uid: string): Promise<number> {
  const db = getAdminDb();
  const snap = await db.collection(collectionName).where('uid', '==', uid).get();
  for (const docSnap of snap.docs) {
    await docSnap.ref.delete();
  }
  return snap.size;
}

async function deleteUserSubcollection(uid: string, subcollection: string): Promise<number> {
  const db = getAdminDb();
  const snap = await db.collection('users').doc(uid).collection(subcollection).get();
  for (const docSnap of snap.docs) {
    await docSnap.ref.delete();
  }
  return snap.size;
}

export async function eraseUserByPhone(params: {
  phone: unknown;
  confirmPhone: unknown;
  confirmText: unknown;
  actor: {
    uid: string;
    email: string;
    role: ConsoleRole;
  };
  now?: Date;
}): Promise<ConsolePrivacyEraseResponse> {
  if (params.actor.role !== 'owner') {
    throw new PrivacyValidationError(
      'Only console owners may erase user data.',
      403,
      'OWNER_ONLY'
    );
  }

  const phone = validateStrictE164Phone(params.phone);
  const confirmPhone = typeof params.confirmPhone === 'string' ? params.confirmPhone.trim() : '';
  const confirmText = typeof params.confirmText === 'string' ? params.confirmText.trim() : '';

  if (confirmPhone !== phone) {
    throw new PrivacyValidationError(
      'Confirmation phone number does not match the target phone number.',
      400,
      'CONFIRM_PHONE_MISMATCH'
    );
  }
  if (confirmText !== 'ERASE') {
    throw new PrivacyValidationError(
      'Type the word ERASE in capital letters to confirm.',
      400,
      'CONFIRM_TEXT_MISMATCH'
    );
  }

  const nowIso = (params.now ?? new Date()).toISOString();
  const target = await discoverUserTargetByPhone(phone);
  const uidsToErase = Array.from(
    new Set(
      target.matchedUids.length > 0
        ? [...target.matchedUids, target.stableUid]
        : [target.stableUid]
    )
  );
  const preCounts = await countUserPreview(uidsToErase, phone);

  const primaryUid = target.primaryUid ?? target.stableUid;
  const phoneHash = computePrivacyHash(phone);
  const uidHash = computePrivacyHash(primaryUid);
  const erasedUid = `erased_${uidHash}`;

  const failedSteps: ConsolePrivacyFailedStep[] = [];
  const collectionsAffected = new Set<string>();
  const erasedCounts: Record<string, number> = {};
  const anonymisedCounts: Record<string, number> = {};

  const recordErased = (col: string, n: number) => {
    collectionsAffected.add(col);
    erasedCounts[col] = (erasedCounts[col] ?? 0) + n;
  };
  const recordAnonymised = (col: string, n: number) => {
    collectionsAffected.add(col);
    anonymisedCounts[col] = (anonymisedCounts[col] ?? 0) + n;
  };

  const runStep = async (step: string, fn: () => Promise<void>) => {
    try {
      if (stepFailureInjector) {
        stepFailureInjector(step);
      }
      await fn();
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      if (!failedSteps.some((f) => f.step === step)) {
        failedSteps.push({step, error: errMsg});
      }
    }
  };

  const db = getAdminDb();

  for (const uid of uidsToErase) {
    // 1) Payment, order, subscription, and refund records -> ANONYMISE (NEVER delete)
    await runStep('orders', async () => {
      const n = await anonymiseUserOrders(uid, erasedUid, nowIso);
      recordAnonymised('orders', n);
    });
    await runStep('purchases', async () => {
      const n = await anonymiseUserPurchases(uid, erasedUid, nowIso);
      recordAnonymised('purchases', n);
    });
    await runStep('subscriptions', async () => {
      const n = await anonymiseUserSubscriptions(uid, erasedUid, nowIso);
      recordAnonymised('subscriptions', n);
    });
    await runStep('refundRequests', async () => {
      const n = await anonymiseUserRefundRequests(uid, erasedUid, nowIso);
      recordAnonymised('refundRequests', n);
    });

    // 2) Entitlements, credits, plan state, pricing unlocks -> DELETE
    await runStep('entitlements', async () => {
      const n = await deleteUserEntitlementOnly(uid);
      recordErased('entitlements', n);
    });
    await runStep('planState', async () => {
      const n = await deleteUserBillingStateAndCredits(uid);
      recordErased('planState', n);
    });
    await runStep('pricingData', async () => {
      const [evSnap, unSnap] = await Promise.all([
        db.collection('pricingEvents').where('uid', '==', uid).get(),
        db.collection('pricingUnlocks').where('uid', '==', uid).get(),
      ]);
      await deleteUserPricingData(uid);
      recordErased('pricingEvents', evSnap.size);
      recordErased('pricingUnlocks', unSnap.size);
    });

    // 3) All remaining helpers from deleteAllUserAccountData + memory caches
    await runStep('onboardingMemory', async () => {
      deleteUserOnboardingMemory(uid, phone);
      clearTestUserMemoryForUid(uid);
      collectionsAffected.add('onboardingMemory');
    });
    await runStep('charts', async () => {
      const docSnap = await db.collection('charts').doc(uid).get();
      await deleteUserChartCache(uid);
      const extraDeleted = await deleteCollectionByUid('charts', uid);
      recordErased('charts', (docSnap.exists ? 1 : 0) + extraDeleted);
    });
    await runStep('summaries', async () => {
      const docSnap = await db.collection('summaries').doc(uid).get();
      await deleteUserSummaryCache(uid);
      const extraDeleted = await deleteCollectionByUid('summaries', uid);
      recordErased('summaries', (docSnap.exists ? 1 : 0) + extraDeleted);
    });
    await runStep('feedback', async () => {
      const snap = await db.collection('feedback').where('uid', '==', uid).get();
      await deleteUserFeedback(uid);
      recordErased('feedback', snap.size);
    });
    await runStep('packs', async () => {
      const snap = await db.collection('packs').where('uid', '==', uid).get();
      await deleteUserPacks(uid);
      recordErased('packs', snap.size);
    });
    await runStep('callRequests', async () => {
      const snap = await db.collection('callRequests').where('uid', '==', uid).get();
      await deleteUserCallRequests(uid);
      recordErased('callRequests', snap.size);
    });
    await runStep('dailyData', async () => {
      const [notesSnap, moodsSnap] = await Promise.all([
        db.collection('dailyNotes').where('uid', '==', uid).get(),
        db.collection('moods').where('uid', '==', uid).get(),
      ]);
      await deleteUserDailyData(uid);
      recordErased('dailyNotes', notesSnap.size);
      recordErased('moods', moodsSnap.size);
    });
    await runStep('asks', async () => {
      const snap = await db.collection('asks').where('uid', '==', uid).get();
      await deleteUserAsks(uid);
      recordErased('asks', snap.size);
    });
    await runStep('askChipClicks', async () => {
      const snap = await db.collection('askChipClicks').where('uid', '==', uid).get();
      await deleteUserAskChipClicks(uid);
      recordErased('askChipClicks', snap.size);
    });
    await runStep('suggestedQuestionsCache', async () => {
      const snap = await db.collection('suggestedQuestionsCache').where('uid', '==', uid).get();
      await deleteUserSuggestedCache(uid);
      recordErased('suggestedQuestionsCache', snap.size);
    });
    await runStep('moments', async () => {
      const snap = await db.collection('moments').where('uid', '==', uid).get();
      await deleteUserMoments(uid);
      recordErased('moments', snap.size);
    });
    await runStep('fcmTokens', async () => {
      const snap = await db.collection('users').doc(uid).collection('fcmTokens').get();
      await deleteUserFcmTokens(uid);
      recordErased('fcmTokens', snap.size);
    });
    await runStep('guideNotes', async () => {
      const snap = await db.collection('guideNotes').doc(uid).get();
      await deleteGuideNote(uid);
      recordErased('guideNotes', snap.exists ? 1 : 0);
    });
    await runStep('waQueue', async () => {
      const snap = await db.collection('waQueue').where('uid', '==', uid).get();
      await deleteUserWaQueueItems(uid);
      recordErased('waQueue', snap.size);
    });
    await runStep('reportFeedback', async () => {
      const snap = await db.collection('reportFeedback').where('uid', '==', uid).get();
      await deleteUserReportFeedback(uid);
      recordErased('reportFeedback', snap.size);
    });
    await runStep('learningData', async () => {
      await deleteUserLearningData(uid);
      collectionsAffected.add('guideEdits');
      collectionsAffected.add('trainingExamples');
    });
    await runStep('surveysAndEvents', async () => {
      const [sSnap, eSnap] = await Promise.all([
        db.collection('surveys').where('uid', '==', uid).get(),
        db.collection('analyticsEvents').where('uid', '==', uid).get(),
      ]);
      await deleteUserSurveysAndEvents(uid);
      recordErased('surveys', sSnap.size);
      recordErased('analyticsEvents', eSnap.size);
    });
    await runStep('compassData', async () => {
      await deleteUserCompassData(uid);
      for (const col of [
        'pillarRatings',
        'focusChanges',
        'checkIns',
        'personalContext',
        'dishaEvents',
        'trackRecords',
        'trackRecord',
        'notificationPrefs',
        'plans',
        'planWeeks',
        'recaps',
        'pushLogs',
      ]) {
        collectionsAffected.add(col);
      }
    });
    await runStep('v2RoomData', async () => {
      await deleteUserV2RoomData(uid);
      for (const col of [
        'openLoops',
        'dailyMoves',
        'cashRunway',
        'savedDecisions',
        'careerPipeline',
        'careerLocks',
        'roomMeasures',
      ]) {
        collectionsAffected.add(col);
      }
    });
    await runStep('familyMembers', async () => {
      const snap = await db.collection('users').doc(uid).collection('members').get();
      await deleteUserFamilyMembers(uid);
      recordErased('members', snap.size);
    });

    // 4) Reports subcollections, profileContext, qa_fallbacks, consentLogs, and users/{uid}
    await runStep('reports', async () => {
      const repCounts = await deleteUserReportsData(uid);
      recordErased('reports', repCounts.reports);
      recordErased('dailyCheckins', repCounts.dailyCheckins);
      recordErased('stepProgress', repCounts.stepProgress);
    });
    await runStep('profileContext', async () => {
      const n = await deleteUserSubcollection(uid, 'profileContext');
      recordErased('profileContext', n);
    });
    await runStep('qa_fallbacks', async () => {
      const n = await deleteCollectionByUid('qa_fallbacks', uid);
      recordErased('qa_fallbacks', n);
    });
    await runStep('consentLogs', async () => {
      const n = await deleteUserSubcollection(uid, 'consentLogs');
      recordErased('consentLogs', n);
    });
    await runStep('users', async () => {
      const userRef = db.collection('users').doc(uid);
      const snap = await userRef.get();
      if (snap.exists) {
        await userRef.delete();
        recordErased('users', 1);
      } else {
        collectionsAffected.add('users');
      }
    });
  }

  // 5) Clear per-phone free-question & OTP counters
  let phoneCountersCleared = false;
  await runStep('freeQuestionAllowance', async () => {
    const clearedAllowance = await clearPhoneFreeQuestionAllowance(phone);
    const clearedOtp = clearPhoneOtpRateLimitForPhone(phone);
    phoneCountersCleared = clearedAllowance || clearedOtp || true;
    recordErased('freeQuestionAllowance', clearedAllowance ? 1 : 0);
  });

  // 6) Delete Firebase Auth user(s)
  let authDeletedCount = 0;
  await runStep('firebaseAuth', async () => {
    const authUidsToDelete = new Set<string>(target.authUids);
    if (authUidsToDelete.size === 0) {
      const refreshed = await activeAuthAdapter.getUserByPhoneNumber(phone);
      if (refreshed?.uid) {
        authUidsToDelete.add(refreshed.uid);
      }
    }
    for (const authUid of authUidsToDelete) {
      const outcome = await activeAuthAdapter.deleteUser(authUid);
      if (outcome === 'deleted') {
        authDeletedCount += 1;
      }
    }
    collectionsAffected.add('firebaseAuth');
  });

  const totalErased = Object.values(erasedCounts).reduce((a, b) => a + b, 0) + authDeletedCount;
  const totalAnonymised = Object.values(anonymisedCounts).reduce((a, b) => a + b, 0);
  const hadAnything =
    target.hasFirestoreUserDoc ||
    Boolean(target.authUser) ||
    totalErased > 0 ||
    totalAnonymised > 0 ||
    preCounts.hasFreePhoneAllowance;

  const status: ConsolePrivacyEraseResponse['status'] =
    failedSteps.length > 0
      ? 'partial_failure'
      : hadAnything
        ? 'completed'
        : 'not_found';

  const auditLogId = `priv_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const affectedList = Array.from(collectionsAffected).sort();

  // Audit log in privacyRequests — STRICTLY NO plain phone, NO plain name, NO plain email
  await db.collection('privacyRequests').doc(auditLogId).set({
    id: auditLogId,
    action: 'erase_user_by_phone',
    phoneHash,
    uidHash,
    erasedUid,
    timestamp: nowIso,
    actorUid: params.actor.uid,
    actorRole: params.actor.role,
    collectionsAffected: affectedList,
    counts: {
      erased: erasedCounts,
      anonymised: anonymisedCounts,
      authDeletedCount,
      totalErased,
      totalAnonymised,
    },
    failedSteps,
    status,
  });

  return {
    ok: failedSteps.length === 0,
    status,
    auditLogId,
    phoneHash,
    uidHash,
    erasedUid,
    timestamp: nowIso,
    matchedUids: target.matchedUids,
    authDeletedCount,
    phoneCountersCleared,
    collectionsAffected: affectedList,
    erasedCounts,
    anonymisedCounts,
    failedSteps,
  };
}
