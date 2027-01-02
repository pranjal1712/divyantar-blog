import crypto from 'node:crypto';
import {getAdminDb} from '../firebaseAdmin.ts';
import {
  getPaymentProvider,
  getPaymentsMode,
  getPaywallMode,
  getRazorpaySubscriptionPlanId,
  isPhoneInPaymentsTestPhones,
  isSubscriptionsEnabled,
} from '../config/launchFlags.ts';
import {reportServerError} from '../observability/errorReporting.ts';
import type {
  ClientSubscriptionSummary,
  RazorpaySubscriptionCreateResponse,
  RazorpaySubscriptionPlanKey,
  RazorpaySubscriptionStatus,
  UserBillingState,
} from '../../src/types/v2BuildB.ts';
import {
  applyBillingExpiry,
  hydrateBillingDoc,
  revokeSubscriptionBenefitsOnState,
  sanitizeBillingStateForClient,
  setUserBillingCache,
} from './service.ts';
import {
  getRazorpayCredentials,
  RazorpayHttpError,
  sanitizeOrderAttribution,
  timingSafeHexEqual,
  type OrderAttribution,
  type PurchaseDoc,
} from './razorpayService.ts';
import {
  buildMetaPurchaseEventId,
  buildMetaSubscribeEventId,
  sendMetaCapiConversionEvent,
} from './metaCapi.ts';

export interface RazorpaySubscriptionPlanMeta {
  planKey: RazorpaySubscriptionPlanKey;
  itemKey: 'sub_plus' | 'sub_family';
  activeSubscription: 'plus' | 'family';
  title: string;
  baseAmountInr: number;
  baseAmountPaise: number;
  monthlyCredits: number;
  includedMembers: number;
  maxExtraMembers: number;
  extraMemberAddonInr: number;
  extraMemberAddonPaise: number;
}

export const RAZORPAY_SUBSCRIPTION_PLANS: Record<
  RazorpaySubscriptionPlanKey,
  RazorpaySubscriptionPlanMeta
> = {
  PLUS: {
    planKey: 'PLUS',
    itemKey: 'sub_plus',
    activeSubscription: 'plus',
    title: 'Divyantar Plus',
    baseAmountInr: 299,
    baseAmountPaise: 29900,
    monthlyCredits: 12,
    includedMembers: 1,
    maxExtraMembers: 0,
    extraMemberAddonInr: 0,
    extraMemberAddonPaise: 0,
  },
  FAMILY: {
    planKey: 'FAMILY',
    itemKey: 'sub_family',
    activeSubscription: 'family',
    title: 'Divyantar Family',
    baseAmountInr: 599,
    baseAmountPaise: 59900,
    monthlyCredits: 40,
    includedMembers: 3,
    maxExtraMembers: 3, // You + 3 included + up to 3 extra = 6 total family profiles
    extraMemberAddonInr: 99,
    extraMemberAddonPaise: 9900,
  },
};

export const SUBSCRIPTION_GRACE_DAYS = 3;
export const SUBSCRIPTION_DEFAULT_TOTAL_COUNT = 120;

export interface RazorpayApiSubscriptionEntity {
  id: string;
  plan_id: string;
  status: string;
  current_start?: number | null;
  current_end?: number | null;
  charge_at?: number | null;
  start_at?: number | null;
  end_at?: number | null;
  ended_at?: number | null;
  quantity?: number;
  paid_count?: number;
  total_count?: number;
  remaining_count?: number;
  short_url?: string | null;
  notes?: Record<string, string> | null;
}

export interface RazorpayCreateSubscriptionPayload {
  plan_id: string;
  total_count: number;
  quantity: number;
  customer_notify: 0 | 1;
  notes: Record<string, string>;
  addons?: Array<{
    item: {
      name: string;
      amount: number;
      currency: 'INR';
    };
  }>;
  // Intentionally NEVER includes `start_at` so Razorpay starts immediately
  // and anchors renewals to the user's purchase date (anniversary billing).
}

export interface RazorpayCreateAddonPayload {
  item: {
    name: string;
    amount: number;
    currency: 'INR';
  };
  quantity: number;
}

export interface RazorpaySubscriptionApiClient {
  createSubscription: (
    payload: RazorpayCreateSubscriptionPayload
  ) => Promise<RazorpayApiSubscriptionEntity>;
  fetchSubscription: (subscriptionId: string) => Promise<RazorpayApiSubscriptionEntity>;
  cancelSubscription: (
    subscriptionId: string,
    cancelAtCycleEnd: boolean
  ) => Promise<RazorpayApiSubscriptionEntity>;
  createSubscriptionAddon: (
    subscriptionId: string,
    payload: RazorpayCreateAddonPayload
  ) => Promise<{id: string; subscription_id: string; quantity?: number}>;
}

export interface SubscriptionDoc {
  id: string;
  uid: string;
  planKey: RazorpaySubscriptionPlanKey;
  itemKey: 'sub_plus' | 'sub_family';
  planTitle: string;
  planId: string;
  razorpaySubscriptionId: string;
  status: RazorpaySubscriptionStatus;
  extraMembers: number;
  baseAmountInr: number;
  addonAmountInr: number;
  amountInr: number;
  amountPaise: number;
  currency: 'INR';
  mode: 'test' | 'live';
  shortUrl: string | null;
  currentStart: string | null;
  currentEnd: string | null;
  chargeAt: string | null;
  cancelAtCycleEnd: boolean;
  paymentIssue: boolean;
  graceUntil: string | null;
  paidCount: number;
  lastGrantedPaymentId: string | null;
  lastGrantedCycleKey: string | null;
  attribution?: OrderAttribution;
  metaEventId?: string | null;
  metaCapiSentAt?: string | null;
  metaPurchaseEventId?: string | null;
  metaPurchaseCapiSentAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

let customSubscriptionApiClient: RazorpaySubscriptionApiClient | null = null;

export function setRazorpaySubscriptionApiClientForTest(
  client: RazorpaySubscriptionApiClient | null
): void {
  customSubscriptionApiClient = client;
}

function unixSecondsToIso(value?: number | null): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  return new Date(value * 1000).toISOString();
}

function normalizeSubscriptionStatus(raw?: string | null): RazorpaySubscriptionStatus {
  const s = (raw || '').trim().toLowerCase();
  if (
    s === 'created' ||
    s === 'authenticated' ||
    s === 'active' ||
    s === 'pending' ||
    s === 'halted' ||
    s === 'cancelled' ||
    s === 'completed'
  ) {
    return s;
  }
  return 'created';
}

function formatOrdinal(day: number): string {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${day}th`;
  switch (day % 10) {
    case 1:
      return `${day}st`;
    case 2:
      return `${day}nd`;
    case 3:
      return `${day}rd`;
    default:
      return `${day}th`;
  }
}

/**
 * Formats Razorpay's charge_at / current_end into the exact user-facing
 * anniversary renewal copy: "Renews on {day} every month" (IST day of month).
 */
export function formatRenewalDayLabel(isoDate?: string | null): string | null {
  if (!isoDate) return null;
  const ms = Date.parse(isoDate);
  if (!Number.isFinite(ms)) return null;
  try {
    const dayStr = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: 'numeric',
    }).format(new Date(ms));
    const dayNum = Number.parseInt(dayStr, 10);
    if (!Number.isFinite(dayNum) || dayNum < 1 || dayNum > 31) return null;
    return `Renews on ${formatOrdinal(dayNum)} every month`;
  } catch {
    const dayNum = new Date(ms).getUTCDate();
    return `Renews on ${formatOrdinal(dayNum)} every month`;
  }
}

export function resolvePlanKeyFromPlanId(planId?: string | null): RazorpaySubscriptionPlanKey | null {
  const clean = (planId || '').trim();
  if (!clean) return null;
  if (clean === getRazorpaySubscriptionPlanId('PLUS')) return 'PLUS';
  if (clean === getRazorpaySubscriptionPlanId('FAMILY')) return 'FAMILY';
  return null;
}

export function verifyRazorpaySubscriptionSignature(params: {
  paymentId: string;
  subscriptionId: string;
  signature: string;
  keySecret: string;
}): boolean {
  const expected = crypto
    .createHmac('sha256', params.keySecret)
    .update(`${params.paymentId}|${params.subscriptionId}`)
    .digest('hex');
  return timingSafeHexEqual(expected, params.signature);
}

interface RazorpayHttpFailure {
  status: number;
  code: string;
  description: string;
  field?: string;
}

async function parseRazorpayErrorBody(res: Response): Promise<RazorpayHttpFailure> {
  let code = `http_${res.status}`;
  let description = `Razorpay returned HTTP ${res.status}`;
  let field: string | undefined;
  try {
    const body = (await res.json()) as {
      error?: {code?: string; description?: string; field?: string};
    };
    if (body?.error?.code) code = String(body.error.code);
    if (body?.error?.description) description = String(body.error.description);
    if (body?.error?.field) field = String(body.error.field);
  } catch {
    // ignore unparseable error body
  }
  return {status: res.status, code, description, field};
}

function isPlanNotFoundError(err: RazorpayHttpFailure): boolean {
  const hay = `${err.code} ${err.description} ${err.field ?? ''}`.toLowerCase();
  return (
    hay.includes('plan not found') ||
    hay.includes('plan_id') ||
    (hay.includes('plan') && (hay.includes('not found') || hay.includes('does not exist') || hay.includes('invalid')))
  );
}

function getRazorpaySubscriptionApiClient(): RazorpaySubscriptionApiClient {
  if (customSubscriptionApiClient) {
    return customSubscriptionApiClient;
  }

  const creds = getRazorpayCredentials();
  if (creds.mode === 'unconfigured' || !creds.keySecret) {
    throw new RazorpayHttpError(
      503,
      'razorpay_unconfigured',
      'Online payments are temporarily unavailable. Please try again later.'
    );
  }
  const authHeader = `Basic ${Buffer.from(`${creds.keyId}:${creds.keySecret}`).toString('base64')}`;

  async function requestRazorpay<T>(
    path: string,
    init: {method: 'GET' | 'POST'; body?: unknown},
    context: {route: string; planKey?: string; planId?: string}
  ): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`https://api.razorpay.com/v1${path}`, {
        method: init.method,
        headers: {
          Authorization: authHeader,
          ...(init.body !== undefined ? {'Content-Type': 'application/json'} : {}),
        },
        ...(init.body !== undefined ? {body: JSON.stringify(init.body)} : {}),
      });
    } catch (networkErr) {
      const msg = networkErr instanceof Error ? networkErr.message : 'network error';
      console.error(`[razorpay][subscription_error] network failure on ${path}: ${msg}`);
      reportServerError(new Error(`Razorpay subscription network error on ${path}: ${msg}`), {
        source: 'server',
        route: context.route,
        method: init.method,
        statusCode: 503,
      });
      throw new RazorpayHttpError(
        503,
        'razorpay_unavailable',
        'Payment gateway is temporarily unreachable. Please try again shortly.'
      );
    }

    if (!res.ok) {
      const failure = await parseRazorpayErrorBody(res);
      if (isPlanNotFoundError(failure)) {
        const adminMsg = `[razorpay][subscription_plan_not_found] planKey=${context.planKey ?? 'unknown'} planId=${context.planId ?? 'unknown'} http=${failure.status} code=${failure.code} desc=${failure.description}`;
        console.error(adminMsg);
        reportServerError(new Error(adminMsg), {
          source: 'server',
          route: context.route,
          method: init.method,
          statusCode: failure.status,
        });
        throw new RazorpayHttpError(
          502,
          'razorpay_plan_not_found',
          'Subscription plan ID was not found in Razorpay. Our team has been alerted.'
        );
      }

      if (failure.status === 401 || failure.status === 403) {
        console.error(
          `[razorpay][subscription_auth_failed] path=${path} http=${failure.status} code=${failure.code}`
        );
        reportServerError(
          new Error(`Razorpay subscription auth failed (${failure.status} ${failure.code})`),
          {
            source: 'server',
            route: context.route,
            method: init.method,
            statusCode: failure.status,
          }
        );
        throw new RazorpayHttpError(
          503,
          'razorpay_auth_failed',
          'Payment gateway authentication failed. Please contact support.'
        );
      }

      console.error(
        `[razorpay][subscription_error] path=${path} http=${failure.status} code=${failure.code} desc=${failure.description}`
      );
      reportServerError(
        new Error(
          `Razorpay subscription API error (${failure.status} ${failure.code}): ${failure.description}`
        ),
        {
          source: 'server',
          route: context.route,
          method: init.method,
          statusCode: failure.status,
        }
      );
      throw new RazorpayHttpError(
        failure.status >= 500 ? 503 : 400,
        'razorpay_subscription_error',
        failure.status >= 500
          ? 'Payment gateway is temporarily unavailable. Please try again.'
          : failure.description || 'Could not process subscription request.'
      );
    }

    return (await res.json()) as T;
  }

  return {
    createSubscription: (payload) =>
      requestRazorpay<RazorpayApiSubscriptionEntity>(
        '/subscriptions',
        {method: 'POST', body: payload},
        {
          route: '/api/billing/razorpay/subscription',
          planKey: payload.notes?.planKey,
          planId: payload.plan_id,
        }
      ),
    fetchSubscription: (subscriptionId) =>
      requestRazorpay<RazorpayApiSubscriptionEntity>(
        `/subscriptions/${encodeURIComponent(subscriptionId)}`,
        {method: 'GET'},
        {route: '/api/billing/razorpay/subscription/verify'}
      ),
    cancelSubscription: (subscriptionId, cancelAtCycleEnd) =>
      requestRazorpay<RazorpayApiSubscriptionEntity>(
        `/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`,
        {method: 'POST', body: {cancel_at_cycle_end: cancelAtCycleEnd ? 1 : 0}},
        {route: '/api/billing/razorpay/subscription/cancel'}
      ),
    createSubscriptionAddon: (subscriptionId, payload) =>
      requestRazorpay<{id: string; subscription_id: string; quantity?: number}>(
        `/subscriptions/${encodeURIComponent(subscriptionId)}/addons`,
        {method: 'POST', body: payload},
        {route: '/api/billing/razorpay/subscription/addon'}
      ),
  };
}

function assertSubscriptionCheckoutAllowed(params: {
  phone?: string | null;
  isAdmin?: boolean;
}) {
  if (!isSubscriptionsEnabled()) {
    throw new RazorpayHttpError(
      400,
      'subscriptions_disabled',
      'Monthly subscriptions are currently unavailable.'
    );
  }
  if (getPaymentProvider() !== 'razorpay') {
    throw new RazorpayHttpError(
      503,
      'payment_provider_disabled',
      'Online payments are currently disabled.'
    );
  }
  const creds = getRazorpayCredentials();
  if (creds.mode === 'unconfigured' || !creds.keySecret) {
    throw new RazorpayHttpError(
      503,
      'razorpay_unconfigured',
      'Online payments are temporarily unavailable.'
    );
  }
  const paywallMode = getPaywallMode();
  const paymentsMode = getPaymentsMode();
  const isTestPhone = isPhoneInPaymentsTestPhones(params.phone);
  const canUseCheckout =
    paywallMode === 'live' && (paymentsMode === 'live' || isTestPhone || Boolean(params.isAdmin));
  if (!canUseCheckout) {
    throw new RazorpayHttpError(
      403,
      'payments_not_enabled_for_user',
      'Online checkout is not enabled for this account right now.'
    );
  }
  return {
    keyId: creds.keyId,
    keySecret: creds.keySecret,
    mode: creds.mode as 'test' | 'live',
  };
}

export function toClientSubscriptionSummary(doc: SubscriptionDoc): ClientSubscriptionSummary {
  const renewalIso = doc.chargeAt || doc.currentEnd;
  return {
    id: doc.id,
    razorpaySubscriptionId: doc.razorpaySubscriptionId,
    planKey: doc.planKey,
    planTitle: doc.planTitle,
    planId: doc.planId,
    status: doc.status,
    extraMembers: doc.extraMembers,
    baseAmountInr: doc.baseAmountInr,
    addonAmountInr: doc.addonAmountInr,
    amountInr: doc.amountInr,
    currency: doc.currency,
    mode: doc.mode,
    currentStart: doc.currentStart,
    currentEnd: doc.currentEnd,
    chargeAt: doc.chargeAt,
    renewsDayLabel: formatRenewalDayLabel(renewalIso),
    cancelAtCycleEnd: doc.cancelAtCycleEnd,
    paymentIssue: doc.paymentIssue,
    graceUntil: doc.graceUntil,
    paidCount: doc.paidCount,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

async function findSubscriptionDocByRazorpayId(
  razorpaySubscriptionId: string
): Promise<{ref: FirebaseFirestore.DocumentReference; data: SubscriptionDoc} | null> {
  const db = getAdminDb();
  const snap = await db
    .collection('subscriptions')
    .where('razorpaySubscriptionId', '==', razorpaySubscriptionId)
    .limit(1)
    .get();
  if (snap.empty) return null;
  const docSnap = snap.docs[0];
  const data = docSnap.data() as SubscriptionDoc;
  return {ref: docSnap.ref, data: {...data, id: data.id || docSnap.id}};
}

/**
 * Creates a Razorpay Subscription with anniversary billing (NEVER sends `start_at`),
 * optional Family extra-member add-ons (₹99/mo per extra member, max 3 extra),
 * and persists `subscriptions/{id}` in Firestore.
 */
export async function createRazorpaySubscriptionForUser(input: {
  uid: string;
  phone?: string | null;
  isAdmin?: boolean;
  planKey: RazorpaySubscriptionPlanKey;
  extraMembers?: number;
  attribution?: OrderAttribution;
}): Promise<RazorpaySubscriptionCreateResponse> {
  const creds = assertSubscriptionCheckoutAllowed({
    phone: input.phone,
    isAdmin: input.isAdmin,
  });

  const plan = RAZORPAY_SUBSCRIPTION_PLANS[input.planKey];
  if (!plan) {
    throw new RazorpayHttpError(400, 'invalid_plan', 'Unknown subscription plan.');
  }

  const extraMembers =
    typeof input.extraMembers === 'number' ? Math.floor(input.extraMembers) : 0;
  if (extraMembers < 0 || extraMembers > 3) {
    throw new RazorpayHttpError(
      400,
      'invalid_extra_members',
      'Extra family members must be between 0 and 3.'
    );
  }
  if (input.planKey !== 'FAMILY' && extraMembers > 0) {
    throw new RazorpayHttpError(
      400,
      'addon_family_only',
      'Extra family member add-ons are available only on the Family plan.'
    );
  }

  const planId = getRazorpaySubscriptionPlanId(input.planKey);
  const subscriptionDocId = `sub_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
  const addonAmountInr = extraMembers * plan.extraMemberAddonInr;
  const totalAmountInr = plan.baseAmountInr + addonAmountInr;
  const totalAmountPaise = totalAmountInr * 100;

  // CRITICAL: Never set `start_at`. Omitting `start_at` causes Razorpay to charge
  // immediately and anchor recurring monthly renewals to the user's purchase date.
  const payload: RazorpayCreateSubscriptionPayload = {
    plan_id: planId,
    total_count: SUBSCRIPTION_DEFAULT_TOTAL_COUNT,
    quantity: 1,
    customer_notify: 1,
    notes: {
      uid: input.uid,
      planKey: input.planKey,
      subscriptionDocId,
      extraMembers: String(extraMembers),
      envMode: creds.mode,
    },
  };

  if (input.planKey === 'FAMILY' && extraMembers > 0) {
    payload.addons = [
      {
        item: {
          name:
            extraMembers === 1
              ? 'Extra family member (1 slot)'
              : `Extra family members (${extraMembers} slots)`,
          amount: extraMembers * plan.extraMemberAddonPaise,
          currency: 'INR',
        },
      },
    ];
  }

  const client = getRazorpaySubscriptionApiClient();
  const rzpSub = await client.createSubscription(payload);

  const cleanAttribution = sanitizeOrderAttribution(input.attribution);
  const nowIso = new Date().toISOString();
  const doc: SubscriptionDoc = {
    id: subscriptionDocId,
    uid: input.uid,
    planKey: input.planKey,
    itemKey: plan.itemKey,
    planTitle: plan.title,
    planId,
    razorpaySubscriptionId: rzpSub.id,
    status: normalizeSubscriptionStatus(rzpSub.status || 'created'),
    extraMembers,
    baseAmountInr: plan.baseAmountInr,
    addonAmountInr,
    amountInr: totalAmountInr,
    amountPaise: totalAmountPaise,
    currency: 'INR',
    mode: creds.mode,
    shortUrl: rzpSub.short_url ?? null,
    currentStart: unixSecondsToIso(rzpSub.current_start),
    currentEnd: unixSecondsToIso(rzpSub.current_end),
    chargeAt: unixSecondsToIso(rzpSub.charge_at),
    cancelAtCycleEnd: false,
    paymentIssue: false,
    graceUntil: null,
    paidCount: typeof rzpSub.paid_count === 'number' ? rzpSub.paid_count : 0,
    lastGrantedPaymentId: null,
    lastGrantedCycleKey: null,
    ...(cleanAttribution ? {attribution: cleanAttribution} : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const db = getAdminDb();
  await db.collection('subscriptions').doc(subscriptionDocId).set(doc);

  return {
    subscriptionId: rzpSub.id,
    subscriptionDocId,
    keyId: creds.keyId,
    planKey: input.planKey,
    planId,
    name: 'Divyantar',
    description:
      extraMembers > 0
        ? `${plan.title} + ${extraMembers} extra member${extraMembers > 1 ? 's' : ''} (₹${totalAmountInr}/month)`
        : `${plan.title} (₹${totalAmountInr}/month)`,
    amountInr: totalAmountInr,
    amountPaise: totalAmountPaise,
    extraMembers,
    currency: 'INR',
    prefill: {contact: (input.phone || '').trim()},
    mode: creds.mode,
  };
}

/**
 * Atomically activates a subscription or refreshes its monthly cycle credits.
 * - Idempotent on `paymentId` / `cycleKey` so verify + webhook retries never double-grant.
 * - Monthly credits (`subscriptionCredits`) overwrite/refresh to 30 (Plus) or 40 (Family)
 *   so unused monthly credits NEVER roll over.
 * - One-time question pack credits (`questionCredits`) and one-time report unlocks
 *   (`purchasedReports`) are NEVER touched.
 */
async function applySubscriptionActivationOrCharge(params: {
  subRef: FirebaseFirestore.DocumentReference;
  rzpEntity?: RazorpayApiSubscriptionEntity | null;
  paymentId?: string | null;
  paidAmountPaise?: number | null;
  isRenewal: boolean;
  now?: Date;
}): Promise<{
  alreadyGranted: boolean;
  subscription: SubscriptionDoc;
  state: UserBillingState;
}> {
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();
  const db = getAdminDb();

  const txResult = await db.runTransaction(async (tx) => {
    const subSnap = await tx.get(params.subRef);
    if (!subSnap.exists) {
      throw new RazorpayHttpError(404, 'subscription_not_found', 'Subscription record not found.');
    }
    const sub = subSnap.data() as SubscriptionDoc;
    const resolvedPlanKey =
      resolvePlanKeyFromPlanId(params.rzpEntity?.plan_id) ?? sub.planKey;
    const plan = RAZORPAY_SUBSCRIPTION_PLANS[resolvedPlanKey];

    const billingRef = db
      .collection('users')
      .doc(sub.uid)
      .collection('planState')
      .doc('current');
    const billingSnap = await tx.get(billingRef);
    const currentState = billingSnap.exists
      ? hydrateBillingDoc(sub.uid, billingSnap.data() as Partial<UserBillingState>, now)
      : hydrateBillingDoc(sub.uid, {}, now);

    const nextCurrentStart =
      unixSecondsToIso(params.rzpEntity?.current_start) ?? sub.currentStart ?? nowIso;
    const defaultCycleEnd = new Date(now.getTime() + 31 * 86_400_000).toISOString();
    const nextCurrentEnd =
      unixSecondsToIso(params.rzpEntity?.current_end) ?? sub.currentEnd ?? defaultCycleEnd;
    const nextChargeAt =
      unixSecondsToIso(params.rzpEntity?.charge_at) ?? sub.chargeAt ?? nextCurrentEnd;
    const nextPaidCount =
      typeof params.rzpEntity?.paid_count === 'number'
        ? params.rzpEntity.paid_count
        : Math.max(1, sub.paidCount + (params.isRenewal ? 1 : 0));

    const cleanPaymentId = (params.paymentId || '').trim() || null;
    const cycleKey =
      cleanPaymentId ||
      (params.rzpEntity?.current_start
        ? `start_${params.rzpEntity.current_start}`
        : `paid_${nextPaidCount}`);

    const alreadyGranted = Boolean(
      (cleanPaymentId && sub.lastGrantedPaymentId === cleanPaymentId) ||
        (!cleanPaymentId && sub.lastGrantedCycleKey === cycleKey && sub.status === 'active')
    );

    const extraMembers = resolvedPlanKey === 'FAMILY' ? Math.max(0, Math.min(3, sub.extraMembers)) : 0;
    const addonAmountInr = extraMembers * plan.extraMemberAddonInr;
    const amountInr = plan.baseAmountInr + addonAmountInr;

    const nextSub: SubscriptionDoc = {
      ...sub,
      planKey: resolvedPlanKey,
      itemKey: plan.itemKey,
      planTitle: plan.title,
      planId: params.rzpEntity?.plan_id || sub.planId,
      status: 'active',
      extraMembers,
      baseAmountInr: plan.baseAmountInr,
      addonAmountInr,
      amountInr,
      amountPaise: amountInr * 100,
      currentStart: nextCurrentStart,
      currentEnd: nextCurrentEnd,
      chargeAt: nextChargeAt,
      cancelAtCycleEnd: false,
      paymentIssue: false,
      graceUntil: null,
      paidCount: nextPaidCount,
      lastGrantedPaymentId: cleanPaymentId ?? sub.lastGrantedPaymentId,
      lastGrantedCycleKey: cycleKey,
      updatedAt: nowIso,
    };

    const nextState: UserBillingState = {
      ...currentState,
      unlockedReports: {
        ...currentState.unlockedReports,
        nextMonth: true,
        ...(resolvedPlanKey === 'FAMILY' ? {couple: true} : {}),
      },
      purchasedReports: {...(currentState.purchasedReports ?? {})},
      activeSubscription: plan.activeSubscription,
      subscriptionStatus: 'active',
      subscriptionId: nextSub.id,
      razorpaySubscriptionId: nextSub.razorpaySubscriptionId,
      subscriptionChargeAt: nextChargeAt,
      subscriptionCurrentEnd: nextCurrentEnd,
      subscriptionRenewsAt: nextCurrentEnd || nextChargeAt,
      subscriptionCancelAtCycleEnd: false,
      subscriptionGraceUntil: null,
      subscriptionPaymentIssue: false,
      subscriptionMonthlyAmountInr: amountInr,
      extraMemberSlots: extraMembers,
      unlocked90DayMap: true,
      hasPaidAny: true,
      // Monthly credits refresh (overwrite, NO rollover); one-time `questionCredits` untouched!
      subscriptionCredits: alreadyGranted
        ? Math.max(0, currentState.subscriptionCredits ?? 0)
        : plan.monthlyCredits,
      updatedAt: nowIso,
    };

    tx.set(params.subRef, nextSub, {merge: true});
    tx.set(billingRef, nextState, {merge: true});

    if (cleanPaymentId) {
      const paidPaise =
        typeof params.paidAmountPaise === 'number' && params.paidAmountPaise > 0
          ? params.paidAmountPaise
          : nextSub.amountPaise;
      const paidInr = Math.round(paidPaise / 100);
      const purchaseDocId = `subpay_${cleanPaymentId}`;
      const purchaseRef = db.collection('purchases').doc(purchaseDocId);
      const purchaseRecord: PurchaseDoc = {
        purchaseId: purchaseDocId,
        uid: sub.uid,
        productId: plan.itemKey,
        productTitle:
          params.isRenewal && nextPaidCount > 1
            ? `${plan.title} — Monthly renewal`
            : `${plan.title} — Monthly plan`,
        amountPaise: paidPaise,
        amountInr: paidInr,
        currency: 'INR',
        status: 'paid',
        razorpayOrderId: nextSub.razorpaySubscriptionId,
        razorpayPaymentId: cleanPaymentId,
        razorpayRefundId: null,
        razorpaySubscriptionId: nextSub.razorpaySubscriptionId,
        kind: 'subscription',
        mode: nextSub.mode,
        grantedCredits: plan.monthlyCredits,
        grantSource: params.isRenewal ? 'webhook' : 'verify',
        ...(sub.attribution ? {attribution: sub.attribution} : {}),
        createdAt: nowIso,
        paidAt: nowIso,
        updatedAt: nowIso,
      };
      tx.set(purchaseRef, purchaseRecord, {merge: true});
    }

    return {alreadyGranted, subscription: nextSub, state: nextState};
  });

  setUserBillingCache(txResult.subscription.uid, txResult.state);
  return {
    alreadyGranted: txResult.alreadyGranted,
    subscription: txResult.subscription,
    state: sanitizeBillingStateForClient(txResult.state),
  };
}

/**
 * Verifies Razorpay subscription checkout callback signature
 * (`HMAC_SHA256(razorpay_payment_id + '|' + razorpay_subscription_id, RAZORPAY_KEY_SECRET)`),
 * enforces ownership, fetches authoritative subscription state from Razorpay, and activates
 * benefits + 1st month credits idempotently.
 */
export async function verifyRazorpaySubscriptionForUser(input: {
  uid: string;
  razorpaySubscriptionId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
  clientUserAgent?: string | null;
}): Promise<{
  ok: true;
  alreadyGranted: boolean;
  message: string;
  metaEventId: string;
  metaPurchaseEventId: string;
  isFirstCharge: boolean;
  subscription: ClientSubscriptionSummary;
  state: UserBillingState;
}> {
  const creds = getRazorpayCredentials();
  if (creds.mode === 'unconfigured' || !creds.keySecret) {
    throw new RazorpayHttpError(503, 'razorpay_unconfigured', 'Online payments are unavailable.');
  }

  const validSig = verifyRazorpaySubscriptionSignature({
    paymentId: input.razorpayPaymentId,
    subscriptionId: input.razorpaySubscriptionId,
    signature: input.razorpaySignature,
    keySecret: creds.keySecret,
  });
  if (!validSig) {
    throw new RazorpayHttpError(
      400,
      'invalid_signature',
      'Subscription payment signature verification failed.'
    );
  }

  const found = await findSubscriptionDocByRazorpayId(input.razorpaySubscriptionId);
  if (!found) {
    throw new RazorpayHttpError(404, 'subscription_not_found', 'Subscription record not found.');
  }
  if (found.data.uid !== input.uid) {
    throw new RazorpayHttpError(
      403,
      'forbidden_subscription',
      'This subscription does not belong to your account.'
    );
  }

  const client = getRazorpaySubscriptionApiClient();
  let rzpEntity: RazorpayApiSubscriptionEntity | null = null;
  try {
    rzpEntity = await client.fetchSubscription(input.razorpaySubscriptionId);
  } catch (err) {
    if (err instanceof RazorpayHttpError && err.code === 'razorpay_auth_failed') {
      throw err;
    }
    // Signature is cryptographically verified; proceed safely if fetch is transiently slow.
    rzpEntity = null;
  }

  const result = await applySubscriptionActivationOrCharge({
    subRef: found.ref,
    rzpEntity,
    paymentId: input.razorpayPaymentId,
    isRenewal: false,
  });

  const metaEventId =
    result.subscription.metaEventId ||
    buildMetaSubscribeEventId(input.razorpaySubscriptionId, input.razorpayPaymentId);
  const metaPurchaseEventId =
    result.subscription.metaPurchaseEventId ||
    buildMetaPurchaseEventId(input.razorpayPaymentId);
  const isFirstCharge = result.subscription.paidCount <= 1;

  const capiDocPatch: Record<string, unknown> = {
    metaEventId,
    metaPurchaseEventId,
  };
  let shouldPersistPatch = false;

  if (!result.subscription.metaCapiSentAt) {
    const capiRes = await sendMetaCapiConversionEvent({
      eventName: 'Subscribe',
      eventId: metaEventId,
      valueInr: result.subscription.amountInr,
      contentName: result.subscription.itemKey,
      clientUserAgent: input.clientUserAgent,
    });
    if (capiRes.sent) {
      capiDocPatch.metaCapiSentAt = new Date().toISOString();
      shouldPersistPatch = true;
    }
  }

  if (isFirstCharge && !result.subscription.metaPurchaseCapiSentAt) {
    const purchaseCapiRes = await sendMetaCapiConversionEvent({
      eventName: 'Purchase',
      eventId: metaPurchaseEventId,
      valueInr: result.subscription.amountInr,
      contentName: result.subscription.itemKey,
      clientUserAgent: input.clientUserAgent,
    });
    if (purchaseCapiRes.sent) {
      capiDocPatch.metaPurchaseCapiSentAt = new Date().toISOString();
      shouldPersistPatch = true;
    }
  }

  if (shouldPersistPatch) {
    await found.ref.set(capiDocPatch, {merge: true}).catch(() => {});
  }

  const plan = RAZORPAY_SUBSCRIPTION_PLANS[result.subscription.planKey];
  return {
    ok: true,
    alreadyGranted: result.alreadyGranted,
    message:
      plan.planKey === 'FAMILY'
        ? `Welcome to ${plan.title}! ${plan.monthlyCredits} monthly questions, 90-day maps & Couple report unlocked.`
        : `Welcome to ${plan.title}! ${plan.monthlyCredits} monthly questions & 90-day Disha map unlocked.`,
    metaEventId,
    metaPurchaseEventId,
    isFirstCharge,
    subscription: toClientSubscriptionSummary(result.subscription),
    state: result.state,
  };
}

/**
 * Returns the user's active or most recent subscription alongside expiry-synced billing state.
 */
export async function getUserCurrentSubscription(
  uid: string,
  now = new Date()
): Promise<{
  subscription: ClientSubscriptionSummary | null;
  state: UserBillingState;
}> {
  const db = getAdminDb();
  const billingSnap = await db
    .collection('users')
    .doc(uid)
    .collection('planState')
    .doc('current')
    .get();
  const hydrated = billingSnap.exists
    ? hydrateBillingDoc(uid, billingSnap.data() as Partial<UserBillingState>, now)
    : hydrateBillingDoc(uid, {}, now);
  const expiryRes = applyBillingExpiry(hydrated, now);
  if (expiryRes.changed) {
    await db
      .collection('users')
      .doc(uid)
      .collection('planState')
      .doc('current')
      .set(expiryRes.state, {merge: true});
    setUserBillingCache(uid, expiryRes.state);
  }

  const subSnap = await db.collection('subscriptions').where('uid', '==', uid).limit(20).get();
  if (subSnap.empty) {
    return {
      subscription: null,
      state: sanitizeBillingStateForClient(expiryRes.state),
    };
  }

  const docs = subSnap.docs
    .map((d) => ({...(d.data() as SubscriptionDoc), id: (d.data() as SubscriptionDoc).id || d.id}))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  // Prefer an active / pending / cancelled-with-access subscription over abandoned 'created' intents
  const priorityOrder: RazorpaySubscriptionStatus[] = [
    'active',
    'pending',
    'authenticated',
    'cancelled',
    'halted',
    'completed',
    'created',
  ];
  const chosen =
    priorityOrder.map((st) => docs.find((d) => d.status === st)).find(Boolean) ?? docs[0];

  return {
    subscription: chosen ? toClientSubscriptionSummary(chosen) : null,
    state: sanitizeBillingStateForClient(expiryRes.state),
  };
}

/**
 * Cancels the user's active subscription at the end of the current paid cycle
 * via Razorpay (`cancel_at_cycle_end: 1`). User retains full access until `currentEnd`.
 */
export async function cancelRazorpaySubscriptionForUser(input: {
  uid: string;
  subscriptionDocId?: string;
}): Promise<{
  ok: true;
  message: string;
  subscription: ClientSubscriptionSummary;
  state: UserBillingState;
}> {
  const db = getAdminDb();
  let targetRef: FirebaseFirestore.DocumentReference | null = null;
  let targetDoc: SubscriptionDoc | null = null;

  if (input.subscriptionDocId) {
    const ref = db.collection('subscriptions').doc(input.subscriptionDocId);
    const snap = await ref.get();
    if (snap.exists) {
      const data = snap.data() as SubscriptionDoc;
      if (data.uid !== input.uid) {
        throw new RazorpayHttpError(403, 'forbidden_subscription', 'Forbidden subscription.');
      }
      targetRef = ref;
      targetDoc = {...data, id: data.id || snap.id};
    }
  } else {
    const snap = await db.collection('subscriptions').where('uid', '==', input.uid).limit(20).get();
    const docs = snap.docs
      .map((d) => ({
        ref: d.ref,
        data: {...(d.data() as SubscriptionDoc), id: (d.data() as SubscriptionDoc).id || d.id},
      }))
      .sort((a, b) => b.data.updatedAt.localeCompare(a.data.updatedAt));
    const active = docs.find(
      (x) =>
        x.data.status === 'active' ||
        x.data.status === 'pending' ||
        x.data.status === 'authenticated'
    );
    if (active) {
      targetRef = active.ref;
      targetDoc = active.data;
    }
  }

  if (!targetRef || !targetDoc) {
    throw new RazorpayHttpError(
      404,
      'no_active_subscription',
      'No active subscription found to cancel.'
    );
  }

  const client = getRazorpaySubscriptionApiClient();
  const cancelledEntity = await client.cancelSubscription(
    targetDoc.razorpaySubscriptionId,
    true // cancel_at_cycle_end = 1 so user keeps access through paid cycle
  );

  const now = new Date();
  const nowIso = now.toISOString();
  const effectiveEnd =
    unixSecondsToIso(cancelledEntity.current_end) ?? targetDoc.currentEnd ?? targetDoc.chargeAt;

  const billingRef = db
    .collection('users')
    .doc(input.uid)
    .collection('planState')
    .doc('current');

  const updated = await db.runTransaction(async (tx) => {
    const billingSnap = await tx.get(billingRef);
    const currentState = billingSnap.exists
      ? hydrateBillingDoc(input.uid, billingSnap.data() as Partial<UserBillingState>, now)
      : hydrateBillingDoc(input.uid, {}, now);

    const nextSub: SubscriptionDoc = {
      ...targetDoc!,
      status: 'cancelled',
      cancelAtCycleEnd: true,
      currentEnd: effectiveEnd ?? targetDoc!.currentEnd,
      updatedAt: nowIso,
    };

    const nextState: UserBillingState = {
      ...currentState,
      subscriptionStatus: 'cancelled',
      subscriptionCancelAtCycleEnd: true,
      subscriptionCurrentEnd: effectiveEnd ?? currentState.subscriptionCurrentEnd ?? null,
      subscriptionRenewsAt: effectiveEnd ?? currentState.subscriptionRenewsAt ?? null,
      updatedAt: nowIso,
    };

    tx.set(targetRef!, nextSub, {merge: true});
    tx.set(billingRef, nextState, {merge: true});
    return {sub: nextSub, state: nextState};
  });

  setUserBillingCache(input.uid, updated.state);
  return {
    ok: true,
    message: 'Subscription cancelled. Your access continues until the end of your current paid cycle.',
    subscription: toClientSubscriptionSummary(updated.sub),
    state: sanitizeBillingStateForClient(updated.state),
  };
}

/**
 * Adds extra family member add-ons (+₹99/mo per extra member, max 3 extra = 6 total)
 * onto an active Family subscription via Razorpay Subscription Add-ons API.
 */
export async function updateFamilySubscriptionAddonForUser(input: {
  uid: string;
  extraMembers: number;
}): Promise<{
  ok: true;
  message: string;
  subscription: ClientSubscriptionSummary;
  state: UserBillingState;
}> {
  const targetExtra = Math.floor(input.extraMembers);
  if (!Number.isFinite(targetExtra) || targetExtra < 1 || targetExtra > 3) {
    throw new RazorpayHttpError(
      400,
      'invalid_extra_members',
      'You can add between 1 and 3 extra family members (up to 6 total).'
    );
  }

  const db = getAdminDb();
  const snap = await db.collection('subscriptions').where('uid', '==', input.uid).limit(20).get();
  const activeFamily = snap.docs
    .map((d) => ({
      ref: d.ref,
      data: {...(d.data() as SubscriptionDoc), id: (d.data() as SubscriptionDoc).id || d.id},
    }))
    .sort((a, b) => b.data.updatedAt.localeCompare(a.data.updatedAt))
    .find(
      (x) =>
        x.data.planKey === 'FAMILY' &&
        (x.data.status === 'active' || x.data.status === 'authenticated')
    );

  if (!activeFamily) {
    throw new RazorpayHttpError(
      400,
      'family_subscription_required',
      'An active Family subscription is required to add extra family member slots.'
    );
  }

  const currentExtra = Math.max(0, activeFamily.data.extraMembers);
  const delta = targetExtra - currentExtra;
  if (delta <= 0) {
    throw new RazorpayHttpError(
      400,
      'addon_already_active',
      `You already have ${currentExtra} extra family member slot${currentExtra === 1 ? '' : 's'} active.`
    );
  }

  const plan = RAZORPAY_SUBSCRIPTION_PLANS.FAMILY;
  const client = getRazorpaySubscriptionApiClient();
  await client.createSubscriptionAddon(activeFamily.data.razorpaySubscriptionId, {
    item: {
      name: 'Extra Family Member',
      amount: plan.extraMemberAddonPaise,
      currency: 'INR',
    },
    quantity: delta,
  });

  const now = new Date();
  const nowIso = now.toISOString();
  const nextAddonInr = targetExtra * plan.extraMemberAddonInr;
  const nextTotalInr = plan.baseAmountInr + nextAddonInr;
  const billingRef = db
    .collection('users')
    .doc(input.uid)
    .collection('planState')
    .doc('current');

  const updated = await db.runTransaction(async (tx) => {
    const billingSnap = await tx.get(billingRef);
    const currentState = billingSnap.exists
      ? hydrateBillingDoc(input.uid, billingSnap.data() as Partial<UserBillingState>, now)
      : hydrateBillingDoc(input.uid, {}, now);

    const nextSub: SubscriptionDoc = {
      ...activeFamily.data,
      extraMembers: targetExtra,
      addonAmountInr: nextAddonInr,
      amountInr: nextTotalInr,
      amountPaise: nextTotalInr * 100,
      updatedAt: nowIso,
    };

    const nextState: UserBillingState = {
      ...currentState,
      extraMemberSlots: targetExtra,
      subscriptionMonthlyAmountInr: nextTotalInr,
      updatedAt: nowIso,
    };

    tx.set(activeFamily.ref, nextSub, {merge: true});
    tx.set(billingRef, nextState, {merge: true});
    return {sub: nextSub, state: nextState};
  });

  setUserBillingCache(input.uid, updated.state);
  return {
    ok: true,
    message: `Added ${delta} extra family member slot${delta > 1 ? 's' : ''} (+₹${delta * 99}/month).`,
    subscription: toClientSubscriptionSummary(updated.sub),
    state: sanitizeBillingStateForClient(updated.state),
  };
}

/**
 * Handles all 7 Razorpay subscription lifecycle webhooks inside the existing
 * verified & deduplicated `POST /api/billing/razorpay/webhook` handler:
 * - subscription.activated
 * - subscription.charged
 * - subscription.pending (3-day grace window + paymentIssue banner flag)
 * - subscription.halted (revoke recurring benefits; KEEP one-time pack credits & one-time reports)
 * - subscription.cancelled (keep access until period end `currentEnd`)
 * - subscription.completed (keep access until period end, then revert)
 * - subscription.updated (sync plan/dates/status)
 */
export async function handleRazorpaySubscriptionWebhookEvent(params: {
  event: string;
  eventId: string;
  payload: {
    subscription?: {entity?: RazorpayApiSubscriptionEntity};
    payment?: {entity?: {id?: string; amount?: number; status?: string}};
  };
  now?: Date;
}): Promise<string> {
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();
  const subEntity = params.payload?.subscription?.entity;
  const paymentEntity = params.payload?.payment?.entity;
  const rzpSubId = subEntity?.id;

  if (!rzpSubId) {
    return 'subscription_missing_id';
  }

  let found = await findSubscriptionDocByRazorpayId(rzpSubId);
  if (!found && subEntity?.notes?.subscriptionDocId) {
    const db = getAdminDb();
    const ref = db.collection('subscriptions').doc(subEntity.notes.subscriptionDocId);
    const snap = await ref.get();
    if (snap.exists) {
      const data = snap.data() as SubscriptionDoc;
      found = {ref, data: {...data, id: data.id || snap.id}};
    }
  }

  if (!found) {
    reportServerError(
      new Error(`Razorpay ${params.event} for unknown subscription ${rzpSubId} (eventId=${params.eventId})`),
      {
        source: 'server',
        route: '/api/billing/razorpay/webhook',
        method: 'POST',
        statusCode: 200,
      }
    );
    return 'subscription_not_found';
  }

  const db = getAdminDb();
  const billingRef = db
    .collection('users')
    .doc(found.data.uid)
    .collection('planState')
    .doc('current');

  if (params.event === 'subscription.activated') {
    const res = await applySubscriptionActivationOrCharge({
      subRef: found.ref,
      rzpEntity: subEntity,
      paymentId: paymentEntity?.id ?? null,
      paidAmountPaise: paymentEntity?.amount ?? null,
      isRenewal: false,
      now,
    });
    const actualPaidInr =
      typeof paymentEntity?.amount === 'number' && paymentEntity.amount > 0
        ? Math.round((paymentEntity.amount / 100) * 100) / 100
        : res.subscription.amountInr;
    const metaEventId =
      res.subscription.metaEventId ||
      buildMetaSubscribeEventId(rzpSubId, paymentEntity?.id ?? null);
    const metaPurchaseEventId =
      res.subscription.metaPurchaseEventId ||
      buildMetaPurchaseEventId(paymentEntity?.id || rzpSubId);
    const capiPatch: Record<string, unknown> = {metaEventId, metaPurchaseEventId};
    let patchNeeded = false;

    if (!res.subscription.metaCapiSentAt) {
      const capiRes = await sendMetaCapiConversionEvent({
        eventName: 'Subscribe',
        eventId: metaEventId,
        valueInr: actualPaidInr,
        contentName: res.subscription.itemKey,
      });
      if (capiRes.sent) {
        capiPatch.metaCapiSentAt = new Date().toISOString();
        patchNeeded = true;
      }
    }
    if (res.subscription.paidCount <= 1 && !res.subscription.metaPurchaseCapiSentAt) {
      const purchaseCapiRes = await sendMetaCapiConversionEvent({
        eventName: 'Purchase',
        eventId: metaPurchaseEventId,
        valueInr: actualPaidInr,
        contentName: res.subscription.itemKey,
      });
      if (purchaseCapiRes.sent) {
        capiPatch.metaPurchaseCapiSentAt = new Date().toISOString();
        patchNeeded = true;
      }
    }
    if (patchNeeded) {
      await found.ref.set(capiPatch, {merge: true}).catch(() => {});
    }
    return res.alreadyGranted ? 'subscription_activated_idempotent' : 'subscription_activated';
  }

  if (params.event === 'subscription.charged') {
    const res = await applySubscriptionActivationOrCharge({
      subRef: found.ref,
      rzpEntity: subEntity,
      paymentId: paymentEntity?.id ?? null,
      paidAmountPaise: paymentEntity?.amount ?? null,
      isRenewal: true,
      now,
    });
    // If this webhook is the verified first charge and CAPI hasn't fired yet, send Purchase + Subscribe once.
    if (res.subscription.paidCount <= 1 && (!res.subscription.metaPurchaseCapiSentAt || !res.subscription.metaCapiSentAt)) {
      const actualPaidInr =
        typeof paymentEntity?.amount === 'number' && paymentEntity.amount > 0
          ? Math.round((paymentEntity.amount / 100) * 100) / 100
          : res.subscription.amountInr;
      const metaEventId =
        res.subscription.metaEventId ||
        buildMetaSubscribeEventId(rzpSubId, paymentEntity?.id ?? null);
      const metaPurchaseEventId =
        res.subscription.metaPurchaseEventId ||
        buildMetaPurchaseEventId(paymentEntity?.id || rzpSubId);
      const capiPatch: Record<string, unknown> = {metaEventId, metaPurchaseEventId};
      let patchNeeded = false;

      if (!res.subscription.metaCapiSentAt) {
        const subCapi = await sendMetaCapiConversionEvent({
          eventName: 'Subscribe',
          eventId: metaEventId,
          valueInr: actualPaidInr,
          contentName: res.subscription.itemKey,
        });
        if (subCapi.sent) {
          capiPatch.metaCapiSentAt = new Date().toISOString();
          patchNeeded = true;
        }
      }
      if (!res.subscription.metaPurchaseCapiSentAt) {
        const purchaseCapi = await sendMetaCapiConversionEvent({
          eventName: 'Purchase',
          eventId: metaPurchaseEventId,
          valueInr: actualPaidInr,
          contentName: res.subscription.itemKey,
        });
        if (purchaseCapi.sent) {
          capiPatch.metaPurchaseCapiSentAt = new Date().toISOString();
          patchNeeded = true;
        }
      }
      if (patchNeeded) {
        await found.ref.set(capiPatch, {merge: true}).catch(() => {});
      }
    }
    return res.alreadyGranted ? 'subscription_charged_idempotent' : 'subscription_charged';
  }

  if (params.event === 'subscription.pending') {
    const updatedState = await db.runTransaction(async (tx) => {
      const subSnap = await tx.get(found!.ref);
      const sub = subSnap.data() as SubscriptionDoc;
      const billingSnap = await tx.get(billingRef);
      const currentState = billingSnap.exists
        ? hydrateBillingDoc(sub.uid, billingSnap.data() as Partial<UserBillingState>, now)
        : hydrateBillingDoc(sub.uid, {}, now);

      const existingGraceValid =
        sub.status === 'pending' &&
        sub.graceUntil &&
        Number.isFinite(Date.parse(sub.graceUntil));
      const graceUntil = existingGraceValid
        ? sub.graceUntil!
        : new Date(now.getTime() + SUBSCRIPTION_GRACE_DAYS * 86_400_000).toISOString();

      const nextSub: SubscriptionDoc = {
        ...sub,
        status: 'pending',
        paymentIssue: true,
        graceUntil,
        currentEnd: unixSecondsToIso(subEntity?.current_end) ?? sub.currentEnd,
        chargeAt: unixSecondsToIso(subEntity?.charge_at) ?? sub.chargeAt,
        updatedAt: nowIso,
      };

      const nextState: UserBillingState = {
        ...currentState,
        subscriptionStatus: 'pending',
        subscriptionPaymentIssue: true,
        subscriptionGraceUntil: graceUntil,
        updatedAt: nowIso,
      };

      tx.set(found!.ref, nextSub, {merge: true});
      tx.set(billingRef, nextState, {merge: true});
      return nextState;
    });
    setUserBillingCache(found.data.uid, updatedState);
    return 'subscription_pending_grace';
  }

  if (params.event === 'subscription.halted') {
    const updatedState = await db.runTransaction(async (tx) => {
      const subSnap = await tx.get(found!.ref);
      const sub = subSnap.data() as SubscriptionDoc;
      const billingSnap = await tx.get(billingRef);
      const currentState = billingSnap.exists
        ? hydrateBillingDoc(sub.uid, billingSnap.data() as Partial<UserBillingState>, now)
        : hydrateBillingDoc(sub.uid, {}, now);

      const nextSub: SubscriptionDoc = {
        ...sub,
        status: 'halted',
        paymentIssue: true,
        graceUntil: null,
        updatedAt: nowIso,
      };

      // Revoke ONLY recurring subscription entitlements; KEEP one-time pack credits & one-time reports!
      const revoked = revokeSubscriptionBenefitsOnState(currentState, nowIso);
      const nextState: UserBillingState = {
        ...revoked,
        subscriptionStatus: 'halted',
        subscriptionPaymentIssue: true,
      };

      tx.set(found!.ref, nextSub, {merge: true});
      tx.set(billingRef, nextState, {merge: true});
      return nextState;
    });
    setUserBillingCache(found.data.uid, updatedState);
    return 'subscription_halted_revoked';
  }

  if (params.event === 'subscription.cancelled' || params.event === 'subscription.completed') {
    const targetStatus: RazorpaySubscriptionStatus =
      params.event === 'subscription.completed' ? 'completed' : 'cancelled';
    const updatedState = await db.runTransaction(async (tx) => {
      const subSnap = await tx.get(found!.ref);
      const sub = subSnap.data() as SubscriptionDoc;
      const billingSnap = await tx.get(billingRef);
      const currentState = billingSnap.exists
        ? hydrateBillingDoc(sub.uid, billingSnap.data() as Partial<UserBillingState>, now)
        : hydrateBillingDoc(sub.uid, {}, now);

      const effectiveEnd =
        unixSecondsToIso(subEntity?.current_end) ??
        unixSecondsToIso(subEntity?.ended_at) ??
        sub.currentEnd ??
        sub.chargeAt;
      const stillWithinPaidCycle = Boolean(
        effectiveEnd && Number.isFinite(Date.parse(effectiveEnd)) && Date.parse(effectiveEnd) > now.getTime()
      );

      const nextSub: SubscriptionDoc = {
        ...sub,
        status: targetStatus,
        cancelAtCycleEnd: true,
        paymentIssue: false,
        graceUntil: null,
        currentEnd: effectiveEnd ?? sub.currentEnd,
        updatedAt: nowIso,
      };

      let nextState: UserBillingState;
      if (stillWithinPaidCycle) {
        nextState = {
          ...currentState,
          subscriptionStatus: targetStatus,
          subscriptionCancelAtCycleEnd: true,
          subscriptionPaymentIssue: false,
          subscriptionGraceUntil: null,
          subscriptionCurrentEnd: effectiveEnd!,
          subscriptionRenewsAt: effectiveEnd!,
          updatedAt: nowIso,
        };
      } else {
        const revoked = revokeSubscriptionBenefitsOnState(currentState, nowIso);
        nextState = {
          ...revoked,
          subscriptionStatus: targetStatus,
          subscriptionCancelAtCycleEnd: true,
          subscriptionPaymentIssue: false,
        };
      }

      tx.set(found!.ref, nextSub, {merge: true});
      tx.set(billingRef, nextState, {merge: true});
      return nextState;
    });
    setUserBillingCache(found.data.uid, updatedState);
    return targetStatus === 'completed' ? 'subscription_completed' : 'subscription_cancelled';
  }

  if (params.event === 'subscription.updated') {
    const updatedState = await db.runTransaction(async (tx) => {
      const subSnap = await tx.get(found!.ref);
      const sub = subSnap.data() as SubscriptionDoc;
      const billingSnap = await tx.get(billingRef);
      const currentState = billingSnap.exists
        ? hydrateBillingDoc(sub.uid, billingSnap.data() as Partial<UserBillingState>, now)
        : hydrateBillingDoc(sub.uid, {}, now);

      const resolvedPlanKey = resolvePlanKeyFromPlanId(subEntity?.plan_id) ?? sub.planKey;
      const plan = RAZORPAY_SUBSCRIPTION_PLANS[resolvedPlanKey];
      const nextStatus = subEntity?.status
        ? normalizeSubscriptionStatus(subEntity.status)
        : sub.status;
      const notesExtra = Number.parseInt(subEntity?.notes?.extraMembers ?? '', 10);
      const nextExtra =
        resolvedPlanKey === 'FAMILY'
          ? Number.isFinite(notesExtra) && notesExtra >= 0 && notesExtra <= 3
            ? notesExtra
            : sub.extraMembers
          : 0;
      const nextAddonInr = nextExtra * plan.extraMemberAddonInr;
      const nextTotalInr = plan.baseAmountInr + nextAddonInr;
      const nextCurrentEnd = unixSecondsToIso(subEntity?.current_end) ?? sub.currentEnd;
      const nextChargeAt = unixSecondsToIso(subEntity?.charge_at) ?? sub.chargeAt;

      const clearedIssue = nextStatus === 'active' || nextStatus === 'authenticated';
      const nextSub: SubscriptionDoc = {
        ...sub,
        planKey: resolvedPlanKey,
        itemKey: plan.itemKey,
        planTitle: plan.title,
        planId: subEntity?.plan_id || sub.planId,
        status: nextStatus,
        extraMembers: nextExtra,
        baseAmountInr: plan.baseAmountInr,
        addonAmountInr: nextAddonInr,
        amountInr: nextTotalInr,
        amountPaise: nextTotalInr * 100,
        currentStart: unixSecondsToIso(subEntity?.current_start) ?? sub.currentStart,
        currentEnd: nextCurrentEnd,
        chargeAt: nextChargeAt,
        paymentIssue: clearedIssue ? false : sub.paymentIssue,
        graceUntil: clearedIssue ? null : sub.graceUntil,
        updatedAt: nowIso,
      };

      const isActiveLike =
        nextStatus === 'active' || nextStatus === 'authenticated' || nextStatus === 'pending';
      const nextState: UserBillingState = isActiveLike
        ? {
            ...currentState,
            activeSubscription: plan.activeSubscription,
            subscriptionStatus: nextStatus,
            subscriptionCurrentEnd: nextCurrentEnd,
            subscriptionChargeAt: nextChargeAt,
            subscriptionRenewsAt: nextCurrentEnd || nextChargeAt,
            subscriptionPaymentIssue: clearedIssue ? false : currentState.subscriptionPaymentIssue,
            subscriptionGraceUntil: clearedIssue ? null : currentState.subscriptionGraceUntil,
            subscriptionMonthlyAmountInr: nextTotalInr,
            extraMemberSlots: nextExtra,
            unlocked90DayMap: true,
            unlockedReports: {
              ...currentState.unlockedReports,
              nextMonth: true,
              couple:
                resolvedPlanKey === 'FAMILY'
                  ? true
                  : Boolean(currentState.purchasedReports?.couple),
            },
            updatedAt: nowIso,
          }
        : {
            ...currentState,
            subscriptionStatus: nextStatus,
            subscriptionCurrentEnd: nextCurrentEnd,
            subscriptionChargeAt: nextChargeAt,
            updatedAt: nowIso,
          };

      tx.set(found!.ref, nextSub, {merge: true});
      tx.set(billingRef, nextState, {merge: true});
      return nextState;
    });
    setUserBillingCache(found.data.uid, updatedState);
    return 'subscription_updated';
  }

  return 'ignored';
}
