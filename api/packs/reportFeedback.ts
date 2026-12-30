import crypto from 'crypto';
import type {ReportFeedbackSectionTotals} from '../../src/types/console.ts';
import type {
  ReportFeedbackRating,
  ReportFeedbackRecord,
  ReportFeedbackSection,
} from '../../src/types/pack.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';

export const REPORT_FEEDBACK_SECTIONS: readonly {
  key: ReportFeedbackSection;
  label: string;
}[] = [
  {key: 'chart_in_brief', label: 'Chart in brief'},
  {key: 'what_is_happening', label: 'What is happening'},
  {key: 'option_1', label: 'Option 1'},
  {key: 'option_2', label: 'Option 2'},
  {key: 'option_3', label: 'Option 3'},
  {key: 'seven_day_plan', label: '7-day plan'},
] as const;

const VALID_SECTIONS = new Set<string>(REPORT_FEEDBACK_SECTIONS.map((s) => s.key));
const VALID_RATINGS = new Set<string>(['accurate', 'partly', 'not_really']);

const reportFeedbackMemory = new Map<string, ReportFeedbackRecord>();

export function isValidReportFeedbackSection(value: unknown): value is ReportFeedbackSection {
  return typeof value === 'string' && VALID_SECTIONS.has(value);
}

export function isValidReportFeedbackRating(value: unknown): value is ReportFeedbackRating {
  return typeof value === 'string' && VALID_RATINGS.has(value);
}

export function isValidDocId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= 128 &&
    /^[a-zA-Z0-9_-]+$/.test(value)
  );
}

export interface SaveReportFeedbackInput {
  id?: string;
  uid: string;
  packId: string;
  section: ReportFeedbackSection;
  rating: ReportFeedbackRating;
  comment?: string;
}

export async function saveReportFeedback(
  input: SaveReportFeedbackInput
): Promise<{record: ReportFeedbackRecord; persistedToFirestore: boolean}> {
  if (!isValidDocId(input.packId)) {
    throw new Error('Invalid packId.');
  }
  if (!isValidReportFeedbackSection(input.section)) {
    throw new Error('Invalid report feedback section.');
  }
  if (!isValidReportFeedbackRating(input.rating)) {
    throw new Error('Invalid rating. Expected accurate, partly, or not_really.');
  }

  const id =
    input.id && isValidDocId(input.id)
      ? input.id
      : `rfb_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const rawComment =
    typeof input.comment === 'string' ? input.comment.trim().replace(/\s+/g, ' ') : '';
  if (rawComment.length > 300) {
    throw new Error('Comment must be 300 characters or fewer.');
  }
  const comment = rawComment;
  const createdAt = new Date().toISOString();

  const record: ReportFeedbackRecord = {
    id,
    uid: input.uid,
    packId: input.packId,
    section: input.section,
    rating: input.rating,
    comment,
    createdAt,
  };

  reportFeedbackMemory.set(id, record);

  try {
    const db = getAdminDb();
    await db.collection('reportFeedback').doc(id).set(record, {merge: false});
    recordFirestoreWriteSuccess();
    return {record, persistedToFirestore: true};
  } catch (err) {
    handleFirestoreWriteError('reportFeedback.set', err);
    // Preview sandbox may lack Admin Firestore IAM; client SDK write + memory mirror keeps preview working
    return {record, persistedToFirestore: false};
  }
}

export async function listAllReportFeedback(): Promise<ReportFeedbackRecord[]> {
  const merged = new Map<string, ReportFeedbackRecord>();
  for (const item of reportFeedbackMemory.values()) {
    merged.set(item.id, item);
  }

  try {
    const db = getAdminDb();
    const snap = await db.collection('reportFeedback').get();
    for (const docSnap of snap.docs) {
      const data = docSnap.data() as Record<string, unknown>;
      const rawCreated = data.createdAt;
      let createdAt = new Date().toISOString();
      if (typeof rawCreated === 'string') {
        createdAt = rawCreated;
      } else if (
        rawCreated &&
        typeof rawCreated === 'object' &&
        'toDate' in rawCreated &&
        typeof (rawCreated as {toDate: () => Date}).toDate === 'function'
      ) {
        createdAt = (rawCreated as {toDate: () => Date}).toDate().toISOString();
      }
      if (
        typeof data.uid === 'string' &&
        typeof data.packId === 'string' &&
        isValidReportFeedbackSection(data.section) &&
        isValidReportFeedbackRating(data.rating)
      ) {
        const rec: ReportFeedbackRecord = {
          id: docSnap.id,
          uid: data.uid,
          packId: data.packId,
          section: data.section,
          rating: data.rating,
          comment: typeof data.comment === 'string' ? data.comment : '',
          createdAt,
        };
        merged.set(rec.id, rec);
        reportFeedbackMemory.set(rec.id, rec);
      }
    }
  } catch {
    // Graceful fallback to memory store
  }

  return Array.from(merged.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listUserReportFeedback(
  uid: string,
  packId?: string
): Promise<ReportFeedbackRecord[]> {
  const all = await listAllReportFeedback();
  return all.filter((item) => item.uid === uid && (!packId || item.packId === packId));
}

export function computeReportFeedbackSectionTotals(
  records: ReportFeedbackRecord[]
): ReportFeedbackSectionTotals[] {
  const map = new Map<ReportFeedbackSection, ReportFeedbackSectionTotals>();
  for (const sec of REPORT_FEEDBACK_SECTIONS) {
    map.set(sec.key, {
      section: sec.key,
      label: sec.label,
      accurate: 0,
      partly: 0,
      notReally: 0,
      total: 0,
    });
  }

  for (const item of records) {
    const bucket = map.get(item.section);
    if (!bucket) continue;
    if (item.rating === 'accurate') bucket.accurate += 1;
    else if (item.rating === 'partly') bucket.partly += 1;
    else if (item.rating === 'not_really') bucket.notReally += 1;
    bucket.total += 1;
  }

  return REPORT_FEEDBACK_SECTIONS.map((s) => map.get(s.key)!);
}

export async function deleteUserReportFeedback(uid: string): Promise<void> {
  for (const [id, item] of reportFeedbackMemory.entries()) {
    if (item.uid === uid) {
      reportFeedbackMemory.delete(id);
    }
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('reportFeedback').where('uid', '==', uid).get();
    for (const docSnap of snap.docs) {
      await docSnap.ref.delete();
    }
  } catch {
    // Best-effort cleanup
  }
}

export function resetReportFeedbackMemoryForTest(): void {
  reportFeedbackMemory.clear();
}
