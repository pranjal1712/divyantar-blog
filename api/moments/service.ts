import crypto from 'crypto';
import {DateTime} from 'luxon';
import {z} from 'zod';
import type {ChartInput} from '../../src/types/chart.ts';
import type {ConfidenceLevel, PillarKey} from '../../src/types/compass.ts';
import type {
  LanguageCode,
  MomentOutcome,
  TodayMomentEventType,
  TodayMomentRecord,
} from '../../src/types/divtara.ts';
import {buildChartInBrief} from '../../src/lib/chartInBrief.ts';
import {getClaudeModel, getGeminiModel} from '../ai/config.ts';
import {recordAiUsage} from '../ai/costControl.ts';
import {recordLatency} from '../ai/latency.ts';
import {resolveUserChart} from '../chart/resolveUserChart.ts';
import {getPillarLocalizedName, isPillarKey} from '../compass/pillars.ts';
import {evaluatePillarWindows, evaluateTodayWindow} from '../compass/rulesEngine.ts';
import {getContentBundle} from '../content/store.ts';
import {isWindowFutureInIst} from '../../src/lib/istTime.ts';
import {getIstDateString} from '../daily/ist.ts';
import {getOrCreateDailyPayload} from '../daily/payloadService.ts';
import {
  containsPastTodayTimeRecommendation,
  formatIstCurrentClock,
  isEventTimePastTodayIst,
  resolveFutureSlotForFocus,
} from '../timing/futureIst.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {
  buildLanguageInstructionBlock,
  normalizeLanguage,
} from '../guidance/language.ts';
import {
  findBannedGenericPhrases,
  runClaudePracticalJson,
  runGeminiAstroJson,
  type JsonModelCaller,
} from '../guidance/guideVoice.ts';
import {getUserProfileAdmin} from '../onboarding/service.ts';
import {
  getOrRebuildPersonalContext,
  rebuildPersonalContext,
  redactPersonalContextForLlm,
} from '../personalContext/service.ts';
import {scanTextSafety} from '../packs/safety.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';

export const TODAY_MOMENT_EVENT_TYPES = [
  'important_meeting',
  'promotion_talk',
  'interview',
  'investment_decision',
  'family_conversation',
  'travel',
  'doctor_visit',
  'something_else',
] as const;

export const MOMENT_EVENT_META: Record<
  TodayMomentEventType,
  {label: string; shortPushName: string; defaultArea: PillarKey}
> = {
  important_meeting: {
    label: 'Important meeting',
    shortPushName: 'meeting',
    defaultArea: 'dharma',
  },
  promotion_talk: {
    label: 'Promotion / appraisal talk',
    shortPushName: 'appraisal talk',
    defaultArea: 'dharma',
  },
  interview: {
    label: 'Interview',
    shortPushName: 'interview',
    defaultArea: 'dharma',
  },
  investment_decision: {
    label: 'Investment decision',
    shortPushName: 'investment decision',
    defaultArea: 'artha',
  },
  family_conversation: {
    label: 'Family conversation',
    shortPushName: 'family conversation',
    defaultArea: 'kama',
  },
  travel: {
    label: 'Travel',
    shortPushName: 'travel',
    defaultArea: 'moksha',
  },
  doctor_visit: {
    label: 'Doctor visit',
    shortPushName: 'doctor visit',
    defaultArea: 'swasthya',
  },
  something_else: {
    label: 'Something else',
    shortPushName: 'today’s moment',
    defaultArea: 'dharma',
  },
};

const VALID_PILLARS = ['dharma', 'artha', 'kama', 'moksha', 'swasthya'] as const;
const VALID_LANGUAGES = ['en', 'hinglish', 'hi'] as const;
const VALID_OUTCOMES = ['went_well', 'okay', 'not_great'] as const;

const HH_MM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const createMomentSchema = z
  .object({
    eventType: z.enum(TODAY_MOMENT_EVENT_TYPES),
    customText: z
      .string()
      .optional()
      .transform((v) => (typeof v === 'string' ? v.trim().slice(0, 140) : '')),
    eventTime: z
      .string()
      .trim()
      .nullable()
      .optional()
      .transform((v) => (v && v.length > 0 ? v : null)),
    area: z.enum(VALID_PILLARS).optional(),
    language: z.enum(VALID_LANGUAGES).optional(),
    chartInput: z.unknown().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.eventType === 'something_else' && data.customText.length < 2) {
      ctx.addIssue({
        code: 'custom',
        path: ['customText'],
        message: 'Tell us briefly what is happening today (at least 2 characters).',
      });
    }
    if (data.eventTime !== null && !HH_MM_RE.test(data.eventTime)) {
      ctx.addIssue({
        code: 'custom',
        path: ['eventTime'],
        message: 'Please enter a valid time in HH:MM format (24-hour).',
      });
    }
  });

export const momentOutcomeSchema = z.object({
  outcome: z.enum(VALID_OUTCOMES),
  note: z
    .string()
    .optional()
    .transform((v) => (typeof v === 'string' ? v.trim().slice(0, 200) : '')),
});

const momentsMemory = new Map<string, TodayMomentRecord>();

function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).length;
}

/**
 * Compactly keeps one complete sentence without ever slicing mid-sentence.
 */
function keepCleanSentence(text: string, maxChars: number): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  if (cleaned.length <= maxChars) return cleaned;
  const sentences = cleaned.match(/[^.!?।]+[.!?।]?/g) ?? [cleaned];
  let out = '';
  for (const s of sentences) {
    const candidate = out ? `${out} ${s.trim()}` : s.trim();
    if (candidate.length <= maxChars) {
      out = candidate;
    } else {
      break;
    }
  }
  return out || sentences[0].trim();
}

export function getShortMomentPushName(moment: Pick<TodayMomentRecord, 'eventType' | 'customText' | 'eventLabel'>): string {
  if (moment.eventType === 'something_else') {
    return 'today’s moment';
  }
  return MOMENT_EVENT_META[moment.eventType]?.shortPushName ?? 'today’s event';
}

function buildDeterministicHourWindow(params: {
  area: PillarKey;
  eventTime: string | null;
  strength: 'supportive' | 'steady' | 'lower-energy';
  now: Date;
  language: LanguageCode;
  futureBestSlot?: string;
  bestHourIsToday?: boolean;
}): {bestWindow: string; timingSummary: string; rolledToFutureDay: boolean} {
  const istNow = DateTime.fromJSDate(params.now, {zone: 'utc'}).setZone('Asia/Kolkata');
  const defaultFutureSlot = resolveFutureSlotForFocus({
    focus: params.area,
    language: params.language,
    now: params.now,
  });

  if (params.eventTime && HH_MM_RE.test(params.eventTime)) {
    const [hh, mm] = params.eventTime.split(':').map(Number);
    const eventPassed = isEventTimePastTodayIst(params.eventTime, params.now) || istNow.hour >= 21;

    if (eventPassed) {
      const nextWin = params.futureBestSlot
        ? /\bIST\b/i.test(params.futureBestSlot)
          ? params.futureBestSlot
          : `${params.futureBestSlot} IST`
        : `${defaultFutureSlot.displaySlot} IST`;
      const summary =
        params.language === 'hi'
          ? `आज का यह समय बीत चुका है — अगला स्पष्ट समय ${nextWin} रहेगा।`
          : params.language === 'hinglish'
            ? `Aaj ka yeh slot nikal chuka hai — agla clear window ${nextWin} rahega.`
            : `That time has already passed today — your next clear window is ${nextWin}.`;
      return {bestWindow: nextWin, timingSummary: summary, rolledToFutureDay: true};
    }

    const startDt = DateTime.fromObject(
      {year: istNow.year, month: istNow.month, day: istNow.day, hour: hh, minute: mm},
      {zone: 'Asia/Kolkata'}
    );
    const prepDt = startDt.minus({minutes: 20});
    const endDt = startDt.plus({minutes: 60});
    const formatted = `${startDt.toFormat('h:mm a')} – ${endDt.toFormat('h:mm a')} IST`;
    const toneLine =
      params.strength === 'supportive'
        ? `Today’s planetary rhythm supports your ${startDt.toFormat('h:mm a')} slot; pause at ${prepDt.toFormat('h:mm a')} to settle your main point.`
        : params.strength === 'lower-energy'
          ? `Energy is slower around ${startDt.toFormat('h:mm a')}; keep the pace unhurried and avoid rushing final sign-offs.`
          : `Steady timing around ${startDt.toFormat('h:mm a')}; clear preparation before ${prepDt.toFormat('h:mm a')} helps it go smoothly.`;
    return {bestWindow: formatted, timingSummary: toneLine, rolledToFutureDay: false};
  }

  const rawBest = params.futureBestSlot || defaultFutureSlot.displaySlot;
  const bestWindow = /\bIST\b/i.test(rawBest) ? rawBest : `${rawBest} IST`;
  const rolledToFutureDay =
    params.bestHourIsToday === false || !defaultFutureSlot.isToday;

  if (rolledToFutureDay) {
    const timingSummary =
      params.language === 'hi'
        ? `आज का समय बीत चुका है — अगला शांत और स्पष्ट समय ${bestWindow} है।`
        : params.language === 'hinglish'
          ? `Aaj ka window nikal chuka hai — agla clear pocket ${bestWindow} hai.`
          : `Today’s window has passed — your next clear pocket is ${bestWindow}.`;
    return {bestWindow, timingSummary, rolledToFutureDay: true};
  }

  const timingSummary =
    params.strength === 'supportive'
      ? `Today carries a supportive window (${bestWindow}) for moving this forward calmly.`
      : params.strength === 'lower-energy'
        ? `Today is quieter; use ${bestWindow} to listen, clarify facts, and avoid rushed commitments.`
        : `Today is steady; ${bestWindow} offers the clearest pocket for a focused conversation.`;
  return {bestWindow, timingSummary, rolledToFutureDay: false};
}

function buildFallbackPracticalBullets(params: {
  eventType: TodayMomentEventType;
  eventLabel: string;
  customText?: string;
  area: PillarKey;
  language: LanguageCode;
}): {whatToThink: string; whatToSay: string; whatToAvoid: string} {
  if (params.eventType === 'something_else') {
    const cleanCustom = (params.customText || params.eventLabel || '').trim();
    const wordCount = cleanCustom ? cleanCustom.split(/\s+/).length : 0;
    const isVeryBriefOrVague = wordCount <= 2 || cleanCustom.length < 10;

    if (params.language === 'hi') {
      if (isVeryBriefOrVague) {
        return {
          whatToThink: 'थोड़ा और संदर्भ मदद करेगा — आज इस स्थिति से आप सबसे पहले क्या स्पष्ट परिणाम चाहते हैं?',
          whatToSay: '"मैं एक कदम रुककर सबसे ज़रूरी बात पहले स्पष्ट करना चाहता/चाहती हूँ।"',
          whatToAvoid: 'अस्पष्ट स्थिति में जल्दबाज़ी से कोई बड़ा वादा करना।',
        };
      }
      return {
        whatToThink: 'सब कुछ एक साथ सुलझाने के बजाय आज केवल एक मुख्य बात पर ध्यान दें।',
        whatToSay: '"आइए इसे शांति से एक-एक कदम में समझते हैं — अभी सबसे ज़रूरी क्या है?"',
        whatToAvoid: 'दबाव में तुरंत निर्णय लेना या खुद पर अनावश्यक बोझ डालना।',
      };
    }
    if (params.language === 'hinglish') {
      if (isVeryBriefOrVague) {
        return {
          whatToThink: 'Thoda aur context helpful hoga — aaj is baat se aap sabse pehle kya clear outcome chahte hain?',
          whatToSay: '"Main ek minute ruk kar sabse zaroori cheez pehle clear karna chahta/chahti hoon."',
          whatToAvoid: 'Bina clarity ke jaldi mein koi bada commitment dena.',
        };
      }
      return {
        whatToThink: 'Sab kuch ek saath suljhane ke bajaye aaj sirf ek clear priority par focus rakhein.',
        whatToSay: '"Chaliye isse aaram se ek-ek step mein dekhte hain — abhi sabse zaroori kya hai?"',
        whatToAvoid: 'Pressure mein turant haan kehna ya khud ko exhaust karna.',
      };
    }

    if (isVeryBriefOrVague) {
      return {
        whatToThink: 'A little more context would help — what is the one outcome you want most from this today?',
        whatToSay: '"Let me pause for a moment and clarify what matters most here before deciding."',
        whatToAvoid: 'Rushing into a commitment before you feel clear on what you actually want.',
      };
    }
    return {
      whatToThink: 'Focus on one clear intention for this moment instead of trying to settle everything at once.',
      whatToSay: '"Let’s take this one step at a time — what feels most important to handle first?"',
      whatToAvoid: 'Overloading yourself or saying yes under pressure before you feel ready.',
    };
  }

  if (params.language === 'hi') {
    return {
      whatToThink: `${params.eventLabel} में स्पष्टता को गति से अधिक महत्व दें।`,
      whatToSay: '"मैं सभी मुख्य बिंदु स्पष्ट रूप से समझकर अगला कदम तय करना चाहता/चाहती हूँ।"',
      whatToAvoid: 'दबाव में तुरंत हां कहना या अधूरी जानकारी पर निर्णय लेना।',
    };
  }
  if (params.language === 'hinglish') {
    return {
      whatToThink: `${params.eventLabel} mein speed se zyada clarity aur calm facts par focus rakhein.`,
      whatToSay: '"Main key points aur next steps clear karke aage badhna chahta/chahti hoon."',
      whatToAvoid: 'Jaldbaazi mein commitment dena ya bina poore details ke haan kehna.',
    };
  }

  switch (params.eventType) {
    case 'promotion_talk':
      return {
        whatToThink: 'Anchor the talk on 2 measurable outcomes you delivered and the scope you want next.',
        whatToSay: '"Here are two results I led recently — what exact milestones unlock the next band?"',
        whatToAvoid: 'Comparing yourself to teammates or accepting a vague timeline without a follow-up date.',
      };
    case 'interview':
      return {
        whatToThink: 'Treat it as a two-way check on role clarity, team rhythm, and real expectations.',
        whatToSay: '"What would make the first 90 days in this role clearly successful for you?"',
        whatToAvoid: 'Over-explaining past friction or giving a salary number before knowing full role scope.',
      };
    case 'investment_decision':
      return {
        whatToThink: 'Check downside liquidity, lock-in, and your real monthly buffer before upside.',
        whatToSay: '"Please share the exact fee schedule, exit terms, and worst-case downside in writing."',
        whatToAvoid: 'Signing on same-day urgency or stretching money needed for family obligations.',
      };
    case 'family_conversation':
      return {
        whatToThink: 'Aim to be understood calmly rather than winning every point in one sitting.',
        whatToSay: '"I care about keeping peace between us — can we agree on one practical step this week?"',
        whatToAvoid: 'Bringing up old grievances or forcing an instant answer when emotions run high.',
      };
    case 'travel':
      return {
        whatToThink: 'Build a 30-minute buffer around departures so small delays do not raise stress.',
        whatToSay: '"I’m keeping an extra buffer so we arrive unhurried — let’s confirm pickup timing now."',
        whatToAvoid: 'Packing tight back-to-back commitments right after arrival.',
      };
    case 'doctor_visit':
      return {
        whatToThink: 'Write down your top 3 symptoms, timeline, and current medicines before stepping in.',
        whatToSay: '"What should we rule out first, and what warning signs mean I should follow up sooner?"',
        whatToAvoid: 'Downplaying how tired or uncomfortable you feel, or leaving without written next steps.',
      };
    case 'important_meeting':
    default:
      return {
        whatToThink: 'Decide the one outcome you want from this meeting before it begins.',
        whatToSay: '"Before we wrap, can we confirm who owns the next step and by which date?"',
        whatToAvoid: 'Leaving key terms verbal or agreeing to scope you have not verified yet.',
      };
  }
}

export async function createTodayMoment(params: {
  uid: string;
  input: unknown;
  now?: Date;
  geminiCaller?: JsonModelCaller;
  claudeCaller?: JsonModelCaller;
  claudeFastCaller?: JsonModelCaller;
}): Promise<
  | {ok: true; moment: TodayMomentRecord; persistedToFirestore: boolean}
  | {ok: false; statusCode: 400; code: 'VALIDATION_ERROR'; error: string}
> {
  const parsed = createMomentSchema.safeParse(params.input ?? {});
  if (!parsed.success) {
    return {
      ok: false,
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Please check your moment details.',
    };
  }

  const startedAt = Date.now();
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();
  const dateIst = getIstDateString(now);
  const data = parsed.data;

  const [profile, personalCtx, {bundle}] = await Promise.all([
    getUserProfileAdmin(params.uid),
    getOrRebuildPersonalContext(params.uid),
    getContentBundle(false),
  ]);

  const lang = normalizeLanguage(data.language ?? profile?.language ?? personalCtx.preferredLanguage);
  const meta = MOMENT_EVENT_META[data.eventType];
  const area: PillarKey =
    data.area && isPillarKey(data.area)
      ? data.area
      : profile?.activeHomeTab ?? personalCtx.primaryFocus ?? meta.defaultArea;
  const areaLabel = getPillarLocalizedName(area, lang);
  const eventLabel =
    data.eventType === 'something_else' && data.customText
      ? data.customText
      : meta.label;

  // 1) Deterministic astrology facts ONLY from the single canonical chart resolver (shared with Ask)
  let moonSign = 'Unknown';
  let mainPeriod = 'Steady cycle';
  let subPeriod = '';

  const computedChart = await resolveUserChart({
    uid: params.uid,
    dateIst,
    chartInput: (data.chartInput as ChartInput | undefined) ?? null,
    profile,
  });

  if (computedChart) {
    const brief = buildChartInBrief(computedChart.chartFacts);
    moonSign = brief.moonSign || 'Unknown';
    mainPeriod = brief.currentMainPeriod.untilLabel
      ? `${brief.currentMainPeriod.lord} until ${brief.currentMainPeriod.untilLabel}`
      : brief.currentMainPeriod.lord || 'Steady cycle';
    subPeriod = brief.currentSubPeriod.untilLabel
      ? `${brief.currentSubPeriod.lord} until ${brief.currentSubPeriod.untilLabel}`
      : brief.currentSubPeriod.lord || '';
  }

  const pillarWindows = evaluatePillarWindows({
    chart: computedChart,
    personalContext: personalCtx,
    bundle,
    language: lang,
    now,
  });
  const areaWindow = pillarWindows.find((w) => w.pillar === area) ?? pillarWindows[0];
  const todaySummary = evaluateTodayWindow({
    chart: computedChart,
    personalContext: personalCtx,
    pillarWindows,
    dateIst,
    language: lang,
    pillarOverride: area,
  });

  const dailyPayload = await getOrCreateDailyPayload({
    uid: params.uid,
    focus: area,
    language: lang,
    chart: computedChart,
    personalContext: personalCtx,
    now,
  });

  const currentTimeIst = formatIstCurrentClock(now, lang);
  const detHour = buildDeterministicHourWindow({
    area,
    eventTime: data.eventTime,
    strength: dailyPayload.windowStrength ?? areaWindow?.strength ?? todaySummary.strength,
    now,
    language: lang,
    futureBestSlot: dailyPayload.bestHour,
    bestHourIsToday: dailyPayload.bestHourIsToday,
  });
  const alignedBestHour = detHour.bestWindow;
  const confidence: ConfidenceLevel = dailyPayload.confidence ?? areaWindow?.confidence ?? todaySummary.confidence;
  const detBasedOn = areaWindow?.basisLine || todaySummary.basisLine;

  const redactedCtx = redactPersonalContextForLlm(personalCtx);
  const contextOneLiner = personalCtx.userContextOneLiner || '';

  // 2) STRICT MODEL SPLIT:
  //    (A) GEMINI ONLY -> timingSummary, bestWindow, basedOn (never practical advice)
  //    (B) CLAUDE ONLY -> whatToThink, whatToSay, whatToAvoid (never astro facts/dates)
  const astroSystem = [
    'You are Divyantar’s calm astrological timing narrator.',
    'STRICT BOUNDARY: Write ONLY the astrological timing and best window for today’s event.',
    'NEVER write practical advice, scripts, or action steps.',
    'NEVER invent dates, planets, or astrological calculations — use ONLY the deterministic facts provided.',
    `STRICT FUTURE-ONLY IST RULE: Current time is ${currentTimeIst}. Every day or hour in bestWindow and timingSummary MUST be strictly in the FUTURE in IST — NEVER recommend a time today that has already passed. Use suggestedBestWindow when today’s window has passed.`,
    'NEVER use fear language (danger, doomed, cursed, guaranteed, bad luck) or Sanskrit jargon.',
    'Keep timingSummary to ONE calm sentence (<= 22 words), bestWindow concise (<= 10 words), basedOn <= 14 words.',
    buildLanguageInstructionBlock(lang),
    'Return ONLY JSON: {"timingSummary": "...", "bestWindow": "...", "basedOn": "..."}',
  ].join('\n');

  const astroUser = JSON.stringify({
    dateIst,
    currentTimeIst,
    area: areaLabel,
    event: eventLabel,
    eventTimeIst: data.eventTime ?? 'not specified',
    deterministicTiming: {
      moonSign,
      currentMainPeriod: mainPeriod,
      currentSubPeriod: subPeriod,
      areaWindowStrength: areaWindow?.strength ?? todaySummary.strength,
      confidence,
      suggestedBestWindow: alignedBestHour,
      rolledToFutureDay: detHour.rolledToFutureDay,
      basisLine: detBasedOn,
      factors: areaWindow?.deterministicFactors ?? todaySummary.deterministicFactors,
    },
  });

  const practicalSystem = [
    'You are Divyantar’s grounded practical guide.',
    'STRICT BOUNDARY: Write ONLY 3 short, concrete practical bullets for today’s event:',
    '- whatToThink (<= 16 words, calm mental frame)',
    '- whatToSay (<= 18 words, one exact natural line in quotes they can actually say)',
    '- whatToAvoid (<= 15 words, one concrete mistake to skip)',
    ...(data.eventType === 'something_else'
      ? [
          'CUSTOM EVENT ("Something else"): Tailor all 3 bullets directly to the user’s exact text. NEVER assume a corporate/work meeting, never say "this meeting" or "who owns the next step". If the user’s text is too brief or ambiguous, ask one gentle clarifying question inside whatToThink.',
        ]
      : []),
    'NEVER write astrological facts, planet names, dashas, transits, or timing windows.',
    'NEVER invent facts the user did not share. NEVER use generic clichés ("be patient", "stay positive").',
    'NEVER use fear or guarantee words. Ground subtly in the user’s real context if relevant.',
    buildLanguageInstructionBlock(lang),
    'Return ONLY compact JSON: {"whatToThink": "...", "whatToSay": "...", "whatToAvoid": "..."}',
  ].join('\n');

  const practicalUser = JSON.stringify({
    area: areaLabel,
    event: eventLabel,
    eventTimeIst: data.eventTime ?? 'not specified',
    timingTone: areaWindow?.strength ?? todaySummary.strength,
    userContext: redactedCtx,
    userContextOneLiner: contextOneLiner,
  });

  const [astroRes, practicalRes] = await Promise.all([
    runGeminiAstroJson({
      systemPrompt: astroSystem,
      userPrompt: astroUser,
      maxOutputTokens: 320,
      geminiSchema: {
        type: 'object',
        properties: {
          timingSummary: {type: 'string'},
          bestWindow: {type: 'string'},
          basedOn: {type: 'string'},
        },
        required: ['timingSummary', 'bestWindow', 'basedOn'],
      },
      geminiCaller: params.geminiCaller,
    }),
    runClaudePracticalJson({
      systemPrompt: practicalSystem,
      userPrompt: practicalUser,
      maxTokens: 380,
      preferFastOnly: true,
      claudeCaller: params.claudeCaller,
      claudeFastCaller: params.claudeFastCaller,
    }),
  ]);

  if (astroRes.provider === 'gemini' && astroRes.model) {
    recordAiUsage({
      feature: 'today_moment_astro',
      provider: 'gemini',
      model: astroRes.model,
      inputTokens: astroRes.inputTokens,
      outputTokens: astroRes.outputTokens,
      uid: params.uid,
    }).catch(() => {});
  }
  if (practicalRes.provider === 'claude' && practicalRes.model) {
    recordAiUsage({
      feature: 'today_moment_practical',
      provider: 'claude',
      model: practicalRes.model,
      inputTokens: practicalRes.inputTokens,
      outputTokens: practicalRes.outputTokens,
      uid: params.uid,
    }).catch(() => {});
  }

  // Validate Gemini astro output
  const astroObj =
    astroRes.parsed && typeof astroRes.parsed === 'object'
      ? (astroRes.parsed as Record<string, unknown>)
      : null;
  const candidateTiming =
    typeof astroObj?.timingSummary === 'string'
      ? keepCleanSentence(astroObj.timingSummary, 160)
      : '';
  const candidateBestWindow =
    typeof astroObj?.bestWindow === 'string'
      ? astroObj.bestWindow.replace(/\s+/g, ' ').trim().slice(0, 64)
      : '';
  const candidateBasedOn =
    typeof astroObj?.basedOn === 'string'
      ? keepCleanSentence(astroObj.basedOn, 110)
      : '';

  const candidateBestWindowFuture =
    candidateBestWindow.length >= 4 &&
    isWindowFutureInIst(candidateBestWindow, now) &&
    !containsPastTodayTimeRecommendation(candidateBestWindow, now).hasPastTime;
  const candidateTimingFuture = !containsPastTodayTimeRecommendation(candidateTiming, now).hasPastTime;

  const astroSafe =
    candidateTiming.length >= 12 &&
    scanTextSafety({
      timingSummary: candidateTiming,
      bestWindow: candidateBestWindow,
      basedOn: candidateBasedOn,
    }).length === 0;

  const timingSummary =
    astroSafe && candidateTimingFuture && !detHour.rolledToFutureDay
      ? candidateTiming
      : astroSafe && candidateTimingFuture && candidateBestWindowFuture
        ? candidateTiming
        : detHour.timingSummary;
  const bestWindow =
    astroSafe && candidateBestWindowFuture ? candidateBestWindow : alignedBestHour;
  const basedOn = astroSafe && candidateBasedOn.length >= 8 ? candidateBasedOn : detBasedOn;

  // Validate Claude practical output
  const fallbackPractical = buildFallbackPracticalBullets({
    eventType: data.eventType,
    eventLabel,
    customText: data.customText,
    area,
    language: lang,
  });
  const pracObj =
    practicalRes.parsed && typeof practicalRes.parsed === 'object'
      ? (practicalRes.parsed as Record<string, unknown>)
      : null;
  const candThink =
    typeof pracObj?.whatToThink === 'string' ? keepCleanSentence(pracObj.whatToThink, 130) : '';
  const candSay =
    typeof pracObj?.whatToSay === 'string' ? keepCleanSentence(pracObj.whatToSay, 140) : '';
  const candAvoid =
    typeof pracObj?.whatToAvoid === 'string' ? keepCleanSentence(pracObj.whatToAvoid, 120) : '';

  const practicalCombined = `${candThink} ${candSay} ${candAvoid}`;
  const practicalSafe =
    candThink.length >= 10 &&
    candSay.length >= 10 &&
    candAvoid.length >= 10 &&
    scanTextSafety({whatToThink: candThink, whatToSay: candSay, whatToAvoid: candAvoid}).length ===
      0 &&
    findBannedGenericPhrases(practicalCombined).length === 0;

  let whatToThink = practicalSafe ? candThink : fallbackPractical.whatToThink;
  let whatToSay = practicalSafe ? candSay : fallbackPractical.whatToSay;
  let whatToAvoid = practicalSafe ? candAvoid : fallbackPractical.whatToAvoid;

  // Enforce compact <= ~90 words across timingSummary + 3 bullets (never slicing mid-sentence)
  const totalWords = countWords(`${timingSummary} ${whatToThink} ${whatToSay} ${whatToAvoid}`);
  if (totalWords > 90) {
    whatToThink = keepCleanSentence(whatToThink, 95);
    whatToSay = keepCleanSentence(whatToSay, 105);
    whatToAvoid = keepCleanSentence(whatToAvoid, 90);
  }

  const id = `mom_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const record: TodayMomentRecord = {
    id,
    uid: params.uid,
    dateIst,
    area,
    eventType: data.eventType,
    eventLabel,
    customText: data.customText,
    eventTime: data.eventTime,
    timingSummary,
    bestWindow,
    confidence,
    basedOn,
    whatToThink,
    whatToSay,
    whatToAvoid,
    ...(contextOneLiner ? {userContextCue: contextOneLiner} : {}),
    astroModel: astroRes.model || getGeminiModel(),
    practicalModel: practicalRes.model || getClaudeModel(),
    outcome: null,
    outcomeNote: null,
    outcomeAt: null,
    followUpPushSentAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  let persisted = false;
  try {
    const db = getAdminDb();
    await db.collection('moments').doc(id).set(record, {merge: false});
    recordFirestoreWriteSuccess();
    persisted = true;
  } catch (err) {
    handleFirestoreWriteError('moments.create', err);
  }
  momentsMemory.set(id, record);

  rebuildPersonalContext(params.uid).catch(() => {});
  recordLatency('moment', Date.now() - startedAt);

  return {ok: true, moment: record, persistedToFirestore: persisted};
}

export async function listTodayMoments(
  uid: string,
  dateIst: string = getIstDateString()
): Promise<TodayMomentRecord[]> {
  const results = new Map<string, TodayMomentRecord>();
  try {
    const db = getAdminDb();
    const snap = await db.collection('moments').where('uid', '==', uid).limit(40).get();
    for (const doc of snap.docs) {
      const rec = doc.data() as TodayMomentRecord;
      if (rec && rec.uid === uid && rec.dateIst === dateIst) {
        results.set(rec.id, rec);
        momentsMemory.set(rec.id, rec);
      }
    }
  } catch {
    // fallback to memory
  }
  for (const rec of momentsMemory.values()) {
    if (rec.uid === uid && rec.dateIst === dateIst) {
      results.set(rec.id, rec);
    }
  }
  return Array.from(results.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listRecentMoments(
  uid: string,
  limit = 10
): Promise<TodayMomentRecord[]> {
  const results = new Map<string, TodayMomentRecord>();
  try {
    const db = getAdminDb();
    const snap = await db.collection('moments').where('uid', '==', uid).limit(40).get();
    for (const doc of snap.docs) {
      const rec = doc.data() as TodayMomentRecord;
      if (rec && rec.uid === uid) {
        results.set(rec.id, rec);
        momentsMemory.set(rec.id, rec);
      }
    }
  } catch {
    // fallback to memory
  }
  for (const rec of momentsMemory.values()) {
    if (rec.uid === uid) {
      results.set(rec.id, rec);
    }
  }
  return Array.from(results.values())
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit);
}

export async function updateMomentOutcome(params: {
  uid: string;
  momentId: string;
  input: unknown;
  now?: Date;
}): Promise<
  | {ok: true; moment: TodayMomentRecord; persistedToFirestore: boolean}
  | {ok: false; statusCode: 400 | 403 | 404; code: string; error: string}
> {
  const parsed = momentOutcomeSchema.safeParse(params.input ?? {});
  if (!parsed.success) {
    return {
      ok: false,
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Please choose how it went.',
    };
  }

  let existing: TodayMomentRecord | null = momentsMemory.get(params.momentId) ?? null;
  if (!existing) {
    try {
      const db = getAdminDb();
      const snap = await db.collection('moments').doc(params.momentId).get();
      if (snap.exists) {
        existing = snap.data() as TodayMomentRecord;
      }
    } catch {
      // memory fallback
    }
  }

  if (!existing) {
    return {ok: false, statusCode: 404, code: 'NOT_FOUND', error: 'Moment not found.'};
  }
  if (existing.uid !== params.uid) {
    return {ok: false, statusCode: 403, code: 'FORBIDDEN', error: 'You cannot update this moment.'};
  }

  const nowIso = (params.now ?? new Date()).toISOString();
  const updated: TodayMomentRecord = {
    ...existing,
    outcome: parsed.data.outcome as MomentOutcome,
    outcomeNote: parsed.data.note || null,
    outcomeAt: nowIso,
    updatedAt: nowIso,
  };

  let persisted = false;
  try {
    const db = getAdminDb();
    await db
      .collection('moments')
      .doc(params.momentId)
      .set(
        {
          outcome: updated.outcome,
          outcomeNote: updated.outcomeNote,
          outcomeAt: updated.outcomeAt,
          updatedAt: updated.updatedAt,
        },
        {merge: true}
      );
    recordFirestoreWriteSuccess();
    persisted = true;
  } catch (err) {
    handleFirestoreWriteError('moments.outcome', err);
  }
  momentsMemory.set(params.momentId, updated);

  await rebuildPersonalContext(params.uid).catch(() => {});

  return {ok: true, moment: updated, persistedToFirestore: persisted};
}

/**
 * Finds today's saved moments with an eventTime that is >= 2 hours in the past (IST),
 * have no outcome yet, and have not yet received a follow-up push.
 */
export async function listMomentsDueForFollowUp(
  now: Date = new Date()
): Promise<TodayMomentRecord[]> {
  const istNow = DateTime.fromJSDate(now, {zone: 'utc'}).setZone('Asia/Kolkata');
  const dateIst = istNow.toFormat('yyyy-MM-dd');
  const allToday = new Map<string, TodayMomentRecord>();

  try {
    const db = getAdminDb();
    const snap = await db.collection('moments').where('dateIst', '==', dateIst).limit(200).get();
    for (const doc of snap.docs) {
      const rec = doc.data() as TodayMomentRecord;
      if (rec && rec.id) {
        allToday.set(rec.id, rec);
        momentsMemory.set(rec.id, rec);
      }
    }
  } catch {
    // fallback to memory
  }
  for (const rec of momentsMemory.values()) {
    if (rec.dateIst === dateIst) {
      allToday.set(rec.id, rec);
    }
  }

  const due: TodayMomentRecord[] = [];
  for (const rec of allToday.values()) {
    if (rec.outcome !== null) continue;
    if (rec.followUpPushSentAt) continue;
    if (!rec.eventTime || !HH_MM_RE.test(rec.eventTime)) continue;
    const [hh, mm] = rec.eventTime.split(':').map(Number);
    const eventDt = DateTime.fromObject(
      {
        year: istNow.year,
        month: istNow.month,
        day: istNow.day,
        hour: hh,
        minute: mm,
      },
      {zone: 'Asia/Kolkata'}
    );
    const diffMinutes = istNow.diff(eventDt, 'minutes').minutes;
    if (diffMinutes >= 120 && diffMinutes <= 12 * 60) {
      due.push(rec);
    }
  }
  return due;
}

export async function markMomentFollowUpPushSent(
  momentId: string,
  sentAtIso: string
): Promise<void> {
  const existing = momentsMemory.get(momentId);
  if (existing) {
    momentsMemory.set(momentId, {
      ...existing,
      followUpPushSentAt: sentAtIso,
      updatedAt: sentAtIso,
    });
  }
  try {
    const db = getAdminDb();
    await db
      .collection('moments')
      .doc(momentId)
      .set({followUpPushSentAt: sentAtIso, updatedAt: sentAtIso}, {merge: true});
    recordFirestoreWriteSuccess();
  } catch (err) {
    handleFirestoreWriteError('moments.followupSent', err);
  }
}

export async function deleteUserMoments(uid: string): Promise<number> {
  let deleted = 0;
  try {
    const db = getAdminDb();
    const snap = await db.collection('moments').where('uid', '==', uid).get();
    for (const doc of snap.docs) {
      await doc.ref.delete();
      deleted += 1;
    }
  } catch {
    // fallback to memory
  }
  for (const [id, rec] of momentsMemory.entries()) {
    if (rec.uid === uid) {
      momentsMemory.delete(id);
      deleted += 1;
    }
  }
  return deleted;
}

export function resetMomentsMemoryForTest(): void {
  momentsMemory.clear();
}
