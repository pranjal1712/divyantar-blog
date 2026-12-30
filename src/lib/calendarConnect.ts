import {GoogleAuthProvider, reauthenticateWithPopup, signInWithPopup} from 'firebase/auth';
import {auth} from './firebase.ts';

export const GOOGLE_CALENDAR_READONLY_SCOPE =
  'https://www.googleapis.com/auth/calendar.events.readonly';

export interface CalendarEventPrefill {
  id: string;
  title: string;
  startTimeIst: string | null; // HH:MM (24h IST) if timed event
}

// Strictly in-memory token store — zero localStorage, zero sessionStorage, zero cookies, zero tracking.
let inMemoryCalendarAccessToken: string | null = null;
let inMemoryTodayEvents: CalendarEventPrefill[] = [];

/**
 * Feature flag for optional consented Google Calendar connect.
 * Default OFF unless VITE_ENABLE_GOOGLE_CALENDAR="true".
 */
export function isGoogleCalendarFeatureEnabled(): boolean {
  const raw = (import.meta as unknown as {env?: Record<string, string | undefined>}).env
    ?.VITE_ENABLE_GOOGLE_CALENDAR;
  return String(raw ?? 'false').trim().toLowerCase() === 'true';
}

export function isGoogleCalendarConnected(): boolean {
  return Boolean(inMemoryCalendarAccessToken);
}

export function getCachedCalendarEvents(): CalendarEventPrefill[] {
  return [...inMemoryTodayEvents];
}

export function disconnectGoogleCalendar(): void {
  inMemoryCalendarAccessToken = null;
  inMemoryTodayEvents = [];
}

function getTodayIstBoundsIso(now: Date = new Date()): {timeMin: string; timeMax: string} {
  // Compute YYYY-MM-DD in IST (+05:30)
  const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  const istDate = new Date(istMs);
  const yyyy = istDate.getUTCFullYear();
  const mm = String(istDate.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(istDate.getUTCDate()).padStart(2, '0');
  return {
    timeMin: `${yyyy}-${mm}-${dd}T00:00:00+05:30`,
    timeMax: `${yyyy}-${mm}-${dd}T23:59:59+05:30`,
  };
}

function extractIstHhMm(isoDateTime?: string): string | null {
  if (!isoDateTime || !isoDateTime.includes('T')) return null;
  const parsed = new Date(isoDateTime);
  if (Number.isNaN(parsed.getTime())) return null;
  const ist = new Date(parsed.getTime() + 5.5 * 60 * 60 * 1000);
  const hh = String(ist.getUTCHours()).padStart(2, '0');
  const mm = String(ist.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export async function fetchTodayCalendarEventTitles(
  accessToken: string
): Promise<CalendarEventPrefill[]> {
  const {timeMin, timeMax} = getTodayIstBoundsIso();
  const url =
    'https://www.googleapis.com/calendar/v3/calendars/primary/events' +
    `?singleEvents=true&orderBy=startTime&maxResults=10` +
    `&timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}` +
    '&fields=items(id,summary,start)';

  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (!res.ok) {
    throw new Error(`Google Calendar read failed (${res.status}).`);
  }
  const json = (await res.json()) as {
    items?: Array<{id?: string; summary?: string; start?: {dateTime?: string; date?: string}}>;
  };
  const events: CalendarEventPrefill[] = [];
  for (const item of json.items ?? []) {
    const title = typeof item.summary === 'string' ? item.summary.trim().slice(0, 120) : '';
    if (!title) continue;
    events.push({
      id: item.id || `evt_${events.length}`,
      title,
      startTimeIst: extractIstHhMm(item.start?.dateTime),
    });
  }
  inMemoryTodayEvents = events;
  return events;
}

export async function connectGoogleCalendar(): Promise<{
  connected: boolean;
  events: CalendarEventPrefill[];
  error?: string;
}> {
  if (!isGoogleCalendarFeatureEnabled()) {
    return {
      connected: false,
      events: [],
      error: 'Google Calendar connect is currently off for this preview.',
    };
  }
  try {
    const provider = new GoogleAuthProvider();
    provider.addScope(GOOGLE_CALENDAR_READONLY_SCOPE);
    provider.setCustomParameters({prompt: 'consent'});

    const result = auth.currentUser
      ? await reauthenticateWithPopup(auth.currentUser, provider).catch(() =>
          signInWithPopup(auth, provider)
        )
      : await signInWithPopup(auth, provider);

    const cred = GoogleAuthProvider.credentialFromResult(result);
    const token = cred?.accessToken ?? null;
    if (!token) {
      return {
        connected: false,
        events: [],
        error: 'Could not obtain read-only Google Calendar access.',
      };
    }
    inMemoryCalendarAccessToken = token;
    const events = await fetchTodayCalendarEventTitles(token);
    return {connected: true, events};
  } catch (err) {
    return {
      connected: false,
      events: [],
      error: err instanceof Error ? err.message : 'Could not connect Google Calendar right now.',
    };
  }
}
