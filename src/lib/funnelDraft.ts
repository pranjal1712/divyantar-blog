import type {BirthPlace, LanguageCode, TimeConfidence} from '../types/divtara.ts';

export const FUNNEL_DRAFT_STORAGE_KEY = 'divyantar_funnel_draft_v1';
export const LANDING_QUESTION_STORAGE_KEY = 'divyantar_landing_question_v1';
export const VISITOR_ID_STORAGE_KEY = 'divyantar_visitor_id_v1';

const DRAFT_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

export type FunnelResumeStep = 'question' | 'about' | 'phone';

export interface FunnelDraft {
  question?: string;
  lang?: LanguageCode;
  name?: string;
  dob?: string; // ISO YYYY-MM-DD
  tob?: string;
  timeConfidence?: TimeConfidence;
  pob?: string;
  birthPlace?: BirthPlace | null;
  step?: FunnelResumeStep;
  updatedAt?: string;
}

export function getOrCreateVisitorKey(): string {
  if (typeof window === 'undefined') return 'ssr';
  try {
    const existing = window.localStorage.getItem(VISITOR_ID_STORAGE_KEY)?.trim();
    if (existing && /^[a-zA-Z0-9_-]{4,48}$/.test(existing)) {
      return existing;
    }
    const rand =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
        : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    const next = `v_${rand}`.slice(0, 44);
    window.localStorage.setItem(VISITOR_ID_STORAGE_KEY, next);
    return next;
  } catch {
    return 'anon';
  }
}

export function readQuestionFromUrlSearch(search?: string): string | null {
  const rawSearch =
    typeof search === 'string'
      ? search
      : typeof window !== 'undefined'
        ? window.location.search
        : '';
  if (!rawSearch) return null;
  try {
    const params = new URLSearchParams(rawSearch);
    const q = (params.get('q') ?? params.get('question') ?? '').trim().slice(0, 280);
    return q || null;
  } catch {
    return null;
  }
}

export function readLanguageFromUrlSearch(search?: string): LanguageCode | null {
  const rawSearch =
    typeof search === 'string'
      ? search
      : typeof window !== 'undefined'
        ? window.location.search
        : '';
  if (!rawSearch) return null;
  try {
    const params = new URLSearchParams(rawSearch);
    const raw = (params.get('lang') ?? '').trim().toLowerCase();
    if (raw === 'en' || raw === 'hi' || raw === 'hinglish') {
      return raw;
    }
    return null;
  } catch {
    return null;
  }
}

export function buildStartUrlWithQuestion(question: string, lang?: LanguageCode): string {
  const cleaned = question.trim().slice(0, 280);
  const params = new URLSearchParams();
  if (cleaned) params.set('q', cleaned);
  if (lang === 'en' || lang === 'hi' || lang === 'hinglish') {
    params.set('lang', lang);
  }
  const qs = params.toString();
  return qs ? `/start?${qs}` : '/start';
}

export function readFunnelDraft(): FunnelDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(FUNNEL_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as FunnelDraft | null;
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.updatedAt) {
      const age = Date.now() - Date.parse(parsed.updatedAt);
      if (Number.isFinite(age) && age > DRAFT_MAX_AGE_MS) {
        window.localStorage.removeItem(FUNNEL_DRAFT_STORAGE_KEY);
        return null;
      }
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveFunnelDraft(patch: Partial<FunnelDraft>): FunnelDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const prev = readFunnelDraft() ?? {};
    const next: FunnelDraft = {
      ...prev,
      ...patch,
      ...(typeof patch.question === 'string' ? {question: patch.question.trim().slice(0, 280)} : {}),
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(FUNNEL_DRAFT_STORAGE_KEY, JSON.stringify(next));
    if (typeof next.question === 'string') {
      if (next.question.trim()) {
        window.sessionStorage.setItem(LANDING_QUESTION_STORAGE_KEY, next.question.trim());
      } else {
        window.sessionStorage.removeItem(LANDING_QUESTION_STORAGE_KEY);
      }
    }
    return next;
  } catch {
    return null;
  }
}

export function clearFunnelDraft(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(FUNNEL_DRAFT_STORAGE_KEY);
  } catch {
    // ignore storage failures
  }
}

export function resolveInitialFunnelQuestion(search?: string): string | null {
  const fromUrl = readQuestionFromUrlSearch(search);
  if (fromUrl) {
    saveFunnelDraft({question: fromUrl});
    return fromUrl;
  }
  if (typeof window !== 'undefined') {
    try {
      const fromSession = window.sessionStorage.getItem(LANDING_QUESTION_STORAGE_KEY)?.trim();
      if (fromSession) return fromSession.slice(0, 280);
    } catch {
      // ignore storage errors
    }
  }
  const fromDraft = readFunnelDraft()?.question?.trim();
  return fromDraft ? fromDraft.slice(0, 280) : null;
}

export function isFunnelBirthDraftReady(draft: FunnelDraft | null | undefined): boolean {
  if (!draft) return false;
  const hasName = Boolean(draft.name && draft.name.trim().length >= 2);
  const hasDob = Boolean(draft.dob && /^\d{4}-\d{2}-\d{2}$/.test(draft.dob.trim()));
  const hasPlace = Boolean(
    draft.birthPlace &&
      typeof draft.birthPlace.lat === 'number' &&
      typeof draft.birthPlace.lng === 'number' &&
      draft.birthPlace.city?.trim()
  );
  return hasName && hasDob && hasPlace;
}

export function resolveFunnelResumeStep(
  draft: FunnelDraft | null | undefined,
  urlQuestion?: string | null
): FunnelResumeStep {
  if (draft?.step === 'phone' && isFunnelBirthDraftReady(draft)) {
    return 'phone';
  }
  if (draft?.step === 'about' || Boolean(urlQuestion?.trim()) || Boolean(draft?.question?.trim())) {
    return 'about';
  }
  if (draft && (draft.name?.trim() || draft.dob?.trim() || draft.pob?.trim())) {
    return 'about';
  }
  return 'question';
}
