import crypto from 'crypto';
import type {
  ClarityProductKey,
  EntitlementRecord,
  OrderRecord,
  ProductCatalogEntry,
} from '../../src/types/pack.ts';
import {getLaunchFlag} from '../config/launchDefaults.ts';
import {isLivePaywallMode} from '../config/launchFlags.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';

/**
 * Aligned with pricingCatalog (₹399 Detailed/Yearly Report, ₹1,000 Astrologer Call).
 * During beta (PAYWALL_MODE=beta), access remains open via getUserEntitlement;
 * when PAYWALL_MODE=live, real entitlements gate access.
 */
export const CLARITY_PRODUCTS: Record<ClarityProductKey, ProductCatalogEntry> = {
  clarity_pack: {
    key: 'clarity_pack',
    label: '90-day Disha',
    subtitle: 'Personal timing plan with concrete weekly steps',
    amount: 299,
    includesGuideCall: false,
  },
  clarity_pack_call: {
    key: 'clarity_pack_call',
    label: 'Detailed Report + Astrologer Call',
    subtitle: 'Personal timing plan + 30-minute astrologer call',
    amount: 1399,
    includesGuideCall: true,
  },
  guide_call: {
    key: 'guide_call',
    label: 'Astrologer Call (30 min)',
    subtitle: 'One-to-one voice call with a Divyantar astrologer',
    amount: 1000,
    includesGuideCall: true,
  },
};

const ordersMemoryStore = new Map<string, OrderRecord>();
const entitlementsMemoryStore = new Map<string, EntitlementRecord>();
const ENTITLEMENT_CACHE_TTL_MS = 60_000;
const ORDERS_LIST_CACHE_TTL_MS = 2 * 60 * 1000;
const entitlementFetchedAt = new Map<string, number>();
let ordersListFetchedAt = 0;

/**
 * Code-controlled switch for open auto-release mode (api/config/launchDefaults.ts).
 * Always ignores process.env.TESTING_OPEN_REPORT and always returns false when PAYWALL_MODE=live.
 */
export function isTestingOpenReportEnabled(rawValue?: string): boolean {
  if (isLivePaywallMode()) return false;
  const cleanedRaw =
    typeof rawValue === 'string'
      ? rawValue.trim().replace(/^["']+/, '').replace(/["']+$/, '').trim()
      : '';
  const effective =
    cleanedRaw !== ''
      ? cleanedRaw.toLowerCase()
      : getLaunchFlag('TESTING_OPEN_REPORT').toLowerCase();
  return effective !== 'false' && effective !== '0' && effective !== 'no' && effective !== 'off';
}

export function extractHostname(rawHostHeader: string | undefined): string {
  if (!rawHostHeader) return '';
  const first = rawHostHeader.split(',')[0]?.trim().toLowerCase() ?? '';
  if (!first) return '';
  if (first.startsWith('[')) {
    const endBracket = first.indexOf(']');
    return endBracket > 0 ? first.slice(1, endBracket) : first;
  }
  return first.split(':')[0] ?? '';
}

/**
 * Preview/dev hosts: localhost, 127.0.0.1, ::1, and AI Studio preview hosts.
 */
export function isPreviewOrDevHost(rawHostHeader: string | undefined): boolean {
  const hostname = extractHostname(rawHostHeader);
  if (!hostname) return false;
  if (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname === '0.0.0.0'
  ) {
    return true;
  }
  // Private RFC1918 proxy hops inside dev/preview containers (never a published public domain)
  if (/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(hostname)) {
    return true;
  }
  if (/^ais-(?:dev|pre)-[a-z0-9-]+(?:\.[a-z0-9-]+)*\.run\.app$/i.test(hostname)) {
    return true;
  }
  if (/(?:^|\.)(?:scf\.usercontent\.goog|aistudio\.google\.com)$/i.test(hostname)) {
    return true;
  }
  return false;
}

export function isValidClarityProduct(value: unknown): value is ClarityProductKey {
  return value === 'clarity_pack' || value === 'clarity_pack_call' || value === 'guide_call';
}

/**
 * Phase 1c: All onboarded users have free access to plans and request-based guide calls.
 */
export function buildFreeAccessEntitlement(uid: string): EntitlementRecord {
  const nowIso = new Date().toISOString();
  return {
    uid,
    clarityPack: true,
    guideCallIncluded: true,
    product: 'clarity_pack_call',
    activeOrderId: 'free_access',
    mode: 'FREE',
    grantedAt: nowIso,
    updatedAt: nowIso,
  };
}

export function buildLockedEntitlement(uid: string): EntitlementRecord {
  const nowIso = new Date().toISOString();
  return {
    uid,
    clarityPack: false,
    guideCallIncluded: false,
    product: 'clarity_pack',
    activeOrderId: '',
    mode: 'LOCKED' as EntitlementRecord['mode'],
    grantedAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function createFreeEntitlement(
  uid: string,
  product: ClarityProductKey = 'clarity_pack_call'
): Promise<{
  order: OrderRecord;
  entitlement: EntitlementRecord;
  persistedToFirestore: boolean;
}> {
  const nowIso = new Date().toISOString();
  const orderId = `ord_free_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const order: OrderRecord = {
    id: orderId,
    uid,
    product,
    amount: 0,
    mode: 'FREE',
    status: 'free_granted',
    createdAt: nowIso,
  };
  const entitlement: EntitlementRecord = {
    uid,
    clarityPack: true,
    guideCallIncluded: true,
    product,
    activeOrderId: orderId,
    mode: 'FREE',
    grantedAt: nowIso,
    updatedAt: nowIso,
  };
  ordersMemoryStore.set(orderId, order);
  entitlementsMemoryStore.set(uid, entitlement);
  entitlementFetchedAt.set(uid, Date.now());
  ordersListFetchedAt = 0;

  let persistedToFirestore = false;
  try {
    const db = getAdminDb();
    await db.collection('entitlements').doc(uid).set(entitlement, {merge: true});
    recordFirestoreWriteSuccess();
    persistedToFirestore = true;
  } catch (err) {
    handleFirestoreWriteError('entitlements.set', err);
  }
  return {order, entitlement, persistedToFirestore};
}

export function invalidateUserEntitlementCache(uid: string): void {
  entitlementsMemoryStore.delete(uid);
  entitlementFetchedAt.delete(uid);
}

export async function getUserEntitlement(uid: string): Promise<EntitlementRecord | null> {
  const fetchedAt = entitlementFetchedAt.get(uid) ?? 0;
  const cached = entitlementsMemoryStore.get(uid);
  if (cached && Date.now() - fetchedAt < ENTITLEMENT_CACHE_TTL_MS) {
    return cached;
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('entitlements').doc(uid).get();
    entitlementFetchedAt.set(uid, Date.now());
    if (snap.exists) {
      const data = snap.data() as EntitlementRecord;
      entitlementsMemoryStore.set(uid, data);
      return data;
    }
  } catch {
    // Graceful fallback to memory store
  }

  return (
    entitlementsMemoryStore.get(uid) ??
    (isLivePaywallMode() ? buildLockedEntitlement(uid) : buildFreeAccessEntitlement(uid))
  );
}

export async function listAllOrders(): Promise<OrderRecord[]> {
  const merged = new Map<string, OrderRecord>();
  for (const ord of ordersMemoryStore.values()) {
    merged.set(ord.id, ord);
  }
  if (ordersListFetchedAt > 0 && Date.now() - ordersListFetchedAt < ORDERS_LIST_CACHE_TTL_MS) {
    return Array.from(merged.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('orders').limit(500).get();
    ordersListFetchedAt = Date.now();
    for (const docSnap of snap.docs) {
      const data = docSnap.data() as OrderRecord;
      const id = data.id || docSnap.id;
      const rec = {...data, id};
      merged.set(id, rec);
      ordersMemoryStore.set(id, rec);
    }
  } catch {
    // Graceful fallback
  }
  return Array.from(merged.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listUserOrders(uid: string): Promise<OrderRecord[]> {
  const all = await listAllOrders();
  return all.filter((ord) => ord.uid === uid);
}

export async function deleteUserEntitlementOnly(uid: string): Promise<number> {
  const hadMem = entitlementsMemoryStore.delete(uid);
  entitlementFetchedAt.delete(uid);
  const db = getAdminDb();
  const ref = db.collection('entitlements').doc(uid);
  const snap = await ref.get();
  if (snap.exists) {
    await ref.delete();
    return 1;
  }
  return hadMem ? 1 : 0;
}

function buildAnonymisedOrderDoc(
  raw: Record<string, unknown>,
  erasedUid: string,
  nowIso: string
): Record<string, unknown> {
  const kept: Record<string, unknown> = {
    id: raw.id,
    uid: erasedUid,
    product: raw.product,
    amount: raw.amount,
    currency: typeof raw.currency === 'string' && raw.currency.trim() ? raw.currency : 'INR',
    mode: raw.mode,
    status: raw.status,
    createdAt: raw.createdAt ?? nowIso,
    anonymisedAt: nowIso,
    erased: true,
  };
  for (const key of [
    'razorpayOrderId',
    'razorpayPaymentId',
    'razorpayRefundId',
    'updatedAt',
    'paidAt',
    'refundedAt',
  ] as const) {
    if (raw[key] !== undefined && raw[key] !== null) {
      kept[key] = raw[key];
    }
  }
  return kept;
}

export async function anonymiseUserOrders(
  uid: string,
  erasedUid: string,
  nowIso: string = new Date().toISOString()
): Promise<number> {
  ordersListFetchedAt = 0;
  let count = 0;
  const seenIds = new Set<string>();

  const db = getAdminDb();
  const ordersSnap = await db.collection('orders').where('uid', '==', uid).get();
  for (const docSnap of ordersSnap.docs) {
    const raw = (docSnap.data() ?? {}) as Record<string, unknown>;
    const id = typeof raw.id === 'string' && raw.id ? raw.id : docSnap.id;
    const cleaned = buildAnonymisedOrderDoc({...raw, id}, erasedUid, nowIso);
    await docSnap.ref.set(cleaned, {merge: false});
    ordersMemoryStore.set(id, cleaned as unknown as OrderRecord);
    seenIds.add(id);
    count += 1;
  }

  for (const [id, ord] of ordersMemoryStore.entries()) {
    if (ord.uid === uid && !seenIds.has(id)) {
      const cleaned = buildAnonymisedOrderDoc(
        ord as unknown as Record<string, unknown>,
        erasedUid,
        nowIso
      );
      ordersMemoryStore.set(id, cleaned as unknown as OrderRecord);
      count += 1;
    }
  }

  return count;
}

export async function deleteUserOrdersAndEntitlements(uid: string): Promise<void> {
  entitlementsMemoryStore.delete(uid);
  entitlementFetchedAt.delete(uid);
  ordersListFetchedAt = 0;
  for (const [id, ord] of ordersMemoryStore.entries()) {
    if (ord.uid === uid) ordersMemoryStore.delete(id);
  }
  try {
    const db = getAdminDb();
    await db.collection('entitlements').doc(uid).delete();
    const ordersSnap = await db.collection('orders').where('uid', '==', uid).get();
    if (!ordersSnap.empty) {
      const batch = db.batch();
      ordersSnap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch {
    // Best-effort cleanup
  }
}

export function resetOrdersMemoryForTest(): void {
  ordersMemoryStore.clear();
  entitlementsMemoryStore.clear();
}
