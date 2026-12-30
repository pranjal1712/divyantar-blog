import crypto from 'crypto';
import {Type} from '@google/genai';
import type {ChartInput, ChartResult} from '../../src/types/chart.ts';
import type {YourSeasonResponse} from '../../src/types/compass.ts';
import type {LanguageCode} from '../../src/types/divtara.ts';
import {buildChartInBrief} from '../../src/lib/chartInBrief.ts';
import {
  MAX_DAILY_OUTPUT_TOKENS,
  assertAiDailyCapAvailable,
  detectPlaceholderArtifacts,
  recordAiUsage,
} from '../ai/costControl.ts';
import {getAstroProvider, type AstroProvider} from '../astro/provider.ts';
import {getAnyCachedUserChart, getCachedUserChart, saveUserChartCache} from '../chart/cache.ts';
import {buildChartInputHash, validateChartInput} from '../chart/engine.ts';
import {getContentBundle} from '../content/store.ts';
import {getIstDateString} from '../daily/ist.ts';
import {
  GEMINI_FALLBACK_MODEL,
  runGeminiFlashLiteJson,
  type JsonModelCaller,
} from '../guidance/guideVoice.ts';
import {buildLanguageInstructionBlock, normalizeLanguage} from '../guidance/language.ts';
import {scanTextSafety} from '../packs/safety.ts';
import {
  getOrRebuildPersonalContext,
  redactPersonalContextForLlm,
} from '../personalContext/service.ts';
import {TRUST_LINE, getPillarLocalizedName} from './pillars.ts';
import {
  BASIS_LINE_BY_LANG,
  buildSixMonthHorizonWindows,
  evaluatePillarWindows,
  evaluateTodayWindow,
} from './rulesEngine.ts';
import {listUserDishaEvents} from '../disha/service.ts';

const seasonCacheMemory = new Map<string, YourSeasonResponse>();

const SEASON_SUMMARY_SCHEMA: Record<string, unknown> = {
  type: Type.OBJECT,
  properties: {
    headline: {type: Type.STRING},
    shortExplanation: {type: Type.STRING},
    favours: {type: Type.ARRAY, items: {type: Type.STRING}},
    asksOfYou: {type: Type.ARRAY, items: {type: Type.STRING}},
  },
  required: ['headline', 'shortExplanation', 'favours', 'asksOfYou'],
};

function buildDeterministicSeasonCopy(params: {
  language: LanguageCode;
  primaryFocusName: string;
  primaryStrength: 'supportive' | 'steady' | 'lower-energy';
  unsettledNote: string;
  mainPeriodLine: string;
  subPeriodLine: string;
}): {
  headline: string;
  shortExplanation: string;
  favours: string[];
  asksOfYou: string[];
} {
  const {language, primaryFocusName, primaryStrength, unsettledNote, mainPeriodLine, subPeriodLine} =
    params;

  if (language === 'hi') {
    const headline =
      primaryStrength === 'supportive'
        ? `${primaryFocusName} में स्पष्ट प्रगति और संतुलित पहल का मौसम`
        : primaryStrength === 'lower-energy'
          ? `${primaryFocusName} में धीमी गति और शांत तैयारी का मौसम`
          : `${primaryFocusName} में स्थिर अभ्यास और ठोस नींव का मौसम`;
    const shortExplanation = `${mainPeriodLine} और ${subPeriodLine} के बीच यह 90-दिन का चरण अनुमान के बजाय स्पष्ट तथ्यों और शांत दिनचर्या का समर्थन करता है।${unsettledNote ? ` आपने बताया कि अभी "${unsettledNote}" मन में है — मार्गदर्शन उसी के इर्द-गिर्द रखा गया है।` : ''}`;
    return {
      headline,
      shortExplanation,
      favours: [
        'लिखित शर्तों और स्पष्ट आंकड़ों की जांच करना',
        'एक मुख्य प्राथमिकता पर 90 दिनों तक स्थिर ध्यान रखना',
        'परिवार या साथी के साथ शांत, सीधा संवाद',
      ],
      asksOfYou: [
        'जल्दबाज़ी या दबाव में बड़े वादे न करना',
        'हर सप्ताह अपनी नींद और ऊर्जा की गति जांचना',
      ],
    };
  }

  if (language === 'hinglish') {
    const headline =
      primaryStrength === 'supportive'
        ? `${primaryFocusName} ke liye constructive, forward-moving season`
        : primaryStrength === 'lower-energy'
          ? `${primaryFocusName} mein slower, preparation-first season`
          : `${primaryFocusName} mein steady craft aur grounded clarity ka season`;
    const shortExplanation = `${mainPeriodLine} aur ${subPeriodLine} ke beech agle 90 din jaldi decisions ke bajay clear numbers, honest talks aur steady pacing ko reward karte hain.${unsettledNote ? ` Aapne share kiya ki "${unsettledNote}" sabse zyada unsettled lag raha hai — aapka compass usi ke hisaab se tuned hai.` : ''}`;
    return {
      headline,
      shortExplanation,
      favours: [
        'Written clarity aur real numbers verify karke aage badhna',
        'Ek primary focus par steady 90-day rhythm banana',
        'Unhurried, honest conversations with key people',
      ],
      asksOfYou: [
        'Fatigue ya pressure mein irreversible calls na lena',
        'Swasthya (neend, energy, stress) ko base maan kar pace set karna',
      ],
    };
  }

  const headline =
    primaryStrength === 'supportive'
      ? `A constructive season for clear steps in ${primaryFocusName}`
      : primaryStrength === 'lower-energy'
        ? `A quieter, preparation-first season for ${primaryFocusName}`
        : `A steady season that rewards calm structure in ${primaryFocusName}`;

  const shortExplanation = `${mainPeriodLine} paired with ${subPeriodLine} shapes your next 90 days around verified facts and deliberate pacing rather than guesswork.${unsettledNote ? ` Because you shared "${unsettledNote}", your compass keeps immediate pressure relief front and centre.` : ''}`;

  return {
    headline,
    shortExplanation,
    favours: [
      'Confirming exact numbers, timelines, and commitments in writing',
      'Focusing energy on one primary pillar instead of splitting across five',
      'Calm, direct conversations with the people who matter to this decision',
    ],
    asksOfYou: [
      'Avoiding rushed or fatigue-driven commitments during lower-energy windows',
      'Protecting sleep and recovery as the foundation under every choice',
    ],
  };
}

export async function getYourSeason(params: {
  uid: string;
  chartInput?: ChartInput;
  birthPlaceLabel?: string;
  language?: LanguageCode;
  now?: Date;
  provider?: AstroProvider;
  geminiCaller?: JsonModelCaller;
}): Promise<YourSeasonResponse> {
  const now = params.now ?? new Date();
  const dateIst = getIstDateString(now);
  const provider = params.provider ?? getAstroProvider();
  const [{bundle}, personalContext] = await Promise.all([
    getContentBundle(false),
    getOrRebuildPersonalContext(params.uid),
  ]);

  const language = normalizeLanguage(params.language ?? personalContext.preferredLanguage);

  // Layer 1: Deterministic astrology via AstroProvider (cached per user+inputHash)
  let chart: ChartResult | null = null;
  if (params.chartInput) {
    try {
      const valid = validateChartInput({...params.chartInput, asOfDate: dateIst});
      const inputHash = buildChartInputHash(valid, dateIst);
      const cached = await getCachedUserChart(params.uid, inputHash);
      if (cached) {
        chart = cached.chart;
      } else {
        const res = await provider.getNatalChart(valid, {includeTransits: true});
        chart = res.chart;
        await saveUserChartCache(params.uid, chart);
      }
    } catch {
      chart = await getAnyCachedUserChart(params.uid);
    }
  } else {
    chart = await getAnyCachedUserChart(params.uid);
  }

  const dishaEvents = await listUserDishaEvents(params.uid);
  const completedWindowActionIds = dishaEvents
    .filter((e) => e.type === 'window_action_done' && Boolean(e.windowId))
    .map((e) => e.windowId!);
  const totalDishaPoints = dishaEvents.reduce((acc, e) => acc + Math.max(0, e.points || 0), 0);
  const sixMonthViewUnlocked = totalDishaPoints >= 150;

  // Layer 3: Auditable rules engine
  const pillarWindows = evaluatePillarWindows({
    chart,
    personalContext,
    bundle,
    language,
    now,
    completedWindowActionIds,
  });
  const todayWindow = evaluateTodayWindow({
    chart,
    personalContext,
    pillarWindows,
    dateIst,
    language,
  });

  const redactedContext = redactPersonalContextForLlm(personalContext);
  const contextHash = crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        dateIst,
        language,
        focus: personalContext.primaryFocus,
        ratings: personalContext.pillarRatings,
        unsettled: personalContext.unsettledNote,
        provider: provider.name,
        ayanamsa: provider.ayanamsa,
        chartHash: chart?.inputHash ?? 'none',
      })
    )
    .digest('hex')
    .slice(0, 20);

  const cacheKey = `${params.uid}:${contextHash}`;
  const cachedSeason = seasonCacheMemory.get(cacheKey);
  if (cachedSeason) {
    return {...cachedSeason, cached: true};
  }

  const chartInBrief = chart ? buildChartInBrief(chart.chartFacts) : null;
  const mainPeriodLine =
    chartInBrief?.currentMainPeriod.line ?? 'Your current longer life period';
  const subPeriodLine =
    chartInBrief?.currentSubPeriod.line ?? 'your current sub-period';

  const primaryWindow =
    pillarWindows.find((w) => w.pillar === personalContext.primaryFocus) ?? pillarWindows[0];
  const primaryFocusName = getPillarLocalizedName(personalContext.primaryFocus, language);

  let copy = buildDeterministicSeasonCopy({
    language,
    primaryFocusName,
    primaryStrength: primaryWindow.strength,
    unsettledNote: redactedContext.unsettledNote,
    mainPeriodLine,
    subPeriodLine,
  });
  let writerModel = 'deterministic_rules';

  // Layer 4: Optional plain-language writer (LLM writes plain language ONLY, never calculates)
  const canCallGemini = Boolean(params.geminiCaller || process.env.GEMINI_API_KEY?.trim());
  if (canCallGemini && chart) {
    try {
      await assertAiDailyCapAvailable({now});
      const systemPrompt = `You write Divyantar's calm, premium "Your Season" plain-language summary.
${buildLanguageInstructionBlock(language)}
STRICT RULES:
1. NEVER calculate astrology yourself. Use ONLY the pre-evaluated rules windows and period labels provided.
2. NEVER use fear words, guarantees ("you will", "guaranteed"), medical/legal/financial predictions, remedies, or astrology system names (no Vedic, Jyotish, Sidereal, Lahiri, Parashari, Jaimini, KP, Dasha, Dosha, Nakshatra).
3. For lower-energy windows, always frame calmly: "lower-energy window, here is how to use it well".
4. Output ONLY JSON: { headline (max 14 words), shortExplanation (2 sentences max), favours (3 short items), asksOfYou (2-3 short items) }.`;

      const userPrompt = JSON.stringify(
        {
          primaryFocus: primaryFocusName,
          personalContext: redactedContext,
          currentMainPeriod: mainPeriodLine,
          currentSubPeriod: subPeriodLine,
          pillarWindows: pillarWindows.map((w) => ({
            pillar: w.pillarName,
            strength: w.strength,
            userRating: w.userRating,
            reason: w.reason,
          })),
        },
        null,
        2
      );

      const run = await runGeminiFlashLiteJson({
        systemPrompt,
        userPrompt,
        maxOutputTokens: MAX_DAILY_OUTPUT_TOKENS,
        geminiSchema: SEASON_SUMMARY_SCHEMA,
        geminiCaller: params.geminiCaller,
      });

      if (run.provider === 'gemini' && run.parsed && typeof run.parsed === 'object') {
        const rec = run.parsed as Record<string, unknown>;
        const headline =
          typeof rec.headline === 'string' ? rec.headline.trim().slice(0, 120) : '';
        const shortExplanation =
          typeof rec.shortExplanation === 'string'
            ? rec.shortExplanation.trim().slice(0, 360)
            : '';
        const favours = Array.isArray(rec.favours)
          ? rec.favours
              .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
              .map((x) => x.trim().slice(0, 140))
              .slice(0, 3)
          : [];
        const asksOfYou = Array.isArray(rec.asksOfYou)
          ? rec.asksOfYou
              .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
              .map((x) => x.trim().slice(0, 140))
              .slice(0, 3)
          : [];

        const safetyFields: Record<string, string> = {
          headline,
          shortExplanation,
          ...Object.fromEntries(favours.map((f, i) => [`favours_${i}`, f])),
          ...Object.fromEntries(asksOfYou.map((a, i) => [`asks_${i}`, a])),
        };
        const flags = scanTextSafety(safetyFields);

        await recordAiUsage({
          model: run.model || GEMINI_FALLBACK_MODEL,
          feature: 'your_season',
          inputTokens: run.inputTokens,
          outputTokens: run.outputTokens,
          uid: params.uid,
          safetyFlagsCount: flags.length,
          placeholderHit: detectPlaceholderArtifacts(JSON.stringify(run.parsed)),
          now,
        });

        if (flags.length === 0 && headline && shortExplanation && favours.length >= 2 && asksOfYou.length >= 2) {
          copy = {headline, shortExplanation, favours, asksOfYou};
          writerModel = run.model || GEMINI_FALLBACK_MODEL;
        }
      }
    } catch {
      // Clean deterministic fallback
    }
  }

  const activeTransits: string[] = [];
  if (chart) {
    for (const tr of chart.transits.planets) {
      if (tr.planet === 'Jupiter' || tr.planet === 'Saturn' || tr.planet === 'Rahu') {
        const housePart =
          chart.input.timeConfidence === 'exact' ? ` · House ${tr.currentNatalHouse}` : '';
        activeTransits.push(`${tr.planet} in ${tr.currentSign}${housePart}`);
      }
    }
  }

  const sixMonthWindows = sixMonthViewUnlocked
    ? buildSixMonthHorizonWindows({
        chart,
        primaryFocus: personalContext.primaryFocus,
        now,
      })
    : undefined;

  const response: YourSeasonResponse = {
    uid: params.uid,
    dateIst,
    language,
    primaryFocus: personalContext.primaryFocus,
    headline: copy.headline,
    shortExplanation: copy.shortExplanation,
    basisLine: BASIS_LINE_BY_LANG[language] ?? BASIS_LINE_BY_LANG.en,
    favours: copy.favours,
    asksOfYou: copy.asksOfYou,
    pillarWindows,
    sixMonthViewUnlocked,
    ...(sixMonthWindows ? {sixMonthWindows} : {}),
    citedUserData: redactedContext.citedUserData,
    chartInBrief,
    howCalculated: {
      provider: provider.name,
      ayanamsa: provider.ayanamsa,
      ayanamsaDegrees: chart ? chart.ayanamsa.degrees : null,
      timeConfidence: chart?.input.timeConfidence ?? 'unknown',
      birthPlaceLabel: params.birthPlaceLabel || chart?.timezone.ianaTimezone || 'Not set',
      currentMainPeriod: mainPeriodLine,
      currentSubPeriod: subPeriodLine,
      nextSubPeriod: chartInBrief?.nextSubPeriod?.line ?? null,
      activeTransits,
      rulesTrace: [
        {ruleId: todayWindow.ruleId, pillar: 'today', reason: todayWindow.reason},
        ...pillarWindows.map((w) => ({
          ruleId: w.ruleId,
          pillar: w.pillar,
          reason: w.reason,
        })),
      ],
      trustLine: TRUST_LINE,
    },
    writerModel,
    cached: false,
    generatedAt: now.toISOString(),
  };

  seasonCacheMemory.set(cacheKey, response);
  return response;
}

export function resetSeasonCacheForTest(): void {
  seasonCacheMemory.clear();
}
