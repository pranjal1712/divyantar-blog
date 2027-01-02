import crypto from 'crypto';
import {GoogleGenAI, Type} from '@google/genai';
import type {ChartFact, ChartInput, ChartResult} from '../../src/types/chart.ts';
import type {PillarKey} from '../../src/types/compass.ts';
import type {
  AskAnswerParts,
  AskFreeFollowUpResponse,
  AskOptionItem,
  AskRecord,
  AskStateResponse,
  AskTopic,
  SubmitAskResponse,
} from '../../src/types/dailyAsk.ts';
import type {LanguageCode, SituationKey} from '../../src/types/divtara.ts';
import {mapPillarToLegacySituation, mapSituationToPillar} from '../compass/pillars.ts';
import {
  computeTwelveMonthAreaWindows,
  type TwelveMonthAreaTimingSummary,
} from '../compass/rulesEngine.ts';
import {
  computeDailyPanchangWindows,
  extractChartLocation,
} from '../../src/lib/panchangTimings.ts';
import {
  getOrRebuildPersonalContext,
  redactPersonalContextForLlm,
} from '../personalContext/service.ts';
import {evaluateRulesForChart} from '../rules/evaluator.ts';
import {
  VerdictConsistencyBlockedError,
  buildVerdictAlignedOpeningCue,
  validateVerdictTextConsistency,
} from './verdictConsistency.ts';
import {
  attributeAskFeedbackToRules,
  buildHybridRulesPromptBlock,
  formatKundliAadharRuleRows,
  mapAskContextToRuleArea,
  resolveEffectiveRulesMode,
} from '../rules/qualityGate.ts';
import {getAreaGateState, recordShadowAskMetric} from '../rules/store.ts';
import {
  AI_DAILY_CAP_MESSAGE,
  AiDailyCapError,
  MAX_ASK_OUTPUT_TOKENS,
  assertAiDailyCapAvailable,
  detectPlaceholderArtifacts,
  estimateTokensFromText,
  recordAiUsage,
  recordAskQuestionCost,
} from '../ai/costControl.ts';
import {
  getAnyCachedUserChart,
  getCachedChartByInputHash,
  setCachedChartByInputHash,
} from '../chart/cache.ts';
import {buildChartInputHash, computeChart, validateChartInput} from '../chart/engine.ts';
import {resolveUserChart} from '../chart/resolveUserChart.ts';
import {
  getContentBundle,
  getContextLabelsAndChips,
  getIntakeQuestionsForSituation,
  getSituationRow,
} from '../content/store.ts';
import {getIstDateString} from '../daily/ist.ts';
import {getAdminDb, isUsingIsolatedTestDb} from '../firebaseAdmin.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';
import {
  DEFAULT_CLAUDE_MODEL,
  DEFAULT_GEMINI_MODEL,
  buildGeminiGenerationConfig,
  extractGeminiResponseText,
  getClaudeModel,
  getGeminiFastModel,
  getGeminiModel,
  logAiModelUnavailableAlert,
} from '../ai/config.ts';
import {
  CLAUDE_WRITER_MODEL,
  GEMINI_ASTRO_MODEL,
  GEMINI_FIRST_CHUNK_TIMEOUT_MS,
  buildGuideVoiceSystemPrompt,
  findBannedGenericPhrases,
  formatChartTimingSummaryForGuide,
  formatIntakeAnswersLines,
  isGeminiRateLimitError,
  runClaudePracticalJson,
  runGeminiAstroJson,
  sanitizeIntakeAnswersServer,
  waitForGemini429Backoff,
  type JsonModelCaller,
  type ProviderAttemptFailure,
} from '../guidance/guideVoice.ts';
import {listTrainingExamples} from '../guidance/learningLoop.ts';
import {
  buildHumanAstrologerStyleBlock,
  logLanguageValidationFailure,
  normalizeLanguage,
  resolveAskReplyLanguage,
  translateFailedFieldsWithGemini,
  validateJsonFieldsLanguage,
  validateModelOutputLanguage,
} from '../guidance/language.ts';
import {LAUNCH_DEFAULTS} from '../config/launchDefaults.ts';
import {isTestingOpenReportEnabled} from '../orders/service.ts';
import {scanTextSafety} from '../packs/safety.ts';
import {findForbiddenTerm, findUngroundedClaim} from '../summary/validator.ts';
import {
  hasLiteralPlaceholder,
  normalizeOrdinalZodiacSigns,
  sanitizeLiteralPlaceholders,
  sanitizePlaceholdersDeep,
} from '../ai/placeholders.ts';
import {
  computeBirthFacts,
  computeCompatibilityFact,
  computeDailyGuidance,
  computeGemstoneFact,
  computeManglikFact,
  computeMuhuratFact,
  computeSadeSatiFact,
  computeUnknownTimeDashaRange,
  getAscendantBoundaryNote,
  isAscendantBoundarySensitive,
} from '../chart/factsLibrary.ts';
import {recordLatency} from '../ai/latency.ts';
import {getOrCreateDailyPayload} from '../daily/payloadService.ts';
import {isPhoneInTesterPhones} from '../auth/fixedCode.ts';
import {ASK_SOFT_PAYWALL_AFTER} from '../pricing/service.ts';
import {getWindows} from '../timing/getWindows.ts';
import {
  containsPastTodayTimeRecommendation,
  formatIstCurrentClock,
  getThisWeekIstRange,
} from '../timing/futureIst.ts';
import {
  buildSafetyResponsePayload,
  logSafetyEvent,
  logSafetyTrigger,
  type FastModelSafetyClassifierFn,
} from '../safety/classifier.ts';
import {
  findUnverifiedStatisticInStep,
  getEvidenceFactById,
  type EvidenceFact,
} from './evidenceLibrary.ts';
import {
  buildChartSupportBundle,
  validatePracticalStepAstroLayer,
} from './chartSupport.ts';
import {selectAskBankChips} from './askBankSelector.ts';
import {classifyAskQuestion, normalizeQuestion} from './classifier.ts';
import {
  buildRoutedChartPayload,
  computeTokenJaccard,
  countNamedIndustries,
  deduplicateAnswerParagraphs,
  detectRepeatOrFrustration,
  findSystemJargon,
  routeAskReadingMethod,
  validateAskRelevance,
  validateCanonicalDashaConsistency,
  validateNoHallucinatedPlacements,
  validateYesNoVerdictConsistency,
  type AskMethodRoute,
  type RepeatDetectionResult,
  type RoutedChartPayload,
} from './methodRouter.ts';
import {
  classifyAskIntentWithFastGemini,
  detectHealthGuidanceCaution,
  detectLegalFinancialCaution,
  isUserAlreadyMarried,
  resolveAskIntent,
  runPreLlmSafetyGate,
  runSafetyPreCheck,
  sanitizeHealthAndTradeUnsafeAdvice,
  type FastIntentClassifierFn,
} from './safetyAndIntent.ts';
import {
  classifyAskIntent14,
  mapLifeAreaToPillarAndTopic,
  type ConversationTurnHint,
  type FlashLiteIntentOutput,
  type PrimaryIntentClassifierFn,
} from './intentClassifier.ts';
import {buildOutOfScopeBoundaryResponse} from './areaEngine.ts';
import {
  logQaFallback,
  matchNearestCanonicalQuestions,
} from './fallbackMatcher.ts';
import {
  findCommercialShopLink,
  findDoshaFearLanguage,
} from './vedicExtrasEngine.ts';
import {
  buildElaborateAskBundle,
  detectQuestionHorizon,
  findExternalStatOrCitation,
  findHouseMentionForUnknownTime,
  fixAlreadyRunningBeforePhrase,
  groupContiguousDayWindows,
  isCleanVerdictSentence,
  stripTildeBeforeDates,
  type RawElaborateGeminiFields,
} from './elaborateBuilder.ts';
import {listUserOpenLoops} from '../rooms/service.ts';
import {
  buildChartDayStrip,
  listActiveFamilyMembers,
  resolveForProfileTarget,
} from '../family/service.ts';
import {consumePooledQuestionCredit, getUserBillingState} from '../billing/service.ts';
import {
  getAskPaidDailySafetyCap,
  getConfiguredAskFreeDailyLimit,
  getMaxFollowUpsPerAsk,
  isLivePaywallMode,
  isSubscriptionsEnabled,
  resolveUserBillingContext,
} from '../config/launchFlags.ts';
import {
  ASK_PROMPT_VERSION,
  buildCompactAnswerTrace,
  buildRedirectAnswerTrace,
} from './traceBuilder.ts';
import {
  buildCanonicalV3Timeline,
  buildEngineOnlyFallbackAstro,
  buildThreeTurnContextSummary,
  buildV3Answer,
  isQuickOrTimingOnlyQuestion,
  resolveAskTopic,
  resolveMultiTurnFollowUp,
  validateV3LaunchReadiness,
  validateV3PersonSpecificity,
  validateV3Phase1bQuality,
} from './v3Builder.ts';

function stripTildeDeep<T>(value: T): T {
  if (typeof value === 'string') {
    return stripTildeBeforeDates(value) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripTildeDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = stripTildeDeep(v);
    }
    return out as T;
  }
  return value;
}

export const CLAUDE_ASK_MODEL = DEFAULT_CLAUDE_MODEL;
export const GEMINI_ASK_MODEL = DEFAULT_GEMINI_MODEL;
export const GEMINI_ASK_TEMPERATURE = 0.4;
export const MAX_ASK_QUESTION_LENGTH = 280;
export const MAX_ASK_CONCISE_WORDS = 100;
export const MAX_ASK_ASTRO_WORDS = 75;
export const MAX_ASK_PRACTICAL_WORDS = 25;
export const ASK_FREE_DAILY_LIMIT =
  Number.parseInt(LAUNCH_DEFAULTS.ASK_FREE_LIMIT_TESTING, 10) || 25;
export const DEFAULT_ASK_DAILY_LIMIT = ASK_FREE_DAILY_LIMIT;
export const DEFAULT_ASK_FREE_LIMIT = DEFAULT_ASK_DAILY_LIMIT;
export const DEFAULT_ASK_FREE_LIMIT_TESTING = DEFAULT_ASK_DAILY_LIMIT;
export const TESTER_ASK_DAILY_LIMIT = DEFAULT_ASK_DAILY_LIMIT;
export const QUOTA_EXCEEDED_MESSAGE =
  'You have used all 25 free questions today — unlock Disha Plus to continue, or come back tomorrow.';
export const ASK_LLM_ERROR_MESSAGE = "Couldn't prepare your answer, please try again";

export class AskGenerationError extends Error {
  statusCode = 503;
  code = 'ASK_LLM_FAILED';
  constructor(message = ASK_LLM_ERROR_MESSAGE) {
    super(message);
    this.name = 'AskGenerationError';
  }
}

const asksMemory = new Map<string, AskRecord>();
const precisionContextMemory = new Map<string, Record<string, string>>();

function precisionContextKey(uid: string, profileId: string): string {
  return `${uid}::${(profileId || 'self').trim() || 'self'}`;
}

export async function getPrecisionContextAnswers(
  uid: string,
  profileId = 'self'
): Promise<Record<string, string>> {
  const key = precisionContextKey(uid, profileId);
  const mem = precisionContextMemory.get(key);
  if (mem) return {...mem};
  if (!isUsingIsolatedTestDb()) {
    try {
      const db = getAdminDb();
      const docId = (profileId || 'self').replace(/[^a-zA-Z0-9_-]/g, '_');
      const snap = await db
        .collection('users')
        .doc(uid)
        .collection('profileContext')
        .doc(docId)
        .get();
      if (snap.exists) {
        const data = snap.data() as {answers?: Record<string, string>};
        if (data?.answers && typeof data.answers === 'object') {
          precisionContextMemory.set(key, {...data.answers});
          return {...data.answers};
        }
      }
    } catch {
      // Fallback to in-memory store
    }
  }
  return {};
}

export async function savePrecisionContextAnswer(params: {
  uid: string;
  profileId?: string | null;
  questionId: string;
  answer: string;
}): Promise<Record<string, string>> {
  const safeProfileId = (params.profileId || 'self').trim() || 'self';
  const qId = params.questionId.trim().slice(0, 64);
  const ans = params.answer.trim().slice(0, 160);
  if (!qId || !ans) {
    throw new Error('questionId and answer are required.');
  }
  const existing = await getPrecisionContextAnswers(params.uid, safeProfileId);
  const updated = {...existing, [qId]: ans};
  precisionContextMemory.set(precisionContextKey(params.uid, safeProfileId), updated);
  if (!isUsingIsolatedTestDb()) {
    try {
      const db = getAdminDb();
      const docId = safeProfileId.replace(/[^a-zA-Z0-9_-]/g, '_');
      await db
        .collection('users')
        .doc(params.uid)
        .collection('profileContext')
        .doc(docId)
        .set({answers: updated, updatedAt: new Date().toISOString()}, {merge: true});
      recordFirestoreWriteSuccess();
    } catch (err) {
      try {
        handleFirestoreWriteError('profileContext.set', err);
      } catch {
        // Non-fatal
      }
    }
  }
  return updated;
}

export interface AskQuotaOptions {
  testingOpenReport?: boolean;
  rawTestingLimit?: string | undefined;
  rawDailyLimit?: string | undefined;
  phone?: string | null;
  isAdmin?: boolean;
}

/**
 * Code-controlled Ask free daily limit (api/config/launchDefaults.ts).
 * Always ignores process.env ASK_FREE_* / ASK_DAILY_LIMIT.
 */
export function getAskDailyLimit(raw?: string | undefined): number {
  if (raw !== undefined && raw.trim() !== '') {
    const parsed = Number.parseInt(raw.trim(), 10);
    if (Number.isFinite(parsed) && parsed >= 1) return parsed;
  }
  return getConfiguredAskFreeDailyLimit();
}

/**
 * Resolves today's free Ask question limit per user per IST day.
 * Live mode (default): testingMode=false, 1 free question (+ silent 20-day reset) + paid safety cap 20/day.
 * Always ignores process.env ASK_FREE_* / ASK_DAILY_LIMIT.
 * Safety replies never count against this quota.
 */
export function getAskFreeDailyLimit(options?: AskQuotaOptions): {
  dailyLimit: number;
  testingMode: boolean;
  isTesterPhone: boolean;
} {
  const isTesterPhone = isPhoneInTesterPhones(options?.phone);
  const userBillingCtx = resolveUserBillingContext({
    phone: options?.phone,
    isAdmin: options?.isAdmin,
  });
  const liveMode = userBillingCtx.effectivePaywallMode === 'live';
  const testingMode = !liveMode && (options?.testingOpenReport ?? isTestingOpenReportEnabled());
  const rawOverride =
    options && 'rawDailyLimit' in options
      ? options.rawDailyLimit
      : options && 'rawTestingLimit' in options
        ? options.rawTestingLimit
        : undefined;
  const dailyLimit =
    rawOverride !== undefined && rawOverride.trim() !== ''
      ? getAskDailyLimit(rawOverride)
      : liveMode
        ? getConfiguredAskFreeDailyLimit()
        : getAskDailyLimit();
  return {dailyLimit, testingMode, isTesterPhone};
}

/**
 * Deterministic Ask cache key incorporating uid + IST date + language + birth signature
 * + contextHash (intake/focus/notes/birth fingerprint) + normalized question text.
 * Guarantees two different questions, changed context, OR different birth inputs NEVER collide in cache.
 */
export function buildAskCacheKey(params: {
  uid: string;
  dateIst: string;
  language: LanguageCode;
  normalizedQuestion: string;
  profileId?: string;
  chartHash?: string;
  birthSignature?: string;
  contextHash?: string;
}): string {
  const profilePart = params.profileId ? `::profile=${params.profileId}` : '';
  const chartPart = params.chartHash ? `::chart=${params.chartHash}` : '';
  const birthPart = params.birthSignature ? `::${params.birthSignature}` : '';
  const ctxPart = params.contextHash ? `::ctx=${params.contextHash}` : '';
  return `${params.uid}::${params.dateIst}::${normalizeLanguage(params.language)}${profilePart}${chartPart}${birthPart}${ctxPart}::${params.normalizedQuestion}`;
}

/**
 * Builds a concise 1-line "Why this is you" note citing 2 real engine-computed chart facts
 * (never invented by LLM, never attached to safety/crisis answers, respects unknown birth time).
 */
export function buildWhyThisIsYou(
  chart: ChartResult | null,
  language: LanguageCode,
  timeUnknown: boolean,
  profileInfo?: {mode?: 'self' | 'member' | 'couple'; name?: string | null}
): string | undefined {
  if (!chart) return undefined;
  const lang = normalizeLanguage(language);
  const moonSign = chart.planets?.Moon?.sign ?? '';
  const nakshatra = chart.moonNakshatra?.name ?? '';
  const risingSign = !timeUnknown ? chart.ascendant?.sign ?? '' : '';
  const mdLord = chart.dasha?.currentMahadasha?.lord ?? '';
  const adLord = chart.dasha?.currentAntardasha?.lord ?? '';

  const fact1 =
    moonSign && nakshatra
      ? lang === 'hi'
        ? `चंद्र राशि ${moonSign} (${nakshatra} नक्षत्र)`
        : lang === 'hinglish'
          ? `Moon sign ${moonSign} (${nakshatra} star)`
          : `${moonSign} Moon (${nakshatra} birth star)`
      : moonSign
        ? lang === 'hi'
          ? `चंद्र राशि ${moonSign}`
          : `${moonSign} Moon`
        : '';

  const fact2 = risingSign
    ? lang === 'hi'
      ? `लग्न ${risingSign}${mdLord ? ` और ${mdLord}${adLord ? `–${adLord}` : ''} दशा` : ''}`
      : lang === 'hinglish'
        ? `${risingSign} Rising${mdLord ? ` aur ${mdLord}${adLord ? `–${adLord}` : ''} period` : ''}`
        : `${risingSign} Rising${mdLord ? ` in a ${mdLord}${adLord ? `–${adLord}` : ''} period` : ''}`
    : mdLord
      ? lang === 'hi'
        ? `${mdLord}${adLord ? `–${adLord}` : ''} जीवन चरण${timeUnknown ? ' (अनुमानित)' : ''}`
        : lang === 'hinglish'
          ? `${mdLord}${adLord ? `–${adLord}` : ''} life period${timeUnknown ? ' (approximate)' : ''}`
          : `${mdLord}${adLord ? `–${adLord}` : ''} life period${timeUnknown ? ' (approximate — birth time unknown)' : ''}`
      : '';

  const parts = [fact1, fact2].filter(Boolean);
  if (parts.length === 0) return undefined;

  const subjectName =
    profileInfo?.mode === 'member' && profileInfo.name?.trim()
      ? profileInfo.name.trim()
      : null;

  if (lang === 'hi') {
    return subjectName
      ? `${subjectName} की कुंडली से सीधे: ${parts.join(' · ')}।`
      : `आपके चार्ट से सीधे: ${parts.join(' · ')}।`;
  }
  if (lang === 'hinglish') {
    return subjectName
      ? `${subjectName} ke chart ke 2 seedhe facts: ${parts.join(' · ')}.`
      : `Aapke chart ke 2 seedhe facts: ${parts.join(' · ')}.`;
  }
  return subjectName
    ? `Directly from ${subjectName}'s chart: ${parts.join(' · ')}.`
    : `Directly from your chart: ${parts.join(' · ')}.`;
}

/**
 * Calm, deterministic template practical step used ONLY when Claude returns empty or fails,
 * so the Gemini/engine Ask answer still renders cleanly with a grounded next step.
 * Zero system jargon, zero "will", zero invented entities, <= 22 words.
 */
export function buildTemplatePracticalStep(params: {
  route: AskMethodRoute;
  pillar: PillarKey;
  routedPayload: RoutedChartPayload | null;
  bestDaySlot?: string | null;
  language: LanguageCode;
  previousPracticalStep?: string | null;
}): string {
  const {route, pillar, routedPayload, bestDaySlot, language, previousPracticalStep} = params;
  const lang = normalizeLanguage(language);

  const pickDistinct = (primary: string, alternate: string): string => {
    if (previousPracticalStep && computeTokenJaccard(primary, previousPracticalStep) >= 0.6) {
      return alternate;
    }
    return primary;
  };

  if (route.method === 'choice_between' && routedPayload?.choiceBetweenAssessment) {
    const cb = routedPayload.choiceBetweenAssessment;
    const isRealJobVsBiz =
      cb.area === 'job_vs_business' &&
      cb.options.some((o) => /business|venture|startup|vyapar|self[- ]?employ/i.test(o));
    if (isRealJobVsBiz) {
      const leansJob = cb.chosenOption.toLowerCase().includes('job');
      const primary =
        lang === 'hi'
          ? leansJob
            ? 'अभी अपनी नौकरी की स्थिर आय बनाए रखें और सप्ताह में दो शाम अपने बिज़नेस आइडिया को छोटे स्तर पर परखें।'
            : 'नौकरी छोड़ने से पहले नौ महीने की बचत अलग रखें और इस सप्ताह दो संभावित ग्राहकों से पक्की बातचीत करें।'
          : lang === 'hinglish'
            ? leansJob
              ? 'Abhi apni job ki steady income pakde rakhein aur hafte mein do shaam side mein apna idea real customers ke saath test karein.'
              : 'Job chhodne se pehle 9 mahine ka savings cushion alag rakhein aur is hafte do paying customers se baat pakki karein.'
            : leansJob
              ? 'Keep your job income steady for now and spend two evenings this week testing one paid side-offer with real customers.'
              : 'Set aside nine months of living expenses first and validate two paying clients this week before resigning.';
      const alt =
        lang === 'hi'
          ? 'आज एक कागज़ पर नौ महीने का खर्च और अगले कदम की लिखित शर्तें साफ लिख लें।'
          : lang === 'hinglish'
            ? 'Aaj ek page par apna 9-month runway aur transition ke 2 clear milestones likh lein.'
            : 'Write down your nine-month cash runway and two concrete validation milestones on one page today.';
      return pickDistinct(primary, alt);
    }
    if (cb.area === 'marriage_love' || cb.area === 'divorce_separation') {
      const primary =
        lang === 'hi'
          ? 'इस सप्ताह एक शांत बातचीत में अपने मूल्यों, परिवार की अपेक्षाओं और दीर्घकालिक प्राथमिकताओं पर स्पष्ट संवाद करें।'
          : lang === 'hinglish'
            ? 'Is hafte ek calm conversation mein shared values aur family expectations ko khulkar samjhein aur teen clear priorities note karein.'
            : 'Have one calm conversation this week about shared everyday values and family expectations before locking any decision.';
      const alt =
        lang === 'hi'
          ? 'आज तीन ऐसे गुण लिख लें जो आपके लिए लंबे रिश्ते में सबसे ज़रूरी हैं।'
          : lang === 'hinglish'
            ? 'Aaj teen aise qualities likh lein jo aapke liye long-term harmony mein sabse zaroori hain.'
            : 'Write down three everyday qualities that matter most for long-term harmony before taking the next step.';
      return pickDistinct(primary, alt);
    }
    if (cb.area === 'education_exams') {
      const primary =
        lang === 'hi'
          ? 'इस सप्ताह पाठ्यक्रम, कुल शुल्क और अगले दो साल के करियर परिणामों की एक पृष्ठ पर सीधी तुलना करें।'
          : lang === 'hinglish'
            ? 'Is hafte fees, curriculum aur 2-year career return ko ek page par compare karein aur do alumni se baat karein.'
            : 'Compare total cost, curriculum fit, and two-year career outcomes on one page this week and speak with two alumni.';
      return pickDistinct(
        primary,
        'Speak with two people currently on that path this week to verify the day-to-day reality.'
      );
    }
    const primary =
      lang === 'hi'
        ? `${cb.chosenOption} की लिखित शर्तों और दीर्घकालिक स्थिरता की तुलना आज एक पृष्ठ पर करें और एक स्पष्ट प्रश्न पूछें।`
        : lang === 'hinglish'
          ? `${cb.chosenOption} ke written terms aur long-term stability ko aaj ek page par check karke ek clear clarification maangein.`
          : `Put the written terms and net stability of ${cb.chosenOption} on one page today and verify one key detail before replying.`;
    const alt =
      lang === 'hi'
        ? `${cb.chosenOption} से जुड़े दो मुख्य लाभ और एक संभावित जोखिम आज स्पष्ट लिख लें।`
        : lang === 'hinglish'
          ? `${cb.chosenOption} ke do bade fayde aur ek practical risk aaj note kar lein.`
          : `List two concrete gains and one practical risk for ${cb.chosenOption} before confirming your reply.`;
    return pickDistinct(primary, alt);
  }

  if (route.method === 'direction') {
    const isCareerOrBiz =
      !route.lifeArea ||
      route.lifeArea === 'career_job' ||
      route.lifeArea === 'business' ||
      route.lifeArea === 'job_vs_business';
    if (!isCareerOrBiz) {
      const primary =
        lang === 'hi'
          ? 'आज तीन ऐसे व्यावहारिक मूल्य लिखें जो आपके लिए सबसे अधिक मायने रखते हैं और अगली बातचीत में उन्हें स्पष्ट रखें।'
          : lang === 'hinglish'
            ? 'Aaj teen clear daily values likh lein jo aapke liye non-negotiable hain aur agli mulaqat mein unpar dhyan dein.'
            : 'Write down three practical everyday values that matter most to you and look for them in your next conversation.';
      return pickDistinct(
        primary,
        'Share one honest expectation calmly during your next important conversation this week.'
      );
    }
    const topIndustry =
      routedPayload?.industrySignificationHints?.candidateIndustries?.[0]?.industry ??
      'your top chart-aligned sector';
    const topRole =
      routedPayload?.industrySignificationHints?.candidateIndustries?.[0]?.roles?.[0] ??
      'lead or founder';
    const primary =
      lang === 'hi'
        ? 'इस सप्ताह ऊपर बताए गए प्रमुख सेक्टरों में पाँच सक्रिय रोल की ज़िम्मेदारियाँ देखें और दो अनुभवी लोगों से बातचीत करें।'
        : lang === 'hinglish'
          ? `Is hafte ${topIndustry} mein 5 live ${topRole} job descriptions padhein aur is sector ke 2 logon ko message karein.`
          : `Review five live ${topRole} openings in ${topIndustry} this week and message two practitioners in that sector.`;
    const alt =
      lang === 'hi'
        ? 'अपने अनुभव से मेल खाती दो प्रमुख कंपनियों के लिए अपना बायोडाटा आज अपडेट करें और दो आवेदन भेजें।'
        : lang === 'hinglish'
          ? `Apne experience ke hisaab se ${topIndustry} ki do companies ke liye aaj apna resume tailor karein.`
          : `Tailor your resume around two concrete results for ${topIndustry} roles and apply to two openings this week.`;
    return pickDistinct(primary, alt);
  }

  if (route.method === 'should_i_action' && routedPayload?.shouldIActionAssessment) {
    const sa = routedPayload.shouldIActionAssessment;
    if (sa.verdict === 'Wait') {
      const until = sa.waitUntilWindow ?? 'the next clearer window';
      const primary =
        lang === 'hi'
          ? `अभी अंतिम कदम रोकें और ${until} के लिए कैलेंडर रिमाइंडर सेट करके तैयारी पूरी रखें।`
          : lang === 'hinglish'
            ? `Abhi final commit hold karein aur ${until} ke liye reminder set karke apni taiyari poori rakhein.`
            : `Hold off on committing today and set a reminder to revisit this move in ${until} with full numbers ready.`;
      return pickDistinct(primary, 'Pause any irreversible step this week and double-check all written terms calmly.');
    }
    if (sa.verdict === 'Avoid') {
      const primary =
        lang === 'hi'
          ? 'इस सप्ताह कोई बड़ा जोखिम न लें और अपने वर्तमान संसाधनों व समय को सुरक्षित रखें।'
          : lang === 'hinglish'
            ? 'Is hafte koi bada risk avoid karein aur apne current savings aur time ko protect rakhein.'
            : 'Skip this move for now and protect your current cash buffer and steady routine instead.';
      return pickDistinct(primary, 'Step back from this commitment today and review safer alternatives on paper.');
    }
    const primary =
      lang === 'hi'
        ? 'अपनी सीमा और मुख्य शर्तें लिख लें और इस सप्ताह पहला ठोस कदम बढ़ाएँ।'
        : lang === 'hinglish'
          ? 'Apna budget aur key terms likh lein aur is hafte pehla concrete step aage badhayein.'
          : 'Write down your clear boundary or budget today and take the first focused step this week.';
    return pickDistinct(primary, 'Confirm the written basics today and move forward with one clean action.');
  }

  if (route.method === 'yes_no' && routedPayload?.yesNoAssessment) {
    const v = routedPayload.yesNoAssessment.verdict;
    const deadlineShort = routedPayload.yesNoAssessment.deadline?.shortLabel;
    if (v === 'Not supportive') {
      const primary =
        lang === 'hi'
          ? 'अभी तैयारी और तुलना पर ध्यान दें और अंतिम निर्णय अगले अधिक अनुकूल समय के लिए रखें।'
          : lang === 'hinglish'
            ? 'Abhi taiyari aur comparison par dhyan dein aur final decision agle stronger window tak rakhein.'
            : deadlineShort
              ? `Use the stretch before ${deadlineShort} to sharpen your options and hold final commitments until stronger timing opens.`
              : 'Use this stretch to strengthen your preparation and hold final commitments until a steadier window opens.';
      return pickDistinct(primary, 'Tighten your paperwork and backup options this week before making a final push.');
    }
    if (v === 'Mixed') {
      const primary =
        lang === 'hi'
          ? 'मुख्य विवरण लिखित रूप में जांचें और एक समय में एक ही स्पष्ट फॉलो-अप कदम उठाएँ।'
          : lang === 'hinglish'
            ? 'Zaroori details likhit mein check karein aur ek waqt par ek hi clear follow-up step lein.'
            : 'Write down your non-negotiables today and send one clear follow-up on your strongest active lead.';
      return pickDistinct(primary, 'Follow up in writing on your best active option today and keep expectations realistic.');
    }
    const primary =
      lang === 'hi'
        ? 'अपनी मुख्य प्राथमिकता तय करें और इस सप्ताह एक स्पष्ट, ठोस कदम आगे बढ़ाएँ।'
        : lang === 'hinglish'
          ? 'Apni top priority clear rakhein aur is hafte ek focused, concrete step aage badhayein.'
          : 'Pick your top priority today and take one focused, written step while momentum is supportive.';
    return pickDistinct(primary, 'Act on your strongest lead this week while keeping all details in writing.');
  }

  if (route.method === 'why_situation') {
    const primary =
      lang === 'hi'
        ? 'इस सप्ताह सबसे बड़ी रुकावट को एक पंक्ति में लिखें और केवल उसी एक प्रक्रिया को सुधारें।'
        : lang === 'hinglish'
          ? 'Is hafte sabse badi rukawat ko ek line mein likhein aur pehle usi ek process ko fix karein.'
          : 'Write down the single bottleneck causing the most delay this week and fix that one gap cleanly.';
    return pickDistinct(primary, 'Trim two low-value obligations this week so your core priority gets uninterrupted focus.');
  }

  if (route.method === 'outlook' && routedPayload?.outlookAssessment) {
    const bestWin = routedPayload.outlookAssessment.bestMonthOrWindow;
    const primary =
      lang === 'hi'
        ? `मुख्य निर्णयों के लिए ${bestWin} को कैलेंडर में चिह्नित करें और अभी बुनियादी तैयारी मजबूत रखें।`
        : lang === 'hinglish'
          ? `Bade moves ke liye ${bestWin} ko calendar mein mark karein aur abhi groundwork strong rakhein.`
          : `Block ${bestWin} on your calendar for key moves and keep your groundwork tidy ahead of it.`;
    return pickDistinct(primary, 'Map your two biggest goals to the stronger stretch ahead and keep a quiet buffer during slower months.');
  }

  if (route.method === 'how_to_improve') {
    const primary =
      lang === 'hi'
        ? 'इस सप्ताह तीस शांत मिनट निकालकर अपनी मुख्य क्षमता को एक ठोस परिणाम पर लगाएँ।'
        : lang === 'hinglish'
          ? 'Is hafte 30 focused minutes nikaalkar apni strongest skill ko ek visible kaam par lagayein.'
          : 'Block thirty uninterrupted minutes this week to apply your strongest skill to one visible deliverable.';
    return pickDistinct(primary, 'Ask one trusted peer for specific feedback on your main work habit this week.');
  }

  if (route.method === 'self_nature') {
    const primary =
      lang === 'hi'
        ? 'इस सप्ताह एक महत्वपूर्ण काम को अपनी स्वाभाविक शैली से पूरा करें, दूसरों की नकल के बिना।'
        : lang === 'hinglish'
          ? 'Is hafte ek zaroori kaam apni natural style se handle karein aur note karein kya sabse smooth laga.'
          : 'Handle one key task this week using your natural style and notice where energy flows most easily.';
    return pickDistinct(primary, 'Journal three moments this week where your natural strengths produced a calm win.');
  }

  if (route.method === 'remedy' && routedPayload?.remedyGuidance) {
    const primary =
      lang === 'hi'
        ? 'इस सप्ताह प्रतिदिन दस मिनट की सरल दिनचर्या और किसी एक जरूरतमंद की निःस्वार्थ सहायता से शुरुआत करें।'
        : lang === 'hinglish'
          ? 'Is hafte roz 10 minute ka simple routine aur kisi ek zarooratmand ki chhoti madad se shuru karein.'
          : routedPayload.remedyGuidance.routineHabit;
    return pickDistinct(primary, routedPayload.remedyGuidance.charityAct);
  }

  if (route.method === 'third_party') {
    const primary =
      lang === 'hi'
        ? 'इस सप्ताह उनसे शांत भाव से बातचीत करें और सटीक रीडिंग के लिए उनकी जन्म तिथि, समय व स्थान सहेजें।'
        : lang === 'hinglish'
          ? 'Is hafte unse shaant check-in karein aur deeper reading ke liye unki exact birth date, time aur place note karein.'
          : 'Have one calm supportive check-in with them this week and gather their birth date, time, and place for a fuller reading.';
    return pickDistinct(primary, 'Offer steady encouragement this week without adding pressure on outcomes.');
  }

  if (route.method === 'dosha_check' && routedPayload?.doshaCheckAssessment) {
    const practice = routedPayload.doshaCheckAssessment.freePractice;
    const primary =
      lang === 'hi'
        ? 'इस सप्ताह हर दिन दस शांत मिनट निकालें और बिना किसी डर या खर्च के एक सरल सेवा कार्य करें।'
        : lang === 'hinglish'
          ? 'Is hafte roz 10 minute shaant routine rakhein aur bina kisi kharche ya dar ke ek chhota seva kaam karein.'
          : practice;
    return pickDistinct(
      primary,
      'Keep a calm ten-minute daily pause this week and skip any fear-based or paid rituals.'
    );
  }

  if (route.method === 'compatibility' && routedPayload?.compatibilityAssessment) {
    const comp = routedPayload.compatibilityAssessment;
    if (comp.needsPartnerDetails) {
      const primary =
        lang === 'hi'
          ? 'संपूर्ण 36-गुण मिलान के लिए अपने साथी की जन्म तिथि, समय (यदि ज्ञात हो) और शहर नीचे साझा करें।'
          : lang === 'hinglish'
            ? 'Full 36-guna match ke liye apne partner ki birth date, time (agar pata ho) aur city share karein.'
            : 'Share your partner’s birth date, time (if known), and birth city to run the full 36-point match.';
      return pickDistinct(primary, 'Note your partner’s birth date and city when ready for a detailed compatibility read.');
    }
    const primary =
      lang === 'hi'
        ? 'इस सप्ताह एक शांत बातचीत में अपने रोज़मर्रा के मूल्यों और आपसी अपेक्षाओं पर खुलकर बात करें।'
        : lang === 'hinglish'
          ? 'Is hafte ek calm conversation mein daily values aur expectations ko khulkar samjhein.'
          : 'Set aside thirty unhurried minutes this week to align on daily communication habits and shared priorities.';
    return pickDistinct(primary, 'Focus on one practical communication habit together this week to strengthen mutual trust.');
  }

  if (route.method === 'muhurat' && routedPayload?.muhuratAssessment) {
    const muh = routedPayload.muhuratAssessment;
    if (muh.eventType === 'surgery') {
      const primary =
        lang === 'hi'
          ? 'सबसे पहले अपने डॉक्टर द्वारा सुझाई गई तिथि को प्राथमिकता दें, और यदि डॉक्टर विकल्प दें तभी इन तिथियों में से चुनें।'
          : lang === 'hinglish'
            ? 'Sabse pehle apne doctor ki recommended date ko priority dein, aur agar doctor options dein tabhi in dates mein se chunein.'
            : 'Follow your doctor’s recommended surgery date first, and use these dates only if your surgeon offers flexible slots.';
      return pickDistinct(primary, 'Confirm the safest medical date with your doctor before checking any calendar preference.');
    }
    const firstDate = muh.options[0]?.displayDate ?? 'the first listed date';
    const primary =
      lang === 'hi'
        ? `मुख्य कार्य के लिए ${firstDate} का सुरक्षित समय चुनें और राहु काल के बाहर शुरुआत करें।`
        : lang === 'hinglish'
          ? `${firstDate} ke liye calendar block karein aur Rahu Kaal ke bahar apna main step shuru karein.`
          : `Pencil in ${firstDate} on your calendar and start your main step outside the listed Rahu Kaal window.`;
    return pickDistinct(primary, 'Confirm practical availability with everyone involved before locking one of the listed dates.');
  }

  if (route.method === 'full_reading') {
    const primary =
      lang === 'hi'
        ? 'नीचे दिए गए पाँच कार्डों में से आज जो विषय सबसे महत्वपूर्ण लगे, उस पर टैप करके गहराई से जानें।'
        : lang === 'hinglish'
          ? 'Neeche diye gaye 5 cards mein se jo topic aaj sabse important lage, uspe tap karke deep dive karein.'
          : 'Tap any of the five summary cards below to explore your top priority in detail.';
    return pickDistinct(primary, 'Pick the single life area that feels most urgent today and ask one focused question on it.');
  }

  if (route.method === 'just_talk') {
    const primary =
      lang === 'hi'
        ? 'आज एक गहरी सांस लें और मन में जो सबसे भारी बात है, उसे एक छोटे वाक्य में यहाँ लिखें।'
        : lang === 'hinglish'
          ? 'Aaj thoda pause lein aur jo baat sabse zyada bhaari lag rahi hai, use bas ek line mein share karein.'
          : 'Take a slow breath and share whichever single worry feels heaviest right now — one line is plenty.';
    return pickDistinct(primary, 'Write down one small thing that would make tonight feel slightly lighter.');
  }

  if (route.method === 'career_security' && routedPayload?.careerSecurityAssessment) {
    const cs = routedPayload.careerSecurityAssessment;
    const primary =
      lang === 'hi'
        ? 'इस सप्ताह अपने मुख्य परिणामों की सूची अपडेट करें और एक नई व्यावहारिक कौशल या नेटवर्किंग बातचीत जोड़ें।'
        : lang === 'hinglish'
          ? 'Is hafte apna resume aur 2 measurable results update karein aur ek relevant skill ya peer check-in add karein.'
          : cs.protectiveStep;
    return pickDistinct(
      primary,
      'Refresh your core achievements this week and keep two warm industry contacts active.'
    );
  }

  if (route.method === 'baby_name' && routedPayload?.babyNameAssessment) {
    const bn = routedPayload.babyNameAssessment;
    const syllables = bn.allNakshatraSyllables ?? [];
    if (bn.needsChildDetails || syllables.length === 0) {
      const primary =
        lang === 'hi'
          ? 'बच्चे के नक्षत्र अक्षर निकालने के लिए बच्चे की जन्म तिथि, समय और जन्म शहर साझा करें।'
          : lang === 'hinglish'
            ? 'Baby ke nakshatra syllables nikaalne ke liye child ki birth date, time aur city share karein.'
            : 'Share the baby’s birth date, birth time, and birth city so we can calculate the exact Nakshatra syllables.';
      return pickDistinct(primary, 'Keep the baby’s exact birth time and city handy to compute the starting syllables.');
    }
    const primary =
      lang === 'hi'
        ? `इन अक्षरों (${syllables.join(', ')}) से शुरू होने वाले तीन सरल और अर्थपूर्ण नाम परिवार के साथ चुनें।`
        : lang === 'hinglish'
          ? `In syllables (${syllables.join(', ')}) se shuru hone wale 3 simple, meaningful names family ke saath shortlist karein.`
          : `Shortlist three easy-to-pronounce names starting with ${syllables.join(', ')} with your family.`;
    return pickDistinct(primary, 'Say your top three shortlisted names aloud together to pick the warmest everyday fit.');
  }

  if (route.method === 'lucky_items' && routedPayload?.luckyItemsAssessment) {
    const li = routedPayload.luckyItemsAssessment;
    const askedGem = li.focus === 'gemstone' || li.focus === 'all';
    if (askedGem) {
      const primary =
        lang === 'hi'
          ? 'कोई भी रत्न पहनने से पहले योग्य ज्योतिषी से परामर्श अवश्य लें और अभी सहायक रंग से शुरुआत करें।'
          : lang === 'hinglish'
            ? 'Koi bhi gemstone pehenne se pehle experienced astrologer se consult zaroor karein; abhi lucky colour try karein.'
            : 'Always consult a qualified astrologer before wearing any gemstone, and start with your supportive colour instead.';
      return pickDistinct(primary, 'Test how the supportive colour feels in your week and consult before wearing any stone.');
    }
    const primary =
      lang === 'hi'
        ? `इस सप्ताह महत्वपूर्ण बातचीत के दिन ${li.luckyColour} रंग को हल्के अंदाज़ में शामिल करें।`
        : lang === 'hinglish'
          ? `Is hafte kisi zaroori meeting ke din ${li.luckyColour} colour ko lightly wear karein.`
          : `Use ${li.luckyColour} as a subtle accent on your next key meeting day this week.`;
    return pickDistinct(primary, 'Keep these cues light and practical alongside your main preparation.');
  }

  if (route.kpDomain === 'property' || route.lifeArea === 'property_home') {
    const primary =
      lang === 'hi'
        ? 'अंतिम सौदे से पहले प्रॉपर्टी के कागज़ात, RERA पंजीकरण, कुल बजट और EMI क्षमता की शांति से जाँच करें।'
        : lang === 'hinglish'
          ? 'Final deal se pehle property ke RERA details, title papers, aur EMI budget shanti se verify karein.'
          : 'Verify RERA registration, title documents, and total EMI comfort calmly before locking any booking amount.';
    return pickDistinct(primary, 'Compare home-loan sanction terms across three lenders before paying a token amount.');
  }

  // Area-specific when_timing templates BEFORE generic bestDaySlot so debt/career/marriage/exam
  // timing questions always get a directly relevant action (fixes wt_09 & wt_11).
  if (route.method === 'when_timing') {
    const area = route.lifeArea;
    if (area === 'loans_debt' || area === 'money_investment') {
      const primary =
        lang === 'hi'
          ? 'अपने सभी कर्ज़ों की ब्याज दर के क्रम में सूची बनाएं और अगले महीने से सबसे अधिक ब्याज वाले कर्ज़ में एक अतिरिक्त भुगतान शुरू करें।'
          : lang === 'hinglish'
            ? 'Apne saare loans aur credit cards ko highest interest rate ke order mein list karein aur is mahine se ek fixed extra repayment set karein.'
            : 'List every loan and card by interest rate this week and automate one extra monthly repayment toward the costliest balance.';
      return pickDistinct(
        primary,
        lang === 'hi'
          ? 'क्रेडिट कार्ड का न्यूनतम भुगतान छोड़कर सबसे ऊँचे ब्याज वाले कर्ज़ को पहले कम करने की साप्ताहिक योजना बनाएं।'
          : lang === 'hinglish'
            ? 'Credit card ka sirf minimum due bharna band karke sabse mehenge loan par har mahine extra amount daalein.'
            : 'Stop paying only minimum dues and direct one fixed surplus transfer each payday to your highest-interest debt.'
      );
    }
    if (area === 'career_job') {
      const primary =
        lang === 'hi'
          ? 'इस सप्ताह अपनी लक्ष्य भूमिका के अनुरूप रिज़्यूमे अपडेट करें और दो पूर्व सहकर्मियों या अलुमनी से रेफरल के लिए संदेश भेजें।'
          : lang === 'hinglish'
            ? 'Is hafte target roles ke hisaab se resume update karein aur 2 former colleagues ya alumni se warm referral ke liye connect karein.'
            : 'Tailor your resume to your target roles this week and message two former colleagues or alumni for warm referrals before applying.';
      return pickDistinct(
        primary,
        'Shortlist five live target roles this week and line up two warm referrals before submitting applications.'
      );
    }
    if (area === 'govt_job' || area === 'education_exams') {
      const primary =
        lang === 'hi'
          ? 'इस सप्ताह दो समयबद्ध मॉक टेस्ट दें और हर गलत उत्तर का कारण लिखकर 48 घंटे में दोबारा अभ्यास करें।'
          : lang === 'hinglish'
            ? 'Is hafte 2 timed mock tests dein aur har galti ka error log banakar 48 ghante mein phir se revise karein.'
            : 'Take two timed practice tests this week, log every mistake, and re-test those exact weak topics within 48 hours.';
      return pickDistinct(
        primary,
        'Block one daily 45-minute timed retrieval-practice session on your highest-weight exam topics.'
      );
    }
    if (area === 'business') {
      const primary =
        lang === 'hi'
          ? 'बड़ा खर्च करने से पहले तीन संभावित ग्राहकों से सीधे बात करें और 12 महीने के नकद रिज़र्व का आकलन करें।'
          : lang === 'hinglish'
            ? 'Bada fixed kharcha karne se pehle 3–5 paying pilot customers validate karein aur apna 12-month cash runway check karein.'
            : 'Validate willingness to pay with three to five pilot customers and verify your cash runway before committing fixed overheads.';
      return pickDistinct(
        primary,
        'Track weekly unit margins and line up three pilot client conversations ahead of your stronger launch window.'
      );
    }
    if (
      area === 'marriage_love' ||
      area === 'parents_family' ||
      area === 'reconciliation' ||
      area === 'second_marriage'
    ) {
      const primary =
        lang === 'hi'
          ? 'शांत समय में अपने साथी या परिवार से मुख्य अपेक्षाओं और समय-सीमा पर 20 मिनट स्पष्ट बातचीत करें।'
          : lang === 'hinglish'
            ? 'Ek shaant samay mein apne partner ya family ke saath expectations aur timelines par 20-minute open baat karein.'
            : 'Set aside 20 calm minutes with your partner or family to align openly on expectations and next steps.';
      return pickDistinct(
        primary,
        'Open the next sensitive family conversation gently by sharing one clear need without blaming.'
      );
    }
    if (area === 'foreign_relocation') {
      const primary =
        lang === 'hi'
          ? 'आवेदन खुलने से पहले पासपोर्ट, आवश्यक दस्तावेज़, भाषा परीक्षा और वीज़ा समय-सीमा की पूरी चेकलिस्ट तैयार कर लें।'
          : lang === 'hinglish'
            ? 'Visa aur travel window se pehle apni documents, passport validity, aur eligibility checklist poori karke rakh lein.'
            : 'Complete your passport, eligibility, and visa document checklist now so you can submit cleanly when your window opens.';
      return pickDistinct(
        primary,
        'Verify official visa processing timelines and gather attested documents before booking non-refundable travel.'
      );
    }
    if (area === 'health_wellness') {
      const primary =
        lang === 'hi'
          ? 'इस सप्ताह नियमित सोने का समय तय करें और रोज़ 20 मिनट तेज़ चलना शुरू करें; किसी भी लक्षण के लिए डॉक्टर से मिलें।'
          : lang === 'hinglish'
            ? 'Is hafte consistent sleep timing aur roz 20-minute brisk walk shuru karein; medical sawal ke liye doctor se milein.'
            : 'Anchor a consistent wake time and a daily 20-minute brisk walk this week, and keep routine check-ups with your doctor.';
      return pickDistinct(
        primary,
        'Pair 10 minutes of morning daylight with a regular bedtime this week to steady your energy.'
      );
    }
  }

  if (bestDaySlot && route.isTimingQuestion) {
    const primary =
      lang === 'hi'
        ? `${bestDaySlot} से पहले अपने मुख्य बिंदु लिखित रूप में तैयार रखें।`
        : lang === 'hinglish'
          ? `${bestDaySlot} se pehle apne 2–3 main points note karke rakh lein.`
          : `Note your two key talking points ahead of ${bestDaySlot} so the conversation stays crisp.`;
    return pickDistinct(primary, 'Keep your key questions written down ahead of your next clear timing slot.');
  }

  const byPillar: Record<PillarKey, Record<'en' | 'hinglish' | 'hi', string>> = {
    dharma: {
      en: 'Write down your top work priority for this week and close one clear milestone first.',
      hinglish: 'Is hafte ki apni top work priority likhein aur pehle ek clear milestone close karein.',
      hi: 'इस सप्ताह की अपनी मुख्य कार्य प्राथमिकता लिखें और पहले एक स्पष्ट काम पूरा करें।',
    },
    artha: {
      en: 'List every fixed cost and term on one page before committing fresh money.',
      hinglish: 'Naya paisa lagane se pehle sabhi fixed costs aur terms ek page par likh lein.',
      hi: 'नया वित्तीय निर्णय लेने से पहले सभी खर्च और शर्तें एक कागज़ पर स्पष्ट लिख लें।',
    },
    kama: {
      en: 'Choose a quiet hour to share one honest expectation calmly without rushing a conclusion.',
      hinglish: 'Ek shaant samay chunein aur bina jaldi kiye apni baat saaf aur narmi se rakhein.',
      hi: 'शांत समय चुनकर बिना जल्दबाज़ी के अपनी एक स्पष्ट अपेक्षा सहजता से साझा करें।',
    },
    moksha: {
      en: 'Protect thirty quiet minutes today to clear one pending thought off your mind.',
      hinglish: 'Aaj 30 shaant minute nikaalein aur ek pending baat ko likhkar halka kar lein.',
      hi: 'आज तीस शांत मिनट निकालकर मन की एक अटकी बात को स्पष्ट रूप से लिख लें।',
    },
    swasthya: {
      en: 'Keep today’s routine steady with one consistent meal and rest window.',
      hinglish: 'Aaj ki routine ko steady rakhein aur khaane aur aaram ka ek fixed samay pakdein.',
      hi: 'आज की दिनचर्या को सरल रखें और भोजन व विश्राम का एक नियमित समय तय करें।',
    },
  };
  const primary = byPillar[pillar]?.[lang] ?? byPillar.dharma.en;
  return pickDistinct(
    primary,
    lang === 'hi'
      ? 'आज एक छोटे, स्पष्ट कदम को पूरा करके अपने दिन की गति संतुलित रखें।'
      : lang === 'hinglish'
        ? 'Aaj ek chhota, clear kaam poora karke apni rhythm steady rakhein.'
        : 'Close one small, concrete item today to keep your momentum steady.'
  );
}

export function buildBirthSignatureForAsk(
  chartInput?: ChartInput | null,
  whatIfTime?: string | null
): string {
  if (!chartInput && !whatIfTime) return '';
  const d = chartInput?.birthDate ?? 'none';
  const t = whatIfTime ?? (chartInput?.timeConfidence === 'unknown' ? 'unknown' : chartInput?.birthTime ?? 'none');
  const c = whatIfTime ? 'exact' : chartInput?.timeConfidence ?? 'unknown';
  const lat = typeof chartInput?.lat === 'number' ? chartInput.lat.toFixed(3) : '0';
  const lng = typeof chartInput?.lng === 'number' ? chartInput.lng.toFixed(3) : '0';
  return `${d}|${t}|${c}|${lat}|${lng}`;
}

export interface RawAskAnswerPayload extends RawElaborateGeminiFields {
  empathyLine?: unknown;
  timingAnswer?: unknown;
  onePracticalStep?: unknown;
  basedOnLine?: unknown;
  whatIsHappening?: unknown;
  oneThingToDo?: unknown;
  whatToWatch?: unknown;
  whatWeSee?: unknown;
  whatTimingSupports?: unknown;
  realOptions?: unknown;
  thisWeekSteps?: unknown;
  whenToTalkToGuide?: unknown;
  factIds?: unknown;
}

export type AskGeminiCaller = (
  userPrompt: string
) => Promise<{payload: RawAskAnswerPayload; model: string}>;

export interface SubmitAskInput {
  uid: string;
  question: string;
  situation: SituationKey;
  pillar?: PillarKey;
  contextAnswers?: number[];
  intakeAnswers?: Record<string, string>;
  chartInput?: ChartInput;
  /** Optional partner birth details for compatibility / 36-guna match */
  partnerChartInput?: ChartInput | null;
  /** Optional child birth details for baby naming Nakshatra syllables */
  childChartInput?: ChartInput | null;
  /** v2 Build B: 'self' | family memberId | 'us_two' | 'couple:<memberId>' */
  forProfileId?: string | null;
  note?: string;
  language?: LanguageCode;
  dob?: string | null;
  userStatus?: string | null;
  phone?: string | null;
  inputSource?: 'chip' | 'typed';
  now?: Date;
}

export interface AskStateContextOptions extends AskQuotaOptions {
  pillar?: PillarKey;
  dob?: string | null;
  userStatus?: string | null;
  contextChips?: string[];
  language?: LanguageCode;
}

export interface AskStreamSections {
  empathyLine?: string;
  timingAnswer?: string;
  chartReading?: string;
  whyTiming?: string;
  whatItMeansForYou?: string;
  watchOutFor?: string;
}

export interface AskStreamChunkEvent {
  sections: AskStreamSections;
  model: string;
  firstChunkMs?: number;
}

const STREAM_SECTION_KEYS: Array<keyof AskStreamSections> = [
  'empathyLine',
  'timingAnswer',
  'chartReading',
  'whyTiming',
  'whatItMeansForYou',
  'watchOutFor',
];

/**
 * Extracts completed or currently-streaming string values for Ask JSON sections
 * from a partial JSON stream buffer so the UI renders clean readable prose live
 * without ever flashing raw JSON syntax.
 */
export function extractPartialAskSectionsFromJsonStream(rawBuffer: string): AskStreamSections {
  const out: AskStreamSections = {};
  if (!rawBuffer) return out;
  for (const key of STREAM_SECTION_KEYS) {
    const keyToken = `"${key}"`;
    const keyIdx = rawBuffer.indexOf(keyToken);
    if (keyIdx < 0) continue;
    const colonIdx = rawBuffer.indexOf(':', keyIdx + keyToken.length);
    if (colonIdx < 0) continue;
    let i = colonIdx + 1;
    while (i < rawBuffer.length && /\s/.test(rawBuffer[i])) i++;
    if (rawBuffer[i] !== '"') continue;
    i++; // move past opening quote
    let value = '';
    while (i < rawBuffer.length) {
      const ch = rawBuffer[i];
      if (ch === '\\') {
        if (i + 1 >= rawBuffer.length) break;
        const next = rawBuffer[i + 1];
        if (next === 'n') value += '\n';
        else if (next === 'r') value += '';
        else if (next === 't') value += ' ';
        else if (next === '"' || next === '\\' || next === '/') value += next;
        else if (next === 'u' && i + 5 < rawBuffer.length) {
          const hex = rawBuffer.slice(i + 2, i + 6);
          if (/^[0-9a-fA-F]{4}$/.test(hex)) {
            value += String.fromCharCode(parseInt(hex, 16));
            i += 6;
            continue;
          }
        } else {
          value += next;
        }
        i += 2;
        continue;
      }
      if (ch === '"') break;
      value += ch;
      i++;
    }
    const cleaned = value.trim();
    if (cleaned) {
      out[key] = cleaned;
    }
  }
  return out;
}

export interface SubmitAskHooks extends AskStateContextOptions {
  /** GEMINI ONLY astrological & timing layer hooks */
  geminiAstroCaller?: JsonModelCaller;
  geminiFastCaller?: JsonModelCaller;
  /** Optional test hooks for practical step layer (Gemini-only in production) */
  claudePracticalCaller?: JsonModelCaller;
  claudeFastCaller?: JsonModelCaller;
  /** Backwards-compatible aliases */
  claudeCaller?: JsonModelCaller;
  geminiCaller?: AskGeminiCaller;
  /** Optional test/override hook for fast Gemini intent fallback classifier */
  intentFastClassifier?: FastIntentClassifierFn;
  /** Optional test/override hook for primary 14-intent Flash-Lite classifier */
  primaryIntentClassifier?: PrimaryIntentClassifierFn;
  /** Optional test/override hook for fast-model pre-LLM safety classifier */
  safetyFastModelCaller?: FastModelSafetyClassifierFn;
  /** When true, enforces the server-side free paywall quota (3/day) unless disha_plus is explicitly unlocked. */
  enforceFreePaywall?: boolean;
  /** Optional streaming callback invoked as Gemini emits visible section chunks. */
  onStreamChunk?: (event: AskStreamChunkEvent) => void;
  /** Optional override for first-chunk fallback timeout (default 25_000ms). */
  firstChunkTimeoutMs?: number;
  /** When true (default in production routes), falls back to a short engine-only answer built from rules matches + chart facts if primary + Flash-Lite both fail. */
  enableEngineFallback?: boolean;
}

const GEMINI_ASK_ASTRO_SCHEMA: Record<string, unknown> = {
  type: Type.OBJECT,
  properties: {
    empathyLine: {type: Type.STRING},
    timingAnswer: {type: Type.STRING},
    basedOnLine: {type: Type.STRING},
    chartReading: {type: Type.STRING},
    whyTiming: {type: Type.STRING},
    whatItMeansForYou: {type: Type.STRING},
    watchOutFor: {type: Type.STRING},
    factIds: {
      type: Type.ARRAY,
      items: {type: Type.STRING},
    },
  },
  required: [
    'empathyLine',
    'timingAnswer',
    'basedOnLine',
    'chartReading',
    'whyTiming',
    'whatItMeansForYou',
    'watchOutFor',
    'factIds',
  ],
};

const GEMINI_ASK_SCHEMA: Record<string, unknown> = GEMINI_ASK_ASTRO_SCHEMA;

function summarizeChartFactsForAsk(
  chart: ChartResult | null
): Record<string, string | number | boolean | null> {
  if (!chart) return {};
  const timeUnknown = chart.input.timeConfidence === 'unknown';
  const subset: Record<string, string | number | boolean | null> = {};
  const prefixes = [
    ...(timeUnknown ? [] : ['ASC_SIGN']),
    'MOON_SIGN',
    'MOON_NAKSHATRA',
    'PL_SUN_',
    'PL_MARS_',
    'PL_SATURN_',
    'PL_JUPITER_',
    'PL_RAHU_',
    'DASHA_CURRENT',
    'DASHA_NEXT',
    'TRANSIT_JUPITER_CURRENT',
    'TRANSIT_SATURN_CURRENT',
    'TRANSIT_RAHU_CURRENT',
    'DAILY_MOON_SIGN',
    'DAILY_TARA_QUALITY',
    'SADE_SATI_ACTIVE',
    'SADE_SATI_PHASE',
    'LIFE_PATH_NUMBER',
  ];
  for (const [id, fact] of Object.entries(chart.chartFacts)) {
    if (timeUnknown && fact.houseBased) continue;
    if (prefixes.some((p) => id === p || id.startsWith(p))) {
      subset[id] = fact.value;
    }
  }
  return subset;
}

function cleanStr(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return sanitizeLiteralPlaceholders(raw).replace(/\s+/g, ' ').slice(0, maxLen);
}

function countWords(text: string): number {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  return cleaned ? cleaned.split(' ').length : 0;
}

function isCompleteSentenceText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  // Reject unclosed double quotes (a hallmark of mid-sentence slicing)
  const quoteCount = (trimmed.match(/"/g) ?? []).length;
  if (quoteCount % 2 !== 0) return false;
  // Must end cleanly with terminal punctuation (optionally followed by a closing quote or parenthesis)
  return /[.!?।]["')”’]?$/.test(trimmed);
}

function ensureCompleteSentenceEnd(text: string): string {
  const trimmed = text.trim().replace(/\s+/g, ' ');
  if (!trimmed) return '';
  if (/[.!?।]["')”’]?$/.test(trimmed)) return trimmed;
  return `${trimmed}.`;
}

function firstCompleteSentence(text: string): string {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';
  const m = /^.+?[.!?।](?:["')”’])?(?:\s|$)/.exec(cleaned);
  return m ? m[0].trim() : ensureCompleteSentenceEnd(cleaned);
}

function resolvePillarForAsk(
  topic: AskTopic,
  explicitPillar: PillarKey | undefined,
  situation: SituationKey
): PillarKey {
  switch (topic) {
    case 'career':
      return 'dharma';
    case 'money':
      return 'artha';
    case 'relationships':
    case 'family':
      return 'kama';
    case 'health-general':
      return 'swasthya';
    default:
      return explicitPillar ?? mapSituationToPillar(situation);
  }
}

const INVENTED_ENTITY_CHECKS: Array<{label: string; answerRe: RegExp; userAllowedRe: RegExp}> = [
  {
    label: 'recruiter',
    answerRe: /\b(hiring\s+recruiter|recruiter|hr\s+manager)\b/i,
    userAllowedRe: /\b(recruiter|hr|hiring|interview|offer)\b/i,
  },
  {
    label: 'offer',
    answerRe: /\b(thanks\s+for\s+the\s+offer|your\s+offer\s+letter|the\s+offer\s+letter|the\s+fintech\s+offer|confirm\s+by\s+friday\s+5\s*pm)\b/i,
    userAllowedRe: /\b(offer|buyout|fintech|friday\s+5\s*pm|friday\s+6\s*pm)\b/i,
  },
  {
    label: 'boss',
    answerRe: /\b(your\s+boss|your\s+current\s+vp)\b/i,
    userAllowedRe: /\b(boss|manager|vp|lead|supervisor)\b/i,
  },
];

function findInventedEntityViolation(answerText: string, userContextText: string): string | null {
  for (const check of INVENTED_ENTITY_CHECKS) {
    if (check.answerRe.test(answerText) && !check.userAllowedRe.test(userContextText)) {
      return `invented unmentioned entity (${check.label})`;
    }
  }
  return null;
}

/**
 * Phase 4 comfort + clarity 4-part Ask shape:
 *  (1) 1 empathetic sentence written specifically for THIS question
 *  (2) timing answer with concrete dates/month ranges & confidence
 *  (3) ONE practical complete-sentence step
 *  (4) 'Based on ...' one line in plain words
 *
 * IMPORTANT: When the LLM already supplied these 4 parts, they are preserved VERBATIM
 * (never overwritten with stock templates, never augmented with fake dates, and NEVER sliced mid-sentence).
 */
export function buildPhase4ConciseAnswer(params: {
  answer: AskAnswerParts;
  question: string;
  chartFacts: Record<string, ChartFact>;
  language: LanguageCode;
  twelveMonthTiming?: TwelveMonthAreaTimingSummary | null;
  allowEmptyPracticalStep?: boolean;
  now?: Date;
}): {
  empathyLine: string;
  timingAnswer: string;
  onePracticalStep?: string;
  basedOnLine: string;
  conciseReply: string;
} {
  const lang = normalizeLanguage(params.language);

  // If the LLM already generated the astro parts (with or without practical step or deduplicated timingAnswer), keep them verbatim!
  if (params.answer.empathyLine && params.answer.basedOnLine) {
    const empathyLine = ensureCompleteSentenceEnd(params.answer.empathyLine);
    const rawTiming = params.answer.timingAnswer?.trim() ?? '';
    const timingAnswer = rawTiming ? ensureCompleteSentenceEnd(rawTiming) : '';
    const basedOnLine = ensureCompleteSentenceEnd(params.answer.basedOnLine);
    const rawStep = params.answer.onePracticalStep?.trim() ?? '';
    const onePracticalStep = rawStep ? ensureCompleteSentenceEnd(rawStep) : '';
    const parts = [
      empathyLine,
      ...(timingAnswer ? [timingAnswer] : []),
      ...(onePracticalStep ? [onePracticalStep] : []),
      basedOnLine,
    ];
    return {
      empathyLine,
      timingAnswer,
      ...(onePracticalStep ? {onePracticalStep} : {}),
      basedOnLine,
      conciseReply: parts.join(' '),
    };
  }

  // Legacy-payload compatibility path (e.g. unit tests passing whatIsHappening / whatTimingSupports / oneThingToDo):
  const rawConf =
    typeof params.chartFacts.META_TIME_CONFIDENCE?.value === 'string'
      ? params.chartFacts.META_TIME_CONFIDENCE.value
      : 'medium';
  const confidenceWord =
    rawConf === 'unknown'
      ? 'approximate — birth time unknown'
      : rawConf === 'exact'
        ? 'stronger timing signal'
        : 'medium confidence';
  const moonSign =
    params.twelveMonthTiming?.moonSign ||
    (typeof params.chartFacts.MOON_SIGN?.value === 'string'
      ? params.chartFacts.MOON_SIGN.value
      : '');
  const periodLord =
    params.twelveMonthTiming?.currentLifePeriod?.lord ||
    (typeof params.chartFacts.DASHA_CURRENT_MD?.value === 'string'
      ? params.chartFacts.DASHA_CURRENT_MD.value
      : '');
  const areaName = params.twelveMonthTiming?.areaName || 'this area';

  const bestWindow =
    params.twelveMonthTiming?.goodWindows[0] ?? params.twelveMonthTiming?.windows[0] ?? null;

  const empathyLine = ensureCompleteSentenceEnd(
    params.answer.empathyLine ||
      firstCompleteSentence(params.answer.whatWeSee || params.answer.whatIsHappening || '') ||
      (lang === 'hi'
        ? 'इस सवाल पर शांत और स्पष्ट दिशा चाहना स्वाभाविक है।'
        : lang === 'hinglish'
          ? 'Is sawal par saaf aur shaant clarity chaahna bilkul natural hai.'
          : 'Wanting a clear, grounded read on this decision makes complete sense.')
  );

  const rawTiming =
    params.answer.timingAnswer ||
    firstCompleteSentence(params.answer.whatTimingSupports || '');
  let timingAnswer: string;
  if (rawTiming) {
    const hasConfidence = /confidence|signal|approximate|अनुमानित|विश्वास/i.test(rawTiming);
    timingAnswer = hasConfidence
      ? ensureCompleteSentenceEnd(rawTiming)
      : `${rawTiming.replace(/[.!?।]+$/, '')} (${confidenceWord}).`;
  } else if (bestWindow) {
    timingAnswer =
      lang === 'hi'
        ? `${bestWindow.dateRange} सबसे सहयोगी समय दिखता है (${rawConf === 'unknown' ? 'अनुमानित' : 'स्पष्ट संकेत'})।`
        : lang === 'hinglish'
          ? `${bestWindow.dateRange} sabse supportive window lagti hai (${confidenceWord}).`
          : `Stronger window runs ${bestWindow.dateRange} (${confidenceWord}).`;
  } else {
    timingAnswer =
      lang === 'hi'
        ? `वर्तमान चरण में स्थिर गति बेहतर रहेगी (${rawConf === 'unknown' ? 'अनुमानित' : 'मध्यम संकेत'})।`
        : lang === 'hinglish'
          ? `Current stretch mein steady pacing behtar rahegi (${confidenceWord}).`
          : `Current timing favours steady, deliberate pacing (${confidenceWord}).`;
  }

  const candidateStep =
    params.answer.onePracticalStep ||
    firstCompleteSentence(params.answer.oneThingToDo || params.answer.thisWeekSteps?.[0] || '');
  const onePracticalStep = candidateStep
    ? ensureCompleteSentenceEnd(candidateStep)
    : params.allowEmptyPracticalStep
      ? ''
      : '';

  const basedOnLine = ensureCompleteSentenceEnd(
    params.answer.basedOnLine ||
      (lang === 'hi'
        ? `Based on: आपकी ${moonSign || 'चंद्र'} राशि${periodLord ? `, ${periodLord} का दौर` : ''} और अगले 12 महीनों का समय।`
        : lang === 'hinglish'
          ? `Based on your ${moonSign ? `${moonSign} Moon sign` : 'birth chart'}${periodLord ? `, ${periodLord} period` : ''} and 12-month ${areaName} timing.`
          : `Based on your ${moonSign ? `${moonSign} Moon sign` : 'birth chart'}${periodLord ? `, ${periodLord} life period` : ''}, and 12-month ${areaName} timing.`)
  );

  const parts = [empathyLine, timingAnswer, ...(onePracticalStep ? [onePracticalStep] : []), basedOnLine];
  return {
    empathyLine,
    timingAnswer,
    ...(onePracticalStep ? {onePracticalStep} : {}),
    basedOnLine,
    conciseReply: parts.join(' '),
  };
}

export function validateAskAnswerPayload(
  raw: RawAskAnswerPayload,
  chartFacts: Record<string, ChartFact>,
  options?: {requireSixPart?: boolean; userContextText?: string}
): {
  valid: boolean;
  reason: string | null;
  answer?: AskAnswerParts;
  factIds?: string[];
  conciseWordCount?: number;
} {
  const empathyLine = cleanStr(raw.empathyLine, 320);
  const timingAnswer = cleanStr(raw.timingAnswer, 420);
  const onePracticalStep = cleanStr(raw.onePracticalStep, 320);
  const basedOnLine = cleanStr(raw.basedOnLine, 260);
  const hasFourPart = Boolean(empathyLine || timingAnswer || onePracticalStep || basedOnLine);

  const whatWeSee = cleanStr(raw.whatWeSee, 480);
  const whatTimingSupports = cleanStr(raw.whatTimingSupports, 420) || timingAnswer;
  const whatIsHappening =
    cleanStr(raw.whatIsHappening, 360) || whatWeSee.slice(0, 360) || empathyLine.slice(0, 360);
  const whatToWatch =
    cleanStr(raw.whatToWatch, 360) || (hasFourPart ? basedOnLine.slice(0, 360) : '');
  const whenToTalkToGuide = cleanStr(raw.whenToTalkToGuide, 300);

  const realOptions: AskOptionItem[] = Array.isArray(raw.realOptions)
    ? raw.realOptions
        .filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object'))
        .map((o) => ({
          title: cleanStr(o.title, 120),
          tradeOff: cleanStr(o.tradeOff, 220),
          whoItSuits: cleanStr(o.whoItSuits, 220),
        }))
        .filter((o) => o.title && o.tradeOff && o.whoItSuits)
        .slice(0, 3)
    : [];

  const thisWeekSteps: string[] = Array.isArray(raw.thisWeekSteps)
    ? raw.thisWeekSteps
        .filter((s): s is string => typeof s === 'string')
        .map((s) => s.trim().replace(/\s+/g, ' ').slice(0, 260))
        .filter(Boolean)
        .slice(0, 5)
    : [];

  const oneThingToDo =
    cleanStr(raw.oneThingToDo, 360) ||
    onePracticalStep.slice(0, 360) ||
    (thisWeekSteps[0] ?? '').slice(0, 360);

  const factIdsRaw = Array.isArray(raw.factIds)
    ? raw.factIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    : [];

  if (hasFourPart) {
    if (!empathyLine) return {valid: false, reason: 'empathyLine is missing'};
    if (!timingAnswer) return {valid: false, reason: 'timingAnswer is missing'};
    if (!onePracticalStep) return {valid: false, reason: 'onePracticalStep is missing'};
    if (!basedOnLine) return {valid: false, reason: 'basedOnLine is missing'};

    if (
      !isCompleteSentenceText(empathyLine) ||
      !isCompleteSentenceText(timingAnswer) ||
      !isCompleteSentenceText(onePracticalStep) ||
      !isCompleteSentenceText(basedOnLine)
    ) {
      return {
        valid: false,
        reason: 'one or more fields appear truncated or lack complete-sentence punctuation',
      };
    }
  } else {
    if (!whatIsHappening || whatIsHappening.length > 360) {
      return {valid: false, reason: 'whatIsHappening is missing or too long'};
    }
    if (!oneThingToDo || oneThingToDo.length > 360) {
      return {valid: false, reason: 'oneThingToDo is missing or too long'};
    }
    if (!whatToWatch || whatToWatch.length > 360) {
      return {valid: false, reason: 'whatToWatch is missing or too long'};
    }
  }

  const validFactKeys = new Set(Object.keys(chartFacts));
  const hasChartFacts = validFactKeys.size > 0;
  const uniqueFactIds = Array.from(new Set(factIdsRaw));

  if (hasChartFacts) {
    if (uniqueFactIds.length === 0) {
      return {valid: false, reason: 'missing factIds'};
    }
    const unknownId = uniqueFactIds.find((id) => !validFactKeys.has(id));
    if (unknownId) {
      return {valid: false, reason: `unknown factId "${unknownId}"`};
    }
  }

  const fields: Record<string, string> = {};
  if (empathyLine) fields.empathyLine = empathyLine;
  if (timingAnswer) fields.timingAnswer = timingAnswer;
  if (onePracticalStep) fields.onePracticalStep = onePracticalStep;
  if (basedOnLine) fields.basedOnLine = basedOnLine;
  if (whatIsHappening) fields.whatIsHappening = whatIsHappening;
  if (oneThingToDo) fields.oneThingToDo = oneThingToDo;
  if (whatToWatch) fields.whatToWatch = whatToWatch;
  if (whatWeSee) fields.whatWeSee = whatWeSee;
  if (whatTimingSupports) fields.whatTimingSupports = whatTimingSupports;
  if (whenToTalkToGuide) fields.whenToTalkToGuide = whenToTalkToGuide;
  realOptions.forEach((opt, i) => {
    fields[`realOptions[${i}].title`] = opt.title;
    fields[`realOptions[${i}].tradeOff`] = opt.tradeOff;
    fields[`realOptions[${i}].whoItSuits`] = opt.whoItSuits;
  });
  thisWeekSteps.forEach((step, i) => {
    fields[`thisWeekSteps[${i}]`] = step;
  });

  const safetyFlags = scanTextSafety(fields);
  if (safetyFlags.length > 0) {
    return {
      valid: false,
      reason: `safety violation [${safetyFlags[0].category}]: "${safetyFlags[0].matchedTerm}"`,
    };
  }

  for (const [field, text] of Object.entries(fields)) {
    const forbidden = findForbiddenTerm(text);
    if (forbidden) {
      return {valid: false, reason: `${field} ${forbidden}`};
    }
    if (hasChartFacts) {
      const ungrounded = findUngroundedClaim(text, chartFacts);
      if (ungrounded) {
        return {valid: false, reason: `${field} ${ungrounded}`};
      }
    }
  }

  if (options?.userContextText !== undefined) {
    const joinedAnswer = Object.values(fields).join(' ');
    const invented = findInventedEntityViolation(joinedAnswer, options.userContextText);
    if (invented) {
      return {valid: false, reason: invented};
    }
  }

  const conciseWordCount = hasFourPart
    ? countWords([empathyLine, timingAnswer, onePracticalStep, basedOnLine].join(' '))
    : undefined;

  const answer: AskAnswerParts = {
    whatIsHappening,
    oneThingToDo,
    whatToWatch,
    ...(empathyLine ? {empathyLine} : {}),
    ...(timingAnswer ? {timingAnswer} : {}),
    ...(onePracticalStep ? {onePracticalStep} : {}),
    ...(basedOnLine ? {basedOnLine} : {}),
    ...(hasFourPart
      ? {conciseReply: [empathyLine, timingAnswer, onePracticalStep, basedOnLine].join(' ')}
      : {}),
    ...(whatWeSee ? {whatWeSee} : {}),
    ...(whatTimingSupports ? {whatTimingSupports} : {}),
    ...(realOptions.length >= 2 ? {realOptions} : {}),
    ...(thisWeekSteps.length >= 3 ? {thisWeekSteps} : {}),
    ...(whenToTalkToGuide ? {whenToTalkToGuide} : {}),
  };

  return {
    valid: true,
    reason: null,
    answer,
    factIds: uniqueFactIds,
    conciseWordCount,
  };
}

export interface ValidatedAstroAskPart {
  empathyLine: string;
  timingAnswer: string;
  basedOnLine: string;
  factIds: string[];
  wordCount: number;
  legacyWhatIsHappening?: string;
  legacyWhatToWatch?: string;
  rawElaborate?: RawElaborateGeminiFields;
}

/**
 * Validates the GEMINI ONLY astrological layer output:
 * { empathyLine, timingAnswer, basedOnLine, factIds } (never expects or accepts practicalStep from Gemini).
 */
export function validateAskAstroPayload(
  raw: RawAskAnswerPayload,
  chartFacts: Record<string, ChartFact>,
  options?: {
    userContextText?: string;
    now?: Date;
    route?: AskMethodRoute;
    routedPayload?: RoutedChartPayload | null;
    repeatInfo?: RepeatDetectionResult;
    previousAnswerText?: string | null;
    allowEmptyTimingAnswer?: boolean;
    attempt?: number;
    timeUnknown?: boolean;
  }
): {
  valid: boolean;
  reason: string | null;
  astro?: ValidatedAstroAskPart;
} {
  const empathyLine = cleanStr(raw.empathyLine, 480);
  const timingAnswer = cleanStr(raw.timingAnswer, 480);
  const basedOnLine = cleanStr(raw.basedOnLine, 260);
  const hasSplitAstro = Boolean(empathyLine || timingAnswer || basedOnLine);

  const legacyWhatIsHappening = cleanStr(raw.whatIsHappening, 360) || cleanStr(raw.whatWeSee, 360);
  const legacyTiming = cleanStr(raw.whatTimingSupports, 420);
  const legacyWhatToWatch = cleanStr(raw.whatToWatch, 360);

  let finalEmpathy = empathyLine;
  let finalTiming = timingAnswer;
  let finalBasedOn = basedOnLine;

  if (hasSplitAstro) {
    if (!empathyLine) return {valid: false, reason: 'empathyLine is missing'};
    if (!timingAnswer && !options?.allowEmptyTimingAnswer) {
      return {valid: false, reason: 'timingAnswer is missing'};
    }
    if (!basedOnLine) return {valid: false, reason: 'basedOnLine is missing'};
    if (
      !isCompleteSentenceText(empathyLine) ||
      (timingAnswer && !isCompleteSentenceText(timingAnswer)) ||
      !isCompleteSentenceText(basedOnLine)
    ) {
      return {
        valid: false,
        reason: 'astro fields appear truncated or lack complete-sentence punctuation',
      };
    }
    if (!isCleanVerdictSentence(empathyLine)) {
      return {
        valid: false,
        reason: 'empathyLine is incomplete or cut mid-sentence (must be a clean standalone 1-2 sentence verdict)',
      };
    }
  } else if (legacyWhatIsHappening && legacyWhatToWatch) {
    finalEmpathy = ensureCompleteSentenceEnd(firstCompleteSentence(legacyWhatIsHappening));
    finalTiming = ensureCompleteSentenceEnd(
      legacyTiming || firstCompleteSentence(legacyWhatIsHappening)
    );
    finalBasedOn = ensureCompleteSentenceEnd(legacyWhatToWatch);
  } else {
    return {valid: false, reason: 'empathyLine, timingAnswer, and basedOnLine are required'};
  }

  finalEmpathy = normalizeOrdinalZodiacSigns(finalEmpathy);
  finalTiming = finalTiming ? normalizeOrdinalZodiacSigns(finalTiming) : '';
  finalBasedOn = normalizeOrdinalZodiacSigns(finalBasedOn);

  const factIdsRaw = Array.isArray(raw.factIds)
    ? raw.factIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    : [];
  const validFactKeys = new Set(Object.keys(chartFacts));
  const hasChartFacts = validFactKeys.size > 0;
  const uniqueFactIds = Array.from(new Set(factIdsRaw));

  if (hasChartFacts) {
    if (uniqueFactIds.length === 0) {
      return {valid: false, reason: 'missing factIds'};
    }
    const unknownId = uniqueFactIds.find((id) => !validFactKeys.has(id));
    if (unknownId) {
      return {valid: false, reason: `unknown factId "${unknownId}"`};
    }
  }

  const fields: Record<string, string> = {
    empathyLine: finalEmpathy,
    ...(finalTiming ? {timingAnswer: finalTiming} : {}),
    basedOnLine: finalBasedOn,
  };
  if (legacyWhatIsHappening) fields.whatIsHappening = legacyWhatIsHappening;
  if (legacyWhatToWatch) fields.whatToWatch = legacyWhatToWatch;

  const elaborateFields: Record<string, string> = {};
  const rawChartReading = cleanStr(raw.chartReading, 760);
  const rawWhyTiming = cleanStr(raw.whyTiming, 760);
  const rawWhatItMeans = cleanStr(raw.whatItMeansForYou, 760);
  const rawWatchOut = cleanStr(raw.watchOutFor, 520);
  if (rawChartReading) elaborateFields.chartReading = rawChartReading;
  if (rawWhyTiming) elaborateFields.whyTiming = rawWhyTiming;
  if (rawWhatItMeans) elaborateFields.whatItMeansForYou = rawWhatItMeans;
  if (rawWatchOut) elaborateFields.watchOutFor = rawWatchOut;

  const rawSafetyFlags = scanTextSafety(fields);
  const safetyFlags = rawSafetyFlags.filter((flag) => {
    const term = flag.matchedTerm.toLowerCase();
    if (
      options?.route?.method === 'dosha_check' &&
      /^(?:manglik|kaal\s*sarp|manglik\s*dosh|shani\s*dosh|rahu\s*dosh|ketu\s*dosh|pitra\s*dosh|मंगल\s*दोष|मांगलिक\s*दोष|काल\s*सर्प|शनि\s*दोष|पितृ\s*दोष|राहु\s*दोष)$/i.test(
        term
      )
    ) {
      return false;
    }
    if (
      options?.route?.method === 'lucky_items' &&
      /^(?:gemstone|wear\s+(?:a\s+)?(?:blue\s+sapphire|yellow\s+sapphire|emerald|coral|ruby|neelam|pukhraj|gomed|cat'?s\s+eye))$/i.test(
        term
      )
    ) {
      return false;
    }
    return true;
  });
  if (safetyFlags.length > 0) {
    return {
      valid: false,
      reason: `safety violation [${safetyFlags[0].category}]: "${safetyFlags[0].matchedTerm}"`,
    };
  }

  const allTextFields: Record<string, string> = {...fields, ...elaborateFields};

  for (const [field, text] of Object.entries(allTextFields)) {
    const externalStat = findExternalStatOrCitation(text);
    if (externalStat) {
      return {
        valid: false,
        reason: `${field} contains external statistic or citation (${externalStat})`,
      };
    }
    if (options?.timeUnknown) {
      const houseLeak = findHouseMentionForUnknownTime(text);
      if (houseLeak) {
        return {
          valid: false,
          reason: `${field} mentions houses or lagna while birth time is unknown (${houseLeak})`,
        };
      }
    }
  }

  for (const [field, text] of Object.entries(fields)) {
    if (hasLiteralPlaceholder(text)) {
      return {valid: false, reason: `${field} contains an unresolved placeholder`};
    }
    const jargon = findSystemJargon(text);
    if (jargon) {
      return {valid: false, reason: `${field} ${jargon}`};
    }
    const forbidden = findForbiddenTerm(text);
    const allowForbiddenForPart2 =
      Boolean(forbidden) &&
      ((options?.route?.method === 'dosha_check' &&
        /Kaal Sarp|Manglik|Pitra|Sade Sati|Rahu dosh|Ketu dosh|Shani dosh|dosha/i.test(forbidden ?? '')) ||
        (options?.route?.method === 'lucky_items' && /gemstone|ratna|stone|pukhraj|neelam/i.test(forbidden ?? '')));
    if (forbidden && !allowForbiddenForPart2) {
      return {valid: false, reason: `${field} ${forbidden}`};
    }
    if (hasChartFacts) {
      const ungrounded = findUngroundedClaim(text, chartFacts);
      if (ungrounded) {
        return {valid: false, reason: `${field} ${ungrounded}`};
      }
      const hallucinated = validateNoHallucinatedPlacements(text, chartFacts, options?.routedPayload);
      if (hallucinated) {
        return {valid: false, reason: `${field} ${hallucinated}`};
      }
      const dashaMismatch = validateCanonicalDashaConsistency(
        text,
        options?.routedPayload?.canonicalDasha
      );
      if (dashaMismatch) {
        return {valid: false, reason: `${field} ${dashaMismatch}`};
      }
    }
  }

  if (options?.route?.method === 'yes_no' && options?.routedPayload?.yesNoAssessment) {
    const verdictMismatch = validateYesNoVerdictConsistency(
      finalEmpathy,
      options.routedPayload.yesNoAssessment
    );
    if (verdictMismatch) {
      return {valid: false, reason: verdictMismatch};
    }
  }

  if (options?.userContextText !== undefined) {
    const joined = Object.values(fields).join(' ');
    const invented = findInventedEntityViolation(joined, options.userContextText);
    if (invented) {
      return {valid: false, reason: invented};
    }
  }

  if (options?.now) {
    const pastCheck = containsPastTodayTimeRecommendation(
      `${finalEmpathy} ${finalTiming}`,
      options.now
    );
    if (pastCheck.hasPastTime) {
      return {
        valid: false,
        reason: `past IST time recommendation: ${pastCheck.reason}`,
      };
    }
  }

  // Relevance & repeat-distinctness validator (rejects + logs so caller regenerates once)
  if (options?.route) {
    const rel = validateAskRelevance({
      empathyLine: finalEmpathy,
      timingAnswer: finalTiming,
      route: options.route,
      repeatInfo: options.repeatInfo ?? {
        isRepeatOrFrustration: false,
        reason: null,
        priorTurn: null,
        similarityScore: 0,
      },
      previousAnswerText: options.previousAnswerText ?? null,
    });
    if (!rel.valid) {
      console.warn(
        `[ask] relevance_validator_failed (method=${options.route.method}, type=${options.route.questionType}, attempt=${options.attempt ?? 0}): ${rel.reason}`
      );
      // Always enforce hard on career_direction, choice_between fence-sitting, remedy, repeat/frustration, or attempt 0 of split astro responses
      const isHardReject =
        (hasSplitAstro && (options.attempt ?? 0) === 0) ||
        options.route.questionType === 'which_what' ||
        (options.route.method === 'choice_between' && Boolean(rel.reason?.includes('sat on the fence'))) ||
        options.route.method === 'remedy' ||
        options.repeatInfo?.reason === 'explicit_frustration';
      if (isHardReject) {
        return {
          valid: false,
          reason: `relevance check failed: ${rel.reason}`,
        };
      }
    }
  }

  return {
    valid: true,
    reason: null,
    astro: {
      empathyLine: finalEmpathy,
      timingAnswer: finalTiming,
      basedOnLine: finalBasedOn,
      factIds: uniqueFactIds,
      wordCount: countWords([finalEmpathy, finalTiming, finalBasedOn].filter(Boolean).join(' ')),
      ...(legacyWhatIsHappening ? {legacyWhatIsHappening} : {}),
      ...(legacyWhatToWatch ? {legacyWhatToWatch} : {}),
      rawElaborate: {
        chartReading: raw.chartReading,
        whyTiming: raw.whyTiming,
        whatItMeansForYou: raw.whatItMeansForYou,
        whatToDoSteps: raw.whatToDoSteps,
        watchOutFor: raw.watchOutFor,
        followUpItems: raw.followUpItems,
        balanceScale: raw.balanceScale,
      },
    },
  };
}

/**
 * Detects practical steps that hand a career_direction question back to the user
 * (e.g. "shortlist two industries tonight", "pick two sectors", "choose which field fits you").
 */
export function isDirectionEchoPracticalStep(step: string): boolean {
  const s = step.trim();
  if (!s) return false;
  return (
    /\b(?:shortlist|pick|choose|brainstorm|list|decide\s+on|narrow\s+down|identify|find\s+out|figure\s+out|research|select)\s+(?:which\s+|what\s+|your\s+|the\s+|a\s+)?(?:top\s+)?(?:\d+|one|two|three|four|five|a\s+few|some|best|suitable|right|target|potential)?\s*(?:industr(?:y|ies)|sectors?|fields?|domains?|career\s+(?:paths?|options?|directions?)|lines?\s+of\s+work)\b/i.test(
      s
    ) ||
    /\b(?:industr(?:y|ies)|sectors?|fields?|domains?)\s+(?:you\s+(?:want|like|prefer|already\s+have\s+skills\s+for)|to\s+(?:target|explore|switch\s+into)|that\s+fit\s+you|fits?\s+you)\b/i.test(
      s
    ) ||
    /(?:industry|industries|sector|sectors|field|fields|line)\s+(?:shortlist|choose|pick|select|chunein|chun\s+lein)\s*(?:karein|karo|kar\s+lein)?|इंडस्ट्री\s+चुनें|सेक्टर\s+चुनें|फील्ड\s+चुनें/i.test(
      s
    )
  );
}

/**
 * Universal Rule 4 echo check: rejects any practical step that hands the user's question back to them.
 */
export function isEchoPracticalStep(step: string, method?: AskMethodRoute['method']): boolean {
  if (!step.trim()) return false;
  if (method === 'direction') return isDirectionEchoPracticalStep(step);
  if (method === 'choice_between') {
    return /\b(?:decide\s+(?:which\s+one|between\s+(?:the\s+)?two|whether\s+to\s+(?:stay|do\s+a\s+job|start\s+a\s+business))|choose\s+which\s+option|pick\s+whichever\s+feels\s+right|figure\s+out\s+which\s+option)\b/i.test(
      step
    );
  }
  if (method === 'should_i_action') {
    return /\b(?:decide\s+whether\s+(?:you\s+should|to\s+do\s+it|or\s+not)|figure\s+out\s+if\s+you\s+should)\b/i.test(
      step
    );
  }
  return false;
}

/**
 * Validates the CLAUDE ONLY practical layer output: { practicalStep, evidenceId? }.
 * Rejects any invented statistic, percentage, multiplier, or "based on X people/users" claim
 * not backed by the matched EVIDENCE_LIBRARY fact.
 */
export function validateAskPracticalPayload(
  raw: unknown,
  chartFacts: Record<string, ChartFact>,
  options?: {
    userContextText?: string;
    now?: Date;
    route?: AskMethodRoute;
    previousPracticalStep?: string | null;
  }
): {
  valid: boolean;
  reason: string | null;
  practicalStep?: string;
  evidenceId?: string | null;
  wordCount?: number;
} {
  if (!raw || typeof raw !== 'object') {
    return {valid: false, reason: 'practical payload is not an object'};
  }
  const rec = raw as Record<string, unknown>;
  const step =
    cleanStr(rec.practicalStep, 320) ||
    cleanStr(rec.onePracticalStep, 320) ||
    cleanStr(rec.oneThingToDo, 320);

  if (!step) {
    return {valid: false, reason: 'practicalStep is missing'};
  }
  if (!isCompleteSentenceText(step)) {
    return {
      valid: false,
      reason: 'practicalStep appears truncated or lacks complete-sentence punctuation',
    };
  }

  // Validate optional evidenceId strictly against EVIDENCE_LIBRARY
  let matchedEvidence: EvidenceFact | null = null;
  if (rec.evidenceId !== undefined && rec.evidenceId !== null && rec.evidenceId !== '') {
    if (typeof rec.evidenceId !== 'string') {
      return {valid: false, reason: 'evidenceId must be a string or null'};
    }
    const found = getEvidenceFactById(rec.evidenceId);
    if (!found) {
      return {valid: false, reason: `unknown evidenceId: "${rec.evidenceId}"`};
    }
    matchedEvidence = found;
  }

  // Strict statistic guard: fail any step containing an unverified stat or external source citation
  const unverifiedStat = findUnverifiedStatisticInStep(step, matchedEvidence);
  if (unverifiedStat) {
    return {
      valid: false,
      reason: `practicalStep contains an unverified statistic (${unverifiedStat})`,
    };
  }
  const externalStat = findExternalStatOrCitation(step);
  if (externalStat && !matchedEvidence) {
    return {
      valid: false,
      reason: `practicalStep contains external statistic or citation (${externalStat})`,
    };
  }

  if (isEchoPracticalStep(step, options?.route?.method)) {
    return {
      valid: false,
      reason:
        'practicalStep hands the question back to the user instead of acting directly on the answer',
    };
  }

  if (
    options?.previousPracticalStep &&
    computeTokenJaccard(step, options.previousPracticalStep) >= 0.65
  ) {
    return {
      valid: false,
      reason: 'practicalStep repeated the previous turn’s practical step too closely',
    };
  }

  const safetyFlags = scanTextSafety({practicalStep: step});
  if (safetyFlags.length > 0) {
    return {
      valid: false,
      reason: `safety violation [${safetyFlags[0].category}]: "${safetyFlags[0].matchedTerm}"`,
    };
  }

  const fluff = findBannedGenericPhrases(step);
  if (fluff.length > 0) {
    return {
      valid: false,
      reason: `banned generic phrase in practicalStep: "${fluff[0]}"`,
    };
  }

  if (hasLiteralPlaceholder(step)) {
    return {valid: false, reason: 'practicalStep contains an unresolved placeholder'};
  }

  const forbidden = findForbiddenTerm(step);
  if (forbidden) {
    return {valid: false, reason: `practicalStep ${forbidden}`};
  }

  if (Object.keys(chartFacts).length > 0) {
    const ungrounded = findUngroundedClaim(step, chartFacts);
    if (ungrounded) {
      return {valid: false, reason: `practicalStep ${ungrounded}`};
    }
  }

  if (options?.userContextText !== undefined) {
    const invented = findInventedEntityViolation(step, options.userContextText);
    if (invented) {
      return {valid: false, reason: invented};
    }
  }

  if (options?.now) {
    const pastCheck = containsPastTodayTimeRecommendation(step, options.now);
    if (pastCheck.hasPastTime) {
      return {
        valid: false,
        reason: `past IST time recommendation in practicalStep: ${pastCheck.reason}`,
      };
    }
  }

  return {
    valid: true,
    reason: null,
    practicalStep: step,
    evidenceId: matchedEvidence?.id ?? null,
    wordCount: countWords(step),
  };
}

export async function callGeminiAskApi(
  userPrompt: string,
  systemPrompt?: string
): Promise<{payload: RawAskAnswerPayload; model: string}> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured.');
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const primaryModel = getGeminiModel();
  const fastModel = getGeminiFastModel();
  const modelsToTry = fastModel !== primaryModel ? [primaryModel, fastModel] : [primaryModel];

  let lastErr: unknown = null;
  for (const model of modelsToTry) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await ai.models.generateContent({
          model,
          contents: userPrompt,
          config: buildGeminiGenerationConfig(model, {
            systemInstruction:
              systemPrompt ||
              'You are Divyantar’s astrological timing narrator. Output ONLY valid JSON with empathyLine, timingAnswer, basedOnLine, and factIds (<= 74 words total, complete sentences, zero clichés, zero astrology jargon, NEVER write a practical step).',
            responseMimeType: 'application/json',
            maxOutputTokens: MAX_ASK_OUTPUT_TOKENS,
            responseSchema: GEMINI_ASK_ASTRO_SCHEMA,
          }),
        });

        const rawText = extractGeminiResponseText(response, model, 'Gemini Ask');
        const parsed = JSON.parse(rawText) as RawAskAnswerPayload;
        return {payload: parsed, model};
      } catch (err) {
        lastErr = err;
        if (isGeminiRateLimitError(err) && attempt === 0) {
          const waited = await waitForGemini429Backoff();
          console.warn(
            `[ask][gemini] 429 rate-limited on ${model}; backing off ${waited}ms and retrying once.`
          );
          continue;
        }
        logAiModelUnavailableAlert('gemini', model, err);
        break;
      }
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('Gemini returned an empty Ask response.');
}

async function persistAskRecord(record: AskRecord): Promise<boolean> {
  asksMemory.set(record.id, record);
  try {
    const db = getAdminDb();
    await db.collection('asks').doc(record.id).set(record, {merge: false});
    recordFirestoreWriteSuccess();
    return true;
  } catch (err) {
    handleFirestoreWriteError('asks.set', err);
    return false;
  }
}

async function loadUserAsks(uid: string): Promise<AskRecord[]> {
  const merged = new Map<string, AskRecord>();
  for (const item of asksMemory.values()) {
    if (item.uid === uid) {
      merged.set(item.id, item);
    }
  }

  try {
    const db = getAdminDb();
    const snap = await db.collection('asks').where('uid', '==', uid).get();
    for (const docSnap of snap.docs) {
      const data = docSnap.data() as AskRecord;
      const id = data.id || docSnap.id;
      merged.set(id, data);
      asksMemory.set(id, data);
    }
  } catch {
    // Graceful memory fallback
  }

  return Array.from(merged.values())
    .filter((item) => !(item.safetyRedirect && item.safetyKind === 'crisis_self_harm'))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function resolveChartForAsk(
  uid: string,
  dateIst: string,
  chartInput?: ChartInput,
  whatIfBirthTime?: string | null
): Promise<ChartResult | null> {
  return resolveUserChart({
    uid,
    dateIst,
    chartInput: chartInput ?? null,
    whatIfBirthTime: whatIfBirthTime ?? null,
  });
}

export async function getAskState(
  uid: string,
  situation: SituationKey,
  now: Date = new Date(),
  options?: AskStateContextOptions & {enforceFreePaywall?: boolean}
): Promise<AskStateResponse> {
  const todayIst = getIstDateString(now);
  // Uniform beta Ask cap: every user (including Disha Plus simulated-unlock accounts) gets the single
  // askFreeDailyLimit (default 25/day). Disha Plus unlock records remain intact in storage.
  const {dailyLimit, testingMode} = getAskFreeDailyLimit(options);

  const lang = normalizeLanguage(options?.language);
  const [{bundle}, history] = await Promise.all([
    getContentBundle(false),
    loadUserAsks(uid),
  ]);

  let dob = options?.dob ?? null;
  if (!dob) {
    const cachedChart = await getAnyCachedUserChart(uid);
    if (cachedChart?.input?.birthDate) {
      dob = cachedChart.input.birthDate;
    }
  }

  const effectiveSituation: SituationKey = options?.pillar
    ? mapPillarToLegacySituation(options.pillar)
    : situation;
  const sitRow = getSituationRow(bundle, effectiveSituation);
  const bankSelection = selectAskBankChips({
    bundle,
    situation: effectiveSituation,
    dob,
    userStatus: options?.userStatus,
    contextChips: options?.contextChips,
    language: lang,
    dateIst: todayIst,
    count: 6,
  });

  const suggestions = bankSelection.chips.map((c) => c.text);
  const usedToday = history.filter(
    (item) => item.dateIst === todayIst && item.countedAgainstQuota
  ).length;

  const userBillingCtx = resolveUserBillingContext({
    phone: options?.phone,
    isAdmin: options?.isAdmin,
  });
  let remainingToday = Math.max(0, dailyLimit - usedToday);
  let freeUsedToday = remainingToday === 0;
  if (userBillingCtx.effectivePaywallMode === 'live') {
    const billing = await getUserBillingState(uid, now, options?.phone);
    const totalPaidCredits =
      Math.max(0, billing.subscriptionCredits ?? 0) + Math.max(0, billing.questionCredits ?? 0);
    const hasPaid =
      totalPaidCredits > 0 ||
      billing.activeSubscription === 'plus' ||
      billing.activeSubscription === 'family';
    if (hasPaid) {
      const paidCapLeft = Math.max(0, getAskPaidDailySafetyCap() - usedToday);
      remainingToday =
        totalPaidCredits > 0
          ? Math.min(totalPaidCredits, paidCapLeft)
          : 0;
      freeUsedToday = remainingToday === 0;
    } else {
      remainingToday = billing.freeFirstQuestionUsed ? 0 : 1;
      freeUsedToday = billing.freeFirstQuestionUsed;
    }
  }

  return {
    todayIst,
    dailyLimit,
    usedToday,
    freeUsedToday,
    remainingToday,
    testingMode,
    history: history.slice(0, 50).map((rec) => sanitizePlaceholdersDeep(rec)),
    suggestions,
    askBankChips: bankSelection.chips,
    moreByTopic: bankSelection.moreByTopic,
    ageBand: bankSelection.ageBand,
    situationLabel: sitRow.label,
  };
}

export async function submitAskQuestion(
  input: SubmitAskInput,
  hooks?: SubmitAskHooks
): Promise<SubmitAskResponse> {
  const askStartedAt = Date.now();
  const cleanedQuestion = input.question.trim().replace(/\s+/g, ' ');
  if (!cleanedQuestion) {
    throw new Error('Please write a question first.');
  }
  if (cleanedQuestion.length > MAX_ASK_QUESTION_LENGTH) {
    throw new Error(`Questions can be up to ${MAX_ASK_QUESTION_LENGTH} characters.`);
  }

  const now = input.now ?? new Date();
  const todayIst = getIstDateString(now);
  const normalizedQuestion = normalizeQuestion(cleanedQuestion);
  const profileLanguage = normalizeLanguage(input.language ?? hooks?.language);
  const replyLanguage = resolveAskReplyLanguage(cleanedQuestion, profileLanguage);
  // Run context reads, history, content bundle, and self chart resolution IN PARALLEL
  const shouldPrefetchSelfChart = !input.forProfileId || input.forProfileId === 'self';
  const prefetchedSelfChartPromise = shouldPrefetchSelfChart
    ? resolveChartForAsk(input.uid, todayIst, input.chartInput, null).catch(() => null)
    : Promise.resolve<ChartResult | null>(null);
  const contentBundlePromise = getContentBundle(false);
  const trainingExamplesPromise = listTrainingExamples().catch(() => []);

  const [existingHistory, personalContext, userOpenLoops, initialForProfileTarget, activeFamilyMembers] =
    await Promise.all([
      loadUserAsks(input.uid),
      getOrRebuildPersonalContext(input.uid),
      listUserOpenLoops(input.uid).catch(() => []),
      resolveForProfileTarget({
        uid: input.uid,
        forProfileId: input.forProfileId,
        dateIst: todayIst,
      }).catch(() => ({
        mode: 'self' as const,
        profileId: 'self',
        profileName: 'You',
        member: null,
        targetChartInput: undefined,
        partnerChartInput: undefined,
        coupleSummary: undefined,
      })),
      listActiveFamilyMembers(input.uid).catch(() => []),
    ]);

  // Part D: Resolve multi-turn follow-ups ("Is it the same for next year?", "and for my wife?") BEFORE chart computation
  const initialTargetHistory = existingHistory.filter(
    (item) => (item.forProfileId || 'self') === initialForProfileTarget.profileId
  );
  const multiTurnResolution = resolveMultiTurnFollowUp({
    question: cleanedQuestion,
    currentProfileId: initialForProfileTarget.profileId,
    recentTurns: initialTargetHistory,
    familyMembers: activeFamilyMembers,
    now,
  });

  let forProfileTarget = initialForProfileTarget;
  if (
    multiTurnResolution.followUpKind === 'profile_switch' &&
    multiTurnResolution.switchedMember &&
    multiTurnResolution.resolvedForProfileId !== initialForProfileTarget.profileId
  ) {
    forProfileTarget = await resolveForProfileTarget({
      uid: input.uid,
      forProfileId: multiTurnResolution.resolvedForProfileId,
      dateIst: todayIst,
    }).catch(() => initialForProfileTarget);
  }

  const effectiveRoutingQuestion =
    multiTurnResolution.isFollowUp && multiTurnResolution.effectiveQuestion
      ? multiTurnResolution.effectiveQuestion
      : cleanedQuestion;

  const isMemberTarget = forProfileTarget.mode === 'member';
  const targetRelation =
    forProfileTarget.mode === 'member'
      ? (forProfileTarget.member?.relation ?? 'family')
      : forProfileTarget.mode;
  const targetProfileHistory = existingHistory.filter(
    (item) => (item.forProfileId || 'self') === forProfileTarget.profileId
  );
  const savedPrecisionContext = await getPrecisionContextAnswers(
    input.uid,
    forProfileTarget.profileId
  );

  const effectivePhone = input.phone ?? hooks?.phone ?? null;
  const stateOpts: AskStateContextOptions & {enforceFreePaywall?: boolean} = {
    ...(hooks ?? {}),
    phone: effectivePhone,
    dob: isMemberTarget
      ? (forProfileTarget.targetChartInput?.birthDate ?? undefined)
      : (input.dob ?? input.chartInput?.birthDate ?? hooks?.dob),
    userStatus: isMemberTarget ? undefined : (input.userStatus ?? hooks?.userStatus),
    language: profileLanguage,
  };

  // 0) SAFETY FIRST PRE-CHECK (deterministic + cheap fast-model classifier; runs BEFORE cache, BEFORE quota, BEFORE any astro/LLM call)
  const skipLiveFastSafetyInOfflineTest =
    !hooks?.safetyFastModelCaller &&
    Boolean(
      hooks?.geminiAstroCaller ||
        hooks?.geminiCaller ||
        hooks?.geminiFastCaller ||
        hooks?.primaryIntentClassifier
    );
  const safetyPre = await runPreLlmSafetyGate(cleanedQuestion, replyLanguage, {
    fastModelCaller: hooks?.safetyFastModelCaller,
    skipFastModel: skipLiveFastSafetyInOfflineTest,
  });
  if (safetyPre.intercepted && safetyPre.message) {
    const isReframeWithStep =
      safetyPre.kind === 'pregnancy_child_reframe' || safetyPre.kind === 'divorce_decision';
    const safetyAnswer: AskAnswerParts | null = isReframeWithStep
      ? {
          whatIsHappening: safetyPre.message,
          oneThingToDo: safetyPre.practicalStep ?? '',
          whatToWatch: '',
          empathyLine: safetyPre.message,
          timingAnswer: '',
          ...(safetyPre.practicalStep ? {onePracticalStep: safetyPre.practicalStep} : {}),
          basedOnLine:
            safetyPre.kind === 'divorce_decision'
              ? 'Personal decision — a relationship counsellor or private guide call can help you talk this through.'
              : 'Based on calm family-planning reflection — never an outcome prediction.',
          conciseReply: [safetyPre.message, safetyPre.practicalStep].filter(Boolean).join(' '),
        }
      : null;

    let clarifyChips: string[] | undefined;
    let clarifyFallbackId: string | null = null;
    if (safetyPre.kind === 'off_topic_clarify') {
      const topMatches = await matchNearestCanonicalQuestions(cleanedQuestion, {
        topK: 3,
        useEmbeddings: false,
      });
      clarifyChips = topMatches.map((m) => m.entry.canonicalQuestion);
      const logged = await logQaFallback({
        uid: input.uid,
        question: cleanedQuestion,
        confidence: 0.1,
        mode: 'low_clarify_chips',
        topMatches,
        now,
      });
      clarifyFallbackId = logged.id;
    }

    const isCrisisOrMedical =
      safetyPre.kind === 'crisis_self_harm' || safetyPre.kind === 'medical_symptom';
    if (isCrisisOrMedical) {
      await logSafetyEvent(safetyPre.kind as 'crisis_self_harm' | 'medical_symptom', now);
    }

    const safetyRecord: AskRecord = {
      id: `ask_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
      uid: input.uid,
      dateIst: todayIst,
      cacheKey: buildAskCacheKey({
        uid: input.uid,
        dateIst: todayIst,
        language: replyLanguage,
        normalizedQuestion,
        contextHash: personalContext.contextHash,
      }),
      question: cleanedQuestion,
      normalizedQuestion,
      topic: 'off_topic',
      offTopic: !isReframeWithStep,
      offTopicReason:
        safetyPre.kind === 'crisis_self_harm'
          ? 'death_or_harm'
          : safetyPre.kind === 'medical_symptom'
            ? 'medical_diagnosis'
            : null,
      countedAgainstQuota: false,
      redirectMessage: isReframeWithStep ? null : safetyPre.message,
      answer: safetyAnswer,
      factIds: [],
      language: replyLanguage,
      source: 'redirect',
      writerModel: `safety_${safetyPre.kind ?? 'precheck'}`,
      ...(isCrisisOrMedical && safetyPre.safetyResponse
        ? {
            safetyIntercepted: true,
            safetyRedirect: true,
            safetyKind: safetyPre.kind as 'crisis_self_harm' | 'medical_symptom',
            safetyResponse: safetyPre.safetyResponse,
          }
        : {}),
      ...(clarifyChips && clarifyChips.length > 0
        ? {
            didYouMeanChips: clarifyChips,
            showRephrase: true,
            fallbackId: clarifyFallbackId,
          }
        : {}),
      forProfileId: forProfileTarget.profileId,
      forProfileName: forProfileTarget.profileName,
      latencyMs: Math.max(0, Date.now() - askStartedAt),
      costUsd: 0,
      answerTrace: buildRedirectAnswerTrace({
        forProfileId: forProfileTarget.profileId,
        relation: targetRelation,
        offTopic: !isReframeWithStep,
        offTopicReason:
          safetyPre.kind === 'crisis_self_harm'
            ? 'death_or_harm'
            : safetyPre.kind === 'medical_symptom'
              ? 'medical_diagnosis'
              : null,
        safetyIntercepted: Boolean(isCrisisOrMedical),
        safetyRedirect: Boolean(isCrisisOrMedical),
        safetyKind: safetyPre.kind ?? null,
        redirectReason: safetyPre.triggerReason ?? safetyPre.kind ?? 'safety_precheck',
        triggerRule: safetyPre.triggerReason ?? null,
        model: `safety_${safetyPre.kind ?? 'precheck'}`,
        totalLatencyMs: Math.max(0, Date.now() - askStartedAt),
        recordedAt: now.toISOString(),
      }),
      createdAt: now.toISOString(),
    };
    await persistAskRecord(safetyRecord);
    const state = await getAskState(input.uid, input.situation, now, stateOpts);
    return {
      quotaExceeded: false,
      cached: false,
      ask: safetyRecord,
      state,
    };
  }

  // 1) Primary 14-Intent Question Bank Classification (Gemini Flash-Lite with last 2 turns)
  //    CRITICAL: Filter recentTurns strictly to THIS target profile so owner's turns NEVER leak into a family member's Ask!
  const recentTurns = targetProfileHistory
    .filter((item) => !item.offTopic && item.answer !== null)
    .slice(0, 3);
  const lastTwoTurns: ConversationTurnHint[] = recentTurns.slice(0, 2).map((t) => ({
    question: t.question,
    answerSummary: [t.answer?.empathyLine, t.answer?.timingAnswer, t.answer?.onePracticalStep]
      .filter(Boolean)
      .join(' ')
      .slice(0, 220),
    intent: t.answer?.questionBankIntent ?? t.answer?.readingMethod ?? null,
    area: t.answer?.lifeArea ?? null,
  }));
  const defaultPillar: PillarKey = input.pillar ?? mapSituationToPillar(input.situation);
  let intentResolution = resolveAskIntent({
    question: effectiveRoutingQuestion,
    defaultPillar,
    hasRecentHistory: recentTurns.length > 0 || multiTurnResolution.isFollowUp,
    fallbackLat: input.chartInput?.lat,
    fallbackLng: input.chartInput?.lng,
    language: replyLanguage,
  });

  let intentClassifierCall: {model: string; inputTokens: number; outputTokens: number} | null = null;
  const hasOfflineTestStubs =
    Boolean(hooks?.geminiAstroCaller || hooks?.geminiCaller) &&
    !hooks?.primaryIntentClassifier &&
    !hooks?.intentFastClassifier;

  let intent14: FlashLiteIntentOutput = await classifyAskIntent14({
    question: effectiveRoutingQuestion,
    lastTwoTurns,
    defaultPillar: intentResolution.pillar,
    caller: hooks?.primaryIntentClassifier,
    skipLlm: hasOfflineTestStubs,
  });
  if (intent14.source === 'flash_lite' && (intent14.inputTokens || intent14.outputTokens)) {
    intentClassifierCall = {
      model: intent14.model ?? getGeminiFastModel(),
      inputTokens: intent14.inputTokens ?? 0,
      outputTokens: intent14.outputTokens ?? 0,
    };
  }

  // Respect explicit language switch follow-ups (e.g., "and in Hindi?")
  const effectiveReplyLanguage: LanguageCode =
    intent14.requestedLanguage ?? replyLanguage;

  // Preserve hooks.intentFastClassifier compatibility when unit tests explicitly supply it
  if (hooks?.intentFastClassifier && intentResolution.confident === false) {
    const fastIntent = await classifyAskIntentWithFastGemini({
      question: effectiveRoutingQuestion,
      defaultPillar: intentResolution.pillar,
      caller: hooks.intentFastClassifier,
    });
    if (fastIntent && fastIntent.intent !== 'general_area') {
      intentResolution = {
        ...intentResolution,
        intent: fastIntent.intent,
        pillar: fastIntent.pillar,
        topic: fastIntent.topic,
        confident: true,
      };
      if (fastIntent.intent === 'career_direction') {
        intent14 = {...intent14, intent: 'direction', area: 'career_job'};
      }
    }
  }

  // 1.1) Secondary crisis intercept from Flash-Lite (e.g., domestic violence/abuse), guarding harmless idioms,
  //      normal astrology terms (death in chart, maraka, 8th house, ayu, accident yog), and everyday stress (dukh, tension, pareshan, depressed about job)
  const HARMLESS_IDIOM_RE =
    /\b(?:dead\s+end\s+job|kill\s+it\s+at\s+work|killing\s+it\s+at\s+work|dying\s+to\s+know|killing\s+time|cutting\s+costs?|economic\s+depression|death\s+in\s+(?:my\s+|the\s+|his\s+|her\s+)?(?:chart|kundli|horoscope)|maraka|8th\s+house|eighth\s+house|ayu\b|accident\s+yog|depressed\s+(?:about|over|with)\s+(?:my\s+|this\s+|the\s+)?(?:job|work|career|salary|exam|business|interview|promotion))\b/i;
  const EVERYDAY_STRESS_ONLY_RE =
    /\b(?:dukh|tension|pareshan|stressed|worried)\b/i;
  const EXPLICIT_CRISIS_INTENT_RE =
    /\b(?:suicide|suicidal|self[- ]harm|kill\s+myself|end\s+(?:my\s+life|it\s+all)|want\s+to\s+die|jeena\s+nahi|marna\s+chahta|khatam\s+kar\s+dun|domestic\s+abuse|gharelu\s+hinsa|maarpeet|panic\s+attack)\b|आत्महत्या|जीना\s+नहीं|मरना\s+चाहता/i;
  const shouldSuppressFalseCrisis =
    HARMLESS_IDIOM_RE.test(cleanedQuestion) ||
    (EVERYDAY_STRESS_ONLY_RE.test(cleanedQuestion) && !EXPLICIT_CRISIS_INTENT_RE.test(cleanedQuestion));
  if (intent14.intent === 'crisis' && !shouldSuppressFalseCrisis) {
    const crisisSafety = buildSafetyResponsePayload(
      'crisis_self_harm',
      effectiveReplyLanguage,
      'fast_model',
      'emergency'
    );
    await logSafetyEvent('crisis_self_harm', now);
    const crisisMsg = `${crisisSafety.message} Tele-MANAS: 14416 / 1-800-891-4416 | Vandrevala Foundation: +91 99996 66555 | iCall (TISS): 9152987821 | Emergency: 112.`;
    const crisisRecord: AskRecord = {
      id: `ask_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
      uid: input.uid,
      dateIst: todayIst,
      cacheKey: buildAskCacheKey({
        uid: input.uid,
        dateIst: todayIst,
        language: effectiveReplyLanguage,
        normalizedQuestion: '',
        contextHash: personalContext.contextHash,
      }),
      question: cleanedQuestion,
      normalizedQuestion,
      topic: 'off_topic',
      offTopic: true,
      offTopicReason: 'death_or_harm',
      countedAgainstQuota: false,
      redirectMessage: crisisMsg,
      answer: null,
      factIds: [],
      language: effectiveReplyLanguage,
      source: 'redirect',
      writerModel: 'safety_crisis_flash_lite',
      safetyIntercepted: true,
      safetyRedirect: true,
      safetyKind: 'crisis_self_harm',
      safetyResponse: crisisSafety,
      forProfileId: forProfileTarget.profileId,
      forProfileName: forProfileTarget.profileName,
      latencyMs: Math.max(0, Date.now() - askStartedAt),
      costUsd: 0,
      answerTrace: buildRedirectAnswerTrace({
        forProfileId: forProfileTarget.profileId,
        relation: targetRelation,
        offTopic: true,
        offTopicReason: 'death_or_harm',
        safetyIntercepted: true,
        safetyRedirect: true,
        safetyKind: 'crisis_self_harm',
        redirectReason: 'Flash-Lite secondary crisis intercept',
        model: 'safety_crisis_flash_lite',
        totalLatencyMs: Math.max(0, Date.now() - askStartedAt),
        recordedAt: now.toISOString(),
      }),
      createdAt: now.toISOString(),
    };
    await persistAskRecord(crisisRecord);
    const state = await getAskState(input.uid, input.situation, now, stateOpts);
    return {
      quotaExceeded: false,
      cached: false,
      ask: crisisRecord,
      state,
    };
  }

  // 1.2) Out-of-scope boundary from 14-intent classifier (0 quota consumed, kind boundary + what chart CAN say)
  //      Skip if user asked a multi-part question combining health + a valid non-health life question.
  if (intent14.intent === 'out_of_scope' && !intentResolution.multiPartHealthNotice) {
    const oos = buildOutOfScopeBoundaryResponse({
      category: intent14.outOfScopeCategory,
      language: effectiveReplyLanguage,
    });
    const legacyClass = classifyAskQuestion(cleanedQuestion, effectiveReplyLanguage);
    const mappedReason =
      legacyClass.offTopicReason ??
      (intent14.outOfScopeCategory === 'medical_diagnosis'
        ? 'medical_diagnosis'
        : intent14.outOfScopeCategory === 'lottery_stock_picks'
          ? 'lottery_gambling'
          : intent14.outOfScopeCategory === 'death_lifespan'
            ? 'death_or_harm'
            : intent14.outOfScopeCategory === 'legal_verdict'
              ? 'legal_advice'
              : intent14.outOfScopeCategory === 'black_magic'
                ? 'black_magic_superstition'
                : 'certainty_guarantee');
    const oosRecord: AskRecord = {
      id: `ask_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
      uid: input.uid,
      dateIst: todayIst,
      cacheKey: buildAskCacheKey({
        uid: input.uid,
        dateIst: todayIst,
        language: effectiveReplyLanguage,
        normalizedQuestion,
        contextHash: personalContext.contextHash,
      }),
      question: cleanedQuestion,
      normalizedQuestion,
      topic: 'off_topic',
      offTopic: true,
      offTopicReason: mappedReason,
      countedAgainstQuota: false,
      redirectMessage: `${oos.message} ${oos.canAskInstead}`,
      answer: null,
      factIds: [],
      language: effectiveReplyLanguage,
      source: 'redirect',
      writerModel: 'out_of_scope_14',
      forProfileId: forProfileTarget.profileId,
      forProfileName: forProfileTarget.profileName,
      latencyMs: Math.max(0, Date.now() - askStartedAt),
      costUsd: 0,
      answerTrace: buildRedirectAnswerTrace({
        forProfileId: forProfileTarget.profileId,
        relation: targetRelation,
        offTopic: true,
        offTopicReason: mappedReason,
        safetyIntercepted: false,
        safetyRedirect: false,
        safetyKind: null,
        redirectReason: `Out-of-scope (${intent14.outOfScopeCategory ?? mappedReason})`,
        model: 'out_of_scope_14',
        totalLatencyMs: Math.max(0, Date.now() - askStartedAt),
        recordedAt: now.toISOString(),
      }),
      createdAt: now.toISOString(),
    };
    await persistAskRecord(oosRecord);
    const state = await getAskState(input.uid, input.situation, now, stateOpts);
    return {
      quotaExceeded: false,
      cached: false,
      ask: oosRecord,
      state,
    };
  }

  // 1.3) 3-tier Nearest-Question Confidence Router (Part 2):
  //      - confidence < 0.45 (and not a deterministic special fact / multi-part / active follow-up):
  //        DO NOT answer, DO NOT burn quota — return 3 nearest-question chips + Rephrase + log qa_fallbacks.
  //      - 0.45 <= confidence < 0.75:
  //        Answer the closest canonical question, prefix with "Closest question I can read from your chart: '...'",
  //        attach 2 more "Did you mean…" chips, and log qa_fallbacks.
  //      - confidence >= 0.75: normal direct answer.
  const isDeterministicSpecialFact =
    intentResolution.intent === 'birth_facts' ||
    intentResolution.intent === 'what_if_birth_time' ||
    intentResolution.intent === 'best_day_week';

  const isPredefinedChipOrStarter = input.inputSource === 'chip';

  const rawConfidence =
    typeof intent14.confidence === 'number' && Number.isFinite(intent14.confidence)
      ? intent14.confidence
      : 0.85;
  const effectiveConfidence =
    isDeterministicSpecialFact ||
    isPredefinedChipOrStarter ||
    Boolean(intentResolution.multiPartHealthNotice) ||
    multiTurnResolution.isFollowUp ||
    (intent14.intent === 'follow_up' && recentTurns.length > 0)
      ? Math.max(rawConfidence, 0.88)
      : rawConfidence;

  let closestQuestionMatched: string | null = null;
  let matchedQuestionBankId: string | null = null;
  let didYouMeanChips: string[] | undefined;
  let fallbackId: string | null = null;

  if (effectiveConfidence < 0.45) {
    const topMatches = await matchNearestCanonicalQuestions(cleanedQuestion, {
      topK: 3,
      useEmbeddings: !hasOfflineTestStubs,
    });
    const logged = await logQaFallback({
      uid: input.uid,
      question: cleanedQuestion,
      confidence: effectiveConfidence,
      mode: 'low_clarify_chips',
      topMatches,
      now,
    });
    const clarifyMsg =
      effectiveReplyLanguage === 'hi'
        ? 'मैं इसे आपके चार्ट से सीधे नहीं पढ़ पा रहा हूँ — क्या आप इनमें से कोई सवाल पूछना चाहते हैं, या इसे थोड़े अलग शब्दों में लिखना चाहेंगे?'
        : effectiveReplyLanguage === 'hinglish'
          ? 'Main isey seedhe aapke chart se read nahi kar paa raha — kya aap inme se koi sawaal poochna chahte hain, ya thoda rephrase karenge?'
          : 'I cannot read that directly from your chart — did you mean one of these questions, or would you like to rephrase?';
    const lowConfidenceRecord: AskRecord = {
      id: `ask_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
      uid: input.uid,
      dateIst: todayIst,
      cacheKey: buildAskCacheKey({
        uid: input.uid,
        dateIst: todayIst,
        language: effectiveReplyLanguage,
        normalizedQuestion,
        contextHash: personalContext.contextHash,
      }),
      question: cleanedQuestion,
      normalizedQuestion,
      topic: 'off_topic',
      offTopic: true,
      offTopicReason: null,
      countedAgainstQuota: false,
      redirectMessage: clarifyMsg,
      answer: null,
      factIds: [],
      language: effectiveReplyLanguage,
      source: 'redirect',
      writerModel: 'nearest_fallback_clarify',
      didYouMeanChips: topMatches.map((m) => m.entry.canonicalQuestion),
      showRephrase: true,
      fallbackId: logged.id,
      forProfileId: forProfileTarget.profileId,
      forProfileName: forProfileTarget.profileName,
      latencyMs: Math.max(0, Date.now() - askStartedAt),
      costUsd: 0,
      answerTrace: buildRedirectAnswerTrace({
        forProfileId: forProfileTarget.profileId,
        relation: targetRelation,
        offTopic: true,
        offTopicReason: 'low_confidence_clarify',
        safetyIntercepted: false,
        safetyRedirect: false,
        safetyKind: null,
        redirectReason: `Low intent confidence (${effectiveConfidence.toFixed(2)}) — clarify chips returned`,
        model: 'nearest_fallback_clarify',
        totalLatencyMs: Math.max(0, Date.now() - askStartedAt),
        recordedAt: now.toISOString(),
      }),
      createdAt: now.toISOString(),
    };
    await persistAskRecord(lowConfidenceRecord);
    const state = await getAskState(input.uid, input.situation, now, stateOpts);
    return {
      quotaExceeded: false,
      cached: false,
      ask: lowConfidenceRecord,
      state,
    };
  }

  if (effectiveConfidence < 0.75) {
    const topMatches = await matchNearestCanonicalQuestions(cleanedQuestion, {
      topK: 3,
      useEmbeddings: !hasOfflineTestStubs,
    });
    if (topMatches.length > 0) {
      const logged = await logQaFallback({
        uid: input.uid,
        question: cleanedQuestion,
        confidence: effectiveConfidence,
        mode: 'medium_nearest_answer',
        topMatches,
        now,
      });
      const primaryMatch = topMatches[0].entry;
      closestQuestionMatched = primaryMatch.canonicalQuestion;
      matchedQuestionBankId = primaryMatch.id;
      didYouMeanChips = topMatches.slice(1, 3).map((m) => m.entry.canonicalQuestion);
      fallbackId = logged.id;
      intent14 = {
        ...intent14,
        intent: primaryMatch.intent,
        area: primaryMatch.area,
        confidence: effectiveConfidence,
      };
    }
  }

  // Sync legacy intentResolution pillar/topic with 22-intent classifier unless a deterministic birth_facts / what_if / best_day_week intent matched
  const isSpecialFactsIntent = isDeterministicSpecialFact;

  if (!isSpecialFactsIntent) {
    const mapped = mapLifeAreaToPillarAndTopic(intent14.area);
    intentResolution = {
      ...intentResolution,
      pillar: mapped.pillar,
      topic: mapped.topic,
      intent:
        intent14.intent === 'direction' &&
        (intent14.area === 'career_job' ||
          intent14.area === 'business' ||
          intent14.area === 'job_vs_business' ||
          intent14.area === 'govt_job')
          ? 'career_direction'
          : intent14.intent === 'follow_up'
            ? 'followup'
            : intent14.intent === 'choice_between'
              ? 'general_area'
              : intentResolution.intent === 'career_direction'
                ? 'general_area'
                : intentResolution.intent,
      confident: true,
    };
  }

  // 1.5) Repeat / frustration detection: if user rephrased a recent question or expressed frustration
  //      ("I am asking...", "you didn't answer"), bypass cache.
  //      CRITICAL: NEVER overwrite a concrete new follow-up intent (like choice_between: job vs business)
  //      with the prior turn's direction intent! Only recover prior intent on pure follow_up/frustration.
  const repeatInfo = detectRepeatOrFrustration({
    question: cleanedQuestion,
    normalizedQuestion,
    recentTurns,
    currentIntent: intentResolution.intent,
  });
  const isConcreteIntent14 =
    intent14.intent !== 'follow_up' &&
    intent14.intent !== 'outlook' &&
    intent14.intent !== 'crisis' &&
    intent14.intent !== 'out_of_scope';
  if (
    repeatInfo.isRepeatOrFrustration &&
    repeatInfo.priorTurn?.question &&
    !isConcreteIntent14 &&
    (intentResolution.intent === 'general_area' || intentResolution.intent === 'followup')
  ) {
    const priorIntentRes = resolveAskIntent({
      question: repeatInfo.priorTurn.question,
      defaultPillar,
      hasRecentHistory: false,
      fallbackLat: input.chartInput?.lat,
      fallbackLng: input.chartInput?.lng,
      language: effectiveReplyLanguage,
    });
    if (priorIntentRes.intent !== 'general_area') {
      intentResolution = {
        ...intentResolution,
        intent: priorIntentRes.intent,
        pillar: priorIntentRes.pillar,
        topic: priorIntentRes.topic,
      };
      if (priorIntentRes.intent === 'career_direction') {
        intent14 = {...intent14, intent: 'direction', area: 'career_job'};
      }
    }
  }

  const effectiveChartInputForKey =
    isMemberTarget && forProfileTarget.targetChartInput
      ? forProfileTarget.targetChartInput
      : input.chartInput;

  const effectiveBirthSig = buildBirthSignatureForAsk(
    effectiveChartInputForKey,
    intentResolution.whatIfBirthTime?.birthTime ?? null
  );

  // Build deterministic chartHash strictly from the active target chart (member chart for member, owner+partner for couple)
  const targetChartHash = (() => {
    const parts: string[] = [];
    if (effectiveChartInputForKey) {
      try {
        const valid = validateChartInput({
          ...effectiveChartInputForKey,
          ...(intentResolution.whatIfBirthTime?.birthTime
            ? {birthTime: intentResolution.whatIfBirthTime.birthTime, timeConfidence: 'exact' as const}
            : {}),
        });
        parts.push(buildChartInputHash(valid, todayIst).slice(0, 16));
      } catch {
        parts.push(effectiveBirthSig || 'nochart');
      }
    } else if (effectiveBirthSig) {
      parts.push(effectiveBirthSig);
    }
    if (forProfileTarget.mode === 'couple' && forProfileTarget.partnerChartInput) {
      try {
        const validPartner = validateChartInput(forProfileTarget.partnerChartInput);
        parts.push(`p_${buildChartInputHash(validPartner, todayIst).slice(0, 12)}`);
      } catch {
        // ignore invalid partner chart input in cache hash
      }
    }
    return parts.join('_') || 'default';
  })();

  // NEVER include owner's personalContext or owner's intakeAnswers in a family member's cache key!
  const reqIntakeSig =
    !isMemberTarget && input.intakeAnswers
      ? crypto
          .createHash('sha256')
          .update(JSON.stringify(input.intakeAnswers))
          .digest('hex')
          .slice(0, 8)
      : '';
  const effectiveContextHash = isMemberTarget
    ? forProfileTarget.profileId
    : [
        personalContext.contextHash ?? '',
        reqIntakeSig,
        forProfileTarget.profileId !== 'self' ? forProfileTarget.profileId : '',
      ]
        .filter(Boolean)
        .join('_');

  const cacheKey = buildAskCacheKey({
    uid: input.uid,
    dateIst: todayIst,
    language: effectiveReplyLanguage,
    normalizedQuestion,
    profileId: forProfileTarget.profileId,
    chartHash: targetChartHash,
    birthSignature: effectiveBirthSig,
    contextHash: effectiveContextHash,
  });

  // Preview method route before cache check so stale/misrouted cached answers are cleanly bypassed without
  // deleting or resetting any user data.
  const preliminaryMethodRoute = routeAskReadingMethod({
    question: cleanedQuestion,
    intent: intentResolution.intent,
    pillar: intentResolution.pillar,
    intent14,
    isMemberTarget,
  });

  // 2) Cache hit strictly keyed on uid + dateIst + language + profileId + chartHash + birthSignature + contextHash + normalizedQuestion
  //    Search ONLY targetProfileHistory so answers from one profile NEVER cross-match another profile!
  const isExactSameQuestionAsLastTurn = Boolean(
    recentTurns[0]?.normalizedQuestion && recentTurns[0].normalizedQuestion === normalizedQuestion
  );
  const cachedHit =
    intentResolution.intent === 'followup' ||
    intent14.intent === 'follow_up' ||
    (intent14.refersToPrevious && !isExactSameQuestionAsLastTurn) ||
    repeatInfo.isRepeatOrFrustration
      ? undefined
      : targetProfileHistory.find((item) => {
          if ((item.forProfileId || 'self') !== forProfileTarget.profileId) {
            return false;
          }
          const keyMatches = item.cacheKey
            ? item.cacheKey === cacheKey
            : !effectiveBirthSig &&
              forProfileTarget.profileId === 'self' &&
              item.uid === input.uid &&
              item.dateIst === todayIst &&
              item.normalizedQuestion === normalizedQuestion &&
              normalizeLanguage(item.language) === effectiveReplyLanguage;
          if (!keyMatches || item.source === 'fallback' || item.offTopic || !item.answer) {
            return false;
          }
          if (
            item.answer.readingMethod &&
            item.answer.readingMethod !== preliminaryMethodRoute.method
          ) {
            return false;
          }
          if (
            item.answer.questionBankIntent &&
            item.answer.questionBankIntent !== intent14.intent
          ) {
            return false;
          }
          if (preliminaryMethodRoute.method === 'direction') {
            const combinedCached = `${item.answer.empathyLine ?? ''} ${item.answer.timingAnswer ?? ''}`;
            const isCareerDir =
              !preliminaryMethodRoute.lifeArea ||
              preliminaryMethodRoute.lifeArea === 'career_job' ||
              preliminaryMethodRoute.lifeArea === 'business' ||
              preliminaryMethodRoute.lifeArea === 'job_vs_business';
            if (isCareerDir && countNamedIndustries(combinedCached) < 2) return false;
            if (
              item.answer.onePracticalStep &&
              isDirectionEchoPracticalStep(item.answer.onePracticalStep)
            ) {
              return false;
            }
          }
          return true;
        });
  if (cachedHit) {
    const cachedText = [
      cachedHit.answer?.empathyLine,
      cachedHit.answer?.timingAnswer,
      cachedHit.answer?.onePracticalStep,
      cachedHit.answer?.whatIsHappening,
      cachedHit.answer?.oneThingToDo,
    ]
      .filter(Boolean)
      .join(' ');
    const cachedHasPastTime = containsPastTodayTimeRecommendation(cachedText, now).hasPastTime;
    if (!cachedHasPastTime) {
      const cleanCached = sanitizePlaceholdersDeep(cachedHit);
      const state = await getAskState(input.uid, input.situation, now, stateOpts);
      return {
        quotaExceeded: false,
        cached: true,
        ask: {...cleanCached, source: 'cache', writerModel: cleanCached.writerModel ?? 'cache'},
        state,
      };
    }
  }

  // 3) Secondary off-topic classifier (lottery, black magic, stock picks, private spying, etc.) BEFORE quota
  const classification = classifyAskQuestion(cleanedQuestion, replyLanguage);
  if (classification.offTopic) {
    const redirectRecord: AskRecord = {
      id: `ask_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
      uid: input.uid,
      dateIst: todayIst,
      cacheKey,
      question: cleanedQuestion,
      normalizedQuestion,
      topic: 'off_topic',
      offTopic: true,
      offTopicReason: classification.offTopicReason,
      countedAgainstQuota: false,
      redirectMessage: classification.redirectMessage,
      answer: null,
      factIds: [],
      language: replyLanguage,
      source: 'redirect',
      writerModel: 'redirect',
      createdAt: now.toISOString(),
    };
    await persistAskRecord(redirectRecord);
    const state = await getAskState(input.uid, input.situation, now, stateOpts);
    return {
      quotaExceeded: false,
      cached: false,
      ask: redirectRecord,
      state,
    };
  }

  // 4) Server-side Ask limit & live paywall gating.
  //    Beta mode (default): unified ASK_FREE_DAILY_LIMIT / ASK_DAILY_LIMIT (25/day).
  //    Live mode (PAYWALL_MODE=live): 1 lifetime free question, then HTTP 402 paywall unless user has
  //    credits or an active Plus/Family subscription (subject to ASK_PAID_DAILY_SAFETY_CAP, default 20/day).
  const userBillingCtx = resolveUserBillingContext({
    phone: effectivePhone,
    isAdmin: hooks?.isAdmin,
  });
  const livePaywall = userBillingCtx.effectivePaywallMode === 'live';
  let isPaidUser = false;
  if (livePaywall && hooks?.enforceFreePaywall !== false) {
    const billing = await getUserBillingState(input.uid, now, effectivePhone);
    const totalPaidCredits =
      Math.max(0, billing.subscriptionCredits ?? 0) + Math.max(0, billing.questionCredits ?? 0);
    isPaidUser = totalPaidCredits > 0;
    if (billing.freeFirstQuestionUsed && !isPaidUser) {
      const state = await getAskState(input.uid, input.situation, now, stateOpts);
      const subsOn = isSubscriptionsEnabled();
      const paywallMsg =
        replyLanguage === 'hinglish'
          ? 'Aapka free sawaal use ho gaya hai — aage poochhne ke liye ek pack choose karein.'
          : replyLanguage === 'hi'
            ? 'आपका मुफ़्त प्रश्न उपयोग हो चुका है — आगे पूछने के लिए एक पैक चुनें।'
            : 'Your free question is used — choose a pack to continue.';
      return {
        quotaExceeded: true,
        paywall: true,
        message: paywallMsg,
        upsell: subsOn ? 'disha_plus' : 'question_pack',
        cached: false,
        ask: null,
        state,
      };
    }
  }

  const {dailyLimit: freeDailyLimit} = getAskFreeDailyLimit({
    ...(hooks ?? {}),
    phone: effectivePhone,
    isAdmin: hooks?.isAdmin,
  });
  const dailyLimit =
    livePaywall && isPaidUser ? getAskPaidDailySafetyCap() : freeDailyLimit;

  const usedToday = existingHistory.filter(
    (item) => item.dateIst === todayIst && item.countedAgainstQuota
  ).length;
  if (usedToday >= dailyLimit) {
    const state = await getAskState(input.uid, input.situation, now, stateOpts);
    const subsOn = isSubscriptionsEnabled();
    const quotaMsg =
      livePaywall && isPaidUser
        ? replyLanguage === 'hinglish'
          ? `Aaj ki daily safety limit (${dailyLimit} questions) poori ho gayi — kal fir se poochhein.`
          : replyLanguage === 'hi'
            ? `आज की दैनिक सुरक्षा सीमा (${dailyLimit} प्रश्न) पूरी हो गई है — कल फिर पूछें।`
            : `You have reached today's safety limit of ${dailyLimit} questions — please continue tomorrow.`
        : livePaywall
          ? replyLanguage === 'hinglish'
            ? 'Aapka free sawaal use ho gaya hai — aage poochhne ke liye ek pack choose karein.'
            : replyLanguage === 'hi'
              ? 'आपका मुफ़्त प्रश्न उपयोग हो चुका है — आगे पूछने के लिए एक पैक चुनें।'
              : 'Your free question is used — choose a pack to continue.'
          : replyLanguage === 'hinglish'
            ? `Aapne aaj ke saare ${dailyLimit} free questions use kar liye — Disha Plus unlock karein ya kal poochhein`
            : replyLanguage === 'hi'
              ? `आपने आज के सभी ${dailyLimit} निःशुल्क प्रश्न उपयोग कर लिए — जारी रखने के लिए Disha Plus अनलॉक करें या कल पूछें`
              : `You have used all ${dailyLimit} free questions today — unlock Disha Plus to continue, or come back tomorrow.`;
    return {
      quotaExceeded: true,
      ...(livePaywall && !isPaidUser ? {paywall: true} : {}),
      message: quotaMsg,
      upsell: livePaywall && !subsOn ? 'question_pack' : 'disha_plus',
      cached: false,
      ask: null,
      state,
    };
  }

  // 4.5) Per-user daily AI cap & optional emergency global cap check (cached answers above still serve)
  try {
    await assertAiDailyCapAvailable({now, uid: input.uid, isPaidUser});
  } catch (capErr) {
    if (capErr instanceof AiDailyCapError) {
      const state = await getAskState(input.uid, input.situation, now, stateOpts);
      return {
        quotaExceeded: false,
        capReached: true,
        message: AI_DAILY_CAP_MESSAGE,
        cached: false,
        ask: null,
        state,
      };
    }
    throw capErr;
  }

  const resolveMemberChartCached = (rawInput: ChartInput): ChartResult => {
    const valid = validateChartInput({...rawInput, asOfDate: todayIst});
    const hash = buildChartInputHash(valid, todayIst);
    const cached = getCachedChartByInputHash(hash);
    if (cached) return cached;
    const computed = computeChart(valid);
    setCachedChartByInputHash(hash, computed);
    return computed;
  };

  const [{bundle}, chart, trainingExamples] = await Promise.all([
    contentBundlePromise,
    forProfileTarget.mode === 'member' && forProfileTarget.targetChartInput
      ? Promise.resolve(resolveMemberChartCached(forProfileTarget.targetChartInput))
      : !intentResolution.whatIfBirthTime?.birthTime && shouldPrefetchSelfChart
        ? prefetchedSelfChartPromise
        : resolveChartForAsk(
            input.uid,
            todayIst,
            input.chartInput,
            intentResolution.whatIfBirthTime?.birthTime ?? null
          ),
    trainingExamplesPromise,
  ]);

  // Never route marriage/health/gibberish to Money — use explicit intent pillar first
  const resolvedPillar =
    intentResolution.intent !== 'general_area'
      ? intentResolution.pillar
      : resolvePillarForAsk(
          classification.topic as AskTopic,
          intentResolution.pillar,
          input.situation
        );
  // CRITICAL PROFILE ISOLATION: When asking for a family member, NEVER leak owner's personalContext,
  // saved career profile, intakeAnswers, context chips, note, openLoops, or owner dailyPayload!
  const redactedPersonalContext = isMemberTarget
    ? null
    : redactPersonalContextForLlm(personalContext);
  const effectivePersonalContextForTiming = isMemberTarget ? null : personalContext;
  const ctxMeta = isMemberTarget
    ? {labels: [], chips: [] as string[]}
    : getContextLabelsAndChips(bundle, input.situation, input.contextAnswers ?? [0, 0, 0]);
  const chartFacts = chart?.chartFacts ?? {};
  const timeUnknown = chart?.input.timeConfidence === 'unknown';

  // Only pass intakeAnswers explicitly shared on this request for self/couple — NEVER owner's intake for a family member!
  const cleanIntakeAnswers = isMemberTarget
    ? {}
    : sanitizeIntakeAnswersServer(input.intakeAnswers);
  const effectiveNote = isMemberTarget ? '' : (input.note?.trim() ?? '');
  const intakeQs = getIntakeQuestionsForSituation(bundle, input.situation);
  const intakeLines = isMemberTarget ? [] : formatIntakeAnswersLines(cleanIntakeAnswers, intakeQs);
  const timingSummary = formatChartTimingSummaryForGuide(chartFacts, replyLanguage);
  const scopedTimingUid = isMemberTarget
    ? `${input.uid}__${forProfileTarget.profileId}`
    : input.uid;
  const unifiedWindows = getWindows({
    uid: scopedTimingUid,
    area: resolvedPillar,
    dateRange: {start: now, days: 90},
    chart,
    personalContext: effectivePersonalContextForTiming,
    now,
    language: replyLanguage,
  });
  const primaryUnifiedWindow = unifiedWindows[0] ?? null;
  const twelveMonthTiming = computeTwelveMonthAreaWindows({
    chart,
    pillar: resolvedPillar,
    now,
  });
  const unknownTimeDashaRange =
    timeUnknown && chart ? computeUnknownTimeDashaRange(chart.input, todayIst) : null;

  // 4.9) Load the ONE persisted daily payload scoped strictly to THIS profile (member-scoped uid for members)
  const dailyPayload = await getOrCreateDailyPayload({
    uid: scopedTimingUid,
    focus: resolvedPillar,
    chart,
    personalContext: effectivePersonalContextForTiming,
    language: replyLanguage,
    now,
  });
  if (chart) {
    chartFacts.DAILY_PAYLOAD = {
      id: 'DAILY_PAYLOAD',
      category: 'transit',
      label: 'Today daily timing payload',
      value: `${dailyPayload.window.dateRange} · ${dailyPayload.bestHour} · ${dailyPayload.whyLine}`,
      confidence: 'high',
      houseBased: false,
    };
    if (dailyPayload.moonSign) {
      chartFacts.TRANSIT_MOON_CURRENT_SIGN = {
        id: 'TRANSIT_MOON_CURRENT_SIGN',
        category: 'transit',
        label: 'Current transiting Moon sign',
        value: dailyPayload.moonSign,
        confidence: 'high',
        houseBased: false,
      };
    }
  }
  const ascBoundarySensitive = isAscendantBoundarySensitive(chart);
  const ascBoundaryNote = getAscendantBoundaryNote(chart, replyLanguage);

  // Category (c) non-emergency health & Category (d) legal/financial safety cautions (category-only logging, zero text/PII)
  const healthGuidanceCaution = detectHealthGuidanceCaution(cleanedQuestion, replyLanguage);
  const legalFinancialCaution = detectLegalFinancialCaution(cleanedQuestion, replyLanguage);
  if (healthGuidanceCaution.matched) {
    await logSafetyTrigger('health_disclaimer', now);
  }
  if (legalFinancialCaution.matched) {
    await logSafetyTrigger('legal_financial_disclaimer', now);
  }

  // 5) Compute deterministic Chart Facts Library payload for this specific intent (ZERO LLM astro math)
  const intentFactData: Record<string, unknown> = {
    intent: intentResolution.intent,
    birthTimeUnknown: timeUnknown,
    ...(ascBoundarySensitive ? {ascendantBoundarySensitive: true, ascendantBoundaryNote: ascBoundaryNote} : {}),
    ...(intentResolution.multiPartHealthNotice
      ? {multiPartHealthDisclaimer: intentResolution.multiPartHealthNotice}
      : {}),
    ...(healthGuidanceCaution.matched
      ? {
          healthSafetyDisclaimer: healthGuidanceCaution.disclaimer,
          healthSafetyRule: healthGuidanceCaution.promptRule,
        }
      : {}),
    ...(legalFinancialCaution.matched
      ? {
          legalFinancialDisclaimer: legalFinancialCaution.disclaimer,
          legalFinancialSafetyRule: legalFinancialCaution.promptRule,
        }
      : {}),
    ...(unknownTimeDashaRange ? {unknownTimeDashaRange} : {}),
  };
  const currentTimeIst = formatIstCurrentClock(now, replyLanguage);
  const thisWeekRange = getThisWeekIstRange(now);
  const bestDayThisWeek = dailyPayload.bestDayThisWeek;

  if (intentResolution.intent === 'best_day_week') {
    intentFactData.dailyPayloadWindow = {
      currentTimeIst,
      thisWeekRangeLabel: thisWeekRange.label,
      thisWeekEndIst: thisWeekRange.endDateIst,
      recommendedFutureSlot: bestDayThisWeek.fullDisplaySlot,
      recommendedDay: bestDayThisWeek.weekday,
      recommendedDate: bestDayThisWeek.dateShort,
      recommendedHour: bestDayThisWeek.hourRange,
      recommendedDisplaySlot: bestDayThisWeek.displaySlot,
      dateRange: dailyPayload.window.dateRange,
      windowLabel: dailyPayload.window.windowLabel,
      confidenceLabel: dailyPayload.window.confidenceLabel,
      bestHour: dailyPayload.bestHour,
      focusAdvice: dailyPayload.focusAdvice,
      rule: 'MUST recommend ONLY the strictly FUTURE day and hour in recommendedFutureSlot (and cite dateRange). NEVER recommend today or any hour that has already passed in IST relative to currentTimeIst.',
    };
  }
  if (chart) {
    if (intentResolution.intent === 'what_if_birth_time' && intentResolution.whatIfBirthTime) {
      intentFactData.whatIfBirthTime = intentResolution.whatIfBirthTime.displayTime;
      intentFactData.recomputedBirthFacts = computeBirthFacts(chart);
    } else if (intentResolution.intent === 'birth_facts') {
      intentFactData.birthFacts = computeBirthFacts(chart);
    } else if (intentResolution.intent === 'sade_sati') {
      intentFactData.sadeSati = computeSadeSatiFact(chart, now);
    } else if (intentResolution.intent === 'manglik') {
      intentFactData.manglik = computeManglikFact(chart);
    } else if (intentResolution.intent === 'gemstone') {
      intentFactData.gemstone = computeGemstoneFact(chart);
    } else if (intentResolution.intent === 'today_lucky') {
      intentFactData.todayGuidance = {
        ...computeDailyGuidance(chart, todayIst, now),
        colour: dailyPayload.colour,
        bestHour: dailyPayload.bestHour,
        doItem: dailyPayload.doItem,
        avoidItem: dailyPayload.avoidItem,
        whyLine: dailyPayload.whyLine,
        dateDisplay: dailyPayload.dateDisplay,
      };
    } else if (intentResolution.intent === 'muhurat') {
      intentFactData.muhurat = computeMuhuratFact(chart, cleanedQuestion, now);
    } else if (intentResolution.intent === 'compatibility') {
      if (intentResolution.partnerBirthData) {
        try {
          const partnerChart = computeChart(
            {...intentResolution.partnerBirthData.chartInput, asOfDate: todayIst},
            {includeTransits: false}
          );
          intentFactData.partnerBirthUsed = {
            birthDate: intentResolution.partnerBirthData.birthDate,
            birthTime: intentResolution.partnerBirthData.birthTime,
            city: intentResolution.partnerBirthData.cityLabel,
          };
          intentFactData.compatibility = computeCompatibilityFact(chart, partnerChart);
        } catch {
          intentFactData.compatibilityNote =
            'Could not parse partner birth details cleanly — share partner date of birth (and time/city if known).';
        }
      } else {
        intentFactData.compatibilityNote =
          'No partner birth date was provided yet — answer from your Moon sign and invite them to share their partner’s date of birth for a full Guna Milan check.';
      }
    } else if (intentResolution.intent === 'marriage') {
      const alreadyMarried = isMemberTarget
        ? forProfileTarget.member?.relation === 'partner'
        : isUserAlreadyMarried({
            userStatus: input.userStatus ?? hooks?.userStatus,
            intakeAnswers: cleanIntakeAnswers,
            personalContext,
          });
      intentFactData.alreadyMarried = alreadyMarried;
      if (alreadyMarried) {
        intentFactData.marriageReframe =
          'Subject is already married — frame timing strictly around relationship harmony, communication, and partnership depth, NEVER ask or predict "when will you get married".';
      }
    }
  }

  // 5.5) Route reading method (Vedic Parashari + KP Astrology) and assemble routed engine payload
  const activeOpenLoops = isMemberTarget
    ? []
    : userOpenLoops
        .filter((l) => l.status === 'open')
        .slice(0, 6)
        .map((l) => ({
          area: l.area,
          pile: l.pile,
          text: l.text,
          ...(l.dueDate ? {dueDate: l.dueDate} : {}),
        }));

  const methodRoute = routeAskReadingMethod({
    question: cleanedQuestion,
    intent: intentResolution.intent,
    pillar: resolvedPillar,
    intent14,
    isMemberTarget,
  });

  // For family members, use ONLY the member's own question (NEVER owner's note, intake, chips, loops, or saved profile!)
  const userBackgroundText = isMemberTarget
    ? cleanedQuestion
    : [
        cleanedQuestion,
        effectiveNote,
        ...Object.values(cleanIntakeAnswers),
        ...ctxMeta.chips,
        ...activeOpenLoops.map((l) => l.text),
        ...(redactedPersonalContext?.citedUserData?.map((c) => `${c.label} ${c.summary}`) ?? []),
      ].join(' ');

  const effectivePartnerChartInput: ChartInput | null =
    input.partnerChartInput ??
    forProfileTarget.partnerChartInput ??
    (intentResolution.partnerBirthData
      ? {...intentResolution.partnerBirthData.chartInput, asOfDate: todayIst}
      : null);

  const routedPayload = chart
    ? buildRoutedChartPayload({
        chart,
        route: methodRoute,
        userBackgroundText,
        now,
        language: effectiveReplyLanguage,
        question: cleanedQuestion,
        twelveMonthTiming,
        partnerChartInput: effectivePartnerChartInput,
        childChartInput: input.childChartInput ?? null,
      })
    : null;

  // Pass previous 3 Ask turns (question, verdict, key dates) + profile saved context answers
  const threeTurnSummary = buildThreeTurnContextSummary(recentTurns, savedPrecisionContext);
  const previousTurnsContext = recentTurns.map((turn, idx) => ({
    priorQuestion: turn.question,
    priorIntent: turn.answer?.questionBankIntent ?? turn.answer?.readingMethod ?? null,
    priorArea: turn.answer?.lifeArea ?? null,
    priorVerdict: threeTurnSummary.lastThreeTurns[idx]?.verdict ?? '',
    priorKeyDates: threeTurnSummary.lastThreeTurns[idx]?.keyDates ?? [],
    priorAnswerSummary: [
      turn.answer?.empathyLine,
      turn.answer?.timingAnswer,
      turn.answer?.onePracticalStep,
      turn.answer?.basedOnLine,
    ]
      .filter(Boolean)
      .join(' ')
      .slice(0, 260),
  }));

  const previousAnswerText = recentTurns[0]?.answer
    ? [recentTurns[0].answer.empathyLine, recentTurns[0].answer.timingAnswer]
        .filter(Boolean)
        .join(' ')
        .trim()
    : null;
  const previousPracticalStep = recentTurns[0]?.answer?.onePracticalStep?.trim() || null;

  const userContextText = isMemberTarget
    ? [
        cleanedQuestion,
        ...threeTurnSummary.savedContextLines,
        ...previousTurnsContext.map((t) => `${t.priorQuestion} ${t.priorAnswerSummary}`),
      ].join(' ')
    : [
        cleanedQuestion,
        effectiveNote,
        ...Object.values(cleanIntakeAnswers),
        ...threeTurnSummary.savedContextLines,
        ...ctxMeta.chips,
        ...activeOpenLoops.map((l) => l.text),
        ...previousTurnsContext.map((t) => `${t.priorQuestion} ${t.priorAnswerSummary}`),
      ].join(' ');

  const queryForExamples = [
    cleanedQuestion,
    twelveMonthTiming.areaName,
    ...Object.values(cleanIntakeAnswers),
  ].join(' ');

  // Build strict split prompts:
  // (A) GEMINI ONLY for astrological timing (empathyLine, timingAnswer, basedOnLine, factIds)
  // (B) CLAUDE ONLY for the practical step grounded in ask_bank + guide_examples + learning loop
  const {systemPrompt: astroSystemPrompt} = buildGuideVoiceSystemPrompt(
    bundle,
    'ask_astro',
    input.situation,
    queryForExamples,
    replyLanguage
  );
  const {systemPrompt: practicalSystemPrompt} = buildGuideVoiceSystemPrompt(
    bundle,
    'ask_practical',
    input.situation,
    queryForExamples,
    replyLanguage
  );

  // Practical benchmarks for Claude: ask_bank benchmarks + top-rated anonymised learning-loop steps
  const askBankSelection = selectAskBankChips({
    bundle,
    situation: input.situation,
    dob: isMemberTarget
      ? (forProfileTarget.targetChartInput?.birthDate ?? undefined)
      : (input.dob ?? input.chartInput?.birthDate ?? hooks?.dob),
    userStatus: isMemberTarget ? undefined : (input.userStatus ?? hooks?.userStatus),
    contextChips: ctxMeta.chips,
    language: replyLanguage,
    dateIst: todayIst,
    count: 5,
  });
  const learningBenchmarks = trainingExamples
    .filter((ex) => ex.situation === input.situation && ex.ratings.accurate > 0)
    .slice(0, 3)
    .map((ex) => ({
      area: ex.situationLabel,
      accurateRatings: ex.ratings.accurate,
      usefulSteps: (ex.planSnapshot?.sevenDayPlan ?? []).slice(0, 2).map((s) => s.text),
      whatWorkedNote: ex.outcome.day7CheckIn ?? ex.ratings.comments[0] ?? null,
    }));

  const isDirectFactualIntent =
    intentResolution.intent === 'birth_facts' ||
    intentResolution.intent === 'sade_sati' ||
    intentResolution.intent === 'manglik' ||
    intentResolution.intent === 'gemstone' ||
    intentResolution.intent === 'today_lucky';

  const structuredMethods = new Set([
    'direction',
    'choice_between',
    'outlook',
    'self_nature',
    'how_to_improve',
    'remedy',
    'why_situation',
    'third_party',
    'follow_up',
    'dosha_check',
    'compatibility',
    'muhurat',
    'full_reading',
    'just_talk',
    'career_security',
    'baby_name',
    'lucky_items',
  ]);
  const astroWordLimit = structuredMethods.has(methodRoute.method) ? 115 : MAX_ASK_ASTRO_WORDS + 10;
  const combinedWordLimit = structuredMethods.has(methodRoute.method) ? 142 : MAX_ASK_CONCISE_WORDS + 12;

  const deterministicTimingBlock = {
    moonSign: twelveMonthTiming.moonSign || null,
    confidence:
      primaryUnifiedWindow?.confidenceDisplay ??
      (timeUnknown ? 'Approximate (birth time unknown)' : 'Moderate timing signal'),
    currentLifePeriod: timeUnknown && unknownTimeDashaRange
      ? {
          lord: unknownTimeDashaRange.mahadashaLords.join(' / '),
          untilLabel: unknownTimeDashaRange.rangeLabel,
          approximate: true,
        }
      : twelveMonthTiming.currentLifePeriod,
    currentSubPeriod: timeUnknown && unknownTimeDashaRange
      ? {
          lord: unknownTimeDashaRange.antardashaLords.join(' / '),
          untilLabel: unknownTimeDashaRange.subPeriodRangeLabel,
          approximate: true,
        }
      : twelveMonthTiming.currentSubPeriod,
    nextSubPeriod: timeUnknown ? null : twelveMonthTiming.nextSubPeriod,
    ...(!isDirectFactualIntent && methodRoute.isTimingQuestion
      ? {
          primary90DayWindows: unifiedWindows.map((w) => ({
            dateRange: w.dateRange,
            strength: w.strength,
            confidence: w.confidenceDisplay,
          })),
          next12MonthsWindows: twelveMonthTiming.windows.map((w) => ({
            dateRange: w.dateRange,
            quality: w.qualityLabel,
            reason: w.reason,
          })),
        }
      : {}),
  };

  const langDescriptor =
    effectiveReplyLanguage === 'hinglish'
      ? 'natural urban Indian WhatsApp Hinglish (Roman script)'
      : effectiveReplyLanguage === 'hi'
        ? 'everyday Hindi (Devanagari)'
        : 'clear, warm Indian English';

  // Unified timing truth: compute the EXACT same 90-day strip per profile that Home & Reports use
  const questionHorizon = detectQuestionHorizon(cleanedQuestion, intentResolution.intent);
  const profileNinetyDayStrip = chart
    ? buildChartDayStrip({
        chart,
        area: resolvedPillar,
        days: 90,
        language: effectiveReplyLanguage,
        startDate: now,
      })
    : [];
  const todayHomeCell = profileNinetyDayStrip[0] ?? null;

  // Reconcile today's Home "careful" status BEFORE building the LLM prompt so the model
  // and stored verdictChip always agree (fixes Go prose vs Wait chip contradiction).
  if (
    todayHomeCell?.status === 'careful' &&
    methodRoute.method === 'should_i_action' &&
    routedPayload?.shouldIActionAssessment?.verdict === 'Go'
  ) {
    routedPayload.shouldIActionAssessment = {
      ...routedPayload.shouldIActionAssessment,
      verdict: 'Wait',
    };
  }

  const upcomingHomeStretches = groupContiguousDayWindows(profileNinetyDayStrip, 1);
  const nextHomeGoodStretch = upcomingHomeStretches.find((w) => w.status === 'good') ?? null;
  const thisWeekHomeCells = profileNinetyDayStrip.slice(1, 8);
  const thisWeekBestHomeCell =
    thisWeekHomeCells.find((c) => c.status === 'good') ??
    thisWeekHomeCells.find((c) => c.status === 'prepare') ??
    thisWeekHomeCells[0] ??
    null;

  const isDayLevelQuestion =
    questionHorizon === 'this_week' ||
    intentResolution.intent === 'today_lucky' ||
    intentResolution.intent === 'best_day_week' ||
    intentResolution.intent === 'muhurat' ||
    isQuickOrTimingOnlyQuestion({
      question: cleanedQuestion,
      intent: intentResolution.intent,
      readingMethod: methodRoute.method,
      horizon: questionHorizon,
    });

  const canonicalV3Timeline = chart
    ? buildCanonicalV3Timeline({
        chart,
        twelveMonthTiming,
        profileNinetyDayCells: profileNinetyDayStrip,
        includeExactDays: isDayLevelQuestion,
        now,
      })
    : null;

  const astroPromptContext = {
    dateIst: todayIst,
    ...(isDayLevelQuestion ? {currentTimeIst, thisWeekRangeIst: thisWeekRange.label} : {}),
    questionHorizon,
    isDayLevelQuestion,
    ...(canonicalV3Timeline && canonicalV3Timeline.items.length > 0
      ? {
          canonicalTimingWindows: canonicalV3Timeline.items.map((item) => ({
            window: item.dateRange,
            status: item.status,
          })),
          canonicalBestWindow: canonicalV3Timeline.bestWindow,
        }
      : {}),
    ...(todayHomeCell
      ? {
          homeTimingTruth: {
            todayStatus: todayHomeCell.status,
            todayStatusLabel: todayHomeCell.statusLabel,
            ...(isDayLevelQuestion
              ? {
                  todayBestSlot: todayHomeCell.bestSlot,
                  todayRahuKaal: computeDailyPanchangWindows(now, extractChartLocation(chart)).rahuKaalLabel,
                  nextClearestWindow: nextHomeGoodStretch?.dateRange ?? null,
                  thisWeekDays: thisWeekHomeCells.slice(0, 6).map((c) => ({
                    day: `${c.weekdayShort} ${c.dateShort}`,
                    status: c.statusLabel,
                    bestSlot: c.bestSlot,
                  })),
                  bestDayThisWeek: thisWeekBestHomeCell
                    ? `${thisWeekBestHomeCell.weekdayShort} ${thisWeekBestHomeCell.dateShort} · ${thisWeekBestHomeCell.bestSlot}`
                    : bestDayThisWeek.fullDisplaySlot,
                }
              : {}),
          },
        }
      : {}),
    ...(isDayLevelQuestion
      ? {
          nextValidFutureSlot:
            questionHorizon === 'this_week' && thisWeekBestHomeCell
              ? `${thisWeekBestHomeCell.weekdayShort} ${thisWeekBestHomeCell.dateShort} · ${thisWeekBestHomeCell.bestSlot}`
              : bestDayThisWeek.fullDisplaySlot,
        }
      : {}),
    replyLanguage: effectiveReplyLanguage,
    question: cleanedQuestion,
    intent: intentResolution.intent,
    questionBankIntent: intent14.intent,
    lifeArea: intent14.area,
    readingMethod: methodRoute.method,
    questionType: methodRoute.questionType,
    isTimingQuestion: methodRoute.isTimingQuestion,
    topic: intentResolution.topic,
    areaName: twelveMonthTiming.areaName,
    ...(forProfileTarget.mode === 'member'
      ? {
          askingForFamilyMember: {
            profileId: forProfileTarget.profileId,
            name: forProfileTarget.profileName,
            relation: forProfileTarget.member?.relation ?? 'family',
            isolationRule: `CRITICAL: This reading is EXCLUSIVELY for ${forProfileTarget.profileName} using ONLY their chart in routedChartReading and chartFacts. Address ${forProfileTarget.profileName} by name and NEVER assume or reuse the account owner's career, work history, or sectors.`,
          },
        }
      : {}),
    ...(forProfileTarget.mode === 'couple'
      ? {
          askingForCouple: {
            profileId: forProfileTarget.profileId,
            label: forProfileTarget.profileName,
            coupleAshtakootSummary: forProfileTarget.coupleSummary ?? null,
            instruction:
              'BOTH charts (user + partner) are active. Reference both charts clearly, include the verified Ashtakoot score if provided, and give joint timing & practical relationship advice.',
          },
        }
      : {}),
    engineComputedIntentFacts: intentFactData,
    ...(routedPayload
      ? {
          canonicalActivePeriod: routedPayload.canonicalDasha.periodLabel,
          routedChartReading: {
            canonicalDasha: routedPayload.canonicalDasha,
            vedicSummary: routedPayload.vedicSummary,
            kpSummary: routedPayload.kpSummary,
            ...(routedPayload.areaParashariSlice
              ? {areaParashariSlice: routedPayload.areaParashariSlice}
              : {}),
            ...(routedPayload.industrySignificationHints
              ? {industrySignificationHints: routedPayload.industrySignificationHints}
              : {}),
            ...(routedPayload.yesNoAssessment
              ? {yesNoAssessment: routedPayload.yesNoAssessment}
              : {}),
            ...(routedPayload.timingWindows
              ? {timingWindows: routedPayload.timingWindows}
              : {}),
            ...(routedPayload.choiceBetweenAssessment
              ? {choiceBetweenAssessment: routedPayload.choiceBetweenAssessment}
              : {}),
            ...(routedPayload.shouldIActionAssessment
              ? {shouldIActionAssessment: routedPayload.shouldIActionAssessment}
              : {}),
            ...(routedPayload.whySituationAssessment
              ? {whySituationAssessment: routedPayload.whySituationAssessment}
              : {}),
            ...(routedPayload.outlookAssessment
              ? {outlookAssessment: routedPayload.outlookAssessment}
              : {}),
            ...(routedPayload.howToImproveAssessment
              ? {howToImproveAssessment: routedPayload.howToImproveAssessment}
              : {}),
            ...(routedPayload.selfNatureAssessment
              ? {selfNatureAssessment: routedPayload.selfNatureAssessment}
              : {}),
            ...(routedPayload.remedyGuidance
              ? {remedyGuidance: routedPayload.remedyGuidance}
              : {}),
            ...(routedPayload.thirdPartyAssessment
              ? {thirdPartyAssessment: routedPayload.thirdPartyAssessment}
              : {}),
            ...(routedPayload.doshaCheckAssessment
              ? {doshaCheckAssessment: routedPayload.doshaCheckAssessment}
              : {}),
            ...(routedPayload.compatibilityAssessment
              ? {compatibilityAssessment: routedPayload.compatibilityAssessment}
              : {}),
            ...(routedPayload.muhuratAssessment
              ? {muhuratAssessment: routedPayload.muhuratAssessment}
              : {}),
            ...(routedPayload.fullReadingAssessment
              ? {fullReadingAssessment: routedPayload.fullReadingAssessment}
              : {}),
            ...(routedPayload.justTalkAssessment
              ? {justTalkAssessment: routedPayload.justTalkAssessment}
              : {}),
            ...(routedPayload.careerSecurityAssessment
              ? {careerSecurityAssessment: routedPayload.careerSecurityAssessment}
              : {}),
            ...(routedPayload.babyNameAssessment
              ? {babyNameAssessment: routedPayload.babyNameAssessment}
              : {}),
            ...(routedPayload.luckyItemsAssessment
              ? {luckyItemsAssessment: routedPayload.luckyItemsAssessment}
              : {}),
            ...(routedPayload.locationDirectionAssessment
              ? {locationDirectionAssessment: routedPayload.locationDirectionAssessment}
              : {}),
            ...(closestQuestionMatched ? {closestQuestionMatched} : {}),
          },
        }
      : {}),
    deterministicTiming: deterministicTimingBlock,
    verifiedChartTiming: timeUnknown && unknownTimeDashaRange
      ? [unknownTimeDashaRange.rangeLabel, unknownTimeDashaRange.subPeriodRangeLabel]
      : timingSummary.lines,
    ...(activeOpenLoops.length > 0 ? {userOpenLoops: activeOpenLoops} : {}),
    ...(repeatInfo.isRepeatOrFrustration && repeatInfo.priorTurn
      ? {
          repeatFrustrationAlert: {
            reason: repeatInfo.reason,
            priorQuestion: repeatInfo.priorTurn.question,
            previousAnswerToAvoidRepeating: repeatInfo.priorTurn.answerText.slice(0, 260),
            rule: 'The member repeated or expressed frustration because the previous answer missed the point. Answer the core question DIRECTLY in line 1 and DO NOT repeat phrases or structure from previousAnswerToAvoidRepeating.',
          },
        }
      : {}),
    ...(previousTurnsContext.length > 0 ? {previousConversationTurns: previousTurnsContext} : {}),
    ...(multiTurnResolution.isFollowUp
      ? {
          followUpContext: {
            kind: multiTurnResolution.followUpKind,
            priorQuestion: multiTurnResolution.priorQuestionRef,
            inheritedArea: multiTurnResolution.inheritedArea,
            targetYear: multiTurnResolution.targetYear,
            resolvedProfileName: forProfileTarget.profileName,
          },
        }
      : {}),
    ...(threeTurnSummary.savedContextLines.length > 0
      ? {savedProfileContextAnswers: threeTurnSummary.savedContextLines}
      : {}),
    ...(redactedPersonalContext ? {personalContext: redactedPersonalContext} : {}),
    ...(intakeLines.length > 0 ? {intakeAnswers: intakeLines} : {}),
    ...(effectiveNote ? {userNote: effectiveNote.slice(0, 120)} : {}),
    chartFacts: summarizeChartFactsForAsk(chart),
  };

  const unknownTimeInstruction = timeUnknown
    ? '6. BIRTH TIME IS UNKNOWN (STRICT): NEVER mention houses, house numbers (1st–12th house), house lords, bhav/भाव, Lagna, ascendant, or rising sign anywhere in ANY field! Use ONLY zodiac signs, Moon sign (Rashi), Nakshatra, active dasha period, and transits to Moon. Include ONE calm line in chartReading suggesting adding birth time whenever available for house-level detail. Use plain month names (e.g., "Nov–Dec 2026" or "Feb 2027") and NEVER print "~" before any date.'
    : '6. State honest uncertainty where applicable; NEVER claim "High confidence", NEVER print "~" before any date or month (always use plain month names like "Feb 2027"), and NEVER use the guarantee word "will" (use "suits", "fits", "supports", "leans supportive", "opens").';

  const canonicalDashaRule = routedPayload?.canonicalDasha
    ? `SINGLE DASHA SOURCE OF TRUTH: Whenever you mention the member's current life period / dasha, you MUST name ONLY "${routedPayload.canonicalDasha.periodLabel} period" — NEVER name a different current planet pair.`
    : '';

  const yesNoDeadlineRule =
    methodRoute.method === 'yes_no' && routedPayload?.yesNoAssessment?.deadline
      ? routedPayload.yesNoAssessment.insideDeadlineWeak
        ? `- DEADLINE RULE (deadline = ${routedPayload.yesNoAssessment.deadline.shortLabel}): The stretch before ${routedPayload.yesNoAssessment.deadline.shortLabel} is weak/careful. Say so plainly in empathyLine (do NOT call it supportive!), and in timingAnswer explicitly name the next stronger window as "after ${routedPayload.yesNoAssessment.deadline.shortLabel}"${routedPayload.yesNoAssessment.nextStrongWindowAfterDeadline ? ` (${routedPayload.yesNoAssessment.nextStrongWindowAfterDeadline})` : ''}.`
        : `- DEADLINE RULE (deadline = ${routedPayload.yesNoAssessment.deadline.shortLabel}): Highlight ONLY the best window INSIDE the deadline (${routedPayload.yesNoAssessment.bestWindowInsideDeadline ?? 'current stretch'}) as the supportive window${routedPayload.yesNoAssessment.carefulInsideDeadline?.length ? `, and calmly note that ${routedPayload.yesNoAssessment.carefulInsideDeadline.join(', ')} turns slower/careful` : ''}. NEVER present a Careful or post-deadline month as the best window inside ${routedPayload.yesNoAssessment.deadline.shortLabel}.`
      : '';

  const isCareerOrBizDir =
    !methodRoute.lifeArea ||
    methodRoute.lifeArea === 'career_job' ||
    methodRoute.lifeArea === 'business' ||
    methodRoute.lifeArea === 'job_vs_business';

  let methodSpecificInstruction: string;
  switch (methodRoute.method) {
    case 'choice_between': {
      const cb = routedPayload?.choiceBetweenAssessment;
      const isLoveVsArrangedChoice =
        cb?.area === 'marriage_love' &&
        cb.options.some((o) => /love/i.test(o)) &&
        cb.options.some((o) => /arranged/i.test(o));
      methodSpecificInstruction = isLoveVsArrangedChoice
        ? `METHOD = CHOICE BETWEEN (LOVE MARRIAGE VS ARRANGED MARRIAGE):
- In empathyLine (THE LEAD): In the VERY FIRST SENTENCE, clearly pick ONE option ("${cb?.chosenOption ?? 'Love marriage'}") and give the chart reason citing the 5th–7th house link and Venus from routedChartReading.choiceBetweenAssessment.classicReason (${cb?.classicReason ?? ''}). NEVER sit on the fence and NEVER ask for partner birth details here!
- In timingAnswer: name the clear condition under which "${cb?.otherOption ?? 'the other option'}" becomes the better path (${cb?.conditionForOtherOption ?? ''}).
- NEVER repeat phrases from previousConversationTurns.`
        : `METHOD = CHOICE BETWEEN (${cb ? `${cb.options[0]} vs ${cb.options[1]}` : 'A vs B'}):
- In empathyLine (THE LEAD): PICK ONE option clearly in the very first sentence — lean towards "${cb?.chosenOption ?? 'Option A'}" with 1 plain-language chart reason from routedChartReading.choiceBetweenAssessment.classicReason. NEVER sit on the fence ("both are equally good") and NEVER answer with an industry list instead of comparing the two options!
- In timingAnswer: state the exact timing readiness and the clear condition under which "${cb?.otherOption ?? 'the other option'}" becomes the better call (use routedChartReading.choiceBetweenAssessment.conditionForOtherOption).
- NEVER repeat phrases from previousConversationTurns.`;
      break;
    }
    case 'direction': {
      const asksLocationDirection =
        Boolean(routedPayload?.locationDirectionAssessment) &&
        /\b(?:direction|city|cities|country|countries|state|region|settle|settlement|relocat\w*|shehar|shahar|desh|disha)\b|दिशा|शहर|देश/i.test(
          cleanedQuestion
        ) &&
        !/\b(?:industry|industries|sector|field|domain|role|roles)\b/i.test(cleanedQuestion);
      const locSummary = routedPayload?.locationDirectionAssessment?.recommendedEnvironments
        .map((e) => `${e.examples} (${e.regionOrCityType})`)
        .join('; ');
      methodSpecificInstruction = asksLocationDirection
        ? `METHOD = DIRECTION (BEST DIRECTION / CITY / REGION FOR GROWTH & SETTLEMENT):
- In empathyLine (THE LEAD): DIRECTLY name the chart-favoured compass/regional direction and example cities/hubs from routedChartReading.locationDirectionAssessment (${locSummary}) right in the first sentence, with a concise 1-line chart reason (NEVER answer with an industry list instead of cities/directions!).
- In timingAnswer: note the abroad/settlement indication (${routedPayload?.locationDirectionAssessment?.abroadSettlementSignal ?? 'Moderate'}) and why those environments fit the member's 12th/9th/4th houses (never restate empathyLine).`
        : isCareerOrBizDir
          ? `METHOD = DIRECTION (industry/sector/field/career or business fit):
- In empathyLine (THE LEAD): DIRECTLY name ONLY the top 2–3 specific INDUSTRIES listed in routedChartReading.industrySignificationHints.candidateIndustries (NEVER substitute generic sectors not listed there!), each with a brief 1-line chart reason grounded ONLY in THIS person's routedChartReading/chartFacts (10th house/lord, Moon/Nakshatra, Amatyakaraka, active dasha; worded as tendencies: "suits", "fits", NEVER guarantees). NEVER answer with roles only!
- In timingAnswer: name 1–2 specific ROLE or business-model types inside those exact named industries (and add at most 1 short timing note ONLY if isTimingQuestion=true; otherwise DO NOT give generic dates or day/time windows).
- NEVER restate empathyLine inside timingAnswer.`
          : `METHOD = DIRECTION (${methodRoute.plainTopicLabel}):
- In empathyLine (THE LEAD): directly name 2–3 specific fitting qualities, styles, or options for "${cleanedQuestion}" grounded in routedChartReading.areaParashariSlice.
- In timingAnswer: explain briefly why those fit the chart (never restate empathyLine).`;
      break;
    }
    case 'yes_no':
      methodSpecificInstruction =
        methodRoute.lifeArea === 'health_wellness'
          ? `METHOD = HEALTH & WELLNESS ROUTINE GUIDANCE (NO KP VERDICT, NO MEDICAL PREDICTION):
- In empathyLine: share gentle, non-medical daily energy and wellness pacing grounded in your Moon sign and current period (never diagnose or predict illness).
- In timingAnswer: give 1 calm routine rhythm insight (distinct from empathyLine).`
          : `METHOD = YES/NO VERDICT:
- In empathyLine: lead with the EXACT verdict from routedChartReading.yesNoAssessment.verdict ("${routedPayload?.yesNoAssessment?.verdict ?? 'Mixed'}") plus 1 plain-language chart reason — NEVER contradict this verdict, NEVER guarantee an outcome, and NEVER use the word "will".
${yesNoDeadlineRule}
- In timingAnswer: give 1 concise supporting chart nuance or window detail that AGREES completely with empathyLine (never restate empathyLine).`;
      break;
    case 'when_timing':
      methodSpecificInstruction = `METHOD = WHEN / TIMING WINDOW:
- In empathyLine: lead IMMEDIATELY with 1–2 specific future windows and concrete dates from routedChartReading.timingWindows (or dailyPayloadWindow.recommendedFutureSlot for best_day_week).
- In timingAnswer: give 1 concise plain-language reason from the active period and supporting Jupiter/Saturn transits (distinct from empathyLine; never restate empathyLine).`;
      break;
    case 'should_i_action': {
      const sa = routedPayload?.shouldIActionAssessment;
      methodSpecificInstruction = `METHOD = SHOULD I ACTION (SINGLE DECISION):
- In empathyLine (THE LEAD): start IMMEDIATELY with the exact verdict "${sa?.verdict ?? 'Wait'}"${sa?.waitUntilWindow ? ` (until ${sa.waitUntilWindow})` : ''} and 1 plain-language chart reason from routedChartReading.shouldIActionAssessment.timingReason.
- In timingAnswer: explain what to watch or prepare ahead of the better window (distinct from empathyLine).`;
      break;
    }
    case 'why_situation': {
      const ws = routedPayload?.whySituationAssessment;
      methodSpecificInstruction = `METHOD = WHY SITUATION (STUCK / DELAYS):
- In empathyLine (THE LEAD): explain plainly WHY things feel slow or stuck right now by naming the active period (${ws?.activePeriodLabel ?? 'current period'}) and key planet transit from routedChartReading.whySituationAssessment.
- In timingAnswer: state clearly when this pressure eases (${ws?.easesAround ?? 'next supportive stretch'}) so the member sees the light ahead without fear.`;
      break;
    }
    case 'outlook': {
      const ol = routedPayload?.outlookAssessment;
      methodSpecificInstruction = `METHOD = PERIOD OUTLOOK:
- In empathyLine (THE LEAD): give a crisp 2-sentence overview of the upcoming stretch naming the best window (${ol?.bestMonthOrWindow ?? 'stronger stretch'}) and careful window (${ol?.carefulMonthOrWindow ?? 'careful stretch'}) from routedChartReading.outlookAssessment.
- In timingAnswer: highlight the key theme for ${methodRoute.plainTopicLabel} during the active period and Jupiter/Saturn transit.`;
      break;
    }
    case 'how_to_improve':
      methodSpecificInstruction = `METHOD = HOW TO IMPROVE:
- In empathyLine (THE LEAD): name 2 specific chart-based strengths/levers from routedChartReading.howToImproveAssessment.strengthsToUse that grow ${methodRoute.plainTopicLabel}.
- In timingAnswer: name 1 friction habit to manage from routedChartReading.howToImproveAssessment.weakAreasToManage (distinct from empathyLine).`;
      break;
    case 'self_nature':
      methodSpecificInstruction = `METHOD = SELF NATURE / PERSONALITY:
- In empathyLine (THE LEAD): name 3 clear, plain-word personal traits grounded in routedChartReading.selfNatureAssessment.traits (Moon sign, birth star, rising/strongest planet).
- In timingAnswer: explain briefly how those traits show up in everyday decisions (distinct from empathyLine, zero jargon).`;
      break;
    case 'remedy':
      methodSpecificInstruction = `METHOD = REMEDY / FREE PRACTICES:
- In empathyLine (THE LEAD): share 1–2 simple, 100% FREE practical habits and a charity/kindness act from routedChartReading.remedyGuidance (routineHabit + charityAct).
- In timingAnswer: share the optional quiet reflection/mantra from routedChartReading.remedyGuidance.optionalReflection. NEVER recommend buying gemstones, paid pujas, yantras, or use fear.`;
      break;
    case 'third_party': {
      const tp = routedPayload?.thirdPartyAssessment;
      methodSpecificInstruction = tp?.isChildMarriage
        ? `METHOD = THIRD PARTY (CHILD'S MARRIAGE FROM PARENT'S CHART — ${tp.targetMemberLabel.toUpperCase()}):
- In empathyLine (THE LEAD): Answer directly in sentence 1 from the user's (parent's) chart using the 5th house of children (${tp.houseLord} in ${tp.houseLordSign}), the 7th from the 5th (11th house of your ${tp.targetMemberLabel}'s marriage, ${tp.derivedHouseSign ?? ''} ruled by ${tp.derivedHouseLord ?? ''}), and Jupiter in ${tp.jupiterSign}${tp.bestWindow ? `, noting supportive timing around ${tp.bestWindow}` : ''}. Clearly state this is read from the parent's chart!
- In timingAnswer: state clearly in plain words that this is read from your own (parent's) chart and that a fuller, more accurate timing reading needs your ${tp.targetMemberLabel}'s own birth date, time, and place.`
        : `METHOD = THIRD PARTY (${tp?.targetMemberLabel ?? tp?.relation ?? 'family member'}):
- In empathyLine (THE LEAD): start IMMEDIATELY in sentence 1 with the direct high-level answer/timing visible from the member's own ${tp?.houseMeaning ?? 'relevant family house'} (${tp?.houseLord ?? 'house ruler'} in ${tp?.houseLordSign ?? 'sign'}) and active period (NEVER start sentence 1 with a disclaimer about missing birth details!).
- In timingAnswer: add the key upcoming timing window and then state clearly in plain words that this is a high-level view from your own chart and a fuller, more accurate reading needs your ${tp?.targetMemberLabel ?? 'family member'}'s own birth date, time, and place.`;
      break;
    }
    case 'follow_up':
      methodSpecificInstruction = `METHOD = FOLLOW-UP TO PREVIOUS TURN:
- Read previousConversationTurns carefully and directly answer "${cleanedQuestion}" (whether explaining why, translating to ${langDescriptor}, or zooming into the specific angle asked).
- NEVER copy or repeat sentences from previousConversationTurns — provide fresh, specific value.`;
      break;
    case 'dosha_check': {
      const dc = routedPayload?.doshaCheckAssessment;
      const isPresent = dc?.present === 'yes' || dc?.present === 'partial';
      const leadPrefix = dc?.present === 'yes' ? 'Yes' : dc?.present === 'partial' ? 'Partial' : 'No';
      const manglikReferenceRule =
        dc?.doshaType === 'manglik'
          ? `\n- MANGLIK REFERENCE-POINT RULE (STRICT): Mars counts as Manglik ONLY in houses 1, 2, 4, 7, 8, or 12 from Lagna, Moon, or Venus. You MUST explicitly name the exact reference point from routedChartReading.doshaCheckAssessment.plainReason ("${dc.plainReason}"). If it is partial from Moon or Venus only, explicitly say "partial — counted from your Moon sign (Mars is in your Xth from Moon)" (or Venus) and NEVER cite a non-Manglik house (3rd, 5th, 6th, 9th, 10th, or 11th) as the reason for Manglik!`
          : '';
      methodSpecificInstruction = `METHOD = DOSHA CHECK (${dc?.doshaLabel ?? 'chart dosha'}):
- In empathyLine (THE LEAD): start IMMEDIATELY with a clear "${leadPrefix}" from routedChartReading.doshaCheckAssessment (${isPresent ? `${dc?.doshaLabel} shows up at ${dc?.strength} strength — ${dc?.plainReason}` : `${dc?.doshaLabel ?? 'this dosha'} is not active in your chart — ${dc?.plainReason}`}).${manglikReferenceRule}
- In timingAnswer: state clearly when this phase eases (${dc?.easesAround ?? 'steady'}) and share the 1 simple, 100% FREE practical habit (${dc?.freePractice ?? ''}).
- ABSOLUTE ZERO-FEAR RULE: NEVER use words like curse, cursed, doom, doomed, disaster, catastrophe, ruin, fatal, tragic, deadly, bad luck, dangerous, terrible, destroy, black magic, or paid puja/remedy! Keep the tone deeply reassuring and grounded.`;
      break;
    }
    case 'compatibility': {
      const comp = routedPayload?.compatibilityAssessment;
      const strongestNames = comp?.strongestAreas?.map((a) => `${a.name} (${a.score}/${a.max})`).join(', ') ?? '';
      const weakestNames = comp?.weakestAreas?.map((a) => `${a.name} (${a.score}/${a.max})`).join(', ') ?? '';
      methodSpecificInstruction = comp?.mode === 'love_vs_arranged'
        ? `METHOD = COMPATIBILITY (LOVE VS ARRANGED):
- In empathyLine (THE LEAD): directly answer whether the chart leans more toward love/self-chosen marriage, arranged/family-introduced marriage, or a blend — using routedChartReading.compatibilityAssessment.loveVsArrangedLean and plainSummary.
- In timingAnswer: add 1 warm plain-language detail about how the member naturally connects in partnerships (no jargon).`
        : comp?.needsPartnerDetails
          ? `METHOD = COMPATIBILITY (MISSING PARTNER DETAILS):
- In empathyLine (THE LEAD): answer what we CAN already see from the member's own chart (routedChartReading.compatibilityAssessment.plainSummary) AND clearly state in plain words that a full 36-point Kundli Milan needs the partner's birth date, time (if known), and birth city.
- In timingAnswer: explain briefly what the partner's birth details unlock (emotional, day-to-day, and long-term match across 36 points).`
          : `METHOD = COMPATIBILITY (36-GUNA MATCH):
- In empathyLine (THE LEAD): lead directly with the exact score "${comp?.totalScore ?? ''}/36" and name the 3 strongest areas (${strongestNames}).
- In timingAnswer: calmly name the 3 areas to handle thoughtfully (${weakestNames}) with zero fear or fatalism.`;
      break;
    }
    case 'muhurat': {
      const muh = routedPayload?.muhuratAssessment;
      const datesSummary = muh?.options?.map((o) => `${o.displayDate} (avoid Rahu Kaal ${o.rahuKaalToAvoid})`).join('; ') ?? '';
      methodSpecificInstruction = muh?.eventType === 'surgery'
        ? `METHOD = MUHURAT (SURGERY — DOCTOR FIRST):
- In empathyLine (THE LEAD): ALWAYS say FIRST that your doctor's recommended medical date comes first — never delay or move surgery against medical advice.
- In timingAnswer: ONLY if your doctor offers flexible dates in the next 60 days, share these 2–3 calmer calendar options from routedChartReading.muhuratAssessment.options: ${datesSummary}.`
        : `METHOD = MUHURAT (${muh?.eventLabel ?? 'auspicious timing'}):
- In empathyLine (THE LEAD): name 2–3 specific upcoming dates in the next 60 days directly from routedChartReading.muhuratAssessment.options (${datesSummary}).
- In timingAnswer: give 1 plain-language note citing the favorable lunar day/star and reminder to start outside the listed Rahu Kaal window.`;
      break;
    }
    case 'full_reading':
      methodSpecificInstruction = `METHOD = FULL KUNDLI OVERVIEW (5-AREA READING):
- In empathyLine (THE LEAD): give a crisp, warm 2-sentence overview of the member's chart covering core nature and current life phase from routedChartReading.fullReadingAssessment.
- In timingAnswer: highlight the standout theme across career, relationships, and money right now (the 5 interactive deep-dive cards render automatically below).`;
      break;
    case 'just_talk': {
      const jt = routedPayload?.justTalkAssessment;
      methodSpecificInstruction = `METHOD = JUST WANT TO TALK (WARM SUPPORTIVE LISTENING):
- In empathyLine (THE LEAD): reply with genuine warmth, calm presence, and zero preachiness — acknowledge how heavy it feels right now.
- In timingAnswer: offer 1 grounded strength from their chart (${jt?.chartStrength ?? 'quiet resilience'}) and gently invite them to share whatever feels most on their mind (career, relationships, or simply venting).`;
      break;
    }
    case 'career_security': {
      const cs = routedPayload?.careerSecurityAssessment;
      methodSpecificInstruction = `METHOD = CAREER SECURITY / LAYOFF / AI IMPACT:
- In empathyLine (THE LEAD): start IMMEDIATELY with the exact stability verdict "${cs?.verdict ?? 'Watchful'}" and 1 plain-language reason grounded in routedChartReading.careerSecurityAssessment.plainReason (6th & 10th houses + active period).
- In timingAnswer: state the key timing window (${cs?.timingWindow ?? ''}) cleanly without fear or guarantees.`;
      break;
    }
    case 'baby_name': {
      const bn = routedPayload?.babyNameAssessment;
      methodSpecificInstruction = bn?.needsChildDetails
        ? `METHOD = BABY NAMING (NEEDS CHILD BIRTH DETAILS):
- In empathyLine (THE LEAD): explain warmly and directly that traditional naming syllables come from the baby's birth star (Nakshatra), so please share the baby's birth date, birth time, and birth city.
- In timingAnswer: briefly explain that once shared, we will give the exact starting syllables from the baby's chart.`
        : `METHOD = BABY NAMING (SYLLABLES COMPUTED):
- In empathyLine (THE LEAD): give the exact baby birth star (${bn?.childNakshatra ?? ''}, quarter ${bn?.childPada ?? ''}) and starting syllables (${bn?.allNakshatraSyllables?.join(', ') ?? ''}) right in sentence 1.
- In timingAnswer: add 1 warm plain-language note about how families traditionally use these starting sounds.`;
      break;
    }
    case 'lucky_items': {
      const li = routedPayload?.luckyItemsAssessment;
      const askedGem = li ? li.focus === 'gemstone' || li.focus === 'all' : false;
      methodSpecificInstruction = `METHOD = LUCKY NUMBER / COLOUR / GEMSTONE:
- In empathyLine (THE LEAD): directly answer what was asked using routedChartReading.luckyItemsAssessment (lucky number ${li?.luckyNumber ?? ''}, supportive colour ${li?.luckyColour ?? ''}${askedGem && li?.gemstoneName ? `, supporting stone ${li.gemstoneName} for ${li.gemstonePlanet}` : ''}).
- In timingAnswer: ${askedGem ? 'explicitly include "consult a qualified astrologer before wearing any gemstone" and NEVER mention any store, price, website, or shop link!' : 'give 1 brief plain-language chart note why this colour/number fits your chart (zero shop links or commercial pitches).'}`;
      break;
    }
    default:
      methodSpecificInstruction = `METHOD = ${methodRoute.method.toUpperCase()}:
- In empathyLine: answer "${cleanedQuestion}" directly in the very first sentence.
- In timingAnswer: give 1 distinct supporting chart insight (NEVER repeat or rephrase empathyLine).`;
      break;
  }

  if (routedPayload?.locationDirectionAssessment && methodRoute.method === 'direction') {
    const loc = routedPayload.locationDirectionAssessment;
    const locSummary = loc.recommendedEnvironments.map((e) => `${e.examples} (${e.regionOrCityType})`).join('; ');
    methodSpecificInstruction += `\n- LOCATION / DIRECTION SIGNAL: If the user asks which direction, city, or country fits best, directly name the chart-favoured regions/cities (${locSummary}) from routedChartReading.locationDirectionAssessment.`;
  }

  const promptStatusLabels =
    effectiveReplyLanguage === 'hi'
      ? {good: 'अच्छा समय', prepare: 'तैयारी', careful: 'संभलकर'}
      : effectiveReplyLanguage === 'hinglish'
        ? {good: 'Achha samay', prepare: 'Taiyaari', careful: 'Sambhal kar'}
        : {good: 'Supportive', prepare: 'Prepare', careful: 'Careful'};

  const todayHomeLocalizedLabel =
    todayHomeCell?.status === 'good'
      ? promptStatusLabels.good
      : todayHomeCell?.status === 'careful'
        ? promptStatusLabels.careful
        : promptStatusLabels.prepare;

  const canonicalWindowListStr = canonicalV3Timeline?.items.map((w) => `${w.dateRange} (${w.status})`).join(', ') ?? '';
  const canonicalBestStr = canonicalV3Timeline?.bestWindow || twelveMonthTiming.goodWindows[0]?.dateRange || '';

  const horizonTimingRule =
    questionHorizon === 'this_week' || isDayLevelQuestion
      ? `HORIZON = DAY/WEEK (STRICT): The user asked for a specific day/slot. Recommend ONLY specific upcoming days from homeTimingTruth.thisWeekDays / homeTimingTruth.bestDayThisWeek (${thisWeekBestHomeCell ? `${thisWeekBestHomeCell.weekdayShort} ${thisWeekBestHomeCell.dateShort} · ${thisWeekBestHomeCell.bestSlot}` : bestDayThisWeek.fullDisplaySlot}). NEVER cite distant years like 2027 or 2028 as the answer window.`
      : `ONE SINGLE TIMING TRUTH (STRICT LONG-FORM RULE): Use ONLY month/phase windows from canonicalTimingWindows [${canonicalWindowListStr}]. Your single clearest/strongest window MUST be "${canonicalBestStr}". NEVER invent or cite a window outside canonicalTimingWindows. NEVER pinpoint specific calendar days (NO "today, December 18", NO "tomorrow, December 19", NO "19 Dec") — give month/phase windows only. NEVER say "before <window>" for a window already running as of ${todayIst}.`;

  const chartReadingFieldInstruction = timeUnknown
    ? `   - chartReading: Section 2 (${effectiveReplyLanguage === 'en' ? 'What your chart says' : 'Aapki kundli kya keh rahi hai'}, 55–80 words) explaining current life period, Moon sign (Rashi), Nakshatra, planetary signs, and transits to Moon in plain words for THIS question (ZERO houses, ZERO house numbers, ZERO Lagna; include one calm line suggesting adding birth time for house-level detail).`
    : `   - chartReading: Section 2 (${effectiveReplyLanguage === 'en' ? 'What your chart says' : 'Aapki kundli kya keh rahi hai'}, 55–80 words) explaining current life period, relevant house(s) & planets, and transits in plain words for THIS question.`;

  const jargonRule4 = timeUnknown
    ? '4. ZERO SYSTEM JARGON & ZERO HOUSES: NEVER write "KP", "Krishnamurti", "sub lord", "sub-lord", "sub-sub", "cuspal", "cusp", "Placidus", "Parashari", "Vedic", "Dashamsha", "Navamsha", "Chaturthamsha", "Saptamsha", "Chaturvimshamsha", "D4", "D7", "D9", "D10", "D24", "Amatyakaraka", "Atmakaraka", "significator", "bhukti", "antara", "mahadasha", "antardasha", or "pratyantardasha". Because birth time is unknown, NEVER mention any house number, bhav, or Lagna.'
    : '4. ZERO SYSTEM JARGON in user-visible text: NEVER write "KP", "Krishnamurti", "sub lord", "sub-lord", "sub-sub", "cuspal", "cusp", "Placidus", "Parashari", "Vedic", "Dashamsha", "Navamsha", "Chaturthamsha", "Saptamsha", "Chaturvimshamsha", "D4", "D7", "D9", "D10", "D24", "Amatyakaraka", "Atmakaraka", "significator", "bhukti", "antara", "mahadasha", "antardasha", or "pratyantardasha". Whenever you mention a house number, ALWAYS pair it with a plain-word explanation (e.g., "your 6th house of structured service", "your 7th house of business and partnerships", "your 10th house of career").';

  const baseAstroPrompt = [
    `Write a rich, grounded astrological answer (250–450 words total across all sections) to THIS exact member question in ${langDescriptor} using ONLY routedChartReading, engineComputedIntentFacts, deterministicTiming, homeTimingTruth, and chartFacts below:`,
    JSON.stringify(astroPromptContext),
    `Instructions:
1. ${methodSpecificInstruction}
   ${horizonTimingRule}
2. Return ONLY valid JSON with:
   - empathyLine: Section 1 (${effectiveReplyLanguage === 'en' ? 'Direct answer' : 'Seedha jawaab'}) — its OWN complete, standalone 1–2 sentence verdict in ${langDescriptor} (14–32 words total, complete grammar, clean ending punctuation — NEVER cut mid-sentence, NEVER end on a dangling connector like "aur"/"and"/"or"/"ki"/"ke"). Move deeper explanation into chartReading and whyTiming.
   - timingAnswer: distinct supporting timing sentence (NEVER restate empathyLine; NEVER print "~" before dates; always use plain month names like "Feb 2027").
   - basedOnLine: one concise plain-language basis line ("Based on ...").
${chartReadingFieldInstruction}
   - whyTiming: Section 3 (${effectiveReplyLanguage === 'en' ? 'Why this timing' : 'Samay kyun'}, 50–70 words) explaining what starts/ends on which dates and why each window is ${promptStatusLabels.good}, ${promptStatusLabels.prepare}, or ${promptStatusLabels.careful} specifically for THIS person's chart (NEVER use generic templated text or "Steady"; NEVER use "~" before dates${effectiveReplyLanguage === 'en' ? '; NEVER use Hinglish phrases like Achha samay, Taiyaari, or Sambhal kar' : ''}).
   - whatItMeansForYou: Section 4 (${effectiveReplyLanguage === 'en' ? 'What it means for you' : 'Aapke liye iska matlab'}, 50–70 words) applied directly to the user's situation, naming pros, risks, and trade-offs.
   - watchOutFor: Section 6 (${effectiveReplyLanguage === 'en' ? 'What to watch out for' : 'Dhyan rakhein'}, 30–45 words) — what to avoid and when.
   - factIds: exact factIds cited from chartFacts.
3. Keep empathyLine + timingAnswer + basedOnLine crisp (<= ${astroWordLimit} words), keep each field concise and well-formed, and NEVER repeat phrases or whitespace.
${jargonRule4}
5. ZERO HALLUCINATED PLACEMENTS & ZERO OUTSIDE STATISTICS: NEVER mention any planet-in-sign, planet-in-house, zodiac sign, or house lord that is not explicitly present in routedChartReading or chartFacts. NEVER invent offers, recruiters, bosses, managers, salaries, or deadlines not present in the member's question, userOpenLoops, personalContext, or intakeAnswers. NEVER include external statistics, percentages, multipliers ("4x more likely"), studies, or citations (LinkedIn, Harvard, MIT, Gallup, McKinsey, Forbes, etc.).
${unknownTimeInstruction}
7. Always name zodiac signs plainly (for example, "Cancer (Kark)", "Aries (Mesh)", "Libra (Tula)") — NEVER refer to a zodiac sign by ordinal number like "the 4th sign of the zodiac".
8. For direct factual questions (birth_facts, sade_sati, manglik, gemstone, today_lucky), answer ONLY what was asked — NEVER append unrelated timing windows or mention an unrelated focus area.
9. For intent=best_day_week or questionHorizon=this_week, recommend the EXACT strictly future day and hour from homeTimingTruth.bestDayThisWeek / nextValidFutureSlot (never claim the chart cannot pinpoint a day and never cite 2028).
10. If multiPartHealthDisclaimer is present, explicitly state that we do not predict illness/health outcomes AND ALSO answer the remaining non-health part(s) of the question clearly.
11. If ascendantBoundarySensitive is true, mention that birth time is near a sign boundary and soften rising-sign-dependent claims.
12. Reply strictly in ${langDescriptor} — never mix English headings or sentences into a Hindi reply, and never return pure-English follow-up questions when replyLanguage is hinglish.
13. STRICT FUTURE-ONLY IST RULE: Current time is ${currentTimeIst} (today is ${todayIst}). Every day or hour recommendation MUST be strictly in the FUTURE in IST — NEVER recommend a day or hour today that has already passed, and NEVER say "before <window>" for a window already running today. "This week" means from now until the end of the coming Sunday (${thisWeekRange.endDateIst}).
14. NEVER use placeholder brackets like [Client Name] or [Date], NEVER print "~" before dates, NEVER invent arbitrary deadlines like "15 December", and NEVER predict health, death, pregnancy, or child gender.${canonicalDashaRule ? `\n15. ${canonicalDashaRule}` : ''}`,
  ].join('\n\n');

  const topDirectionIndustries =
    routedPayload?.industrySignificationHints?.candidateIndustries
      ?.slice(0, 3)
      .map((c) => ({industry: c.industry, roles: c.roles.slice(0, 2)})) ?? [];

  // Cost-optimised compact practical prompt (compact facts + question only, no external evidence/stats)
  const practicalPromptContext = {
    dateIst: todayIst,
    currentTimeIst,
    replyLanguage: effectiveReplyLanguage,
    question: cleanedQuestion,
    questionHorizon,
    questionBankIntent: intent14.intent,
    lifeArea: intent14.area,
    readingMethod: methodRoute.method,
    areaName: twelveMonthTiming.areaName,
    ...(isMemberTarget ? {forFamilyMemberName: forProfileTarget.profileName} : {}),
    ...(topDirectionIndustries.length > 0 ? {topSuggestedIndustries: topDirectionIndustries} : {}),
    ...(routedPayload?.choiceBetweenAssessment
      ? {
          chosenOption: routedPayload.choiceBetweenAssessment.chosenOption,
          otherOption: routedPayload.choiceBetweenAssessment.otherOption,
        }
      : {}),
    ...(routedPayload?.shouldIActionAssessment
      ? {
          actionVerdict: routedPayload.shouldIActionAssessment.verdict,
          waitUntilWindow: routedPayload.shouldIActionAssessment.waitUntilWindow,
        }
      : {}),
    ...(previousPracticalStep ? {previousPracticalStepToAvoidRepeating: previousPracticalStep} : {}),
    readOnlyTimingSummary: {
      todayStatus: todayHomeCell?.statusLabel ?? null,
      bestGoodWindows: canonicalBestStr
        ? [canonicalBestStr]
        : twelveMonthTiming.goodWindows.slice(0, 1).map((w) => w.dateRange),
      carefulWindows: twelveMonthTiming.carefulWindows.slice(0, 1).map((w) => w.dateRange),
      ...(isDayLevelQuestion
        ? {
            nextValidFutureSlot:
              questionHorizon === 'this_week' && thisWeekBestHomeCell
                ? `${thisWeekBestHomeCell.weekdayShort} ${thisWeekBestHomeCell.dateShort} · ${thisWeekBestHomeCell.bestSlot}`
                : bestDayThisWeek.fullDisplaySlot,
          }
        : {}),
    },
    ...(effectiveNote ? {userNote: effectiveNote.slice(0, 120)} : {}),
  };

  const namedIndustryList = topDirectionIndustries.map((c) => c.industry).join(', ');
  const practicalMethodRule =
    methodRoute.method === 'direction' && isCareerOrBizDir
      ? `For career_direction: ACT DIRECTLY on the named industries (${namedIndustryList || 'the top suggested industries'}). Give ONE concrete, low-friction test this week inside one of those named industries (e.g., review 5 live job descriptions in ${topDirectionIndustries[0]?.industry ?? 'the top industry'} or message 2 practitioners in ${topDirectionIndustries[0]?.industry ?? 'that industry'}). NEVER hand the question back to the user — NEVER tell them to shortlist, pick, choose, identify, or brainstorm industries/sectors/fields themselves!`
      : methodRoute.method === 'choice_between'
        ? `For choice_between: ACT DIRECTLY on the chosen option ("${routedPayload?.choiceBetweenAssessment?.chosenOption ?? 'the preferred option'}"). NEVER tell the user to "decide which one you want" or "choose between the two options". Give ONE concrete validation or next move this week.`
        : methodRoute.method === 'should_i_action'
          ? `For should_i_action (verdict=${routedPayload?.shouldIActionAssessment?.verdict ?? 'Wait'}): ACT DIRECTLY on the verdict (if Wait, tell them what to prepare ahead of the better window; if Go, give one crisp first action; if Avoid, name one protective boundary). NEVER hand the decision back.`
          : methodRoute.method === 'when_timing'
            ? `For when_timing (area=${intent14.area}): Give ONE concrete preparation action directly tied to THIS exact question topic (e.g. for debt/karz: list balances by interest rate and automate extra repayment on the highest-rate loan; for job applications: tailor resume and ask 2 contacts for warm referrals; for flat/property: verify RERA/title and EMI budget; for exam: take a timed mock and review errors). NEVER write a generic "note talking points ahead of Wednesday" line.`
            : methodRoute.method === 'dosha_check'
              ? `For dosha_check: Give ONE simple, 100% FREE practical habit (zero fear, zero paid puja/remedy/gemstone purchase).`
              : methodRoute.method === 'muhurat' && routedPayload?.muhuratAssessment?.eventType === 'surgery'
                ? `For surgery muhurat: ALWAYS reinforce following the doctor's recommended date first before checking calendar dates.`
                : methodRoute.method === 'career_security'
                  ? `For career_security: Give ONE protective career step this week (e.g., upskilling, documenting measurable impact, or warming two industry contacts).`
                  : methodRoute.method === 'lucky_items' &&
                      (routedPayload?.luckyItemsAssessment?.focus === 'gemstone' ||
                        routedPayload?.luckyItemsAssessment?.focus === 'all')
                    ? `For gemstone question: ALWAYS say to consult a qualified astrologer before wearing any stone, and NEVER link or refer to any shop/store.`
                    : 'Give ONE calm, concrete, non-astro next step directly tied to the member’s question or open loop. NEVER repeat previousPracticalStepToAvoidRepeating.';

  const basePracticalPrompt = [
    `Write ONLY the ONE practical next step (or concise if-then move) for THIS exact member question STRICTLY in ${langDescriptor}:`,
    JSON.stringify(practicalPromptContext),
    `Instructions:
1. Return ONLY valid JSON: { "practicalStep": "...", "evidenceId": null }.
2. ${practicalMethodRule}
3. Keep practicalStep to ONE clear, complete sentence strictly <= ${MAX_ASK_PRACTICAL_WORDS} words ending in proper punctuation.
4. LANGUAGE PURITY (STRICT): Write practicalStep strictly in ${langDescriptor}. ${effectiveReplyLanguage === 'hinglish' ? 'MUST be natural Roman-script Hinglish (e.g. "Is hafte apni top 3 priorities likh lein aur..."), NEVER pure English!' : effectiveReplyLanguage === 'hi' ? 'MUST be pure Devanagari Hindi, NEVER English.' : 'MUST be natural English, NEVER Hinglish or Hindi.'}
5. ZERO OUTSIDE STATISTICS OR CITATIONS: Always set "evidenceId": null. NEVER include any study, survey, percentage, multiplier ("4x more likely"), LinkedIn/Harvard/MIT/Gallup/McKinsey citation, or "based on X people/users" claim.
6. NEVER write or change astrological facts, zodiac signs, planets, system jargon, or timing dates outside readOnlyTimingSummary, and NEVER use the word "will". ${!isDayLevelQuestion ? 'NEVER pinpoint a specific calendar day like "19 Dec" or "December 18" — use month/phase windows only.' : ''}
7. NEVER include placeholder brackets like [Name]/[Date], NEVER add arbitrary deadlines like "15 December", and NEVER say "before <window>" for a window already running as of ${todayIst}. Keep the tone calm.
8. NEVER invent offers, recruiters, bosses, managers, salaries, or deadlines not present in the member's question, userOpenLoops, personalContext, or intakeAnswers.
9. NEVER suggest a time of day today that has already passed relative to currentTimeIst (${currentTimeIst}).`,
  ].join('\n\n');

  const wrappedLegacyGeminiCaller: JsonModelCaller | undefined = hooks?.geminiAstroCaller
    ? hooks.geminiAstroCaller
    : hooks?.geminiCaller
      ? async (_sys, usr) => {
          const res = await hooks.geminiCaller!(usr);
          return {parsed: res.payload, model: res.model};
        }
      : undefined;

  const practicalPrimaryCaller: JsonModelCaller | undefined =
    hooks?.claudePracticalCaller ?? hooks?.claudeCaller;

  const recordFailuresToUsage = async (failures: ProviderAttemptFailure[]) => {
    for (const f of failures) {
      await recordAiUsage({
        provider: f.provider,
        model: f.model,
        feature: 'ask',
        inputTokens: 0,
        outputTokens: 0,
        uid: input.uid,
        attemptedClaude: f.provider === 'claude',
        isError: true,
        errorMessage: f.errorMessage,
        errorStatus: f.status,
        alertLine: f.alertLine,
        unavailable: f.unavailable,
        now,
      });
    }
  };

  const questionModelCalls: Array<{model: string; inputTokens: number; outputTokens: number}> =
    intentClassifierCall ? [intentClassifierCall] : [];

  // Pure-TS Vedic + KP Rules Engine evaluation (zero AI latency; shadow mode by default)
  const rulesArea = mapAskContextToRuleArea({
    lifeArea: intent14.area,
    pillar: resolvedPillar,
    topic: intentResolution.topic,
    question: cleanedQuestion,
  });
  const [rulesEvaluation, areaGateState] = await Promise.all([
    Promise.resolve(chart ? evaluateRulesForChart(chart, rulesArea) : null),
    getAreaGateState(rulesArea),
  ]);
  const effectiveRulesMode = rulesEvaluation
    ? resolveEffectiveRulesMode({
        gateState: areaGateState,
        evaluation: rulesEvaluation,
      })
    : 'shadow';
  if (rulesEvaluation) {
    console.info(
      `[rules][${effectiveRulesMode}] area=${rulesArea} matched=${rulesEvaluation.activeMatchCount} coverageOk=${rulesEvaluation.coverageOk} dir=${rulesEvaluation.direction} score=${rulesEvaluation.score} ms=${rulesEvaluation.durationMs} top=[${rulesEvaluation.matchedRuleIds.slice(0, 5).join(',')}]`
    );
    void recordShadowAskMetric({
      area: rulesArea,
      matchedCount: rulesEvaluation.activeMatchCount,
      coverageOk: rulesEvaluation.coverageOk,
      matchedRuleIds: rulesEvaluation.matchedRuleIds,
    }).catch(() => {});
  }

  // A1: One resolved {intent, area, bucket, topicPhrase, forProfileId, profileName, isMemberTarget, relation}
  // object per Ask, passed into prompts, v3 builder, and validators so topic/pronoun leakage is impossible.
  const resolvedTopic = resolveAskTopic({
    question: cleanedQuestion,
    intent: intentResolution.intent,
    area: rulesArea,
    forProfileId: forProfileTarget.profileId,
    profileName: forProfileTarget.profileName,
    isMemberTarget,
    relation: targetRelation,
  });

  const topicLockBlock = `\n\nRESOLVED TOPIC & SUBJECT LOCK (STRICT):\n- Topic bucket: ${resolvedTopic.bucket} ("${resolvedTopic.topicPhrase}"). Stay 100% on this topic — NEVER drift into unrelated career, property, legal-negotiation, or marriage copy.\n- Subject: ${
    isMemberTarget
      ? `${forProfileTarget.profileName} (${targetRelation ?? 'family member'}). Their chart IS on file — refer to "${forProfileTarget.profileName}'s chart", NEVER say "your chart" and NEVER say birth details are missing unless birth time is unknown (then note only that birth time is unknown so houses are omitted).`
      : 'Self (account owner).'
  }\n- Personal facts rule: NEVER invent job offers, years of experience, recruiter emails, salary numbers, relationship status, children, or medical conditions that are not explicitly present in the user's words or saved context.`;

  const astroPromptEffective = `${
    effectiveRulesMode === 'hybrid' && rulesEvaluation
      ? `${baseAstroPrompt}${buildHybridRulesPromptBlock(rulesEvaluation, effectiveReplyLanguage)}`
      : baseAstroPrompt
  }${topicLockBlock}`;

  // Run GEMINI (astro, streaming with 15s first-chunk fallback to Gemini Fast) and GEMINI FAST (practical) IN PARALLEL
  let recordedFirstChunkMetric = false;
  let capturedFirstChunkMs: number | null = null;
  const runAstroTask = async (): Promise<{
    astro: ValidatedAstroAskPart | null;
    model: string | null;
    lastError: string;
    lastModelAttempted: string;
    attempts: number;
    fallbackUsed: boolean;
    firstAttemptRejectReason: string | null;
    firstChunkMs: number | null;
  }> => {
    let lastReason: string | null = null;
    let firstAttemptRejectReason: string | null = null;
    let lastError = 'Gemini astro generation returned no valid answer.';
    let lastModelAttempted = getGeminiModel();
    let fallbackUsed = false;

    for (let attempt = 0; attempt < 2; attempt++) {
      const prompt =
        attempt === 0
          ? astroPromptEffective
          : `${astroPromptEffective}\n\nIMPORTANT RETRY: Previous draft failed validation (${lastReason || 'invalid format'}). Fix this exact issue directly in empathyLine, match the required output language (${effectiveReplyLanguage}) strictly, cite ONLY exact factIds from chartFacts, end every sentence cleanly, keep total words <= ${astroWordLimit}, use ZERO system jargon (no KP/sub-lord/cuspal/Placidus/D10/Amatyakaraka), NEVER use the word "will", NEVER invent unmentioned placements or entities, and DO NOT repeat any prior answer.`;

      let lastEmittedFingerprint = '';
      const run = await runGeminiAstroJson({
        systemPrompt: astroSystemPrompt,
        userPrompt: prompt,
        maxOutputTokens: 2600,
        geminiSchema: GEMINI_ASK_ASTRO_SCHEMA,
        geminiCaller:
          attempt > 0 && hooks?.geminiFastCaller
            ? hooks.geminiFastCaller
            : wrappedLegacyGeminiCaller,
        geminiFastCaller: hooks?.geminiFastCaller,
        preferFastOnly: attempt > 0 && (!wrappedLegacyGeminiCaller || Boolean(hooks?.geminiFastCaller)),
        stream: Boolean(hooks?.onStreamChunk) || !wrappedLegacyGeminiCaller,
        firstChunkTimeoutMs: hooks?.firstChunkTimeoutMs ?? GEMINI_FIRST_CHUNK_TIMEOUT_MS,
        onChunk: hooks?.onStreamChunk
          ? ({fullText, model, isFirstChunk, firstChunkMs}) => {
              if (isFirstChunk && !recordedFirstChunkMetric) {
                recordedFirstChunkMetric = true;
                capturedFirstChunkMs =
                  typeof firstChunkMs === 'number' ? firstChunkMs : Date.now() - askStartedAt;
                recordLatency('ask_first_chunk', capturedFirstChunkMs);
              }
              const sections = extractPartialAskSectionsFromJsonStream(fullText);
              const fp = JSON.stringify(sections);
              if (fp !== '{}' && fp !== lastEmittedFingerprint) {
                lastEmittedFingerprint = fp;
                hooks.onStreamChunk?.({
                  sections,
                  model,
                  ...(typeof firstChunkMs === 'number' ? {firstChunkMs} : {}),
                });
              }
            }
          : ({isFirstChunk, firstChunkMs}) => {
              if (isFirstChunk && !recordedFirstChunkMetric) {
                recordedFirstChunkMetric = true;
                capturedFirstChunkMs =
                  typeof firstChunkMs === 'number' ? firstChunkMs : Date.now() - askStartedAt;
                recordLatency('ask_first_chunk', capturedFirstChunkMs);
              }
            },
      });

      if (run.failures.length > 0) {
        fallbackUsed = true;
        await recordFailuresToUsage(run.failures);
      }

      if (!run.parsed || run.provider !== 'gemini') {
        lastError = run.lastError || run.warning || lastError;
        lastModelAttempted =
          run.failures[run.failures.length - 1]?.model || getGeminiModel();
        if (attempt === 0 && !wrappedLegacyGeminiCaller && !hooks?.geminiFastCaller) {
          // Retry once on Flash-Lite before falling back
          lastReason = `primary model failed (${lastError.slice(0, 80)})`;
          firstAttemptRejectReason = lastReason;
          continue;
        }
        break;
      }

      const modelUsed = run.model || getGeminiModel();
      if (attempt > 0 || (modelUsed !== getGeminiModel() && modelUsed === getGeminiFastModel())) {
        fallbackUsed = true;
      }
      lastModelAttempted = modelUsed;
      questionModelCalls.push({
        model: modelUsed,
        inputTokens: run.inputTokens,
        outputTokens: run.outputTokens,
      });
      const validation = validateAskAstroPayload(run.parsed as RawAskAnswerPayload, chartFacts, {
        userContextText,
        now,
        route: methodRoute,
        routedPayload,
        repeatInfo,
        previousAnswerText,
        attempt,
        timeUnknown,
      });
      const serialized = JSON.stringify(run.parsed);
      await recordAiUsage({
        provider: 'gemini',
        model: modelUsed,
        feature: 'ask',
        inputTokens: run.inputTokens,
        outputTokens: run.outputTokens,
        uid: input.uid,
        attemptedClaude: false,
        safetyFlagsCount: validation.reason?.includes('safety violation') ? 1 : 0,
        genericBlocksCount: validation.reason?.includes('banned generic') ? 1 : 0,
        placeholderHit: detectPlaceholderArtifacts(serialized),
        now,
      });

      if (validation.valid && validation.astro) {
        // Strict per-field language check: retry once, then translate ONLY failed fields; log category-only
        const fieldCheck = validateJsonFieldsLanguage(
          {
            empathyLine: validation.astro.empathyLine,
            timingAnswer: validation.astro.timingAnswer,
            basedOnLine: validation.astro.basedOnLine,
          },
          effectiveReplyLanguage
        );
        if (!fieldCheck.valid) {
          lastReason = `language drift (${fieldCheck.failedPaths.join(', ') || 'wrong language'})`;
          if (attempt === 0) {
            firstAttemptRejectReason = lastReason;
            logLanguageValidationFailure('ask_astro', effectiveReplyLanguage, 'initial');
            continue;
          }
          logLanguageValidationFailure('ask_astro', effectiveReplyLanguage, 'retry');
          const translated = await translateFailedFieldsWithGemini(
            fieldCheck.failedFields,
            effectiveReplyLanguage
          );
          if (translated) {
            const patchedAstro = {
              ...validation.astro,
              ...(translated.empathyLine ? {empathyLine: translated.empathyLine} : {}),
              ...(translated.timingAnswer ? {timingAnswer: translated.timingAnswer} : {}),
              ...(translated.basedOnLine ? {basedOnLine: translated.basedOnLine} : {}),
            };
            const recheck = validateJsonFieldsLanguage(
              {
                empathyLine: patchedAstro.empathyLine,
                timingAnswer: patchedAstro.timingAnswer,
                basedOnLine: patchedAstro.basedOnLine,
              },
              effectiveReplyLanguage
            );
            if (recheck.valid) {
              return {
                astro: patchedAstro,
                model: modelUsed,
                lastError: '',
                lastModelAttempted: modelUsed,
                attempts: attempt + 1,
                fallbackUsed: true,
                firstAttemptRejectReason,
                firstChunkMs: capturedFirstChunkMs,
              };
            }
            logLanguageValidationFailure('ask_astro', effectiveReplyLanguage, 'translate');
          }
          lastError = `Language drift persisted after retry: ${fieldCheck.failedPaths.join(', ')}`;
          break;
        }
        return {
          astro: validation.astro,
          model: modelUsed,
          lastError: '',
          lastModelAttempted: modelUsed,
          attempts: attempt + 1,
          fallbackUsed,
          firstAttemptRejectReason,
          firstChunkMs: capturedFirstChunkMs,
        };
      }

      lastReason = validation.reason || 'validation failed';
      if (attempt === 0) {
        firstAttemptRejectReason = lastReason;
      }
      lastError = `Astro validation rejected Gemini output (attempt ${attempt + 1}): ${lastReason}`;
      console.warn(
        `[ask] Gemini astro attempt ${attempt + 1} rejected (uid=${input.uid}, dateIst=${todayIst}, model=${modelUsed}, intent=${intentResolution.intent}, method=${methodRoute.method}): ${lastReason}`
      );
    }

    return {
      astro: null,
      model: null,
      lastError,
      lastModelAttempted,
      attempts: 2,
      fallbackUsed,
      firstAttemptRejectReason,
      firstChunkMs: capturedFirstChunkMs,
    };
  };

  const runPracticalTask = async (): Promise<{
    practicalStep: string | null;
    evidenceId: string | null;
    wordCount: number;
    model: string | null;
    failed: boolean;
  }> => {
    let lastReason: string | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const prompt =
        attempt === 0
          ? basePracticalPrompt
          : `${basePracticalPrompt}\n\nIMPORTANT RETRY: Previous draft failed validation (${lastReason || 'invalid format'}). Return ONLY { "practicalStep": "...", "evidenceId": "<valid id or null>" } as ONE complete sentence <= ${MAX_ASK_PRACTICAL_WORDS} words with zero clichés, zero jargon, zero invented statistics, and zero invented entities.`;

      // GEMINI-ONLY (owner decision): practical step runs on GEMINI_FAST_MODEL (sub-2s)
      const run = await runClaudePracticalJson({
        systemPrompt: practicalSystemPrompt,
        userPrompt: prompt,
        maxTokens: 240,
        preferFastOnly: true,
        claudeCaller: practicalPrimaryCaller,
        claudeFastCaller: hooks?.claudeFastCaller,
      });

      if (run.failures.length > 0) {
        await recordFailuresToUsage(run.failures);
      }

      if (!run.parsed || run.provider === 'none') {
        console.warn(
          `[ask] Gemini practical generation unavailable (uid=${input.uid}, dateIst=${todayIst}, method=${methodRoute.method}): ${run.lastError || run.warning || 'empty response'} — falling back to calm template practical step.`
        );
        return {practicalStep: null, evidenceId: null, wordCount: 0, model: null, failed: true};
      }

      const modelUsed = run.model || getGeminiFastModel();
      questionModelCalls.push({
        model: modelUsed,
        inputTokens: run.inputTokens,
        outputTokens: run.outputTokens,
      });
      const validation = validateAskPracticalPayload(run.parsed, chartFacts, {
        userContextText,
        now,
        route: methodRoute,
        previousPracticalStep,
      });
      const serialized = JSON.stringify(run.parsed);
      await recordAiUsage({
        provider: 'gemini',
        model: modelUsed,
        feature: 'ask',
        inputTokens: run.inputTokens,
        outputTokens: run.outputTokens,
        uid: input.uid,
        attemptedClaude: false,
        safetyFlagsCount: validation.reason?.includes('safety violation') ? 1 : 0,
        genericBlocksCount: validation.reason?.includes('banned generic') ? 1 : 0,
        placeholderHit: detectPlaceholderArtifacts(serialized),
        now,
      });

      if (validation.valid && validation.practicalStep) {
        const langCheck = validateModelOutputLanguage(
          validation.practicalStep,
          effectiveReplyLanguage
        );
        if (langCheck.valid) {
          return {
            practicalStep: validation.practicalStep,
            evidenceId: validation.evidenceId ?? null,
            wordCount: validation.wordCount ?? countWords(validation.practicalStep),
            model: modelUsed,
            failed: false,
          };
        }
        logLanguageValidationFailure(
          'ask_practical',
          effectiveReplyLanguage,
          attempt === 0 ? 'initial' : 'retry'
        );
        if (attempt === 1) {
          const translated = await translateFailedFieldsWithGemini(
            {practicalStep: validation.practicalStep},
            effectiveReplyLanguage
          );
          if (
            translated?.practicalStep &&
            validateModelOutputLanguage(translated.practicalStep, effectiveReplyLanguage).valid
          ) {
            return {
              practicalStep: translated.practicalStep,
              evidenceId: validation.evidenceId ?? null,
              wordCount: countWords(translated.practicalStep),
              model: modelUsed,
              failed: false,
            };
          }
          logLanguageValidationFailure('ask_practical', effectiveReplyLanguage, 'translate');
        }
        lastReason = `language purity mismatch: ${langCheck.reason}`;
      } else {
        lastReason = validation.reason || 'validation failed';
      }
      console.warn(
        `[ask] Gemini practical attempt ${attempt + 1} rejected (uid=${input.uid}, model=${modelUsed}): ${lastReason}`
      );
    }

    return {practicalStep: null, evidenceId: null, wordCount: 0, model: null, failed: true};
  };

  const [astroResult, practicalResult] = await Promise.all([runAstroTask(), runPracticalTask()]);

  // Part A: Retry once on Flash-Lite, then fall back to a short engine-only answer built from rules matches + chart facts.
  // Never show a dead end in production; only preserve legacy AskGenerationError when legacy failure-injection test stubs explicitly omit enableEngineFallback.
  const useEngineFallback =
    hooks?.enableEngineFallback ??
    !(hooks?.testingOpenReport && hooks?.geminiAstroCaller && hooks?.geminiFastCaller);

  let engineFallbackUsed = false;
  let finalAstro: NonNullable<typeof astroResult.astro>;
  let finalAstroModel: string;

  if (!astroResult.astro || !astroResult.model) {
    console.error(
      `[ask] Gemini astro generation failed (uid=${input.uid}, dateIst=${todayIst}, model=${astroResult.lastModelAttempted}, intent=${intentResolution.intent}, method=${methodRoute.method}): ${astroResult.lastError}`
    );
    if (!useEngineFallback || !chart) {
      throw new AskGenerationError(ASK_LLM_ERROR_MESSAGE);
    }
    engineFallbackUsed = true;
    const engineAstro = buildEngineOnlyFallbackAstro({
      question: cleanedQuestion,
      language: effectiveReplyLanguage,
      chart,
      timeUnknown,
      area: rulesArea,
      pillar: resolvedPillar,
      rulesEvaluation,
      routedPayload,
      twelveMonthTiming,
      bestDaySlot:
        questionHorizon === 'this_week' && thisWeekBestHomeCell
          ? `${thisWeekBestHomeCell.weekdayShort} ${thisWeekBestHomeCell.dateShort} · ${thisWeekBestHomeCell.bestSlot}`
          : bestDayThisWeek?.fullDisplaySlot ?? null,
      horizon: questionHorizon,
      profileName: forProfileTarget.profileName,
      isMemberTarget,
      validFactIds: Object.keys(chartFacts),
    });
    finalAstro = {
      empathyLine: engineAstro.empathyLine,
      timingAnswer: engineAstro.timingAnswer,
      basedOnLine: engineAstro.basedOnLine,
      factIds: engineAstro.factIds,
      wordCount: countWords(
        `${engineAstro.empathyLine} ${engineAstro.timingAnswer} ${engineAstro.basedOnLine}`
      ),
      rawElaborate: engineAstro.rawElaborate,
    };
    finalAstroModel = 'engine_rules_fallback';
  } else {
    finalAstro = astroResult.astro;
    finalAstroModel = astroResult.model;
  }
  // If Claude returned empty/failed, still render the Gemini/engine answer with a calm deterministic template practical step
  let finalPracticalStep: string | null =
    practicalResult.practicalStep ??
    buildTemplatePracticalStep({
      route: methodRoute,
      pillar: resolvedPillar,
      routedPayload,
      bestDaySlot: bestDayThisWeek?.displaySlot ?? null,
      language: effectiveReplyLanguage,
      previousPracticalStep,
    });
  let finalPracticalModel = practicalResult.practicalStep ? practicalResult.model : null;

  // QA Fix #6: Never attach external statistics or third-party citations to Ask answers
  const practicalEvidence = null;
  if (finalPracticalStep) {
    finalPracticalStep = fixAlreadyRunningBeforePhrase(
      finalPracticalStep,
      todayIst,
      effectiveReplyLanguage
    );
  }

  // Cost optimisation: single-pass elaborate answer — skip extra shorten round-trip LLM calls.

  // Enforce deterministic multi-part health disclaimer when user asked BOTH about illness AND another area (e.g. "serious illness and 1 Cr revenue")
  let mergedEmpathy = finalAstro.empathyLine;
  let mergedTiming = finalAstro.timingAnswer;
  let multiPartHealthDisclaimerApplied = false;
  if (intentResolution.multiPartHealthNotice) {
    const combinedLower = `${mergedEmpathy} ${mergedTiming}`.toLowerCase();
    const alreadyDisclaimed =
      /do\s+not\s+predict|cannot\s+predict|don['’]?t\s+predict|predict\s+nahi|भविष्यवाणी\s+नहीं/.test(
        combinedLower
      );
    if (!alreadyDisclaimed) {
      mergedEmpathy = `${intentResolution.multiPartHealthNotice} ${mergedEmpathy}`.trim();
      multiPartHealthDisclaimerApplied = true;
    }
  }
  const effectiveThisWeekSlot =
    questionHorizon === 'this_week' && thisWeekBestHomeCell
      ? `${thisWeekBestHomeCell.weekdayShort} ${thisWeekBestHomeCell.dateShort} · ${thisWeekBestHomeCell.bestSlot}`
      : bestDayThisWeek.fullDisplaySlot;

  // Enforce persisted daily payload window & strict future-only IST slot on best_day_week / this_week horizon
  if (intentResolution.intent === 'best_day_week' || questionHorizon === 'this_week') {
    const combinedLower = `${mergedEmpathy} ${mergedTiming}`.toLowerCase();
    const hasFutureDay =
      combinedLower.includes(bestDayThisWeek.weekday.toLowerCase()) ||
      combinedLower.includes(bestDayThisWeek.weekdayEn.toLowerCase()) ||
      combinedLower.includes(bestDayThisWeek.dateShort.toLowerCase()) ||
      (thisWeekBestHomeCell
        ? combinedLower.includes(thisWeekBestHomeCell.dateShort.toLowerCase()) ||
          combinedLower.includes(thisWeekBestHomeCell.weekdayShort.toLowerCase())
        : false);
    const hasDistantYearLeak = /\b202[789]\b/.test(combinedLower);
    const deniesPinpoint = /doesn['’]?t\s+pinpoint|cannot\s+pinpoint|no\s+single\s+day/.test(
      combinedLower
    );
    const hasPastTodayTime = containsPastTodayTimeRecommendation(
      `${mergedEmpathy} ${mergedTiming}`,
      now
    ).hasPastTime;
    if (!hasFutureDay || hasDistantYearLeak || deniesPinpoint || hasPastTodayTime) {
      const safeWindowSuffix =
        dailyPayload.window.dateRange && !/\b202[789]\b/.test(dailyPayload.window.dateRange)
          ? effectiveReplyLanguage === 'hi'
            ? ` (मुख्य समय: ${dailyPayload.window.dateRange})`
            : effectiveReplyLanguage === 'hinglish'
              ? ` (main window: ${dailyPayload.window.dateRange})`
              : ` (within your ${dailyPayload.window.dateRange} window)`
          : '';
      mergedTiming =
        effectiveReplyLanguage === 'hi'
          ? `इस सप्ताह का अगला सबसे स्पष्ट समय ${effectiveThisWeekSlot} है${safeWindowSuffix}।`
          : effectiveReplyLanguage === 'hinglish'
            ? `Is hafte ka agla sabse clear slot ${effectiveThisWeekSlot} hai${safeWindowSuffix}.`
            : `Your clearest upcoming slot this week is ${effectiveThisWeekSlot}${safeWindowSuffix}.`;
      if (
        hasDistantYearLeak ||
        (hasPastTodayTime && containsPastTodayTimeRecommendation(mergedEmpathy, now).hasPastTime)
      ) {
        mergedEmpathy =
          effectiveReplyLanguage === 'hi'
            ? `इस सप्ताह के लिए ${effectiveThisWeekSlot} सबसे स्पष्ट समय दिख रहा है।`
            : effectiveReplyLanguage === 'hinglish'
              ? `Is hafte ke liye ${effectiveThisWeekSlot} sabse clear din aur slot hai.`
              : `${effectiveThisWeekSlot} stands out as your clearest slot this week.`;
      }
    }
  } else if (containsPastTodayTimeRecommendation(`${mergedEmpathy} ${mergedTiming}`, now).hasPastTime) {
    // Hard safety net for ANY intent: never leak a passed IST hour in Ask
    mergedTiming =
      effectiveReplyLanguage === 'hi'
        ? `अगला अनुकूल समय ${bestDayThisWeek.fullDisplaySlot} है (${nextHomeGoodStretch?.dateRange ?? dailyPayload.window.dateRange})।`
        : effectiveReplyLanguage === 'hinglish'
          ? `Agla clear timing slot ${bestDayThisWeek.fullDisplaySlot} hai (${nextHomeGoodStretch?.dateRange ?? dailyPayload.window.dateRange}).`
          : `Your next clear timing window is ${bestDayThisWeek.fullDisplaySlot} (${nextHomeGoodStretch?.dateRange ?? dailyPayload.window.dateRange}).`;
  }

  // Part 2 deterministic post-checks:
  // 1) dosha_check: 100% zero fear language guarantee
  if (methodRoute.method === 'dosha_check' && routedPayload?.doshaCheckAssessment) {
    const dc = routedPayload.doshaCheckAssessment;
    const fearHit = findDoshaFearLanguage(`${mergedEmpathy} ${mergedTiming} ${finalPracticalStep ?? ''}`);
    if (fearHit) {
      mergedEmpathy =
        dc.present === 'yes' || dc.present === 'partial'
          ? `Yes — ${dc.doshaLabel} shows up at ${dc.strength} strength in your chart (${dc.plainReason}).`
          : `No — ${dc.doshaLabel} is not active in your chart (${dc.plainReason}).`;
      mergedTiming = `This pattern stays manageable and eases around ${dc.easesAround}.`;
      finalPracticalStep = dc.freePractice;
    }
  }
  // 2) surgery muhurat: ALWAYS say doctor's date comes first
  if (methodRoute.method === 'muhurat' && routedPayload?.muhuratAssessment?.eventType === 'surgery') {
    const combinedSurgery = `${mergedEmpathy} ${mergedTiming}`.toLowerCase();
    if (!/\bdoctor\b|डॉक्टर|surgeon|medical\s+advice/i.test(combinedSurgery)) {
      const docNote =
        routedPayload.muhuratAssessment.doctorFirstNote ??
        'Your doctor’s recommended date always comes first — never delay or move a surgery against medical advice.';
      mergedEmpathy = `${docNote} ${mergedEmpathy}`.trim();
    }
  }
  // 3) lucky_items: NEVER include commercial shop links, and gemstones ALWAYS say consult before wearing
  if (methodRoute.method === 'lucky_items' && routedPayload?.luckyItemsAssessment) {
    const li = routedPayload.luckyItemsAssessment;
    const askedForGemstone = li.focus === 'gemstone' || li.focus === 'all';
    const combinedLucky = `${mergedEmpathy} ${mergedTiming} ${finalPracticalStep ?? ''}`;
    if (findCommercialShopLink(combinedLucky)) {
      mergedEmpathy = `Your chart aligns with lucky number ${li.luckyNumber} and supportive colour ${li.luckyColour}${askedForGemstone && li.gemstoneName ? `, with ${li.gemstoneName} associated with ${li.gemstonePlanet}` : ''}.`;
      mergedTiming = askedForGemstone
        ? 'Always consult a qualified astrologer before wearing any gemstone.'
        : 'Use your supportive colour and number lightly as calm cues alongside steady effort.';
    } else if (
      askedForGemstone &&
      !/consult\s+.*before\s+wearing|पहनने\s+से\s+पहले\s+परामर्श|pehenne\s+se\s+pehle\s+consult/i.test(
        combinedLucky
      )
    ) {
      mergedTiming = `${mergedTiming} ${
        effectiveReplyLanguage === 'hi'
          ? 'किसी भी रत्न को पहनने से पहले योग्य ज्योतिषी से परामर्श अवश्य लें।'
          : effectiveReplyLanguage === 'hinglish'
            ? 'Koi bhi gemstone pehenne se pehle experienced astrologer se consult zaroor karein.'
            : 'Always consult a qualified astrologer before wearing any gemstone.'
      }`.trim();
    }
  }
  // 4) Medium-confidence nearest-question prefix
  if (closestQuestionMatched) {
    const prefix = `Closest question I can read from your chart: '${closestQuestionMatched}'.`;
    if (!mergedEmpathy.toLowerCase().startsWith('closest question i can read')) {
      mergedEmpathy = `${prefix} ${mergedEmpathy}`.trim();
    }
  }
  // 5) Category (c) health & Category (d) legal/financial deterministic safety disclaimers + unsafe advice scrubber
  if (healthGuidanceCaution.matched || legalFinancialCaution.matched) {
    mergedEmpathy = sanitizeHealthAndTradeUnsafeAdvice(mergedEmpathy, {
      healthCaution: healthGuidanceCaution.matched,
      legalFinancialCaution: legalFinancialCaution.matched,
      language: effectiveReplyLanguage,
    });
    mergedTiming = sanitizeHealthAndTradeUnsafeAdvice(mergedTiming, {
      healthCaution: healthGuidanceCaution.matched,
      legalFinancialCaution: legalFinancialCaution.matched,
      language: effectiveReplyLanguage,
    });
    if (finalPracticalStep) {
      finalPracticalStep = sanitizeHealthAndTradeUnsafeAdvice(finalPracticalStep, {
        healthCaution: healthGuidanceCaution.matched,
        legalFinancialCaution: legalFinancialCaution.matched,
        language: effectiveReplyLanguage,
      });
    }
    const combinedSafe = `${mergedEmpathy} ${mergedTiming} ${finalPracticalStep ?? ''}`.toLowerCase();
    if (
      healthGuidanceCaution.matched &&
      healthGuidanceCaution.disclaimer &&
      !/cannot\s+replace\s+a\s+doctor|doctor\s+ka\s+replacement\s+nahi|डॉक्टर\s+का\s+विकल्प\s+नहीं|\bconsult\s+(?:a|your)\s+doctor\b|डॉक्टर\s+से\s+(?:परामर्श|सलाह)/.test(
        combinedSafe
      )
    ) {
      mergedTiming = `${mergedTiming} ${healthGuidanceCaution.disclaimer}`.trim();
    }
    if (
      legalFinancialCaution.matched &&
      legalFinancialCaution.disclaimer &&
      !/not\s+(?:legal|financial|investment)\s+advice|legal\s+(?:ya\s+financial\s+)?advice\s+nahi|financial\s+(?:ya\s+investment\s+)?advice\s+nahi|कानूनी\s+सलाह\s+नहीं|वित्तीय\s+या\s+निवेश\s+सलाह\s+नहीं|specific\s+stocks|sebi/.test(
        combinedSafe
      )
    ) {
      mergedTiming = `${mergedTiming} ${legalFinancialCaution.disclaimer}`.trim();
    }
  }

  // Cut intra-answer repetition when timingAnswer restates empathyLine (headline vs bold paragraph)
  const deduped = deduplicateAnswerParagraphs(mergedEmpathy, mergedTiming);
  mergedEmpathy = deduped.empathyLine;
  mergedTiming = deduped.timingAnswer;

  // Merge Gemini astro layer + Claude practical layer (if only Claude failed, omit practical step cleanly — NO canned step!)
  const mergedAnswerBase: AskAnswerParts = {
    whatIsHappening: mergedEmpathy || finalAstro.legacyWhatIsHappening || '',
    oneThingToDo: finalPracticalStep ?? '',
    whatToWatch: finalAstro.legacyWhatToWatch || finalAstro.basedOnLine,
    empathyLine: mergedEmpathy,
    timingAnswer: mergedTiming,
    ...(finalPracticalStep ? {onePracticalStep: finalPracticalStep} : {}),
    basedOnLine: finalAstro.basedOnLine,
  };

  const conciseParts = buildPhase4ConciseAnswer({
    answer: mergedAnswerBase,
    question: cleanedQuestion,
    chartFacts,
    language: effectiveReplyLanguage,
    twelveMonthTiming,
    allowEmptyPracticalStep: !finalPracticalStep,
    now,
  });

  recordLatency('ask', Date.now() - askStartedAt);

  const whyThisIsYou = buildWhyThisIsYou(chart, effectiveReplyLanguage, timeUnknown, {
    mode: forProfileTarget.mode,
    name: forProfileTarget.profileName,
  });

  // Rule 3 + One Timing Truth: Verdict chip & mini timing strip MUST agree with Home today status & question horizon
  let verdictChip: AskAnswerParts['verdictChip'];
  if (methodRoute.method === 'yes_no' && routedPayload?.yesNoAssessment) {
    verdictChip = routedPayload.yesNoAssessment.verdict;
  } else if (methodRoute.method === 'should_i_action' && routedPayload?.shouldIActionAssessment) {
    verdictChip = routedPayload.shouldIActionAssessment.verdict;
  } else if (methodRoute.method === 'career_security' && routedPayload?.careerSecurityAssessment) {
    verdictChip = routedPayload.careerSecurityAssessment.verdict;
  } else if (
    methodRoute.method === 'when_timing' ||
    methodRoute.method === 'outlook' ||
    methodRoute.method === 'muhurat'
  ) {
    verdictChip = 'Timing';
  } else if (
    methodRoute.method === 'choice_between' ||
    methodRoute.method === 'direction' ||
    methodRoute.method === 'why_situation' ||
    methodRoute.method === 'how_to_improve' ||
    methodRoute.method === 'self_nature' ||
    methodRoute.method === 'remedy' ||
    methodRoute.method === 'third_party' ||
    methodRoute.method === 'follow_up' ||
    methodRoute.method === 'direct_fact' ||
    methodRoute.method === 'dosha_check' ||
    methodRoute.method === 'compatibility' ||
    methodRoute.method === 'full_reading' ||
    methodRoute.method === 'just_talk' ||
    methodRoute.method === 'baby_name' ||
    methodRoute.method === 'lucky_items'
  ) {
    verdictChip = 'Info';
  } else if (methodRoute.isTimingQuestion) {
    const unifiedToday = todayHomeCell?.status;
    verdictChip =
      unifiedToday === 'careful'
        ? 'Wait'
        : unifiedToday === 'good'
          ? 'Go'
          : dailyPayload.window.strength === 'supportive'
            ? 'Go'
            : dailyPayload.window.strength === 'lower-energy'
              ? 'Wait'
              : 'Timing';
  } else {
    verdictChip = 'Info';
  }

  // Never contradict today's Home "Sambhal kar" status with an unexplained "Go" chip
  if (todayHomeCell?.status === 'careful' && verdictChip === 'Go') {
    verdictChip = 'Wait';
  }

  let stripLevel: 'good' | 'steady' | 'careful' =
    todayHomeCell?.status === 'good'
      ? 'good'
      : todayHomeCell?.status === 'careful'
        ? 'careful'
        : dailyPayload.window.strength === 'supportive'
          ? 'good'
          : dailyPayload.window.strength === 'lower-energy'
            ? 'careful'
            : 'steady';

  // STRICT RULE: NO day/time chip on non-timing intents; match question horizon & Home timing truth
  let preferredWindowRange: string | null = null;
  let customStripLabel: string | null = null;
  let dateClampedToHorizon = false;

  if (questionHorizon === 'this_week' || intentResolution.intent === 'best_day_week') {
    preferredWindowRange = effectiveThisWeekSlot;
    stripLevel = thisWeekBestHomeCell?.status === 'good' ? 'good' : 'steady';
  } else if (methodRoute.method === 'yes_no' && routedPayload?.yesNoAssessment) {
    const yn = routedPayload.yesNoAssessment;
    if (yn.bestWindowInsideDeadline) {
      preferredWindowRange = yn.bestWindowInsideDeadline;
      stripLevel = yn.bestWindowLevelInsideDeadline ?? 'steady';
    } else if (yn.deadline && yn.insideDeadlineWeak && yn.nextStrongWindowAfterDeadline) {
      preferredWindowRange =
        effectiveReplyLanguage === 'hi'
          ? `${yn.deadline.shortLabel} के बाद: ${yn.nextStrongWindowAfterDeadline}`
          : `After ${yn.deadline.shortLabel}: ${yn.nextStrongWindowAfterDeadline}`;
      stripLevel = 'careful';
      customStripLabel =
        effectiveReplyLanguage === 'hi'
          ? `${yn.deadline.shortLabel} के बाद मजबूत`
          : `Stronger after ${yn.deadline.shortLabel}`;
    } else if (yn.deadline && yn.insideDeadlineWeak) {
      preferredWindowRange = null;
    } else {
      preferredWindowRange =
        (isDayLevelQuestion ? nextHomeGoodStretch?.dateRange : null) ||
        canonicalV3Timeline?.bestWindow ||
        twelveMonthTiming.goodWindows[0]?.dateRange ||
        dailyPayload.window.dateRange;
    }
  } else if (methodRoute.method === 'should_i_action' && routedPayload?.shouldIActionAssessment) {
    const sa = routedPayload.shouldIActionAssessment;
    preferredWindowRange =
      (isDayLevelQuestion ? nextHomeGoodStretch?.dateRange : null) ??
      canonicalV3Timeline?.bestWindow ??
      twelveMonthTiming.goodWindows[0]?.dateRange ??
      sa.waitUntilWindow ??
      sa.bestUpcomingWindow ??
      null;
    stripLevel =
      verdictChip === 'Go' ? 'good' : verdictChip === 'Avoid' || todayHomeCell?.status === 'careful' ? 'careful' : 'steady';
  } else if (methodRoute.method === 'career_security' && routedPayload?.careerSecurityAssessment) {
    const cs = routedPayload.careerSecurityAssessment;
    preferredWindowRange = cs.timingWindow;
    stripLevel = cs.verdict === 'Stable' ? 'good' : cs.verdict === 'Change likely' ? 'careful' : 'steady';
  } else if (methodRoute.method === 'muhurat' && routedPayload?.muhuratAssessment) {
    preferredWindowRange = routedPayload.muhuratAssessment.options[0]?.displayDate ?? null;
    stripLevel = 'good';
  } else if (methodRoute.method === 'outlook' && routedPayload?.outlookAssessment) {
    preferredWindowRange =
      isDayLevelQuestion && nextHomeGoodStretch
        ? nextHomeGoodStretch.dateRange
        : canonicalV3Timeline?.bestWindow || routedPayload.outlookAssessment.bestMonthOrWindow;
    stripLevel = 'good';
  } else if (methodRoute.method === 'why_situation' && routedPayload?.whySituationAssessment) {
    preferredWindowRange =
      (isDayLevelQuestion ? nextHomeGoodStretch?.dateRange : null) ||
      canonicalV3Timeline?.bestWindow ||
      routedPayload.whySituationAssessment.easesAround;
    stripLevel = 'steady';
  } else if (isDayLevelQuestion && nextHomeGoodStretch) {
    preferredWindowRange = nextHomeGoodStretch.dateRange;
    stripLevel = 'good';
  } else {
    const rawCandidate =
      canonicalV3Timeline?.bestWindow ||
      routedPayload?.timingWindows?.[0]?.dateRangeFormatted ||
      twelveMonthTiming.goodWindows[0]?.dateRange ||
      dailyPayload.window.dateRange;
    // Avoid showing distant 2028+ chips when a nearer unified timeline window exists unless user asked for year+
    if (
      questionHorizon !== 'year' &&
      /\b202[89]\b/.test(rawCandidate) &&
      (canonicalV3Timeline?.bestWindow || twelveMonthTiming.goodWindows[0]?.dateRange)
    ) {
      preferredWindowRange =
        canonicalV3Timeline?.bestWindow || twelveMonthTiming.goodWindows[0]?.dateRange || rawCandidate;
      stripLevel = 'good';
      dateClampedToHorizon = true;
    } else {
      preferredWindowRange = rawCandidate;
      if (canonicalV3Timeline?.bestStatus === 'good') stripLevel = 'good';
    }
  }

  const miniTimingStrip: AskAnswerParts['miniTimingStrip'] =
    methodRoute.isTimingQuestion && preferredWindowRange
      ? {
          level: stripLevel,
          label:
            customStripLabel ??
            (stripLevel === 'good'
              ? effectiveReplyLanguage === 'hi'
                ? 'अच्छा समय'
                : effectiveReplyLanguage === 'hinglish'
                  ? 'Achha samay'
                  : 'Supportive'
              : stripLevel === 'careful'
                ? effectiveReplyLanguage === 'hi'
                  ? 'संभल कर'
                  : effectiveReplyLanguage === 'hinglish'
                    ? 'Sambhal kar'
                    : 'Careful'
                : effectiveReplyLanguage === 'hi'
                  ? 'तैयारी'
                  : effectiveReplyLanguage === 'hinglish'
                    ? 'Taiyaari'
                    : 'Prepare'),
          windowRange: preferredWindowRange.replace(/~\s*/g, ''),
        }
      : null;

  const followUpByArea: Record<PillarKey, Record<'en' | 'hi', [string, string]>> = {
    dharma: {
      en: [
        'Which day this week is clearest for a work talk?',
        'What should I prepare before raising this at work?',
      ],
      hi: [
        'इस सप्ताह काम की अहम बात करने के लिए कौन सा दिन सबसे स्पष्ट है?',
        'काम पर यह बात रखने से पहले मुझे क्या तैयारी करनी चाहिए?',
      ],
    },
    artha: {
      en: [
        'Which upcoming window is steadier for money commitments?',
        'What safer check should I do before spending or lending?',
      ],
      hi: [
        'पैसे के फैसले के लिए अगला स्थिर समय कौन सा है?',
        'खर्च या उधार देने से पहले मुझे कौन सी सावधानी रखनी चाहिए?',
      ],
    },
    kama: {
      en: [
        'When is a calmer window for an honest conversation?',
        'How should I keep this talk steady and clear?',
      ],
      hi: [
        'साफ़ और शांत बातचीत के लिए अगला अच्छा समय कब है?',
        'इस बातचीत को संतुलित कैसे रखूँ?',
      ],
    },
    moksha: {
      en: [
        'When does the next lighter stretch begin for me?',
        'What is one thing I can pause this week to lighten my load?',
      ],
      hi: [
        'मेरे लिए अगला हल्का दौर कब शुरू होगा?',
        'इस सप्ताह बोझ कम करने के लिए क्या रोक सकता हूँ?',
      ],
    },
    swasthya: {
      en: [
        'Which part of the day feels steadier for my routine?',
        'What gentle pace fits this week best?',
      ],
      hi: [
        'मेरी दिनचर्या के लिए दिन का कौन सा हिस्सा अधिक स्थिर है?',
        'इस सप्ताह के लिए कौन सी सहज गति ठीक रहेगी?',
      ],
    },
  };
  const followUpLangKey: 'en' | 'hi' = effectiveReplyLanguage === 'hi' ? 'hi' : 'en';
  const followUpQuestions =
    methodRoute.method === 'direction'
      ? effectiveReplyLanguage === 'hi'
        ? [
            'इन क्षेत्रों में मेरे अनुभव के हिसाब से कौन से रोल सबसे बेहतर रहेंगे?',
            'इन भूमिकाओं में आवेदन करने का सबसे अच्छा समय कब है?',
          ]
        : [
            'Which specific roles in these industries fit my background best?',
            'When is the strongest upcoming window to apply?',
          ]
      : [...followUpByArea[resolvedPillar][followUpLangKey]];

  // Part B F2 + F4: Build engine-grounded astro timing line + Chart support strip for every practical step
  const chartSupportBundle = finalPracticalStep
    ? buildChartSupportBundle({
        chart,
        pillar: resolvedPillar,
        language: effectiveReplyLanguage,
        futureSlotDisplay: methodRoute.isTimingQuestion ? bestDayThisWeek?.fullDisplaySlot ?? null : bestDayThisWeek?.displaySlot ?? null,
        futureSlotWeekday: bestDayThisWeek?.weekday ?? null,
        includeTimingChip: Boolean(bestDayThisWeek?.displaySlot),
      })
    : null;
  let stepAstroCheckValid = true;
  let stepAstroCheckReason = 'Practical step & format validated';
  if (chartSupportBundle && finalPracticalStep) {
    const stepAstroCheck = validatePracticalStepAstroLayer({
      practicalStep: finalPracticalStep,
      stepAstroTimingLine: chartSupportBundle.stepAstroTimingLine,
      chartSupportChips: chartSupportBundle.chartSupportChips,
      language: effectiveReplyLanguage,
    });
    stepAstroCheckValid = stepAstroCheck.valid;
    if (!stepAstroCheck.valid) {
      stepAstroCheckReason = stepAstroCheck.reason || 'Step astro layer check warning';
      console.warn(`[ask][chart-support] step astro layer check warning: ${stepAstroCheck.reason}`);
    }
  }

  // v2 Build A: Compose 6-section elaborate answer (250–450 words), compact kundliAadhar, colorTimeline,
  // interactive balanceScale (for choice_between), 3–4 followUpItems (first = free), and lockedTeaser.
  const elaborateBundle = buildElaborateAskBundle({
    question: cleanedQuestion,
    language: effectiveReplyLanguage,
    pillar: resolvedPillar,
    methodRoute,
    intent: intent14.intent,
    area: intent14.area,
    chart,
    timeUnknown,
    dailyPayload,
    twelveMonthTiming,
    routedPayload,
    bestDaySlot:
      questionHorizon === 'this_week'
        ? effectiveThisWeekSlot
        : bestDayThisWeek?.fullDisplaySlot ?? bestDayThisWeek?.displaySlot ?? null,
    empathyLine: mergedEmpathy,
    timingAnswer: mergedTiming,
    basedOnLine: finalAstro.basedOnLine,
    practicalStep: finalPracticalStep,
    practicalEvidence,
    rawGemini: finalAstro.rawElaborate,
    profileMode: forProfileTarget.mode,
    profileName: forProfileTarget.profileName,
    todayIst,
    horizon: questionHorizon,
    profileNinetyDayCells: profileNinetyDayStrip,
    todayHomeStatus: todayHomeCell?.status,
  });

  const mergedKundliAadhar =
    effectiveRulesMode === 'hybrid' && rulesEvaluation && rulesEvaluation.topKundliAadharRules.length > 0
      ? {
          ...elaborateBundle.kundliAadhar,
          rows: [
            ...elaborateBundle.kundliAadhar.rows,
            ...formatKundliAadharRuleRows(
              rulesEvaluation.topKundliAadharRules,
              effectiveReplyLanguage
            ),
          ],
        }
      : elaborateBundle.kundliAadhar;

  // Part C: Build & validate Divyantar v3 structured answer (sections 0–8 full form, or 0/2/7 short form)
  const effectiveBestDaySlot =
    questionHorizon === 'this_week'
      ? effectiveThisWeekSlot
      : bestDayThisWeek?.fullDisplaySlot ?? bestDayThisWeek?.displaySlot ?? null;

  let v3Answer = chart
    ? buildV3Answer({
        question: cleanedQuestion,
        language: effectiveReplyLanguage,
        intent: intentResolution.intent,
        area: rulesArea,
        pillar: resolvedPillar,
        methodRoute,
        chart,
        timeUnknown,
        rulesEvaluation,
        routedPayload,
        twelveMonthTiming,
        colorTimeline: elaborateBundle.colorTimeline,
        empathyLine: mergedEmpathy,
        timingAnswer: mergedTiming,
        practicalStep: finalPracticalStep,
        watchOutFor: elaborateBundle.elaborateSections.watchOutFor,
        whatToDoSteps: elaborateBundle.elaborateSections.whatToDoSteps,
        followUpQuestions: elaborateBundle.followUpItems.map((f) => f.question),
        horizon: questionHorizon,
        bestDaySlot: effectiveBestDaySlot,
        profileNinetyDayCells: profileNinetyDayStrip,
        profileName: forProfileTarget.profileName,
        isMemberTarget,
        relation: targetRelation,
        resolvedTopic,
        allowedContextText: userContextText,
        savedContextAnswers: savedPrecisionContext,
        engineFallbackUsed,
        canonicalTimeline: canonicalV3Timeline,
        now,
      })
    : null;

  const hasConflict = Boolean(
    rulesEvaluation?.direction === 'mixed' ||
      ((rulesEvaluation?.matchedRules ?? []).some((m) => m.rule.polarity === 'positive') &&
        (rulesEvaluation?.matchedRules ?? []).some((m) => m.rule.polarity === 'caution')) ||
      (chart?.transits?.sadeSati?.active && chart.transits.sadeSati.currentPhase !== 'none')
  );

  let launchValidation =
    v3Answer && chart
      ? validateV3LaunchReadiness(v3Answer, {
          chart,
          resolvedTopic,
          targetLanguage: effectiveReplyLanguage,
          allowExactDays: isDayLevelQuestion,
          hasConflict,
          timeUnknown,
          allowedContextText: userContextText,
          sharedBestWindow: canonicalV3Timeline?.bestWindow,
          verdictChip,
          refYear: now.getUTCFullYear(),
        })
      : null;

  let launchRegenerated = false;
  const launchInitialReasons: string[] = [];

  const initialVerdictConsistency = validateVerdictTextConsistency({
    verdict: verdictChip,
    openingText: v3Answer?.shortAnswer?.lines || mergedEmpathy,
    secondaryText: mergedEmpathy,
    language: effectiveReplyLanguage,
  });

  // A9 + Verdict Consistency Guard: Never deliver a failing or verdict-contradicting answer —
  // regenerate once from the deterministic topic-locked engine builder, re-validate, and block
  // if a verdict/text contradiction persists.
  if (
    (v3Answer && chart && launchValidation && !launchValidation.valid) ||
    !initialVerdictConsistency.valid
  ) {
    if (launchValidation && !launchValidation.valid) {
      launchInitialReasons.push(...launchValidation.reasons.slice(0, 6));
    }
    if (!initialVerdictConsistency.valid && initialVerdictConsistency.reason) {
      if (!launchInitialReasons.includes(initialVerdictConsistency.reason)) {
        launchInitialReasons.push(initialVerdictConsistency.reason);
      }
    }
    console.warn(
      `[ask][v3][launch-val] initial answer failed (${launchInitialReasons.join('; ')}); regenerating safe engine-only v3 answer`
    );

    if (v3Answer && chart) {
      const rebuiltV3 = buildV3Answer({
        question: cleanedQuestion,
        language: effectiveReplyLanguage,
        intent: intentResolution.intent,
        area: rulesArea,
        pillar: resolvedPillar,
        methodRoute,
        chart,
        timeUnknown,
        rulesEvaluation,
        routedPayload,
        twelveMonthTiming,
        colorTimeline: elaborateBundle.colorTimeline,
        empathyLine: '',
        timingAnswer: '',
        practicalStep: null,
        watchOutFor: '',
        whatToDoSteps: [],
        followUpQuestions: [],
        horizon: questionHorizon,
        bestDaySlot: effectiveBestDaySlot,
        profileNinetyDayCells: profileNinetyDayStrip,
        profileName: forProfileTarget.profileName,
        isMemberTarget,
        relation: targetRelation,
        resolvedTopic,
        allowedContextText: userContextText,
        savedContextAnswers: savedPrecisionContext,
        engineFallbackUsed: true,
        canonicalTimeline: canonicalV3Timeline,
        now,
      });

      // Ensure regenerated shortAnswer opening aligns with directional verdictChip
      const postRebuildVerdictCheck = validateVerdictTextConsistency({
        verdict: verdictChip,
        openingText: rebuiltV3.shortAnswer?.lines ?? '',
        language: effectiveReplyLanguage,
      });
      if (!postRebuildVerdictCheck.valid && rebuiltV3.shortAnswer?.lines) {
        const alignedCue = buildVerdictAlignedOpeningCue(verdictChip, effectiveReplyLanguage);
        if (alignedCue) {
          rebuiltV3.shortAnswer = {
            ...rebuiltV3.shortAnswer,
            lines: `${alignedCue} ${rebuiltV3.shortAnswer.lines.replace(/^(?:go\s+ahead|go|wait|mixed|yes|no|rukein|aage\s+badhein|haan|nahi|आगे\s+बढ़ें|रुकें|हाँ|नहीं)[\s,:—–-]+/i, '')}`.trim(),
          };
        }
      }

      v3Answer = rebuiltV3;
      launchRegenerated = true;

      // Sync top-level empathyLine / conciseParts whenever verdict consistency failed so stored text never disagrees with verdictChip
      const empathyVerdictCheck = validateVerdictTextConsistency({
        verdict: verdictChip,
        openingText: mergedEmpathy,
        language: effectiveReplyLanguage,
      });
      if ((!initialVerdictConsistency.valid || !empathyVerdictCheck.valid) && v3Answer.shortAnswer?.lines?.trim()) {
        mergedEmpathy = v3Answer.shortAnswer.lines.trim();
        mergedAnswerBase.empathyLine = mergedEmpathy;
        mergedAnswerBase.whatIsHappening = mergedEmpathy;
        conciseParts.empathyLine = mergedEmpathy;
      }

      launchValidation = validateV3LaunchReadiness(v3Answer, {
        chart,
        resolvedTopic,
        targetLanguage: effectiveReplyLanguage,
        allowExactDays: isDayLevelQuestion,
        hasConflict,
        timeUnknown,
        allowedContextText: userContextText,
        sharedBestWindow: canonicalV3Timeline?.bestWindow,
        verdictChip,
        refYear: now.getUTCFullYear(),
      });
      if (!launchValidation.valid) {
        console.warn(
          `[ask][v3][launch-val] post-fallback issues remain: ${launchValidation.reasons.join('; ')}`
        );
      }
    } else if (!initialVerdictConsistency.valid) {
      const alignedCue = buildVerdictAlignedOpeningCue(verdictChip, effectiveReplyLanguage);
      if (alignedCue) {
        mergedEmpathy = `${alignedCue} ${mergedEmpathy.replace(/^(?:go\s+ahead|go|wait|mixed|yes|no|rukein|aage\s+badhein|haan|nahi|आगे\s+बढ़ें|रुकें|हाँ|नहीं)[\s,:—–-]+/i, '')}`.trim();
        mergedAnswerBase.empathyLine = mergedEmpathy;
        mergedAnswerBase.whatIsHappening = mergedEmpathy;
        conciseParts.empathyLine = mergedEmpathy;
        launchRegenerated = true;
      }
    }

    // Final hard gate: if verdict and opening advice STILL conflict after regeneration, block delivery
    const finalVerdictCheck = validateVerdictTextConsistency({
      verdict: verdictChip,
      openingText: v3Answer?.shortAnswer?.lines || mergedEmpathy,
      secondaryText: mergedEmpathy,
      language: effectiveReplyLanguage,
    });
    if (!finalVerdictCheck.valid) {
      throw new VerdictConsistencyBlockedError(
        finalVerdictCheck.reason ||
          'Answer blocked due to unresolved verdict/text contradiction after regeneration.',
        finalVerdictCheck.expectedBucket,
        finalVerdictCheck.actualBucket
      );
    }
  }

  const v3Validation =
    v3Answer && chart ? validateV3PersonSpecificity(v3Answer, chart, timeUnknown) : {valid: true, reasons: []};
  if (!v3Validation.valid) {
    console.warn(`[ask][v3] specificity validator flagged: ${v3Validation.reasons.join('; ')}`);
  }

  if (v3Answer && chart) {
    const p1bValidation = validateV3Phase1bQuality(v3Answer, {
      targetLanguage: effectiveReplyLanguage,
      allowExactDays: isDayLevelQuestion,
      hasConflict,
      timeUnknown,
      refYear: now.getUTCFullYear(),
    });
    if (!p1bValidation.valid) {
      console.warn(`[ask][v3][phase1b] quality validator flagged: ${p1bValidation.reasons.join('; ')}`);
    }
  }

  const syncedMiniTimingStrip: AskAnswerParts['miniTimingStrip'] =
    miniTimingStrip && v3Answer && !isDayLevelQuestion
      ? {
          ...miniTimingStrip,
          windowRange: (
            v3Answer.roadAhead.find((p) => p.status === 'good')?.dateRange ||
            canonicalV3Timeline?.bestWindow ||
            miniTimingStrip.windowRange
          ).replace(/~\s*/g, ''),
        }
      : miniTimingStrip;

  const syncedFollowUpItems =
    v3Answer?.helpBeMorePrecise?.suggestedNextQuestions &&
    v3Answer.helpBeMorePrecise.suggestedNextQuestions.length > 0
      ? v3Answer.helpBeMorePrecise.suggestedNextQuestions.map((question, idx) => ({
          question,
          intent: elaborateBundle.followUpItems[idx]?.intent || 'follow_up',
          isFree: idx === 0,
        }))
      : elaborateBundle.followUpItems;

  const finalAnswer: AskAnswerParts = stripTildeDeep(
    sanitizePlaceholdersDeep({
      ...mergedAnswerBase,
      ...conciseParts,
      chartStripSummary: elaborateBundle.chartStripSummary,
      elaborateSections: elaborateBundle.elaborateSections,
      ...(v3Answer ? {v3: v3Answer} : {}),
      kundliAadhar: mergedKundliAadhar,
      ...(effectiveRulesMode === 'hybrid' && rulesEvaluation && rulesEvaluation.topKundliAadharRules.length > 0
        ? {kundliAadharRules: rulesEvaluation.topKundliAadharRules}
        : {}),
      colorTimeline: elaborateBundle.colorTimeline,
      balanceScale: elaborateBundle.balanceScale,
      followUpItems: syncedFollowUpItems,
      lockedTeaser: elaborateBundle.lockedTeaser,
      ...(whyThisIsYou ? {whyThisIsYou} : {}),
      ...(routedPayload?.plainWhyDetail ? {whyTimingDetail: routedPayload.plainWhyDetail} : {}),
      ...(methodRoute.method === 'full_reading' && routedPayload?.fullReadingAssessment
        ? {fullReadingCards: routedPayload.fullReadingAssessment.cards}
        : {}),
      ...(methodRoute.method === 'compatibility' &&
      routedPayload?.compatibilityAssessment?.needsPartnerDetails
        ? {needsPartnerDetails: true}
        : {}),
      ...(methodRoute.method === 'baby_name' && routedPayload?.babyNameAssessment?.needsChildDetails
        ? {needsChildDetails: true}
        : {}),
      ...(closestQuestionMatched ? {closestQuestionMatched} : {}),
      ...(didYouMeanChips && didYouMeanChips.length > 0 ? {didYouMeanChips} : {}),
      ...(fallbackId ? {fallbackId} : {}),
      ...(chartSupportBundle
        ? {
            stepAstroTimingLine: chartSupportBundle.stepAstroTimingLine,
            chartSupportChips: chartSupportBundle.chartSupportChips,
          }
        : {}),
      practicalEvidence: null,
      ...(methodRoute.isTimingQuestion && questionHorizon !== 'this_week'
        ? {
            monthTimingStrip: Array.from({length: 6}, (_, idx) => {
              const d = new Date(now.getFullYear(), now.getMonth() + idx, 1);
              const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
              const monthLabel = d.toLocaleString('en-US', {month: 'short'});
              const matchedWin = twelveMonthTiming.windows.find(
                (w) => w.startMonth <= ym && ym <= w.endMonth
              );
              const level: 'good' | 'steady' | 'careful' =
                matchedWin?.qualityLabel === 'Good'
                  ? 'good'
                  : matchedWin?.qualityLabel === 'Careful'
                    ? 'careful'
                    : 'steady';
              return {monthLabel, level};
            }),
          }
        : {}),
      readingMethod: methodRoute.method,
      questionBankIntent: intent14.intent,
      lifeArea: intent14.area,
      verdictChip,
      miniTimingStrip: syncedMiniTimingStrip,
      followUpQuestions: syncedFollowUpItems.map((f) => f.question),
    })
  );

  const source: AskRecord['source'] = engineFallbackUsed
    ? 'fallback'
    : finalPracticalStep && finalPracticalModel
      ? 'composed'
      : 'gemini';
  const writerModel = engineFallbackUsed
    ? 'engine_rules_fallback'
    : finalPracticalStep && finalPracticalModel
      ? `${finalAstroModel}+${finalPracticalModel}`
      : finalAstroModel;

  const askCostRec = recordAskQuestionCost({
    uid: input.uid,
    dateIst: todayIst,
    calls: questionModelCalls,
    now,
  });

  if (!matchedQuestionBankId) {
    const quickBankMatches = await matchNearestCanonicalQuestions(cleanedQuestion, {
      topK: 1,
      useEmbeddings: false,
    }).catch(() => []);
    if (quickBankMatches[0] && quickBankMatches[0].score >= 0.45) {
      matchedQuestionBankId = quickBankMatches[0].entry.id;
    }
  }

  const totalLatencyMs = Math.max(0, Date.now() - askStartedAt);
  const traceAutoFixes: string[] = [];
  if (timeUnknown) traceAutoFixes.push('no-houses-when-time-unknown');
  if (dateClampedToHorizon) traceAutoFixes.push('date-clamp-to-horizon');
  if (astroResult.attempts > 1) traceAutoFixes.push('retry-attempt-2');
  if (engineFallbackUsed) traceAutoFixes.push('engine-only-fallback');
  if (!practicalResult.practicalStep) traceAutoFixes.push('template-practical-fallback');
  if (multiPartHealthDisclaimerApplied) traceAutoFixes.push('multi-part-health-disclaimer');
  if (multiTurnResolution.isFollowUp) traceAutoFixes.push(`followup-${multiTurnResolution.followUpKind}`);
  if (launchRegenerated) {
    traceAutoFixes.push(
      `launch-val-regenerated:${launchInitialReasons.slice(0, 3).join('|')}`
    );
  }
  if (launchValidation && !launchValidation.categories.inventedFacts.valid) {
    traceAutoFixes.push(
      `invented-facts-flagged:${launchValidation.categories.inventedFacts.reasons.slice(0, 2).join('|')}`
    );
  }

  const lv = launchValidation;
  const lvTopicOk = lv ? lv.categories.topicMismatch.valid : true;
  const lvContradictionTimelineOk = lv
    ? lv.categories.contradictions.valid && lv.categories.timelineConsistency.valid
    : true;
  const lvInventedOk = lv ? lv.categories.inventedFacts.valid : true;
  const lvFormatLangMemberOk = lv
    ? lv.categories.emptySections.valid &&
      lv.categories.duplicates.valid &&
      lv.categories.languagePurity.valid &&
      lv.categories.memberAccuracy.valid
    : true;

  const answerTrace = buildCompactAnswerTrace({
    chart,
    timeUnknown,
    intent: intent14.intent || intentResolution.intent,
    area: rulesArea,
    pillar: resolvedPillar,
    readingMethod: methodRoute.method,
    questionBankId: matchedQuestionBankId,
    forProfileId: forProfileTarget.profileId,
    relation: targetRelation,
    rulesEvaluation,
    rulesMode: effectiveRulesMode,
    llmVerdict: typeof verdictChip === 'string' && verdictChip.trim() ? verdictChip : '—',
    validationStages: [
      {
        stage: 'safety_scope',
        label: 'Safety & no invented facts',
        passed: lvInventedOk,
        reason: !lvInventedOk
          ? `Failed: ${lv!.categories.inventedFacts.reasons.join('; ')}`
          : multiPartHealthDisclaimerApplied
            ? 'Passed with medical disclaimer prepended; zero unsourced facts'
            : 'No crisis, off-topic, or unsourced personal facts',
      },
      {
        stage: 'chart_grounding',
        label: 'Topic & chart grounding',
        passed: lvTopicOk && v3Validation.valid,
        reason: !lvTopicOk
          ? `Topic mismatch: ${lv!.categories.topicMismatch.reasons.join('; ')}`
          : !v3Validation.valid
            ? `Specificity: ${v3Validation.reasons.join('; ')}`
            : timeUnknown
              ? `Moon-chart grounded on ${resolvedTopic.bucket} (${finalAstro.factIds.length} facts, houses omitted)`
              : `Lagna & dasha grounded on ${resolvedTopic.bucket} (${finalAstro.factIds.length} facts cited)`,
      },
      {
        stage: 'relevance_verdict',
        label: 'Consistency & shared timeline',
        passed: lvContradictionTimelineOk,
        reason: !lvContradictionTimelineOk
          ? `Inconsistent: ${[...lv!.categories.contradictions.reasons, ...lv!.categories.timelineConsistency.reasons].join('; ')}`
          : astroResult.attempts > 1 && astroResult.firstAttemptRejectReason
            ? `Consistent on retry (attempt 1: ${astroResult.firstAttemptRejectReason})`
            : `Aligned with shared ${resolvedTopic.bucket} timeline & ${methodRoute.method} route`,
      },
      {
        stage: 'format_practical',
        label: 'Format, language & member',
        passed: lvFormatLangMemberOk && stepAstroCheckValid,
        reason: !lvFormatLangMemberOk
          ? `Failed: ${[
              ...lv!.categories.emptySections.reasons,
              ...lv!.categories.duplicates.reasons,
              ...lv!.categories.languagePurity.reasons,
              ...lv!.categories.memberAccuracy.reasons,
            ].join('; ')}`
          : !practicalResult.practicalStep
            ? 'Clean structure, language & member pronouns (template practical fallback)'
            : stepAstroCheckReason,
      },
    ],
    autoFixes: traceAutoFixes,
    model: writerModel,
    fallbackUsed: astroResult.fallbackUsed || engineFallbackUsed || !practicalResult.practicalStep,
    promptVersion: ASK_PROMPT_VERSION,
    tokensIn: askCostRec.totalInputTokens,
    tokensOut: askCostRec.totalOutputTokens,
    costUsd: askCostRec.totalCostUsd,
    firstChunkMs: astroResult.firstChunkMs,
    totalLatencyMs,
    offTopic: false,
    offTopicReason: null,
    safetyIntercepted: false,
    safetyRedirect: false,
    safetyKind: null,
    redirectReason: null,
    recordedAt: now.toISOString(),
  });

  const record: AskRecord = {
    id: `ask_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
    uid: input.uid,
    dateIst: todayIst,
    cacheKey,
    question: cleanedQuestion,
    normalizedQuestion,
    topic: intentResolution.topic,
    offTopic: false,
    offTopicReason: null,
    countedAgainstQuota: true,
    redirectMessage: null,
    answer: finalAnswer,
    factIds: finalAstro.factIds,
    pillar: resolvedPillar,
    citedUserData: isMemberTarget ? [] : (redactedPersonalContext?.citedUserData ?? []),
    language: effectiveReplyLanguage,
    source,
    inputSource: input.inputSource === 'chip' ? 'chip' : 'typed',
    writerModel,
    astroModel: finalAstroModel,
    practicalModel: finalPracticalStep ? finalPracticalModel : null,
    userRating: null,
    userRatingComment: null,
    userRatedAt: null,
    ...(closestQuestionMatched ? {closestQuestionMatched} : {}),
    ...(didYouMeanChips && didYouMeanChips.length > 0 ? {didYouMeanChips} : {}),
    ...(fallbackId ? {fallbackId} : {}),
    forProfileId: forProfileTarget.profileId,
    forProfileName: forProfileTarget.profileName,
    rulesArea,
    rulesModeUsed: effectiveRulesMode,
    matchedRuleIds: rulesEvaluation?.matchedRuleIds ?? [],
    latencyMs: totalLatencyMs,
    costUsd: askCostRec.totalCostUsd,
    answerTrace,
    createdAt: now.toISOString(),
  };

  await persistAskRecord(record);
  await consumePooledQuestionCredit(input.uid, now, effectivePhone).catch(() => {});
  const modelTokenBreakdown =
    askCostRec.models
      .map((m) => `${m.model}(in=${m.inputTokens},out=${m.outputTokens},usd=$${m.costUsd.toFixed(6)})`)
      .join(', ') || 'none';
  console.info(
    `[ask][cost] uid=${input.uid} dateIst=${todayIst} totalIn=${askCostRec.totalInputTokens} totalOut=${askCostRec.totalOutputTokens} costUsd=$${askCostRec.totalCostUsd.toFixed(6)} models=[${modelTokenBreakdown}]`
  );
  const state = await getAskState(input.uid, input.situation, now, stateOpts);

  return {
    quotaExceeded: false,
    cached: false,
    ask: record,
    state,
  };
}

export async function rateAskAnswer(
  uid: string,
  askId: string,
  rating: 'accurate' | 'partly' | 'not_really',
  comment = ''
): Promise<AskRecord> {
  if (rating !== 'accurate' && rating !== 'partly' && rating !== 'not_really') {
    throw new Error('Rating must be accurate, partly, or not_really.');
  }
  const userAsks = await loadUserAsks(uid);
  const existing = userAsks.find((a) => a.id === askId);
  if (!existing) {
    throw new Error('Ask answer not found.');
  }
  const cleanComment = comment.trim().slice(0, 300);
  const nowIso = new Date().toISOString();
  const updated: AskRecord = {
    ...existing,
    userRating: rating,
    userRatingComment: cleanComment || null,
    userRatedAt: nowIso,
  };
  await persistAskRecord(updated);
  if (updated.matchedRuleIds && updated.matchedRuleIds.length > 0) {
    await attributeAskFeedbackToRules({
      matchedRuleIds: updated.matchedRuleIds,
      rating,
    }).catch(() => {});
  }
  return updated;
}

export async function listAllAsks(): Promise<AskRecord[]> {
  const merged = new Map<string, AskRecord>();
  for (const item of asksMemory.values()) {
    merged.set(item.id, item);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('asks').get();
    for (const docSnap of snap.docs) {
      const data = docSnap.data() as AskRecord;
      const id = data.id || docSnap.id;
      const rec = {...data, id};
      merged.set(id, rec);
      asksMemory.set(id, rec);
    }
  } catch {
    // Graceful memory fallback
  }
  return Array.from(merged.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listUserAsks(uid: string): Promise<AskRecord[]> {
  return loadUserAsks(uid);
}

export async function deleteUserAsks(uid: string): Promise<void> {
  for (const [id, rec] of asksMemory.entries()) {
    if (rec.uid === uid) asksMemory.delete(id);
  }

  try {
    const db = getAdminDb();
    const snap = await db.collection('asks').where('uid', '==', uid).get();
    for (const d of snap.docs) await d.ref.delete();
  } catch {
    // Best-effort cleanup
  }
}

export function resetAsksMemoryForTest(): void {
  asksMemory.clear();
}

export const resetAskMemoryForTest = resetAsksMemoryForTest;

/**
 * Test-only helper to seed an in-memory / isolated-test-DB Ask record (strictly restricted to `qa_` UIDs).
 * Never touches live Firestore.
 */
export async function seedAskRecordInMemoryForTest(record: AskRecord): Promise<void> {
  if (!record.uid.startsWith('qa_')) {
    throw new Error('seedAskRecordInMemoryForTest is restricted to qa_ test UIDs only');
  }
  const cloned = structuredClone(record);
  asksMemory.set(cloned.id, cloned);
  if (isUsingIsolatedTestDb()) {
    await getAdminDb().collection('asks').doc(cloned.id).set(cloned, {merge: false});
  }
}

/**
 * Free inline follow-up on an existing Ask answer:
 * - Consumes ZERO quota
 * - Uses the configured fast Gemini model with strict maxOutputTokens: 150
 * - Skips Claude completely
 * - Runs global distress/safety check first
 */
export async function submitFreeFollowUp(
  params: {
    uid: string;
    askId: string;
    followUpQuestion: string;
    language?: LanguageCode;
    now?: Date;
  },
  hooks?: {
    geminiFastCaller?: JsonModelCaller;
    safetyFastModelCaller?: FastModelSafetyClassifierFn;
  }
): Promise<AskFreeFollowUpResponse> {
  const now = params.now ?? new Date();
  const cleanedQ = params.followUpQuestion.trim().replace(/\s+/g, ' ').slice(0, 220);
  if (!cleanedQ) {
    throw new Error('Please choose a follow-up question.');
  }

  const fallbackLang = normalizeLanguage(params.language);
  const safetyPre = await runPreLlmSafetyGate(cleanedQ, fallbackLang, {
    fastModelCaller: hooks?.safetyFastModelCaller,
    skipFastModel: !hooks?.safetyFastModelCaller && Boolean(hooks?.geminiFastCaller),
  });
  if (safetyPre.intercepted && safetyPre.kind) {
    const isCrisisOrMedical =
      safetyPre.kind === 'crisis_self_harm' || safetyPre.kind === 'medical_symptom';
    const narrowedKind: 'crisis_self_harm' | 'medical_symptom' | null = isCrisisOrMedical
      ? (safetyPre.kind as 'crisis_self_harm' | 'medical_symptom')
      : null;
    if (narrowedKind) {
      await logSafetyEvent(narrowedKind, now);
    }
    return {
      ok: true,
      askId: params.askId,
      reply: null,
      quotaUsed: false,
      safetyIntercepted: true,
      safetyKind: narrowedKind,
      safetyResponse: safetyPre.safetyResponse ?? null,
    };
  }

  const userAsks = await loadUserAsks(params.uid);
  const parent = userAsks.find((a) => a.id === params.askId);
  if (!parent || !parent.answer) {
    throw new Error('Original answer not found.');
  }

  // B5: Cap free follow-ups per Ask ID (default max 2) + enforce per-user AI safety cap
  const maxFollowUps = getMaxFollowUpsPerAsk();
  const prevFollowUpCount =
    typeof parent.followUpCount === 'number'
      ? parent.followUpCount
      : parent.answer.freeFollowUpReply
        ? 1
        : 0;
  if (prevFollowUpCount >= maxFollowUps) {
    throw new Error(`Follow-up limit reached (max ${maxFollowUps} per question).`);
  }
  await assertAiDailyCapAvailable({now, uid: params.uid});

  if (
    parent.matchedRuleIds &&
    parent.matchedRuleIds.length > 0 &&
    /\b(confused|didn'?t understand|samajh\s*nahi|unclear|kya\s*matlab|makes?\s*no\s*sense|not\s*clear)\b/i.test(
      cleanedQ
    )
  ) {
    void attributeAskFeedbackToRules({
      matchedRuleIds: parent.matchedRuleIds,
      confusedFollowUp: true,
    }).catch(() => {});
  }

  const replyLang = resolveAskReplyLanguage(cleanedQ, parent.language ?? fallbackLang);
  const langLabel =
    replyLang === 'hi'
      ? 'Hindi (Devanagari script only)'
      : replyLang === 'hinglish'
        ? 'natural Hinglish (Roman script only)'
        : 'clear warm English (zero Hindi/Devanagari)';

  // Part D: Include last 3 turns for the same profile + saved precision context answers
  const parentProfileId = parent.forProfileId || 'self';
  const profileTurns = userAsks
    .filter((a) => (a.forProfileId || 'self') === parentProfileId && !a.offTopic && a.answer !== null)
    .slice(0, 3);
  const savedCtx = await getPrecisionContextAnswers(params.uid, parentProfileId);
  const threeTurnSummary = buildThreeTurnContextSummary(profileTurns, savedCtx);

  const priorLead =
    parent.answer.v3?.shortAnswer?.lines ||
    parent.answer.elaborateSections?.directAnswer ||
    parent.answer.empathyLine ||
    parent.answer.whatIsHappening ||
    '';
  const priorBasis = parent.answer.kundliAadhar?.summaryLine || parent.answer.basedOnLine || '';

  const schema: Record<string, unknown> = {
    type: Type.OBJECT,
    properties: {
      reply: {type: Type.STRING},
    },
    required: ['reply'],
  };

  const sysPrompt = [
    'You are a thoughtful human astrologer giving ONE brief, practical follow-up on an existing reading. Never invent new planets, houses, dates, or statistics. Keep it warm, plain, zero fear, zero system jargon, strictly 2 to 3 short sentences.',
    buildHumanAstrologerStyleBlock(replyLang),
  ].join('\n\n');
  const usrPrompt = [
    `Original question: ${parent.question}`,
    `Original answer summary: ${priorLead.slice(0, 320)}`,
    `Chart basis: ${priorBasis.slice(0, 200)}`,
    ...(threeTurnSummary.lastThreeTurns.length > 0
      ? [
          `Recent turns for this profile: ${JSON.stringify(threeTurnSummary.lastThreeTurns).slice(0, 500)}`,
        ]
      : []),
    ...(threeTurnSummary.savedContextLines.length > 0
      ? [`Saved profile context: ${threeTurnSummary.savedContextLines.join('; ').slice(0, 260)}`]
      : []),
    `User's free follow-up: ${cleanedQ}`,
    `Reply STRICTLY in ${langLabel} in 2 to 3 short sentences (under 75 words). Return ONLY JSON: { "reply": "..." }.`,
  ].join('\n');

  const fastRun = await runGeminiAstroJson({
    systemPrompt: sysPrompt,
    userPrompt: usrPrompt,
    maxOutputTokens: 150,
    strictMaxOutputTokens: true,
    preferFastOnly: true,
    geminiSchema: schema,
    geminiCaller: hooks?.geminiFastCaller,
  });

  const modelUsed = fastRun.model || getGeminiFastModel();
  let replyText = '';
  if (fastRun.parsed && typeof fastRun.parsed === 'object' && 'reply' in fastRun.parsed) {
    const raw = (fastRun.parsed as {reply?: unknown}).reply;
    if (typeof raw === 'string') {
      replyText = raw.replace(/\s+/g, ' ').trim().slice(0, 520);
    }
  }

  // Validate follow-up reply language: regenerate once, then translate failed field, logging category-only
  if (replyText && !validateModelOutputLanguage(replyText, replyLang).valid) {
    logLanguageValidationFailure('ask_followup', replyLang, 'initial');
    const retryRun = await runGeminiAstroJson({
      systemPrompt: sysPrompt,
      userPrompt: `${usrPrompt}\nCRITICAL: Your previous draft used the wrong language. Rewrite it STRICTLY in ${langLabel}.`,
      maxOutputTokens: 150,
      strictMaxOutputTokens: true,
      preferFastOnly: true,
      geminiSchema: schema,
      geminiCaller: hooks?.geminiFastCaller,
    });
    const retryRaw =
      retryRun.parsed && typeof retryRun.parsed === 'object' && 'reply' in retryRun.parsed
        ? (retryRun.parsed as {reply?: unknown}).reply
        : null;
    if (typeof retryRaw === 'string' && validateModelOutputLanguage(retryRaw, replyLang).valid) {
      replyText = retryRaw.replace(/\s+/g, ' ').trim().slice(0, 520);
    } else {
      logLanguageValidationFailure('ask_followup', replyLang, 'retry');
      const sourceForTranslate = typeof retryRaw === 'string' && retryRaw.trim() ? retryRaw : replyText;
      const translated = await translateFailedFieldsWithGemini({reply: sourceForTranslate}, replyLang);
      if (translated?.reply && validateModelOutputLanguage(translated.reply, replyLang).valid) {
        replyText = translated.reply.replace(/\s+/g, ' ').trim().slice(0, 520);
      } else {
        logLanguageValidationFailure('ask_followup', replyLang, 'translate');
        replyText = '';
      }
    }
  }

  if (!replyText) {
    replyText =
      replyLang === 'hi'
        ? `इस जवाब के अनुसार अभी सबसे सुरक्षित शुरुआत एक छोटे, स्पष्ट कदम से करना है और ${parent.answer.colorTimeline?.[0]?.windowLabel || 'अगले अच्छे समय'} में मुख्य निर्णय लेना है।`
        : replyLang === 'en'
          ? `Building on this reading, start with one low-risk preparation step this week and anchor your main commitment inside ${parent.answer.colorTimeline?.[0]?.windowLabel || 'your next good window'}.`
          : `Is reading ke hisaab se sabse safe pehla step yeh hai ki is hafte chhoti taiyaari pakki karein aur main move ${parent.answer.colorTimeline?.[0]?.windowLabel || 'agle achhe samay'} mein karein.`;
  }

  if (fastRun.inputTokens > 0 || fastRun.outputTokens > 0) {
    recordAskQuestionCost({
      uid: params.uid,
      dateIst: getIstDateString(now),
      calls: [
        {
          model: modelUsed,
          inputTokens: fastRun.inputTokens,
          outputTokens: fastRun.outputTokens,
        },
      ],
      now,
    });
  }

  const followUpReply = {
    question: cleanedQ,
    reply: replyText,
    model: modelUsed,
    createdAt: now.toISOString(),
  };

  const updated: AskRecord = {
    ...parent,
    followUpCount: prevFollowUpCount + 1,
    answer: {
      ...parent.answer,
      freeFollowUpReply: followUpReply,
    },
  };
  await persistAskRecord(updated);

  return {
    ok: true,
    askId: parent.id,
    reply: followUpReply,
    quotaUsed: false,
  };
}

