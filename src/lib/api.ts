import {detectClientDeviceType} from '../../config/sourceAttribution.ts';
import {
  getFirstAndLastTouchAttribution,
  getLandingAttribution,
} from './landingAttribution.ts';
import type {
  AnyContentRow,
  AskAnswer,
  AskApiResponse,
  AskBankTopic,
  AskStateResponse,
  BirthChartApiResponse,
  BirthPlace,
  CallApiResponse,
  CallLanguage,
  CallListFilter,
  CallRequestRecord,
  CallTimeWindow,
  ChartInput,
  ChartResult,
  ClarityPackRecord,
  ClarityProductKey,
  ClientDetailResponse,
  ClientListItem,
  CompassStateResponse,
  ConsoleCounts,
  ConsoleLearningResponse,
  ConsoleTestersResponse,
  ContentCollectionName,
  ContentStatus,
  CsvExportKind,
  DishaPlanBundleResponse,
  DishaPlanRecord,
  DishaPlanWeekRecord,
  DishaProgressState,
  DishaWeeklyRecap,
  FocusChangeRecord,
  InAppReminderBanner,
  NotificationPreferences,
  PastFocusPlanSummary,
  PersonalContextItemKey,
  PersonalContextRecord,
  PillarKey,
  PillarRatingRecord,
  PillarRatingsMap,
  TimingTrackRecordEntry,
  TrackRecordOutcome,
  TrackRecordSummary,
  WeeklyCheckInRecapRecord,
  WeeklyCheckInRecord,
  YourSeasonResponse,
  DailyNotePayload,
  DailyStatusResponse,
  DashboardResponse,
  DecisionSessionApiResponse,
  EngineApiResponse,
  EntitlementRecord,
  FcmTokenRecord,
  FeedbackSubmission,
  FirstReadingResponse,
  FirestoreUserProfile,
  FreeSummaryRecord,
  GuideApiResponse,
  GuideExampleRow,
  GuideNoteRecord,
  HealthStatusResponse,
  HelpIntentKey,
  HomeApiResponse,
  IntakeDateMeta,
  LanguageCode,
  MoodLabel,
  OnboardingApiResponse,
  OpenDailyNoteResponse,
  OrderRecord,
  PackPlanContent,
  PackReviewFilter,
  PlanApiResponse,
  ProfileApiResponse,
  PushConfigResponse,
  RangeKey,
  RefundRequestRecord,
  ReportApiResponse,
  ReportFeedbackRating,
  ReportFeedbackRecord,
  ReportFeedbackSection,
  ReportKey,
  RetreatApiResponse,
  SafetyLabRunResponse,
  SafetyTestCaseDefinition,
  SaveMoodResponse,
  SelfCheckReport,
  ServicesApiResponse,
  SituationKey,
  SubmitAskResponse,
  TimeConfidence,
  AskRecord,
  DailyNoteRecord,
  ExitSurveyRecord,
  InsightSummaryReportRecord,
  SurveyEligibilityResponse,
  TestingInsightsFilters,
  TestingInsightsResponse,
  TrainingExampleRecord,
  MomentOutcome,
  SuggestedQuestionsResponse,
  TodayMomentEventType,
  TodayMomentRecord,
  WaQueueItem,
  WaQueueStatus,
} from '../types/divtara.ts';
import type {
  PricingConfigResponse,
  PricingEventType,
  PricingPlacementKey,
  PricingPlanKey,
  SimulatedPlanUnlock,
} from '../types/pricing.ts';
import type {SafetyResponseUi} from '../types/dailyAsk.ts';
import type {
  BrainDumpSortResponse,
  CareerLockedDateRecord,
  CareerPipelineItem,
  CareerPipelineStage,
  CareerRankBadge,
  CashRunwayRecord,
  DailyMoveRecord,
  DecisionCheckInOutcome,
  DecisionFeelingOutcome,
  DecisionJournalResponse,
  DecisionVerdictChip,
  MoneyDecisionInput,
  MoneyDecisionVerdict,
  OfferCompareResponse,
  OfferCompareRowInput,
  OpenLoopRecord,
  RankedCareerDate,
  ReportSamplePreviewResponse,
  RoomsBundleResponse,
  SavedDecisionRecord,
  SundayReviewSummary,
  V2MeasureEventType,
  V2MeasuresAdminSummary,
} from '../types/rooms.ts';

export class ApiRequestError extends Error {
  readonly code: string;
  readonly status: number;
  readonly fieldErrors?: Record<string, string>;

  constructor(
    message: string,
    options: {code: string; status: number; fieldErrors?: Record<string, string>}
  ) {
    super(message);
    this.name = 'ApiRequestError';
    this.code = options.code;
    this.status = options.status;
    this.fieldErrors = options.fieldErrors;
  }
}

export const FRIENDLY_ASK_ERROR_MESSAGE =
  "Couldn't read the stars just now — please try again.";
export const FRIENDLY_STORAGE_ERROR_MESSAGE =
  "Couldn't save right now — please try again.";
export const STORAGE_ERROR_EVENT = 'divyantar:storage-error';

function notifyStorageError(message: string): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(
      new CustomEvent(STORAGE_ERROR_EVENT, {detail: {message}})
    );
  }
}

const TECHNICAL_ERROR_PATTERNS = [
  /unexpected\s+token/i,
  /not\s+valid\s+json/i,
  /<!doctype/i,
  /<html\b/i,
  /\bsyntaxerror\b/i,
  /\btypeerror\b/i,
  /failed\s+to\s+fetch/i,
  /networkerror/i,
  /load\s+failed/i,
  /request\s+failed\s*\(\d+\)/i,
  /\bhttp_\d{3}\b/i,
  /\b(?:econn|etimedout|enotfound|epipe)\w*/i,
  /resource_exhausted/i,
  /json\.parse/i,
  /\babort(?:ed|error)\b/i,
  /internal\s+server\s+error/i,
  /bad\s+gateway/i,
  /service\s+unavailable/i,
  /gateway\s+timeout/i,
  /\b(?:502|503|504)\b/,
  /^\s*</,
];

export function sanitizeUserFacingError(
  raw: unknown,
  fallback: string = FRIENDLY_ASK_ERROR_MESSAGE
): string {
  const msg =
    typeof raw === 'string'
      ? raw.trim()
      : raw instanceof Error
        ? raw.message.trim()
        : '';
  if (!msg) return fallback;
  if (msg.length > 220) return fallback;
  if (TECHNICAL_ERROR_PATTERNS.some((re) => re.test(msg))) {
    return fallback;
  }
  return msg;
}

export async function parseJsonResponseSafely<T>(
  res: Response,
  friendlyFallback: string = FRIENDLY_ASK_ERROR_MESSAGE
): Promise<T> {
  const text = await res.text();
  const trimmed = text.trim();
  if (!trimmed || trimmed.startsWith('<')) {
    throw new ApiRequestError(friendlyFallback, {
      code: 'NON_JSON_RESPONSE',
      status: res.status || 502,
    });
  }
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    throw new ApiRequestError(friendlyFallback, {
      code: 'NON_JSON_RESPONSE',
      status: res.status || 502,
    });
  }
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let errMsg = `Request failed (${res.status}) for ${url}`;
    let errCode = `HTTP_${res.status}`;
    let fieldErrors: Record<string, string> | undefined;
    try {
      const text = await res.text();
      const trimmed = text.trim();
      if (trimmed && !trimmed.startsWith('<')) {
        const body = JSON.parse(trimmed) as {
          error?: string;
          code?: string;
          fieldErrors?: Record<string, string>;
        };
        if (body?.error) errMsg = body.error;
        if (body?.code) errCode = body.code;
        if (body?.fieldErrors) fieldErrors = body.fieldErrors;
      }
    } catch {
      // ignore non-JSON error body
    }
    const isStorageFailure =
      res.status === 503 ||
      errCode === 'STORAGE_WRITE_FAILED' ||
      errCode === 'STORAGE_UNAVAILABLE' ||
      /resource[_ -]?exhausted|quota\s+exceeded/i.test(errMsg);
    if (isStorageFailure) {
      errMsg = FRIENDLY_STORAGE_ERROR_MESSAGE;
      notifyStorageError(FRIENDLY_STORAGE_ERROR_MESSAGE);
    }
    throw new ApiRequestError(errMsg, {
      code: errCode,
      status: res.status,
      fieldErrors,
    });
  }
  return parseJsonResponseSafely<T>(res, FRIENDLY_ASK_ERROR_MESSAGE);
}

function qs(params: Record<string, string | number | boolean | null | undefined>): string {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') {
      search.set(k, String(v));
    }
  });
  const str = search.toString();
  return str ? `?${str}` : '';
}

export interface AdminContentStatusResponse {
  collections: readonly ContentCollectionName[];
  counts: Record<ContentCollectionName, number>;
  loadedAt: string;
  cacheTtlMs: number;
  storageMode: 'firestore' | 'memory';
  lastFirestoreError: string | null;
}

export interface OnboardingIntakePayload {
  name: string;
  birthDate: string;
  birthTime: string | null;
  timeConfidence: TimeConfidence;
  birthPlace: BirthPlace;
  situation?: SituationKey;
  primaryFocus?: PillarKey;
  secondaryFocus?: PillarKey | null;
  pillarRatings?: PillarRatingsMap;
  unsettledNote?: string;
  contextAnswers?: number[];
  note?: string;
  intakeAnswers?: Record<string, string>;
  intakeByPillar?: Partial<Record<PillarKey, Record<string, string>>>;
  helpIntent?: HelpIntentKey;
  language?: LanguageCode;
  gender?: 'female' | 'male' | 'non_binary' | 'prefer_not_to_say' | '';
  relationshipStatus?: 'single' | 'dating' | 'married' | 'divorced' | 'prefer_not_to_say' | '';
  occupation?: string;
  currentCity?: string;
  email?: string;
  dailyReportTime?: string;
  markOnboardingCompleted?: boolean;
}

export interface OnboardingSaveResponse {
  ok: true;
  profile: FirestoreUserProfile;
  personalContext: PersonalContextRecord;
  intakeDateMeta: Record<string, IntakeDateMeta>;
  persistedToFirestore: boolean;
}

export const api = {
  getOnboarding: () => fetchJson<OnboardingApiResponse>('/api/onboarding'),

  getHome: (params: {
    situation: SituationKey;
    ctx: number[];
    range: RangeKey;
    mood: number | null;
    name: string;
    taraQuality?: 'supportive' | 'neutral' | 'cautious';
    chandrashtama?: boolean;
    sadeSati?: boolean;
  }) =>
    fetchJson<HomeApiResponse>(
      `/api/home${qs({
        situation: params.situation,
        ctx: params.ctx.join(','),
        range: params.range,
        mood: params.mood,
        name: params.name,
        taraQuality: params.taraQuality,
        chandrashtama: params.chandrashtama ? '1' : undefined,
        sadeSati: params.sadeSati ? '1' : undefined,
      })}`
    ),

  getPlan: (params: {situation: SituationKey; ctx: number[]; seed?: string}) =>
    fetchJson<PlanApiResponse>(
      `/api/plan${qs({
        situation: params.situation,
        ctx: params.ctx.join(','),
        seed: params.seed,
      })}`
    ),

  getAsk: (
    situation: SituationKey,
    params?: {language?: LanguageCode; dob?: string; userStatus?: string; contextChips?: string[]}
  ) =>
    fetchJson<AskApiResponse>(
      `/api/ask${qs({
        situation,
        language: params?.language,
        dob: params?.dob,
        userStatus: params?.userStatus,
        contextChips: params?.contextChips?.join(','),
      })}`
    ),

  postAsk: (payload: {
    situation: SituationKey;
    ctx: number[];
    question: string;
    suggestionIndex: number;
  }) =>
    fetchJson<AskAnswer>('/api/ask', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(payload),
    }),

  getGuide: (situation: SituationKey, name: string) =>
    fetchJson<GuideApiResponse>(`/api/guide${qs({situation, name})}`),

  getServices: () => fetchJson<ServicesApiResponse>('/api/services'),

  getChart: () => fetchJson<BirthChartApiResponse>('/api/chart'),

  getToday: (params: {situation: SituationKey; ctx: number[]; mood: number | null}) =>
    fetchJson<DailyNotePayload>(
      `/api/today${qs({
        situation: params.situation,
        ctx: params.ctx.join(','),
        mood: params.mood,
      })}`
    ),

  getProfile: (params: {situation: SituationKey; ctx: number[]}) =>
    fetchJson<ProfileApiResponse>(
      `/api/profile${qs({
        situation: params.situation,
        ctx: params.ctx.join(','),
      })}`
    ),

  getEngine: () => fetchJson<EngineApiResponse>('/api/engine'),

  getReport: (reportKey: ReportKey) =>
    fetchJson<ReportApiResponse>(`/api/reports/${encodeURIComponent(reportKey)}`),

  getSession: (params: {situation: SituationKey; ctx: number[]}) =>
    fetchJson<DecisionSessionApiResponse>(
      `/api/session${qs({
        situation: params.situation,
        ctx: params.ctx.join(','),
      })}`
    ),

  getRetreat: (name: string) =>
    fetchJson<RetreatApiResponse>(`/api/retreat${qs({name})}`),

  getCall: (situation: SituationKey) =>
    fetchJson<CallApiResponse>(`/api/call${qs({situation})}`),

  // ---- Server-side Onboarding, Consent, Language, & Profile Persistence (Admin SDK) ----
  getOnboardingProfile: (idToken: string) =>
    fetchJson<{ok: boolean; profile: FirestoreUserProfile | null}>('/api/onboarding/profile', {
      headers: {Authorization: `Bearer ${idToken}`},
    }),

  saveOnboardingConsent: (
    payload: {language?: LanguageCode; phone?: string},
    idToken: string
  ) => {
    const {firstTouch, lastTouch} = getFirstAndLastTouchAttribution();
    return fetchJson<{ok: true; profile: FirestoreUserProfile; persistedToFirestore: boolean}>(
      '/api/onboarding/consent',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({...payload, firstTouch, lastTouch}),
      }
    );
  },

  getFirstReading: (
    payload: {
      name: string;
      birthDate: string;
      birthTime: string | null;
      timeConfidence: TimeConfidence;
      birthPlace: BirthPlace;
      language?: LanguageCode;
    },
    idToken?: string | null
  ) =>
    fetchJson<{ok: true; reading: FirstReadingResponse}>('/api/onboarding/first-reading', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? {Authorization: `Bearer ${idToken}`} : {}),
      },
      body: JSON.stringify(payload),
    }),

  saveOnboardingIntake: (payload: OnboardingIntakePayload, idToken: string) => {
    const {firstTouch, lastTouch} = getFirstAndLastTouchAttribution();
    return fetchJson<OnboardingSaveResponse>('/api/onboarding/intake', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({...payload, firstTouch, lastTouch}),
    });
  },

  saveProfileUpdate: (payload: OnboardingIntakePayload, idToken: string) =>
    fetchJson<OnboardingSaveResponse>('/api/onboarding/profile', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  saveUserLanguage: (language: LanguageCode, idToken: string) =>
    fetchJson<{ok: true; language: LanguageCode; persistedToFirestore: boolean}>(
      '/api/onboarding/language',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({language}),
      }
    ),

  changeUserPhone: (
    payload: {phone: string; code: string; defaultDialCode?: string},
    idToken: string
  ) =>
    fetchJson<{
      ok: true;
      phone: string;
      profile: FirestoreUserProfile | null;
      persistedToFirestore: boolean;
    }>('/api/onboarding/change-phone', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  searchPlaces: (query: string) =>
    fetchJson<{places: BirthPlace[]}>('/api/places/search', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({query}),
    }),

  computeUserChart: (input: ChartInput, idToken: string) =>
    fetchJson<{
      chart: ChartResult;
      cached: boolean;
      cacheSource: 'firestore' | 'memory' | 'computed';
    }>('/api/chart/compute', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(input),
    }),

  deleteUserChartCache: (idToken: string) =>
    fetchJson<{ok: boolean}>('/api/chart/cache', {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    }),

  getSummary: (idToken: string, language?: LanguageCode) =>
    fetchJson<{summary: FreeSummaryRecord | null}>(`/api/summary${qs({language})}`, {
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    }),

  generateSummary: (
    payload: ChartInput & {
      situation: SituationKey;
      contextAnswers: number[];
      note?: string;
      language?: LanguageCode;
      forceRegenerate?: boolean;
    },
    idToken: string
  ) =>
    fetchJson<{
      summary: FreeSummaryRecord;
      chart: ChartResult;
      cached: boolean;
      persistedToFirestore: boolean;
    }>('/api/summary/generate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  deleteSummary: (idToken: string) =>
    fetchJson<{ok: boolean}>('/api/summary', {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    }),

  submitFeedback: (payload: FeedbackSubmission, idToken: string) =>
    fetchJson<{ok: boolean; id: string; persistedToFirestore: boolean}>('/api/feedback', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  adminComputeChart: (input: ChartInput, idToken?: string | null) =>
    fetchJson<{chart: ChartResult}>('/api/admin/chart/compute', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? {Authorization: `Bearer ${idToken}`} : {}),
      },
      body: JSON.stringify(input),
    }),

  adminRunSelfCheck: (count = 200, idToken?: string | null) =>
    fetchJson<SelfCheckReport>('/api/admin/chart/self-check', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? {Authorization: `Bearer ${idToken}`} : {}),
      },
      body: JSON.stringify({count}),
    }),

  adminGetContentStatus: (idToken?: string | null) =>
    fetchJson<AdminContentStatusResponse>('/api/admin/content/status', {
      headers: idToken ? {Authorization: `Bearer ${idToken}`} : undefined,
    }),

  adminListContent: <T extends AnyContentRow = AnyContentRow>(
    collection: ContentCollectionName,
    idToken?: string | null
  ) =>
    fetchJson<{
      collection: ContentCollectionName;
      rows: T[];
      loadedAt: string;
      storageMode: 'firestore' | 'memory';
    }>(`/api/admin/content/${encodeURIComponent(collection)}`, {
      headers: idToken ? {Authorization: `Bearer ${idToken}`} : undefined,
    }),

  adminSaveContentRow: (
    collection: ContentCollectionName,
    row: Record<string, unknown>,
    idToken?: string | null
  ) =>
    fetchJson<{ok: boolean; row: AnyContentRow; storageMode: 'firestore' | 'memory'}>(
      `/api/admin/content/${encodeURIComponent(collection)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? {Authorization: `Bearer ${idToken}`} : {}),
        },
        body: JSON.stringify(row),
      }
    ),

  adminSetContentStatus: (
    collection: ContentCollectionName,
    id: string,
    status: ContentStatus,
    idToken?: string | null
  ) =>
    fetchJson<{ok: boolean; row: AnyContentRow; storageMode: 'firestore' | 'memory'}>(
      `/api/admin/content/${encodeURIComponent(collection)}/${encodeURIComponent(id)}/status`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? {Authorization: `Bearer ${idToken}`} : {}),
        },
        body: JSON.stringify({status}),
      }
    ),

  adminReloadContent: (idToken?: string | null) =>
    fetchJson<{
      ok: boolean;
      counts: Record<ContentCollectionName, number>;
      loadedAt: string;
      storageMode: 'firestore' | 'memory';
      lastFirestoreError: string | null;
    }>('/api/admin/content/reload', {
      method: 'POST',
      headers: idToken ? {Authorization: `Bearer ${idToken}`} : undefined,
    }),

  adminSeedContent: (idToken?: string | null) =>
    fetchJson<{
      ok: boolean;
      seededCount: number;
      storageMode: 'firestore' | 'memory';
      error: string | null;
    }>('/api/admin/content/seed', {
      method: 'POST',
      headers: idToken ? {Authorization: `Bearer ${idToken}`} : undefined,
    }),

  // ---- Step 7 + 8: Entitlements, Clarity Packs, & Guide Review (Free / No Paywall) ----
  getEntitlement: (idToken: string) =>
    fetchJson<{entitlement: EntitlementRecord | null}>('/api/entitlements/me', {
      headers: {Authorization: `Bearer ${idToken}`},
    }),

  testUnlockOrder: (product: ClarityProductKey, idToken: string) =>
    fetchJson<{
      ok: boolean;
      matchedBy: 'preview_host' | 'phone_allowlist';
      order: OrderRecord;
      entitlement: EntitlementRecord;
      persistedToFirestore: boolean;
    }>('/api/orders/test-unlock', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({product}),
    }),

  getLatestPack: (idToken: string) =>
    fetchJson<{pack: ClarityPackRecord | null}>('/api/packs/latest', {
      headers: {Authorization: `Bearer ${idToken}`},
    }),

  getPacksList: (idToken: string) =>
    fetchJson<{packs: ClarityPackRecord[]}>('/api/packs/list', {
      headers: {Authorization: `Bearer ${idToken}`},
    }),

  generateClarityPack: (
    payload: ChartInput & {
      situation: SituationKey;
      pillar?: PillarKey;
      contextAnswers: number[];
      note?: string;
      userName?: string;
      intakeAnswers?: Record<string, string>;
      language?: LanguageCode;
    },
    idToken: string
  ) =>
    fetchJson<{
      ok: boolean;
      pack: ClarityPackRecord;
      persistedToFirestore: boolean;
    }>('/api/packs/generate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  togglePackStep: (packId: string, stepIndex: number, done: boolean, idToken: string) =>
    fetchJson<{
      ok: boolean;
      pack: ClarityPackRecord;
      persistedToFirestore: boolean;
    }>(`/api/packs/${encodeURIComponent(packId)}/steps`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({stepIndex, done}),
    }),

  setPackWouldActIntent: (
    packId: string,
    intent: 'yes' | 'maybe' | 'no',
    idToken: string
  ) =>
    fetchJson<{ok: boolean; pack: ClarityPackRecord}>(
      `/api/packs/${encodeURIComponent(packId)}/act-intent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({intent}),
      }
    ),

  markPackViewed: (packId: string, idToken: string) =>
    fetchJson<{ok: boolean; pack: ClarityPackRecord}>(
      `/api/packs/${encodeURIComponent(packId)}/viewed`,
      {
        method: 'POST',
        headers: {Authorization: `Bearer ${idToken}`},
      }
    ),

  deleteUserPacks: (idToken: string) =>
    fetchJson<{ok: boolean}>('/api/packs', {
      method: 'DELETE',
      headers: {Authorization: `Bearer ${idToken}`},
    }),

  devGrantAdmin: (idToken: string) =>
    fetchJson<{
      ok: boolean;
      uid: string;
      customClaimsUpdated: boolean;
      adminDocCreated: boolean;
      devMemoryAdminActive: boolean;
      iamNote: string | null;
    }>('/api/dev/grant-admin', {
      method: 'POST',
      headers: {Authorization: `Bearer ${idToken}`},
    }),

  listReportFeedback: (packId: string | undefined, idToken: string) =>
    fetchJson<{items: ReportFeedbackRecord[]}>(`/api/report-feedback${qs({packId})}`, {
      headers: {Authorization: `Bearer ${idToken}`},
    }),

  submitReportFeedback: (
    payload: {
      id?: string;
      packId: string;
      section: ReportFeedbackSection;
      rating: ReportFeedbackRating;
      comment?: string;
    },
    idToken: string
  ) =>
    fetchJson<{ok: boolean; record: ReportFeedbackRecord; persistedToFirestore: boolean}>(
      '/api/report-feedback',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(payload),
      }
    ),

  consoleListPacks: (status: PackReviewFilter = 'in_review', idToken?: string | null) =>
    fetchJson<{packs: ClarityPackRecord[]; role: string}>(
      `/api/console/packs${qs({status})}`,
      {
        headers: idToken ? {Authorization: `Bearer ${idToken}`} : undefined,
      }
    ),

  consoleSavePackEdits: (
    packId: string,
    payload: {plan?: Partial<PackPlanContent>; guideNotes?: string},
    idToken?: string | null
  ) =>
    fetchJson<{ok: boolean; pack: ClarityPackRecord; persistedToFirestore: boolean}>(
      `/api/console/packs/${encodeURIComponent(packId)}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? {Authorization: `Bearer ${idToken}`} : {}),
        },
        body: JSON.stringify(payload),
      }
    ),

  consoleApprovePack: (
    packId: string,
    payload?: {plan?: Partial<PackPlanContent>; guideNotes?: string},
    idToken?: string | null
  ) =>
    fetchJson<{ok: boolean; pack: ClarityPackRecord; persistedToFirestore: boolean}>(
      `/api/console/packs/${encodeURIComponent(packId)}/approve`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? {Authorization: `Bearer ${idToken}`} : {}),
        },
        body: JSON.stringify(payload ?? {}),
      }
    ),

  consoleSendBackPack: (packId: string, feedback: string, idToken?: string | null) =>
    fetchJson<{ok: boolean; pack: ClarityPackRecord; persistedToFirestore: boolean}>(
      `/api/console/packs/${encodeURIComponent(packId)}/send-back`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? {Authorization: `Bearer ${idToken}`} : {}),
        },
        body: JSON.stringify({feedback}),
      }
    ),

  // ---- Step 11: Guide Call Requests, Ops Calls Console, WhatsApp Queue, & Daily Push ----
  getCallBookingEligibility: (idToken: string) =>
    fetchJson<import('../types/ops.ts').CallBookingEligibilityResponse>('/api/calls/eligibility', {
      headers: {Authorization: `Bearer ${idToken}`},
    }),

  getLatestCallRequest: (idToken: string) =>
    fetchJson<{callRequest: CallRequestRecord | null}>('/api/calls/latest', {
      headers: {Authorization: `Bearer ${idToken}`},
    }),

  listMyCallRequests: (idToken: string) =>
    fetchJson<{calls: CallRequestRecord[]}>('/api/calls/my', {
      headers: {Authorization: `Bearer ${idToken}`},
    }),

  createCallRequest: (
    payload: {
      packId?: string | null;
      purchaseId?: string | null;
      paymentOrderId?: string | null;
      userName?: string;
      birthDetails: import('../types/ops').CallBirthDetails;
      topic?: string | null;
      windows: CallTimeWindow[];
      language: CallLanguage;
      question: string;
    },
    idToken: string
  ) =>
    fetchJson<{ok: boolean; callRequest: CallRequestRecord; persistedToFirestore: boolean}>(
      '/api/calls/request',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(payload),
      }
    ),

  markCallWhatsappHandoffShown: (callId: string, idToken: string) =>
    fetchJson<{ok: boolean; callRequest?: CallRequestRecord}>(
      `/api/calls/${encodeURIComponent(callId)}/whatsapp-handoff`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      }
    ),

  deleteUserCalls: (idToken: string) =>
    fetchJson<{ok: boolean}>('/api/calls', {
      method: 'DELETE',
      headers: {Authorization: `Bearer ${idToken}`},
    }),

  consoleListCalls: (filter: CallListFilter = 'needs_scheduling', idToken?: string | null) =>
    fetchJson<{calls: CallRequestRecord[]; filter: CallListFilter; role: string; isOwner?: boolean}>(
      `/api/console/calls${qs({filter})}`,
      {
        headers: idToken ? {Authorization: `Bearer ${idToken}`} : undefined,
      }
    ),

  consoleMarkCallConfirming: (callId: string, idToken?: string | null) =>
    fetchJson<{ok: boolean; callRequest: CallRequestRecord; persistedToFirestore: boolean}>(
      `/api/console/calls/${encodeURIComponent(callId)}/confirming`,
      {
        method: 'POST',
        headers: idToken ? {Authorization: `Bearer ${idToken}`} : undefined,
      }
    ),

  consoleScheduleCall: (
    callId: string,
    payload: {
      scheduledAt: string;
      meetLink: string;
      guideName: string;
      ownerOverride?: boolean;
      overrideReason?: string;
    },
    idToken?: string | null
  ) =>
    fetchJson<{ok: boolean; callRequest: CallRequestRecord; persistedToFirestore: boolean}>(
      `/api/console/calls/${encodeURIComponent(callId)}/schedule`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? {Authorization: `Bearer ${idToken}`} : {}),
        },
        body: JSON.stringify(payload),
      }
    ),

  consoleCompleteCall: (callId: string, nextStep: string, idToken?: string | null) =>
    fetchJson<{ok: boolean; callRequest: CallRequestRecord; persistedToFirestore: boolean}>(
      `/api/console/calls/${encodeURIComponent(callId)}/complete`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? {Authorization: `Bearer ${idToken}`} : {}),
        },
        body: JSON.stringify({nextStep}),
      }
    ),

  consoleCancelCall: (callId: string, reason?: string, idToken?: string | null) =>
    fetchJson<{ok: boolean; callRequest: CallRequestRecord; persistedToFirestore: boolean}>(
      `/api/console/calls/${encodeURIComponent(callId)}/cancel`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? {Authorization: `Bearer ${idToken}`} : {}),
        },
        body: JSON.stringify({reason}),
      }
    ),

  consoleListWhatsapp: (status: WaQueueStatus | 'all' = 'pending', idToken?: string | null) =>
    fetchJson<{items: WaQueueItem[]; status: WaQueueStatus | 'all'}>(
      `/api/console/whatsapp${qs({status})}`,
      {
        headers: idToken ? {Authorization: `Bearer ${idToken}`} : undefined,
      }
    ),

  consoleMarkWhatsappSent: (itemId: string, idToken?: string | null) =>
    fetchJson<{ok: boolean; item: WaQueueItem; persistedToFirestore: boolean}>(
      `/api/console/whatsapp/${encodeURIComponent(itemId)}/sent`,
      {
        method: 'POST',
        headers: idToken ? {Authorization: `Bearer ${idToken}`} : undefined,
      }
    ),

  consoleSkipWhatsapp: (itemId: string, idToken?: string | null) =>
    fetchJson<{ok: boolean; item: WaQueueItem; persistedToFirestore: boolean}>(
      `/api/console/whatsapp/${encodeURIComponent(itemId)}/skip`,
      {
        method: 'POST',
        headers: idToken ? {Authorization: `Bearer ${idToken}`} : undefined,
      }
    ),

  consoleScanDueWhatsapp: (idToken?: string | null) =>
    fetchJson<{
      ok: boolean;
      summary: {
        checkedCalls: number;
        enqueuedCallReminders: number;
        checkedReleasedPacks: number;
        enqueuedDay7CheckIns: number;
        enqueuedDay30CheckIns: number;
        ranAt: string;
      };
    }>('/api/console/whatsapp/scan-due', {
      method: 'POST',
      headers: idToken ? {Authorization: `Bearer ${idToken}`} : undefined,
    }),

  getPushConfig: () => fetchJson<PushConfigResponse>('/api/push/config'),

  registerPushToken: (
    token: string,
    userAgent: string,
    idToken: string,
    language?: LanguageCode
  ) =>
    fetchJson<{ok: boolean; record: FcmTokenRecord; persistedToFirestore: boolean}>(
      '/api/push/tokens',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({token, userAgent, language}),
      }
    ),

  deletePushTokens: (idToken: string) =>
    fetchJson<{ok: boolean}>('/api/push/tokens', {
      method: 'DELETE',
      headers: {Authorization: `Bearer ${idToken}`},
    }),

  getPushPreferences: (idToken: string) =>
    fetchJson<{preferences: NotificationPreferences; quietHoursIst: string}>(
      '/api/push/preferences',
      {
        headers: {Authorization: `Bearer ${idToken}`},
      }
    ),

  updatePushPreferences: (
    patch: Partial<
      Pick<
        NotificationPreferences,
        | 'dailyNote'
        | 'weeklyCheckIn'
        | 'guideCallUpdates'
        | 'windowOpeningAlerts'
        | 'trackRecordFollowUp'
        | 'checkInDayOfWeek'
      >
    >,
    idToken: string
  ) =>
    fetchJson<{
      ok: boolean;
      preferences: NotificationPreferences;
      persistedToFirestore: boolean;
    }>('/api/push/preferences', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(patch),
    }),

  trackPushOpen: (notificationId: string, idToken: string) =>
    fetchJson<{ok: boolean; recorded: boolean}>('/api/push/open', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({notificationId}),
    }),

  getInAppReminders: (idToken: string) =>
    fetchJson<{
      reminders: InAppReminderBanner[];
      preferences: NotificationPreferences;
      quietHoursActive: boolean;
      quietHoursIst: string;
    }>('/api/push/reminders', {
      headers: {Authorization: `Bearer ${idToken}`},
    }),

  // ---- Step 9: Daily Note, Mood & IST Streak ----
  getDailyStatus: (idToken: string, language?: LanguageCode) =>
    fetchJson<DailyStatusResponse>(`/api/daily-note/status${qs({language})}`, {
      headers: {Authorization: `Bearer ${idToken}`},
    }),

  openDailyNote: (
    payload: {
      situation: SituationKey;
      pillar?: PillarKey;
      contextAnswers?: number[];
      chartInput?: ChartInput;
      intakeAnswers?: Record<string, string>;
      language?: LanguageCode;
    },
    idToken: string
  ) =>
    fetchJson<OpenDailyNoteResponse>('/api/daily-note/open', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  saveDailyMood: (mood: MoodLabel, idToken: string) =>
    fetchJson<SaveMoodResponse>('/api/daily-note/mood', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({mood}),
    }),

  rateDailyNote: (
    payload: {noteId: string; rating: ReportFeedbackRating; comment?: string},
    idToken: string
  ) =>
    fetchJson<{ok: boolean; note: DailyNoteRecord}>('/api/daily-note/rate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  deleteUserDailyData: (idToken: string) =>
    fetchJson<{ok: boolean}>('/api/daily-note', {
      method: 'DELETE',
      headers: {Authorization: `Bearer ${idToken}`},
    }),

  getDailyPayload: (
    params: {focus?: PillarKey; language?: LanguageCode},
    idToken: string
  ) =>
    fetchJson<{payload: import('../types/compass.ts').PersistedDailyPayloadClient}>(
      `/api/daily/payload${qs({focus: params.focus, language: params.language})}`,
      {
        headers: {Authorization: `Bearer ${idToken}`},
      }
    ),

  submitDailyContextChip: (
    payload: {area: PillarKey; chipKey: string; customText?: string; language?: LanguageCode},
    idToken: string
  ) =>
    fetchJson<{
      ok: boolean;
      loop: OpenLoopRecord;
      payload: import('../types/compass.ts').PersistedDailyPayloadClient;
      safetyIntercepted?: boolean;
      safetyResponse?: SafetyResponseUi;
    }>('/api/daily/context-chip', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  saveEveningCheckIn: (
    payload: {feeling: 'lighter' | 'steady' | 'heavy'; note?: string},
    idToken: string
  ) =>
    fetchJson<{
      ok: boolean;
      checkIn: import('../types/compass.ts').EveningCheckInRecordClient;
    }>('/api/daily/evening-checkin', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  // ---- Step 10: Ask Divtara (Quota, Classifier, Cache, Grounded 6-part Answer, Ask Bank) ----
  getAskState: (
    situation: SituationKey,
    idToken: string,
    params?: {
      pillar?: PillarKey;
      language?: LanguageCode;
      dob?: string;
      userStatus?: string;
      contextChips?: string[];
    }
  ) =>
    fetchJson<AskStateResponse>(
      `/api/ask/state${qs({
        situation,
        pillar: params?.pillar,
        language: params?.language,
        dob: params?.dob,
        userStatus: params?.userStatus,
        contextChips: params?.contextChips?.join(','),
      })}`,
      {
        headers: {Authorization: `Bearer ${idToken}`},
      }
    ),

  recordAskChipClick: (
    payload: {
      chipId: string;
      chipText: string;
      topic: AskBankTopic;
      situation: SituationKey;
      language?: LanguageCode;
      source: 'suggested' | 'more_sheet';
    },
    idToken?: string | null
  ) =>
    fetchJson<{ok: boolean; persistedToFirestore?: boolean}>('/api/ask/chip-click', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? {Authorization: `Bearer ${idToken}`} : {}),
      },
      body: JSON.stringify(payload),
    }),

  submitAskQuestion: async (
    payload: {
      question: string;
      situation: SituationKey;
      pillar?: PillarKey;
      contextAnswers?: number[];
      chartInput?: ChartInput;
      partnerChartInput?: ChartInput;
      childChartInput?: ChartInput;
      forProfileId?: string;
      note?: string;
      intakeAnswers?: Record<string, string>;
      language?: LanguageCode;
      inputSource?: 'chip' | 'typed';
    },
    idToken: string,
    options?: {signal?: AbortSignal}
  ): Promise<SubmitAskResponse> => {
    const res = await fetch('/api/ask/question', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
      signal: options?.signal,
    });

    if (res.status === 429 || res.status === 402) {
      return parseJsonResponseSafely<SubmitAskResponse>(res, FRIENDLY_ASK_ERROR_MESSAGE);
    }

    if (!res.ok) {
      let errMsg = FRIENDLY_ASK_ERROR_MESSAGE;
      try {
        const text = await res.text();
        const trimmed = text.trim();
        if (trimmed && !trimmed.startsWith('<')) {
          const body = JSON.parse(trimmed) as {error?: string};
          if (body?.error) {
            errMsg = sanitizeUserFacingError(body.error, FRIENDLY_ASK_ERROR_MESSAGE);
          }
        }
      } catch {
        // ignore non-JSON / HTML error body
      }
      throw new ApiRequestError(errMsg, {
        code: `HTTP_${res.status}`,
        status: res.status,
      });
    }

    return parseJsonResponseSafely<SubmitAskResponse>(res, FRIENDLY_ASK_ERROR_MESSAGE);
  },

  submitAskQuestionStream: async (
    payload: {
      question: string;
      situation: SituationKey;
      pillar?: PillarKey;
      contextAnswers?: number[];
      chartInput?: ChartInput;
      partnerChartInput?: ChartInput;
      childChartInput?: ChartInput;
      forProfileId?: string;
      note?: string;
      intakeAnswers?: Record<string, string>;
      language?: LanguageCode;
      inputSource?: 'chip' | 'typed';
    },
    idToken: string,
    options?: {
      signal?: AbortSignal;
      onChunk?: (chunk: {
        sections: Partial<
          Record<
            'empathyLine' | 'timingAnswer' | 'chartReading' | 'whyTiming' | 'whatItMeansForYou' | 'watchOutFor',
            string
          >
        >;
        model?: string;
        firstChunkMs?: number;
      }) => void;
    }
  ): Promise<SubmitAskResponse> => {
    const res = await fetch('/api/ask/question/stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
      signal: options?.signal,
    });

    if (res.status === 429 || res.status === 402) {
      return parseJsonResponseSafely<SubmitAskResponse>(res, FRIENDLY_ASK_ERROR_MESSAGE);
    }

    if (!res.ok) {
      let errMsg = FRIENDLY_ASK_ERROR_MESSAGE;
      try {
        const text = await res.text();
        const trimmed = text.trim();
        if (trimmed && !trimmed.startsWith('<')) {
          const body = JSON.parse(trimmed) as {error?: string};
          if (body?.error) {
            errMsg = sanitizeUserFacingError(body.error, FRIENDLY_ASK_ERROR_MESSAGE);
          }
        }
      } catch {
        // ignore HTML/non-JSON body
      }
      throw new ApiRequestError(errMsg, {
        code: `HTTP_${res.status}`,
        status: res.status,
      });
    }

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('text/event-stream') || !res.body) {
      return parseJsonResponseSafely<SubmitAskResponse>(res, FRIENDLY_ASK_ERROR_MESSAGE);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finalResponse: SubmitAskResponse | null = null;
    let streamError: string | null = null;

    const processEventBlock = (rawBlock: string) => {
      const lines = rawBlock.split(/\r?\n/);
      let eventName = 'message';
      const dataLines: string[] = [];
      for (const line of lines) {
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trim());
        }
      }
      if (dataLines.length === 0) return;
      const rawData = dataLines.join('\n').trim();
      if (!rawData || rawData.startsWith('<')) return;
      try {
        const parsed = JSON.parse(rawData) as Record<string, unknown>;
        if (eventName === 'chunk' && parsed.sections && typeof parsed.sections === 'object') {
          options?.onChunk?.({
            sections: parsed.sections as Record<string, string>,
            model: typeof parsed.model === 'string' ? parsed.model : undefined,
            firstChunkMs:
              typeof parsed.firstChunkMs === 'number' ? parsed.firstChunkMs : undefined,
          });
        } else if (eventName === 'done') {
          finalResponse = parsed as unknown as SubmitAskResponse;
        } else if (eventName === 'error') {
          streamError = sanitizeUserFacingError(
            typeof parsed.error === 'string' ? parsed.error : '',
            FRIENDLY_ASK_ERROR_MESSAGE
          );
        }
      } catch {
        // Ignore malformed SSE fragment cleanly
      }
    };

    try {
      while (true) {
        const {done, value} = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, {stream: true});
        const parts = buffer.split('\n\n');
        buffer = parts.pop() ?? '';
        for (const part of parts) {
          if (part.trim()) processEventBlock(part);
        }
      }
      if (buffer.trim()) {
        processEventBlock(buffer);
      }
    } finally {
      reader.releaseLock();
    }

    if (streamError) {
      throw new ApiRequestError(streamError, {code: 'STREAM_ERROR', status: 503});
    }
    if (!finalResponse) {
      throw new ApiRequestError(FRIENDLY_ASK_ERROR_MESSAGE, {
        code: 'EMPTY_STREAM',
        status: 502,
      });
    }
    return finalResponse;
  },

  submitFreeFollowUp: async (
    payload: {askId: string; followUpQuestion: string; language?: LanguageCode},
    idToken: string
  ): Promise<import('../types/dailyAsk.ts').AskFreeFollowUpResponse> => {
    const res = await fetch('/api/ask/follow-up', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      let errMsg = FRIENDLY_ASK_ERROR_MESSAGE;
      try {
        const text = await res.text();
        const trimmed = text.trim();
        if (trimmed && !trimmed.startsWith('<')) {
          const body = JSON.parse(trimmed) as {error?: string};
          if (body?.error) errMsg = sanitizeUserFacingError(body.error, FRIENDLY_ASK_ERROR_MESSAGE);
        }
      } catch {
        // ignore non-JSON body
      }
      throw new ApiRequestError(errMsg, {code: `HTTP_${res.status}`, status: res.status});
    }
    return parseJsonResponseSafely<import('../types/dailyAsk.ts').AskFreeFollowUpResponse>(
      res,
      FRIENDLY_ASK_ERROR_MESSAGE
    );
  },

  recordAskFallbackPick: (
    payload: {fallbackId: string; pickedQuestion: string},
    idToken?: string | null
  ) =>
    fetchJson<{ok: boolean}>('/api/ask/fallback-pick', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? {Authorization: `Bearer ${idToken}`} : {}),
      },
      body: JSON.stringify(payload),
    }),

  saveAskContextAnswer: (
    payload: {profileId?: string; questionId: string; answer: string},
    idToken: string
  ) =>
    fetchJson<{ok: boolean; profileId: string; savedContextAnswers: Record<string, string>}>(
      '/api/ask/context-answer',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(payload),
      }
    ),

  rateAskAnswer: (
    askId: string,
    payload: {rating: ReportFeedbackRating; comment?: string},
    idToken: string
  ) =>
    fetchJson<{ok: boolean; ask: AskRecord}>(`/api/ask/${encodeURIComponent(askId)}/rate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  deleteUserAsks: (idToken: string) =>
    fetchJson<{ok: boolean}>('/api/ask', {
      method: 'DELETE',
      headers: {Authorization: `Bearer ${idToken}`},
    }),

  // ---- Steps 12 + 13 + 15: Console Home, Clients, Safety Lab, Dashboard, & Full DPDP Deletion ----
  deleteAllAccountData: (
    idToken: string,
    reauth?: {
      reauthIdToken?: string;
      reauthMode?: 'firebase_sms' | 'static_code';
      code?: string;
    }
  ) =>
    fetchJson<{ok: boolean; uid: string; deletedCollections: string[]}>('/api/account/data', {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${idToken}`,
        ...(reauth ? {'Content-Type': 'application/json'} : {}),
        ...(reauth?.reauthIdToken ? {'x-reauth-token': reauth.reauthIdToken} : {}),
      },
      ...(reauth ? {body: JSON.stringify(reauth)} : {}),
    }),

  consoleGetCounts: (idToken?: string | null) =>
    fetchJson<{counts: ConsoleCounts}>('/api/console/counts', {
      headers: idToken ? {Authorization: `Bearer ${idToken}`} : undefined,
    }),

  consoleSearchClients: (q = '', idToken?: string | null) =>
    fetchJson<{clients: ClientListItem[]; total: number}>(
      `/api/console/clients${qs({q: q.trim() || undefined})}`,
      {
        headers: idToken ? {Authorization: `Bearer ${idToken}`} : undefined,
      }
    ),

  consoleGetClient: (uid: string, idToken?: string | null) =>
    fetchJson<ClientDetailResponse>(`/api/console/clients/${encodeURIComponent(uid)}`, {
      headers: idToken ? {Authorization: `Bearer ${idToken}`} : undefined,
    }),

  consoleSaveGuideNote: (uid: string, note: string, idToken?: string | null) =>
    fetchJson<{ok: boolean; record: GuideNoteRecord; persistedToFirestore: boolean}>(
      `/api/console/clients/${encodeURIComponent(uid)}/notes`,
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? {Authorization: `Bearer ${idToken}`} : {}),
        },
        body: JSON.stringify({note}),
      }
    ),

  consoleCreateRefundRequest: (
    uid: string,
    payload: {orderId?: string | null; reason?: string},
    idToken?: string | null
  ) =>
    fetchJson<{ok: boolean; record: RefundRequestRecord; persistedToFirestore: boolean}>(
      `/api/console/clients/${encodeURIComponent(uid)}/refund-request`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? {Authorization: `Bearer ${idToken}`} : {}),
        },
        body: JSON.stringify(payload),
      }
    ),

  consoleGetSafetyCases: (idToken?: string | null) =>
    fetchJson<{cases: SafetyTestCaseDefinition[]; total: number}>('/api/console/safety', {
      headers: idToken ? {Authorization: `Bearer ${idToken}`} : undefined,
    }),

  consoleRunSafetyLab: (idToken?: string | null) =>
    fetchJson<SafetyLabRunResponse>('/api/console/safety/run', {
      method: 'POST',
      headers: idToken ? {Authorization: `Bearer ${idToken}`} : undefined,
    }),

  consoleGetDashboard: (idToken?: string | null) =>
    fetchJson<DashboardResponse>('/api/console/dashboard', {
      headers: idToken ? {Authorization: `Bearer ${idToken}`} : undefined,
    }),

  consoleGetLearning: (idToken?: string | null) =>
    fetchJson<ConsoleLearningResponse>('/api/console/learning', {
      headers: idToken ? {Authorization: `Bearer ${idToken}`} : undefined,
    }),

  consolePromoteTrainingExample: (exampleId: string, idToken?: string | null) =>
    fetchJson<{
      ok: boolean;
      guideExample: GuideExampleRow;
      trainingExample: TrainingExampleRecord;
    }>(`/api/console/learning/${encodeURIComponent(exampleId)}/promote`, {
      method: 'POST',
      headers: idToken ? {Authorization: `Bearer ${idToken}`} : undefined,
    }),

  consoleSaveTrainingOutcome: (
    exampleId: string,
    payload: {day7CheckIn?: string; day30CheckIn?: string},
    idToken?: string | null
  ) =>
    fetchJson<{ok: boolean; trainingExample: TrainingExampleRecord}>(
      `/api/console/learning/${encodeURIComponent(exampleId)}/outcome`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? {Authorization: `Bearer ${idToken}`} : {}),
        },
        body: JSON.stringify(payload),
      }
    ),

  getHealth: (fresh = false) =>
    fetchJson<HealthStatusResponse>(`/api/health${fresh ? '?fresh=1' : ''}`),

  checkPhoneAllowed: (phone: string) =>
    fetchJson<{
      allowed: boolean;
      normalizedPhone?: string;
      testingOpenReport: boolean;
      accountExists?: boolean;
    }>('/api/auth/check-phone', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({phone}),
    }),

  signOutCleanup: (idToken: string) =>
    fetchJson<{ok: boolean}>('/api/auth/signout-cleanup', {
      method: 'POST',
      headers: {Authorization: `Bearer ${idToken}`},
    }),

  syncAuthRole: (idToken: string) =>
    fetchJson<{
      ok: boolean;
      matchedAdminPhone: boolean;
      role: 'admin' | 'guide' | 'user';
      isAdmin: boolean;
      isGuide: boolean;
      claimsUpdated: boolean;
      firestoreUpdated: boolean;
      refreshTokenRequired: boolean;
      testingOpenReport: boolean;
    }>('/api/auth/sync-role', {
      method: 'POST',
      headers: {Authorization: `Bearer ${idToken}`},
    }),

  consoleGetTesters: (
    filters: {
      cohort?: string;
      pillar?: string;
      situation?: string;
      language?: string;
      rating?: string;
    },
    idToken?: string | null
  ) =>
    fetchJson<ConsoleTestersResponse>(`/api/console/testers${qs(filters)}`, {
      headers: idToken ? {Authorization: `Bearer ${idToken}`} : undefined,
    }),

  getAuthConfig: () =>
    fetchJson<{
      authMode: 'fixed_code' | 'sms';
      testingOpenReport: boolean;
      paywallMode?: 'beta' | 'live';
      paymentProvider?: 'none' | 'razorpay';
      razorpayMode?: 'test' | 'live' | 'unconfigured';
      subscriptionsEnabled?: boolean;
      smsAllowedCountries?: string[];
      allowedAuthDomains?: string[];
      msg91Enabled?: boolean;
      publicBaseUrl?: string;
    }>('/api/auth/config', {cache: 'no-store'}),

  checkOtpEligibility: async (
    phone: string
  ): Promise<{
    ok: true;
    flow: 'firebase_sms' | 'static_tester' | 'fixed_code';
    normalizedPhone: string;
  }> => {
    const res = await fetch('/api/auth/otp/check', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({phone}),
    });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      flow?: 'firebase_sms' | 'static_tester' | 'fixed_code';
      normalizedPhone?: string;
      code?: string;
      error?: string;
    };
    if (!res.ok || !body.ok || !body.flow) {
      const err = new Error(body.error || 'Unable to send OTP right now.') as Error & {
        code?: string;
      };
      err.code = body.code || `http_${res.status}`;
      throw err;
    }
    return {
      ok: true,
      flow: body.flow,
      normalizedPhone: body.normalizedPhone || phone,
    };
  },

  sendMsg91Otp: async (params: {
    phone: string;
    language?: string;
    visitorKey?: string | null;
  }): Promise<
    | {
        ok: true;
        flow: 'msg91_sms' | 'static_tester' | 'fixed_code';
        provider: 'msg91' | 'static_tester' | 'fixed_code';
        normalizedPhone: string;
        cooldownSec: number;
      }
    | {
        ok: false;
        fallbackToFirebase: true;
        fallbackReason?: string;
        normalizedPhone?: string;
      }
  > => {
    const deviceId = (() => {
      try {
        const key = 'divyantar_otp_device_id';
        let existing = window.localStorage.getItem(key);
        if (!existing) {
          existing = `dev_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
          window.localStorage.setItem(key, existing);
        }
        return existing;
      } catch {
        return params.visitorKey || undefined;
      }
    })();

    const res = await fetch('/api/auth/msg91/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(deviceId ? {'X-Device-Id': deviceId} : {}),
      },
      body: JSON.stringify({
        phone: params.phone,
        ...(params.language ? {language: params.language} : {}),
        ...(deviceId ? {deviceId} : {}),
        ...(params.visitorKey ? {visitorKey: params.visitorKey} : {}),
      }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      flow?: 'msg91_sms' | 'static_tester' | 'fixed_code';
      provider?: 'msg91' | 'static_tester' | 'fixed_code';
      normalizedPhone?: string;
      cooldownSec?: number;
      fallbackToFirebase?: boolean;
      fallbackReason?: string;
      retryAfterSec?: number;
      code?: string;
      error?: string;
    };

    if (body.fallbackToFirebase) {
      return {
        ok: false,
        fallbackToFirebase: true,
        fallbackReason: body.fallbackReason,
        normalizedPhone: body.normalizedPhone || params.phone,
      };
    }

    if (!res.ok || !body.ok || !body.flow) {
      const err = new Error(body.error || 'Unable to send OTP right now.') as Error & {
        code?: string;
        retryAfterSec?: number;
      };
      err.code = body.code || `http_${res.status}`;
      if (typeof body.retryAfterSec === 'number') {
        err.retryAfterSec = body.retryAfterSec;
      }
      throw err;
    }

    return {
      ok: true,
      flow: body.flow,
      provider: body.provider || 'msg91',
      normalizedPhone: body.normalizedPhone || params.phone,
      cooldownSec: typeof body.cooldownSec === 'number' ? body.cooldownSec : 30,
    };
  },

  resendMsg91Otp: async (params: {
    phone: string;
    language?: string;
    visitorKey?: string | null;
  }): Promise<
    | {
        ok: true;
        provider: 'msg91' | 'static_tester' | 'fixed_code';
        normalizedPhone: string;
        cooldownSec: number;
      }
    | {
        ok: false;
        fallbackToFirebase: true;
        fallbackReason?: string;
      }
  > => {
    const deviceId = (() => {
      try {
        return window.localStorage.getItem('divyantar_otp_device_id') || params.visitorKey || undefined;
      } catch {
        return params.visitorKey || undefined;
      }
    })();

    const res = await fetch('/api/auth/msg91/resend', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(deviceId ? {'X-Device-Id': deviceId} : {}),
      },
      body: JSON.stringify({
        phone: params.phone,
        ...(params.language ? {language: params.language} : {}),
        ...(deviceId ? {deviceId} : {}),
        ...(params.visitorKey ? {visitorKey: params.visitorKey} : {}),
      }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      provider?: 'msg91' | 'static_tester' | 'fixed_code';
      normalizedPhone?: string;
      cooldownSec?: number;
      fallbackToFirebase?: boolean;
      fallbackReason?: string;
      retryAfterSec?: number;
      code?: string;
      error?: string;
    };

    if (body.fallbackToFirebase) {
      return {
        ok: false,
        fallbackToFirebase: true,
        fallbackReason: body.fallbackReason,
      };
    }

    if (!res.ok || !body.ok) {
      const err = new Error(body.error || 'Unable to resend OTP right now.') as Error & {
        code?: string;
        retryAfterSec?: number;
      };
      err.code = body.code || `http_${res.status}`;
      if (typeof body.retryAfterSec === 'number') {
        err.retryAfterSec = body.retryAfterSec;
      }
      throw err;
    }

    return {
      ok: true,
      provider: body.provider || 'msg91',
      normalizedPhone: body.normalizedPhone || params.phone,
      cooldownSec: typeof body.cooldownSec === 'number' ? body.cooldownSec : 30,
    };
  },

  verifyMsg91Otp: async (params: {
    phone: string;
    otp: string;
    language?: string;
    visitorKey?: string | null;
  }): Promise<{
    ok: true;
    uid: string;
    phone: string;
    normalizedPhone: string;
    preservedExistingUser: boolean;
    isNewUser: boolean;
    sessionToken: string;
    customToken?: string;
    sessionMode: 'firebase_custom_token' | 'beta_token';
    isAdmin: boolean;
    isGuide: boolean;
    provider: 'msg91';
  }> => {
    const {firstTouch, lastTouch} = getFirstAndLastTouchAttribution();
    const res = await fetch('/api/auth/msg91/verify', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        phone: params.phone,
        otp: params.otp,
        ...(params.language ? {language: params.language} : {}),
        ...(params.visitorKey ? {visitorKey: params.visitorKey} : {}),
        firstTouch,
        lastTouch,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      uid?: string;
      phone?: string;
      normalizedPhone?: string;
      preservedExistingUser?: boolean;
      isNewUser?: boolean;
      sessionToken?: string;
      customToken?: string;
      sessionMode?: 'firebase_custom_token' | 'beta_token';
      isAdmin?: boolean;
      isGuide?: boolean;
      provider?: 'msg91';
      retryAfterSec?: number;
      code?: string;
      error?: string;
    };

    if (!res.ok || !body.ok || !body.uid || !body.sessionToken) {
      const err = new Error(body.error || 'Could not verify the code right now.') as Error & {
        code?: string;
        retryAfterSec?: number;
      };
      err.code = body.code || `http_${res.status}`;
      if (typeof body.retryAfterSec === 'number') {
        err.retryAfterSec = body.retryAfterSec;
      }
      throw err;
    }

    const preserved = Boolean(body.preservedExistingUser);
    return {
      ok: true,
      uid: body.uid,
      phone: body.phone || body.normalizedPhone || params.phone,
      normalizedPhone: body.normalizedPhone || body.phone || params.phone,
      preservedExistingUser: preserved,
      isNewUser: typeof body.isNewUser === 'boolean' ? body.isNewUser : !preserved,
      sessionToken: body.sessionToken,
      ...(body.customToken ? {customToken: body.customToken} : {}),
      sessionMode: body.sessionMode || (body.customToken ? 'firebase_custom_token' : 'beta_token'),
      isAdmin: Boolean(body.isAdmin),
      isGuide: Boolean(body.isGuide),
      provider: 'msg91',
    };
  },

  exchangeFirebasePhoneToken: async (
    idToken: string,
    visitorKey?: string | null
  ): Promise<{
    ok: true;
    uid: string;
    phone: string;
    normalizedPhone: string;
    preservedExistingUser: boolean;
    isNewUser: boolean;
    sessionToken: string;
    customToken?: string;
    isAdmin: boolean;
    isGuide: boolean;
  }> => {
    const {firstTouch, lastTouch} = getFirstAndLastTouchAttribution();
    const res = await fetch('/api/auth/firebase-phone', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        idToken,
        ...(visitorKey ? {visitorKey} : {}),
        firstTouch,
        lastTouch,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      uid?: string;
      phone?: string;
      normalizedPhone?: string;
      preservedExistingUser?: boolean;
      isNewUser?: boolean;
      sessionToken?: string;
      customToken?: string;
      isAdmin?: boolean;
      isGuide?: boolean;
      code?: string;
      error?: string;
    };
    if (!res.ok || !body.ok || !body.sessionToken || !body.uid) {
      const err = new Error(body.error || 'Could not complete sign-in.') as Error & {
        code?: string;
      };
      err.code = body.code || `http_${res.status}`;
      throw err;
    }
    const preserved = Boolean(body.preservedExistingUser);
    return {
      ok: true,
      uid: body.uid,
      phone: body.phone || body.normalizedPhone || '',
      normalizedPhone: body.normalizedPhone || body.phone || '',
      preservedExistingUser: preserved,
      isNewUser: typeof body.isNewUser === 'boolean' ? body.isNewUser : !preserved,
      sessionToken: body.sessionToken,
      ...(body.customToken ? {customToken: body.customToken} : {}),
      isAdmin: Boolean(body.isAdmin),
      isGuide: Boolean(body.isGuide),
    };
  },

  reportClientError: (payload: {
    route: string;
    message: string;
    code?: string;
    context?: Record<string, unknown>;
  }) =>
    fetch('/api/errors/report', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        source: 'client',
        route: payload.route,
        message: payload.message,
        ...(payload.code ? {code: payload.code} : {}),
        ...(payload.context ? {context: payload.context} : {}),
      }),
    }).catch(() => {}),

  fixedCodeLogin: async (
    phone: string,
    code: string,
    visitorKey?: string | null
  ): Promise<{
    ok: true;
    customToken?: string;
    sessionToken?: string;
    sessionMode?: 'firebase_custom_token' | 'beta_token';
    uid: string;
    normalizedPhone: string;
    isNewUser?: boolean;
    isAdmin: boolean;
    isGuide: boolean;
    testingOpenReport: boolean;
  }> => {
    const {firstTouch, lastTouch} = getFirstAndLastTouchAttribution();
    const res = await fetch('/api/auth/fixed-code-login', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        phone,
        code,
        ...(visitorKey ? {visitorKey} : {}),
        firstTouch,
        lastTouch,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      code?: string;
      customToken?: string;
      sessionToken?: string;
      sessionMode?: 'firebase_custom_token' | 'beta_token';
      uid?: string;
      normalizedPhone?: string;
      isNewUser?: boolean;
      isAdmin?: boolean;
      isGuide?: boolean;
      testingOpenReport?: boolean;
    };
    if (!res.ok || !body.ok || (!body.customToken && !body.sessionToken)) {
      const err = new Error(body.error || `Sign-in failed (${res.status})`) as Error & {
        code?: string;
      };
      err.code = body.code || `http_${res.status}`;
      throw err;
    }
    return body as {
      ok: true;
      customToken?: string;
      sessionToken?: string;
      sessionMode?: 'firebase_custom_token' | 'beta_token';
      uid: string;
      normalizedPhone: string;
      isNewUser?: boolean;
      isAdmin: boolean;
      isGuide: boolean;
      testingOpenReport: boolean;
    };
  },

  getSurveyEligibility: (idToken: string, signupAt?: string | null) =>
    fetchJson<SurveyEligibilityResponse>(
      `/api/surveys/eligibility${qs({signupAt: signupAt || undefined})}`,
      {
        headers: {Authorization: `Bearer ${idToken}`},
      }
    ),

  snoozeExitSurvey: (idToken: string) =>
    fetchJson<{ok: boolean; snoozedAt: string; snoozedUntil: string}>('/api/surveys/snooze', {
      method: 'POST',
      headers: {Authorization: `Bearer ${idToken}`},
    }),

  submitExitSurvey: (
    payload: {
      nps: number;
      decisionUsefulness?: number;
      comment?: string;
      mostAccurate?: string;
      whatFeltOff?: string;
      whatsMissing?: string;
      triggerReason?: 'day_3' | 'five_asks' | 'manual';
    },
    idToken: string
  ) =>
    fetchJson<{ok: boolean; survey: ExitSurveyRecord}>('/api/surveys', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  trackFunnelEvent: (
    event:
      | 'page_visit'
      | 'link_opened'
      | 'first_reading_shown'
      | 'report_viewed'
      | 'otp_sent'
      | 'otp_verified'
      | 'paywall_view'
      | 'checkout_started'
      | 'payment_succeeded'
      | 'payment_failed'
      | 'ask_submitted'
      | 'ask_failed'
      | 'hero_view'
      | 'hero_input_focus'
      | 'chip_tap'
      | 'hero_submit'
      | 'birth_details_done'
      | 'first_answer_shown'
      | 'call_whatsapp_handoff_click'
      | 'booking_view'
      | 'details_done'
      | 'checkout_open'
      | 'payment_success'
      | 'pre_booking_whatsapp'
      | 'post_booking_whatsapp',
    visitorKey: string,
    idToken?: string | null,
    timeToFirstReadingMs?: number | null
  ) => {
    const {
      landingPath,
      referrerDomain,
      fbclid,
      gclid,
      utmSource,
      utmMedium,
      utmCampaign,
      utmContent,
      utmTerm,
      inAppBrowser,
    } = getLandingAttribution();
    const deviceType = detectClientDeviceType();
    return fetchJson<{ok: boolean}>('/api/analytics/event', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? {Authorization: `Bearer ${idToken}`} : {}),
      },
      body: JSON.stringify({
        event,
        visitorKey,
        landingPath,
        referrerDomain,
        ...(deviceType !== 'unknown' ? {deviceType} : {}),
        ...(fbclid ? {fbclid} : {}),
        ...(gclid ? {gclid} : {}),
        ...(utmSource ? {utmSource} : {}),
        ...(utmMedium ? {utmMedium} : {}),
        ...(utmCampaign ? {utmCampaign} : {}),
        ...(utmContent ? {utmContent} : {}),
        ...(utmTerm ? {utmTerm} : {}),
        ...(inAppBrowser ? {inAppBrowser} : {}),
        ...(typeof timeToFirstReadingMs === 'number' ? {timeToFirstReadingMs} : {}),
      }),
    });
  },

  trackErrorEvent: (
    payload: {
      event: 'onboarding_save_failed' | 'client_error';
      errorCode: string;
      screen?: string;
      httpStatus?: number;
      visitorKey?: string;
    },
    idToken?: string | null
  ) => {
    const {landingPath, referrerDomain} = getLandingAttribution();
    return fetchJson<{ok: boolean; id?: string}>('/api/analytics/event', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? {Authorization: `Bearer ${idToken}`} : {}),
      },
      body: JSON.stringify({
        event: payload.event,
        errorCode: payload.errorCode,
        screen: payload.screen,
        httpStatus: payload.httpStatus,
        visitorKey: payload.visitorKey || 'client',
        landingPath,
        referrerDomain,
      }),
    });
  },

  consoleGetInsights: (filters: TestingInsightsFilters, idToken?: string | null) =>
    fetchJson<TestingInsightsResponse>(
      `/api/console/insights${qs({
        pillar: filters.pillar,
        level: filters.level,
        cohort: filters.cohort,
        situation: filters.situation,
        ageBand: filters.ageBand,
        language: filters.language,
        birthTimeConfidence: filters.birthTimeConfidence,
        risingSign: filters.risingSign,
        currentLifePeriod: filters.currentLifePeriod,
      })}`,
      {
        headers: idToken ? {Authorization: `Bearer ${idToken}`} : undefined,
      }
    ),

  consoleListInsightReports: (idToken?: string | null) =>
    fetchJson<{reports: InsightSummaryReportRecord[]}>('/api/console/insights/reports', {
      headers: idToken ? {Authorization: `Bearer ${idToken}`} : undefined,
    }),

  consoleSummariseInsights: (filters: TestingInsightsFilters, idToken?: string | null) =>
    fetchJson<{ok: boolean; report: InsightSummaryReportRecord}>('/api/console/insights/summarise', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? {Authorization: `Bearer ${idToken}`} : {}),
      },
      body: JSON.stringify(filters),
    }),

  consoleDownloadTestingReport: async (
    filters: TestingInsightsFilters,
    format: 'csv' | 'json',
    idToken?: string | null
  ): Promise<void> => {
    const res = await fetch(
      `/api/console/insights/export${qs({
        format,
        pillar: filters.pillar,
        level: filters.level,
        cohort: filters.cohort,
        situation: filters.situation,
        ageBand: filters.ageBand,
        language: filters.language,
        birthTimeConfidence: filters.birthTimeConfidence,
        risingSign: filters.risingSign,
        currentLifePeriod: filters.currentLifePeriod,
      })}`,
      {
        headers: idToken ? {Authorization: `Bearer ${idToken}`} : undefined,
      }
    );
    if (!res.ok) {
      let message = `Report export failed (${res.status})`;
      try {
        const body = (await res.json()) as {error?: string};
        if (body.error) message = body.error;
      } catch {
        // ignore JSON parse error
      }
      throw new Error(message);
    }
    const blob = await res.blob();
    const disposition = res.headers.get('Content-Disposition') ?? '';
    const match = disposition.match(/filename="([^"]+)"/);
    const filename = match?.[1] || `divyantar-testing-report.${format}`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  consoleDownloadCsv: async (kind: CsvExportKind, idToken?: string | null): Promise<void> => {
    const res = await fetch(`/api/console/export/${encodeURIComponent(kind)}`, {
      headers: idToken ? {Authorization: `Bearer ${idToken}`} : undefined,
    });
    if (!res.ok) {
      let message = `CSV export failed (${res.status})`;
      try {
        const body = (await res.json()) as {error?: string};
        if (body.error) message = body.error;
      } catch {
        // ignore JSON parse error
      }
      throw new Error(message);
    }
    const blob = await res.blob();
    const disposition = res.headers.get('Content-Disposition') ?? '';
    const match = disposition.match(/filename="([^"]+)"/);
    const filename = match?.[1] || `divyantar-${kind}.csv`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  // ---- Apni Disha (Pillars, Focus, Timing Windows, Check-ins, Gamification, Track Record) ----
  getCompassState: (idToken: string, language?: LanguageCode) =>
    fetchJson<CompassStateResponse>(`/api/disha/state${qs({language})}`, {
      headers: {Authorization: `Bearer ${idToken}`},
    }),

  savePillarRatings: (
    payload: {
      ratings: PillarRatingsMap;
      unsettledNote?: string;
      primaryFocus?: PillarKey;
      secondaryFocus?: PillarKey | null;
      source?: PillarRatingRecord['source'];
    },
    idToken: string
  ) =>
    fetchJson<{
      ok: boolean;
      record?: PillarRatingRecord;
      personalContext?: PersonalContextRecord;
      persistedToFirestore?: boolean;
      safetyIntercepted?: boolean;
      safetyResponse?: SafetyResponseUi;
    }>('/api/disha/ratings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  switchCompassFocus: (
    payload: {
      toPillar: PillarKey;
      secondaryPillar?: PillarKey | null;
      reason?: string;
      contextAnswers?: number[];
      intakeAnswers?: Record<string, string>;
      chartInput?: ChartInput;
      note?: string;
      userName?: string;
      language?: LanguageCode;
      generatePlan?: boolean;
    },
    idToken: string
  ) =>
    fetchJson<{
      ok: boolean;
      focusChange: FocusChangeRecord;
      personalContext: PersonalContextRecord;
      pack: ClarityPackRecord | null;
      packError?: string;
      pastPlans: PastFocusPlanSummary[];
      dishaProgress?: DishaProgressState;
    }>('/api/disha/focus', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  getDishaPlan: (idToken: string, language?: LanguageCode) =>
    fetchJson<DishaPlanBundleResponse>(`/api/disha/plan${qs({language})}`, {
      headers: {Authorization: `Bearer ${idToken}`},
    }),

  toggleDishaPlanAction: (
    weekId: string,
    actionId: string,
    completed: boolean | undefined,
    idToken: string
  ) =>
    fetchJson<{
      ok: boolean;
      week: DishaPlanWeekRecord;
      completed: boolean;
      pointsAwarded: number;
    }>(
      `/api/disha/plan/weeks/${encodeURIComponent(weekId)}/actions/${encodeURIComponent(actionId)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(completed === undefined ? {} : {completed}),
      }
    ),

  createSecondaryMiniPlan: (secondaryPillar: PillarKey, idToken: string) =>
    fetchJson<{
      ok: boolean;
      plan: DishaPlanRecord;
      weeks: DishaPlanWeekRecord[];
      created: boolean;
    }>('/api/disha/plan/secondary', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({secondaryPillar}),
    }),

  saveWeeklyCheckIn: (
    payload: {
      energy: number;
      focusAreaRating?: number;
      whatMovedChips?: string[];
      trackRecordResolutions?: Array<{
        windowId: string;
        outcome: TrackRecordOutcome;
        note?: string;
        pillar?: PillarKey;
        windowTitle?: string;
        windowDateRange?: string;
      }>;
      sleep?: number;
      stress?: number;
      mood?: number;
      pillarRatings?: PillarRatingsMap;
      note?: string;
    },
    idToken: string
  ) =>
    fetchJson<{
      ok: boolean;
      record: WeeklyCheckInRecord;
      personalContext: PersonalContextRecord;
      dishaProgress?: DishaProgressState;
      trackRecord?: TrackRecordSummary;
      recap?: WeeklyCheckInRecapRecord;
      adaptedNextWeek?: DishaPlanWeekRecord | null;
      adaptation?: {mode: 'none' | 'lightened' | 'stretched'; summary: string | null};
      persistedToFirestore: boolean;
    }>('/api/disha/checkin', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  completeWindowAction: (
    payload: {
      windowId: string;
      pillar: PillarKey;
      title: string;
    },
    idToken: string
  ) =>
    fetchJson<{
      ok: boolean;
      alreadyCompleted: boolean;
      pointsAwarded: number;
      dishaProgress: DishaProgressState;
    }>('/api/disha/window-action', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  submitTrackRecord: (
    payload: {
      windowId: string;
      pillar: PillarKey;
      windowLabel: string;
      suggestionSummary: string;
      outcome: TrackRecordOutcome;
      note?: string;
    },
    idToken: string
  ) =>
    fetchJson<{
      ok: boolean;
      entry: TimingTrackRecordEntry;
      trackRecord: TrackRecordSummary;
      dishaProgress: DishaProgressState;
      persistedToFirestore: boolean;
    }>('/api/disha/track-record', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  useStreakSkip: (idToken: string) =>
    fetchJson<{
      ok: boolean;
      used: boolean;
      reason?: string;
      dishaProgress: DishaProgressState;
    }>('/api/disha/streak-skip', {
      method: 'POST',
      headers: {Authorization: `Bearer ${idToken}`},
    }),

  getDishaRecap: (idToken: string) =>
    fetchJson<{recap: DishaWeeklyRecap}>('/api/disha/recap', {
      headers: {Authorization: `Bearer ${idToken}`},
    }),

  getYourSeason: (
    idToken: string,
    params?: {
      birthDate?: string;
      birthTime?: string | null;
      timeConfidence?: 'exact' | 'approximate' | 'unknown';
      lat?: number;
      lng?: number;
      birthPlaceLabel?: string;
      language?: LanguageCode;
    }
  ) =>
    fetchJson<YourSeasonResponse>(
      `/api/disha/season${qs({
        birthDate: params?.birthDate,
        birthTime: params?.birthTime ?? undefined,
        timeConfidence: params?.timeConfidence,
        lat: params?.lat,
        lng: params?.lng,
        birthPlaceLabel: params?.birthPlaceLabel,
        language: params?.language,
      })}`,
      {
        headers: {Authorization: `Bearer ${idToken}`},
      }
    ),

  getPersonalContext: (idToken: string) =>
    fetchJson<{personalContext: PersonalContextRecord}>('/api/disha/personal-context', {
      headers: {Authorization: `Bearer ${idToken}`},
    }),

  editPersonalContextItem: (key: PersonalContextItemKey, value: string, idToken: string) =>
    fetchJson<{ok: boolean; personalContext: PersonalContextRecord}>(
      '/api/disha/personal-context',
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({key, value}),
      }
    ),

  deletePersonalContextItem: (key: PersonalContextItemKey, idToken: string) =>
    fetchJson<{ok: boolean; personalContext: PersonalContextRecord}>(
      `/api/disha/personal-context/${encodeURIComponent(key)}`,
      {
        method: 'DELETE',
        headers: {Authorization: `Bearer ${idToken}`},
      }
    ),

  downloadMyDataJson: async (idToken: string): Promise<void> => {
    const res = await fetch('/api/disha/export', {
      headers: {Authorization: `Bearer ${idToken}`},
    });
    if (!res.ok) {
      throw new Error(`Export failed (${res.status})`);
    }
    const blob = await res.blob();
    const disposition = res.headers.get('Content-Disposition') ?? '';
    const match = disposition.match(/filename="([^"]+)"/);
    const filename = match?.[1] || 'divyantar-my-data.json';
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  getPricingConfig: (idToken?: string | null, cohort?: string) =>
    fetchJson<PricingConfigResponse>(`/api/pricing/config${qs({cohort})}`, {
      headers: idToken ? {Authorization: `Bearer ${idToken}`} : undefined,
    }),

  logPricingEvent: (
    payload: {
      event: PricingEventType;
      placement: PricingPlacementKey;
      planKey: PricingPlanKey;
      priceVariant?: string;
      priceInr?: number;
      cohort?: string;
      pillar?: PillarKey | null;
      timeToDecisionMs?: number | null;
    },
    idToken?: string | null
  ) =>
    fetchJson<{ok: boolean}>('/api/pricing/event', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? {Authorization: `Bearer ${idToken}`} : {}),
      },
      body: JSON.stringify(payload),
    }),

  unlockPricingPlan: (
    payload: {
      placement: PricingPlacementKey;
      planKey: PricingPlanKey;
      priceVariant?: string;
      priceInr?: number;
      cohort?: string;
      pillar?: PillarKey | null;
      timeToDecisionMs?: number | null;
    },
    idToken: string
  ) =>
    fetchJson<{
      ok: boolean;
      simulated: true;
      badge: string;
      unlock: SimulatedPlanUnlock;
      unlockedPlans: Partial<Record<PricingPlanKey, SimulatedPlanUnlock>>;
    }>('/api/pricing/unlock', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  saveHomePreferences: (
    payload: {
      activeHomeTab?: PillarKey;
      coachMarkDismissed?: boolean;
      recordVisit?: boolean;
    },
    idToken: string
  ) =>
    fetchJson<{
      ok: boolean;
      activeHomeTab: PillarKey;
      coachMarkDismissed: boolean;
      lastVisitAt: string | null;
      previousVisitAt: string | null;
      tabVisits: Partial<Record<PillarKey, number>>;
      persistedToFirestore: boolean;
    }>('/api/onboarding/home-preferences', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  saveMultiIntake: (
    payload: {
      incomeSources?: string[];
      dependents?: string[];
      biggestWorries?: string[];
      contextMultiAnswers?: Partial<Record<SituationKey, number[][]>>;
    },
    idToken: string
  ) =>
    fetchJson<{
      ok: boolean;
      incomeSources: string[];
      dependents: string[];
      biggestWorries: string[];
      personalContext: PersonalContextRecord | null;
      persistedToFirestore: boolean;
    }>('/api/onboarding/multi-intake', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  getSuggestedQuestions: (area: PillarKey, language: LanguageCode, idToken: string) =>
    fetchJson<SuggestedQuestionsResponse>(
      `/api/ask/suggested${qs({area, lang: language})}`,
      {
        headers: {Authorization: `Bearer ${idToken}`},
      }
    ),

  getTodayMoments: (idToken: string, dateIst?: string) =>
    fetchJson<{ok: boolean; dateIst: string; moments: TodayMomentRecord[]}>(
      `/api/moments/today${qs({dateIst})}`,
      {
        headers: {Authorization: `Bearer ${idToken}`},
      }
    ),

  createTodayMoment: (
    payload: {
      eventType: TodayMomentEventType;
      customText?: string;
      eventTime?: string | null;
      area?: PillarKey;
      language?: LanguageCode;
      chartInput?: ChartInput;
    },
    idToken: string
  ) =>
    fetchJson<{
      ok: boolean;
      moment?: TodayMomentRecord;
      persistedToFirestore?: boolean;
      safetyIntercepted?: boolean;
      safetyResponse?: SafetyResponseUi;
    }>('/api/moments', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  saveMomentOutcome: (
    momentId: string,
    payload: {outcome: MomentOutcome; note?: string},
    idToken: string
  ) =>
    fetchJson<{ok: boolean; moment: TodayMomentRecord}>(
      `/api/moments/${encodeURIComponent(momentId)}/outcome`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(payload),
      }
    ),

  // ---- Product v2: Rooms Bundle, Brain Dump, Open Loops, Money & Career Rooms, Report Preview ----
  getRoomsBundle: (area: PillarKey, language: LanguageCode, idToken: string) =>
    fetchJson<RoomsBundleResponse>(
      `/api/rooms/bundle${qs({area, language})}`,
      {
        headers: {Authorization: `Bearer ${idToken}`},
      }
    ),

  submitBrainDump: (
    payload: {rawText: string; area: PillarKey; language: LanguageCode},
    idToken: string
  ) =>
    fetchJson<
      BrainDumpSortResponse & {
        ok?: boolean;
        safetyIntercepted?: boolean;
        safetyResponse?: SafetyResponseUi;
      }
    >('/api/rooms/brain-dump', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  updateOpenLoop: (
    loopId: string,
    payload: {
      action: 'settle' | 'halve_redate' | 'toggle_alert' | 'park' | 'set_due_date';
      whatHelped?: string;
      alertEnabled?: boolean;
      dueDate?: string | null;
    },
    idToken: string
  ) =>
    fetchJson<{
      ok: boolean;
      loop: OpenLoopRecord;
      openLoops: OpenLoopRecord[];
      sundayReview: SundayReviewSummary;
      safetyIntercepted?: boolean;
      safetyResponse?: SafetyResponseUi;
    }>(`/api/rooms/open-loops/${encodeURIComponent(loopId)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  acceptTodayMove: (
    payload: {area: PillarKey; text: string; linkedLoopId?: string | null},
    idToken: string
  ) =>
    fetchJson<{ok: boolean; move: DailyMoveRecord}>('/api/rooms/daily-move', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  rateDailyMoveOutcome: (
    moveId: string,
    outcome: 'done' | 'partly' | 'not_yet',
    idToken: string
  ) =>
    fetchJson<{ok: boolean; move: DailyMoveRecord}>(
      `/api/rooms/daily-move/${encodeURIComponent(moveId)}/outcome`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({outcome}),
      }
    ),

  saveCashRunway: (
    payload: {savingsInr: number; monthlySpendInr: number},
    idToken: string
  ) =>
    fetchJson<{ok: boolean; runway: CashRunwayRecord}>('/api/rooms/money/runway', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  checkMoneyDecision: (
    payload: MoneyDecisionInput & {language?: LanguageCode},
    idToken: string
  ) =>
    fetchJson<{
      ok: boolean;
      verdict?: MoneyDecisionVerdict;
      safetyIntercepted?: boolean;
      safetyResponse?: SafetyResponseUi;
    }>('/api/rooms/money/decision-check', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  saveDecisionToJournal: (
    payload: {
      area: PillarKey;
      decisionType: string;
      title: string;
      amountInr?: number | null;
      decideByDate: string;
      verdictChip: DecisionVerdictChip;
      inGoodWindow: boolean;
      saferVersion: string;
      timingLine: string;
      remindOnDate?: string | null;
      checkInAfterDays?: number;
    },
    idToken: string
  ) =>
    fetchJson<{
      ok: boolean;
      decision: SavedDecisionRecord;
      journal: DecisionJournalResponse;
    }>('/api/rooms/decisions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  checkInDecision: (
    decisionId: string,
    payload: {
      outcome: DecisionCheckInOutcome;
      feeling: DecisionFeelingOutcome;
      note?: string;
    },
    idToken: string
  ) =>
    fetchJson<{
      ok: boolean;
      decision: SavedDecisionRecord;
      journal: DecisionJournalResponse;
    }>(`/api/rooms/decisions/${encodeURIComponent(decisionId)}/checkin`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  rankCareerDates: (
    payload: {candidateDates: string[]; eventLabel?: string; language?: LanguageCode},
    idToken: string
  ) =>
    fetchJson<{
      ok: boolean;
      ranked: RankedCareerDate[];
      safetyIntercepted?: boolean;
      safetyResponse?: SafetyResponseUi;
    }>('/api/rooms/career/day-ranker', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  lockCareerDate: (
    payload: {title: string; dateIso: string; badge: CareerRankBadge; slotLabel: string},
    idToken: string
  ) =>
    fetchJson<{ok: boolean; lock: CareerLockedDateRecord}>('/api/rooms/career/lock-date', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  compareCareerOffers: (
    payload: {
      offers: OfferCompareRowInput[];
      regretTestAnswer: string;
      language?: LanguageCode;
    },
    idToken: string
  ) =>
    fetchJson<{
      ok: boolean;
      result?: OfferCompareResponse;
      safetyIntercepted?: boolean;
      safetyResponse?: SafetyResponseUi;
    }>('/api/rooms/career/offer-compare', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  addCareerPipelineItem: (
    payload: {company: string; roleTitle: string; stage?: CareerPipelineStage; notes?: string},
    idToken: string
  ) =>
    fetchJson<{
      ok: boolean;
      item?: CareerPipelineItem;
      safetyIntercepted?: boolean;
      safetyResponse?: SafetyResponseUi;
    }>('/api/rooms/career/pipeline', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  updateCareerPipelineStage: (
    itemId: string,
    stage: CareerPipelineStage,
    idToken: string
  ) =>
    fetchJson<{ok: boolean; item: CareerPipelineItem}>(
      `/api/rooms/career/pipeline/${encodeURIComponent(itemId)}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({stage}),
      }
    ),

  getReportPreview: (area: PillarKey, language: LanguageCode, idToken: string) =>
    fetchJson<ReportSamplePreviewResponse>(
      `/api/rooms/report-preview${qs({area, language})}`,
      {
        headers: {Authorization: `Bearer ${idToken}`},
      }
    ),

  logV2Measure: (
    payload: {eventType: V2MeasureEventType; area?: PillarKey | null; toolKey?: string | null},
    idToken: string
  ) =>
    fetchJson<{ok: boolean}>('/api/rooms/measure', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  consoleGetV2Measures: (idToken?: string | null) =>
    fetchJson<{summary: V2MeasuresAdminSummary}>('/api/console/v2-measures', {
      headers: idToken ? {Authorization: `Bearer ${idToken}`} : undefined,
    }),

  // ---- v2 Build B: Simulated Billing / Plans, Parivaar Family & Couple, and Reports ----
  getBillingCatalog: (idToken: string) =>
    fetchJson<import('../types/v2BuildB.ts').BillingCatalogResponse>('/api/billing/catalog', {
      headers: {Authorization: `Bearer ${idToken}`},
    }),

  purchaseBillingItem: (
    itemKey: import('../types/v2BuildB.ts').BillingItemKey,
    idToken: string
  ) =>
    fetchJson<import('../types/v2BuildB.ts').BillingPurchaseResponse>('/api/billing/purchase', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({itemKey}),
    }),

  createRazorpayOrder: (
    payload: {
      productId: import('../types/v2BuildB.ts').RazorpayLaunchProductId;
      personId?: string;
      partnerId?: string;
      callBookingDraft?: import('../types/ops.ts').CallBookingDraft;
    },
    idToken: string
  ) =>
    fetchJson<import('../types/v2BuildB.ts').RazorpayOrderCreateResponse>(
      '/api/billing/razorpay/order',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          ...payload,
          attribution: getLandingAttribution(),
        }),
      }
    ),

  verifyRazorpayPayment: (
    payload: {
      razorpay_order_id: string;
      razorpay_payment_id: string;
      razorpay_signature: string;
    },
    idToken: string
  ) =>
    fetchJson<{
      ok: true;
      alreadyGranted: boolean;
      message: string;
      metaEventId?: string;
      state: import('../types/v2BuildB.ts').UserBillingState;
      purchase: import('../types/v2BuildB.ts').ClientPurchaseSummary;
      callRequest?: CallRequestRecord | null;
    }>('/api/billing/razorpay/verify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  listBillingPurchases: (idToken: string) =>
    fetchJson<{purchases: import('../types/v2BuildB.ts').ClientPurchaseSummary[]}>(
      '/api/billing/purchases',
      {
        headers: {Authorization: `Bearer ${idToken}`},
      }
    ),

  getBillingPurchase: (purchaseId: string, idToken: string) =>
    fetchJson<{purchase: import('../types/v2BuildB.ts').ClientPurchaseSummary}>(
      `/api/billing/purchases/${encodeURIComponent(purchaseId)}`,
      {
        headers: {Authorization: `Bearer ${idToken}`},
      }
    ),

  getCurrentSubscription: (idToken: string) =>
    fetchJson<{
      subscription: import('../types/v2BuildB.ts').ClientSubscriptionSummary | null;
      state: import('../types/v2BuildB.ts').UserBillingState;
    }>('/api/billing/subscription', {
      headers: {Authorization: `Bearer ${idToken}`},
    }),

  createRazorpaySubscription: (
    payload: {
      planKey: import('../types/v2BuildB.ts').RazorpaySubscriptionPlanKey;
      extraMembers?: number;
    },
    idToken: string
  ) =>
    fetchJson<import('../types/v2BuildB.ts').RazorpaySubscriptionCreateResponse>(
      '/api/billing/razorpay/subscription',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          ...payload,
          attribution: getLandingAttribution(),
        }),
      }
    ),

  verifyRazorpaySubscription: (
    payload: {
      razorpay_subscription_id: string;
      razorpay_payment_id: string;
      razorpay_signature: string;
    },
    idToken: string
  ) =>
    fetchJson<{
      ok: true;
      alreadyGranted: boolean;
      message: string;
      metaEventId?: string;
      metaPurchaseEventId?: string;
      isFirstCharge?: boolean;
      subscription: import('../types/v2BuildB.ts').ClientSubscriptionSummary;
      state: import('../types/v2BuildB.ts').UserBillingState;
    }>('/api/billing/razorpay/subscription/verify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  cancelRazorpaySubscription: (
    payload: {subscriptionDocId?: string},
    idToken: string
  ) =>
    fetchJson<{
      ok: true;
      message: string;
      subscription: import('../types/v2BuildB.ts').ClientSubscriptionSummary;
      state: import('../types/v2BuildB.ts').UserBillingState;
    }>('/api/billing/razorpay/subscription/cancel', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  updateFamilySubscriptionAddon: (
    payload: {extraMembers: number},
    idToken: string
  ) =>
    fetchJson<{
      ok: true;
      message: string;
      subscription: import('../types/v2BuildB.ts').ClientSubscriptionSummary;
      state: import('../types/v2BuildB.ts').UserBillingState;
    }>('/api/billing/razorpay/subscription/addon', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  getFamilyOverview: (
    params: {area?: PillarKey; language?: LanguageCode},
    idToken: string
  ) =>
    fetchJson<import('../types/v2BuildB.ts').FamilyOverviewResponse>(
      `/api/family/overview${qs({area: params.area, language: params.language})}`,
      {
        headers: {Authorization: `Bearer ${idToken}`},
      }
    ),

  addFamilyMember: (
    payload: import('../types/v2BuildB.ts').AddFamilyMemberInput,
    idToken: string
  ) =>
    fetchJson<{
      ok: boolean;
      member?: import('../types/v2BuildB.ts').FamilyMemberRecord;
      overview?: import('../types/v2BuildB.ts').FamilyOverviewResponse;
      error?: string;
      code?: string;
    }>('/api/family/members', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  updateFamilyMember: (
    memberId: string,
    patch: Partial<import('../types/v2BuildB.ts').AddFamilyMemberInput>,
    idToken: string
  ) =>
    fetchJson<{ok: boolean; member: import('../types/v2BuildB.ts').FamilyMemberRecord}>(
      `/api/family/members/${encodeURIComponent(memberId)}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(patch),
      }
    ),

  removeFamilyMember: (memberId: string, idToken: string) =>
    fetchJson<{ok: boolean; cooldownUntil: string}>(
      `/api/family/members/${encodeURIComponent(memberId)}`,
      {
        method: 'DELETE',
        headers: {Authorization: `Bearer ${idToken}`},
      }
    ),

  getCoupleView: (memberId: string, language: LanguageCode, idToken: string) =>
    fetchJson<import('../types/v2BuildB.ts').CoupleViewResponse>(
      `/api/family/couple/${encodeURIComponent(memberId)}${qs({language})}`,
      {
        headers: {Authorization: `Bearer ${idToken}`},
      }
    ),

  getDailyReport: (
    params: {profileId?: string; language?: LanguageCode},
    idToken: string
  ) =>
    fetchJson<import('../types/v2BuildB.ts').DailyReportPayload>(
      `/api/reports/daily${qs({profileId: params.profileId, language: params.language})}`,
      {
        headers: {Authorization: `Bearer ${idToken}`},
      }
    ),

  saveDailyReportCheckIn: (
    payload: {dateIst?: string; value: 'matched' | 'not_really'},
    idToken: string
  ) =>
    fetchJson<{
      ok: boolean;
      dateIst: string;
      value: 'matched' | 'not_really';
      updatedAt: string;
    }>('/api/reports/daily/checkin', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    }),

  getMonthlyReport: (
    params: {profileId?: string; monthOffset?: 0 | 1; language?: LanguageCode},
    idToken: string
  ) =>
    fetchJson<import('../types/v2BuildB.ts').MonthlyReportPayload>(
      `/api/reports/monthly${qs({
        profileId: params.profileId,
        monthOffset: params.monthOffset,
        language: params.language,
      })}`,
      {
        headers: {Authorization: `Bearer ${idToken}`},
      }
    ),

  getYearlyReport: (
    params: {profileId?: string; year?: number; language?: LanguageCode},
    idToken: string
  ) =>
    fetchJson<import('../types/v2BuildB.ts').YearlyReportPayload>(
      `/api/reports/yearly${qs({
        profileId: params.profileId,
        year: params.year,
        language: params.language,
      })}`,
      {
        headers: {Authorization: `Bearer ${idToken}`},
      }
    ),

  getDishaProfileTimeline: (
    params: {profileId?: string; area?: PillarKey; language?: LanguageCode},
    idToken: string
  ) =>
    fetchJson<import('../types/v2BuildB.ts').DishaProfileTimelineResponse>(
      `/api/reports/disha${qs({
        profileId: params.profileId,
        area: params.area,
        language: params.language,
      })}`,
      {
        headers: {Authorization: `Bearer ${idToken}`},
      }
    ),

  getReportReminders: (idToken: string) =>
    fetchJson<import('../types/v2BuildB.ts').ReportRemindersState>('/api/reports/reminders', {
      headers: {Authorization: `Bearer ${idToken}`},
    }),

  saveReportReminders: (
    patch: Partial<import('../types/v2BuildB.ts').ReportRemindersState>,
    idToken: string
  ) =>
    fetchJson<import('../types/v2BuildB.ts').ReportRemindersState>('/api/reports/reminders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(patch),
    }),

  getHomeSteps: (idToken: string) =>
    fetchJson<{progress: import('../types/v2BuildB.ts').HomeStepProgressRecord}>(
      '/api/reports/steps',
      {
        headers: {Authorization: `Bearer ${idToken}`},
      }
    ),

  toggleHomeStep: (
    payload: {askId: string; stepIndex: number; done: boolean; labels?: string[]},
    idToken: string
  ) =>
    fetchJson<{ok: boolean; progress: import('../types/v2BuildB.ts').HomeStepProgressRecord}>(
      '/api/reports/steps',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(payload),
      }
    ),
};
