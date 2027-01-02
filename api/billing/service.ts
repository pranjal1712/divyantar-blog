import crypto from 'crypto';
import type {
  BillingCatalogItem,
  BillingCatalogResponse,
  BillingItemKey,
  BillingPurchaseRecord,
  UserBillingState,
} from '../../src/types/v2BuildB.ts';
import {getFreeQuestionResetDays} from '../config/launchFlags.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {unlockPlanSimulated} from '../pricing/service.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';

export const FREE_FOREVER_ITEMS: readonly string[] = [
  'First question free',
  'Daily report free every morning',
  'Next 15 days Disha timing',
  'Full Kundli & Dasha',
  '1 family member profile',
] as const;

export const BILLING_PACKS: readonly BillingCatalogItem[] = [
  {
    key: 'pack_1',
    category: 'pack',
    title: '1 Question Pack',
    subtitle: 'Valid 1 year · usable for you or any family member',
    priceInr: 99,
    billingCycle: 'one_time',
    creditsGranted: 1,
    features: ['1 full elaborate chart answer', '1 free inline follow-up', 'Valid 12 months'],
  },
  {
    key: 'pack_3',
    category: 'pack',
    title: '3 Questions Pack',
    subtitle: 'Valid 1 year · usable for you or any family member',
    priceInr: 199,
    billingCycle: 'one_time',
    badge: 'Most picked',
    creditsGranted: 3,
    features: [
      '3 full elaborate chart answers (₹66/question)',
      'Shareable across your family profiles',
      'Valid 12 months',
    ],
  },
  {
    key: 'pack_10',
    category: 'pack',
    title: '10 Questions Pack',
    subtitle: 'Valid 1 year · best value for ongoing decisions',
    priceInr: 499,
    billingCycle: 'one_time',
    creditsGranted: 10,
    features: [
      '10 full elaborate chart answers (₹50/question)',
      'Shareable across any family member or couple ask',
      'Valid 12 months',
    ],
  },
] as const;

export const BILLING_SUBSCRIPTIONS: readonly BillingCatalogItem[] = [
  {
    key: 'sub_plus',
    category: 'subscription',
    title: 'Plus',
    subtitle: '₹299/month · ₹25 per question',
    priceInr: 299,
    billingCycle: 'monthly',
    badge: '90-day map',
    creditsGranted: 12,
    features: [
      '12 questions per month (₹25/question)',
      'Full 90-day Disha timing map unlocked',
      'Full Monthly report including next month preview',
    ],
  },
  {
    key: 'sub_family',
    category: 'subscription',
    title: 'Family',
    subtitle: '₹599/month · you + 3 members',
    priceInr: 599,
    billingCycle: 'monthly',
    badge: 'Family',
    creditsGranted: 40,
    features: [
      'You + 3 family members included (extra ₹99/member up to 6)',
      '40 shared questions per month across all profiles',
      '90-day Disha maps for everyone + full Couple report',
    ],
  },
  {
    key: 'addon_extra_member',
    category: 'subscription',
    title: 'Extra Family Member',
    subtitle: '₹99/month · add 1 more slot (up to 6 total)',
    priceInr: 99,
    billingCycle: 'monthly',
    features: [
      'Adds 1 extra family profile slot',
      'Includes 15-day & 90-day strips + Together calendar',
      'Up to 6 members total',
    ],
  },
] as const;

export const BILLING_REPORTS_AND_SESSIONS: readonly BillingCatalogItem[] = [
  {
    key: 'report_yearly',
    category: 'report',
    title: 'Yearly Timing Report',
    subtitle: 'Full 12-month road + decision calendar chapters',
    priceInr: 399,
    billingCycle: 'one_time',
    features: [
      'Full 12-month road of the year',
      'Complete quarter-by-quarter decision roadmap',
      'Biggest planetary shift + best months by life area',
    ],
  },
  {
    key: 'report_couple',
    category: 'report',
    title: 'Full Couple Report',
    subtitle: 'Ashtakoot 36-guna deep dive + shared upcoming windows',
    priceInr: 499,
    billingCycle: 'one_time',
    features: [
      'Complete 8-koota Ashtakoot analysis',
      'Strengths, watch points & communication guide',
      'Shared 12-month timing windows for both charts',
    ],
  },
  {
    key: 'session_astrologer',
    category: 'session',
    title: 'Astrologer Call (30 min)',
    subtitle: '1-on-1 calm Jyotish consultation on your chart',
    priceInr: 1000,
    billingCycle: 'one_time',
    features: [
      '30-minute private call with a senior astrologer',
      'Zero fear, zero upsell of paid remedies',
      'Focused on your top 1–2 decisions',
    ],
  },
] as const;

export const ALL_BILLING_ITEMS: Partial<Record<BillingItemKey, BillingCatalogItem>> = [
  ...BILLING_PACKS,
  ...BILLING_SUBSCRIPTIONS,
  ...BILLING_REPORTS_AND_SESSIONS,
].reduce(
  (acc, item) => {
    acc[item.key] = item;
    return acc;
  },
  {} as Partial<Record<BillingItemKey, BillingCatalogItem>>
);

interface StoredUserBillingState extends UserBillingState {
  /** Server-only timestamp of the user's last consumed free question. NEVER exposed to clients. */
  lastFreeQuestionAt?: string | null;
}

const billingMemory = new Map<string, StoredUserBillingState>();
const freeAllowanceByPhoneMemory = new Map<string, {lastFreeQuestionAt: string; uid: string}>();
const recentPurchaseGuard = new Map<string, {atMs: number; purchase: BillingPurchaseRecord}>();
const uidCreditLocks = new Map<string, Promise<unknown>>();
const DUPLICATE_CLICK_WINDOW_MS = 5_000;

export function resetBillingMemoryForTest(): void {
  billingMemory.clear();
  freeAllowanceByPhoneMemory.clear();
  recentPurchaseGuard.clear();
  uidCreditLocks.clear();
}

function normalizePhoneForAllowance(phone?: string | null): string | null {
  if (!phone || typeof phone !== 'string') return null;
  const cleaned = phone.trim().replace(/[\s\-()]/g, '');
  if (!cleaned) return null;
  if (cleaned.startsWith('+')) {
    return /^\+[1-9]\d{7,14}$/.test(cleaned) ? cleaned : null;
  }
  if (/^\d{10}$/.test(cleaned)) return `+91${cleaned}`;
  if (/^\d{11,15}$/.test(cleaned)) return `+${cleaned}`;
  return null;
}

function hashPhoneForAllowance(normalizedPhone: string): string {
  return crypto.createHash('sha256').update(normalizedPhone).digest('hex').slice(0, 40);
}

async function readPhoneLastFreeQuestionAt(phone?: string | null): Promise<string | null> {
  const normalized = normalizePhoneForAllowance(phone);
  if (!normalized) return null;
  const hash = hashPhoneForAllowance(normalized);
  const mem = freeAllowanceByPhoneMemory.get(hash);
  if (mem?.lastFreeQuestionAt) return mem.lastFreeQuestionAt;
  const db = getAdminDb();
  if (!db) return null;
  try {
    const snap = await db.collection('freeQuestionAllowance').doc(hash).get();
    if (snap.exists) {
      const data = snap.data() as {lastFreeQuestionAt?: string; uid?: string} | undefined;
      if (typeof data?.lastFreeQuestionAt === 'string' && data.lastFreeQuestionAt.trim()) {
        freeAllowanceByPhoneMemory.set(hash, {
          lastFreeQuestionAt: data.lastFreeQuestionAt,
          uid: typeof data.uid === 'string' ? data.uid : '',
        });
        return data.lastFreeQuestionAt;
      }
    }
  } catch {
    // Non-fatal; fallback to UID-level tracking
  }
  return null;
}

async function recordPhoneLastFreeQuestionAt(
  phone: string | null | undefined,
  uid: string,
  nowIso: string
): Promise<void> {
  const normalized = normalizePhoneForAllowance(phone);
  if (!normalized) return;
  const hash = hashPhoneForAllowance(normalized);
  freeAllowanceByPhoneMemory.set(hash, {lastFreeQuestionAt: nowIso, uid});
  const db = getAdminDb();
  if (!db) return;
  try {
    await db
      .collection('freeQuestionAllowance')
      .doc(hash)
      .set(
        {
          lastFreeQuestionAt: nowIso,
          uid,
          updatedAt: nowIso,
        },
        {merge: true}
      );
    recordFirestoreWriteSuccess();
  } catch (err) {
    handleFirestoreWriteError('billing.recordPhoneLastFreeQuestionAt', err);
  }
}

export async function hasPhoneFreeQuestionAllowance(phone: string): Promise<boolean> {
  const normalized = normalizePhoneForAllowance(phone);
  if (!normalized) return false;
  const hash = hashPhoneForAllowance(normalized);
  if (freeAllowanceByPhoneMemory.has(hash)) return true;
  const db = getAdminDb();
  if (!db) return false;
  const snap = await db.collection('freeQuestionAllowance').doc(hash).get();
  return snap.exists;
}

export async function clearPhoneFreeQuestionAllowance(phone: string): Promise<boolean> {
  const normalized = normalizePhoneForAllowance(phone);
  if (!normalized) return false;
  const hash = hashPhoneForAllowance(normalized);
  const hadMem = freeAllowanceByPhoneMemory.delete(hash);
  const db = getAdminDb();
  if (!db) return hadMem;
  const ref = db.collection('freeQuestionAllowance').doc(hash);
  const snap = await ref.get();
  if (snap.exists) {
    await ref.delete();
    return true;
  }
  return hadMem;
}

export async function deleteUserBillingStateAndCredits(uid: string): Promise<number> {
  const hadMem = billingMemory.delete(uid);
  const prefix = `${uid}:`;
  for (const k of recentPurchaseGuard.keys()) {
    if (k.startsWith(prefix)) recentPurchaseGuard.delete(k);
  }
  const db = getAdminDb();
  if (!db) return hadMem ? 1 : 0;
  const snap = await db.collection('users').doc(uid).collection('planState').get();
  for (const docSnap of snap.docs) {
    await docSnap.ref.delete();
  }
  return snap.size > 0 ? snap.size : hadMem ? 1 : 0;
}

/**
 * Strips server-only fields (such as lastFreeQuestionAt) before sending billing
 * state to any client or API consumer.
 */
export function sanitizeBillingStateForClient(state: UserBillingState): UserBillingState {
  const copy = {...(state as StoredUserBillingState)};
  delete copy.lastFreeQuestionAt;
  return copy;
}

export function getTotalQuestionCredits(state: Pick<UserBillingState, 'questionCredits' | 'subscriptionCredits'>): number {
  return Math.max(0, state.subscriptionCredits ?? 0) + Math.max(0, state.questionCredits ?? 0);
}

function defaultBillingState(uid: string, now = new Date()): StoredUserBillingState {
  return {
    uid,
    activeSubscription: 'free',
    subscriptionRenewsAt: null,
    questionCredits: 0,
    subscriptionCredits: 0,
    subscriptionStatus: null,
    subscriptionId: null,
    razorpaySubscriptionId: null,
    subscriptionChargeAt: null,
    subscriptionCurrentEnd: null,
    subscriptionCancelAtCycleEnd: false,
    subscriptionGraceUntil: null,
    subscriptionPaymentIssue: false,
    subscriptionMonthlyAmountInr: 0,
    purchasedReports: {
      yearly: false,
      couple: false,
    },
    freeFirstQuestionUsed: false,
    creditsValidUntil: null,
    extraMemberSlots: 0,
    hasPaidAny: false,
    unlockedReports: {
      yearly: false,
      couple: false,
      nextMonth: false,
    },
    unlocked90DayMap: false,
    bookings: [],
    purchases: [],
    updatedAt: now.toISOString(),
  };
}

/**
 * Silently resets the user's 1 free question allowance once FREE_QUESTION_RESET_DAYS
 * (default 20 days) have elapsed since their last free question (checked by uid AND phone).
 * Never removes any purchased credits, report unlocks, or subscriptions.
 */
export function applySilentFreeQuestionReset(
  state: StoredUserBillingState,
  now = new Date(),
  phoneLastUsedIso?: string | null
): {state: StoredUserBillingState; changed: boolean} {
  const resetWindowMs = getFreeQuestionResetDays() * 24 * 60 * 60 * 1000;
  const nowMs = now.getTime();
  const next: StoredUserBillingState = {
    ...state,
    unlockedReports: {...state.unlockedReports},
    purchasedReports: {...(state.purchasedReports ?? {})},
  };
  let changed = false;

  const phoneMs = phoneLastUsedIso ? Date.parse(phoneLastUsedIso) : Number.NaN;
  const phoneRecentlyUsed = Number.isFinite(phoneMs) && nowMs - phoneMs < resetWindowMs;

  if (phoneRecentlyUsed) {
    if (!next.freeFirstQuestionUsed) {
      next.freeFirstQuestionUsed = true;
      changed = true;
    }
    const existingMs = next.lastFreeQuestionAt ? Date.parse(next.lastFreeQuestionAt) : Number.NaN;
    if (!Number.isFinite(existingMs) || phoneMs > existingMs) {
      next.lastFreeQuestionAt = phoneLastUsedIso!;
      changed = true;
    }
    return {state: next, changed};
  }

  if (next.freeFirstQuestionUsed) {
    // For existing beta users without lastFreeQuestionAt, fall back to updatedAt
    const effectiveLastUsedIso = next.lastFreeQuestionAt || next.updatedAt;
    const lastUsedMs = effectiveLastUsedIso ? Date.parse(effectiveLastUsedIso) : Number.NaN;
    if (Number.isFinite(lastUsedMs) && nowMs - lastUsedMs >= resetWindowMs) {
      next.freeFirstQuestionUsed = false;
      next.updatedAt = now.toISOString();
      changed = true;
    }
  }

  return {state: next, changed};
}

/**
 * Revokes recurring subscription entitlements cleanly while NEVER touching
 * one-time question pack credits (`questionCredits`) or separately purchased one-time reports.
 */
export function revokeSubscriptionBenefitsOnState(
  state: UserBillingState,
  nowIso: string
): UserBillingState {
  const keepCouple = Boolean(state.purchasedReports?.couple);
  const keepYearly = Boolean(state.purchasedReports?.yearly || state.unlockedReports.yearly);
  return {
    ...state,
    activeSubscription: 'free',
    subscriptionCredits: 0,
    subscriptionRenewsAt: null,
    subscriptionGraceUntil: null,
    extraMemberSlots: 0,
    unlocked90DayMap: false,
    unlockedReports: {
      yearly: keepYearly,
      couple: keepCouple,
      nextMonth: false,
    },
    purchasedReports: {
      yearly: keepYearly,
      couple: keepCouple,
    },
    updatedAt: nowIso,
  };
}

/**
 * Enforces subscriptionRenewsAt, 3-day pending grace windows, and creditsValidUntil
 * on every read so expired subscriptions and question packs automatically revert cleanly.
 * One-time pack credits (`questionCredits`) are NEVER revoked by subscription expiry.
 */
export function applyBillingExpiry(state: UserBillingState, now = new Date()): {
  state: UserBillingState;
  changed: boolean;
} {
  const nowMs = now.getTime();
  let changed = false;
  let next: UserBillingState = {
    ...state,
    unlockedReports: {...state.unlockedReports},
    purchasedReports: {...(state.purchasedReports ?? {})},
  };

  if (next.activeSubscription !== 'free') {
    const isPendingGrace = next.subscriptionStatus === 'pending';
    const graceMs = next.subscriptionGraceUntil ? Date.parse(next.subscriptionGraceUntil) : Number.NaN;
    const renewsMs = next.subscriptionRenewsAt ? Date.parse(next.subscriptionRenewsAt) : Number.NaN;
    const currentEndMs = next.subscriptionCurrentEnd
      ? Date.parse(next.subscriptionCurrentEnd)
      : Number.NaN;

    if (isPendingGrace) {
      // Keep active access during the 3-day grace window; revoke once graceUntil expires.
      if (Number.isFinite(graceMs) && graceMs <= nowMs) {
        next = revokeSubscriptionBenefitsOnState(next, now.toISOString());
        next.subscriptionStatus = 'halted';
        next.subscriptionPaymentIssue = true;
        changed = true;
      }
    } else {
      const effectiveEndMs = Number.isFinite(currentEndMs) ? currentEndMs : renewsMs;
      if (Number.isFinite(effectiveEndMs) && effectiveEndMs <= nowMs) {
        next = revokeSubscriptionBenefitsOnState(next, now.toISOString());
        changed = true;
      }
    }
  }

  if (
    next.questionCredits > 0 &&
    next.creditsValidUntil &&
    Number.isFinite(Date.parse(next.creditsValidUntil)) &&
    Date.parse(next.creditsValidUntil) <= nowMs
  ) {
    next.questionCredits = 0;
    next.creditsValidUntil = null;
    changed = true;
  }

  if (changed) {
    next.updatedAt = now.toISOString();
  }
  return {state: next, changed};
}

function billingDocRef(uid: string) {
  const db = getAdminDb();
  if (!db) return null;
  return db.collection('users').doc(uid).collection('planState').doc('current');
}

export function hydrateBillingDoc(
  uid: string,
  data: Partial<StoredUserBillingState>,
  now: Date
): StoredUserBillingState {
  const activeSub = data.activeSubscription ?? 'free';
  const unlockedYearly = Boolean(data.unlockedReports?.yearly);
  const unlockedCouple = Boolean(data.unlockedReports?.couple);
  const purchasedYearly =
    data.purchasedReports?.yearly !== undefined
      ? Boolean(data.purchasedReports.yearly)
      : unlockedYearly;
  const purchasedCouple =
    data.purchasedReports?.couple !== undefined
      ? Boolean(data.purchasedReports.couple)
      : unlockedCouple && activeSub !== 'family';

  return {
    ...defaultBillingState(uid, now),
    ...data,
    uid,
    subscriptionCredits:
      typeof data.subscriptionCredits === 'number' && Number.isFinite(data.subscriptionCredits)
        ? Math.max(0, Math.floor(data.subscriptionCredits))
        : 0,
    unlockedReports: {
      yearly: unlockedYearly,
      couple: unlockedCouple,
      nextMonth: Boolean(data.unlockedReports?.nextMonth),
    },
    purchasedReports: {
      yearly: purchasedYearly,
      couple: purchasedCouple,
    },
    bookings: Array.isArray(data.bookings) ? data.bookings : [],
    purchases: Array.isArray(data.purchases) ? data.purchases : [],
  };
}

export function invalidateUserBillingCache(uid: string): void {
  billingMemory.delete(uid);
}

export function setUserBillingCache(uid: string, state: UserBillingState): void {
  billingMemory.set(uid, state as StoredUserBillingState);
}

async function loadStoredUserBillingState(
  uid: string,
  now = new Date(),
  phone?: string | null
): Promise<StoredUserBillingState> {
  const phoneLastUsedIso = await readPhoneLastFreeQuestionAt(phone);
  const mem = billingMemory.get(uid);
  if (mem) {
    const expiryRes = applyBillingExpiry(mem, now);
    const resetRes = applySilentFreeQuestionReset(
      expiryRes.state as StoredUserBillingState,
      now,
      phoneLastUsedIso
    );
    if (expiryRes.changed || resetRes.changed) {
      await saveUserBillingState(resetRes.state);
    }
    return resetRes.state;
  }

  const ref = billingDocRef(uid);
  if (ref) {
    try {
      const snap = await ref.get();
      if (snap.exists) {
        const hydrated = hydrateBillingDoc(
          uid,
          snap.data() as Partial<StoredUserBillingState>,
          now
        );
        const expiryRes = applyBillingExpiry(hydrated, now);
        const resetRes = applySilentFreeQuestionReset(
          expiryRes.state as StoredUserBillingState,
          now,
          phoneLastUsedIso
        );
        billingMemory.set(uid, resetRes.state);
        if (expiryRes.changed || resetRes.changed) {
          await saveUserBillingState(resetRes.state);
        }
        return resetRes.state;
      }
    } catch {
      // fall back cleanly to memory default
    }
  }

  const fresh = defaultBillingState(uid, now);
  const resetRes = applySilentFreeQuestionReset(fresh, now, phoneLastUsedIso);
  billingMemory.set(uid, resetRes.state);
  if (resetRes.changed) {
    await saveUserBillingState(resetRes.state);
  }
  return resetRes.state;
}

export async function getUserBillingState(
  uid: string,
  now = new Date(),
  phone?: string | null
): Promise<UserBillingState> {
  const stored = await loadStoredUserBillingState(uid, now, phone);
  return sanitizeBillingStateForClient(stored);
}

async function saveUserBillingState(state: StoredUserBillingState): Promise<void> {
  billingMemory.set(state.uid, state);
  const ref = billingDocRef(state.uid);
  if (!ref) return;
  try {
    await ref.set(state, {merge: true});
    recordFirestoreWriteSuccess();
  } catch (err) {
    handleFirestoreWriteError('billing.saveUserBillingState', err);
  }
}

export async function getBillingCatalogForUser(
  uid: string,
  now = new Date(),
  phone?: string | null
): Promise<BillingCatalogResponse> {
  const state = await getUserBillingState(uid, now, phone);
  return {
    state,
    freeForever: [...FREE_FOREVER_ITEMS],
    packs: [...BILLING_PACKS],
    subscriptions: [...BILLING_SUBSCRIPTIONS],
    reportsAndSessions: [...BILLING_REPORTS_AND_SESSIONS],
  };
}

export function getMemberSlotAllowance(state: UserBillingState): {
  baseIncluded: number;
  extraSlots: number;
  maxAllowed: number;
} {
  const baseIncluded = state.activeSubscription === 'family' ? 3 : 1;
  const maxAllowed = Math.min(6, baseIncluded + Math.max(0, state.extraMemberSlots));
  return {baseIncluded, extraSlots: state.extraMemberSlots, maxAllowed};
}


function formatUnlockMessage(item: BillingCatalogItem, alreadyUnlocked: boolean): string {
  if (alreadyUnlocked) {
    return `${item.title} is already unlocked.`;
  }
  if (item.category === 'pack' && item.creditsGranted) {
    return `${item.title} unlocked — ${item.creditsGranted} question ${
      item.creditsGranted === 1 ? 'credit' : 'credits'
    } added.`;
  }
  if (item.key === 'sub_plus') {
    return 'Plus unlocked — 12 monthly questions & 90-day Disha map ready.';
  }
  if (item.key === 'sub_family') {
    return 'Family (Parivaar) unlocked — 3 member slots, 40 questions & Couple report ready.';
  }
  if (item.key === 'addon_extra_member') {
    return 'Extra family member slot unlocked.';
  }
  if (item.key === 'report_yearly') {
    return 'Yearly Timing Report unlocked.';
  }
  if (item.key === 'report_couple') {
    return 'Full Couple Report unlocked.';
  }
  return `${item.title} booked for Beta preview.`;
}

/**
 * Simulated pay — immediately activates the selected pack, subscription, report, or session.
 * Idempotent for already-owned subscriptions/reports and guarded against rapid double-clicks.
 * Never calls a real payment gateway.
 */
export async function purchaseBillingItemSimulated(input: {
  uid: string;
  itemKey: BillingItemKey;
  now?: Date;
}): Promise<{
  ok: true;
  simulated: true;
  alreadyUnlocked: boolean;
  message: string;
  item: BillingCatalogItem;
  purchase: BillingPurchaseRecord;
  state: UserBillingState;
}> {
  const now = input.now ?? new Date();
  const item = ALL_BILLING_ITEMS[input.itemKey];
  if (!item) {
    throw new Error('Unknown plan or pack item.');
  }

  const current = await getUserBillingState(input.uid, now);

  // 1) Idempotency for one-time unlocks & already-active subscriptions
  const isAlreadyOwned =
    (item.key === 'report_yearly' && current.unlockedReports.yearly) ||
    (item.key === 'report_couple' && current.unlockedReports.couple) ||
    (item.key === 'sub_plus' &&
      (current.activeSubscription === 'plus' || current.activeSubscription === 'family')) ||
    (item.key === 'sub_family' && current.activeSubscription === 'family');

  if (isAlreadyOwned) {
    const existingPurchase =
      current.purchases.find((p) => p.itemKey === item.key) ?? {
        id: `pay_existing_${item.key}`,
        itemKey: item.key,
        label: item.title,
        priceInr: item.priceInr,
        purchasedAt: current.updatedAt,
      };
    return {
      ok: true,
      simulated: true,
      alreadyUnlocked: true,
      message: formatUnlockMessage(item, true),
      item,
      purchase: existingPurchase,
      state: current,
    };
  }

  // 2) Short double-click idempotency guard for repeatable packs/add-ons/sessions
  const guardKey = `${input.uid}::${item.key}`;
  const recent = recentPurchaseGuard.get(guardKey);
  if (recent && now.getTime() - recent.atMs < DUPLICATE_CLICK_WINDOW_MS) {
    return {
      ok: true,
      simulated: true,
      alreadyUnlocked: true,
      message: formatUnlockMessage(item, false),
      item,
      purchase: recent.purchase,
      state: current,
    };
  }

  const next: UserBillingState = {
    ...current,
    unlockedReports: {...current.unlockedReports},
    purchasedReports: {...(current.purchasedReports ?? {})},
    bookings: [...current.bookings],
    purchases: [...current.purchases],
    hasPaidAny: true,
    updatedAt: now.toISOString(),
  };

  const oneYearLater = new Date(now.getTime() + 365 * 86_400_000).toISOString();
  const oneMonthLater = new Date(now.getTime() + 30 * 86_400_000).toISOString();

  if (item.category === 'pack' && item.creditsGranted) {
    next.questionCredits += item.creditsGranted;
    next.creditsValidUntil = oneYearLater;
  } else if (item.key === 'sub_plus') {
    next.activeSubscription = next.activeSubscription === 'family' ? 'family' : 'plus';
    next.subscriptionRenewsAt = oneMonthLater;
    next.subscriptionChargeAt = oneMonthLater;
    next.subscriptionCurrentEnd = oneMonthLater;
    next.subscriptionStatus = 'active';
    next.subscriptionPaymentIssue = false;
    next.subscriptionCancelAtCycleEnd = false;
    next.subscriptionMonthlyAmountInr = 299;
    next.subscriptionCredits = item.creditsGranted ?? 12;
    next.unlocked90DayMap = true;
    next.unlockedReports.nextMonth = true;
    await unlockPlanSimulated({
      uid: input.uid,
      placement: 'disha_week_2',
      planKey: 'disha_plus',
      priceInr: 299,
      logEvent: false,
    }).catch(() => {});
  } else if (item.key === 'sub_family') {
    next.activeSubscription = 'family';
    next.subscriptionRenewsAt = oneMonthLater;
    next.subscriptionChargeAt = oneMonthLater;
    next.subscriptionCurrentEnd = oneMonthLater;
    next.subscriptionStatus = 'active';
    next.subscriptionPaymentIssue = false;
    next.subscriptionCancelAtCycleEnd = false;
    next.subscriptionMonthlyAmountInr = 599 + Math.max(0, next.extraMemberSlots) * 99;
    next.subscriptionCredits = item.creditsGranted ?? 40;
    next.unlocked90DayMap = true;
    next.unlockedReports.nextMonth = true;
    next.unlockedReports.couple = true;
    await unlockPlanSimulated({
      uid: input.uid,
      placement: 'disha_week_2',
      planKey: 'disha_plus',
      priceInr: 599,
      logEvent: false,
    }).catch(() => {});
  } else if (item.key === 'addon_extra_member') {
    const allowance = getMemberSlotAllowance(next);
    if (allowance.maxAllowed >= 6) {
      throw new Error('Maximum 6 family member slots already reached.');
    }
    next.extraMemberSlots += 1;
    if (next.activeSubscription === 'family') {
      next.subscriptionMonthlyAmountInr = 599 + next.extraMemberSlots * 99;
    }
  } else if (item.key === 'report_yearly') {
    next.unlockedReports.yearly = true;
    next.purchasedReports = {...(next.purchasedReports ?? {}), yearly: true};
  } else if (item.key === 'report_couple') {
    next.unlockedReports.couple = true;
    next.purchasedReports = {...(next.purchasedReports ?? {}), couple: true};
  }

  const purchase: BillingPurchaseRecord = {
    id: `pay_${crypto.randomUUID().slice(0, 10)}`,
    itemKey: item.key,
    label: item.title,
    priceInr: item.priceInr,
    purchasedAt: now.toISOString(),
  };

  next.purchases = [purchase, ...next.purchases].slice(0, 40);
  if (item.category === 'session') {
    next.bookings = [purchase, ...next.bookings].slice(0, 20);
  }

  recentPurchaseGuard.set(guardKey, {atMs: now.getTime(), purchase});
  await saveUserBillingState(next);

  return {
    ok: true,
    simulated: true,
    alreadyUnlocked: false,
    message: formatUnlockMessage(item, false),
    item,
    purchase,
    state: next,
  };
}

async function withUidCreditLock<T>(uid: string, task: () => Promise<T>): Promise<T> {
  const prev = uidCreditLocks.get(uid) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => gate);
  uidCreditLocks.set(uid, chained);
  await prev;
  try {
    return await task();
  } finally {
    release();
    if (uidCreditLocks.get(uid) === chained) {
      uidCreditLocks.delete(uid);
    }
  }
}

/**
 * Atomic pooled credit tracker: 1 credit per question whoever it is for.
 * Uses a Firestore transaction (when Admin DB is available) + per-UID in-process lock
 * so concurrent requests can never double-spend a credit.
 * Also records server-only lastFreeQuestionAt (per uid & phone) for silent 20-day reset.
 */
export async function consumePooledQuestionCredit(
  uid: string,
  now = new Date(),
  phone?: string | null
): Promise<{
  consumed: 'free_first' | 'pooled_credit' | 'beta_free';
  remainingCredits: number;
  state: UserBillingState;
}> {
  return withUidCreditLock(uid, async () => {
    const phoneLastUsedIso = await readPhoneLastFreeQuestionAt(phone);
    const ref = billingDocRef(uid);
    const db = getAdminDb();

    if (ref && db && process.env.VITEST !== 'true') {
      try {
        const txResult = await db.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          const raw = snap.exists
            ? hydrateBillingDoc(uid, snap.data() as Partial<StoredUserBillingState>, now)
            : (billingMemory.get(uid) ?? defaultBillingState(uid, now));
          const expiryRes = applyBillingExpiry(raw, now);
          const {state: current} = applySilentFreeQuestionReset(
            expiryRes.state as StoredUserBillingState,
            now,
            phoneLastUsedIso
          );

          if (!current.freeFirstQuestionUsed) {
            const nowIso = now.toISOString();
            const next: StoredUserBillingState = {
              ...current,
              freeFirstQuestionUsed: true,
              lastFreeQuestionAt: nowIso,
              updatedAt: nowIso,
            };
            tx.set(ref, next, {merge: true});
            return {
              consumed: 'free_first' as const,
              remainingCredits: getTotalQuestionCredits(next),
              state: next,
            };
          }
          if ((current.subscriptionCredits ?? 0) > 0) {
            const next: StoredUserBillingState = {
              ...current,
              subscriptionCredits: Math.max(0, (current.subscriptionCredits ?? 0) - 1),
              updatedAt: now.toISOString(),
            };
            tx.set(ref, next, {merge: true});
            return {
              consumed: 'pooled_credit' as const,
              remainingCredits: getTotalQuestionCredits(next),
              state: next,
            };
          }
          if (current.questionCredits > 0) {
            const next: StoredUserBillingState = {
              ...current,
              questionCredits: Math.max(0, current.questionCredits - 1),
              updatedAt: now.toISOString(),
            };
            tx.set(ref, next, {merge: true});
            return {
              consumed: 'pooled_credit' as const,
              remainingCredits: getTotalQuestionCredits(next),
              state: next,
            };
          }
          return {consumed: 'beta_free' as const, remainingCredits: 0, state: current};
        });
        billingMemory.set(uid, txResult.state);
        if (txResult.consumed === 'free_first') {
          await recordPhoneLastFreeQuestionAt(phone, uid, now.toISOString());
        }
        recordFirestoreWriteSuccess();
        return {
          ...txResult,
          state: sanitizeBillingStateForClient(txResult.state),
        };
      } catch {
        // Fallback to serialized in-memory path below
      }
    }

    const current = await loadStoredUserBillingState(uid, now, phone);
    if (!current.freeFirstQuestionUsed) {
      const nowIso = now.toISOString();
      const next: StoredUserBillingState = {
        ...current,
        freeFirstQuestionUsed: true,
        lastFreeQuestionAt: nowIso,
        updatedAt: nowIso,
      };
      await saveUserBillingState(next);
      await recordPhoneLastFreeQuestionAt(phone, uid, nowIso);
      return {
        consumed: 'free_first',
        remainingCredits: getTotalQuestionCredits(next),
        state: sanitizeBillingStateForClient(next),
      };
    }
    if ((current.subscriptionCredits ?? 0) > 0) {
      const next: StoredUserBillingState = {
        ...current,
        subscriptionCredits: Math.max(0, (current.subscriptionCredits ?? 0) - 1),
        updatedAt: now.toISOString(),
      };
      await saveUserBillingState(next);
      return {
        consumed: 'pooled_credit',
        remainingCredits: getTotalQuestionCredits(next),
        state: sanitizeBillingStateForClient(next),
      };
    }
    if (current.questionCredits > 0) {
      const next: StoredUserBillingState = {
        ...current,
        questionCredits: Math.max(0, current.questionCredits - 1),
        updatedAt: now.toISOString(),
      };
      await saveUserBillingState(next);
      return {
        consumed: 'pooled_credit',
        remainingCredits: getTotalQuestionCredits(next),
        state: sanitizeBillingStateForClient(next),
      };
    }
    return {
      consumed: 'beta_free',
      remainingCredits: 0,
      state: sanitizeBillingStateForClient(current),
    };
  });
}
