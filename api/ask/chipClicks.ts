import crypto from 'crypto';
import type {AskChipClickRecord, TopAskChipStat} from '../../src/types/dailyAsk.ts';
import type {LanguageCode, SituationKey} from '../../src/types/divtara.ts';
import {getIstDateString} from '../daily/ist.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';
import {normalizeLanguage} from '../guidance/language.ts';

const askChipClicksMemory = new Map<string, AskChipClickRecord>();

export interface RecordAskChipClickInput {
  uid: string;
  chipId: string;
  chipText: string;
  topic?: string;
  situation?: SituationKey | 'all';
  ageBand?: string | null;
  language?: LanguageCode;
  now?: Date;
}

export async function recordAskChipClick(
  input: RecordAskChipClickInput
): Promise<{record: AskChipClickRecord; persistedToFirestore: boolean}> {
  const chipId = input.chipId.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  const chipText = input.chipText.trim().replace(/\s+/g, ' ').slice(0, 200);
  if (!chipId || !chipText) {
    throw new Error('chipId and chipText are required.');
  }

  const now = input.now ?? new Date();
  const dateIst = getIstDateString(now);
  const id = `ack_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;

  const record: AskChipClickRecord = {
    id,
    uid: input.uid,
    chipId,
    chipText,
    topic: (input.topic ?? 'other').trim().slice(0, 40) || 'other',
    situation: input.situation ?? 'all',
    ageBand: (input.ageBand ?? 'all').trim().slice(0, 20) || 'all',
    language: normalizeLanguage(input.language),
    dateIst,
    createdAt: now.toISOString(),
  };

  askChipClicksMemory.set(id, record);

  let persistedToFirestore = false;
  try {
    const db = getAdminDb();
    await db.collection('askChipClicks').doc(id).set(record, {merge: false});
    recordFirestoreWriteSuccess();
    persistedToFirestore = true;
  } catch (err) {
    handleFirestoreWriteError('askChipClicks.set', err);
    persistedToFirestore = false;
  }

  return {record, persistedToFirestore};
}

export async function listAllAskChipClicks(): Promise<AskChipClickRecord[]> {
  const merged = new Map<string, AskChipClickRecord>();
  for (const item of askChipClicksMemory.values()) {
    merged.set(item.id, item);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('askChipClicks').get();
    for (const docSnap of snap.docs) {
      const data = docSnap.data() as AskChipClickRecord;
      const id = data.id || docSnap.id;
      const rec = {...data, id};
      merged.set(id, rec);
      askChipClicksMemory.set(id, rec);
    }
  } catch {
    // Graceful memory fallback
  }
  return Array.from(merged.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function computeTopAskChips(
  clicks: AskChipClickRecord[],
  limit = 10
): TopAskChipStat[] {
  const map = new Map<string, TopAskChipStat>();
  for (const click of clicks) {
    const existing = map.get(click.chipId);
    if (existing) {
      existing.clicks += 1;
    } else {
      map.set(click.chipId, {
        chipId: click.chipId,
        chipText: click.chipText,
        topic: click.topic,
        clicks: 1,
      });
    }
  }
  return Array.from(map.values())
    .sort((a, b) => b.clicks - a.clicks || a.chipId.localeCompare(b.chipId))
    .slice(0, limit);
}

export async function deleteUserAskChipClicks(uid: string): Promise<void> {
  for (const [id, item] of askChipClicksMemory.entries()) {
    if (item.uid === uid) askChipClicksMemory.delete(id);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('askChipClicks').where('uid', '==', uid).get();
    for (const docSnap of snap.docs) {
      await docSnap.ref.delete();
    }
  } catch {
    // Best-effort cleanup
  }
}

export function resetAskChipClicksMemoryForTest(): void {
  askChipClicksMemory.clear();
}
