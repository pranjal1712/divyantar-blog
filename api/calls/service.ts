import crypto from 'crypto';
import {DateTime} from 'luxon';
import type {
  CallBirthDetails,
  CallBirthGender,
  CallBookingDraft,
  CallBookingEligibilityResponse,
  CallLanguage,
  CallListFilter,
  CallPaymentStatus,
  CallRequestRecord,
  CallRequestStatus,
  CallTimeWindow,
  CallUnpaidOverrideRecord,
  CallWindowSlot,
} from '../../src/types/ops.ts';
import type {EntitlementRecord} from '../../src/types/pack.ts';
import {ASTROLOGER_CALL_OFFER} from '../../src/lib/pricingCatalog.ts';
import {recordAdminAudit, type ConsoleActor} from '../console/dataAuth.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {invalidateUserEntitlementCache} from '../orders/service.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';
import {sendTypedPushToUser} from '../push/service.ts';
import {
  formatIstDateTimeServer,
  lookupUserContact,
} from '../whatsapp/service.ts';
import {notifyCallRequestCreated} from './notifications.ts';

const callsMemoryStore = new Map<string, CallRequestRecord>();
const callCreateLocks = new Map<string, Promise<unknown>>();

export const VALID_CALL_SLOTS = new Set<CallWindowSlot>(['Morning', 'Afternoon', 'Evening']);
export const VALID_CALL_LANGUAGES = new Set<CallLanguage>([
  'English',
  'Hindi',
  'Hinglish',
  'Marathi',
]);

/**
 * Explicit status state machine for Guide Call requests:
 * requested -> confirming | scheduled | cancelled
 * confirming -> scheduled | cancelled
 * scheduled -> completed | cancelled
 * completed -> (terminal)
 * cancelled -> (terminal)
 */
export const ALLOWED_CALL_TRANSITIONS: Record<CallRequestStatus, readonly CallRequestStatus[]> = {
  requested: ['confirming', 'scheduled', 'cancelled'],
  confirming: ['scheduled', 'cancelled'],
  scheduled: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

export function canTransitionCallStatus(
  from: CallRequestStatus,
  to: CallRequestStatus
): boolean {
  return ALLOWED_CALL_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertCallStatusTransition(
  from: CallRequestStatus,
  to: CallRequestStatus
): void {
  if (!canTransitionCallStatus(from, to)) {
    throw new Error(`Invalid call status transition: "${from}" -> "${to}".`);
  }
}

export function isValidHttpsMeetLink(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

export function validateCallWindows(rawWindows: unknown): CallTimeWindow[] {
  if (!Array.isArray(rawWindows) || rawWindows.length < 2 || rawWindows.length > 3) {
    throw new Error('Please choose 2 to 3 preferred time windows.');
  }

  const seen = new Set<string>();
  const clean: CallTimeWindow[] = [];

  for (const item of rawWindows) {
    if (!item || typeof item !== 'object') {
      throw new Error('Each time window must include a date and time of day.');
    }
    const rec = item as Record<string, unknown>;
    const date = typeof rec.date === 'string' ? rec.date.trim() : '';
    const slot =
      typeof rec.slot === 'string' ? (rec.slot.trim() as CallWindowSlot) : ('' as CallWindowSlot);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new Error('Each preferred date must be in YYYY-MM-DD format.');
    }
    if (!VALID_CALL_SLOTS.has(slot)) {
      throw new Error('Each preferred time must be Morning, Afternoon, or Evening.');
    }

    const key = `${date}:${slot}`;
    if (seen.has(key)) {
      throw new Error('Please choose distinct preferred time windows.');
    }
    seen.add(key);
    clean.push({date, slot});
  }

  return clean;
}

const VALID_BIRTH_GENDERS = new Set<CallBirthGender>([
  'female',
  'male',
  'non_binary',
  'prefer_not_to_say',
  '',
]);

export function validateCallBirthDetails(
  raw: unknown,
  fallbackName?: string
): CallBirthDetails {
  if (!raw || typeof raw !== 'object') {
    throw new Error(
      'Birth details are required before booking (name, date of birth, time of birth or time not known, and place of birth).'
    );
  }
  const obj = raw as Record<string, unknown>;
  const nameRaw =
    typeof obj.name === 'string' && obj.name.trim()
      ? obj.name.trim()
      : typeof fallbackName === 'string'
        ? fallbackName.trim()
        : '';
  if (nameRaw.length < 2) {
    throw new Error('Please enter your name for the birth chart.');
  }
  const name = nameRaw.slice(0, 80);

  const dob = typeof obj.dob === 'string' ? obj.dob.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) {
    throw new Error('Please enter your date of birth (YYYY-MM-DD).');
  }
  const parsedDob = DateTime.fromISO(dob, {zone: 'utc'});
  const currentYear = new Date().getUTCFullYear();
  if (!parsedDob.isValid || parsedDob.year < 1900 || parsedDob.year > currentYear) {
    throw new Error('Please enter a valid date of birth.');
  }

  const timeUnknown = obj.timeUnknown === true;
  const rawTob = typeof obj.tob === 'string' ? obj.tob.trim() : '';
  let tob = '';
  if (!timeUnknown) {
    if (!rawTob) {
      throw new Error('Please enter your time of birth or tick "Time not known".');
    }
    if (!/^([01]?\d|2[0-3]):[0-5]\d(\s?[AaPp][Mm])?$/.test(rawTob)) {
      throw new Error('Please enter a valid time of birth (e.g. 09:30).');
    }
    tob = rawTob.slice(0, 20);
  }

  const pob = typeof obj.pob === 'string' ? obj.pob.trim().slice(0, 120) : '';
  if (pob.length < 2) {
    throw new Error('Please enter your place of birth.');
  }

  const rawGender = typeof obj.gender === 'string' ? obj.gender.trim().toLowerCase() : '';
  const gender: CallBirthGender | undefined = VALID_BIRTH_GENDERS.has(rawGender as CallBirthGender)
    ? (rawGender as CallBirthGender)
    : undefined;

  return {
    name,
    dob,
    tob,
    timeUnknown,
    pob,
    ...(gender ? {gender} : {}),
  };
}

export function validateCallBookingDraft(input: {
  windows: unknown;
  language: unknown;
  question: unknown;
  topic?: unknown;
  birthDetails?: unknown;
  userName?: unknown;
  packId?: unknown;
}): CallBookingDraft {
  const windows = validateCallWindows(input.windows);
  const rawLang = typeof input.language === 'string' ? input.language.trim() : '';
  if (!VALID_CALL_LANGUAGES.has(rawLang as CallLanguage)) {
    throw new Error('Language must be English, Hindi, Hinglish, or Marathi.');
  }
  const question = typeof input.question === 'string' ? input.question.trim() : '';
  if (question.length < 3) {
    throw new Error('Please enter your question for the astrologer.');
  }
  if (question.length > 300) {
    throw new Error('Question must be 300 characters or fewer.');
  }
  const fallbackName =
    typeof input.userName === 'string' && input.userName.trim()
      ? input.userName.trim().slice(0, 80)
      : undefined;
  const birthDetails = validateCallBirthDetails(input.birthDetails, fallbackName);
  const userName = birthDetails.name || fallbackName;
  const topic =
    typeof input.topic === 'string' && input.topic.trim()
      ? input.topic.trim().slice(0, 60)
      : null;
  const packId =
    typeof input.packId === 'string' && input.packId.trim()
      ? input.packId.trim().slice(0, 80)
      : null;

  return {
    windows,
    language: rawLang as CallLanguage,
    question,
    topic,
    birthDetails,
    ...(userName ? {userName} : {}),
    packId,
  };
}

export class GuideCallEntitlementError extends Error {
  statusCode = 403;
  code = 'CALL_ENTITLEMENT_REQUIRED';
  constructor(message = 'A paid astrologer call or included call entitlement is required.') {
    super(message);
    this.name = 'GuideCallEntitlementError';
  }
}

export class GuideCallPaymentRequiredError extends Error {
  statusCode = 402;
  code = 'CALL_PAYMENT_REQUIRED';
  constructor(
    message = 'Payment is required before booking an astrologer call. Please complete payment first.'
  ) {
    super(message);
    this.name = 'GuideCallPaymentRequiredError';
  }
}

export class UnpaidCallScheduleBlockedError extends Error {
  statusCode = 403;
  code = 'UNPAID_CALL_SCHEDULE_BLOCKED';
  constructor(
    message = 'This call request is unpaid. Only an owner can override scheduling with a reason.'
  ) {
    super(message);
    this.name = 'UnpaidCallScheduleBlockedError';
  }
}

export class OwnerOverrideRequiredError extends Error {
  statusCode = 403;
  code = 'OWNER_ROLE_REQUIRED';
  constructor(message = 'Only an owner can override scheduling for an unpaid call request.') {
    super(message);
    this.name = 'OwnerOverrideRequiredError';
  }
}

/**
 * Classifies payment status cleanly on read without modifying existing Firestore records.
 */
export function resolveCallPaymentStatus(
  rec: Partial<CallRequestRecord> | null | undefined
): CallPaymentStatus {
  if (!rec || typeof rec !== 'object') return 'unpaid';
  if (
    rec.paymentStatus === 'paid' ||
    rec.paymentStatus === 'entitlement' ||
    rec.paymentStatus === 'unpaid'
  ) {
    return rec.paymentStatus;
  }
  if (
    (typeof rec.paymentId === 'string' && rec.paymentId.trim().length > 0) ||
    (typeof rec.paymentOrderId === 'string' && rec.paymentOrderId.trim().length > 0) ||
    (typeof rec.purchaseId === 'string' && rec.purchaseId.trim().length > 0)
  ) {
    return 'paid';
  }
  if (typeof rec.entitlementId === 'string' && rec.entitlementId.trim().length > 0) {
    return 'entitlement';
  }
  return 'unpaid';
}

export function normalizeCallRequestRecord(raw: CallRequestRecord): CallRequestRecord {
  const paymentStatus = resolveCallPaymentStatus(raw);
  return {
    ...raw,
    birthDetails: raw.birthDetails ?? null,
    topic: raw.topic ?? null,
    paymentStatus,
    paymentOrderId: raw.paymentOrderId ?? null,
    paymentId: raw.paymentId ?? null,
    purchaseId: raw.purchaseId ?? null,
    paymentAmountInr:
      typeof raw.paymentAmountInr === 'number' && Number.isFinite(raw.paymentAmountInr)
        ? raw.paymentAmountInr
        : null,
    paymentProductKey: raw.paymentProductKey ?? null,
    entitlementId: raw.entitlementId ?? null,
    unpaidOverride: raw.unpaidOverride ?? null,
  };
}

export function buildPaidCallRequestId(razorpayOrderId: string): string {
  const safe = razorpayOrderId
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 80);
  if (!safe) {
    throw new Error('Valid payment order ID is required.');
  }
  return `call_ord_${safe}`;
}

async function withCallLock<T>(lockKey: string, task: () => Promise<T>): Promise<T> {
  const prev = callCreateLocks.get(lockKey) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => gate);
  callCreateLocks.set(lockKey, chained);
  await prev;
  try {
    return await task();
  } finally {
    release();
    if (callCreateLocks.get(lockKey) === chained) {
      callCreateLocks.delete(lockKey);
    }
  }
}

async function persistCallRequest(
  record: CallRequestRecord
): Promise<{persistedToFirestore: boolean}> {
  const normalized = normalizeCallRequestRecord(record);
  callsMemoryStore.set(normalized.id, normalized);
  try {
    const db = getAdminDb();
    await db.collection('callRequests').doc(normalized.id).set(normalized, {merge: false});
    recordFirestoreWriteSuccess();
    return {persistedToFirestore: true};
  } catch (err) {
    handleFirestoreWriteError('callRequests.set', err);
    return {persistedToFirestore: false};
  }
}

function isUsablePrepaidCallEntitlement(
  ent: Partial<EntitlementRecord> | null | undefined
): ent is EntitlementRecord {
  if (!ent || typeof ent !== 'object') return false;
  if (ent.guideCallIncluded !== true) return false;
  if (ent.mode !== 'LIVE' && ent.mode !== 'TEST') return false;
  if (!ent.activeOrderId || ent.activeOrderId === 'free_access') return false;
  if (ent.guideCallConsumed === true) return false;
  if (typeof ent.guideCallRequestId === 'string' && ent.guideCallRequestId.trim().length > 0) {
    return false;
  }
  return true;
}

export async function getCallBookingEligibility(
  uid: string
): Promise<CallBookingEligibilityResponse> {
  const configuredPrice =
    typeof ASTROLOGER_CALL_OFFER.priceInr === 'number' &&
    Number.isFinite(ASTROLOGER_CALL_OFFER.priceInr) &&
    ASTROLOGER_CALL_OFFER.priceInr > 0
      ? ASTROLOGER_CALL_OFFER.priceInr
      : null;

  let hasUnusedEntitlement = false;
  let entitlementProduct: string | null = null;
  let unlinkedPaidPurchaseId: string | null = null;

  try {
    const db = getAdminDb();
    const entSnap = await db.collection('entitlements').doc(uid).get();
    if (entSnap.exists) {
      const ent = entSnap.data() as EntitlementRecord;
      if (isUsablePrepaidCallEntitlement(ent)) {
        hasUnusedEntitlement = true;
        entitlementProduct = ent.product || 'clarity_pack_call';
      }
    }

    const purchSnap = await db
      .collection('purchases')
      .where('uid', '==', uid)
      .where('productId', '==', 'session_astrologer')
      .where('status', '==', 'paid')
      .limit(10)
      .get();
    for (const doc of purchSnap.docs) {
      const data = (doc.data() ?? {}) as Record<string, unknown>;
      const linkedCallId =
        typeof data.callRequestId === 'string' ? data.callRequestId.trim() : '';
      if (!linkedCallId) {
        const orderId =
          typeof data.razorpayOrderId === 'string' ? data.razorpayOrderId.trim() : '';
        if (orderId) {
          const existingCall = await getCallRequestById(buildPaidCallRequestId(orderId));
          if (!existingCall) {
            unlinkedPaidPurchaseId =
              typeof data.purchaseId === 'string' && data.purchaseId ? data.purchaseId : doc.id;
            break;
          }
        }
      }
    }
  } catch {
    // Non-fatal; default to standard paid checkout
  }

  return {
    available: configuredPrice !== null,
    productId: 'session_astrologer',
    priceInr: configuredPrice,
    durationMinutes: ASTROLOGER_CALL_OFFER.durationMinutes,
    hasUnusedEntitlement,
    entitlementProduct,
    unlinkedPaidPurchaseId,
  };
}

export interface VerifiedPaymentCallRequestInput {
  uid: string;
  purchaseId: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  amountInr: number;
  productKey: string;
  callBookingDraft: CallBookingDraft;
  userPhone?: string;
}

/**
 * Idempotent server-only creator for a call request backed by a verified Razorpay payment.
 * Uses deterministic doc ID `call_ord_<razorpayOrderId>` inside a Firestore transaction so
 * concurrent client verify + Razorpay webhook calls can NEVER create a duplicate request.
 */
export async function createOrGetCallRequestForVerifiedPayment(
  input: VerifiedPaymentCallRequestInput
): Promise<{
  callRequest: CallRequestRecord;
  created: boolean;
  persistedToFirestore: boolean;
}> {
  const cleanOrderId = input.razorpayOrderId.trim();
  const cleanPaymentId = input.razorpayPaymentId.trim();
  const cleanPurchaseId = input.purchaseId.trim();
  if (!cleanOrderId || !cleanPaymentId || !cleanPurchaseId) {
    throw new GuideCallPaymentRequiredError('Verified payment details are required.');
  }

  const draft = validateCallBookingDraft(input.callBookingDraft);
  const callId = buildPaidCallRequestId(cleanOrderId);

  return withCallLock(`order:${cleanOrderId}`, async () => {
    const contact = await lookupUserContact(input.uid, draft.userName, input.userPhone);
    const nowIso = new Date().toISOString();
    const db = getAdminDb();
    const callRef = db.collection('callRequests').doc(callId);
    const purchaseRef = db.collection('purchases').doc(cleanPurchaseId);

    const txResult = await db.runTransaction(async (tx) => {
      const existingSnap = await tx.get(callRef);
      if (existingSnap.exists) {
        const existingData = normalizeCallRequestRecord({
          ...(existingSnap.data() as CallRequestRecord),
          id: existingSnap.id,
        });
        return {callRequest: existingData, created: false};
      }

      const purchaseSnap = await tx.get(purchaseRef);
      if (purchaseSnap.exists) {
        const pData = (purchaseSnap.data() ?? {}) as Record<string, unknown>;
        if (pData.uid && pData.uid !== input.uid) {
          throw new GuideCallEntitlementError('This payment belongs to another account.');
        }
        if (pData.status !== 'paid') {
          throw new GuideCallPaymentRequiredError('Payment is not verified yet.');
        }
      }

      const record: CallRequestRecord = {
        id: callId,
        uid: input.uid,
        packId: draft.packId ?? null,
        userName: draft.birthDetails.name || contact.name,
        userPhone: contact.phone,
        birthDetails: draft.birthDetails,
        topic: draft.topic ?? null,
        windows: draft.windows,
        language: draft.language,
        question: draft.question,
        status: 'requested',
        scheduledAt: null,
        meetLink: null,
        guideName: null,
        nextStep: null,
        cancelReason: null,
        whatsappHandoffShown: true,
        paymentStatus: 'paid',
        paymentOrderId: cleanOrderId,
        paymentId: cleanPaymentId,
        purchaseId: cleanPurchaseId,
        paymentAmountInr: input.amountInr,
        paymentProductKey: input.productKey,
        entitlementId: null,
        unpaidOverride: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      tx.set(callRef, record);
      if (purchaseSnap.exists) {
        tx.set(
          purchaseRef,
          {callRequestId: callId, updatedAt: nowIso},
          {merge: true}
        );
      }

      return {callRequest: record, created: true};
    });

    callsMemoryStore.set(txResult.callRequest.id, txResult.callRequest);
    recordFirestoreWriteSuccess();

    if (txResult.created) {
      await notifyCallRequestCreated(txResult.callRequest);
      await sendTypedPushToUser(txResult.callRequest.uid, 'guideCallUpdates', {
        title: 'Your 30-minute session is booked',
        body: `INR ${input.amountInr.toLocaleString('en-IN')} paid. We will confirm your exact time on WhatsApp.`,
        link: '/guide',
      }).catch(() => {});
    }

    return {
      callRequest: txResult.callRequest,
      created: txResult.created,
      persistedToFirestore: true,
    };
  });
}

export interface CreateCallRequestInput {
  uid: string;
  packId?: string | null;
  purchaseId?: string | null;
  paymentOrderId?: string | null;
  userName?: string;
  userPhone?: string;
  birthDetails?: unknown;
  topic?: unknown;
  windows: unknown;
  language: unknown;
  question: unknown;
}

/**
 * Server-side call request creation strictly gated behind:
 * (1) a verified paid Razorpay purchase for `session_astrologer` (idempotent: 1 payment = 1 call), OR
 * (2) a valid, unused prepaid call entitlement (consumed atomically exactly once).
 * Any unpaid caller is rejected with GuideCallPaymentRequiredError (HTTP 402).
 */
export async function createCallRequest(
  input: CreateCallRequestInput
): Promise<{callRequest: CallRequestRecord; persistedToFirestore: boolean}> {
  const draft = validateCallBookingDraft({
    windows: input.windows,
    language: input.language,
    question: input.question,
    topic: input.topic,
    birthDetails: input.birthDetails,
    userName: input.userName,
    packId: input.packId,
  });

  const db = getAdminDb();

  // Path 1: Explicit or unlinked verified paid purchase for session_astrologer
  const explicitPurchaseId =
    typeof input.purchaseId === 'string' && input.purchaseId.trim()
      ? input.purchaseId.trim()
      : null;
  const explicitOrderId =
    typeof input.paymentOrderId === 'string' && input.paymentOrderId.trim()
      ? input.paymentOrderId.trim()
      : null;

  if (explicitPurchaseId || explicitOrderId) {
    let purchaseData: Record<string, unknown> | null = null;
    let resolvedPurchaseId = explicitPurchaseId ?? '';

    if (explicitPurchaseId) {
      const snap = await db.collection('purchases').doc(explicitPurchaseId).get();
      if (snap.exists) {
        purchaseData = (snap.data() ?? {}) as Record<string, unknown>;
        resolvedPurchaseId =
          typeof purchaseData.purchaseId === 'string' && purchaseData.purchaseId
            ? purchaseData.purchaseId
            : snap.id;
      }
    } else if (explicitOrderId) {
      const snap = await db
        .collection('purchases')
        .where('razorpayOrderId', '==', explicitOrderId)
        .limit(1)
        .get();
      if (!snap.empty) {
        const doc = snap.docs[0];
        purchaseData = (doc.data() ?? {}) as Record<string, unknown>;
        resolvedPurchaseId =
          typeof purchaseData.purchaseId === 'string' && purchaseData.purchaseId
            ? purchaseData.purchaseId
            : doc.id;
      }
    }

    if (!purchaseData) {
      throw new GuideCallPaymentRequiredError(
        'No verified call payment found for this order. Please complete payment first.'
      );
    }
    if (purchaseData.uid !== input.uid) {
      throw new GuideCallEntitlementError('This payment belongs to another account.');
    }
    if (purchaseData.productId !== 'session_astrologer') {
      throw new GuideCallPaymentRequiredError(
        'This purchase does not include an astrologer call.'
      );
    }
    if (purchaseData.status !== 'paid') {
      throw new GuideCallPaymentRequiredError(
        'Your payment has not been confirmed yet. Please complete payment first.'
      );
    }
    const orderId = String(purchaseData.razorpayOrderId ?? '').trim();
    const paymentId = String(purchaseData.razorpayPaymentId ?? '').trim();
    const amountInr =
      typeof purchaseData.amountInr === 'number' && Number.isFinite(purchaseData.amountInr)
        ? purchaseData.amountInr
        : ASTROLOGER_CALL_OFFER.priceInr;
    if (!orderId || !paymentId) {
      throw new GuideCallPaymentRequiredError(
        'Payment confirmation is incomplete. Please try again.'
      );
    }

    const res = await createOrGetCallRequestForVerifiedPayment({
      uid: input.uid,
      purchaseId: resolvedPurchaseId,
      razorpayOrderId: orderId,
      razorpayPaymentId: paymentId,
      amountInr,
      productKey: 'session_astrologer',
      callBookingDraft: draft,
      userPhone: input.userPhone,
    });
    return {
      callRequest: res.callRequest,
      persistedToFirestore: res.persistedToFirestore,
    };
  }

  // Path 2: Valid unused prepaid call entitlement (e.g. clarity_pack_call), consumed atomically ONCE
  return withCallLock(`entitlement:${input.uid}`, async () => {
    const contact = await lookupUserContact(input.uid, draft.userName, input.userPhone);
    const nowIso = new Date().toISOString();
    const entRef = db.collection('entitlements').doc(input.uid);
    const callId = `call_ent_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
    const callRef = db.collection('callRequests').doc(callId);

    const record = await db.runTransaction(async (tx) => {
      const entSnap = await tx.get(entRef);
      if (!entSnap.exists) {
        throw new GuideCallPaymentRequiredError();
      }
      const ent = entSnap.data() as EntitlementRecord | undefined;
      if (!isUsablePrepaidCallEntitlement(ent)) {
        const rawEnt = entSnap.data() as Partial<EntitlementRecord> | undefined;
        if (rawEnt?.guideCallIncluded && rawEnt?.guideCallConsumed) {
          throw new GuideCallPaymentRequiredError(
            'Your included astrologer call has already been used. Please pay ₹1,000 to book another call.'
          );
        }
        throw new GuideCallPaymentRequiredError();
      }

      const newRecord: CallRequestRecord = {
        id: callId,
        uid: input.uid,
        packId: draft.packId ?? null,
        userName: draft.birthDetails.name || contact.name,
        userPhone: contact.phone,
        birthDetails: draft.birthDetails,
        topic: draft.topic ?? null,
        windows: draft.windows,
        language: draft.language,
        question: draft.question,
        status: 'requested',
        scheduledAt: null,
        meetLink: null,
        guideName: null,
        nextStep: null,
        cancelReason: null,
        whatsappHandoffShown: true,
        paymentStatus: 'entitlement',
        paymentOrderId: ent.activeOrderId || null,
        paymentId: null,
        purchaseId: null,
        paymentAmountInr: null,
        paymentProductKey: ent.product || 'clarity_pack_call',
        entitlementId: ent.activeOrderId || input.uid,
        unpaidOverride: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      tx.set(
        entRef,
        {
          guideCallConsumed: true,
          guideCallConsumedAt: nowIso,
          guideCallRequestId: callId,
          updatedAt: nowIso,
        },
        {merge: true}
      );
      tx.set(callRef, newRecord);
      return newRecord;
    });

    invalidateUserEntitlementCache(input.uid);
    callsMemoryStore.set(record.id, record);
    recordFirestoreWriteSuccess();
    await notifyCallRequestCreated(record);
    await sendTypedPushToUser(record.uid, 'guideCallUpdates', {
      title: 'Your 30-minute session is booked',
      body: 'Your included session is confirmed. We will confirm your exact time on WhatsApp.',
      link: '/guide',
    }).catch(() => {});

    return {callRequest: record, persistedToFirestore: true};
  });
}

export async function markCallWhatsappHandoffShown(
  id: string,
  uid: string
): Promise<{callRequest: CallRequestRecord; persistedToFirestore: boolean}> {
  const existing = await getCallRequestById(id);
  if (!existing) {
    throw new Error('Call request not found.');
  }
  if (existing.uid !== uid) {
    throw new Error('Not authorized to update this call request.');
  }
  if (existing.whatsappHandoffShown === true) {
    return {callRequest: existing, persistedToFirestore: true};
  }
  const updated: CallRequestRecord = {
    ...existing,
    whatsappHandoffShown: true,
    updatedAt: new Date().toISOString(),
  };
  const {persistedToFirestore} = await persistCallRequest(updated);
  return {callRequest: updated, persistedToFirestore};
}

export async function getCallRequestById(id: string): Promise<CallRequestRecord | null> {
  try {
    const db = getAdminDb();
    const snap = await db.collection('callRequests').doc(id).get();
    if (snap.exists) {
      const data = snap.data() as CallRequestRecord;
      const merged = normalizeCallRequestRecord({...data, id: data.id || snap.id});
      callsMemoryStore.set(id, merged);
      return merged;
    }
  } catch {
    // Fallback to memory mirror
  }
  const mem = callsMemoryStore.get(id);
  return mem ? normalizeCallRequestRecord(mem) : null;
}

export async function listUserCallRequests(uid: string): Promise<CallRequestRecord[]> {
  const candidates = new Map<string, CallRequestRecord>();
  for (const item of callsMemoryStore.values()) {
    if (item.uid === uid) candidates.set(item.id, normalizeCallRequestRecord(item));
  }

  try {
    const db = getAdminDb();
    const snap = await db.collection('callRequests').where('uid', '==', uid).get();
    for (const docSnap of snap.docs) {
      const data = docSnap.data() as CallRequestRecord;
      const id = data.id || docSnap.id;
      const merged = normalizeCallRequestRecord({...data, id});
      candidates.set(id, merged);
      callsMemoryStore.set(id, merged);
    }
  } catch {
    // Fallback to memory mirror
  }

  return Array.from(candidates.values()).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
}

export async function getLatestUserCallRequest(uid: string): Promise<CallRequestRecord | null> {
  const sorted = await listUserCallRequests(uid);
  return sorted[0] ?? null;
}

export async function getAllCallRequestsRaw(): Promise<CallRequestRecord[]> {
  const merged = new Map<string, CallRequestRecord>();
  for (const item of callsMemoryStore.values()) {
    merged.set(item.id, normalizeCallRequestRecord(item));
  }

  try {
    const db = getAdminDb();
    const snap = await db.collection('callRequests').get();
    for (const docSnap of snap.docs) {
      const data = docSnap.data() as CallRequestRecord;
      const id = data.id || docSnap.id;
      const rec = normalizeCallRequestRecord({...data, id});
      merged.set(id, rec);
      callsMemoryStore.set(id, rec);
    }
  } catch {
    // Fallback to memory mirror
  }

  return Array.from(merged.values());
}

export function filterCallRequestsByPreset(
  records: CallRequestRecord[],
  filter: CallListFilter,
  now: Date = new Date()
): CallRequestRecord[] {
  const nowIst = DateTime.fromJSDate(now, {zone: 'utc'}).setZone('Asia/Kolkata');
  const todayIstDate = nowIst.toISODate();

  const filtered = records.filter((rec) => {
    switch (filter) {
      case 'needs_scheduling':
        return rec.status === 'requested' || rec.status === 'confirming';
      case 'today': {
        if (rec.status !== 'scheduled' || !rec.scheduledAt) return false;
        const schedIst = DateTime.fromISO(rec.scheduledAt, {zone: 'utc'}).setZone('Asia/Kolkata');
        return schedIst.isValid && schedIst.toISODate() === todayIstDate;
      }
      case 'upcoming': {
        if (rec.status !== 'scheduled' || !rec.scheduledAt) return false;
        const schedMs = Date.parse(rec.scheduledAt);
        return Number.isFinite(schedMs) && schedMs >= now.getTime();
      }
      case 'requested':
      case 'confirming':
      case 'scheduled':
      case 'completed':
      case 'cancelled':
        return rec.status === filter;
      case 'all':
      default:
        return true;
    }
  });

  if (filter === 'today' || filter === 'upcoming' || filter === 'scheduled') {
    return filtered.sort((a, b) => (a.scheduledAt ?? '').localeCompare(b.scheduledAt ?? ''));
  }
  return filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listCallRequests(
  filter: CallListFilter = 'needs_scheduling'
): Promise<CallRequestRecord[]> {
  const all = await getAllCallRequestsRaw();
  return filterCallRequestsByPreset(all, filter);
}

export async function markCallConfirming(
  id: string
): Promise<{callRequest: CallRequestRecord; persistedToFirestore: boolean}> {
  const existing = await getCallRequestById(id);
  if (!existing) throw new Error('Call request not found.');
  assertCallStatusTransition(existing.status, 'confirming');

  const updated: CallRequestRecord = {
    ...existing,
    status: 'confirming',
    updatedAt: new Date().toISOString(),
  };

  const {persistedToFirestore} = await persistCallRequest(updated);
  return {callRequest: updated, persistedToFirestore};
}

export interface ScheduleCallInput {
  scheduledAt: string; // ISO string or IST datetime string
  meetLink: string;
  guideName: string;
  ownerOverride?: boolean;
  overrideReason?: string;
}

export interface ScheduleCallActorContext {
  uid: string;
  email: string;
  role: 'owner' | 'astrologer' | 'guide_or_admin';
  isOwner: boolean;
  consoleActor?: ConsoleActor | null;
}

export async function scheduleCallRequest(
  id: string,
  input: ScheduleCallInput,
  actor?: ScheduleCallActorContext
): Promise<{callRequest: CallRequestRecord; persistedToFirestore: boolean}> {
  const existing = await getCallRequestById(id);
  if (!existing) throw new Error('Call request not found.');
  assertCallStatusTransition(existing.status, 'scheduled');

  const paymentStatus = resolveCallPaymentStatus(existing);
  let unpaidOverride: CallUnpaidOverrideRecord | null = existing.unpaidOverride ?? null;

  if (paymentStatus === 'unpaid') {
    if (!input.ownerOverride) {
      throw new UnpaidCallScheduleBlockedError();
    }
    if (!actor?.isOwner) {
      throw new OwnerOverrideRequiredError();
    }
    const cleanReason = (input.overrideReason ?? '').trim().slice(0, 300);
    if (cleanReason.length < 5) {
      throw new Error('Please enter a reason (at least 5 characters) to override an unpaid call.');
    }
    unpaidOverride = {
      actorUid: actor.uid,
      actorEmail: actor.email || `owner:${actor.uid}`,
      reason: cleanReason,
      overriddenAt: new Date().toISOString(),
    };
  }

  const parsedDt = DateTime.fromISO(input.scheduledAt, {zone: 'Asia/Kolkata'});
  if (!parsedDt.isValid) {
    throw new Error('Please enter a valid scheduled date and time (IST).');
  }
  const scheduledUtcIso = parsedDt.toUTC().toISO();
  if (!scheduledUtcIso) {
    throw new Error('Unable to parse scheduled date and time.');
  }

  const meetLink = (input.meetLink ?? '').trim();
  if (!isValidHttpsMeetLink(meetLink)) {
    throw new Error('Meet link must be a valid https:// URL.');
  }

  const guideName = (input.guideName ?? '').trim().slice(0, 80);
  if (!guideName) {
    throw new Error('Guide name is required.');
  }

  const updated: CallRequestRecord = {
    ...existing,
    status: 'scheduled',
    scheduledAt: scheduledUtcIso,
    meetLink,
    guideName,
    unpaidOverride,
    updatedAt: new Date().toISOString(),
  };

  const {persistedToFirestore} = await persistCallRequest(updated);

  if (paymentStatus === 'unpaid' && unpaidOverride && actor?.isOwner) {
    const auditActor: ConsoleActor = actor.consoleActor ?? {
      uid: actor.uid,
      email: actor.email || '',
      role: 'owner',
      adminDocId: actor.uid,
    };
    await recordAdminAudit({
      actor: auditActor,
      action: 'call_schedule_unpaid_override',
      target: id,
      filters: {
        reason: unpaidOverride.reason,
        callUid: existing.uid,
        paymentStatus: 'unpaid',
      },
      rowCount: 1,
    });
  }

  await sendTypedPushToUser(updated.uid, 'guideCallUpdates', {
    title: 'Your Divyantar astrologer call is scheduled',
    body: `${updated.guideName ?? 'Your astrologer'} is booked for ${formatIstDateTimeServer(scheduledUtcIso)}.`,
    link: '/disha',
  });

  return {callRequest: updated, persistedToFirestore};
}

export async function completeCallRequest(
  id: string,
  nextStepRaw: string
): Promise<{callRequest: CallRequestRecord; persistedToFirestore: boolean}> {
  const existing = await getCallRequestById(id);
  if (!existing) throw new Error('Call request not found.');
  assertCallStatusTransition(existing.status, 'completed');

  const nextStep = (nextStepRaw ?? '').trim().slice(0, 500);
  if (nextStep.length < 3) {
    throw new Error('Please enter a short next step for the user.');
  }

  const updated: CallRequestRecord = {
    ...existing,
    status: 'completed',
    nextStep,
    updatedAt: new Date().toISOString(),
  };

  const {persistedToFirestore} = await persistCallRequest(updated);

  await sendTypedPushToUser(updated.uid, 'guideCallUpdates', {
    title: 'Your guide saved a next step',
    body: nextStep.slice(0, 120),
    link: '/disha',
  });

  return {callRequest: updated, persistedToFirestore};
}

export async function cancelCallRequest(
  id: string,
  reason?: string
): Promise<{callRequest: CallRequestRecord; persistedToFirestore: boolean}> {
  const existing = await getCallRequestById(id);
  if (!existing) throw new Error('Call request not found.');
  assertCallStatusTransition(existing.status, 'cancelled');

  const updated: CallRequestRecord = {
    ...existing,
    status: 'cancelled',
    cancelReason: typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 200) : null,
    updatedAt: new Date().toISOString(),
  };

  const {persistedToFirestore} = await persistCallRequest(updated);
  return {callRequest: updated, persistedToFirestore};
}

export async function deleteUserCallRequests(uid: string): Promise<void> {
  for (const [id, rec] of callsMemoryStore.entries()) {
    if (rec.uid === uid) callsMemoryStore.delete(id);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('callRequests').where('uid', '==', uid).get();
    for (const docSnap of snap.docs) {
      await docSnap.ref.delete();
    }
  } catch {
    // Best-effort cleanup
  }
}

export function resetCallsMemoryForTest(): void {
  callsMemoryStore.clear();
  callCreateLocks.clear();
}
