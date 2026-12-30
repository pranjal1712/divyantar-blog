import crypto from 'crypto';
import {DateTime} from 'luxon';
import type {
  ConfidenceLevel,
  DishaBadge,
  DishaEventType,
  DishaGamificationEvent,
  DishaLevel,
  DishaProgressState,
  DishaWeeklyRecap,
  DishaWindowActionTask,
  FocusChangeRecord,
  PillarKey,
  PillarRatingsMap,
  TimingTrackRecordEntry,
  TrackRecordOutcome,
  TrackRecordSummary,
  WeeklyCheckInRecord,
} from '../../src/types/compass.ts';
import type {LanguageCode} from '../../src/types/divtara.ts';
import {PILLAR_KEYS, getPillarLocalizedName, isPillarKey} from '../compass/pillars.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';

const dishaEventsMemory = new Map<string, DishaGamificationEvent>();
const trackRecordsMemory = new Map<string, TimingTrackRecordEntry>();

export const DISHA_POINTS_TABLE: Record<DishaEventType, number> = {
  weekly_checkin: 15,
  window_action_done: 15,
  track_record_logged: 10,
  focus_switched_mindfully: 15,
  streak_skip_used: 0,
  weekly_recap_shared: 5,
};

export const DISHA_LEVEL_THRESHOLDS: Array<{
  level: DishaLevel;
  minPoints: number;
  unlockLabel: string;
}> = [
  {level: 'Shuruaat', minPoints: 0, unlockLabel: 'Core Apni Disha & 90-day Disha'},
  {level: 'Sthir', minPoints: 60, unlockLabel: 'Second Focus pillar unlocked'},
  {level: 'Sadhak', minPoints: 150, unlockLabel: '6-Month Timing View unlocked'},
  {level: 'Margdarshak', minPoints: 300, unlockLabel: 'Deep Calibration & full horizon'},
];

export function getIstWeekKey(date: Date = new Date()): string {
  const dt = DateTime.fromJSDate(date, {zone: 'utc'}).setZone('Asia/Kolkata');
  if (!dt.isValid) return date.toISOString().slice(0, 10);
  return `${dt.weekYear}-W${String(dt.weekNumber).padStart(2, '0')}`;
}

export function getPreviousIstWeekKey(weekKey: string): string {
  const match = /^(\d{4})-W(\d{2})$/.exec(weekKey);
  if (!match) return weekKey;
  const year = Number(match[1]);
  const week = Number(match[2]);
  const dt = DateTime.fromObject(
    {weekYear: year, weekNumber: week, weekday: 1},
    {zone: 'Asia/Kolkata'}
  ).minus({weeks: 1});
  if (!dt.isValid) return weekKey;
  return `${dt.weekYear}-W${String(dt.weekNumber).padStart(2, '0')}`;
}

export function resolveDishaLevel(points: number): {
  level: DishaLevel;
  nextLevel: DishaLevel | null;
  pointsToNextLevel: number;
  levelProgressPct: number;
} {
  const safePts = Math.max(0, Math.floor(points));
  let idx = 0;
  for (let i = 0; i < DISHA_LEVEL_THRESHOLDS.length; i += 1) {
    if (safePts >= DISHA_LEVEL_THRESHOLDS[i].minPoints) {
      idx = i;
    }
  }
  const current = DISHA_LEVEL_THRESHOLDS[idx];
  const next = DISHA_LEVEL_THRESHOLDS[idx + 1] ?? null;
  if (!next) {
    return {
      level: current.level,
      nextLevel: null,
      pointsToNextLevel: 0,
      levelProgressPct: 100,
    };
  }
  const span = Math.max(1, next.minPoints - current.minPoints);
  const progress = Math.max(0, Math.min(100, Math.round(((safePts - current.minPoints) / span) * 100)));
  return {
    level: current.level,
    nextLevel: next.level,
    pointsToNextLevel: Math.max(0, next.minPoints - safePts),
    levelProgressPct: progress,
  };
}

/**
 * Pillar balance score (0..100), moving deterministically with pillar ratings / weekly check-ins.
 * Combines mean pillar wellbeing (70%) + evenness/harmony across all 5 pillars (30%).
 */
export function computePillarBalanceScore(ratings: PillarRatingsMap): number {
  const values = PILLAR_KEYS.map((k) => {
    const v = Number(ratings[k]);
    return Number.isFinite(v) ? Math.max(1, Math.min(5, v)) : 3;
  });
  const mean = values.reduce((acc, v) => acc + v, 0) / values.length;
  const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / values.length;
  const stdDev = Math.sqrt(variance); // max stdDev on [1..5] is ~2.0

  const meanNorm = (mean - 1) / 4; // 0..1
  const evennessNorm = Math.max(0, 1 - stdDev / 2); // 0..1
  const raw = meanNorm * 70 + evennessNorm * 30;
  return Math.max(0, Math.min(100, Math.round(raw)));
}

export function summarizeTrackRecords(entries: TimingTrackRecordEntry[]): TrackRecordSummary {
  const sorted = [...entries].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  let happened = 0;
  let partly = 0;
  let didnt = 0;
  for (const e of sorted) {
    if (e.outcome === 'happened') happened += 1;
    else if (e.outcome === 'partly') partly += 1;
    else if (e.outcome === 'didnt') didnt += 1;
  }
  const total = happened + partly + didnt;
  const hitRatePct =
    total > 0 ? Math.round(((happened + 0.5 * partly) / total) * 100) : null;
  return {
    total,
    happened,
    partly,
    didnt,
    hitRatePct,
    entries: sorted,
  };
}

export async function listUserDishaEvents(uid: string): Promise<DishaGamificationEvent[]> {
  const merged = new Map<string, DishaGamificationEvent>();
  for (const ev of dishaEventsMemory.values()) {
    if (ev.uid === uid) merged.set(ev.id, ev);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('dishaEvents').where('uid', '==', uid).get();
    for (const d of snap.docs) {
      const data = d.data() as DishaGamificationEvent;
      const rec = {...data, id: data.id || d.id};
      merged.set(rec.id, rec);
      dishaEventsMemory.set(rec.id, rec);
    }
  } catch {
    // memory mirror fallback
  }
  return Array.from(merged.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listAllDishaEvents(): Promise<DishaGamificationEvent[]> {
  const merged = new Map<string, DishaGamificationEvent>();
  for (const ev of dishaEventsMemory.values()) {
    merged.set(ev.id, ev);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('dishaEvents').get();
    for (const d of snap.docs) {
      const data = d.data() as DishaGamificationEvent;
      const rec = {...data, id: data.id || d.id};
      merged.set(rec.id, rec);
      dishaEventsMemory.set(rec.id, rec);
    }
  } catch {
    // memory mirror fallback
  }
  return Array.from(merged.values());
}

export async function recordDishaEvent(input: {
  uid: string;
  type: DishaEventType;
  pillar?: PillarKey;
  windowId?: string;
  label?: string;
  weekKey?: string;
  now?: Date;
}): Promise<{event: DishaGamificationEvent; deduplicated: boolean; persistedToFirestore: boolean}> {
  const now = input.now ?? new Date();
  const weekKey = input.weekKey || getIstWeekKey(now);
  const existing = await listUserDishaEvents(input.uid);

  // Calm anti-spam deduplication
  if (input.type === 'window_action_done' && input.windowId) {
    const dup = existing.find(
      (e) => e.type === 'window_action_done' && e.windowId === input.windowId
    );
    if (dup) {
      return {event: dup, deduplicated: true, persistedToFirestore: true};
    }
  }
  if (input.type === 'weekly_checkin') {
    const dup = existing.find((e) => e.type === 'weekly_checkin' && e.weekKey === weekKey);
    if (dup) {
      return {event: dup, deduplicated: true, persistedToFirestore: true};
    }
  }
  if (input.type === 'streak_skip_used') {
    const dup = existing.find((e) => e.type === 'streak_skip_used' && e.weekKey === weekKey);
    if (dup) {
      return {event: dup, deduplicated: true, persistedToFirestore: true};
    }
  }

  const id = `dev_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const event: DishaGamificationEvent = {
    id,
    uid: input.uid,
    type: input.type,
    points: DISHA_POINTS_TABLE[input.type] ?? 0,
    weekKey,
    ...(input.pillar ? {pillar: input.pillar} : {}),
    ...(input.windowId ? {windowId: input.windowId.slice(0, 80)} : {}),
    ...(input.label ? {label: input.label.trim().slice(0, 140)} : {}),
    createdAt: now.toISOString(),
  };

  dishaEventsMemory.set(id, event);
  let persisted = false;
  try {
    const db = getAdminDb();
    await db.collection('dishaEvents').doc(id).set(event, {merge: false});
    recordFirestoreWriteSuccess();
    persisted = true;
  } catch (err) {
    handleFirestoreWriteError('dishaEvents.set', err);
  }

  return {event, deduplicated: false, persistedToFirestore: persisted};
}

export async function listUserTrackRecords(uid: string): Promise<TimingTrackRecordEntry[]> {
  const merged = new Map<string, TimingTrackRecordEntry>();
  for (const r of trackRecordsMemory.values()) {
    if (r.uid === uid) merged.set(r.id, r);
  }
  try {
    const db = getAdminDb();
    const [snapLegacy, snapCanonical] = await Promise.all([
      db.collection('trackRecords').where('uid', '==', uid).get(),
      db.collection('trackRecord').where('uid', '==', uid).get(),
    ]);
    for (const d of [...snapLegacy.docs, ...snapCanonical.docs]) {
      const data = d.data() as TimingTrackRecordEntry;
      const rec = {...data, id: data.id || d.id};
      merged.set(rec.id, rec);
      trackRecordsMemory.set(rec.id, rec);
    }
  } catch {
    // memory mirror fallback
  }
  return Array.from(merged.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listAllTrackRecords(): Promise<TimingTrackRecordEntry[]> {
  const merged = new Map<string, TimingTrackRecordEntry>();
  for (const r of trackRecordsMemory.values()) {
    merged.set(r.id, r);
  }
  try {
    const db = getAdminDb();
    const [snapLegacy, snapCanonical] = await Promise.all([
      db.collection('trackRecords').get(),
      db.collection('trackRecord').get(),
    ]);
    for (const d of [...snapLegacy.docs, ...snapCanonical.docs]) {
      const data = d.data() as TimingTrackRecordEntry;
      const rec = {...data, id: data.id || d.id};
      merged.set(rec.id, rec);
      trackRecordsMemory.set(rec.id, rec);
    }
  } catch {
    // memory mirror fallback
  }
  return Array.from(merged.values());
}

export async function recordTimingTrackRecord(input: {
  uid: string;
  windowId: string;
  pillar: PillarKey;
  windowTitle: string;
  windowDateRange: string;
  confidence?: ConfidenceLevel;
  outcome: TrackRecordOutcome;
  note?: string;
  now?: Date;
}): Promise<{
  entry: TimingTrackRecordEntry;
  summary: TrackRecordSummary;
  persistedToFirestore: boolean;
}> {
  if (!isPillarKey(input.pillar)) {
    throw new Error('pillar must be one of dharma, artha, kama, moksha, swasthya.');
  }
  if (input.outcome !== 'happened' && input.outcome !== 'partly' && input.outcome !== 'didnt') {
    throw new Error('outcome must be happened, partly, or didnt.');
  }
  const windowId = (input.windowId ?? '').trim().slice(0, 80);
  if (!windowId) {
    throw new Error('windowId is required.');
  }
  const windowTitle = (input.windowTitle ?? '').trim().slice(0, 140) || 'Timing window';
  const windowDateRange = (input.windowDateRange ?? '').trim().slice(0, 80) || 'Current window';
  const confidence: ConfidenceLevel =
    input.confidence === 'High' || input.confidence === 'Medium' || input.confidence === 'Low'
      ? input.confidence
      : 'Medium';

  const now = input.now ?? new Date();
  const existing = await listUserTrackRecords(input.uid);
  const existingSameWindow = existing.find((e) => e.windowId === windowId);
  const id =
    existingSameWindow?.id ??
    `tr_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;

  const entry: TimingTrackRecordEntry = {
    id,
    uid: input.uid,
    windowId,
    pillar: input.pillar,
    windowTitle,
    windowDateRange,
    confidence,
    outcome: input.outcome,
    note: (input.note ?? '').trim().slice(0, 240),
    createdAt: existingSameWindow?.createdAt ?? now.toISOString(),
  };

  trackRecordsMemory.set(id, entry);
  let persisted = false;
  try {
    const db = getAdminDb();
    await Promise.all([
      db.collection('trackRecord').doc(id).set(entry, {merge: false}),
      db.collection('trackRecords').doc(id).set(entry, {merge: false}),
    ]);
    recordFirestoreWriteSuccess();
    persisted = true;
  } catch (err) {
    handleFirestoreWriteError('trackRecord.set', err);
  }

  // Only award Disha points on first track-record log for a given windowId
  if (!existingSameWindow) {
    await recordDishaEvent({
      uid: input.uid,
      type: 'track_record_logged',
      pillar: input.pillar,
      windowId,
      label: `Track record: ${windowTitle}`,
      now,
    });
  }

  const allEntries = await listUserTrackRecords(input.uid);
  return {
    entry,
    summary: summarizeTrackRecords(allEntries),
    persistedToFirestore: persisted,
  };
}

export async function completeWindowAction(input: {
  uid: string;
  windowId: string;
  pillar: PillarKey;
  title?: string;
  now?: Date;
}): Promise<{
  event: DishaGamificationEvent;
  deduplicated: boolean;
  persistedToFirestore: boolean;
}> {
  if (!isPillarKey(input.pillar)) {
    throw new Error('pillar must be one of dharma, artha, kama, moksha, swasthya.');
  }
  const windowId = (input.windowId ?? '').trim().slice(0, 80);
  if (!windowId) {
    throw new Error('windowId is required.');
  }
  return recordDishaEvent({
    uid: input.uid,
    type: 'window_action_done',
    pillar: input.pillar,
    windowId,
    label: (input.title ?? 'Window action completed').trim().slice(0, 140),
    now: input.now,
  });
}

export async function useDishaStreakSkip(
  uid: string,
  now: Date = new Date()
): Promise<{event: DishaGamificationEvent; weekKey: string}> {
  const weekKey = getIstWeekKey(now);
  const res = await recordDishaEvent({
    uid,
    type: 'streak_skip_used',
    weekKey,
    label: 'Calm free skip week used',
    now,
  });
  return {event: res.event, weekKey};
}

/**
 * Computes weekly Disha streak with 1 calm free skip.
 * A week counts as active if the user completed a weekly check-in OR a window action that IST week.
 * Up to 1 missed week is bridged cleanly (free skip) without guilt or loss language.
 */
export function computeWeeklyDishaStreak(params: {
  checkIns: WeeklyCheckInRecord[];
  events: DishaGamificationEvent[];
  now?: Date;
}): {
  currentWeeks: number;
  longestWeeks: number;
  checkedInThisWeek: boolean;
  freeSkipAvailable: boolean;
  freeSkipUsedWeek: string | null;
  weekKey: string;
} {
  const now = params.now ?? new Date();
  const currentWeekKey = getIstWeekKey(now);

  const activeWeeks = new Set<string>();
  for (const c of params.checkIns) {
    if (c.weekKey) activeWeeks.add(c.weekKey);
  }
  for (const ev of params.events) {
    if (ev.type === 'weekly_checkin' || ev.type === 'window_action_done') {
      if (ev.weekKey) activeWeeks.add(ev.weekKey);
    }
  }

  const explicitSkipWeeks = new Set<string>(
    params.events.filter((e) => e.type === 'streak_skip_used').map((e) => e.weekKey)
  );

  const checkedInThisWeek = activeWeeks.has(currentWeekKey);

  // Walk backwards up to 52 weeks from currentWeekKey (or previous week if not yet checked in this week)
  let cursor = checkedInThisWeek ? currentWeekKey : getPreviousIstWeekKey(currentWeekKey);
  let streak = 0;
  let freeSkipUsedWeek: string | null = explicitSkipWeeks.has(currentWeekKey)
    ? currentWeekKey
    : null;
  let skipsUsedInStreak = freeSkipUsedWeek ? 1 : 0;

  for (let step = 0; step < 52; step += 1) {
    if (activeWeeks.has(cursor)) {
      streak += 1;
      cursor = getPreviousIstWeekKey(cursor);
      continue;
    }
    // Bridge at most 1 missed week (explicit skip or calm automatic 1 free skip) if an older active week exists
    const prev = getPreviousIstWeekKey(cursor);
    if (skipsUsedInStreak === 0 && (explicitSkipWeeks.has(cursor) || activeWeeks.has(prev))) {
      skipsUsedInStreak = 1;
      freeSkipUsedWeek = cursor;
      // Don't break the streak; advance past the single skipped week
      cursor = prev;
      continue;
    }
    break;
  }

  // Compute longest historical streak across active weeks
  const sortedWeeks = Array.from(activeWeeks).sort();
  let longest = streak;
  if (sortedWeeks.length > 0) {
    let run = 1;
    for (let i = 1; i < sortedWeeks.length; i += 1) {
      const prev = getPreviousIstWeekKey(sortedWeeks[i]);
      const prev2 = getPreviousIstWeekKey(prev);
      if (sortedWeeks[i - 1] === prev || sortedWeeks[i - 1] === prev2) {
        run += 1;
      } else {
        run = 1;
      }
      if (run > longest) longest = run;
    }
  }

  return {
    currentWeeks: streak,
    longestWeeks: longest,
    checkedInThisWeek,
    freeSkipAvailable: skipsUsedInStreak === 0,
    freeSkipUsedWeek,
    weekKey: currentWeekKey,
  };
}

/**
 * Builds the calm DishaProgressState including weekly recap card with ZERO birth data.
 */
export function computeDishaProgressState(params: {
  pillarRatings: PillarRatingsMap;
  primaryFocus: PillarKey;
  checkIns: WeeklyCheckInRecord[];
  focusChanges: FocusChangeRecord[];
  windowActions: DishaWindowActionTask[];
  trackRecord: TrackRecordSummary;
  events: DishaGamificationEvent[];
  language?: LanguageCode;
  now?: Date;
}): DishaProgressState {
  const now = params.now ?? new Date();
  const lang = params.language ?? 'en';

  const totalPoints = params.events.reduce((acc, ev) => acc + Math.max(0, ev.points || 0), 0);
  const levelInfo = resolveDishaLevel(totalPoints);
  const weeklyStreak = computeWeeklyDishaStreak({
    checkIns: params.checkIns,
    events: params.events,
    now,
  });
  const pillarBalanceScore = computePillarBalanceScore(params.pillarRatings);

  const completedWindowActionEvents = params.events.filter(
    (e) => e.type === 'window_action_done' && Boolean(e.windowId)
  );
  const completedWindowActionIds = Array.from(
    new Set(completedWindowActionEvents.map((e) => e.windowId!))
  );

  const firstWindowEvent = completedWindowActionEvents[completedWindowActionEvents.length - 1] ?? null;
  const mindfulSwitchEvent =
    params.events.find((e) => e.type === 'focus_switched_mindfully') ??
    (params.focusChanges.length > 0 ? {createdAt: params.focusChanges[0].createdAt} : null);
  const tenthTrackRecord =
    params.trackRecord.entries.length >= 10
      ? params.trackRecord.entries[params.trackRecord.entries.length - 10]
      : null;

  const badges: DishaBadge[] = [
    {
      key: 'first_window_used',
      title: 'First Window Used',
      description: 'Completed your first calm action inside a timing window.',
      earned: completedWindowActionIds.length >= 1,
      earnedAt: firstWindowEvent?.createdAt ?? null,
    },
    {
      key: 'four_week_streak',
      title: '4-Week Disha Streak',
      description: 'Checked in calmly across 4 steady weeks.',
      earned: weeklyStreak.longestWeeks >= 4,
      earnedAt: weeklyStreak.longestWeeks >= 4 ? (params.checkIns[0]?.createdAt ?? now.toISOString()) : null,
    },
    {
      key: 'mindful_focus_switch',
      title: 'Mindful Focus Switch',
      description: 'Shifted your primary pillar deliberately with a clear reason.',
      earned: Boolean(mindfulSwitchEvent),
      earnedAt: mindfulSwitchEvent?.createdAt ?? null,
    },
    {
      key: 'ten_track_records',
      title: '10 Track-Record Entries',
      description: 'Logged 10 honest outcomes to measure your personal timing hit rate.',
      earned: params.trackRecord.total >= 10,
      earnedAt: tenthTrackRecord?.createdAt ?? null,
    },
  ];

  const thisWeekActionsDone = completedWindowActionEvents.filter(
    (e) => e.weekKey === weeklyStreak.weekKey
  ).length;
  const totalWindowActions = Math.max(1, params.windowActions.length);
  const currentWeekActionsDone = params.windowActions.filter((t) =>
    completedWindowActionIds.includes(t.id)
  ).length;

  // Progress ring on Disha tab: blends this week's check-in (35%), window actions done (35%), level progress (30%)
  const checkInPart = weeklyStreak.checkedInThisWeek ? 35 : 0;
  const actionsPart = Math.round((Math.min(currentWeekActionsDone, totalWindowActions) / totalWindowActions) * 35);
  const levelPart = Math.round((levelInfo.levelProgressPct / 100) * 30);
  const progressRingPct = Math.max(8, Math.min(100, checkInPart + actionsPart + levelPart));

  const primaryFocusLabel = getPillarLocalizedName(params.primaryFocus, lang);

  // Weekly recap card: strictly ZERO birth data (no DOB, TOB, POB, rising sign, moon sign, nakshatra)
  const weeklyRecap: DishaWeeklyRecap = {
    weekKey: weeklyStreak.weekKey,
    generatedAt: now.toISOString(),
    primaryFocus: params.primaryFocus,
    primaryFocusLabel,
    level: levelInfo.level,
    weeklyStreak: weeklyStreak.currentWeeks,
    pillarBalanceScore,
    windowActionsCompletedThisWeek: Math.max(thisWeekActionsDone, currentWeekActionsDone),
    windowActionsTotal: params.windowActions.length,
    trackRecordHitRatePct: params.trackRecord.hitRatePct,
    trackRecordCount: params.trackRecord.total,
    calmNote:
      weeklyStreak.currentWeeks >= 2
        ? `${weeklyStreak.currentWeeks} steady weeks on ${primaryFocusLabel}. Calm, measured steps add up.`
        : `Focusing on ${primaryFocusLabel} this week — one grounded action at a time.`,
  };

  return {
    points: totalPoints,
    level: levelInfo.level,
    nextLevel: levelInfo.nextLevel,
    pointsToNextLevel: levelInfo.pointsToNextLevel,
    levelProgressPct: levelInfo.levelProgressPct,
    unlockedFeatures: {
      // Phase 3: lighter gamification — no unlock walls by Disha level
      secondFocus: true,
      sixMonthView: true,
      deepCalibration: true,
    },
    weeklyStreak,
    pillarBalanceScore,
    progressRingPct,
    badges,
    completedWindowActionIds,
    weeklyRecap,
  };
}

export async function deleteUserDishaData(uid: string): Promise<string[]> {
  for (const [id, ev] of dishaEventsMemory.entries()) {
    if (ev.uid === uid) dishaEventsMemory.delete(id);
  }
  for (const [id, tr] of trackRecordsMemory.entries()) {
    if (tr.uid === uid) trackRecordsMemory.delete(id);
  }
  try {
    const db = getAdminDb();
    const [evSnap, trSnap, trCanonSnap] = await Promise.all([
      db.collection('dishaEvents').where('uid', '==', uid).get(),
      db.collection('trackRecords').where('uid', '==', uid).get(),
      db.collection('trackRecord').where('uid', '==', uid).get(),
    ]);
    for (const d of evSnap.docs) await d.ref.delete();
    for (const d of trSnap.docs) await d.ref.delete();
    for (const d of trCanonSnap.docs) await d.ref.delete();
  } catch {
    // Best-effort cleanup
  }
  return ['dishaEvents', 'trackRecords', 'trackRecord'];
}

export function resetDishaMemoryForTest(): void {
  dishaEventsMemory.clear();
  trackRecordsMemory.clear();
}
