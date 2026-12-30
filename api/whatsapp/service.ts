import {DateTime} from 'luxon';
import type {LanguageCode} from '../../src/types/divtara.ts';
import type {WaQueueItem, WaQueueStatus, WaTriggerKey} from '../../src/types/ops.ts';
import {getPublicBaseUrl} from '../config/publicUrl.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {normalizeLanguage} from '../guidance/language.ts';

/**
 * Phase 1c Founder Decision: WhatsApp sending is disabled.
 * All reminders run via Web Push (FCM) with in-app banner fallback.
 */
export const WHATSAPP_DISABLED = true;

const waQueueMemoryStore = new Map<string, WaQueueItem>();

export function getPublicAppUrl(): string {
  return getPublicBaseUrl();
}

export function normalizePhoneForWaMe(rawPhone: string): string {
  const digits = (rawPhone ?? '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  return digits;
}

export function buildWaMeUrl(rawPhone: string, messageText: string): string {
  const normalized = normalizePhoneForWaMe(rawPhone);
  const encoded = encodeURIComponent(messageText.trim());
  if (!normalized) return `https://wa.me/?text=${encoded}`;
  return `https://wa.me/${normalized}?text=${encoded}`;
}

export function renderWaTemplate(templateBody: string, vars: Record<string, string>): string {
  return templateBody.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    const val = vars[key];
    return typeof val === 'string' && val.trim().length > 0 ? val.trim() : '';
  });
}

export function formatIstDateTimeServer(isoUtc: string): string {
  const dt = DateTime.fromISO(isoUtc, {zone: 'utc'}).setZone('Asia/Kolkata');
  if (!dt.isValid) return isoUtc;
  return dt.toFormat('ccc, d LLL · h:mm a');
}

export function isCallReminderDue(scheduledAtIso: string, now: Date = new Date()): boolean {
  const scheduledMs = Date.parse(scheduledAtIso);
  if (!Number.isFinite(scheduledMs)) return false;
  const diffMs = scheduledMs - now.getTime();
  const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
  return diffMs > 0 && diffMs <= TWO_HOURS_MS;
}

export function isCheckInDue(
  releasedAtIso: string,
  targetDays: 7 | 30,
  now: Date = new Date()
): boolean {
  const releasedIst = DateTime.fromISO(releasedAtIso, {zone: 'utc'})
    .setZone('Asia/Kolkata')
    .startOf('day');
  if (!releasedIst.isValid) return false;
  const nowIst = DateTime.fromJSDate(now, {zone: 'utc'})
    .setZone('Asia/Kolkata')
    .startOf('day');
  const diffDays = Math.floor(nowIst.diff(releasedIst, 'days').days);
  return diffDays >= targetDays && diffDays <= targetDays + 7;
}

export async function lookupUserContact(
  uid: string,
  fallbackName?: string,
  fallbackPhone?: string,
  fallbackLanguage?: LanguageCode
): Promise<{name: string; phone: string; language: LanguageCode}> {
  let name = (fallbackName ?? '').trim();
  let phone = (fallbackPhone ?? '').trim();
  let language: LanguageCode | undefined = fallbackLanguage
    ? normalizeLanguage(fallbackLanguage)
    : undefined;

  if (name && phone && language) {
    return {name, phone, language};
  }

  try {
    const db = getAdminDb();
    const snap = await db.collection('users').doc(uid).get();
    if (snap.exists) {
      const data = snap.data() as Record<string, unknown>;
      if (!name && typeof data.name === 'string') name = data.name.trim();
      if (!phone && typeof data.phone === 'string') phone = data.phone.trim();
      if (!language && typeof data.language === 'string') {
        language = normalizeLanguage(data.language);
      }
    }
  } catch {
    // Graceful fallback
  }

  return {
    name: name || 'Friend',
    phone: phone || '',
    language: language ?? 'en',
  };
}

export interface EnqueueWaMessageInput {
  dedupeKey: string;
  trigger: WaTriggerKey;
  uid: string;
  refId: string;
  recipientName?: string;
  recipientPhone?: string;
  language?: LanguageCode;
  vars?: Record<string, string>;
}

/**
 * Disabled in Phase 1c — never enqueues or sends WhatsApp messages.
 */
export async function enqueueWaMessage(
  _input: EnqueueWaMessageInput
): Promise<{item: WaQueueItem | null; created: false; disabled: true; persistedToFirestore: false}> {
  return {item: null, created: false, disabled: true, persistedToFirestore: false};
}

export async function listWaQueue(
  _statusFilter: WaQueueStatus | 'all' = 'pending'
): Promise<WaQueueItem[]> {
  return [];
}

export async function markWaQueueSent(
  _id: string,
  _sentBy: string
): Promise<{item: WaQueueItem; persistedToFirestore: boolean}> {
  throw new Error('WhatsApp sending is disabled. Divyantar uses Web Push + in-app reminders.');
}

export async function skipWaQueueItem(
  _id: string,
  _skippedBy: string
): Promise<{item: WaQueueItem; persistedToFirestore: boolean}> {
  throw new Error('WhatsApp sending is disabled.');
}

export async function deleteUserWaQueueItems(uid: string): Promise<void> {
  for (const [id, item] of waQueueMemoryStore.entries()) {
    if (item.uid === uid) waQueueMemoryStore.delete(id);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('waQueue').where('uid', '==', uid).get();
    for (const docSnap of snap.docs) {
      await docSnap.ref.delete();
    }
  } catch {
    // Best-effort cleanup
  }
}

export function resetWaQueueMemoryForTest(): void {
  waQueueMemoryStore.clear();
}
