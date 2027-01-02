import React, {createContext, useCallback, useContext, useEffect, useRef, useState} from 'react';
import {onAuthStateChanged, signOut} from 'firebase/auth';
import {doc, serverTimestamp, setDoc, updateDoc} from 'firebase/firestore';
import {trackAnalyticsEvent} from '../lib/analytics';
import {
  ApiRequestError,
  FRIENDLY_ASK_ERROR_MESSAGE,
  api,
  sanitizeUserFacingError,
} from '../lib/api';
import {BILLING_CATALOG_ITEMS} from '../lib/pricingCatalog';
import {
  buildBetaAuthUser,
  clearStoredBetaSession,
  getActiveAuthUser,
  getStoredBetaSession,
  isPhoneExchangeInProgress,
  subscribeBetaSession,
  subscribePhoneExchangeComplete,
  type ActiveAuthUser,
} from '../lib/betaSession';
import {auth, db, ensureAuthPersistence} from '../lib/firebase';
import {
  clearFunnelDraft,
  getOrCreateVisitorKey,
  isFunnelBirthDraftReady,
  readFunnelDraft,
  readLanguageFromUrlSearch,
  resolveInitialFunnelQuestion,
  saveFunnelDraft,
} from '../lib/funnelDraft';
import {
  isProfileComplete,
  mergeAuthoritativeProfiles,
  shouldResyncClientProfileToServer,
} from '../lib/profileMerge';
import {
  readStoredSelectedProfileId,
  writeStoredSelectedProfileId,
} from '../lib/homeProfileHelpers';
import {
  deleteAllUserData,
  fetchUserProfile,
  mirrorFocusSwitchToClientFirestore,
  mirrorHomePrefsToClientFirestore,
  mirrorProfileToClientFirestore,
  seedCitiesCollectionIfAdmin,
} from '../lib/userProfileService';
import {getUiStrings, normalizeLanguageCode} from '../lib/i18n';
import {
  formatBirthPlaceDisplay,
  validateProfileFields,
  type ProfileValidationInput,
} from '../lib/validation';
import {
  dismissPushPrompt,
  enableDailyNotePush,
  getDailyNoteOpenCount,
  getNotificationPermission,
  incrementDailyNoteOpenCount,
  isPushPromptDismissed,
} from '../lib/pushNotifications';
import {
  DEFAULT_PILLAR_RATINGS,
  isPillarKeyClient,
  mapPillarToLegacySituationClient,
  mapSituationToPillarClient,
} from '../lib/pillars';
import type {
  CompassStateResponse,
  DishaPlanBundleResponse,
  InAppReminderBanner,
  NotificationPreferences,
  PersonalContextItemKey,
  PersonalContextRecord,
  PillarKey,
  PillarRatingRecord,
  PillarRatingsMap,
  TrackRecordOutcome,
  WeeklyCheckInRecapRecord,
  YourSeasonResponse,
} from '../types/compass';
import type {ChartInput} from '../types/chart';
import type {
  AskBankChipClient,
  AskRecord,
  AskState,
  AskStateResponse,
  BirthPlace,
  CallBirthDetails,
  CallLanguage,
  CallRequestRecord,
  CallTimeWindow,
  ChartResult,
  ClarityPackRecord,
  ClarityProductKey,
  DailyStatusResponse,
  EntitlementRecord,
  FirstReadingResponse,
  FirestoreUserProfile,
  FreeSummaryRecord,
  HelpIntentKey,
  LanguageCode,
  MomentOutcome,
  MoodLabel,
  OnboardingApiResponse,
  OverlayId,
  PayItemKey,
  PaymentState,
  PushConfigResponse,
  RangeKey,
  ReportFeedbackRating,
  ReportFeedbackRecord,
  ReportFeedbackSection,
  ReportKey,
  ScreenId,
  SituationKey,
  SuggestedQuestionsResponse,
  TabId,
  TimeConfidence,
  TodayMomentEventType,
  TodayMomentRecord,
  TodayNoteState,
  AddFamilyMemberInput,
  BillingCatalogResponse,
  BillingItemKey,
  FamilyOverviewResponse,
  HomeStepProgressRecord,
} from '../types/divtara';
import {
  connectGoogleCalendar,
  disconnectGoogleCalendar,
  getCachedCalendarEvents,
  isGoogleCalendarConnected,
  type CalendarEventPrefill,
} from '../lib/calendarConnect';
import type {
  PricingConfigResponse,
  PricingPlacementKey,
  PricingPlanConfig,
  PricingPlanKey,
} from '../types/pricing';
import type {SafetyResponseUi} from '../types/dailyAsk';
import type {
  BrainDumpSortResponse,
  CareerLockedDateRecord,
  CareerPipelineItem,
  CareerPipelineStage,
  CareerRankBadge,
  CashRunwayRecord,
  DecisionCheckInOutcome,
  DecisionFeelingOutcome,
  DecisionVerdictChip,
  MoneyDecisionInput,
  MoneyDecisionVerdict,
  OfferCompareResponse,
  OfferCompareRowInput,
  OpenLoopRecord,
  RankedCareerDate,
  ReportSamplePreviewResponse,
  RoomsBundleResponse,
  V2MeasureEventType,
} from '../types/rooms';
import {
  clearAllClientStorageAndCaches,
  isStaleOrDeletedAccountData,
  markAccountDeletedInClient,
  setActiveRuntimeUid,
} from '../lib/clientStorageReset';
import {getIstGreeting} from '../lib/istTime';

// Zero pre-selected intake defaults: -1 means "Not set" until the user taps a choice
const DEFAULT_CONTEXT: Record<SituationKey, number[]> = {
  career: [-1, -1, -1],
  love: [-1, -1, -1],
  money: [-1, -1, -1],
  family: [-1, -1, -1],
  decision: [-1, -1, -1],
  stuck: [-1, -1, -1],
};

const SLOTS = [
  'Today · 7:30 PM',
  'Tomorrow · 8:00 AM',
  'Sat · 11:00 AM',
  'Sun · 6:00 PM',
];

const VALID_SITUATIONS: readonly SituationKey[] = [
  'career',
  'love',
  'money',
  'family',
  'decision',
  'stuck',
];

function normalizeSituationKey(value: unknown, fallback: SituationKey = 'career'): SituationKey {
  if (typeof value === 'string' && (VALID_SITUATIONS as readonly string[]).includes(value)) {
    return value as SituationKey;
  }
  return (VALID_SITUATIONS as readonly string[]).includes(fallback) ? fallback : 'career';
}

function cloneDefaultContext(): Record<SituationKey, number[]> {
  return {
    career: DEFAULT_CONTEXT.career.slice(),
    love: DEFAULT_CONTEXT.love.slice(),
    money: DEFAULT_CONTEXT.money.slice(),
    family: DEFAULT_CONTEXT.family.slice(),
    decision: DEFAULT_CONTEXT.decision.slice(),
    stuck: DEFAULT_CONTEXT.stuck.slice(),
  };
}

export interface AppState {
  authReady: boolean;
  uid: string | null;
  phone: string | null;
  hasConsent: boolean;
  consentAcceptedAt: string | null;
  onboardingCompleted: boolean;
  screen: ScreenId;
  tab: TabId;
  overlay: OverlayId;
  name: string;
  dob: string;
  tob: string;
  timeConfidence: TimeConfidence;
  pob: string;
  birthPlace: BirthPlace | null;
  sit: SituationKey;
  primaryFocus: PillarKey;
  secondaryFocus: PillarKey | null;
  pillarRatings: PillarRatingsMap;
  unsettledNote: string;
  intakeByPillar: Partial<Record<PillarKey, Record<string, string>>>;
  ctx: Record<SituationKey, number[]>;
  note: string;
  gender: 'female' | 'male' | 'non_binary' | 'prefer_not_to_say' | '';
  relationshipStatus: 'single' | 'dating' | 'married' | 'divorced' | 'prefer_not_to_say' | '';
  occupation: string;
  currentCity: string;
  email: string;
  dailyReportTime: string;
  birthCorrectionsThisMonth: number;
  birthCorrectionMonthKey: string | null;
  intakeAnswers: Record<string, string>;
  language: LanguageCode;
  paid: boolean;
  booked: boolean;
  callDone: boolean;
  member: boolean;
  owned: Partial<Record<ReportKey, boolean>>;
  sessionBooked: boolean;
  steps: [boolean, boolean, boolean];
  fit: 'yes' | 'no' | 'sent' | null;
  slot: number;
  pay: PaymentState | null;
  practice: number;
  streak: number;
  range: RangeKey;
  ask: AskState;
  today: TodayNoteState;
  chat: string[] | null;
  toastMessage: string | null;
  toastVisible: boolean;
  onboarding: OnboardingApiResponse | null;
  testingOpenReport: boolean;
  entitlement: EntitlementRecord | null;
  pack: ClarityPackRecord | null;
  pastPacks: ClarityPackRecord[];
  packGenerating: boolean;
  packError: string | null;
  chart: ChartResult | null;
  chartLoading: boolean;
  summary: FreeSummaryRecord | null;
  summaryLoading: boolean;
  summaryError: string | null;
  callRequest: CallRequestRecord | null;
  pushConfig: PushConfigResponse;
  dailyNoteOpens: number;
  pushPromptDismissed: boolean;
  pushOptedIn: boolean;
  dailyStatus: DailyStatusResponse | null;
  dailyNoteLoading: boolean;
  dailyMoodSaving: boolean;
  askState: AskStateResponse | null;
  askCurrentRecord: AskRecord | null;
  askQuotaExceeded: boolean;
  askQuotaMessage: string | null;
  askCapMessage: string | null;
  askErrorMessage: string | null;
  askLastFailedQuestion: string | null;
  askDraft: string;
  askLastCached: boolean;
  askStreamingSections: Partial<
    Record<
      'empathyLine' | 'timingAnswer' | 'chartReading' | 'whyTiming' | 'whatItMeansForYou' | 'watchOutFor',
      string
    >
  > | null;
  plansInitialTab: 'sawaal' | 'reports' | 'parivaar';
  plansReturnTarget: {tab?: TabId; overlay?: OverlayId | null} | null;
  familyInitialView: 'list' | 'add' | 'couple';
  reportFeedback: Partial<Record<ReportFeedbackSection, ReportFeedbackRecord>>;
  exitSurveyEligible: boolean;
  exitSurveyOpen: boolean;
  exitSurveyTrigger: 'day_3' | 'five_asks' | 'manual';
  exitSurveySubmitted: boolean;
  hasNavigatedPastFirstScreen: boolean;
  compassState: CompassStateResponse | null;
  dishaPlanBundle: DishaPlanBundleResponse | null;
  dishaPlanLoading: boolean;
  selectedPlanWeekNumber: number | null;
  yourSeason: YourSeasonResponse | null;
  yourSeasonLoading: boolean;
  personalContext: PersonalContextRecord | null;
  focusSwitching: boolean;
  notificationPrefs: NotificationPreferences | null;
  inAppReminders: InAppReminderBanner[];
  tourDismissed: boolean;
  cohort: string;
  pendingAskQuestion: string | null;
  pendingAskProfileId: string | null;
  askLastFailedProfileId: string | null;
  postUnlockPendingAsk: {
    question: string;
    forProfileId: string;
    inputSource: 'chip' | 'typed';
  } | null;
  pricingConfig: PricingConfigResponse | null;
  activePaywall: {placement: PricingPlacementKey; openedAt: number} | null;
  firstReading: FirstReadingResponse | null;
  firstReadingLoading: boolean;
  onboardingStartedAt: number;
  helpIntent: HelpIntentKey | null;
  activeHomeTab: PillarKey;
  coachMarkDismissed: boolean;
  lastVisitAt: string | null;
  previousVisitAt: string | null;
  incomeSources: string[];
  dependents: string[];
  biggestWorries: string[];
  contextMultiAnswers: Partial<Record<SituationKey, number[][]>>;
  suggestedQuestionsByArea: Partial<Record<PillarKey, SuggestedQuestionsResponse>>;
  suggestedQuestionsLoading: boolean;
  todayMoments: TodayMomentRecord[];
  momentSubmitting: boolean;
  momentError: string | null;
  momentSafetyResponse: SafetyResponseUi | null;
  focusedMomentId: string | null;
  calendarConnected: boolean;
  calendarEvents: CalendarEventPrefill[];
  roomsBundle: RoomsBundleResponse | null;
  roomsLoading: boolean;
  reportPreview: ReportSamplePreviewResponse | null;
  reportPreviewLoading: boolean;
  moneyPrefillDate: string | null;
  moneyPrefillLoop: OpenLoopRecord | null;
  selectedProfileId: string;
  billingCatalog: BillingCatalogResponse | null;
  familyOverview: FamilyOverviewResponse | null;
  homeStepProgress: HomeStepProgressRecord | null;
}

interface AppStoreValue {
  state: AppState;
  initials: string;
  greeting: string;
  currentStreak: number;
  shouldShowPushOptIn: boolean;
  testingOpenReport: boolean;
  goScreen: (screen: ScreenId) => void;
  setTab: (tab: TabId) => void;
  openOverlay: (overlay: OverlayId) => void;
  openPlansOverlay: (
    tab?: 'sawaal' | 'reports' | 'parivaar',
    returnTarget?: {tab?: TabId; overlay?: OverlayId | null}
  ) => void;
  openFamilyOverlay: (view?: 'list' | 'add' | 'couple') => void;
  closeOverlay: () => void;
  goBack: () => void;
  openTodayNote: () => void;
  selectMood: (mood: number) => void;
  submitDailyMood: (mood: MoodLabel) => Promise<void>;
  revealTodayCard: () => void;
  completeTodayNote: () => void;
  closeTodayNote: () => void;
  setName: (name: string) => void;
  setDob: (dob: string) => void;
  setTob: (tob: string) => void;
  setTimeConfidence: (confidence: TimeConfidence) => void;
  setPob: (pob: string) => void;
  setBirthPlace: (place: BirthPlace | null) => void;
  setSituation: (sit: SituationKey) => void;
  setPillarRating: (pillar: PillarKey, value: number) => void;
  setPrimaryFocus: (pillar: PillarKey) => void;
  setSecondaryFocus: (pillar: PillarKey | null) => void;
  setUnsettledNote: (note: string) => void;
  setContextOption: (qIndex: number, optionIndex: number) => void;
  setNote: (note: string) => void;
  setIntakeAnswer: (fieldKey: string, value: string) => void;
  setLanguage: (language: LanguageCode) => void;
  saveLanguagePreference: (language: LanguageCode) => Promise<void>;
  setRange: (range: RangeKey) => void;
  setFit: (fit: 'yes' | 'no' | 'sent') => void;
  submitFitFeedback: (fit: 'yes' | 'no', comment?: string, fitLine?: string) => Promise<void>;
  generateUserSummary: (forceRegenerate?: boolean) => Promise<FreeSummaryRecord | null>;
  toggleStep: (index: number) => void;
  togglePractice: (index: number) => void;
  setSlot: (slotIndex: number) => void;
  sendChatReply: (message: string) => void;
  completeCall: () => void;
  openEditContext: () => void;
  askQuestion: (
    question: string,
    suggestionIndex: number,
    inputSource?: 'chip' | 'typed',
    extras?: {
      partnerChartInput?: ChartInput;
      childChartInput?: ChartInput;
      fallbackId?: string | null;
      forProfileId?: string;
    }
  ) => Promise<void>;
  askSuggestedChip: (chip: AskBankChipClient, source: 'suggested' | 'more_sheet') => Promise<void>;
  submitFreeFollowUpQuestion: (
    askId: string,
    followUpQuestion: string
  ) => Promise<{ok: boolean; safetyResponse?: SafetyResponseUi | null; error?: string}>;
  rateAskAnswer: (
    askId: string,
    rating: ReportFeedbackRating,
    comment?: string
  ) => Promise<void>;
  saveAskContextAnswer: (
    questionId: string,
    answer: string,
    profileId?: string
  ) => Promise<{ok: boolean}>;
  rateDailyNote: (
    rating: ReportFeedbackRating,
    comment?: string
  ) => Promise<void>;
  setPackWouldActIntent: (intent: 'yes' | 'maybe' | 'no') => Promise<void>;
  markPackViewed: (packId: string) => Promise<void>;
  setAskDraft: (draft: string) => void;
  setPendingAskQuestion: (q: string | null) => void;
  setPostUnlockPendingAsk: (
    pending: {question: string; forProfileId: string; inputSource: 'chip' | 'typed'} | null
  ) => void;
  retryLastAsk: () => Promise<void>;
  submitEveningCheckIn: (payload: {
    feeling: 'lighter' | 'steady' | 'heavy';
    note?: string;
  }) => Promise<{ok: true} | {ok: false; error: string}>;
  dismissExitSurvey: () => void;
  submitExitSurvey: (payload: {
    nps: number;
    decisionUsefulness?: number;
    comment?: string;
    mostAccurate?: string;
    whatFeltOff?: string;
    whatsMissing?: string;
  }) => Promise<{ok: true} | {ok: false; error: string}>;
  selectAskHistoryItem: (record: AskRecord) => void;
  refreshAskState: () => Promise<void>;
  refreshCompassState: () => Promise<CompassStateResponse | null>;
  refreshDishaPlan: () => Promise<DishaPlanBundleResponse | null>;
  setSelectedPlanWeekNumber: (weekNumber: number | null) => void;
  toggleDishaPlanAction: (
    weekId: string,
    actionId: string,
    completed?: boolean
  ) => Promise<{ok: true; pointsAwarded: number} | {ok: false; error: string}>;
  createSecondaryMiniPlan: (
    secondaryPillar: PillarKey
  ) => Promise<{ok: true} | {ok: false; error: string}>;
  saveRatingsAndFocus: (payload: {
    ratings: PillarRatingsMap;
    unsettledNote?: string;
    primaryFocus?: PillarKey;
    secondaryFocus?: PillarKey | null;
    source?: PillarRatingRecord['source'];
  }) => Promise<
    {ok: true; safetyResponse?: SafetyResponseUi} | {ok: false; error: string}
  >;
  switchFocus: (payload: {
    toPillar: PillarKey;
    secondaryPillar?: PillarKey | null;
    reason?: string;
    contextAnswers?: number[];
    intakeAnswers?: Record<string, string>;
    note?: string;
    generatePlan?: boolean;
  }) => Promise<{ok: true; pack: ClarityPackRecord | null} | {ok: false; error: string}>;
  submitWeeklyCheckIn: (payload: {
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
  }) => Promise<
    {ok: true; recap?: WeeklyCheckInRecapRecord} | {ok: false; error: string}
  >;
  completeWindowAction: (payload: {
    windowId: string;
    pillar: PillarKey;
    title: string;
  }) => Promise<{ok: true; pointsAwarded: number} | {ok: false; error: string}>;
  submitTrackRecord: (payload: {
    windowId: string;
    pillar: PillarKey;
    windowLabel: string;
    suggestionSummary: string;
    outcome: TrackRecordOutcome;
    note?: string;
  }) => Promise<{ok: true} | {ok: false; error: string}>;
  useDishaStreakSkip: () => Promise<{ok: true; used: boolean} | {ok: false; error: string}>;
  updateNotificationPreference: (
    key:
      | 'dailyNote'
      | 'weeklyCheckIn'
      | 'guideCallUpdates'
      | 'windowOpeningAlerts'
      | 'trackRecordFollowUp',
    enabled: boolean
  ) => Promise<{ok: true} | {ok: false; error: string}>;
  updateCheckInDayOfWeek: (dayOfWeek: number) => Promise<{ok: true} | {ok: false; error: string}>;
  dismissInAppReminder: (id: string) => void;
  dismissFirstSessionTour: () => void;
  loadYourSeason: () => Promise<YourSeasonResponse | null>;
  loadPersonalContext: () => Promise<PersonalContextRecord | null>;
  editPersonalContextItem: (
    key: PersonalContextItemKey,
    value: string
  ) => Promise<{ok: true} | {ok: false; error: string}>;
  deletePersonalContextItem: (
    key: PersonalContextItemKey
  ) => Promise<{ok: true} | {ok: false; error: string}>;
  exportMyDataJson: () => Promise<void>;
  selectPastPack: (packId: string) => void;
  openPay: (item: PayItemKey) => void;
  cancelPay: () => void;
  setPayMethod: (method: number) => void;
  confirmPay: () => void;
  unlockWithTestMode: (product: ClarityProductKey) => Promise<{ok: true} | {ok: false; error: string}>;
  generateUserClarityPack: () => Promise<ClarityPackRecord | null>;
  refreshUserPack: () => Promise<ClarityPackRecord | null>;
  toggleClarityPackStep: (stepIndex: number) => Promise<void>;
  submitSectionFeedback: (
    section: ReportFeedbackSection,
    rating: ReportFeedbackRating,
    comment?: string
  ) => Promise<{ok: true; record: ReportFeedbackRecord} | {ok: false; error: string}>;
  submitCallRequest: (payload: {
    windows: CallTimeWindow[];
    language: CallLanguage;
    question: string;
    topic?: string | null;
    birthDetails: CallBirthDetails;
  }) => Promise<{ok: true; callRequest: CallRequestRecord} | {ok: false; error: string}>;
  payAndBookAstrologerCall: (payload: {
    windows: CallTimeWindow[];
    language: CallLanguage;
    question: string;
    topic?: string | null;
    birthDetails: CallBirthDetails;
  }) => Promise<
    {ok: true; callRequest: CallRequestRecord} | {ok: false; error: string; outcome?: 'cancelled' | 'failed'}
  >;
  refreshCallRequest: () => Promise<CallRequestRecord | null>;
  enableDailyPushNotifications: () => Promise<{ok: true} | {ok: false; error: string}>;
  dismissDailyPushPrompt: () => void;
  showToast: (message: string) => void;
  submitConsent: () => Promise<void>;
  loadFirstReading: () => Promise<{ok: true; reading: FirstReadingResponse} | {ok: false; error: string}>;
  setHelpIntent: (intent: HelpIntentKey | null) => void;
  completePhase4Onboarding: (options?: {
    helpIntent?: HelpIntentKey | null;
    primaryFocus?: PillarKey;
    initialQuestion?: string;
    note?: string;
  }) => Promise<{ok: true} | {ok: false; error: string}>;
  completeOnboarding: () => Promise<{ok: true} | {ok: false; error: string}>;
  saveProfileEdits: (
    input: ProfileValidationInput
  ) => Promise<{ok: true} | {ok: false; error: string}>;
  changePhoneNumber: (payload: {
    phone: string;
    code: string;
    defaultDialCode?: string;
  }) => Promise<{ok: true; phone: string} | {ok: false; error: string}>;
  deleteAccountAndData: (reauth?: {
    reauthIdToken?: string;
    reauthMode?: 'firebase_sms' | 'static_code';
    code?: string;
  }) => Promise<void>;
  signOutUser: () => Promise<void>;
  refreshPricingConfig: () => Promise<PricingConfigResponse | null>;
  openPaywallPlacement: (
    placement: PricingPlacementKey,
    onContinue?: () => void
  ) => boolean;
  logPaywallPlanSelect: (placement: PricingPlacementKey, plan: PricingPlanConfig) => void;
  confirmTestUnlock: (plan: PricingPlanConfig, timeToDecisionMs: number) => Promise<string>;
  dismissPaywall: (plan: PricingPlanConfig, timeToDecisionMs: number) => void;
  switchHomeTab: (pillar: PillarKey) => Promise<void>;
  dismissCoachMark: () => Promise<void>;
  reopenCoachMark: () => void;
  saveMultiIntakeSelection: (payload: {
    incomeSources?: string[];
    dependents?: string[];
    biggestWorries?: string[];
    contextMultiAnswers?: Partial<Record<SituationKey, number[][]>>;
  }) => Promise<{ok: true} | {ok: false; error: string}>;
  loadSuggestedQuestions: (
    area: PillarKey,
    force?: boolean
  ) => Promise<SuggestedQuestionsResponse | null>;
  loadTodayMoments: () => Promise<TodayMomentRecord[]>;
  submitTodayMoment: (payload: {
    eventType: TodayMomentEventType;
    customText?: string;
    eventTime?: string | null;
    area?: PillarKey;
  }) => Promise<
    | {ok: true; moment?: TodayMomentRecord; safetyResponse?: SafetyResponseUi}
    | {ok: false; error: string}
  >;
  dismissMomentSafety: () => void;
  rateTodayMomentOutcome: (
    momentId: string,
    outcome: MomentOutcome,
    note?: string
  ) => Promise<{ok: true} | {ok: false; error: string}>;
  connectCalendar: () => Promise<
    {ok: true; events: CalendarEventPrefill[]} | {ok: false; error: string}
  >;
  disconnectCalendar: () => void;
  clearFocusedMoment: () => void;
  refreshRoomsBundle: (areaOverride?: PillarKey) => Promise<RoomsBundleResponse | null>;
  submitDailyContextChipAction: (
    area: PillarKey,
    chipKey: string
  ) => Promise<{ok: true; safetyResponse?: SafetyResponseUi} | {ok: false; error: string}>;
  submitBrainDump: (
    rawText: string
  ) => Promise<
    | {ok: true; result?: BrainDumpSortResponse; safetyResponse?: SafetyResponseUi}
    | {ok: false; error: string}
  >;
  updateOpenLoopAction: (
    loopId: string,
    payload: {
      action: 'settle' | 'halve_redate' | 'toggle_alert' | 'park' | 'set_due_date';
      whatHelped?: string;
      alertEnabled?: boolean;
      dueDate?: string | null;
    }
  ) => Promise<{ok: true; safetyResponse?: SafetyResponseUi} | {ok: false; error: string}>;
  acceptTodayMoveAction: (
    text: string,
    linkedLoopId?: string | null
  ) => Promise<{ok: true} | {ok: false; error: string}>;
  rateDailyMoveAction: (
    moveId: string,
    outcome: 'done' | 'partly' | 'not_yet'
  ) => Promise<{ok: true} | {ok: false; error: string}>;
  saveCashRunwayAction: (
    savingsInr: number,
    monthlySpendInr: number
  ) => Promise<{ok: true; runway: CashRunwayRecord} | {ok: false; error: string}>;
  checkMoneyDecisionAction: (
    input: MoneyDecisionInput
  ) => Promise<
    | {ok: true; verdict?: MoneyDecisionVerdict; safetyResponse?: SafetyResponseUi}
    | {ok: false; error: string}
  >;
  saveDecisionToJournalAction: (payload: {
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
  }) => Promise<{ok: true} | {ok: false; error: string}>;
  checkInDecisionAction: (
    decisionId: string,
    payload: {
      outcome: DecisionCheckInOutcome;
      feeling: DecisionFeelingOutcome;
      note?: string;
    }
  ) => Promise<{ok: true} | {ok: false; error: string}>;
  rankCareerDatesAction: (
    candidateDates: string[],
    eventLabel?: string
  ) => Promise<
    | {ok: true; ranked?: RankedCareerDate[]; safetyResponse?: SafetyResponseUi}
    | {ok: false; error: string}
  >;
  lockCareerDateAction: (payload: {
    title: string;
    dateIso: string;
    badge: CareerRankBadge;
    slotLabel: string;
  }) => Promise<{ok: true; lock: CareerLockedDateRecord} | {ok: false; error: string}>;
  compareCareerOffersAction: (
    offers: OfferCompareRowInput[],
    regretTestAnswer: string
  ) => Promise<
    | {ok: true; result?: OfferCompareResponse; safetyResponse?: SafetyResponseUi}
    | {ok: false; error: string}
  >;
  addCareerPipelineItemAction: (payload: {
    company: string;
    roleTitle: string;
    stage?: CareerPipelineStage;
    notes?: string;
  }) => Promise<
    | {ok: true; item?: CareerPipelineItem; safetyResponse?: SafetyResponseUi}
    | {ok: false; error: string}
  >;
  updateCareerPipelineStageAction: (
    itemId: string,
    stage: CareerPipelineStage
  ) => Promise<{ok: true} | {ok: false; error: string}>;
  loadReportPreview: () => Promise<ReportSamplePreviewResponse | null>;
  logV2ToolOpen: (toolKey: string, eventType?: V2MeasureEventType) => void;
  setMoneyPrefillDate: (dateIso: string | null) => void;
  openMoneyRoomForLoop: (loop: OpenLoopRecord) => void;
  clearMoneyPrefillLoop: () => void;
  setSelectedProfileId: (profileId: string) => void;
  refreshBillingCatalog: () => Promise<BillingCatalogResponse | null>;
  purchaseBillingItemAction: (
    itemKey: BillingItemKey,
    options?: {personId?: string; partnerId?: string; extraMembers?: number}
  ) => Promise<
    | {
        ok: true;
        message: string;
        alreadyUnlocked?: boolean;
        subscriptionWelcomePlan?: 'plus' | 'family';
      }
    | {ok: false; error: string}
  >;
  refreshFamilyOverview: (areaOverride?: PillarKey) => Promise<FamilyOverviewResponse | null>;
  addFamilyMemberAction: (
    input: AddFamilyMemberInput
  ) => Promise<{ok: true} | {ok: false; error: string; code?: string}>;
  removeFamilyMemberAction: (
    memberId: string
  ) => Promise<{ok: true; cooldownUntil: string} | {ok: false; error: string}>;
  refreshHomeSteps: () => Promise<HomeStepProgressRecord | null>;
  toggleHomeStepAction: (
    askId: string,
    stepIndex: number,
    done: boolean,
    labels?: string[]
  ) => Promise<void>;
}

const AppStoreContext = createContext<AppStoreValue | null>(null);

function hydrateFromFirestoreProfile(
  prev: AppState,
  profile: FirestoreUserProfile,
  routeToHome: boolean
): AppState {
  const sit = normalizeSituationKey(profile.situation, prev.sit);
  const primaryFocus: PillarKey = isPillarKeyClient(profile.primaryFocus)
    ? profile.primaryFocus
    : mapSituationToPillarClient(sit);
  const secondaryFocus: PillarKey | null =
    isPillarKeyClient(profile.secondaryFocus) && profile.secondaryFocus !== primaryFocus
      ? profile.secondaryFocus
      : null;
  const pillarRatings: PillarRatingsMap = profile.pillarRatings
    ? {...DEFAULT_PILLAR_RATINGS, ...profile.pillarRatings}
    : {...prev.pillarRatings};
  const nextCtx = cloneDefaultContext();
  if (profile.contextAnswers && profile.contextAnswers.length === 3) {
    nextCtx[sit] = profile.contextAnswers.slice();
  }
  const timeConfidence: TimeConfidence = profile.timeConfidence ?? 'exact';
  const birthPlace = profile.birthPlace ?? null;
  const completed = isProfileComplete(profile);
  const consented =
    completed || Boolean(profile.consent?.isOver18 && profile.consent?.acceptedDataUse);

  return {
    ...prev,
    authReady: true,
    uid: profile.uid,
    phone: profile.phone,
    hasConsent: consented,
    consentAcceptedAt: profile.consent?.acceptedAt ?? null,
    onboardingCompleted: completed,
    name: profile.name ?? '',
    dob: profile.birthDate ?? '',
    tob: timeConfidence === 'unknown' ? '' : (profile.birthTime ?? ''),
    timeConfidence,
    birthPlace,
    pob: formatBirthPlaceDisplay(birthPlace),
    sit,
    primaryFocus,
    secondaryFocus,
    pillarRatings,
    unsettledNote: profile.unsettledNote ?? profile.note ?? '',
    intakeByPillar: profile.intakeByPillar ? {...profile.intakeByPillar} : prev.intakeByPillar,
    ctx: nextCtx,
    note: profile.note ?? '',
    gender: profile.gender ?? prev.gender ?? '',
    relationshipStatus: profile.relationshipStatus ?? prev.relationshipStatus ?? '',
    occupation: profile.occupation ?? prev.occupation ?? '',
    currentCity: profile.currentCity ?? prev.currentCity ?? '',
    email: profile.email ?? prev.email ?? '',
    dailyReportTime: profile.dailyReportTime ?? prev.dailyReportTime ?? '08:00',
    birthCorrectionsThisMonth:
      typeof profile.birthCorrectionsThisMonth === 'number'
        ? profile.birthCorrectionsThisMonth
        : prev.birthCorrectionsThisMonth,
    birthCorrectionMonthKey:
      profile.birthCorrectionMonthKey ?? prev.birthCorrectionMonthKey ?? null,
    intakeAnswers: profile.intakeAnswers ? {...profile.intakeAnswers} : {},
    language: normalizeLanguageCode(profile.language ?? prev.language),
    cohort: profile.cohort || prev.cohort || 'default',
    activeHomeTab: isPillarKeyClient(profile.activeHomeTab)
      ? profile.activeHomeTab
      : primaryFocus,
    coachMarkDismissed:
      typeof profile.coachMarkDismissed === 'boolean'
        ? profile.coachMarkDismissed
        : prev.coachMarkDismissed,
    lastVisitAt: profile.lastVisitAt ?? prev.lastVisitAt,
    previousVisitAt: profile.previousVisitAt ?? prev.previousVisitAt,
    incomeSources: Array.isArray(profile.incomeSources)
      ? profile.incomeSources
      : prev.incomeSources,
    dependents: Array.isArray(profile.dependents) ? profile.dependents : prev.dependents,
    biggestWorries: Array.isArray(profile.biggestWorries)
      ? profile.biggestWorries
      : prev.biggestWorries,
    contextMultiAnswers: profile.contextMultiAnswers
      ? {...profile.contextMultiAnswers}
      : prev.contextMultiAnswers,
    screen: routeToHome
      ? 'app'
      : completed
        ? 'app'
        : 'about',
    tab:
      routeToHome || completed
        ? prev.pendingAskQuestion
          ? 'ask'
          : prev.tab === 'plan'
            ? 'plan'
            : 'home'
        : prev.tab,
  };
}

const LANG_STORAGE_KEY = 'divyantar_language_v1';
const LANDING_Q_STORAGE_KEY = 'divyantar_landing_question_v1';

function readStoredLanguage(): LanguageCode {
  if (typeof window === 'undefined') return 'hinglish';
  const urlLang = readLanguageFromUrlSearch(window.location.search);
  if (urlLang) {
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, urlLang);
    } catch {
      // ignore storage failures
    }
    return urlLang;
  }
  try {
    const raw = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (raw === 'en' || raw === 'hi' || raw === 'hinglish') return raw;
  } catch {
    // ignore storage failures
  }
  return 'hinglish';
}

function writeStoredLanguage(lang: LanguageCode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // ignore storage failures
  }
}

function readStoredLandingQuestion(): string | null {
  return resolveInitialFunnelQuestion();
}

export const AppStoreProvider: React.FC<{
  children?: React.ReactNode;
  initialTab?: TabId;
  initialLanguage?: LanguageCode;
}> = ({children, initialTab = 'home', initialLanguage}) => {
  const initialDraft = readFunnelDraft();
  const [state, setState] = useState<AppState>({
    authReady: false,
    uid: null,
    phone: null,
    hasConsent: false,
    consentAcceptedAt: null,
    onboardingCompleted: false,
    screen: 'welcome',
    tab: initialTab,
    overlay: null,
    name: initialDraft?.name ?? '',
    dob: initialDraft?.dob ?? '',
    tob: initialDraft?.tob ?? '',
    timeConfidence: initialDraft?.timeConfidence ?? 'exact',
    pob: initialDraft?.pob ?? '',
    birthPlace: initialDraft?.birthPlace ?? null,
    sit: 'career',
    primaryFocus: 'dharma',
    secondaryFocus: null,
    pillarRatings: {...DEFAULT_PILLAR_RATINGS},
    unsettledNote: '',
    intakeByPillar: {},
    ctx: cloneDefaultContext(),
    note: '',
    gender: '',
    relationshipStatus: '',
    occupation: '',
    currentCity: '',
    email: '',
    dailyReportTime: '08:00',
    birthCorrectionsThisMonth: 0,
    birthCorrectionMonthKey: null,
    intakeAnswers: {},
    language: initialLanguage ?? readStoredLanguage(),
    paid: true,
    booked: false,
    callDone: false,
    member: false,
    owned: {},
    sessionBooked: false,
    steps: [false, false, false],
    fit: null,
    slot: 0,
    pay: null,
    practice: 2,
    streak: 0,
    range: 'today',
    ask: {
      cur: null,
      thinking: false,
      used: false,
      extra: 0,
      hist: [],
    },
    today: {
      stage: 2,
      mood: null,
      done: false,
    },
    chat: null,
    toastMessage: null,
    toastVisible: false,
    onboarding: null,
    testingOpenReport: false,
    entitlement: null,
    pack: null,
    pastPacks: [],
    packGenerating: false,
    packError: null,
    chart: null,
    chartLoading: false,
    summary: null,
    summaryLoading: false,
    summaryError: null,
    callRequest: null,
    pushConfig: {enabled: false, vapidKey: null},
    dailyNoteOpens: 0,
    pushPromptDismissed: false,
    pushOptedIn: false,
    dailyStatus: null,
    dailyNoteLoading: false,
    dailyMoodSaving: false,
    askState: null,
    askCurrentRecord: null,
    askQuotaExceeded: false,
    askQuotaMessage: null,
    askCapMessage: null,
    askErrorMessage: null,
    askLastFailedQuestion: null,
    askDraft: readStoredLandingQuestion() ?? '',
    askLastCached: false,
    askStreamingSections: null,
    plansInitialTab: 'sawaal',
    plansReturnTarget: null,
    familyInitialView: 'list',
    reportFeedback: {},
    exitSurveyEligible: false,
    exitSurveyOpen: false,
    exitSurveyTrigger: 'day_3',
    exitSurveySubmitted: false,
    hasNavigatedPastFirstScreen: false,
    compassState: null,
    dishaPlanBundle: null,
    dishaPlanLoading: false,
    selectedPlanWeekNumber: null,
    yourSeason: null,
    yourSeasonLoading: false,
    personalContext: null,
    focusSwitching: false,
    notificationPrefs: null,
    inAppReminders: [],
    tourDismissed: (() => {
      try {
        return typeof window !== 'undefined' && window.localStorage.getItem('divyantar_tour_v1_done') === '1';
      } catch {
        return false;
      }
    })(),
    cohort: 'default',
    pendingAskQuestion: readStoredLandingQuestion(),
    pendingAskProfileId: null,
    askLastFailedProfileId: null,
    postUnlockPendingAsk: null,
    pricingConfig: null,
    activePaywall: null,
    firstReading: null,
    firstReadingLoading: false,
    onboardingStartedAt: Date.now(),
    helpIntent: null,
    activeHomeTab: 'dharma',
    coachMarkDismissed: false,
    lastVisitAt: null,
    previousVisitAt: null,
    incomeSources: [],
    dependents: [],
    biggestWorries: [],
    contextMultiAnswers: {},
    suggestedQuestionsByArea: {},
    suggestedQuestionsLoading: false,
    todayMoments: [],
    momentSubmitting: false,
    momentError: null,
    momentSafetyResponse: null,
    focusedMomentId: (() => {
      try {
        if (typeof window === 'undefined') return null;
        const params = new URLSearchParams(window.location.search);
        return params.get('moment') || null;
      } catch {
        return null;
      }
    })(),
    calendarConnected: isGoogleCalendarConnected(),
    calendarEvents: getCachedCalendarEvents(),
    roomsBundle: null,
    roomsLoading: false,
    reportPreview: null,
    reportPreviewLoading: false,
    moneyPrefillDate: null,
    moneyPrefillLoop: null,
    selectedProfileId: readStoredSelectedProfileId(),
    billingCatalog: null,
    familyOverview: null,
    homeStepProgress: null,
  });

  const paywallContinueRef = useRef<(() => void) | null>(null);
  const shownPaywallPlacementsRef = useRef<Set<PricingPlacementKey>>(new Set());
  const pricingConfigRef = useRef<PricingConfigResponse | null>(null);
  pricingConfigRef.current = state.pricingConfig;
  const selectedProfileIdRef = useRef<string>(state.selectedProfileId || 'self');
  selectedProfileIdRef.current = state.selectedProfileId || 'self';
  const openPaywallRef = useRef<
    (placement: PricingPlacementKey, onContinue?: () => void) => boolean
  >(() => false);

  const toastTimerRef = useRef<number | null>(null);
  const moodTimerRef = useRef<number | null>(null);
  const payTimersRef = useRef<number[]>([]);
  const autoPackAttemptedUidRef = useRef<string | null>(null);
  const viewedPackIdsRef = useRef<Set<string>>(new Set());

  // Record zero-PII link_opened funnel event once per browser visitor
  useEffect(() => {
    try {
      const storageKey = 'divyantar_visitor_key_v1';
      let visitorKey = window.localStorage.getItem(storageKey);
      if (!visitorKey) {
        visitorKey = `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
        window.localStorage.setItem(storageKey, visitorKey);
      }
      const sentKey = 'divyantar_link_opened_sent_v1';
      if (!window.sessionStorage.getItem(sentKey)) {
        window.sessionStorage.setItem(sentKey, '1');
        void api.trackFunnelEvent('link_opened', visitorKey).catch(() => {});
      }
    } catch {
      // Non-fatal in private browsing
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      api.getOnboarding(),
      api.getAuthConfig().catch(() => ({authMode: 'sms' as const, testingOpenReport: false})),
      api.getPushConfig().catch(() => ({enabled: false, vapidKey: null})),
      api.getPricingConfig(null).catch(() => null),
    ])
      .then(([onboarding, authConfig, pushConfig, pricingConfig]) => {
        if (!active) return;
        if (pricingConfig) {
          pricingConfigRef.current = pricingConfig;
        }
        setState((prev) => ({
          ...prev,
          onboarding,
          testingOpenReport: authConfig.testingOpenReport,
          pushConfig,
          pricingConfig: prev.pricingConfig ?? pricingConfig,
        }));
      })
      .catch(() => {
        // Keep defaults if offline before first load
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void ensureAuthPersistence();
    const authTimeoutId = window.setTimeout(() => {
      if (!active) return;
      // Only stop waiting if neither Firebase Auth nor stored beta session resolved a user;
      // if a user IS signed in, keep showing the skeleton until profile fetch finishes.
      if (!getActiveAuthUser()) {
        setState((prev) => (prev.authReady ? prev : {...prev, authReady: true}));
      }
    }, 8000);

    const resolveSignedInOrOut = async (user: ActiveAuthUser | null) => {
        window.clearTimeout(authTimeoutId);
        if (!active) return;

      if (!user) {
        autoPackAttemptedUidRef.current = null;
        setActiveRuntimeUid(null);
        setState((prev) => ({
          ...prev,
          authReady: true,
          uid: null,
          phone: null,
          hasConsent: false,
          consentAcceptedAt: null,
          onboardingCompleted: false,
          name: '',
          dob: '',
          tob: '',
          timeConfidence: 'exact',
          pob: '',
          birthPlace: null,
          sit: 'career',
          primaryFocus: 'dharma',
          secondaryFocus: null,
          pillarRatings: {...DEFAULT_PILLAR_RATINGS},
          unsettledNote: '',
          intakeByPillar: {},
          ctx: cloneDefaultContext(),
          note: '',
          intakeAnswers: {},
          incomeSources: [],
          dependents: [],
          biggestWorries: [],
          contextMultiAnswers: {},
          activeHomeTab: 'dharma',
          firstReading: null,
          firstReadingLoading: false,
          helpIntent: null,
          todayMoments: [],
          momentSafetyResponse: null,
          momentError: null,
          suggestedQuestionsByArea: {},
          pricingConfig: null,
          overlay: null,
          paid: false,
          entitlement: null,
          pack: null,
          pastPacks: [],
          packGenerating: false,
          packError: null,
          chart: null,
          chartLoading: false,
          summary: null,
          summaryLoading: false,
          summaryError: null,
          callRequest: null,
          dailyNoteOpens: 0,
          pushPromptDismissed: false,
          pushOptedIn: false,
          dailyStatus: null,
          dailyNoteLoading: false,
          dailyMoodSaving: false,
          askState: null,
          askCurrentRecord: null,
          askQuotaExceeded: false,
          askQuotaMessage: null,
          askCapMessage: null,
          askErrorMessage: null,
          askLastCached: false,
          reportFeedback: {},
          exitSurveyOpen: false,
          exitSurveySubmitted: false,
          compassState: null,
          dishaPlanBundle: null,
          dishaPlanLoading: false,
          selectedPlanWeekNumber: null,
          yourSeason: null,
          yourSeasonLoading: false,
          personalContext: null,
          focusSwitching: false,
          today: {stage: 2, mood: null, done: false},
          fit: null,
          screen: prev.screen === 'phone' ? 'phone' : 'welcome',
        }));
        return;
      }

      setActiveRuntimeUid(user.uid);
      if (isStaleOrDeletedAccountData(user.uid)) {
        // Stale runtime guard only clears in-memory caches; do NOT wipe Firebase Auth persistence
        // for an active freshly-signed-in session.
        autoPackAttemptedUidRef.current = null;
      }

      let phone = user.phoneNumber ?? '';
      try {
        const tokenRes = await user.getIdTokenResult();
        if (!phone && typeof tokenRes.claims?.verified_phone === 'string') {
          phone = tokenRes.claims.verified_phone;
        }
      } catch {
        // Ignore claim read errors
      }

      const initialOpens = getDailyNoteOpenCount(user.uid);
      const initialDismissed = isPushPromptDismissed(user.uid);
      const initialPermGranted = getNotificationPermission() === 'granted';

      let loadedProfile: FirestoreUserProfile | null = null;
      try {
        const initialToken = await user.getIdToken();
        // Run role sync + server profile + client profile IN PARALLEL (1 round-trip instead of 2)
        const [roleSyncResult, serverProfileRes, clientProfile] = await Promise.all([
          api
            .syncAuthRole(initialToken)
            .then((r) => ({ok: true as const, res: r}))
            .catch((err) => ({ok: false as const, err})),
          api.getOnboardingProfile(initialToken).catch(() => ({ok: false, profile: null})),
          fetchUserProfile(user.uid).catch(() => null),
        ]);

        if (!roleSyncResult.ok) {
          const msg = roleSyncResult.err instanceof Error ? roleSyncResult.err.message : '';
          if (/shared test number|not available on the live app/i.test(msg)) {
            clearStoredBetaSession();
            await signOut(auth).catch(() => {});
            return;
          }
        } else if (roleSyncResult.res.refreshTokenRequired) {
          void user.getIdToken(true).catch(() => {});
        }

        void seedCitiesCollectionIfAdmin().catch(() => {});

        const profileToken = initialToken;
        const serverProfile = serverProfileRes.profile ?? null;
        const profile = mergeAuthoritativeProfiles(serverProfile, clientProfile);
        loadedProfile = profile;
        if (!active) return;

        // If client Firestore holds the complete profile while the server lost in-memory state
        // (e.g. preview server restart), re-hydrate the server BEFORE fetching Home/Compass/Ask
        // so Do/Avoid/Colour and timing windows remain identical across reloads.
        if (profile && shouldResyncClientProfileToServer(serverProfile, clientProfile)) {
          try {
            const resyncPhone = profile.phone || phone;
            if (resyncPhone) {
              await api
                .saveOnboardingConsent(
                  {language: profile.language ?? 'en', phone: resyncPhone},
                  profileToken
                )
                .catch(() => {});
            }
            if (profile.name && profile.birthDate && profile.birthPlace) {
              await api
                .saveOnboardingIntake(
                  {
                    name: profile.name,
                    birthDate: profile.birthDate,
                    birthTime:
                      profile.timeConfidence === 'unknown' ? null : (profile.birthTime ?? null),
                    timeConfidence: profile.timeConfidence ?? 'exact',
                    birthPlace: profile.birthPlace,
                    situation: profile.situation ?? 'career',
                    primaryFocus: profile.primaryFocus ?? 'dharma',
                    secondaryFocus: profile.secondaryFocus ?? null,
                    pillarRatings: profile.pillarRatings,
                    unsettledNote: profile.unsettledNote ?? '',
                    contextAnswers:
                      profile.contextAnswers && profile.contextAnswers.length === 3
                        ? (profile.contextAnswers as [number, number, number])
                        : [0, 0, 0],
                    note: profile.note ?? '',
                    intakeAnswers: profile.intakeAnswers,
                    intakeByPillar: profile.intakeByPillar,
                    language: profile.language ?? 'en',
                  },
                  profileToken
                )
                .catch(() => {});
              if (profile.activeHomeTab) {
                await api
                  .saveHomePreferences({activeHomeTab: profile.activeHomeTab}, profileToken)
                  .catch(() => {});
              }
            }
          } catch {
            // Non-fatal; UI already has the complete merged profile
          }
        } else if (profile && isProfileComplete(serverProfile) && !isProfileComplete(clientProfile)) {
          // Backfill client Firestore mirror so subsequent reloads survive server restarts too
          void mirrorProfileToClientFirestore(profile);
        }

        if (profile) {
          const completed = isProfileComplete(profile);
          if (profile.language === 'en' || profile.language === 'hi' || profile.language === 'hinglish') {
            writeStoredLanguage(profile.language);
          }
          const draft = readFunnelDraft();
          const hasDraftBirth = isFunnelBirthDraftReady(draft);
          setState((prev) => {
            const hydrated = hydrateFromFirestoreProfile(prev, profile, completed);
            const hasStateBirth = Boolean(
              prev.name.trim().length >= 2 &&
                /^\d{4}-\d{2}-\d{2}$/.test(prev.dob.trim()) &&
                prev.birthPlace
            );
            const shouldAnimateAfterOtp = !completed && (hasStateBirth || hasDraftBirth);
            return {
              ...hydrated,
              ...(shouldAnimateAfterOtp && !hasStateBirth && draft
                ? {
                    name: draft.name ?? prev.name,
                    dob: draft.dob ?? prev.dob,
                    tob: draft.tob ?? prev.tob,
                    timeConfidence: draft.timeConfidence ?? prev.timeConfidence,
                    pob: draft.pob ?? prev.pob,
                    birthPlace: draft.birthPlace ?? prev.birthPlace,
                  }
                : {}),
              screen: shouldAnimateAfterOtp ? 'prep' : hydrated.screen,
              dailyNoteOpens: initialOpens,
              pushPromptDismissed: initialDismissed,
              pushOptedIn: initialPermGranted,
            };
          });
        } else {
          const draft = readFunnelDraft();
          const hasDraftBirth = isFunnelBirthDraftReady(draft);
          setState((prev) => {
            const hasStateBirth = Boolean(
              prev.name.trim().length >= 2 &&
                /^\d{4}-\d{2}-\d{2}$/.test(prev.dob.trim()) &&
                prev.birthPlace
            );
            const shouldAnimateAfterOtp = hasStateBirth || hasDraftBirth;
            return {
              ...prev,
              ...(shouldAnimateAfterOtp && !hasStateBirth && draft
                ? {
                    name: draft.name ?? prev.name,
                    dob: draft.dob ?? prev.dob,
                    tob: draft.tob ?? prev.tob,
                    timeConfidence: draft.timeConfidence ?? prev.timeConfidence,
                    pob: draft.pob ?? prev.pob,
                    birthPlace: draft.birthPlace ?? prev.birthPlace,
                  }
                : {}),
              authReady: true,
              uid: user.uid,
              phone,
              hasConsent: false,
              consentAcceptedAt: null,
              onboardingCompleted: false,
              dailyNoteOpens: initialOpens,
              pushPromptDismissed: initialDismissed,
              pushOptedIn: initialPermGranted,
              screen: shouldAnimateAfterOtp ? 'prep' : 'about',
              overlay: null,
            };
          });
        }
      } catch {
        if (!active) return;
        const fallbackClientProfile = await fetchUserProfile(user.uid).catch(() => null);
        if (!active) return;
        if (fallbackClientProfile && isProfileComplete(fallbackClientProfile)) {
          loadedProfile = fallbackClientProfile;
          if (
            fallbackClientProfile.language === 'en' ||
            fallbackClientProfile.language === 'hi' ||
            fallbackClientProfile.language === 'hinglish'
          ) {
            writeStoredLanguage(fallbackClientProfile.language);
          }
          setState((prev) => ({
            ...hydrateFromFirestoreProfile(prev, fallbackClientProfile, true),
            dailyNoteOpens: initialOpens,
            pushPromptDismissed: initialDismissed,
            pushOptedIn: initialPermGranted,
          }));
        } else {
          const draft = readFunnelDraft();
          const hasDraftBirth = isFunnelBirthDraftReady(draft);
          setState((prev) => {
            const hasStateBirth = Boolean(
              prev.name.trim().length >= 2 &&
                /^\d{4}-\d{2}-\d{2}$/.test(prev.dob.trim()) &&
                prev.birthPlace
            );
            return {
              ...prev,
              authReady: true,
              uid: user.uid,
              phone,
              dailyNoteOpens: initialOpens,
              pushPromptDismissed: initialDismissed,
              pushOptedIn: initialPermGranted,
              screen: prev.onboardingCompleted
                ? 'app'
                : hasStateBirth || hasDraftBirth
                  ? 'prep'
                  : 'about',
            };
          });
        }
      }

      // Hydrate user's entitlement, latest Clarity Pack, past plans, Call request, Daily Note status, Ask state, and Life Compass state
      try {
        const idToken = await user.getIdToken();
        const profileLang = normalizeLanguageCode(loadedProfile?.language ?? readStoredLanguage());
        const profileSit: SituationKey = loadedProfile?.situation ?? 'career';
        const resolvedPrimaryFocus: PillarKey = isPillarKeyClient(loadedProfile?.primaryFocus)
          ? loadedProfile.primaryFocus
          : mapSituationToPillarClient(profileSit);
        const resolvedActiveTab: PillarKey = isPillarKeyClient(loadedProfile?.activeHomeTab)
          ? loadedProfile.activeHomeTab
          : resolvedPrimaryFocus;
        const [
          entRes,
          packRes,
          packsListRes,
          callRes,
          dailyRes,
          askRes,
          feedbackRes,
          compassRes,
          remindersRes,
          dishaPlanRes,
          momentsRes,
          suggestedRes,
          visitPrefsRes,
        ] = await Promise.all([
          api.getEntitlement(idToken).catch(() => ({entitlement: null})),
          api.getLatestPack(idToken).catch(() => ({pack: null})),
          api.getPacksList(idToken).catch(() => ({packs: []})),
          api.getLatestCallRequest(idToken).catch(() => ({callRequest: null})),
          api.getDailyStatus(idToken, profileLang).catch(() => null),
          api
            .getAskState(mapPillarToLegacySituationClient(resolvedActiveTab), idToken, {
              pillar: resolvedActiveTab,
              language: profileLang,
              dob: loadedProfile?.birthDate,
            })
            .catch(() => null),
          api.listReportFeedback(undefined, idToken).catch(() => ({items: []})),
          api.getCompassState(idToken, profileLang).catch(() => null),
          api.getInAppReminders(idToken).catch(() => null),
          api.getDishaPlan(idToken, profileLang).catch(() => null),
          api.getTodayMoments(idToken).catch(() => null),
          api.getSuggestedQuestions(resolvedActiveTab, profileLang, idToken).catch(() => null),
          loadedProfile?.onboardingCompleted
            ? api.saveHomePreferences({recordVisit: true}, idToken).catch(() => null)
            : Promise.resolve(null),
        ]);
        if (!active) return;
        const feedbackMap: Partial<Record<ReportFeedbackSection, ReportFeedbackRecord>> = {};
        const activePackId = packRes.pack?.id ?? null;
        for (const item of feedbackRes.items) {
          if (activePackId && item.packId !== activePackId) continue;
          if (!feedbackMap[item.section]) {
            feedbackMap[item.section] = item;
          }
        }
        setState((prev) => {
          const todayRead = Boolean(dailyRes?.todayNote?.readAt);
          const unlockedTiming = Boolean(dailyRes?.timingCheckUnlocked);
          const nextPrimary = compassRes?.primaryFocus ?? prev.primaryFocus;
          const nextSecondary =
            compassRes !== null ? compassRes.secondaryFocus : prev.secondaryFocus;
          const nextActiveTab = isPillarKeyClient(visitPrefsRes?.activeHomeTab)
            ? visitPrefsRes.activeHomeTab
            : isPillarKeyClient(loadedProfile?.activeHomeTab)
              ? loadedProfile.activeHomeTab
              : nextPrimary;
          return {
            ...prev,
            primaryFocus: nextPrimary,
            secondaryFocus: nextSecondary,
            activeHomeTab: nextActiveTab,
            coachMarkDismissed:
              typeof visitPrefsRes?.coachMarkDismissed === 'boolean'
                ? visitPrefsRes.coachMarkDismissed
                : prev.coachMarkDismissed,
            lastVisitAt: visitPrefsRes?.lastVisitAt ?? prev.lastVisitAt,
            previousVisitAt: visitPrefsRes?.previousVisitAt ?? prev.previousVisitAt,
            todayMoments: momentsRes?.moments ?? prev.todayMoments,
            suggestedQuestionsByArea: suggestedRes
              ? {...prev.suggestedQuestionsByArea, [suggestedRes.area]: suggestedRes}
              : prev.suggestedQuestionsByArea,
            pillarRatings: compassRes?.pillarRatings ?? prev.pillarRatings,
            unsettledNote: compassRes?.unsettledNote ?? prev.unsettledNote,
            compassState: compassRes ?? prev.compassState,
            dishaPlanBundle: dishaPlanRes ?? prev.dishaPlanBundle,
            notificationPrefs: remindersRes?.preferences ?? prev.notificationPrefs,
            inAppReminders: remindersRes?.reminders ?? prev.inAppReminders,
            entitlement: entRes.entitlement,
            pack: packRes.pack,
            pastPacks: packsListRes.packs.length > 0 ? packsListRes.packs : packRes.pack ? [packRes.pack] : [],
            callRequest: callRes.callRequest,
            paid: true,
            dailyStatus: dailyRes ?? prev.dailyStatus,
            streak: dailyRes ? dailyRes.streak : prev.streak,
            today: {
              ...prev.today,
              done: todayRead,
            },
            owned: unlockedTiming ? {...prev.owned, timing: true} : prev.owned,
            askState: askRes ?? prev.askState,
            askCurrentRecord: askRes?.history?.[0] ?? prev.askCurrentRecord,
            askQuotaExceeded: Boolean(askRes?.freeUsedToday),
            ask: {
              ...prev.ask,
              used: Boolean(askRes?.freeUsedToday),
            },
            reportFeedback: feedbackMap,
          };
        });

        // Check exit survey eligibility (Day 3 OR 5+ asks, respecting 7-day server snooze).
        // Never pop immediately during boot/navigation — record eligibility and let the
        // Home-settled effect open it calmly once the user is idle on Home.
        if (loadedProfile?.onboardingCompleted) {
          const dismissedKey = `divyantar_survey_dismissed_${user.uid}`;
          const snoozeKey = `divyantar_survey_snoozed_until_${user.uid}`;
          let dismissedThisSession = false;
          let snoozedLocally = false;
          try {
            dismissedThisSession = window.sessionStorage.getItem(dismissedKey) === '1';
            const localSnoozeUntil = window.localStorage.getItem(snoozeKey);
            if (localSnoozeUntil && Date.parse(localSnoozeUntil) > Date.now()) {
              snoozedLocally = true;
            }
          } catch {
            // ignore
          }
          const signupAt = loadedProfile.testerSince || loadedProfile.createdAt || null;
          api
            .getSurveyEligibility(idToken, signupAt)
            .then((elig) => {
              if (!active) return;
              if (elig.snoozedUntil && Date.parse(elig.snoozedUntil) > Date.now()) {
                try {
                  window.localStorage.setItem(snoozeKey, elig.snoozedUntil);
                } catch {
                  // ignore
                }
              }
              setState((prev) => ({
                ...prev,
                exitSurveySubmitted: elig.alreadySubmitted,
                exitSurveyEligible:
                  !dismissedThisSession &&
                  !snoozedLocally &&
                  elig.eligible &&
                  !elig.alreadySubmitted,
                exitSurveyOpen: false,
                exitSurveyTrigger: elig.triggerReason ?? 'day_3',
              }));
            })
            .catch(() => {});
        }
      } catch {
        // Non-fatal
      }
    };

    const unsubscribe = onAuthStateChanged(
      auth,
      (fbUser) => {
        if (isPhoneExchangeInProgress()) {
          // Wait for canonical phone UID exchange to finish so no transient duplicate UID calls fire
          return;
        }
        if (fbUser) {
          void resolveSignedInOrOut(getActiveAuthUser());
          return;
        }
        const beta = getStoredBetaSession();
        void resolveSignedInOrOut(beta ? buildBetaAuthUser(beta) : null);
      },
      () => {
        window.clearTimeout(authTimeoutId);
        if (!active) return;
        const beta = getStoredBetaSession();
        if (beta) {
          void resolveSignedInOrOut(buildBetaAuthUser(beta));
        } else {
          setState((prev) => (prev.authReady ? prev : {...prev, authReady: true}));
        }
      }
    );

    const unsubscribeBeta = subscribeBetaSession((session) => {
      if (!active) return;
      if (isPhoneExchangeInProgress()) return;
      const activeUser = getActiveAuthUser();
      if (activeUser && !activeUser.isBetaTokenSession) return;
      void resolveSignedInOrOut(session ? buildBetaAuthUser(session) : null);
    });

    const unsubscribeExchange = subscribePhoneExchangeComplete(() => {
      if (!active) return;
      void resolveSignedInOrOut(getActiveAuthUser());
    });

    return () => {
      active = false;
      window.clearTimeout(authTimeoutId);
      unsubscribe();
      unsubscribeBeta();
      unsubscribeExchange();
    };
  }, []);

  const generateUserSummary = useCallback(
    async (forceRegenerate = false): Promise<FreeSummaryRecord | null> => {
      const user = getActiveAuthUser();
      if (!state.uid || !user || !state.dob || !state.birthPlace) {
        return null;
      }
      if (state.timeConfidence !== 'unknown' && !/^([01]\d|2[0-3]):([0-5]\d)$/.test(state.tob)) {
        return null;
      }

      setState((prev) => ({
        ...prev,
        chartLoading: true,
        summaryLoading: true,
        summaryError: null,
      }));

      try {
        const idToken = await user.getIdToken();
        const res = await api.generateSummary(
          {
            birthDate: state.dob,
            birthTime: state.timeConfidence === 'unknown' ? null : state.tob,
            timeConfidence: state.timeConfidence,
            lat: state.birthPlace.lat,
            lng: state.birthPlace.lng,
            situation: state.sit,
            contextAnswers: state.ctx[state.sit],
            note: state.note,
            language: state.language,
            forceRegenerate,
          },
          idToken
        );

        setState((prev) => ({
          ...prev,
          chart: res.chart,
          chartLoading: false,
          summary: res.summary,
          summaryLoading: false,
          summaryError: null,
        }));
        return res.summary;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to prepare your summary.';
        setState((prev) => ({
          ...prev,
          chartLoading: false,
          summaryLoading: false,
          summaryError: msg,
        }));
        return null;
      }
    },
    [
      state.uid,
      state.dob,
      state.tob,
      state.timeConfidence,
      state.birthPlace,
      state.sit,
      state.ctx,
      state.note,
      state.language,
    ]
  );

  // Returning users landing on 'app' automatically hydrate their chart & validated summary
  useEffect(() => {
    const user = getActiveAuthUser();
    if (!state.uid || !user || !state.dob || !state.birthPlace) {
      return;
    }
    if (state.screen !== 'app' || !state.onboardingCompleted) {
      return;
    }
    if (state.timeConfidence !== 'unknown' && !/^([01]\d|2[0-3]):([0-5]\d)$/.test(state.tob)) {
      return;
    }

    let active = true;
    setState((prev) => ({...prev, chartLoading: true, summaryLoading: true}));

    user
      .getIdToken()
      .then((idToken) =>
        api.generateSummary(
          {
            birthDate: state.dob,
            birthTime: state.timeConfidence === 'unknown' ? null : state.tob,
            timeConfidence: state.timeConfidence,
            lat: state.birthPlace!.lat,
            lng: state.birthPlace!.lng,
            situation: state.sit,
            contextAnswers: state.ctx[state.sit],
            note: state.note,
            language: state.language,
            forceRegenerate: false,
          },
          idToken
        )
      )
      .then((res) => {
        if (!active) return;
        setState((prev) => ({
          ...prev,
          chart: res.chart,
          chartLoading: false,
          summary: res.summary,
          summaryLoading: false,
          summaryError: null,
        }));
      })
      .catch(() => {
        if (!active) return;
        setState((prev) => ({
          ...prev,
          chartLoading: false,
          summaryLoading: false,
        }));
      });

    return () => {
      active = false;
    };
  }, [
    state.uid,
    state.dob,
    state.tob,
    state.timeConfidence,
    state.birthPlace?.lat,
    state.birthPlace?.lng,
    state.sit,
    (state.ctx[state.sit] ?? DEFAULT_CONTEXT.career).join(','),
    state.note,
    state.language,
    state.onboardingCompleted,
    state.screen,
  ]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (moodTimerRef.current) window.clearTimeout(moodTimerRef.current);
      payTimersRef.current.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  const showToast = useCallback((message: string) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setState((prev) => ({...prev, toastMessage: message, toastVisible: true}));
    toastTimerRef.current = window.setTimeout(() => {
      setState((prev) => ({...prev, toastVisible: false}));
    }, 3200);
  }, []);

  const navStackRef = useRef<Array<{screen: ScreenId; tab: TabId; overlay: OverlayId | null}>>([]);
  const handlingPopStateRef = useRef(false);

  const pushNavHistory = useCallback(
    (prev: {screen: ScreenId; tab: TabId; overlay: OverlayId | null}) => {
      const stack = navStackRef.current;
      const top = stack[stack.length - 1];
      if (!top || top.screen !== prev.screen || top.tab !== prev.tab || top.overlay !== prev.overlay) {
        stack.push({screen: prev.screen, tab: prev.tab, overlay: prev.overlay});
        if (stack.length > 30) {
          stack.shift();
        }
      }
      if (
        typeof window !== 'undefined' &&
        !handlingPopStateRef.current &&
        !window.location.pathname.startsWith('/console') &&
        !window.location.pathname.startsWith('/admin')
      ) {
        try {
          window.history.pushState(
            {divyantarNavDepth: stack.length},
            '',
            window.location.pathname + window.location.search
          );
        } catch {
          // Ignore sandboxed history restrictions
        }
      }
    },
    []
  );

  const goScreen = useCallback(
    (screen: ScreenId) => {
      setState((prev) => {
        if (prev.screen !== screen) {
          pushNavHistory({screen: prev.screen, tab: prev.tab, overlay: prev.overlay});
        }
        return {...prev, screen, overlay: null};
      });
    },
    [pushNavHistory]
  );

  const setTab = useCallback(
    (tab: TabId) => {
      setState((prev) => {
        if (prev.tab !== tab || prev.overlay !== null) {
          pushNavHistory({screen: prev.screen, tab: prev.tab, overlay: prev.overlay});
        }
        return {
          ...prev,
          tab,
          overlay: null,
          hasNavigatedPastFirstScreen:
            prev.hasNavigatedPastFirstScreen || prev.tab !== tab,
        };
      });
    },
    [pushNavHistory]
  );

  const openOverlay = useCallback(
    (overlay: OverlayId) => {
      setState((prev) => {
        if (prev.overlay !== overlay) {
          pushNavHistory({screen: prev.screen, tab: prev.tab, overlay: prev.overlay});
        }
        if (overlay === 'plans') {
          const inferredTab: 'sawaal' | 'reports' | 'parivaar' =
            prev.overlay === 'family'
              ? 'parivaar'
              : prev.tab === 'reports'
                ? 'reports'
                : 'sawaal';
          const inferredReturn: {tab?: TabId; overlay?: OverlayId | null} =
            prev.overlay === 'family'
              ? {overlay: 'family'}
              : {tab: prev.tab};
          return {
            ...prev,
            overlay: 'plans',
            plansInitialTab: inferredTab,
            plansReturnTarget: inferredReturn,
            hasNavigatedPastFirstScreen: true,
          };
        }
        return {
          ...prev,
          overlay,
          familyInitialView: overlay === 'family' ? 'list' : prev.familyInitialView,
          hasNavigatedPastFirstScreen: true,
        };
      });
    },
    [pushNavHistory]
  );

  const openFamilyOverlay = useCallback(
    (view: 'list' | 'add' | 'couple' = 'list') => {
      setState((prev) => {
        if (prev.overlay !== 'family') {
          pushNavHistory({screen: prev.screen, tab: prev.tab, overlay: prev.overlay});
        }
        return {
          ...prev,
          overlay: 'family',
          familyInitialView: view,
          hasNavigatedPastFirstScreen: true,
        };
      });
    },
    [pushNavHistory]
  );

  const openPlansOverlay = useCallback(
    (
      tab?: 'sawaal' | 'reports' | 'parivaar',
      returnTarget?: {tab?: TabId; overlay?: OverlayId | null}
    ) => {
      setState((prev) => {
        if (prev.overlay !== 'plans') {
          pushNavHistory({screen: prev.screen, tab: prev.tab, overlay: prev.overlay});
        }
        return {
          ...prev,
          overlay: 'plans',
          plansInitialTab:
            tab ??
            (prev.overlay === 'family'
              ? 'parivaar'
              : prev.tab === 'reports'
                ? 'reports'
                : 'sawaal'),
          plansReturnTarget:
            returnTarget ?? (prev.overlay === 'family' ? {overlay: 'family'} : {tab: prev.tab}),
          hasNavigatedPastFirstScreen: true,
        };
      });
    },
    [pushNavHistory]
  );

  const closeOverlay = useCallback(() => {
    setState((prev) => {
      const stack = navStackRef.current;
      // Pop the most recent entry that differs from current overlay
      while (stack.length > 0) {
        const entry = stack.pop()!;
        if (entry.overlay !== prev.overlay) {
          return {
            ...prev,
            screen: entry.screen,
            tab: entry.tab,
            overlay: entry.overlay,
            moneyPrefillLoop: null,
          };
        }
      }
      return {...prev, overlay: null, moneyPrefillLoop: null};
    });
  }, []);

  const goBack = useCallback(() => {
    setState((prev) => {
      const stack = navStackRef.current;
      while (stack.length > 0) {
        const entry = stack.pop()!;
        if (
          entry.screen !== prev.screen ||
          entry.tab !== prev.tab ||
          entry.overlay !== prev.overlay
        ) {
          return {
            ...prev,
            screen: entry.screen,
            tab: entry.tab,
            overlay: entry.overlay,
            moneyPrefillLoop: null,
          };
        }
      }
      if (prev.overlay !== null) {
        return {...prev, overlay: null, moneyPrefillLoop: null};
      }
      if (prev.screen === 'app' && prev.tab !== 'home') {
        return {...prev, tab: 'home', overlay: null};
      }
      if (prev.screen === 'about') {
        return {...prev, screen: 'phone', overlay: null};
      }
      if (prev.screen === 'phone' || prev.screen === 'consent' || prev.screen === 'language') {
        return {...prev, screen: 'welcome', overlay: null};
      }
      return prev;
    });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      if (
        window.location.pathname.startsWith('/console') ||
        window.location.pathname.startsWith('/admin')
      ) {
        return;
      }
      handlingPopStateRef.current = true;
      goBack();
      window.setTimeout(() => {
        handlingPopStateRef.current = false;
      }, 0);
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
    };
  }, [goBack]);

  const openTodayNote = useCallback(() => {
    setState((prev) => {
      if (prev.overlay !== 'today') {
        pushNavHistory({screen: prev.screen, tab: prev.tab, overlay: prev.overlay});
      }
      const nextCount = incrementDailyNoteOpenCount(prev.uid);
      return {
        ...prev,
        overlay: 'today',
        dailyNoteOpens: nextCount,
        dailyNoteLoading: true,
        today: {...prev.today, stage: 2},
      };
    });

    const user = getActiveAuthUser();
    if (!user) {
      setState((prev) => ({...prev, dailyNoteLoading: false}));
      return;
    }

    const chartInput =
      state.dob && state.birthPlace
        ? {
            birthDate: state.dob,
            birthTime: state.timeConfidence === 'unknown' ? null : state.tob,
            timeConfidence: state.timeConfidence,
            lat: state.birthPlace.lat,
            lng: state.birthPlace.lng,
          }
        : undefined;

    user
      .getIdToken()
      .then((idToken) =>
        api.openDailyNote(
          {
            situation: state.sit,
            pillar: state.primaryFocus,
            contextAnswers: state.ctx[state.sit],
            chartInput,
            intakeAnswers: state.intakeAnswers,
            language: state.language,
          },
          idToken
        )
      )
      .then((res) => {
        setState((prev) => ({
          ...prev,
          dailyStatus: res.status,
          dailyNoteLoading: false,
          streak: res.status.streak,
          today: {...prev.today, done: true, stage: 2},
          owned: res.status.timingCheckUnlocked ? {...prev.owned, timing: true} : prev.owned,
        }));
      })
      .catch(() => {
        setState((prev) => ({...prev, dailyNoteLoading: false}));
      });
  }, [
    state.dob,
    state.tob,
    state.timeConfidence,
    state.birthPlace,
    state.sit,
    state.primaryFocus,
    state.ctx,
    state.intakeAnswers,
    state.language,
  ]);

  const selectMood = useCallback((mood: number) => {
    if (moodTimerRef.current) window.clearTimeout(moodTimerRef.current);
    setState((prev) => ({
      ...prev,
      today: {...prev.today, mood},
    }));
  }, []);

  const submitDailyMood = useCallback(
    async (mood: MoodLabel) => {
      const user = getActiveAuthUser();
      if (!user) {
        setState((prev) => ({...prev, today: {...prev.today, done: true, stage: 3}}));
        return;
      }

      setState((prev) => ({...prev, dailyMoodSaving: true}));
      try {
        const idToken = await user.getIdToken();
        const res = await api.saveDailyMood(mood, idToken);
        setState((prev) => ({
          ...prev,
          dailyStatus: res.status,
          dailyMoodSaving: false,
          streak: res.status.streak,
          today: {...prev.today, done: true, stage: 3},
          owned: res.status.timingCheckUnlocked ? {...prev.owned, timing: true} : prev.owned,
        }));
        showToast(`Saved: feeling ${mood.toLowerCase()} today.`);
      } catch {
        setState((prev) => ({...prev, dailyMoodSaving: false}));
        showToast('Could not save your mood right now.');
      }
    },
    [showToast]
  );

  const revealTodayCard = useCallback(() => {
    setState((prev) => ({...prev, today: {...prev.today, stage: 2}}));
  }, []);

  const completeTodayNote = useCallback(() => {
    setState((prev) => ({...prev, today: {...prev.today, done: true, stage: 3}}));
  }, []);

  const closeTodayNote = useCallback(() => {
    setState((prev) => ({...prev, overlay: null}));
  }, []);

  const setName = useCallback((name: string) => {
    setState((prev) => {
      if (!prev.onboardingCompleted) saveFunnelDraft({name});
      return {...prev, name};
    });
  }, []);

  const setDob = useCallback((dob: string) => {
    setState((prev) => {
      if (!prev.onboardingCompleted) saveFunnelDraft({dob});
      return {...prev, dob};
    });
  }, []);

  const setTob = useCallback((tob: string) => {
    setState((prev) => {
      if (!prev.onboardingCompleted) saveFunnelDraft({tob});
      return {...prev, tob};
    });
  }, []);

  const setTimeConfidence = useCallback((timeConfidence: TimeConfidence) => {
    setState((prev) => {
      const nextTob = timeConfidence === 'unknown' ? '' : prev.tob;
      if (!prev.onboardingCompleted) saveFunnelDraft({timeConfidence, tob: nextTob});
      return {
        ...prev,
        timeConfidence,
        tob: nextTob,
      };
    });
  }, []);

  const setPob = useCallback((pob: string) => {
    setState((prev) => {
      const nextPlace =
        prev.birthPlace && formatBirthPlaceDisplay(prev.birthPlace) === pob
          ? prev.birthPlace
          : null;
      if (!prev.onboardingCompleted) saveFunnelDraft({pob, birthPlace: nextPlace});
      return {
        ...prev,
        pob,
        birthPlace: nextPlace,
      };
    });
  }, []);

  const setBirthPlace = useCallback((birthPlace: BirthPlace | null) => {
    setState((prev) => {
      const nextPob = birthPlace ? formatBirthPlaceDisplay(birthPlace) : prev.pob;
      if (!prev.onboardingCompleted) saveFunnelDraft({birthPlace, pob: nextPob});
      return {
        ...prev,
        birthPlace,
        pob: nextPob,
      };
    });
  }, []);

  const setSituation = useCallback((sit: SituationKey) => {
    setState((prev) => ({
      ...prev,
      sit,
      primaryFocus: mapSituationToPillarClient(sit),
    }));
  }, []);

  const setPillarRating = useCallback((pillar: PillarKey, value: number) => {
    const clamped = Math.max(1, Math.min(5, Math.round(value)));
    setState((prev) => ({
      ...prev,
      pillarRatings: {
        ...prev.pillarRatings,
        [pillar]: clamped,
      },
    }));
  }, []);

  const setPrimaryFocus = useCallback((pillar: PillarKey) => {
    setState((prev) => ({
      ...prev,
      primaryFocus: pillar,
      secondaryFocus: prev.secondaryFocus === pillar ? null : prev.secondaryFocus,
      sit: mapPillarToLegacySituationClient(pillar),
    }));
  }, []);

  const setSecondaryFocus = useCallback((pillar: PillarKey | null) => {
    setState((prev) => ({
      ...prev,
      secondaryFocus: pillar && pillar !== prev.primaryFocus ? pillar : null,
    }));
  }, []);

  const setUnsettledNote = useCallback((unsettledNote: string) => {
    setState((prev) => ({
      ...prev,
      unsettledNote: unsettledNote.slice(0, 200),
    }));
  }, []);

  const setContextOption = useCallback((qIndex: number, optionIndex: number) => {
    setState((prev) => {
      const nextSitCtx = (prev.ctx[prev.sit] ?? DEFAULT_CONTEXT.career).slice();
      nextSitCtx[qIndex] = optionIndex;
      return {
        ...prev,
        ctx: {...prev.ctx, [prev.sit]: nextSitCtx},
      };
    });
  }, []);

  const setNote = useCallback((note: string) => {
    setState((prev) => ({...prev, note}));
  }, []);

  const setIntakeAnswer = useCallback((fieldKey: string, value: string) => {
    setState((prev) => ({
      ...prev,
      intakeAnswers: {
        ...prev.intakeAnswers,
        [fieldKey]: value,
      },
    }));
  }, []);

  const setLanguage = useCallback((language: LanguageCode) => {
    const safe = normalizeLanguageCode(language);
    writeStoredLanguage(safe);
    setState((prev) => ({
      ...prev,
      language: safe,
    }));
  }, []);

  const saveLanguagePreference = useCallback(
    async (language: LanguageCode) => {
      const safe = normalizeLanguageCode(language);
      writeStoredLanguage(safe);
      setState((prev) => ({
        ...prev,
        language: safe,
        summary: null,
        yourSeason: null,
        roomsBundle: null,
        suggestedQuestionsByArea: {},
        dishaPlanBundle: null,
        familyOverview: null,
      }));

      const user = getActiveAuthUser();
      if (user) {
        try {
          const idToken = await user.getIdToken();
          await api.saveUserLanguage(safe, idToken).catch(() => {});
          const sitQuestions = state.onboarding?.contextQuestions?.[state.sit];
          const selectedIdx = state.ctx[state.sit]?.[0] ?? 0;
          const userStatus =
            state.summary?.userStatus || sitQuestions?.[0]?.options?.[selectedIdx]?.label || '';
          const [askRes, dailyRes, compassRes, dishaPlanRes, familyRes] = await Promise.all([
            api
              .getAskState(state.sit, idToken, {
                pillar: state.primaryFocus,
                language: safe,
                dob: state.dob,
                userStatus,
              })
              .catch(() => null),
            api.getDailyStatus(idToken, safe).catch(() => null),
            api.getCompassState(idToken, safe).catch(() => null),
            api.getDishaPlan(idToken, safe).catch(() => null),
            api.getFamilyOverview({language: safe}, idToken).catch(() => null),
          ]);
          setState((prev) => ({
            ...prev,
            language: safe,
            askState: askRes ?? prev.askState,
            dailyStatus: dailyRes ?? prev.dailyStatus,
            compassState: compassRes ?? prev.compassState,
            dishaPlanBundle: dishaPlanRes ?? prev.dishaPlanBundle,
            familyOverview: familyRes ?? prev.familyOverview,
            yourSeason: null,
          }));
        } catch {
          // Non-fatal
        }
      }
      showToast(getUiStrings(safe).langSavedToast);
    },
    [
      state.sit,
      state.primaryFocus,
      state.dob,
      state.ctx,
      state.onboarding,
      state.summary?.userStatus,
      showToast,
    ]
  );

  const saveAskContextAnswer = useCallback(
    async (questionId: string, answer: string, profileId?: string): Promise<{ok: boolean}> => {
      const targetProfileId = (profileId || state.selectedProfileId || 'self').trim() || 'self';
      const user = getActiveAuthUser();
      if (!user) return {ok: true};
      try {
        const idToken = await user.getIdToken();
        const res = await api.saveAskContextAnswer(
          {profileId: targetProfileId, questionId, answer},
          idToken
        );
        if (res.ok) {
          showToast(
            state.language === 'hi'
              ? 'आपका उत्तर सहेजा गया। अगले जवाब और सटीक होंगे।'
              : state.language === 'hinglish'
                ? 'Saved. Agle jawaab mein yeh dhyan rakha jayega.'
                : 'Saved. Future answers will factor this in.'
          );
        }
        return {ok: Boolean(res.ok)};
      } catch {
        return {ok: false};
      }
    },
    [state.selectedProfileId, state.language, showToast]
  );

  const setRange = useCallback((range: RangeKey) => {
    setState((prev) => ({...prev, range}));
  }, []);

  const setFit = useCallback(
    (fit: 'yes' | 'no' | 'sent') => {
      setState((prev) => ({...prev, fit}));
      if (fit === 'sent') {
        showToast('Sent to your guide. Your reading will be adjusted.');
      }
    },
    [showToast]
  );

  const submitFitFeedback = useCallback(
    async (fit: 'yes' | 'no', comment = '', fitLineOverride?: string) => {
      const nextUiState: 'yes' | 'sent' = fit === 'yes' ? 'yes' : 'sent';
      setState((prev) => ({...prev, fit: nextUiState}));
      if (nextUiState === 'sent') {
        showToast('Sent to your guide. Your reading will be adjusted.');
      }

      const user = getActiveAuthUser();
      if (!user) return;

      const sitQuestions = state.onboarding?.contextQuestions?.[state.sit];
      const selectedIdx = state.ctx[state.sit]?.[0] ?? 0;
      const derivedStatus =
        state.summary?.userStatus ||
        sitQuestions?.[0]?.options?.[selectedIdx]?.label ||
        '';

      const payload = {
        situation: state.sit,
        userStatus: derivedStatus.slice(0, 80),
        fit,
        comment: comment.trim().slice(0, 400),
        fitLine: (fitLineOverride || state.summary?.fitLine || '').slice(0, 400),
        summaryHeadline: (state.summary?.headline || '').slice(0, 180),
      };

      try {
        const idToken = await user.getIdToken();
        const res = await api.submitFeedback(payload, idToken);

        // If preview Admin SDK lacks IAM, persist directly from owner client SDK to feedback/{id}
        if (!res.persistedToFirestore) {
          const feedbackId = res.id || `fb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          await setDoc(doc(db, 'feedback', feedbackId), {
            uid: user.uid,
            ...payload,
            createdAt: serverTimestamp(),
          });
        }
      } catch {
        // Fallback direct Firestore write for authenticated owner
        try {
          const feedbackId = `fb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          await setDoc(doc(db, 'feedback', feedbackId), {
            uid: user.uid,
            ...payload,
            createdAt: serverTimestamp(),
          });
        } catch {
          // Non-blocking for UX
        }
      }
    },
    [state.sit, state.ctx, state.onboarding, state.summary, showToast]
  );

  const toggleStep = useCallback((index: number) => {
    setState((prev) => {
      const next: [boolean, boolean, boolean] = [...prev.steps] as [boolean, boolean, boolean];
      next[index] = !next[index];
      return {...prev, steps: next};
    });
  }, []);

  const togglePractice = useCallback((index: number) => {
    setState((prev) => ({
      ...prev,
      practice: index + 1 === prev.practice ? index : index + 1,
    }));
  }, []);

  const setSlot = useCallback((slotIndex: number) => {
    setState((prev) => ({...prev, slot: slotIndex}));
  }, []);

  const sendChatReply = useCallback((message: string) => {
    setState((prev) => ({...prev, chat: [message]}));
  }, []);

  const completeCall = useCallback(() => {
    setState((prev) => ({
      ...prev,
      overlay: null,
      callDone: true,
      tab: 'guide',
    }));
    showToast('Call complete. Your next step is saved.');
  }, [showToast]);

  const openEditContext = useCallback(() => {
    setState((prev) => ({...prev, overlay: null, screen: 'context'}));
  }, []);

  const submitConsent = useCallback(async () => {
    const user = getActiveAuthUser();
    let resolvedPhone = user?.phoneNumber || state.phone || '';
    if (user && !resolvedPhone) {
      try {
        const tokenRes = await user.getIdTokenResult();
        if (typeof tokenRes.claims?.verified_phone === 'string') {
          resolvedPhone = tokenRes.claims.verified_phone;
        }
      } catch {
        // ignore
      }
    }
    if (!user || !resolvedPhone) {
      throw new Error('Please sign in with your phone number first.');
    }
    const idToken = await user.getIdToken();
    const res = await api.saveOnboardingConsent(
      {language: state.language, phone: resolvedPhone},
      idToken
    );
    const profile = res.profile;
    void mirrorProfileToClientFirestore(profile);
    setState((prev) => ({
      ...prev,
      uid: profile.uid,
      phone: profile.phone,
      language: normalizeLanguageCode(profile.language ?? prev.language),
      hasConsent: true,
      consentAcceptedAt: profile.consent.acceptedAt,
      screen: profile.onboardingCompleted ? 'app' : 'about',
      tab: profile.onboardingCompleted ? 'home' : prev.tab,
    }));
  }, [state.phone, state.language]);

  const completeOnboarding = useCallback(async (): Promise<
    {ok: true} | {ok: false; error: string; errorCode?: string}
  > => {
    const getVisitorKey = (): string => {
      try {
        return window.localStorage.getItem('divyantar_visitor_key_v1') || 'client';
      } catch {
        return 'client';
      }
    };

    const logSaveFailure = (
      errorCode: string,
      httpStatus?: number,
      idToken?: string | null
    ) => {
      void api
        .trackErrorEvent(
          {
            event: 'onboarding_save_failed',
            errorCode,
            screen: 'intake',
            httpStatus,
            visitorKey: getVisitorKey(),
          },
          idToken
        )
        .catch(() => {});
    };

    const user = getActiveAuthUser();
    if (!user) {
      logSaveFailure('AUTH_REQUIRED');
      return {
        ok: false,
        errorCode: 'AUTH_REQUIRED',
        error: 'Your sign-in session expired. Please sign in again to save your details.',
      };
    }

    const validation = validateProfileFields({
      name: state.name,
      birthDate: state.dob,
      birthTime: state.timeConfidence === 'unknown' ? null : state.tob,
      timeConfidence: state.timeConfidence,
      birthPlace: state.birthPlace,
      situation: state.sit,
      contextAnswers: state.ctx[state.sit],
      note: state.note,
      intakeAnswers: state.intakeAnswers,
      language: state.language,
      primaryFocus: state.primaryFocus,
      secondaryFocus: state.secondaryFocus,
      pillarRatings: state.pillarRatings,
      unsettledNote: state.unsettledNote,
      intakeByPillar: {
        ...state.intakeByPillar,
        [state.primaryFocus]: state.intakeAnswers,
      },
    });

    if (!validation.ok) {
      const idToken = await user.getIdToken().catch(() => null);
      logSaveFailure('CLIENT_VALIDATION_ERROR', 400, idToken);
      return {ok: false, errorCode: 'CLIENT_VALIDATION_ERROR', error: validation.error};
    }

    let idToken: string | null = null;
    try {
      idToken = await user.getIdToken();
      const saveRes = await api.saveOnboardingIntake(validation.data, idToken);
      void mirrorProfileToClientFirestore(saveRes.profile);
      const compassRes = await api.getCompassState(idToken, state.language).catch(() => null);
      setState((prev) => ({
        ...hydrateFromFirestoreProfile(prev, saveRes.profile, false),
        personalContext: saveRes.personalContext,
        compassState: compassRes ?? prev.compassState,
        summary: null,
        fit: null,
        screen: 'prep',
        overlay: null,
      }));
      return {ok: true};
    } catch (err) {
      const errorCode =
        err instanceof ApiRequestError
          ? err.code
          : err instanceof Error && err.name
            ? err.name.toUpperCase()
            : 'ONBOARDING_SAVE_ERROR';
      const httpStatus = err instanceof ApiRequestError ? err.status : undefined;
      const realMessage =
        err instanceof Error && err.message.trim()
          ? err.message.trim()
          : 'Unable to reach the server to save your details. Please check your connection and try again.';
      logSaveFailure(errorCode, httpStatus, idToken);
      return {ok: false, errorCode, error: realMessage};
    }
  }, [
    state.name,
    state.dob,
    state.tob,
    state.timeConfidence,
    state.birthPlace,
    state.sit,
    state.primaryFocus,
    state.secondaryFocus,
    state.pillarRatings,
    state.unsettledNote,
    state.intakeByPillar,
    state.ctx,
    state.note,
    state.intakeAnswers,
    state.language,
  ]);

  const setHelpIntent = useCallback((intent: HelpIntentKey | null) => {
    setState((prev) => ({...prev, helpIntent: intent}));
  }, []);

  const loadFirstReading = useCallback(async (): Promise<
    {ok: true; reading: FirstReadingResponse} | {ok: false; error: string}
  > => {
    if (!state.birthPlace) {
      return {ok: false, error: 'Please pick your birth place from the suggestions list.'};
    }
    setState((prev) => ({...prev, firstReadingLoading: true}));
    try {
      const activeUser = getActiveAuthUser();
      const idToken = activeUser ? await activeUser.getIdToken().catch(() => null) : null;
      const res = await api.getFirstReading(
        {
          name: state.name.trim(),
          birthDate: state.dob.trim(),
          birthTime: state.timeConfidence === 'unknown' ? null : state.tob.trim() || null,
          timeConfidence: state.timeConfidence,
          birthPlace: state.birthPlace,
          language: state.language,
        },
        idToken
      );
      setState((prev) => ({
        ...prev,
        firstReading: res.reading,
        firstReadingLoading: false,
        screen: 'first_reading',
      }));
      return {ok: true, reading: res.reading};
    } catch (err) {
      setState((prev) => ({...prev, firstReadingLoading: false}));
      const msg =
        err instanceof Error && err.message.trim()
          ? err.message.trim()
          : 'Could not calculate your first reading right now. Please check your birth details.';
      return {ok: false, error: msg};
    }
  }, [state.name, state.dob, state.tob, state.timeConfidence, state.birthPlace, state.language]);

  const completePhase4Onboarding = useCallback(
    async (options?: {
      helpIntent?: HelpIntentKey | null;
      primaryFocus?: PillarKey;
      initialQuestion?: string;
      note?: string;
    }): Promise<{ok: true} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) {
        return {
          ok: false,
          error: 'Your sign-in session expired. Please sign in again to continue.',
        };
      }
      if (!state.birthPlace) {
        return {ok: false, error: 'Please pick your birth place first.'};
      }

      const resolvedFocus: PillarKey = options?.primaryFocus ?? state.primaryFocus ?? 'dharma';
      const resolvedSit: SituationKey = mapPillarToLegacySituationClient(resolvedFocus);
      const trimmedQ = (options?.initialQuestion ?? '').trim().slice(0, 280);
      const trimmedNote = (options?.note ?? trimmedQ ?? state.note ?? '').trim().slice(0, 90);
      const chosenIntent = options?.helpIntent ?? state.helpIntent ?? undefined;

      try {
        const idToken = await user.getIdToken();
        if (!state.hasConsent) {
          await api
            .saveOnboardingConsent(
              {language: state.language, phone: state.phone || user.phoneNumber || ''},
              idToken
            )
            .catch(() => {});
        }
        const saveRes = await api.saveOnboardingIntake(
          {
            name: state.name.trim(),
            birthDate: state.dob.trim(),
            birthTime: state.timeConfidence === 'unknown' ? null : state.tob.trim() || null,
            timeConfidence: state.timeConfidence,
            birthPlace: state.birthPlace,
            situation: resolvedSit,
            primaryFocus: resolvedFocus,
            secondaryFocus: null,
            note: trimmedNote,
            ...(chosenIntent ? {helpIntent: chosenIntent} : {}),
            language: state.language,
            markOnboardingCompleted: true,
          },
          idToken
        );
        writeStoredLanguage(state.language);
        await mirrorProfileToClientFirestore(saveRes.profile);
        const [compassRes, dishaRes] = await Promise.all([
          api.getCompassState(idToken, state.language).catch(() => null),
          api.getDishaPlan(idToken, state.language).catch(() => null),
        ]);
        setState((prev) => ({
          ...hydrateFromFirestoreProfile(prev, saveRes.profile, false),
          personalContext: saveRes.personalContext,
          compassState: compassRes ?? prev.compassState,
          dishaPlanBundle: dishaRes ?? prev.dishaPlanBundle,
          helpIntent: chosenIntent ?? prev.helpIntent,
          screen: 'app',
          tab: 'ask',
          overlay: null,
          pendingAskQuestion: trimmedQ || null,
          askDraft: trimmedQ || prev.askDraft,
        }));
        clearFunnelDraft();
        return {ok: true};
      } catch (err) {
        const msg =
          err instanceof Error && err.message.trim()
            ? err.message.trim()
            : 'Unable to save your details right now. Please try again.';
        return {ok: false, error: msg};
      }
    },
    [
      state.name,
      state.dob,
      state.tob,
      state.timeConfidence,
      state.birthPlace,
      state.primaryFocus,
      state.note,
      state.helpIntent,
      state.language,
    ]
  );

  const saveProfileEdits = useCallback(
    async (
      input: ProfileValidationInput
    ): Promise<{ok: true} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) {
        return {ok: false, error: 'Please sign in to save changes.'};
      }

      const validation = validateProfileFields(input);
      if (!validation.ok) {
        return {ok: false, error: validation.error};
      }

      try {
        const idToken = await user.getIdToken();
        const savedRes = await api.saveProfileUpdate(validation.data, idToken);
        if (validation.data.language) {
          writeStoredLanguage(validation.data.language);
        }
        void mirrorProfileToClientFirestore(savedRes.profile);
        setState((prev) => ({
          ...hydrateFromFirestoreProfile(prev, savedRes.profile, true),
          personalContext: savedRes.personalContext,
          chart: null,
          summary: null,
          pack: null,
          compassState: null,
          dishaPlanBundle: null,
          suggestedQuestionsByArea: {},
          fit: null,
          overlay: prev.overlay,
        }));
        // Recompute chart, Disha, and compass cleanly after profile/birth edits
        if (savedRes.profile.birthDate && savedRes.profile.birthPlace) {
          const nextLang = savedRes.profile.language ?? 'hinglish';
          void Promise.all([
            api
              .computeUserChart(
                {
                  birthDate: savedRes.profile.birthDate,
                  birthTime:
                    savedRes.profile.timeConfidence === 'unknown'
                      ? null
                      : (savedRes.profile.birthTime ?? null),
                  timeConfidence: savedRes.profile.timeConfidence ?? 'unknown',
                  lat: savedRes.profile.birthPlace.lat,
                  lng: savedRes.profile.birthPlace.lng,
                },
                idToken
              )
              .then((chartRes) => {
                setState((prev) => ({...prev, chart: chartRes.chart}));
              })
              .catch(() => {}),
            api
              .getCompassState(idToken, nextLang)
              .then((c) => setState((prev) => ({...prev, compassState: c})))
              .catch(() => {}),
            api
              .getDishaPlan(idToken, nextLang)
              .then((d) => setState((prev) => ({...prev, dishaPlanBundle: d})))
              .catch(() => {}),
          ]);
        }
        showToast('Profile details saved.');
        return {ok: true};
      } catch (err) {
        const msg =
          err instanceof Error && err.message.trim()
            ? err.message.trim()
            : 'Unable to save profile changes right now.';
        return {ok: false, error: msg};
      }
    },
    [showToast]
  );

  const changePhoneNumber = useCallback(
    async (payload: {
      phone: string;
      code: string;
      defaultDialCode?: string;
    }): Promise<{ok: true; phone: string} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) {
        return {ok: false, error: 'Please sign in first.'};
      }
      try {
        const idToken = await user.getIdToken();
        const res = await api.changeUserPhone(payload, idToken);
        if (res.profile) {
          void mirrorProfileToClientFirestore(res.profile);
        }
        setState((prev) => ({
          ...prev,
          phone: res.phone,
        }));
        showToast('Mobile number updated.');
        return {ok: true, phone: res.phone};
      } catch (err) {
        const msg =
          err instanceof Error && err.message.trim()
            ? err.message.trim()
            : 'Could not update mobile number right now.';
        return {ok: false, error: msg};
      }
    },
    [showToast]
  );

  const deleteAccountAndData = useCallback(
    async (reauth?: {
      reauthIdToken?: string;
      reauthMode?: 'firebase_sms' | 'static_code';
      code?: string;
    }) => {
      const user = getActiveAuthUser();
      if (!user) return;
      const deletedUid = user.uid;
      const idToken = await user.getIdToken();
      await api.deleteAllAccountData(idToken, reauth);
      if (!user.isBetaTokenSession) {
        await deleteAllUserData(deletedUid).catch(() => {});
      }
    clearStoredBetaSession();
    markAccountDeletedInClient(deletedUid);
    await clearAllClientStorageAndCaches({deletedUid});
    autoPackAttemptedUidRef.current = null;
    setState((prev) => ({
      ...prev,
      uid: null,
      phone: null,
      hasConsent: false,
      consentAcceptedAt: null,
      onboardingCompleted: false,
      name: '',
      dob: '',
      tob: '',
      timeConfidence: 'exact',
      pob: '',
      birthPlace: null,
      sit: 'career',
      primaryFocus: 'dharma',
      secondaryFocus: null,
      activeHomeTab: 'dharma',
      pillarRatings: {...DEFAULT_PILLAR_RATINGS},
      unsettledNote: '',
      intakeByPillar: {},
      ctx: cloneDefaultContext(),
      note: '',
      intakeAnswers: {},
      incomeSources: [],
      dependents: [],
      biggestWorries: [],
      contextMultiAnswers: {},
      firstReading: null,
      firstReadingLoading: false,
      helpIntent: null,
      todayMoments: [],
      momentSafetyResponse: null,
      momentError: null,
      suggestedQuestionsByArea: {},
      pricingConfig: null,
      paid: false,
      entitlement: null,
      pack: null,
      pastPacks: [],
      packGenerating: false,
      packError: null,
      callRequest: null,
      dailyStatus: null,
      askState: null,
      askCurrentRecord: null,
      askQuotaExceeded: false,
      askQuotaMessage: null,
      askLastCached: false,
      reportFeedback: {},
      compassState: null,
      dishaPlanBundle: null,
      yourSeason: null,
      yourSeasonLoading: false,
      personalContext: null,
      focusSwitching: false,
      today: {stage: 2, mood: null, done: false},
      streak: 0,
      overlay: null,
      chart: null,
      chartLoading: false,
      summary: null,
      summaryLoading: false,
      summaryError: null,
      fit: null,
      roomsBundle: null,
      roomsLoading: false,
      reportPreview: null,
      reportPreviewLoading: false,
      moneyPrefillDate: null,
      screen: 'welcome',
      tab: 'home',
    }));
    showToast('Your account and data have been deleted.');
  }, [showToast]);

  const signOutUser = useCallback(async () => {
    const user = getActiveAuthUser();
    if (user) {
      try {
        const idToken = await user.getIdToken();
        await api.signOutCleanup(idToken);
      } catch {
        // Best-effort server cache invalidation on sign-out
      }
    }
    clearStoredBetaSession();
    writeStoredSelectedProfileId('self');
    await clearAllClientStorageAndCaches();
    await signOut(auth).catch(() => {});
    setState((prev) => ({
      ...prev,
      uid: null,
      phone: null,
      roomsBundle: null,
      roomsLoading: false,
      reportPreview: null,
      reportPreviewLoading: false,
      moneyPrefillDate: null,
      selectedProfileId: 'self',
      familyOverview: null,
      screen: 'welcome',
      tab: 'home',
    }));
    showToast('Signed out.');
  }, [showToast]);

  // Everything in Divyantar is free — keep openPay as a calm no-paywall route helper
  const openPay = useCallback(
    (item: PayItemKey) => {
      if (item === 'guide' || item === 'session' || item === 'circle') {
        setState((prev) => ({...prev, tab: 'guide', overlay: null, pay: null}));
        showToast('Guide conversations are free — request a time slot anytime.');
      } else if (item === 'plan') {
        setState((prev) => ({...prev, paid: true, tab: 'plan', overlay: null, pay: null}));
      } else if (item === 'year' || item === 'match' || item === 'timing') {
        setState((prev) => ({
          ...prev,
          owned: {...prev.owned, [item]: true},
          pay: null,
        }));
        showToast('Included free in your Apni Disha.');
      } else {
        setState((prev) => ({...prev, pay: null}));
      }
    },
    [showToast]
  );

  const cancelPay = useCallback(() => {
    payTimersRef.current.forEach((id) => window.clearTimeout(id));
    payTimersRef.current = [];
    setState((prev) => ({...prev, pay: null}));
  }, []);

  const setPayMethod = useCallback((method: number) => {
    setState((prev) => (prev.pay ? {...prev, pay: {...prev.pay, method}} : prev));
  }, []);

  const applyPaidOutcome = useCallback(
    (item: PayItemKey, currentSlot: number) => {
      switch (item) {
        case 'plan':
          setState((prev) => ({...prev, paid: true, tab: 'plan', pay: null}));
          showToast('Plan unlocked. Your guide has reviewed it.');
          break;
        case 'guide':
          setState((prev) => ({...prev, booked: true, pay: null}));
          showToast(`Booked for ${SLOTS[currentSlot] || SLOTS[0]}.`);
          break;
        case 'circle':
          setState((prev) => ({
            ...prev,
            member: true,
            callDone: true,
            paid: true,
            tab: 'home',
            overlay: null,
            pay: null,
          }));
          showToast('Welcome to Guide Circle.');
          break;
        case 'asks':
          setState((prev) => ({
            ...prev,
            ask: {...prev.ask, extra: 5},
            tab: 'ask',
            pay: null,
          }));
          showToast('5 questions added.');
          break;
        case 'session':
          setState((prev) => ({...prev, sessionBooked: true, pay: null}));
          showToast('Decision Session booked. Your guide will confirm the time.');
          break;
        default: {
          const reportKey = item as ReportKey;
          setState((prev) => ({
            ...prev,
            owned: {...prev.owned, [reportKey]: true},
            pay: null,
          }));
          showToast('Report added. Ready within a day.');
          break;
        }
      }
    },
    [showToast]
  );

  const confirmPay = useCallback(() => {
    if (!state.pay) return;
    const {item} = state.pay;
    const currentSlot = state.slot;

    setState((prev) => (prev.pay ? {...prev, pay: {...prev.pay, stage: 'wait'}} : prev));

    const t1 = window.setTimeout(() => {
      setState((prev) => (prev.pay ? {...prev, pay: {...prev.pay, stage: 'done'}} : prev));
      const t2 = window.setTimeout(() => {
        applyPaidOutcome(item, currentSlot);
      }, 1100);
      payTimersRef.current.push(t2);
    }, 900);
    payTimersRef.current.push(t1);
  }, [state.pay, state.slot, applyPaidOutcome]);

  const generateUserClarityPack = useCallback(async (): Promise<ClarityPackRecord | null> => {
    const user = getActiveAuthUser();
    if (!user || !state.dob || !state.birthPlace) {
      setState((prev) => ({
        ...prev,
        packGenerating: false,
        packError: 'Please complete your birth details in Profile first.',
      }));
      return null;
    }

    setState((prev) => ({
      ...prev,
      packGenerating: true,
      packError: null,
    }));

    try {
      const idToken = await user.getIdToken();
      const res = await api.generateClarityPack(
        {
          birthDate: state.dob,
          birthTime: state.timeConfidence === 'unknown' ? null : state.tob,
          timeConfidence: state.timeConfidence,
          lat: state.birthPlace.lat,
          lng: state.birthPlace.lng,
          situation: state.sit,
          pillar: state.primaryFocus,
          contextAnswers: state.ctx[state.sit],
          note: state.note,
          userName: state.name,
          intakeAnswers: state.intakeAnswers,
          language: state.language,
        },
        idToken
      );

      setState((prev) => {
        const mergedPacks = [
          res.pack,
          ...prev.pastPacks.filter((p) => p.id !== res.pack.id),
        ];
        return {
          ...prev,
          pack: res.pack,
          pastPacks: mergedPacks,
          packGenerating: false,
          packError: null,
          paid: true,
        };
      });
      return res.pack;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to prepare your report.';
      setState((prev) => ({
        ...prev,
        packGenerating: false,
        packError: msg,
      }));
      return null;
    }
  }, [
    state.dob,
    state.tob,
    state.timeConfidence,
    state.birthPlace,
    state.sit,
    state.primaryFocus,
    state.ctx,
    state.note,
    state.name,
    state.intakeAnswers,
    state.language,
  ]);

  const unlockWithTestMode = useCallback(
    async (
      product: ClarityProductKey
    ): Promise<{ok: true} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) {
        return {ok: false, error: 'Please sign in first to unlock.'};
      }

      try {
        const idToken = await user.getIdToken();
        const unlockRes = await api.testUnlockOrder(product, idToken);

        if (product === 'guide_call') {
          setState((prev) => ({
            ...prev,
            entitlement: unlockRes.entitlement,
            pay: null,
            tab: 'guide',
          }));
          showToast('Guide call unlocked. Choose your preferred times below.');
          return {ok: true};
        }

        setState((prev) => ({
          ...prev,
          entitlement: unlockRes.entitlement,
          paid: true,
          pay: null,
          tab: 'plan',
          packGenerating: true,
          packError: null,
        }));
        showToast('Payment confirmed. Preparing your report…');

        // Trigger server-only Clarity Pack pipeline immediately
        await generateUserClarityPack();
        return {ok: true};
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Test unlock failed.';
        return {ok: false, error: msg};
      }
    },
    [generateUserClarityPack, showToast]
  );

  const refreshUserPack = useCallback(async (): Promise<ClarityPackRecord | null> => {
    const user = getActiveAuthUser();
    if (!user) return null;
    try {
      const idToken = await user.getIdToken();
      const res = await api.getLatestPack(idToken);
      setState((prev) => ({
        ...prev,
        pack: res.pack,
        paid: Boolean(res.pack || prev.entitlement?.clarityPack || prev.paid),
      }));
      return res.pack;
    } catch {
      return null;
    }
  }, []);

  const testingOpenReport = state.testingOpenReport;

  // In family-and-friends open-report mode, automatically generate & release the full Clarity Pack
  // for returning onboarded users who don't have one yet.
  useEffect(() => {
    if (!testingOpenReport) return;
    if (state.screen !== 'app' || !state.onboardingCompleted || !state.uid) return;
    if (!state.dob || !state.birthPlace) return;
    if (state.timeConfidence !== 'unknown' && !/^([01]\d|2[0-3]):([0-5]\d)$/.test(state.tob)) return;
    if (state.pack || state.packGenerating) return;
    if (autoPackAttemptedUidRef.current === state.uid) return;

    autoPackAttemptedUidRef.current = state.uid;
    void generateUserClarityPack();
  }, [
    testingOpenReport,
    state.screen,
    state.onboardingCompleted,
    state.uid,
    state.dob,
    state.tob,
    state.timeConfidence,
    state.birthPlace,
    state.pack,
    state.packGenerating,
    generateUserClarityPack,
  ]);

  const submitSectionFeedback = useCallback(
    async (
      section: ReportFeedbackSection,
      rating: ReportFeedbackRating,
      comment = ''
    ): Promise<{ok: true; record: ReportFeedbackRecord} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      const packId = state.pack?.id;
      if (!user || !packId) {
        return {ok: false, error: 'Your report is still loading. Please try again in a moment.'};
      }

      const trimmedComment = comment.trim().slice(0, 300);
      const id = `rfb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const optimistic: ReportFeedbackRecord = {
        id,
        uid: user.uid,
        packId,
        section,
        rating,
        comment: trimmedComment,
        createdAt: new Date().toISOString(),
      };

      setState((prev) => ({
        ...prev,
        reportFeedback: {
          ...prev.reportFeedback,
          [section]: optimistic,
        },
      }));

      try {
        const idToken = await user.getIdToken();
        const res = await api.submitReportFeedback(
          {id, packId, section, rating, comment: trimmedComment},
          idToken
        );

        // If preview server Admin SDK lacks write IAM, also write directly via owner client SDK
        if (!res.persistedToFirestore) {
          await setDoc(doc(db, 'reportFeedback', res.record.id), {
            uid: user.uid,
            packId,
            section,
            rating,
            comment: trimmedComment,
            createdAt: serverTimestamp(),
          }).catch(() => {});
        }

        setState((prev) => ({
          ...prev,
          reportFeedback: {
            ...prev.reportFeedback,
            [section]: res.record,
          },
        }));
        showToast('Thank you — your feedback is saved.');
        return {ok: true, record: res.record};
      } catch (err) {
        // Fallback direct owner Firestore write
        try {
          await setDoc(doc(db, 'reportFeedback', id), {
            uid: user.uid,
            packId,
            section,
            rating,
            comment: trimmedComment,
            createdAt: serverTimestamp(),
          });
          showToast('Thank you — your feedback is saved.');
          return {ok: true, record: optimistic};
        } catch {
          const msg = err instanceof Error ? err.message : 'Could not save feedback right now.';
          showToast(msg);
          return {ok: false, error: msg};
        }
      }
    },
    [state.pack?.id, showToast]
  );

  const submitCallRequest = useCallback(
    async (payload: {
      windows: CallTimeWindow[];
      language: CallLanguage;
      question: string;
      topic?: string | null;
      birthDetails: CallBirthDetails;
    }): Promise<{ok: true; callRequest: CallRequestRecord} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) {
        return {
          ok: false,
          error:
            state.language === 'hi'
              ? 'कॉल बुक करने के लिए पहले साइन इन करें।'
              : state.language === 'hinglish'
                ? 'Call book karne ke liye pehle sign in karein.'
                : 'Please sign in first to book a call.',
        };
      }
      try {
        const idToken = await user.getIdToken();
        const res = await api.createCallRequest(
          {
            packId: state.pack?.id ?? null,
            userName: payload.birthDetails.name || state.name,
            windows: payload.windows,
            language: payload.language,
            question: payload.question,
            topic: payload.topic ?? null,
            birthDetails: payload.birthDetails,
          },
          idToken
        );

        // callRequests is server-write-only (Admin SDK via POST /api/calls/request)
        setState((prev) => ({
          ...prev,
          callRequest: res.callRequest,
          booked: true,
        }));
        const okMsg =
          state.language === 'hi'
            ? 'आपका 30 मिनट का सत्र बुक हो गया है।'
            : state.language === 'hinglish'
              ? 'Aapka 30-minute session book ho gaya hai.'
              : 'Your 30-minute session is booked.';
        showToast(okMsg);
        return {ok: true, callRequest: res.callRequest};
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to send call request.';
        return {ok: false, error: msg};
      }
    },
    [state.pack?.id, state.name, state.language, showToast]
  );

  const payAndBookAstrologerCall = useCallback(
    async (payload: {
      windows: CallTimeWindow[];
      language: CallLanguage;
      question: string;
      topic?: string | null;
      birthDetails: CallBirthDetails;
    }): Promise<
      {ok: true; callRequest: CallRequestRecord} | {ok: false; error: string; outcome?: 'cancelled' | 'failed'}
    > => {
      const user = getActiveAuthUser();
      if (!user) {
        return {
          ok: false,
          error:
            state.language === 'hi'
              ? 'कॉल बुक करने के लिए पहले साइन इन करें।'
              : state.language === 'hinglish'
                ? 'Call book karne ke liye pehle sign in karein.'
                : 'Please sign in first to book a call.',
        };
      }
      try {
        const idToken = await user.getIdToken();
        const visitorKey = state.uid || 'anon';
        const order = await api.createRazorpayOrder(
          {
            productId: 'session_astrologer',
            callBookingDraft: {
              windows: payload.windows,
              language: payload.language,
              question: payload.question,
              topic: payload.topic ?? null,
              userName: payload.birthDetails.name || state.name,
              packId: state.pack?.id ?? null,
              birthDetails: payload.birthDetails,
            },
          },
          idToken
        );

        const {openRazorpayCheckout} = await import('../lib/razorpayCheckout');
        const openValueInr = Math.round((order.amount || 0) / 100) || 1000;
        trackAnalyticsEvent('checkout_open', {
          item_key: 'session_astrologer',
          value: openValueInr,
          currency: 'INR',
        });
        void api.trackFunnelEvent('checkout_started', visitorKey, idToken).catch(() => {});
        void api.trackFunnelEvent('checkout_open', visitorKey, idToken).catch(() => {});

        const outcome = await openRazorpayCheckout(order);
        if (outcome.outcome === 'cancelled') {
          void api.trackFunnelEvent('payment_failed', visitorKey, idToken).catch(() => {});
          const msg =
            state.language === 'hi'
              ? 'भुगतान पूरा नहीं हुआ। कोई शुल्क नहीं कटा और आपकी जानकारी सुरक्षित है।'
              : state.language === 'hinglish'
                ? 'Payment poora nahi hua. Koi charge nahi kata aur aapki details save hain.'
                : 'Payment was not completed. Nothing was charged and your details are still saved here.';
          showToast(msg);
          return {ok: false, error: msg, outcome: 'cancelled'};
        }

        if (outcome.outcome === 'failed') {
          void api.trackFunnelEvent('payment_failed', visitorKey, idToken).catch(() => {});
          const msg =
            state.language === 'hi'
              ? 'भुगतान असफल रहा। आपकी जानकारी सुरक्षित है, कृपया फिर से प्रयास करें।'
              : state.language === 'hinglish'
                ? 'Payment fail ho gaya. Aapki details save hain, aap phir se try kar sakte hain.'
                : 'Payment failed. Your details are still saved here so you can try again.';
          showToast(msg);
          return {ok: false, error: msg, outcome: 'failed'};
        }

        try {
          const verified = await api.verifyRazorpayPayment(outcome.response, idToken);
          const paidValueInr = verified.purchase?.amountInr ?? openValueInr;
          const verifiedEventId =
            verified.metaEventId ||
            verified.purchase?.razorpayPaymentId ||
            outcome.response.razorpay_payment_id;
          trackAnalyticsEvent('payment_success', {
            item_key: 'session_astrologer',
            value: paidValueInr,
            currency: 'INR',
            ...(verifiedEventId ? {meta_event_id: verifiedEventId} : {}),
          });
          void api.trackFunnelEvent('payment_success', visitorKey, idToken).catch(() => {});

          let confirmedCall = verified.callRequest ?? null;
          if (!confirmedCall) {
            const latest = await api.getLatestCallRequest(idToken).catch(() => ({callRequest: null}));
            confirmedCall = latest.callRequest ?? null;
          }
          if (!confirmedCall) {
            const created = await api.createCallRequest(
              {
                packId: state.pack?.id ?? null,
                userName: payload.birthDetails.name || state.name,
                windows: payload.windows,
                language: payload.language,
                question: payload.question,
                topic: payload.topic ?? null,
                birthDetails: payload.birthDetails,
                purchaseId: order.purchaseId,
                paymentOrderId: order.orderId,
              },
              idToken
            );
            confirmedCall = created.callRequest;
          }

          setState((prev) => ({
            ...prev,
            callRequest: confirmedCall,
            booked: true,
            ...(prev.billingCatalog && verified.state
              ? {
                  billingCatalog: {
                    ...prev.billingCatalog,
                    state: verified.state,
                  },
                }
              : {}),
          }));
          void api
            .getBillingCatalog(idToken)
            .then((catalog) => setState((prev) => ({...prev, billingCatalog: catalog})))
            .catch(() => {});

          const okMsg =
            state.language === 'hi'
              ? 'आपका 30 मिनट का सत्र बुक हो गया है। ₹1,000 का भुगतान सफल रहा।'
              : state.language === 'hinglish'
                ? 'Aapka 30-minute session book ho gaya hai. ₹1,000 payment confirm ho gaya.'
                : 'Your 30-minute session is booked. INR 1,000 paid.';
          showToast(okMsg);
          return {ok: true, callRequest: confirmedCall};
        } catch {
          showToast(
            state.language === 'hi'
              ? 'भुगतान की पुष्टि हो रही है...'
              : state.language === 'hinglish'
                ? 'Payment confirm ho raha hai...'
                : 'Confirming your payment...'
          );
          const pollDeadline = Date.now() + 60_000;
          while (Date.now() < pollDeadline) {
            await new Promise((resolve) => window.setTimeout(resolve, 3000));
            try {
              const statusRes = await api.getBillingPurchase(order.purchaseId, idToken);
              if (statusRes.purchase.status === 'paid') {
                const paidValueInr = statusRes.purchase.amountInr ?? openValueInr;
                const fallbackPayEventId =
                  statusRes.purchase.razorpayPaymentId || outcome.response.razorpay_payment_id;
                trackAnalyticsEvent('payment_success', {
                  item_key: 'session_astrologer',
                  value: paidValueInr,
                  currency: 'INR',
                  ...(fallbackPayEventId ? {meta_event_id: fallbackPayEventId} : {}),
                });
                void api.trackFunnelEvent('payment_success', visitorKey, idToken).catch(() => {});
                let confirmedCall = (await api.getLatestCallRequest(idToken).catch(() => ({callRequest: null}))).callRequest;
                if (!confirmedCall) {
                  const created = await api.createCallRequest(
                    {
                      packId: state.pack?.id ?? null,
                      userName: payload.birthDetails.name || state.name,
                      windows: payload.windows,
                      language: payload.language,
                      question: payload.question,
                      topic: payload.topic ?? null,
                      birthDetails: payload.birthDetails,
                      purchaseId: order.purchaseId,
                      paymentOrderId: order.orderId,
                    },
                    idToken
                  );
                  confirmedCall = created.callRequest;
                }
                setState((prev) => ({
                  ...prev,
                  callRequest: confirmedCall,
                  booked: true,
                }));
                const okMsg =
                  state.language === 'hi'
                    ? 'आपका 30 मिनट का सत्र बुक हो गया है। ₹1,000 का भुगतान सफल रहा।'
                    : state.language === 'hinglish'
                      ? 'Aapka 30-minute session book ho gaya hai. ₹1,000 payment confirm ho gaya.'
                      : 'Your 30-minute session is booked. INR 1,000 paid.';
                showToast(okMsg);
                return {ok: true, callRequest: confirmedCall};
              }
              if (statusRes.purchase.status === 'failed') {
                void api.trackFunnelEvent('payment_failed', visitorKey, idToken).catch(() => {});
                const failMsg =
                  state.language === 'hi'
                    ? 'भुगतान असफल रहा। आपकी जानकारी सुरक्षित है, कृपया फिर से प्रयास करें।'
                    : state.language === 'hinglish'
                      ? 'Payment fail ho gaya. Aapki details save hain, aap phir se try kar sakte hain.'
                      : 'Payment failed. Your details are still saved here so you can try again.';
                showToast(failMsg);
                return {ok: false, error: failMsg, outcome: 'failed'};
              }
            } catch {
              // Keep polling until deadline
            }
          }
          const pendingMsg =
            state.language === 'hi'
              ? 'भुगतान की पुष्टि में थोड़ा समय लग रहा है। कुछ देर बाद दोबारा देखें।'
              : state.language === 'hinglish'
                ? 'Payment confirmation mein thoda samay lag raha hai. Thodi der baad dobara dekhein.'
                : 'Payment confirmation is still pending. Please check back in a moment.';
          showToast(pendingMsg);
          return {ok: false, error: pendingMsg, outcome: 'failed'};
        }
      } catch (err) {
        const msg =
          err instanceof Error && err.message.trim()
            ? err.message
            : state.language === 'hi'
              ? 'अभी भुगतान शुरू नहीं हो सका। आपकी जानकारी सुरक्षित है, कृपया फिर से प्रयास करें।'
              : state.language === 'hinglish'
                ? 'Abhi payment start nahi ho saka. Aapki details save hain, aap phir se try kar sakte hain.'
                : 'Unable to start payment right now. Your details are saved so you can try again.';
        return {ok: false, error: msg, outcome: 'failed'};
      }
    },
    [state.pack?.id, state.name, state.uid, state.language, showToast]
  );

  const refreshCallRequest = useCallback(async (): Promise<CallRequestRecord | null> => {
    const user = getActiveAuthUser();
    if (!user) return null;
    try {
      const idToken = await user.getIdToken();
      const res = await api.getLatestCallRequest(idToken);
      setState((prev) => ({...prev, callRequest: res.callRequest}));
      return res.callRequest;
    } catch {
      return null;
    }
  }, []);

  const enableDailyPushNotifications = useCallback(async (): Promise<
    {ok: true} | {ok: false; error: string}
  > => {
    const user = getActiveAuthUser();
    if (!user || !state.pushConfig.enabled || !state.pushConfig.vapidKey) {
      return {ok: false, error: 'Notifications are not configured yet.'};
    }
    const idToken = await user.getIdToken();
    const res = await enableDailyNotePush(
      user.uid,
      state.pushConfig.vapidKey,
      idToken,
      state.language
    );
    if (res.ok) {
      setState((prev) => ({...prev, pushOptedIn: true, pushPromptDismissed: true}));
      showToast('Daily 8:00 AM note reminders enabled.');
      return {ok: true};
    }
    return res;
  }, [state.pushConfig.enabled, state.pushConfig.vapidKey, state.language, showToast]);

  const dismissDailyPushPrompt = useCallback(() => {
    dismissPushPrompt(state.uid);
    setState((prev) => ({...prev, pushPromptDismissed: true}));
  }, [state.uid]);

  const toggleClarityPackStep = useCallback(
    async (stepIndex: number) => {
      const currentPack = state.pack;
      const user = getActiveAuthUser();
      if (!currentPack || currentPack.status !== 'released' || !user) return;
      if (stepIndex < 0 || stepIndex > 4) return;

      const nextDone = !currentPack.stepCompletions[stepIndex];
      const nextCompletions = [...currentPack.stepCompletions] as [
        boolean,
        boolean,
        boolean,
        boolean,
        boolean,
      ];
      nextCompletions[stepIndex] = nextDone;

      const optimisticPack: ClarityPackRecord = {
        ...currentPack,
        stepCompletions: nextCompletions,
        plan: {
          ...currentPack.plan,
          sevenDayPlan: currentPack.plan.sevenDayPlan.map((step, idx) =>
            idx === stepIndex ? {...step, done: nextDone} : step
          ) as ClarityPackRecord['plan']['sevenDayPlan'],
        },
      };

      setState((prev) => ({...prev, pack: optimisticPack}));

      try {
        const idToken = await user.getIdToken();
        const res = await api.togglePackStep(currentPack.id, stepIndex, nextDone, idToken);
        setState((prev) => ({...prev, pack: res.pack}));

        if (!res.persistedToFirestore) {
          // Persist directly via client Firestore SDK under owner-only released-pack rule
          await updateDoc(doc(db, 'packs', currentPack.id), {
            stepCompletions: nextCompletions,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
      } catch {
        // Fallback direct owner Firestore update
        await updateDoc(doc(db, 'packs', currentPack.id), {
          stepCompletions: nextCompletions,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    },
    [state.pack]
  );

  const refreshAskState = useCallback(async () => {
    const user = getActiveAuthUser();
    if (!user) return;
    try {
      const idToken = await user.getIdToken();
      const sitQuestions = state.onboarding?.contextQuestions?.[state.sit] ?? [];
      const sitCtx = state.ctx[state.sit] ?? [];
      const userStatus =
        state.summary?.userStatus || sitQuestions[0]?.options?.[sitCtx[0]]?.label || '';
      const contextChips = sitQuestions
        .map((q, idx) => q.options[sitCtx[idx]]?.chip)
        .filter((c): c is string => Boolean(c));
      const res = await api.getAskState(state.sit, idToken, {
        pillar: state.primaryFocus,
        language: state.language,
        dob: state.dob,
        userStatus,
        contextChips,
      });
      setState((prev) => ({
        ...prev,
        askState: res,
        askQuotaExceeded: res.freeUsedToday,
        ask: {...prev.ask, used: res.freeUsedToday},
      }));
    } catch {
      // Non-fatal
    }
  }, [
    state.sit,
    state.primaryFocus,
    state.language,
    state.dob,
    state.ctx,
    state.onboarding,
    state.summary?.userStatus,
  ]);

  const selectAskHistoryItem = useCallback((record: AskRecord) => {
    setState((prev) => ({
      ...prev,
      askCurrentRecord: record,
      askLastCached: false,
    }));
  }, []);

  const askQuestion = useCallback(
    async (
      question: string,
      suggestionIndex: number,
      inputSource: 'chip' | 'typed' = 'typed',
      extras?: {
        partnerChartInput?: ChartInput;
        childChartInput?: ChartInput;
        fallbackId?: string | null;
        forProfileId?: string;
      }
    ) => {
      const trimmed = question.trim();
      if (!trimmed) {
        showToast('Type a question, or tap one below.');
        return;
      }
      if (trimmed.length > 280) {
        showToast('Please keep your question under 280 characters.');
        return;
      }

      const activePillar: PillarKey = state.activeHomeTab || state.primaryFocus || 'dharma';
      const sit = normalizeSituationKey(mapPillarToLegacySituationClient(activePillar), state.sit);
      const ctx = state.ctx[sit] ?? DEFAULT_CONTEXT.career;
      const user = getActiveAuthUser();

      const effectiveForProfileId =
        (extras?.forProfileId ?? selectedProfileIdRef.current ?? state.selectedProfileId ?? 'self').trim() ||
        'self';
      const isAskingForMember =
        effectiveForProfileId !== 'self' &&
        effectiveForProfileId !== 'us_two' &&
        !effectiveForProfileId.startsWith('couple:');

      const executeAsk = async () => {
        if (user) {
          setState((prev) => ({
            ...prev,
            pendingAskQuestion: trimmed,
            pendingAskProfileId: effectiveForProfileId,
            ask: {...prev.ask, thinking: true},
            askStreamingSections: null,
            askQuotaMessage: null,
            askCapMessage: null,
            askErrorMessage: null,
          }));

          // CRITICAL: Never send the account owner's chartInput, note, intakeAnswers, or contextAnswers when asking for a family member!
          const chartInput =
            !isAskingForMember && state.dob && state.birthPlace
              ? {
                  birthDate: state.dob,
                  birthTime: state.timeConfidence === 'unknown' ? null : state.tob,
                  timeConfidence: state.timeConfidence,
                  lat: state.birthPlace.lat,
                  lng: state.birthPlace.lng,
                }
              : undefined;

          const controller = new AbortController();
          // Allow 25s primary Gemini 4 first-chunk timeout + fast Gemini fallback + stream completion
          const timeoutId = window.setTimeout(() => controller.abort(), 65_000);
          try {
            const idToken = await user.getIdToken();
            if (extras?.fallbackId) {
              void api
                .recordAskFallbackPick(
                  {fallbackId: extras.fallbackId, pickedQuestion: trimmed},
                  idToken
                )
                .catch(() => {});
            }
            const res = await api.submitAskQuestionStream(
              {
                question: trimmed,
                situation: sit,
                pillar: activePillar,
                ...(isAskingForMember ? {} : {contextAnswers: ctx}),
                ...(chartInput ? {chartInput} : {}),
                ...(extras?.partnerChartInput ? {partnerChartInput: extras.partnerChartInput} : {}),
                ...(extras?.childChartInput ? {childChartInput: extras.childChartInput} : {}),
                forProfileId: effectiveForProfileId,
                ...(isAskingForMember ? {} : {note: state.note}),
                ...(isAskingForMember ? {} : {intakeAnswers: state.intakeAnswers}),
                language: state.language,
                inputSource,
              },
              idToken,
              {
                signal: controller.signal,
                onChunk: (chunk) => {
                  setState((prev) => ({
                    ...prev,
                    askStreamingSections: {
                      ...(prev.askStreamingSections ?? {}),
                      ...chunk.sections,
                    },
                  }));
                },
              }
            );
            window.clearTimeout(timeoutId);

            if (res.safetyIntercepted && res.safetyResponse) {
              const safetyRecord =
                res.ask ??
                ({
                  id: `safety_${Date.now().toString(36)}`,
                  uid: state.uid || 'user',
                  dateIst: new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Kolkata'}),
                  question: trimmed,
                  normalizedQuestion: trimmed.toLowerCase(),
                  topic: 'off_topic',
                  offTopic: true,
                  offTopicReason: 'death_or_harm',
                  countedAgainstQuota: false,
                  redirectMessage: res.safetyResponse.message,
                  answer: null,
                  factIds: [],
                  source: 'redirect',
                  safetyIntercepted: true,
                  safetyKind: res.safetyKind ?? res.safetyResponse.kind,
                  safetyResponse: res.safetyResponse,
                  createdAt: new Date().toISOString(),
                } as const);
              setState((prev) => ({
                ...prev,
                pendingAskQuestion: null,
                pendingAskProfileId: null,
                askDraft: '',
                askLastFailedQuestion: null,
                askStreamingSections: null,
                ask: {...prev.ask, thinking: false},
                askState: res.state ?? prev.askState,
                askCurrentRecord: safetyRecord,
                askLastCached: false,
                askQuotaMessage: null,
                askCapMessage: null,
                askErrorMessage: null,
              }));
              return;
            }

            if (res.capReached) {
              const capMsg = res.message || 'Please try again tomorrow.';
              setState((prev) => ({
                ...prev,
                pendingAskQuestion: null,
                pendingAskProfileId: null,
                askStreamingSections: null,
                ask: {...prev.ask, thinking: false},
                askState: res.state ?? prev.askState,
                askCapMessage: capMsg,
              }));
              showToast(capMsg);
              return;
            }

            if (res.paywall || res.quotaExceeded) {
              setState((prev) => ({
                ...prev,
                pendingAskQuestion: null,
                pendingAskProfileId: null,
                askStreamingSections: null,
                askDraft: trimmed, // Preserve user's draft if they tap "Not now" on the paywall
                ask: {...prev.ask, thinking: false, used: true},
                askState: res.state ?? prev.askState,
                askQuotaExceeded: true,
                askQuotaMessage:
                  res.message ||
                  'Your free question is used — choose a pack to continue.',
                ...(res.paywall ? {overlay: 'plans', plansInitialTab: 'sawaal'} : {}),
              }));
              if (res.paywall) {
                trackAnalyticsEvent('paywall_view', {source: 'ask_quota'});
                void api
                  .trackFunnelEvent('paywall_view', state.uid || 'anon', idToken)
                  .catch(() => {});
              } else {
                openPaywallRef.current('ask_quota_3', () => {
                  void executeAsk();
                });
              }
              return;
            }

            if (!res.ask) {
              const fallbackMsg = FRIENDLY_ASK_ERROR_MESSAGE;
              setState((prev) => ({
                ...prev,
                pendingAskQuestion: null,
                pendingAskProfileId: null,
                askStreamingSections: null,
                askDraft: trimmed,
                askLastFailedQuestion: trimmed,
                askLastFailedProfileId: effectiveForProfileId,
                ask: {...prev.ask, thinking: false},
                askErrorMessage: fallbackMsg,
              }));
              showToast(fallbackMsg);
              return;
            }

            setState((prev) => ({
              ...prev,
              pendingAskQuestion: null,
              pendingAskProfileId: null,
              askStreamingSections: null,
              askDraft: '',
              askLastFailedQuestion: null,
              askLastFailedProfileId: null,
              ask: {
                ...prev.ask,
                thinking: false,
                used: res.state?.freeUsedToday ?? prev.ask.used,
              },
              askState: res.state ?? prev.askState,
              askCurrentRecord: res.ask,
              askLastCached: res.cached,
              askQuotaExceeded: res.state?.freeUsedToday ?? prev.askQuotaExceeded,
              askQuotaMessage: null,
              askCapMessage: null,
              askErrorMessage: null,
            }));
            if ((res.state?.history?.length ?? 1) <= 1) {
              trackAnalyticsEvent('first_answer_shown', {cached: Boolean(res.cached)});
              void api
                .trackFunnelEvent('first_answer_shown', getOrCreateVisitorKey(), idToken)
                .catch(() => {});
            }
            if (res.cached && !res.safetyIntercepted && !res.ask?.safetyIntercepted) {
              showToast('Showing your saved answer from today.');
            }

            // Re-check exit survey eligibility after 5+ asks — NEVER pop mid-Ask;
            // only mark eligible so it appears calmly next time Home settles.
            if (!state.exitSurveySubmitted && (res.state?.history?.length ?? 0) >= 5) {
              api
                .getSurveyEligibility(idToken)
                .then((elig) => {
                  if (elig.eligible && !elig.alreadySubmitted) {
                    setState((prev) => ({
                      ...prev,
                      exitSurveyEligible: true,
                      exitSurveyTrigger: elig.triggerReason ?? 'five_asks',
                    }));
                  }
                })
                .catch(() => {});
            }
            // Refresh Build B billing credits & home step progress after a fresh answer
            api
              .getBillingCatalog(idToken)
              .then((billingCatalog) => setState((prev) => ({...prev, billingCatalog})))
              .catch(() => {});
            api
              .getHomeSteps(idToken)
              .then((s) => setState((prev) => ({...prev, homeStepProgress: s.progress})))
              .catch(() => {});
          } catch (err) {
            window.clearTimeout(timeoutId);
            const isAbort =
              (err instanceof DOMException && err.name === 'AbortError') ||
              (err instanceof Error && err.name === 'AbortError');
            const msg = isAbort
              ? FRIENDLY_ASK_ERROR_MESSAGE
              : sanitizeUserFacingError(err, FRIENDLY_ASK_ERROR_MESSAGE);
            setState((prev) => ({
              ...prev,
              pendingAskQuestion: null,
              pendingAskProfileId: null,
              askStreamingSections: null,
              askDraft: trimmed,
              askLastFailedQuestion: trimmed,
              askLastFailedProfileId: effectiveForProfileId,
              ask: {...prev.ask, thinking: false},
              askErrorMessage: msg,
            }));
            showToast(msg);
          }
          return;
        }
      };

      if (user) {
        // Always route through the server so the Safety Gate runs BEFORE quota/paywall
        // (ensuring safety messages at 0 left ALWAYS get the safety reply, and question #26 triggers the paywall).
        await executeAsk();
        return;
      }

      // Guest fallback (unauthenticated preview)
      if (state.ask.used && state.ask.extra < 1) {
        openPay('asks');
        return;
      }

      setState((prev) => ({
        ...prev,
        ask: {
          ...prev.ask,
          used: true,
          extra: prev.ask.used ? Math.max(0, prev.ask.extra - 1) : prev.ask.extra,
          thinking: true,
          hist: [...prev.ask.hist, trimmed],
        },
      }));

      try {
        const answer = await api.postAsk({
          situation: sit,
          ctx,
          question: trimmed,
          suggestionIndex,
        });
        setState((prev) => ({
          ...prev,
          ask: {...prev.ask, thinking: false, cur: answer},
        }));
      } catch {
        setState((prev) => ({
          ...prev,
          askDraft: trimmed,
          askLastFailedQuestion: trimmed,
          ask: {...prev.ask, thinking: false},
          askErrorMessage: FRIENDLY_ASK_ERROR_MESSAGE,
        }));
        showToast(FRIENDLY_ASK_ERROR_MESSAGE);
      }
    },
    [
      state.ask.used,
      state.ask.extra,
      state.sit,
      state.activeHomeTab,
      state.primaryFocus,
      state.ctx,
      state.dob,
      state.tob,
      state.timeConfidence,
      state.birthPlace,
      state.note,
      state.intakeAnswers,
      state.language,
      state.exitSurveySubmitted,
      state.pricingConfig,
      state.askState?.usedToday,
      state.selectedProfileId,
      openPay,
      showToast,
    ]
  );

  const submitFreeFollowUpQuestion = useCallback(
    async (
      askId: string,
      followUpQuestion: string
    ): Promise<{ok: boolean; safetyResponse?: SafetyResponseUi | null; error?: string}> => {
      const cleaned = followUpQuestion.trim();
      if (!cleaned) return {ok: false, error: 'Please select a follow-up.'};
      const user = getActiveAuthUser();
      if (!user) return {ok: false, error: 'Please sign in first.'};
      try {
        const idToken = await user.getIdToken();
        const res = await api.submitFreeFollowUp(
          {askId, followUpQuestion: cleaned, language: state.language},
          idToken
        );
        if (res.safetyIntercepted && res.safetyResponse) {
          const safetyRecord: AskRecord = {
            id: `safety_fu_${Date.now().toString(36)}`,
            uid: state.uid || 'user',
            dateIst: new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Kolkata'}),
            question: cleaned,
            normalizedQuestion: cleaned.toLowerCase(),
            topic: 'off_topic',
            offTopic: true,
            offTopicReason: 'death_or_harm',
            countedAgainstQuota: false,
            redirectMessage: res.safetyResponse.message,
            answer: null,
            factIds: [],
            source: 'redirect',
            safetyIntercepted: true,
            safetyKind: res.safetyKind ?? res.safetyResponse.kind,
            safetyResponse: res.safetyResponse,
            createdAt: new Date().toISOString(),
          };
          setState((prev) => ({
            ...prev,
            askCurrentRecord: safetyRecord,
          }));
          return {ok: true, safetyResponse: res.safetyResponse};
        }
        if (res.reply) {
          const reply = res.reply;
          setState((prev) => {
            const patchRecord = (rec: AskRecord | null): AskRecord | null => {
              if (!rec || rec.id !== askId || !rec.answer) return rec;
              return {
                ...rec,
                answer: {
                  ...rec.answer,
                  freeFollowUpReply: reply,
                },
              };
            };
            return {
              ...prev,
              askCurrentRecord: patchRecord(prev.askCurrentRecord),
              askState: prev.askState
                ? {
                    ...prev.askState,
                    history: prev.askState.history.map((h) => patchRecord(h) ?? h),
                  }
                : prev.askState,
            };
          });
          return {ok: true};
        }
        return {ok: false, error: FRIENDLY_ASK_ERROR_MESSAGE};
      } catch (err) {
        const msg = sanitizeUserFacingError(err, FRIENDLY_ASK_ERROR_MESSAGE);
        showToast(msg);
        return {ok: false, error: msg};
      }
    },
    [state.language, state.uid, showToast]
  );

  const askSuggestedChip = useCallback(
    async (chip: AskBankChipClient, source: 'suggested' | 'more_sheet') => {
      const user = getActiveAuthUser();
      const ageBand = state.askState?.ageBand ?? 'all';
      const payload = {
        chipId: chip.id,
        chipText: chip.text,
        topic: chip.topic as import('../types/content').AskBankTopic,
        situation: state.sit,
        language: state.language,
        source,
      };
      // Fire-and-forget chip click analytics (never blocks asking the question)
      void (async () => {
        try {
          const idToken = user ? await user.getIdToken() : null;
          const res = await api.recordAskChipClick(payload, idToken);
          if (user && !res.persistedToFirestore) {
            const clickId = `clk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
            const istNow = new Date(Date.now() + 330 * 60 * 1000);
            const dateIst = istNow.toISOString().slice(0, 10);
            await setDoc(doc(db, 'askChipClicks', clickId), {
              id: clickId,
              uid: user.uid,
              chipId: chip.id,
              chipText: chip.text.slice(0, 200),
              topic: chip.topic,
              situation: state.sit,
              ageBand,
              language: state.language,
              dateIst,
              createdAt: serverTimestamp(),
            }).catch(() => {});
          }
        } catch {
          // Non-blocking analytics
        }
      })();

      const activePid = (selectedProfileIdRef.current || state.selectedProfileId || 'self').trim() || 'self';
      await askQuestion(chip.text, 0, 'chip', {forProfileId: activePid});
    },
    [state.sit, state.language, state.askState?.ageBand, state.selectedProfileId, askQuestion]
  );

  const rateAskAnswer = useCallback(
    async (askId: string, rating: ReportFeedbackRating, comment = '') => {
      const user = getActiveAuthUser();
      if (!user || !askId) return;
      try {
        const idToken = await user.getIdToken();
        const res = await api.rateAskAnswer(askId, {rating, comment}, idToken);
        setState((prev) => ({
          ...prev,
          askCurrentRecord:
            prev.askCurrentRecord?.id === askId ? res.ask : prev.askCurrentRecord,
          askState: prev.askState
            ? {
                ...prev.askState,
                history: prev.askState.history.map((h) => (h.id === askId ? res.ask : h)),
              }
            : prev.askState,
        }));
        showToast('Thank you — your rating is saved.');
      } catch {
        showToast('Could not save your rating right now.');
      }
    },
    [showToast]
  );

  const rateDailyNote = useCallback(
    async (rating: ReportFeedbackRating, comment = '') => {
      const user = getActiveAuthUser();
      const noteId = state.dailyStatus?.todayNote?.id;
      if (!user || !noteId) return;
      try {
        const idToken = await user.getIdToken();
        const res = await api.rateDailyNote({noteId, rating, comment}, idToken);
        setState((prev) => ({
          ...prev,
          dailyStatus: prev.dailyStatus
            ? {...prev.dailyStatus, todayNote: res.note}
            : prev.dailyStatus,
        }));
        showToast('Thank you — your rating is saved.');
      } catch {
        showToast('Could not save your rating right now.');
      }
    },
    [state.dailyStatus?.todayNote?.id, showToast]
  );

  const setPackWouldActIntent = useCallback(
    async (intent: 'yes' | 'maybe' | 'no') => {
      const user = getActiveAuthUser();
      const packId = state.pack?.id;
      if (!user || !packId) return;
      setState((prev) =>
        prev.pack ? {...prev, pack: {...prev.pack, wouldActIntent: intent}} : prev
      );
      try {
        const idToken = await user.getIdToken();
        const res = await api.setPackWouldActIntent(packId, intent, idToken);
        setState((prev) => ({...prev, pack: res.pack}));
        showToast('Thanks — noted.');
      } catch {
        showToast('Saved locally.');
      }
    },
    [state.pack?.id, showToast]
  );

  const markPackViewed = useCallback(async (packId: string) => {
    const user = getActiveAuthUser();
    if (!user || !packId || viewedPackIdsRef.current.has(packId)) return;
    viewedPackIdsRef.current.add(packId);
    try {
      const idToken = await user.getIdToken();
      await api.markPackViewed(packId, idToken);
    } catch {
      // Non-fatal funnel ping
    }
  }, []);

  const setAskDraft = useCallback((draft: string) => {
    setState((prev) => (prev.askDraft === draft ? prev : {...prev, askDraft: draft}));
  }, []);

  const retryLastAsk = useCallback(async () => {
    const q = state.askLastFailedQuestion || state.askDraft;
    if (!q || !q.trim()) return;
    const retryPid =
      (state.askLastFailedProfileId || selectedProfileIdRef.current || state.selectedProfileId || 'self').trim() ||
      'self';
    await askQuestion(q.trim(), 0, 'typed', {forProfileId: retryPid});
  }, [
    state.askLastFailedQuestion,
    state.askLastFailedProfileId,
    state.askDraft,
    state.selectedProfileId,
    askQuestion,
  ]);

  const submitEveningCheckIn = useCallback(
    async (payload: {
      feeling: 'lighter' | 'steady' | 'heavy';
      note?: string;
    }): Promise<{ok: true} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) return {ok: false, error: 'Please sign in first.'};
      try {
        const idToken = await user.getIdToken();
        const res = await api.saveEveningCheckIn(payload, idToken);
        setState((prev) => ({
          ...prev,
          compassState: prev.compassState
            ? {...prev.compassState, eveningCheckInToday: res.checkIn}
            : prev.compassState,
        }));
        return {ok: true};
      } catch (err) {
        return {ok: false, error: err instanceof Error ? err.message : 'Could not save check-in.'};
      }
    },
    []
  );

  // Calm Home-only survey trigger: NEVER shows on the first screen of a session.
  // Opens ONLY after the user has navigated or interacted past the initial screen and returned calmly to Home,
  // NEVER on Ask/Disha, NEVER mid-answer, and NEVER while any input/textarea has focus.
  useEffect(() => {
    if (
      !state.hasNavigatedPastFirstScreen ||
      !state.exitSurveyEligible ||
      state.exitSurveySubmitted ||
      state.exitSurveyOpen ||
      state.screen !== 'app' ||
      state.tab !== 'home' ||
      state.overlay !== null ||
      state.ask.thinking ||
      state.momentSubmitting ||
      state.activePaywall !== null
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      const activeEl = document.activeElement as HTMLElement | null;
      const tag = activeEl?.tagName?.toUpperCase() ?? '';
      const isTyping =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(activeEl?.isContentEditable);
      if (isTyping) return;
      setState((prev) => {
        if (
          !prev.hasNavigatedPastFirstScreen ||
          !prev.exitSurveyEligible ||
          prev.exitSurveySubmitted ||
          prev.screen !== 'app' ||
          prev.tab !== 'home' ||
          prev.overlay !== null ||
          prev.ask.thinking ||
          prev.activePaywall !== null
        ) {
          return prev;
        }
        return {...prev, exitSurveyOpen: true};
      });
    }, 1500);

    return () => window.clearTimeout(timer);
  }, [
    state.hasNavigatedPastFirstScreen,
    state.exitSurveyEligible,
    state.exitSurveySubmitted,
    state.exitSurveyOpen,
    state.screen,
    state.tab,
    state.overlay,
    state.ask.thinking,
    state.momentSubmitting,
    state.activePaywall,
  ]);

  const dismissExitSurvey = useCallback(() => {
    const snoozedUntilIso = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    if (state.uid) {
      try {
        window.sessionStorage.setItem(`divyantar_survey_dismissed_${state.uid}`, '1');
        window.localStorage.setItem(`divyantar_survey_snoozed_until_${state.uid}`, snoozedUntilIso);
      } catch {
        // ignore
      }
    }
    setState((prev) => ({...prev, exitSurveyOpen: false, exitSurveyEligible: false}));
    const user = getActiveAuthUser();
    if (user) {
      user
        .getIdToken()
        .then((idToken) => api.snoozeExitSurvey(idToken))
        .catch(() => {});
    }
  }, [state.uid]);

  const submitExitSurvey = useCallback(
    async (payload: {
      nps: number;
      decisionUsefulness?: number;
      comment?: string;
      mostAccurate?: string;
      whatFeltOff?: string;
      whatsMissing?: string;
    }): Promise<{ok: true} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) {
        return {ok: false, error: 'Please sign in first.'};
      }
      try {
        const idToken = await user.getIdToken();
        await api.submitExitSurvey(
          {...payload, triggerReason: state.exitSurveyTrigger},
          idToken
        );
        setState((prev) => ({
          ...prev,
          exitSurveyOpen: false,
          exitSurveyEligible: false,
          exitSurveySubmitted: true,
        }));
        showToast('Thank you so much for sharing your feedback.');
        return {ok: true};
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to submit feedback.';
        return {ok: false, error: msg};
      }
    },
    [state.exitSurveyTrigger, showToast]
  );

  // ---- Phase 1: Life Compass Actions (Ratings, Focus Switch, Check-ins, Your Season, Personal Context) ----
  const refreshCompassState = useCallback(async (): Promise<CompassStateResponse | null> => {
    const user = getActiveAuthUser();
    if (!user) return null;
    try {
      const idToken = await user.getIdToken();
      const [compassRes, packsRes, planRes] = await Promise.all([
        api.getCompassState(idToken, state.language),
        api.getPacksList(idToken).catch(() => ({packs: []})),
        api.getDishaPlan(idToken, state.language).catch(() => null),
      ]);
      setState((prev) => ({
        ...prev,
        primaryFocus: compassRes.primaryFocus,
        secondaryFocus: compassRes.secondaryFocus,
        pillarRatings: compassRes.pillarRatings,
        unsettledNote: compassRes.unsettledNote,
        compassState: compassRes,
        dishaPlanBundle: planRes ?? prev.dishaPlanBundle,
        pastPacks: packsRes.packs.length > 0 ? packsRes.packs : prev.pastPacks,
      }));
      return compassRes;
    } catch {
      return null;
    }
  }, [state.language]);

  const refreshDishaPlan = useCallback(async (): Promise<DishaPlanBundleResponse | null> => {
    const user = getActiveAuthUser();
    if (!user) return null;
    setState((prev) => ({...prev, dishaPlanLoading: true}));
    try {
      const idToken = await user.getIdToken();
      const bundle = await api.getDishaPlan(idToken, state.language);
      setState((prev) => ({
        ...prev,
        dishaPlanBundle: bundle,
        dishaPlanLoading: false,
      }));
      return bundle;
    } catch {
      setState((prev) => ({...prev, dishaPlanLoading: false}));
      return null;
    }
  }, [state.language]);

  const setSelectedPlanWeekNumber = useCallback((weekNumber: number | null) => {
    setState((prev) => ({...prev, selectedPlanWeekNumber: weekNumber}));
  }, []);

  const toggleDishaPlanAction = useCallback(
    async (
      weekId: string,
      actionId: string,
      completed?: boolean
    ): Promise<{ok: true; pointsAwarded: number} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) return {ok: false, error: 'Please sign in first.'};
      try {
        const idToken = await user.getIdToken();
        const res = await api.toggleDishaPlanAction(weekId, actionId, completed, idToken);
        const [planRes, compassRes] = await Promise.all([
          api.getDishaPlan(idToken, state.language).catch(() => null),
          api.getCompassState(idToken, state.language).catch(() => null),
        ]);
        setState((prev) => ({
          ...prev,
          dishaPlanBundle: planRes ?? prev.dishaPlanBundle,
          compassState: compassRes ?? prev.compassState,
        }));
        showToast(
          res.completed
            ? res.pointsAwarded > 0
              ? `Action ticked (+${res.pointsAwarded} Disha pts).`
              : 'Action marked done.'
            : 'Action unmarked.'
        );
        return {ok: true, pointsAwarded: res.pointsAwarded};
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to update action right now.';
        showToast(msg);
        return {ok: false, error: msg};
      }
    },
    [state.language, showToast]
  );

  const createSecondaryMiniPlan = useCallback(
    async (secondaryPillar: PillarKey): Promise<{ok: true} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) return {ok: false, error: 'Please sign in first.'};
      try {
        const idToken = await user.getIdToken();
        await api.createSecondaryMiniPlan(secondaryPillar, idToken);
        const planRes = await api.getDishaPlan(idToken, state.language).catch(() => null);
        setState((prev) => ({
          ...prev,
          secondaryFocus: secondaryPillar,
          dishaPlanBundle: planRes ?? prev.dishaPlanBundle,
        }));
        showToast('Your 4-week secondary focus mini-plan is ready.');
        return {ok: true};
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to create secondary mini-plan yet.';
        showToast(msg);
        return {ok: false, error: msg};
      }
    },
    [state.language, showToast]
  );

  const saveRatingsAndFocus = useCallback(
    async (payload: {
      ratings: PillarRatingsMap;
      unsettledNote?: string;
      primaryFocus?: PillarKey;
      secondaryFocus?: PillarKey | null;
      source?: PillarRatingRecord['source'];
    }): Promise<
      {ok: true; safetyResponse?: SafetyResponseUi} | {ok: false; error: string}
    > => {
      const user = getActiveAuthUser();
      if (!user) return {ok: false, error: 'Please sign in first.'};
      try {
        const idToken = await user.getIdToken();
        const res = await api.savePillarRatings(payload, idToken);
        if (res.safetyIntercepted && res.safetyResponse) {
          return {ok: true, safetyResponse: res.safetyResponse};
        }
        const nextPrimary = payload.primaryFocus ?? state.primaryFocus;
        const nextSecondary =
          payload.secondaryFocus !== undefined ? payload.secondaryFocus : state.secondaryFocus;

        // Immediately sync activeHomeTab when primaryFocus changes so Home updates without manual tab clicks
        if (payload.primaryFocus) {
          void api.saveHomePreferences({activeHomeTab: nextPrimary}, idToken).catch(() => {});
        }
        const compassRes = await api.getCompassState(idToken, state.language).catch(() => null);

        setState((prev) => ({
          ...prev,
          pillarRatings: payload.ratings,
          primaryFocus: nextPrimary,
          secondaryFocus: nextSecondary,
          activeHomeTab: payload.primaryFocus ? nextPrimary : prev.activeHomeTab,
          unsettledNote:
            payload.unsettledNote !== undefined ? payload.unsettledNote : prev.unsettledNote,
          personalContext: res.personalContext ?? prev.personalContext,
          compassState: compassRes ?? prev.compassState,
          suggestedQuestionsByArea: {},
          summary: null,
          pack: null,
        }));
        showToast('Your life areas are updated.');
        return {ok: true};
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to save ratings right now.',
        };
      }
    },
    [state.language, state.primaryFocus, state.secondaryFocus, state.unsettledNote, showToast]
  );

  const switchFocus = useCallback(
    async (payload: {
      toPillar: PillarKey;
      secondaryPillar?: PillarKey | null;
      reason?: string;
      contextAnswers?: number[];
      intakeAnswers?: Record<string, string>;
      note?: string;
      generatePlan?: boolean;
    }): Promise<{ok: true; pack: ClarityPackRecord | null} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) return {ok: false, error: 'Please sign in first.'};
      setState((prev) => ({...prev, focusSwitching: true}));

      const nextSit = mapPillarToLegacySituationClient(payload.toPillar);
      const chartInput =
        state.dob && state.birthPlace
          ? {
              birthDate: state.dob,
              birthTime: state.timeConfidence === 'unknown' ? null : state.tob,
              timeConfidence: state.timeConfidence,
              lat: state.birthPlace.lat,
              lng: state.birthPlace.lng,
            }
          : undefined;

      try {
        const idToken = await user.getIdToken();
        const res = await api.switchCompassFocus(
          {
            toPillar: payload.toPillar,
            secondaryPillar: payload.secondaryPillar,
            reason: payload.reason,
            contextAnswers: payload.contextAnswers ?? state.ctx[nextSit],
            intakeAnswers: payload.intakeAnswers ?? state.intakeAnswers,
            chartInput,
            note: payload.note ?? state.note,
            userName: state.name,
            language: state.language,
            generatePlan: payload.generatePlan ?? true,
          },
          idToken
        );

        // Server route /api/disha/focus persists primary/secondary focus to users/{uid} via Admin SDK.
        // Also mirror allowed focus fields to client Firestore so reloads keep the switched focus.
        void mirrorFocusSwitchToClientFirestore(user.uid, {
          primaryFocus: payload.toPillar,
          secondaryFocus: payload.secondaryPillar,
          situation: nextSit,
        });

        // Immediately refresh Ask chips, Daily note, Compass state, Disha 90-day plan, and past packs for the new focus
        const [askRes, compassRes, packsRes, planRes] = await Promise.all([
          api
            .getAskState(nextSit, idToken, {
              pillar: payload.toPillar,
              language: state.language,
              dob: state.dob,
            })
            .catch(() => null),
          api.getCompassState(idToken, state.language).catch(() => null),
          api.getPacksList(idToken).catch(() => ({packs: []})),
          api.getDishaPlan(idToken, state.language).catch(() => null),
        ]);

        void api.saveHomePreferences({activeHomeTab: payload.toPillar}, idToken).catch(() => {});

        setState((prev) => {
          const nextPack = res.pack ?? prev.pack;
          const nextPast =
            packsRes.packs.length > 0
              ? packsRes.packs
              : res.pack
                ? [res.pack, ...prev.pastPacks.filter((p) => p.id !== res.pack!.id)]
                : prev.pastPacks;
          const nextIntakeByPillar = payload.intakeAnswers
            ? {...prev.intakeByPillar, [payload.toPillar]: payload.intakeAnswers}
            : prev.intakeByPillar;
          return {
            ...prev,
            focusSwitching: false,
            primaryFocus: payload.toPillar,
            activeHomeTab: payload.toPillar,
            secondaryFocus:
              payload.secondaryPillar !== undefined
                ? payload.secondaryPillar
                : prev.secondaryFocus === payload.toPillar
                  ? null
                  : prev.secondaryFocus,
            sit: nextSit,
            intakeAnswers: payload.intakeAnswers ?? prev.intakeAnswers,
            intakeByPillar: nextIntakeByPillar,
            suggestedQuestionsByArea: {},
            pack: nextPack,
            pastPacks: nextPast,
            personalContext: res.personalContext,
            compassState: compassRes ?? prev.compassState,
            dishaPlanBundle: planRes ?? prev.dishaPlanBundle,
            askState: askRes ?? prev.askState,
            yourSeason: null,
          };
        });

        showToast('Focus updated — your previous plan is archived and your new 90-day Disha is ready.');
        return {ok: true, pack: res.pack};
      } catch (err) {
        setState((prev) => ({...prev, focusSwitching: false}));
        const msg = err instanceof Error ? err.message : 'Unable to switch focus right now.';
        showToast(msg);
        return {ok: false, error: msg};
      }
    },
    [
      state.dob,
      state.tob,
      state.timeConfidence,
      state.birthPlace,
      state.ctx,
      state.intakeAnswers,
      state.note,
      state.name,
      state.language,
      state.secondaryFocus,
      showToast,
    ]
  );

  const submitWeeklyCheckIn = useCallback(
    async (payload: {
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
    }): Promise<{ok: true; recap?: WeeklyCheckInRecapRecord} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) return {ok: false, error: 'Please sign in first.'};
      try {
        const idToken = await user.getIdToken();
        const res = await api.saveWeeklyCheckIn(payload, idToken);
        const [compassRes, remindersRes, planRes] = await Promise.all([
          api.getCompassState(idToken, state.language).catch(() => null),
          api.getInAppReminders(idToken).catch(() => null),
          api.getDishaPlan(idToken, state.language).catch(() => null),
        ]);
        const updatedRatings = res.personalContext?.pillarRatings ?? payload.pillarRatings;
        // Server route /api/disha/checkin persists updated pillarRatings to users/{uid} via Admin SDK.
        setState((prev) => ({
          ...prev,
          pillarRatings: updatedRatings ?? prev.pillarRatings,
          personalContext: res.personalContext,
          compassState: compassRes ?? prev.compassState,
          dishaPlanBundle: planRes ?? prev.dishaPlanBundle,
          inAppReminders: remindersRes?.reminders ?? prev.inAppReminders,
        }));
        const pts = res.recap?.pointsEarned ?? 20;
        showToast(
          pts > 0
            ? `Weekly check-in saved (+${pts} Disha pts). Next week is tuned.`
            : 'Weekly check-in saved. Next week is tuned.'
        );
        return {ok: true, recap: res.recap};
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to save weekly check-in.';
        return {ok: false, error: msg};
      }
    },
    [state.language, showToast]
  );

  const completeWindowAction = useCallback(
    async (payload: {
      windowId: string;
      pillar: PillarKey;
      title: string;
    }): Promise<{ok: true; pointsAwarded: number} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) return {ok: false, error: 'Please sign in first.'};
      try {
        const idToken = await user.getIdToken();
        const res = await api.completeWindowAction(payload, idToken);
        const compassRes = await api.getCompassState(idToken, state.language).catch(() => null);
        setState((prev) => ({
          ...prev,
          compassState: compassRes
            ? {...compassRes, dishaProgress: res.dishaProgress}
            : prev.compassState
              ? {...prev.compassState, dishaProgress: res.dishaProgress}
              : prev.compassState,
        }));
        showToast(
          res.alreadyCompleted
            ? 'Window task already completed.'
            : `Window task done (+${res.pointsAwarded} Disha pts).`
        );
        return {ok: true, pointsAwarded: res.pointsAwarded};
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to save window task.';
        showToast(msg);
        return {ok: false, error: msg};
      }
    },
    [state.language, showToast]
  );

  const submitTrackRecord = useCallback(
    async (payload: {
      windowId: string;
      pillar: PillarKey;
      windowLabel: string;
      suggestionSummary: string;
      outcome: TrackRecordOutcome;
      note?: string;
    }): Promise<{ok: true} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) return {ok: false, error: 'Please sign in first.'};
      try {
        const idToken = await user.getIdToken();
        const res = await api.submitTrackRecord(payload, idToken);
        setState((prev) => ({
          ...prev,
          compassState: prev.compassState
            ? {
                ...prev.compassState,
                trackRecord: res.trackRecord,
                dishaProgress: res.dishaProgress,
              }
            : prev.compassState,
        }));
        showToast('Saved to your Track record (+10 Disha pts).');
        return {ok: true};
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to save Track record.';
        showToast(msg);
        return {ok: false, error: msg};
      }
    },
    [showToast]
  );

  const useDishaStreakSkip = useCallback(async (): Promise<
    {ok: true; used: boolean} | {ok: false; error: string}
  > => {
    const user = getActiveAuthUser();
    if (!user) return {ok: false, error: 'Please sign in first.'};
    try {
      const idToken = await user.getIdToken();
      const res = await api.useStreakSkip(idToken);
      setState((prev) => ({
        ...prev,
        compassState: prev.compassState
          ? {...prev.compassState, dishaProgress: res.dishaProgress}
          : prev.compassState,
      }));
      showToast(
        res.used
          ? 'Free weekly skip applied calmly. Your Disha streak stays steady.'
          : res.reason || 'Free skip is already used this month.'
      );
      return {ok: true, used: res.used};
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to apply weekly skip.';
      showToast(msg);
      return {ok: false, error: msg};
    }
  }, [showToast]);

  const updateNotificationPreference = useCallback(
    async (
      key:
        | 'dailyNote'
        | 'weeklyCheckIn'
        | 'guideCallUpdates'
        | 'windowOpeningAlerts'
        | 'trackRecordFollowUp',
      enabled: boolean
    ): Promise<{ok: true} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) return {ok: false, error: 'Please sign in first.'};
      try {
        const idToken = await user.getIdToken();
        const res = await api.updatePushPreferences({[key]: enabled}, idToken);
        const remindersRes = await api.getInAppReminders(idToken).catch(() => null);
        setState((prev) => ({
          ...prev,
          notificationPrefs: res.preferences,
          inAppReminders: remindersRes?.reminders ?? prev.inAppReminders,
        }));
        showToast('Reminder preference updated.');
        return {ok: true};
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to update reminder settings.';
        showToast(msg);
        return {ok: false, error: msg};
      }
    },
    [showToast]
  );

  const updateCheckInDayOfWeek = useCallback(
    async (dayOfWeek: number): Promise<{ok: true} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) return {ok: false, error: 'Please sign in first.'};
      try {
        const idToken = await user.getIdToken();
        const res = await api.updatePushPreferences({checkInDayOfWeek: dayOfWeek}, idToken);
        setState((prev) => ({
          ...prev,
          notificationPrefs: res.preferences,
        }));
        showToast('Preferred weekly check-in day updated.');
        return {ok: true};
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to update check-in day.';
        showToast(msg);
        return {ok: false, error: msg};
      }
    },
    [showToast]
  );

  const dismissInAppReminder = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      inAppReminders: prev.inAppReminders.filter((r) => r.id !== id),
    }));
  }, []);

  const dismissFirstSessionTour = useCallback(() => {
    try {
      window.localStorage.setItem('divyantar_tour_v1_done', '1');
    } catch {
      // ignore storage failure
    }
    setState((prev) => ({...prev, tourDismissed: true}));
  }, []);

  const loadYourSeason = useCallback(async (): Promise<YourSeasonResponse | null> => {
    const user = getActiveAuthUser();
    if (!user) return null;
    setState((prev) => ({...prev, yourSeasonLoading: true}));
    try {
      const idToken = await user.getIdToken();
      const res = await api.getYourSeason(idToken, {
        birthDate: state.dob || undefined,
        birthTime: state.timeConfidence === 'unknown' ? null : state.tob || undefined,
        timeConfidence: state.timeConfidence,
        lat: state.birthPlace?.lat,
        lng: state.birthPlace?.lng,
        birthPlaceLabel: state.pob || undefined,
        language: state.language,
      });
      setState((prev) => ({
        ...prev,
        yourSeason: res,
        yourSeasonLoading: false,
      }));
      return res;
    } catch {
      setState((prev) => ({...prev, yourSeasonLoading: false}));
      return null;
    }
  }, [state.dob, state.tob, state.timeConfidence, state.birthPlace, state.pob, state.language]);

  const loadPersonalContext = useCallback(async (): Promise<PersonalContextRecord | null> => {
    const user = getActiveAuthUser();
    if (!user) return null;
    try {
      const idToken = await user.getIdToken();
      const res = await api.getPersonalContext(idToken);
      setState((prev) => ({...prev, personalContext: res.personalContext}));
      return res.personalContext;
    } catch {
      return null;
    }
  }, []);

  const editPersonalContextItem = useCallback(
    async (
      key: PersonalContextItemKey,
      value: string
    ): Promise<{ok: true} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) return {ok: false, error: 'Please sign in first.'};
      try {
        const idToken = await user.getIdToken();
        const res = await api.editPersonalContextItem(key, value, idToken);
        setState((prev) => ({
          ...prev,
          personalContext: res.personalContext,
          unsettledNote:
            key === 'unsettled_note' ? value.trim().slice(0, 200) : prev.unsettledNote,
        }));
        showToast('Updated what Divyantar knows about you.');
        return {ok: true};
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to update item.',
        };
      }
    },
    [showToast]
  );

  const deletePersonalContextItem = useCallback(
    async (key: PersonalContextItemKey): Promise<{ok: true} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) return {ok: false, error: 'Please sign in first.'};
      try {
        const idToken = await user.getIdToken();
        const res = await api.deletePersonalContextItem(key, idToken);
        setState((prev) => ({
          ...prev,
          personalContext: res.personalContext,
          unsettledNote: key === 'unsettled_note' ? '' : prev.unsettledNote,
        }));
        showToast('Removed from your personal context.');
        return {ok: true};
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to delete item.',
        };
      }
    },
    [showToast]
  );

  const exportMyDataJson = useCallback(async () => {
    const user = getActiveAuthUser();
    if (!user) {
      showToast('Please sign in first.');
      return;
    }
    try {
      const idToken = await user.getIdToken();
      await api.downloadMyDataJson(idToken);
      showToast('Downloaded your Divyantar data (JSON).');
    } catch {
      showToast('Unable to export your data right now.');
    }
  }, [showToast]);

  const selectPastPack = useCallback((packId: string) => {
    setState((prev) => {
      const found = prev.pastPacks.find((p) => p.id === packId);
      if (!found) return prev;
      return {...prev, pack: found};
    });
  }, []);

  const refreshPricingConfig = useCallback(async (): Promise<PricingConfigResponse | null> => {
    try {
      const user = getActiveAuthUser();
      const idToken = user ? await user.getIdToken() : null;
      const cfg = await api.getPricingConfig(idToken, state.cohort || undefined);
      pricingConfigRef.current = cfg;
      setState((prev) => ({...prev, pricingConfig: cfg}));
      return cfg;
    } catch {
      return null;
    }
  }, [state.cohort]);

  useEffect(() => {
    if (!state.authReady) return;
    void refreshPricingConfig();
  }, [state.authReady, state.uid, state.cohort, refreshPricingConfig]);

  const openPaywallPlacement = useCallback(
    (placement: PricingPlacementKey, onContinue?: () => void): boolean => {
      const openWithConfig = (cfg: PricingConfigResponse): boolean => {
        if (!cfg || cfg.plans.length === 0) {
          onContinue?.();
          return false;
        }
        const matchedPlan =
          cfg.plans.find((p) => p.placements.includes(placement)) ?? cfg.plans[0];
        if (!matchedPlan) {
          onContinue?.();
          return false;
        }
        // If user already test-unlocked this plan, continue immediately
        if (cfg.unlockedPlans?.[matchedPlan.planKey]) {
          onContinue?.();
          return false;
        }
        shownPaywallPlacementsRef.current.add(placement);
        paywallContinueRef.current = onContinue ?? null;
        setState((prev) => ({
          ...prev,
          pricingConfig: prev.pricingConfig ?? cfg,
          activePaywall: {placement, openedAt: Date.now()},
        }));
        // Fire-and-forget paywall_view analytics
        void (async () => {
          try {
            const user = getActiveAuthUser();
            const idToken = user ? await user.getIdToken() : null;
            await api.logPricingEvent(
              {
                event: 'paywall_view',
                placement,
                planKey: matchedPlan.planKey,
                priceVariant: matchedPlan.variant || cfg.priceVariant,
                priceInr: matchedPlan.priceInr,
                cohort: cfg.cohort || state.cohort || 'default',
                pillar: state.primaryFocus,
              },
              idToken
            );
          } catch {
            // non-blocking
          }
        })();
        return true;
      };

      const cfg = pricingConfigRef.current ?? state.pricingConfig;
      if (cfg && cfg.plans.length > 0) {
        return openWithConfig(cfg);
      }

      // Config not loaded yet: fetch on-demand instead of silently skipping the price sheet
      void refreshPricingConfig().then((loaded) => {
        if (loaded && loaded.plans.length > 0) {
          openWithConfig(loaded);
        } else {
          onContinue?.();
        }
      });
      return true;
    },
    [state.pricingConfig, state.cohort, state.primaryFocus, refreshPricingConfig]
  );

  openPaywallRef.current = openPaywallPlacement;

  const logPaywallPlanSelect = useCallback(
    (placement: PricingPlacementKey, plan: PricingPlanConfig) => {
      void (async () => {
        try {
          const user = getActiveAuthUser();
          const idToken = user ? await user.getIdToken() : null;
          await api.logPricingEvent(
            {
              event: 'plan_selected',
              placement,
              planKey: plan.planKey,
              priceVariant: plan.variant || state.pricingConfig?.priceVariant || 'A',
              priceInr: plan.priceInr,
              cohort: state.pricingConfig?.cohort || state.cohort || 'default',
              pillar: state.primaryFocus,
            },
            idToken
          );
        } catch {
          // non-blocking
        }
      })();
    },
    [state.pricingConfig, state.cohort, state.primaryFocus]
  );

  const confirmTestUnlock = useCallback(
    async (plan: PricingPlanConfig, timeToDecisionMs: number): Promise<string> => {
      const placement = state.activePaywall?.placement ?? 'disha_week_2';
      const cohort = state.pricingConfig?.cohort || state.cohort || 'default';
      let badge = 'Unlocked';
      try {
        const user = getActiveAuthUser();
        if (user) {
          const idToken = await user.getIdToken();
          const res = await api.unlockPricingPlan(
            {
              placement,
              planKey: plan.planKey,
              priceVariant: plan.variant || state.pricingConfig?.priceVariant || 'A',
              priceInr: plan.priceInr,
              cohort,
              pillar: state.primaryFocus,
              timeToDecisionMs,
            },
            idToken
          );
          badge = res.badge && !/test/i.test(res.badge) ? res.badge : 'Unlocked';
          setState((prev) => ({
            ...prev,
            pricingConfig: prev.pricingConfig
              ? {...prev.pricingConfig, unlockedPlans: res.unlockedPlans}
              : prev.pricingConfig,
            askQuotaExceeded: plan.planKey === 'disha_plus' ? false : prev.askQuotaExceeded,
            askQuotaMessage: plan.planKey === 'disha_plus' ? null : prev.askQuotaMessage,
          }));
        } else {
          await api.logPricingEvent({
            event: 'unlock_click',
            placement,
            planKey: plan.planKey,
            priceVariant: plan.variant || 'A',
            priceInr: plan.priceInr,
            cohort,
            pillar: state.primaryFocus,
            timeToDecisionMs,
          });
        }
      } catch {
        // Optimistic simulated unlock in test mode
        setState((prev) => ({
          ...prev,
          pricingConfig: prev.pricingConfig
            ? {
                ...prev.pricingConfig,
                unlockedPlans: {
                  ...prev.pricingConfig.unlockedPlans,
                  [plan.planKey]: {
                    id: `local_${plan.planKey}`,
                    uid: prev.uid || 'guest',
                    planKey: plan.planKey as PricingPlanKey,
                    placement,
                    priceVariant: plan.variant || 'A',
                    priceInr: plan.priceInr,
                    cohort,
                    pillar: prev.primaryFocus,
                    simulated: true,
                    unlockedAt: new Date().toISOString(),
                  },
                },
              }
            : prev.pricingConfig,
        }));
      }

      showToast(badge);
      window.setTimeout(() => {
        const nextFn = paywallContinueRef.current;
        paywallContinueRef.current = null;
        setState((prev) => ({...prev, activePaywall: null}));
        nextFn?.();
      }, 900);
      return badge;
    },
    [state.activePaywall, state.pricingConfig, state.cohort, state.primaryFocus, showToast]
  );

  const dismissPaywall = useCallback(
    (plan: PricingPlanConfig, timeToDecisionMs: number) => {
      const placement = state.activePaywall?.placement ?? 'disha_week_2';
      const cohort = state.pricingConfig?.cohort || state.cohort || 'default';
      // Hold the paywall: clear the pending action WITHOUT executing it so locked features stay locked.
      paywallContinueRef.current = null;
      setState((prev) => ({...prev, activePaywall: null}));

      void (async () => {
        try {
          const user = getActiveAuthUser();
          const idToken = user ? await user.getIdToken() : null;
          await api.logPricingEvent(
            {
              event: 'dismiss',
              placement,
              planKey: plan.planKey,
              priceVariant: plan.variant || state.pricingConfig?.priceVariant || 'A',
              priceInr: plan.priceInr,
              cohort,
              pillar: state.primaryFocus,
              timeToDecisionMs,
            },
            idToken
          );
        } catch {
          // non-blocking
        }
      })();
    },
    [state.activePaywall, state.pricingConfig, state.cohort, state.primaryFocus]
  );

  const loadSuggestedQuestions = useCallback(
    async (area: PillarKey, force = false): Promise<SuggestedQuestionsResponse | null> => {
      const user = getActiveAuthUser();
      if (!user) return null;
      if (!force && state.suggestedQuestionsByArea[area]?.questions?.length) {
        return state.suggestedQuestionsByArea[area] ?? null;
      }
      setState((prev) => ({...prev, suggestedQuestionsLoading: true}));
      try {
        const idToken = await user.getIdToken();
        const res = await api.getSuggestedQuestions(area, state.language, idToken);
        setState((prev) => ({
          ...prev,
          suggestedQuestionsLoading: false,
          suggestedQuestionsByArea: {
            ...prev.suggestedQuestionsByArea,
            [area]: res,
          },
        }));
        return res;
      } catch {
        setState((prev) => ({...prev, suggestedQuestionsLoading: false}));
        return null;
      }
    },
    [state.language, state.suggestedQuestionsByArea]
  );

  const switchHomeTab = useCallback(
    async (pillar: PillarKey) => {
      const nextSit = mapPillarToLegacySituationClient(pillar);
      setState((prev) => ({
        ...prev,
        activeHomeTab: pillar,
        sit: nextSit,
      }));
      const user = getActiveAuthUser();
      if (!user) return;
      try {
        const idToken = await user.getIdToken();
        void api.saveHomePreferences({activeHomeTab: pillar}, idToken).catch(() => {});
        void mirrorHomePrefsToClientFirestore(user.uid, {activeHomeTab: pillar});
        const [suggestedRes, askRes, roomsRes] = await Promise.all([
          api.getSuggestedQuestions(pillar, state.language, idToken).catch(() => null),
          api
            .getAskState(nextSit, idToken, {
              pillar,
              language: state.language,
              dob: state.dob,
            })
            .catch(() => null),
          api.getRoomsBundle(pillar, state.language, idToken).catch(() => null),
        ]);
        setState((prev) => ({
          ...prev,
          suggestedQuestionsByArea: suggestedRes
            ? {...prev.suggestedQuestionsByArea, [pillar]: suggestedRes}
            : prev.suggestedQuestionsByArea,
          askState: askRes ?? prev.askState,
          roomsBundle: roomsRes ?? prev.roomsBundle,
          compassState:
            roomsRes?.dailyPayload && prev.compassState
              ? {
                  ...prev.compassState,
                  dailyPayloadsByPillar: {
                    ...(prev.compassState.dailyPayloadsByPillar ?? {}),
                    [pillar]: roomsRes.dailyPayload,
                  },
                }
              : prev.compassState,
        }));
      } catch {
        // non-fatal
      }
    },
    [state.language, state.dob]
  );

  const dismissCoachMark = useCallback(async () => {
    setState((prev) => ({...prev, coachMarkDismissed: true}));
    const user = getActiveAuthUser();
    if (!user) return;
    try {
      const idToken = await user.getIdToken();
      void mirrorHomePrefsToClientFirestore(user.uid, {coachMarkDismissed: true});
      await api.saveHomePreferences({coachMarkDismissed: true}, idToken);
    } catch {
      // non-fatal
    }
  }, []);

  const reopenCoachMark = useCallback(() => {
    setState((prev) => ({...prev, coachMarkDismissed: false}));
  }, []);

  const saveMultiIntakeSelection = useCallback(
    async (payload: {
      incomeSources?: string[];
      dependents?: string[];
      biggestWorries?: string[];
      contextMultiAnswers?: Partial<Record<SituationKey, number[][]>>;
    }): Promise<{ok: true} | {ok: false; error: string}> => {
      setState((prev) => ({
        ...prev,
        incomeSources: payload.incomeSources ?? prev.incomeSources,
        dependents: payload.dependents ?? prev.dependents,
        biggestWorries: payload.biggestWorries ?? prev.biggestWorries,
        contextMultiAnswers: payload.contextMultiAnswers
          ? {...prev.contextMultiAnswers, ...payload.contextMultiAnswers}
          : prev.contextMultiAnswers,
      }));
      const user = getActiveAuthUser();
      if (!user) return {ok: true};
      try {
        const idToken = await user.getIdToken();
        const res = await api.saveMultiIntake(payload, idToken);
        setState((prev) => ({
          ...prev,
          incomeSources: res.incomeSources,
          dependents: res.dependents,
          biggestWorries: res.biggestWorries,
          personalContext: res.personalContext ?? prev.personalContext,
          suggestedQuestionsByArea: {},
        }));
        return {ok: true};
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not save your choices.';
        return {ok: false, error: msg};
      }
    },
    []
  );

  const loadTodayMoments = useCallback(async (): Promise<TodayMomentRecord[]> => {
    const user = getActiveAuthUser();
    if (!user) return [];
    try {
      const idToken = await user.getIdToken();
      const res = await api.getTodayMoments(idToken);
      setState((prev) => ({...prev, todayMoments: res.moments}));
      return res.moments;
    } catch {
      return [];
    }
  }, []);

  const dismissMomentSafety = useCallback(() => {
    setState((prev) => ({...prev, momentSafetyResponse: null}));
  }, []);

  const submitTodayMoment = useCallback(
    async (payload: {
      eventType: TodayMomentEventType;
      customText?: string;
      eventTime?: string | null;
      area?: PillarKey;
    }): Promise<
      | {ok: true; moment?: TodayMomentRecord; safetyResponse?: SafetyResponseUi}
      | {ok: false; error: string}
    > => {
      const user = getActiveAuthUser();
      if (!user) {
        return {ok: false, error: 'Please sign in to get timing for your moment.'};
      }
      setState((prev) => ({
        ...prev,
        momentSubmitting: true,
        momentError: null,
        momentSafetyResponse: null,
      }));
      try {
        const idToken = await user.getIdToken();
        const chartInput =
          state.dob && state.birthPlace
            ? {
                birthDate: state.dob,
                birthTime: state.timeConfidence === 'unknown' ? null : state.tob,
                timeConfidence: state.timeConfidence,
                lat: state.birthPlace.lat,
                lng: state.birthPlace.lng,
              }
            : undefined;
        const res = await api.createTodayMoment(
          {
            eventType: payload.eventType,
            customText: payload.customText,
            eventTime: payload.eventTime ?? null,
            area: payload.area ?? state.activeHomeTab ?? state.primaryFocus,
            language: state.language,
            chartInput,
          },
          idToken
        );
        if (res.safetyIntercepted && res.safetyResponse) {
          setState((prev) => ({
            ...prev,
            momentSubmitting: false,
            momentError: null,
            momentSafetyResponse: res.safetyResponse ?? null,
          }));
          return {ok: true, safetyResponse: res.safetyResponse};
        }
        const moment = res.moment!;
        setState((prev) => ({
          ...prev,
          momentSubmitting: false,
          momentError: null,
          momentSafetyResponse: null,
          todayMoments: [moment, ...prev.todayMoments.filter((m) => m.id !== moment.id)],
        }));
        return {ok: true, moment};
      } catch (err) {
        const msg =
          err instanceof Error && err.message.trim()
            ? err.message.trim()
            : 'Could not prepare timing for this moment right now.';
        setState((prev) => ({...prev, momentSubmitting: false, momentError: msg}));
        return {ok: false, error: msg};
      }
    },
    [
      state.dob,
      state.tob,
      state.timeConfidence,
      state.birthPlace,
      state.activeHomeTab,
      state.primaryFocus,
      state.language,
    ]
  );

  const rateTodayMomentOutcome = useCallback(
    async (
      momentId: string,
      outcome: MomentOutcome,
      note?: string
    ): Promise<{ok: true} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) return {ok: false, error: 'Please sign in first.'};
      try {
        const idToken = await user.getIdToken();
        const res = await api.saveMomentOutcome(momentId, {outcome, note}, idToken);
        setState((prev) => ({
          ...prev,
          todayMoments: prev.todayMoments.map((m) => (m.id === momentId ? res.moment : m)),
          focusedMomentId: prev.focusedMomentId === momentId ? null : prev.focusedMomentId,
        }));
        showToast('Saved — we’ll use this to make future timing sharper.');
        return {ok: true};
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not save outcome right now.';
        return {ok: false, error: msg};
      }
    },
    [showToast]
  );

  const connectCalendar = useCallback(async (): Promise<
    {ok: true; events: CalendarEventPrefill[]} | {ok: false; error: string}
  > => {
    const res = await connectGoogleCalendar();
    if (res.connected) {
      setState((prev) => ({
        ...prev,
        calendarConnected: true,
        calendarEvents: res.events,
      }));
      showToast(
        res.events.length > 0
          ? `Connected Google Calendar — ${res.events.length} event${res.events.length === 1 ? '' : 's'} ready for today.`
          : 'Connected Google Calendar — no remaining events today.'
      );
      return {ok: true, events: res.events};
    }
    const errMsg = res.error || 'Could not connect Google Calendar right now.';
    showToast(errMsg);
    return {ok: false, error: errMsg};
  }, [showToast]);

  const disconnectCalendar = useCallback(() => {
    disconnectGoogleCalendar();
    setState((prev) => ({
      ...prev,
      calendarConnected: false,
      calendarEvents: [],
    }));
    showToast('Google Calendar disconnected.');
  }, [showToast]);

  const clearFocusedMoment = useCallback(() => {
    setState((prev) => ({...prev, focusedMomentId: null}));
  }, []);

  const refreshRoomsBundle = useCallback(
    async (areaOverride?: PillarKey): Promise<RoomsBundleResponse | null> => {
      const user = getActiveAuthUser();
      if (!user) return null;
      const targetArea = areaOverride ?? state.activeHomeTab ?? state.primaryFocus ?? 'dharma';
      setState((prev) => ({...prev, roomsLoading: true}));
      try {
        const idToken = await user.getIdToken();
        const bundle = await api.getRoomsBundle(targetArea, state.language, idToken);
        setState((prev) => ({
          ...prev,
          roomsBundle: bundle,
          roomsLoading: false,
          compassState:
            bundle.dailyPayload && prev.compassState
              ? {
                  ...prev.compassState,
                  dailyPayloadsByPillar: {
                    ...(prev.compassState.dailyPayloadsByPillar ?? {}),
                    [bundle.area]: bundle.dailyPayload,
                  },
                }
              : prev.compassState,
        }));
        return bundle;
      } catch {
        setState((prev) => ({...prev, roomsLoading: false}));
        return null;
      }
    },
    [state.activeHomeTab, state.primaryFocus, state.language]
  );

  const submitDailyContextChipAction = useCallback(
    async (
      area: PillarKey,
      chipKey: string
    ): Promise<{ok: true; safetyResponse?: SafetyResponseUi} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) {
        const msg = 'Please sign in first.';
        showToast(msg);
        return {ok: false, error: msg};
      }
      try {
        const idToken = await user.getIdToken();
        const res = await api.submitDailyContextChip(
          {area, chipKey, language: state.language},
          idToken
        );
        if (res.safetyIntercepted && res.safetyResponse) {
          return {ok: true, safetyResponse: res.safetyResponse};
        }
        setState((prev) => ({
          ...prev,
          compassState: prev.compassState
            ? {
                ...prev.compassState,
                dailyPayloadsByPillar: {
                  ...(prev.compassState.dailyPayloadsByPillar ?? {}),
                  [area]: res.payload,
                },
              }
            : prev.compassState,
          roomsBundle: prev.roomsBundle
            ? {
                ...prev.roomsBundle,
                dailyPayload:
                  prev.roomsBundle.area === area ? res.payload : prev.roomsBundle.dailyPayload,
                openLoops: [
                  res.loop,
                  ...prev.roomsBundle.openLoops.filter((l) => l.id !== res.loop.id),
                ],
              }
            : prev.roomsBundle,
        }));
        await refreshRoomsBundle(area);
        return {ok: true};
      } catch (err) {
        const msg =
          err instanceof Error && err.message.trim()
            ? err.message
            : "Couldn't save, try again";
        showToast(msg);
        return {ok: false, error: msg};
      }
    },
    [state.language, refreshRoomsBundle, showToast]
  );

  // Auto-load unified Product v2 rooms bundle when signed in and viewing the main app
  useEffect(() => {
    if (!state.uid || state.screen !== 'app') return;
    void refreshRoomsBundle(state.activeHomeTab);
  }, [state.uid, state.screen, state.activeHomeTab, state.language, refreshRoomsBundle]);

  const submitBrainDump = useCallback(
    async (
      rawText: string
    ): Promise<
      | {ok: true; result?: BrainDumpSortResponse; safetyResponse?: SafetyResponseUi}
      | {ok: false; error: string}
    > => {
      const user = getActiveAuthUser();
      if (!user) {
        const msg = 'Please sign in first.';
        showToast(msg);
        return {ok: false, error: msg};
      }
      try {
        const idToken = await user.getIdToken();
        const res = await api.submitBrainDump(
          {rawText, area: state.activeHomeTab, language: state.language},
          idToken
        );
        if (res.safetyIntercepted && res.safetyResponse) {
          return {ok: true, safetyResponse: res.safetyResponse};
        }
        if (Array.isArray(res.loops) && res.loops.length > 0) {
          const newIds = new Set(res.loops.map((l) => l.id));
          setState((prev) =>
            prev.roomsBundle
              ? {
                  ...prev,
                  roomsBundle: {
                    ...prev.roomsBundle,
                    openLoops: [
                      ...res.loops,
                      ...prev.roomsBundle.openLoops.filter((l) => !newIds.has(l.id)),
                    ],
                  },
                }
              : prev
          );
        }
        await refreshRoomsBundle(state.activeHomeTab);
        return {ok: true, result: res};
      } catch (err) {
        const msg =
          err instanceof Error && err.message.trim()
            ? err.message
            : "Couldn't save, try again";
        showToast(msg);
        return {ok: false, error: msg};
      }
    },
    [state.activeHomeTab, state.language, refreshRoomsBundle, showToast]
  );

  const updateOpenLoopAction = useCallback(
    async (
      loopId: string,
      payload: {
        action: 'settle' | 'halve_redate' | 'toggle_alert' | 'park' | 'set_due_date';
        whatHelped?: string;
        alertEnabled?: boolean;
        dueDate?: string | null;
      }
    ): Promise<{ok: true; safetyResponse?: SafetyResponseUi} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) {
        const msg = 'Please sign in first.';
        showToast(msg);
        return {ok: false, error: msg};
      }
      try {
        const idToken = await user.getIdToken();
        const res = await api.updateOpenLoop(loopId, payload, idToken);
        if (res.safetyIntercepted && res.safetyResponse) {
          return {ok: true, safetyResponse: res.safetyResponse};
        }
        setState((prev) =>
          prev.roomsBundle
            ? {
                ...prev,
                roomsBundle: {
                  ...prev.roomsBundle,
                  openLoops: res.openLoops,
                  sundayReview: res.sundayReview,
                },
              }
            : prev
        );
        await refreshRoomsBundle(state.activeHomeTab);
        return {ok: true};
      } catch (err) {
        const msg =
          err instanceof Error && err.message.trim()
            ? err.message
            : "Couldn't save, try again";
        showToast(msg);
        return {ok: false, error: msg};
      }
    },
    [state.activeHomeTab, refreshRoomsBundle, showToast]
  );

  const acceptTodayMoveAction = useCallback(
    async (
      text: string,
      linkedLoopId?: string | null
    ): Promise<{ok: true} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) {
        const msg = 'Please sign in first.';
        showToast(msg);
        return {ok: false, error: msg};
      }
      try {
        const idToken = await user.getIdToken();
        const res = await api.acceptTodayMove(
          {area: state.activeHomeTab, text, linkedLoopId},
          idToken
        );
        setState((prev) =>
          prev.roomsBundle
            ? {
                ...prev,
                roomsBundle: {...prev.roomsBundle, todayMove: res.move},
              }
            : prev
        );
        showToast("Committed — we'll check in tomorrow morning.");
        return {ok: true};
      } catch (err) {
        const msg =
          err instanceof Error && err.message.trim()
            ? err.message
            : "Couldn't save, try again";
        showToast(msg);
        return {ok: false, error: msg};
      }
    },
    [state.activeHomeTab, showToast]
  );

  const rateDailyMoveAction = useCallback(
    async (
      moveId: string,
      outcome: 'done' | 'partly' | 'not_yet'
    ): Promise<{ok: true} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) {
        const msg = 'Please sign in first.';
        showToast(msg);
        return {ok: false, error: msg};
      }
      try {
        const idToken = await user.getIdToken();
        const res = await api.rateDailyMoveOutcome(moveId, outcome, idToken);
        setState((prev) =>
          prev.roomsBundle
            ? {
                ...prev,
                roomsBundle: {
                  ...prev.roomsBundle,
                  yesterdayMovePending:
                    prev.roomsBundle.yesterdayMovePending?.id === moveId
                      ? null
                      : prev.roomsBundle.yesterdayMovePending,
                  todayMove:
                    prev.roomsBundle.todayMove?.id === moveId ? res.move : prev.roomsBundle.todayMove,
                },
              }
            : prev
        );
        showToast('Saved — thank you for checking in.');
        return {ok: true};
      } catch (err) {
        const msg =
          err instanceof Error && err.message.trim()
            ? err.message
            : "Couldn't save, try again";
        showToast(msg);
        return {ok: false, error: msg};
      }
    },
    [showToast]
  );

  const saveCashRunwayAction = useCallback(
    async (
      savingsInr: number,
      monthlySpendInr: number
    ): Promise<{ok: true; runway: CashRunwayRecord} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) {
        const msg = 'Please sign in first.';
        showToast(msg);
        return {ok: false, error: msg};
      }
      try {
        const idToken = await user.getIdToken();
        const res = await api.saveCashRunway({savingsInr, monthlySpendInr}, idToken);
        setState((prev) =>
          prev.roomsBundle
            ? {
                ...prev,
                roomsBundle: {...prev.roomsBundle, cashRunway: res.runway},
              }
            : prev
        );
        return {ok: true, runway: res.runway};
      } catch (err) {
        const msg =
          err instanceof Error && err.message.trim()
            ? err.message
            : "Couldn't save, try again";
        showToast(msg);
        return {ok: false, error: msg};
      }
    },
    [showToast]
  );

  const checkMoneyDecisionAction = useCallback(
    async (
      input: MoneyDecisionInput
    ): Promise<
      | {ok: true; verdict?: MoneyDecisionVerdict; safetyResponse?: SafetyResponseUi}
      | {ok: false; error: string}
    > => {
      const user = getActiveAuthUser();
      if (!user) return {ok: false, error: 'Please sign in first.'};
      try {
        const idToken = await user.getIdToken();
        const res = await api.checkMoneyDecision({...input, language: state.language}, idToken);
        if (res.safetyIntercepted && res.safetyResponse) {
          return {ok: true, safetyResponse: res.safetyResponse};
        }
        return {ok: true, verdict: res.verdict};
      } catch (err) {
        const msg =
          err instanceof Error && err.message.trim()
            ? err.message
            : 'Unable to check decision right now.';
        showToast(msg);
        return {ok: false, error: msg};
      }
    },
    [state.language, showToast]
  );

  const saveDecisionToJournalAction = useCallback(
    async (payload: {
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
    }): Promise<{ok: true} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) {
        const msg = 'Please sign in first.';
        showToast(msg);
        return {ok: false, error: msg};
      }
      try {
        const idToken = await user.getIdToken();
        const res = await api.saveDecisionToJournal(payload, idToken);
        setState((prev) =>
          prev.roomsBundle
            ? {
                ...prev,
                roomsBundle: {
                  ...prev.roomsBundle,
                  decisions: res.journal?.decisions ?? [res.decision, ...prev.roomsBundle.decisions],
                  tentativePattern: res.journal?.tentativePattern ?? prev.roomsBundle.tentativePattern,
                },
              }
            : prev
        );
        showToast(
          payload.remindOnDate
            ? 'Reminder saved for your clearer window.'
            : 'Saved to journal — check-in reminder scheduled.'
        );
        return {ok: true};
      } catch (err) {
        const msg =
          err instanceof Error && err.message.trim()
            ? err.message
            : "Couldn't save, try again";
        showToast(msg);
        return {ok: false, error: msg};
      }
    },
    [showToast]
  );

  const checkInDecisionAction = useCallback(
    async (
      decisionId: string,
      payload: {
        outcome: DecisionCheckInOutcome;
        feeling: DecisionFeelingOutcome;
        note?: string;
      }
    ): Promise<{ok: true} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) {
        const msg = 'Please sign in first.';
        showToast(msg);
        return {ok: false, error: msg};
      }
      try {
        const idToken = await user.getIdToken();
        const res = await api.checkInDecision(decisionId, payload, idToken);
        setState((prev) =>
          prev.roomsBundle
            ? {
                ...prev,
                roomsBundle: {
                  ...prev.roomsBundle,
                  decisions: res.journal?.decisions ?? prev.roomsBundle.decisions,
                  tentativePattern: res.journal?.tentativePattern ?? prev.roomsBundle.tentativePattern,
                },
              }
            : prev
        );
        showToast('Check-in recorded.');
        return {ok: true};
      } catch (err) {
        const msg =
          err instanceof Error && err.message.trim()
            ? err.message
            : "Couldn't save, try again";
        showToast(msg);
        return {ok: false, error: msg};
      }
    },
    [showToast]
  );

  const rankCareerDatesAction = useCallback(
    async (
      candidateDates: string[],
      eventLabel?: string
    ): Promise<
      | {ok: true; ranked?: RankedCareerDate[]; safetyResponse?: SafetyResponseUi}
      | {ok: false; error: string}
    > => {
      const user = getActiveAuthUser();
      if (!user) return {ok: false, error: 'Please sign in first.'};
      try {
        const idToken = await user.getIdToken();
        const res = await api.rankCareerDates(
          {candidateDates, eventLabel, language: state.language},
          idToken
        );
        if (res.safetyIntercepted && res.safetyResponse) {
          return {ok: true, safetyResponse: res.safetyResponse};
        }
        return {ok: true, ranked: res.ranked};
      } catch (err) {
        return {ok: false, error: err instanceof Error ? err.message : 'Unable to rank dates.'};
      }
    },
    [state.language]
  );

  const lockCareerDateAction = useCallback(
    async (payload: {
      title: string;
      dateIso: string;
      badge: CareerRankBadge;
      slotLabel: string;
    }): Promise<{ok: true; lock: CareerLockedDateRecord} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) return {ok: false, error: 'Please sign in first.'};
      try {
        const idToken = await user.getIdToken();
        const res = await api.lockCareerDate(payload, idToken);
        setState((prev) =>
          prev.roomsBundle
            ? {
                ...prev,
                roomsBundle: {
                  ...prev.roomsBundle,
                  careerLocks: [res.lock, ...prev.roomsBundle.careerLocks],
                },
              }
            : prev
        );
        showToast('Date locked — reminders set 2 nights before and morning of.');
        return {ok: true, lock: res.lock};
      } catch (err) {
        return {ok: false, error: err instanceof Error ? err.message : 'Unable to lock date.'};
      }
    },
    [showToast]
  );

  const compareCareerOffersAction = useCallback(
    async (
      offers: OfferCompareRowInput[],
      regretTestAnswer: string
    ): Promise<
      | {ok: true; result?: OfferCompareResponse; safetyResponse?: SafetyResponseUi}
      | {ok: false; error: string}
    > => {
      const user = getActiveAuthUser();
      if (!user) return {ok: false, error: 'Please sign in first.'};
      try {
        const idToken = await user.getIdToken();
        const res = await api.compareCareerOffers(
          {offers, regretTestAnswer, language: state.language},
          idToken
        );
        if (res.safetyIntercepted && res.safetyResponse) {
          return {ok: true, safetyResponse: res.safetyResponse};
        }
        return {ok: true, result: res.result};
      } catch (err) {
        return {ok: false, error: err instanceof Error ? err.message : 'Unable to compare offers.'};
      }
    },
    [state.language]
  );

  const addCareerPipelineItemAction = useCallback(
    async (payload: {
      company: string;
      roleTitle: string;
      stage?: CareerPipelineStage;
      notes?: string;
    }): Promise<
      | {ok: true; item?: CareerPipelineItem; safetyResponse?: SafetyResponseUi}
      | {ok: false; error: string}
    > => {
      const user = getActiveAuthUser();
      if (!user) return {ok: false, error: 'Please sign in first.'};
      try {
        const idToken = await user.getIdToken();
        const res = await api.addCareerPipelineItem(payload, idToken);
        if (res.safetyIntercepted && res.safetyResponse) {
          return {ok: true, safetyResponse: res.safetyResponse};
        }
        if (res.item) {
          const added = res.item;
          setState((prev) =>
            prev.roomsBundle
              ? {
                  ...prev,
                  roomsBundle: {
                    ...prev.roomsBundle,
                    careerPipeline: [added, ...prev.roomsBundle.careerPipeline],
                  },
                }
              : prev
          );
          showToast('Added — day-6 follow-up reminder scheduled.');
        }
        return {ok: true, item: res.item};
      } catch (err) {
        return {ok: false, error: err instanceof Error ? err.message : 'Unable to add role.'};
      }
    },
    [showToast]
  );

  const updateCareerPipelineStageAction = useCallback(
    async (
      itemId: string,
      stage: CareerPipelineStage
    ): Promise<{ok: true} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) return {ok: false, error: 'Please sign in first.'};
      try {
        const idToken = await user.getIdToken();
        const res = await api.updateCareerPipelineStage(itemId, stage, idToken);
        setState((prev) =>
          prev.roomsBundle
            ? {
                ...prev,
                roomsBundle: {
                  ...prev.roomsBundle,
                  careerPipeline: prev.roomsBundle.careerPipeline.map((it) =>
                    it.id === itemId ? res.item : it
                  ),
                },
              }
            : prev
        );
        return {ok: true};
      } catch (err) {
        return {ok: false, error: err instanceof Error ? err.message : 'Unable to update stage.'};
      }
    },
    []
  );

  const loadReportPreview = useCallback(async (): Promise<ReportSamplePreviewResponse | null> => {
    const user = getActiveAuthUser();
    if (!user) return null;
    setState((prev) => ({...prev, reportPreviewLoading: true}));
    try {
      const idToken = await user.getIdToken();
      const preview = await api.getReportPreview(state.activeHomeTab, state.language, idToken);
      setState((prev) => ({...prev, reportPreview: preview, reportPreviewLoading: false}));
      return preview;
    } catch {
      setState((prev) => ({...prev, reportPreviewLoading: false}));
      return null;
    }
  }, [state.activeHomeTab, state.language]);

  const logV2ToolOpen = useCallback(
    (toolKey: string, eventType: V2MeasureEventType = 'tool_opened') => {
      const user = getActiveAuthUser();
      if (!user) return;
      void user
        .getIdToken()
        .then((idToken) =>
          api.logV2Measure({eventType, area: state.activeHomeTab, toolKey}, idToken)
        )
        .catch(() => {});
    },
    [state.activeHomeTab]
  );

  const setMoneyPrefillDate = useCallback((dateIso: string | null) => {
    setState((prev) => ({...prev, moneyPrefillDate: dateIso}));
  }, []);

  const openMoneyRoomForLoop = useCallback((loop: OpenLoopRecord) => {
    setState((prev) => ({
      ...prev,
      moneyPrefillLoop: loop,
      moneyPrefillDate: loop.dueDate ?? null,
      overlay: 'money_room',
      hasNavigatedPastFirstScreen: true,
    }));
  }, []);

  const clearMoneyPrefillLoop = useCallback(() => {
    setState((prev) => ({...prev, moneyPrefillLoop: null}));
  }, []);

  const trimmedName = state.name.trim() || 'Friend';
  const initials = trimmedName.slice(0, 1).toUpperCase();
  const greeting = getIstGreeting(state.language);
  const currentStreak = state.dailyStatus ? state.dailyStatus.streak : state.today.done ? 1 : 0;
  const shouldShowPushOptIn = Boolean(
    state.pushConfig.enabled &&
      state.pushConfig.vapidKey &&
      state.dailyNoteOpens >= 2 &&
      !state.pushOptedIn &&
      !state.pushPromptDismissed
  );

  const setPendingAskQuestion = useCallback((q: string | null) => {
    const cleaned = q ? q.trim().slice(0, 280) : null;
    setState((prev) => ({
      ...prev,
      pendingAskQuestion: cleaned,
      ...(cleaned ? {askDraft: cleaned} : {}),
    }));
  }, []);

  const setPostUnlockPendingAsk = useCallback(
    (pending: {question: string; forProfileId: string; inputSource: 'chip' | 'typed'} | null) => {
      setState((prev) => ({
        ...prev,
        postUnlockPendingAsk: pending
          ? {
              question: pending.question.trim().slice(0, 280),
              forProfileId: (pending.forProfileId || 'self').trim() || 'self',
              inputSource: pending.inputSource,
            }
          : null,
      }));
    },
    []
  );

  const setSelectedProfileId = useCallback((profileId: string) => {
    const next = (profileId || 'self').trim() || 'self';
    selectedProfileIdRef.current = next;
    writeStoredSelectedProfileId(next);
    setState((prev) => ({...prev, selectedProfileId: next}));
  }, []);

  const refreshBillingCatalog = useCallback(async (): Promise<BillingCatalogResponse | null> => {
    const user = getActiveAuthUser();
    if (!user) return null;
    try {
      const idToken = await user.getIdToken();
      const catalog = await api.getBillingCatalog(idToken);
      setState((prev) => ({...prev, billingCatalog: catalog}));
      return catalog;
    } catch {
      return null;
    }
  }, []);

  const purchaseBillingItemAction = useCallback(
    async (
      itemKey: BillingItemKey,
      options?: {personId?: string; partnerId?: string; extraMembers?: number}
    ): Promise<
      | {
          ok: true;
          message: string;
          alreadyUnlocked?: boolean;
          subscriptionWelcomePlan?: 'plus' | 'family';
        }
      | {ok: false; error: string}
    > => {
      const user = getActiveAuthUser();
      if (!user) return {ok: false, error: 'Please sign in first.'};
      try {
        const idToken = await user.getIdToken();
        let activeCatalog = state.billingCatalog;
        if (!activeCatalog) {
          activeCatalog = await api.getBillingCatalog(idToken).catch(() => null);
          if (activeCatalog) {
            setState((prev) => ({...prev, billingCatalog: activeCatalog}));
          }
        }

        if (activeCatalog?.useRazorpayCheckout) {
          // 1) Extra Family Member add-on (+₹99/mo) on active Family subscription
          if (itemKey === 'addon_extra_member') {
            const currentExtra = Math.max(0, activeCatalog.state?.extraMemberSlots ?? 0);
            const targetExtra = Math.min(3, currentExtra + 1);
            if (activeCatalog.state?.activeSubscription !== 'family') {
              const msg = 'Subscribe to Divyantar Family first to add extra family members (+₹99/month).';
              showToast(msg);
              return {ok: false, error: msg};
            }
            if (currentExtra >= 3) {
              const msg = 'Maximum 6 family profiles already reached.';
              showToast(msg);
              return {ok: false, error: msg};
            }
            const res = await api.updateFamilySubscriptionAddon(
              {extraMembers: targetExtra},
              idToken
            );
            setState((prev) => ({
              ...prev,
              ...(prev.billingCatalog && res.state
                ? {billingCatalog: {...prev.billingCatalog, state: res.state}}
                : {}),
            }));
            void api
              .getBillingCatalog(idToken)
              .then((catalog) => setState((prev) => ({...prev, billingCatalog: catalog})))
              .catch(() => {});
            showToast(res.message);
            return {ok: true, message: res.message};
          }

          // 2) Monthly Razorpay Subscriptions (Plus ₹299/mo, Family ₹599/mo)
          if (itemKey === 'sub_plus' || itemKey === 'sub_family') {
            if (!activeCatalog.subscriptionsEnabled) {
              const msg = 'Monthly subscriptions are not available right now.';
              showToast(msg);
              return {ok: false, error: msg};
            }
            const planKey = itemKey === 'sub_family' ? 'FAMILY' : 'PLUS';
            const subOrder = await api.createRazorpaySubscription(
              {
                planKey,
                extraMembers: planKey === 'FAMILY' ? (options?.extraMembers ?? 0) : 0,
              },
              idToken
            );

            const {openRazorpaySubscriptionCheckout} = await import('../lib/razorpayCheckout');
            const subOpenValueInr =
              subOrder.amountInr ??
              BILLING_CATALOG_ITEMS[itemKey]?.priceInr ??
              (planKey === 'FAMILY' ? 599 : 299);
            trackAnalyticsEvent('checkout_open', {
              item_key: itemKey,
              value: subOpenValueInr,
              currency: 'INR',
            });
            const outcome = await openRazorpaySubscriptionCheckout(subOrder);

            if (outcome.outcome === 'cancelled') {
              const msg = 'Subscription setup not completed, nothing was charged';
              showToast(msg);
              return {ok: false, error: msg};
            }
            if (outcome.outcome === 'failed') {
              const msg = outcome.reason || 'Payment failed, try another method';
              showToast(msg);
              return {ok: false, error: msg};
            }

            try {
              const verified = await api.verifyRazorpaySubscription(outcome.response, idToken);
              const subValueInr =
                verified.subscription?.amountInr ??
                BILLING_CATALOG_ITEMS[itemKey]?.priceInr ??
                (planKey === 'FAMILY' ? 599 : 299);
              const subPurchaseEventId =
                verified.metaPurchaseEventId || outcome.response.razorpay_payment_id;
              trackAnalyticsEvent('subscribe_success', {
                item_key: itemKey,
                plan_key: planKey.toLowerCase(),
                value: subValueInr,
                currency: 'INR',
                is_first_charge: verified.isFirstCharge ?? true,
                ...(verified.metaEventId ? {meta_event_id: verified.metaEventId} : {}),
                ...(subPurchaseEventId ? {meta_purchase_event_id: subPurchaseEventId} : {}),
              });
              const toastMsg = verified.message || `${subOrder.description} active.`;
              setState((prev) => ({
                ...prev,
                ...(prev.billingCatalog && verified.state
                  ? {billingCatalog: {...prev.billingCatalog, state: verified.state}}
                  : {}),
              }));
              void api
                .getBillingCatalog(idToken)
                .then((catalog) => setState((prev) => ({...prev, billingCatalog: catalog})))
                .catch(() => {});
              showToast(toastMsg);
              return {
                ok: true,
                message: toastMsg,
                alreadyUnlocked: Boolean(verified.alreadyGranted),
                subscriptionWelcomePlan: planKey === 'FAMILY' ? 'family' : 'plus',
              };
            } catch {
              // Poll /api/billing/subscription up to 60s for webhook activation
              showToast('Confirming subscription…');
              const pollDeadline = Date.now() + 60_000;
              while (Date.now() < pollDeadline) {
                await new Promise((resolve) => window.setTimeout(resolve, 3000));
                try {
                  const subStatus = await api.getCurrentSubscription(idToken);
                  if (subStatus.subscription?.status === 'active') {
                    const subValueInr =
                      subStatus.subscription.amountInr ??
                      BILLING_CATALOG_ITEMS[itemKey]?.priceInr ??
                      (planKey === 'FAMILY' ? 599 : 299);
                    const fallbackSubEventId = `subscribe_${subStatus.subscription.razorpaySubscriptionId}_${outcome.response.razorpay_payment_id || 'init'}`;
                    const fallbackPurchaseEventId =
                      outcome.response.razorpay_payment_id ||
                      subStatus.subscription.razorpaySubscriptionId;
                    trackAnalyticsEvent('subscribe_success', {
                      item_key: itemKey,
                      plan_key: planKey.toLowerCase(),
                      value: subValueInr,
                      currency: 'INR',
                      is_first_charge: true,
                      meta_event_id: fallbackSubEventId,
                      meta_purchase_event_id: fallbackPurchaseEventId,
                    });
                    const catalog = await api.getBillingCatalog(idToken).catch(() => null);
                    if (catalog) {
                      setState((prev) => ({...prev, billingCatalog: catalog}));
                    }
                    const okMsg = `${subOrder.description} confirmed and active.`;
                    showToast(okMsg);
                    return {
                      ok: true,
                      message: okMsg,
                      subscriptionWelcomePlan: planKey === 'FAMILY' ? 'family' : 'plus',
                    };
                  }
                } catch {
                  // Keep polling until deadline
                }
              }
              const pendingMsg =
                'Confirming subscription… Check your plan status in the You tab in a moment.';
              showToast(pendingMsg);
              return {ok: false, error: pendingMsg};
            }
          }

          // 3) One-time Question Packs & Reports
          const launchSkus = new Set([
            'pack_1',
            'pack_3',
            'pack_10',
            'report_yearly',
            'report_couple',
          ]);
          if (!launchSkus.has(itemKey)) {
            const msg = 'This item is not available for online checkout right now.';
            showToast(msg);
            return {ok: false, error: msg};
          }

          const order = await api.createRazorpayOrder(
            {
              productId: itemKey as import('../types/v2BuildB').RazorpayLaunchProductId,
              personId: options?.personId,
              partnerId: options?.partnerId,
            },
            idToken
          );

          const {openRazorpayCheckout} = await import('../lib/razorpayCheckout');
          const openValueInr =
            Math.round((order.amount || 0) / 100) ||
            BILLING_CATALOG_ITEMS[itemKey]?.priceInr ||
            0;
          trackAnalyticsEvent('checkout_open', {
            item_key: itemKey,
            value: openValueInr,
            currency: 'INR',
          });
          const outcome = await openRazorpayCheckout(order);

          if (outcome.outcome === 'cancelled') {
            const msg = 'Payment not completed, nothing was charged';
            showToast(msg);
            return {ok: false, error: msg};
          }

          if (outcome.outcome === 'failed') {
            const msg = 'Payment failed, try another method';
            showToast(msg);
            return {ok: false, error: msg};
          }

          try {
            const verified = await api.verifyRazorpayPayment(outcome.response, idToken);
            const paidValueInr =
              verified.purchase?.amountInr ??
              (Math.round((order.amount || 0) / 100) ||
                BILLING_CATALOG_ITEMS[itemKey]?.priceInr ||
                0);
            const verifiedEventId =
              verified.metaEventId ||
              verified.purchase?.razorpayPaymentId ||
              outcome.response.razorpay_payment_id;
            trackAnalyticsEvent('payment_success', {
              item_key: itemKey,
              value: paidValueInr,
              currency: 'INR',
              ...(verifiedEventId ? {meta_event_id: verifiedEventId} : {}),
            });
            const toastMsg = verified.message || `${order.description} unlocked.`;
            setState((prev) => ({
              ...prev,
              ...(prev.billingCatalog && verified.state
                ? {
                    billingCatalog: {
                      ...prev.billingCatalog,
                      state: verified.state,
                    },
                  }
                : {}),
            }));
            void api
              .getBillingCatalog(idToken)
              .then((catalog) => setState((prev) => ({...prev, billingCatalog: catalog})))
              .catch(() => {});
            showToast(toastMsg);
            return {
              ok: true,
              message: toastMsg,
              alreadyUnlocked: Boolean(verified.alreadyGranted),
            };
          } catch {
            // Pending verification — poll purchase status up to 60s for webhook confirmation
            showToast('Confirming payment…');
            const pollDeadline = Date.now() + 60_000;
            while (Date.now() < pollDeadline) {
              await new Promise((resolve) => window.setTimeout(resolve, 3000));
              try {
                const statusRes = await api.getBillingPurchase(order.purchaseId, idToken);
                if (statusRes.purchase.status === 'paid') {
                  const paidValueInr =
                    statusRes.purchase.amountInr ??
                    (Math.round((order.amount || 0) / 100) ||
                      BILLING_CATALOG_ITEMS[itemKey]?.priceInr ||
                      0);
                  const fallbackPayEventId =
                    statusRes.purchase.razorpayPaymentId || outcome.response.razorpay_payment_id;
                  trackAnalyticsEvent('payment_success', {
                    item_key: itemKey,
                    value: paidValueInr,
                    currency: 'INR',
                    ...(fallbackPayEventId ? {meta_event_id: fallbackPayEventId} : {}),
                  });
                  const catalog = await api.getBillingCatalog(idToken).catch(() => null);
                  if (catalog) {
                    setState((prev) => ({...prev, billingCatalog: catalog}));
                  }
                  const okMsg = `${order.description} confirmed and unlocked.`;
                  showToast(okMsg);
                  return {ok: true, message: okMsg};
                }
                if (statusRes.purchase.status === 'failed') {
                  const failMsg = 'Payment failed, try another method';
                  showToast(failMsg);
                  return {ok: false, error: failMsg};
                }
              } catch {
                // Keep polling until deadline
              }
            }
            const pendingMsg =
              'Confirming payment… Check Purchase history in the You tab in a moment.';
            showToast(pendingMsg);
            return {ok: false, error: pendingMsg};
          }
        }

        const res = await api.purchaseBillingItem(itemKey, idToken);
        const toastMsg =
          (typeof res.message === 'string' && res.message.trim()) ||
          `${res.item?.title || 'Plan'} unlocked.`;
        // Apply updated billing state immediately (instant unlock without waiting for extra GET)
        setState((prev) => ({
          ...prev,
          ...(prev.billingCatalog && res.state
            ? {
                billingCatalog: {
                  ...prev.billingCatalog,
                  state: res.state,
                },
              }
            : {}),
        }));
        // Background refresh full catalog so item metadata stays in sync
        void api
          .getBillingCatalog(idToken)
          .then((catalog) => setState((prev) => ({...prev, billingCatalog: catalog})))
          .catch(() => {});
        showToast(toastMsg);
        return {ok: true, message: toastMsg, alreadyUnlocked: Boolean(res.alreadyUnlocked)};
      } catch (err) {
        const msg = err instanceof Error && err.message.trim()
          ? err.message
          : 'Unable to activate right now.';
        showToast(msg);
        return {ok: false, error: msg};
      }
    },
    [showToast, state.billingCatalog]
  );

  const refreshFamilyOverview = useCallback(
    async (areaOverride?: PillarKey): Promise<FamilyOverviewResponse | null> => {
      const user = getActiveAuthUser();
      if (!user) return null;
      try {
        const idToken = await user.getIdToken();
        const overview = await api.getFamilyOverview(
          {area: areaOverride ?? state.activeHomeTab ?? 'kama', language: state.language},
          idToken
        );
        setState((prev) => {
          const members = overview?.members ?? [];
          const currentPid = prev.selectedProfileId || 'self';
          let nextPid = currentPid;
          if (currentPid !== 'self') {
            if (currentPid === 'us_two') {
              if (members.length === 0) nextPid = 'self';
            } else if (currentPid.startsWith('couple:')) {
              const partnerId = currentPid.slice('couple:'.length);
              if (!members.some((m) => m.id === partnerId)) nextPid = 'self';
            } else if (!members.some((m) => m.id === currentPid)) {
              nextPid = 'self';
            }
          }
          if (nextPid !== currentPid) {
            writeStoredSelectedProfileId(nextPid);
          }
          return {...prev, familyOverview: overview, selectedProfileId: nextPid};
        });
        return overview;
      } catch {
        return null;
      }
    },
    [state.activeHomeTab, state.language]
  );

  const addFamilyMemberAction = useCallback(
    async (
      input: AddFamilyMemberInput
    ): Promise<{ok: true} | {ok: false; error: string; code?: string}> => {
      const user = getActiveAuthUser();
      if (!user) return {ok: false, error: 'Please sign in first.'};
      try {
        const idToken = await user.getIdToken();
        const res = await api.addFamilyMember(input, idToken);
        if (res.overview) {
          setState((prev) => ({...prev, familyOverview: res.overview!}));
        } else {
          await refreshFamilyOverview();
        }
        showToast(
          state.language === 'hi'
            ? `${input.name} परिवार में जुड़ गए।`
            : state.language === 'hinglish'
              ? `${input.name} aapke Parivaar mein jud gaye.`
              : `${input.name} added to your family.`
        );
        return {ok: true};
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not add member.';
        const code = err instanceof ApiRequestError ? err.code : undefined;
        showToast(msg);
        return {ok: false, error: msg, code};
      }
    },
    [refreshFamilyOverview, showToast, state.language]
  );

  const removeFamilyMemberAction = useCallback(
    async (
      memberId: string
    ): Promise<{ok: true; cooldownUntil: string} | {ok: false; error: string}> => {
      const user = getActiveAuthUser();
      if (!user) return {ok: false, error: 'Please sign in first.'};
      try {
        const idToken = await user.getIdToken();
        const res = await api.removeFamilyMember(memberId, idToken);
        setState((prev) => {
          const nextPid =
            prev.selectedProfileId === memberId || prev.selectedProfileId === `couple:${memberId}`
              ? 'self'
              : prev.selectedProfileId;
          if (nextPid !== prev.selectedProfileId) {
            writeStoredSelectedProfileId(nextPid);
          }
          return {
            ...prev,
            selectedProfileId: nextPid,
          };
        });
        await refreshFamilyOverview();
        showToast(
          state.language === 'hi'
            ? 'सदस्य हटाए गए। यह स्लॉट 30 दिन बाद फिर उपलब्ध होगा।'
            : 'Member removed. Slot becomes reusable after 30 days.'
        );
        return {ok: true, cooldownUntil: res.cooldownUntil};
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not remove member.';
        showToast(msg);
        return {ok: false, error: msg};
      }
    },
    [refreshFamilyOverview, showToast, state.language]
  );

  const refreshHomeSteps = useCallback(async (): Promise<HomeStepProgressRecord | null> => {
    const user = getActiveAuthUser();
    if (!user) return null;
    try {
      const idToken = await user.getIdToken();
      const res = await api.getHomeSteps(idToken);
      setState((prev) => ({...prev, homeStepProgress: res.progress}));
      return res.progress;
    } catch {
      return null;
    }
  }, []);

  const toggleHomeStepAction = useCallback(
    async (askId: string, stepIndex: number, done: boolean, labels?: string[]) => {
      const user = getActiveAuthUser();
      // Optimistic local toggle
      setState((prev) => {
        const cur = prev.homeStepProgress;
        const steps = (
          cur?.steps ?? [0, 1, 2].map((i) => ({index: i, text: labels?.[i] ?? '', done: false}))
        ).map((s, idx) => (idx === stepIndex ? {...s, done} : s));
        return {
          ...prev,
          homeStepProgress: {
            uid: prev.uid || '',
            askId,
            steps,
            updatedAt: new Date().toISOString(),
          },
        };
      });
      if (!user) return;
      try {
        const idToken = await user.getIdToken();
        const res = await api.toggleHomeStep({askId, stepIndex, done, labels}, idToken);
        setState((prev) => ({...prev, homeStepProgress: res.progress}));
      } catch {
        // optimistic update kept
      }
    },
    []
  );

  // Lazy-load Build B billing catalog, Parivaar overview, and Home step progress when signed in
  useEffect(() => {
    if (!state.uid || !state.onboardingCompleted) return;
    void refreshBillingCatalog();
    void refreshFamilyOverview();
    void refreshHomeSteps();
  }, [state.uid, state.onboardingCompleted, refreshBillingCatalog, refreshFamilyOverview, refreshHomeSteps]);

  return (
    <AppStoreContext.Provider
      value={{
        state,
        setPendingAskQuestion,
        initials,
        greeting,
        currentStreak,
        shouldShowPushOptIn,
        testingOpenReport,
        goScreen,
        setTab,
        openOverlay,
        openPlansOverlay,
        openFamilyOverlay,
        closeOverlay,
        goBack,
        openTodayNote,
        selectMood,
        submitDailyMood,
        revealTodayCard,
        completeTodayNote,
        closeTodayNote,
        setName,
        setDob,
        setTob,
        setTimeConfidence,
        setPob,
        setBirthPlace,
        setSituation,
        setPillarRating,
        setPrimaryFocus,
        setSecondaryFocus,
        setUnsettledNote,
        setContextOption,
        setNote,
        setIntakeAnswer,
        setLanguage,
        saveLanguagePreference,
        setRange,
        setFit,
        submitFitFeedback,
        generateUserSummary,
        toggleStep,
        togglePractice,
        setSlot,
        sendChatReply,
        completeCall,
        openEditContext,
        askQuestion,
        askSuggestedChip,
        submitFreeFollowUpQuestion,
        rateAskAnswer,
        saveAskContextAnswer,
        rateDailyNote,
        setPackWouldActIntent,
        markPackViewed,
        setAskDraft,
        setPostUnlockPendingAsk,
        retryLastAsk,
        submitEveningCheckIn,
        dismissExitSurvey,
        submitExitSurvey,
        selectAskHistoryItem,
        refreshAskState,
        refreshCompassState,
        refreshDishaPlan,
        setSelectedPlanWeekNumber,
        toggleDishaPlanAction,
        createSecondaryMiniPlan,
        saveRatingsAndFocus,
        switchFocus,
        submitWeeklyCheckIn,
        completeWindowAction,
        submitTrackRecord,
        useDishaStreakSkip,
        updateNotificationPreference,
        updateCheckInDayOfWeek,
        dismissInAppReminder,
        dismissFirstSessionTour,
        loadYourSeason,
        loadPersonalContext,
        editPersonalContextItem,
        deletePersonalContextItem,
        exportMyDataJson,
        selectPastPack,
        openPay,
        cancelPay,
        setPayMethod,
        confirmPay,
        unlockWithTestMode,
        generateUserClarityPack,
        refreshUserPack,
        toggleClarityPackStep,
        submitSectionFeedback,
        submitCallRequest,
        payAndBookAstrologerCall,
        refreshCallRequest,
        enableDailyPushNotifications,
        dismissDailyPushPrompt,
        showToast,
        submitConsent,
        loadFirstReading,
        setHelpIntent,
        completePhase4Onboarding,
        completeOnboarding,
        saveProfileEdits,
        changePhoneNumber,
        deleteAccountAndData,
        signOutUser,
        refreshPricingConfig,
        openPaywallPlacement,
        logPaywallPlanSelect,
        confirmTestUnlock,
        dismissPaywall,
        switchHomeTab,
        dismissCoachMark,
        reopenCoachMark,
        saveMultiIntakeSelection,
        loadSuggestedQuestions,
        loadTodayMoments,
        submitTodayMoment,
        dismissMomentSafety,
        rateTodayMomentOutcome,
        connectCalendar,
        disconnectCalendar,
        clearFocusedMoment,
        refreshRoomsBundle,
        submitDailyContextChipAction,
        submitBrainDump,
        updateOpenLoopAction,
        acceptTodayMoveAction,
        rateDailyMoveAction,
        saveCashRunwayAction,
        checkMoneyDecisionAction,
        saveDecisionToJournalAction,
        checkInDecisionAction,
        rankCareerDatesAction,
        lockCareerDateAction,
        compareCareerOffersAction,
        addCareerPipelineItemAction,
        updateCareerPipelineStageAction,
        loadReportPreview,
        logV2ToolOpen,
        setMoneyPrefillDate,
        openMoneyRoomForLoop,
        clearMoneyPrefillLoop,
        setSelectedProfileId,
        refreshBillingCatalog,
        purchaseBillingItemAction,
        refreshFamilyOverview,
        addFamilyMemberAction,
        removeFamilyMemberAction,
        refreshHomeSteps,
        toggleHomeStepAction,
      }}
    >
      {children}
    </AppStoreContext.Provider>
  );
};

export function useAppStore(): AppStoreValue {
  const ctx = useContext(AppStoreContext);
  if (!ctx) {
    throw new Error('useAppStore must be used within AppStoreProvider');
  }
  return ctx;
}
