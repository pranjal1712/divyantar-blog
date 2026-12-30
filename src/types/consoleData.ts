import type {
  AskAnswerParts,
  AskAnswerTrace,
  ConsoleAskAnswerFeedback,
  SafetyResponseUi,
} from './dailyAsk.ts';

export type ConsoleRole = 'owner' | 'astrologer' | 'analyst';

export type ConsoleSourceDb = 'prod' | 'beta1';

export interface ConsoleMeResponse {
  email: string;
  uid: string;
  role: ConsoleRole;
  databaseId: string;
  legacyDbAvailable: boolean;
  canDownloadCsv: boolean;
  canDownloadAllExcel: boolean;
  canViewSafetyLog: boolean;
  canManageAccess: boolean;
  canSubmitFeedback: boolean;
}

export interface ConsoleAdminEntry {
  id: string;
  email: string;
  uid?: string | null;
  phone?: string | null;
  role: ConsoleRole;
  addedBy?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface ConsoleAuditEntry {
  id: string;
  actorEmail: string;
  actorUid: string;
  actorRole: ConsoleRole;
  action: string;
  target?: string | null;
  filters?: Record<string, string | number | boolean | null> | null;
  rowCount?: number | null;
  createdAt: string;
}

export interface ConsoleCountBreakdown {
  key: string;
  label: string;
  count: number;
}

export interface ConsoleLaunchHealth {
  dateIst: string;
  asksToday: number;
  failuresToday: number;
  geminiCostInrToday: number;
  otpsSentToday: number;
  globalSoftAlert: boolean;
  softAlertMessage: string | null;
}

export interface ConsoleOverviewResponse {
  generatedAt: string;
  includeTestData: boolean;
  includeBeta1: boolean;
  totalUsers: number;
  newUsersToday: number;
  newUsers7d: number;
  questionsToday: number;
  questions7d: number;
  questionsAll: number;
  questionsByArea: ConsoleCountBreakdown[];
  languageSplit: ConsoleCountBreakdown[];
  avgRatingScore: number | null;
  ratedQuestionsCount: number;
  ratingBreakdown: {
    accurate: number;
    partly: number;
    not_really: number;
  };
  avgCostPerQuestionUsd: number | null;
  costSampleSize: number;
  unknownBirthTimesCount: number;
  safetyRedirectsCount: number;
  launchHealth?: ConsoleLaunchHealth;
}

export interface ConsoleUserRow {
  uid: string;
  sourceDb: ConsoleSourceDb;
  name: string;
  phone: string;
  dob: string;
  birthTime: string;
  birthPlace: string;
  gender: string;
  language: string;
  signedUpAt: string;
  lastActiveAt: string;
  questionsCount: number;
  familyMembersCount: number;
  isTestAccount: boolean;
}

export interface ConsoleUsersResponse {
  items: ConsoleUserRow[];
  nextCursor: string | null;
  pageSize: number;
  hasMore: boolean;
  role: ConsoleRole;
}

export interface ConsoleFamilyMemberDetail {
  id: string;
  name: string;
  relation: string;
  dob: string;
  birthTime: string;
  birthPlace: string;
  gender: string;
  timeConfidence: string;
}

export interface ConsoleAskThreadItem {
  id: string;
  uid: string;
  sourceDb: ConsoleSourceDb;
  userName: string;
  userPhone: string;
  forProfileId: string;
  forProfileName: string;
  question: string;
  area: string;
  pillar: string | null;
  language: string;
  verdict: string | null;
  answer: AskAnswerParts | null;
  redirectMessage: string | null;
  model: string;
  latencyMs: number | null;
  costUsd: number | null;
  userRating: 'accurate' | 'partly' | 'not_really' | null;
  userRatingComment: string | null;
  offTopic: boolean;
  offTopicReason: string | null;
  safetyIntercepted: boolean;
  safetyRedirect: boolean;
  safetyKind: 'crisis_self_harm' | 'medical_symptom' | null;
  safetyResponse: SafetyResponseUi | null;
  answerTrace: AskAnswerTrace | null;
  consoleFeedback: ConsoleAskAnswerFeedback | null;
  rulesMatchedCount: number | null;
  engineVerdict: string | null;
  llmVerdict: string | null;
  verdictAgreement: boolean | null;
  validationPassed: boolean | null;
  costInr: number | null;
  createdAt: string;
}

export interface ConsoleAskFeedbackPayload {
  sourceDb?: ConsoleSourceDb;
  ruleId?: string;
  ruleName?: string;
  ruleSchool?: 'Vedic' | 'KP';
  verdict?: 'right' | 'wrong' | 'missing_rule';
  note?: string;
  answerNote?: string;
}

export interface ConsoleAskFeedbackResponse {
  askId: string;
  consoleFeedback: ConsoleAskAnswerFeedback;
  exceptionRuleId: string | null;
}

export interface ConsoleUserDetailResponse {
  role: ConsoleRole;
  profile: ConsoleUserRow;
  familyMembers: ConsoleFamilyMemberDetail[];
  asks: ConsoleAskThreadItem[];
}

export interface ConsoleQuestionsResponse {
  items: ConsoleAskThreadItem[];
  nextCursor: string | null;
  pageSize: number;
  hasMore: boolean;
  role: ConsoleRole;
}

export interface ConsoleSafetyLogItem {
  id: string;
  uid: string;
  sourceDb: ConsoleSourceDb;
  userName: string;
  userPhone: string;
  forProfileName: string;
  question: string;
  language: string;
  safetyKind: 'crisis_self_harm' | 'medical_symptom' | 'safety_redirect';
  redirectMessage: string | null;
  safetyResponse: SafetyResponseUi | null;
  createdAt: string;
}

export interface ConsoleSafetyLogResponse {
  items: ConsoleSafetyLogItem[];
  nextCursor: string | null;
  pageSize: number;
  hasMore: boolean;
}

export interface ConsoleAccessResponse {
  admins: ConsoleAdminEntry[];
  auditLogs: ConsoleAuditEntry[];
}

export interface ConsoleVerdictAuditFailure {
  id: string;
  sourceDb: ConsoleSourceDb;
  createdAt: string;
  language: string;
  question: string;
  storedVerdict: string;
  expectedBucket: 'go' | 'wait' | 'mixed';
  actualBucket: 'go' | 'wait' | 'mixed';
  matchedPhrase: string | null;
  openingSnippet: string;
  storedValidationPassed: boolean | null;
  reason: string;
}

export interface ConsoleVerdictAuditResponse {
  auditedAt: string;
  scannedCount: number;
  passedCount: number;
  failedCount: number;
  skippedCount: number;
  failures: ConsoleVerdictAuditFailure[];
}

