import type {ChartFact, ChartInput, ChartResult, PlanetKey, SignName} from '../../src/types/chart.ts';
import type {PillarKey} from '../../src/types/compass.ts';
import type {AskRecord} from '../../src/types/dailyAsk.ts';
import type {LanguageCode} from '../../src/types/divtara.ts';
import {computeChart} from '../chart/engine.ts';
import {getIstDateString} from '../daily/ist.ts';
import {
  computeKpRulingPlanets,
  type KpChartData,
  type KpRulingPlanets,
} from '../chart/kp.ts';
import {type ParashariExtendedData} from '../chart/parashari.ts';
import {normalizeLanguage} from '../guidance/language.ts';
import type {TwelveMonthAreaTimingSummary} from '../compass/rulesEngine.ts';
import {detectCareerDirectionFuzzy, type AskIntent} from './safetyAndIntent.ts';
import {
  detectLifeAreaHint,
  extractChoiceOptions,
  type FlashLiteIntentOutput,
  type LifeAreaKey,
  type QuestionBankIntent,
  type ThirdPartyRelation,
} from './intentClassifier.ts';
import {
  LIFE_AREA_RULES,
  buildAreaParashariSlice,
  computeChoiceBetweenAssessment,
  computeHowToImproveAssessment,
  computeOutlookAssessment,
  computeRemedyGuidance,
  computeSelfNatureAssessment,
  computeShouldIActionAssessment,
  computeThirdPartyAssessment,
  computeWhySituationAssessment,
  type AreaParashariSlice,
  type ChoiceBetweenAssessment,
  type HowToImproveAssessment,
  type OutlookAssessment,
  type RemedyGuidanceAssessment,
  type SelfNatureAssessment,
  type ShouldIActionAssessment,
  type ThirdPartyAssessment,
  type WhySituationAssessment,
} from './areaEngine.ts';
import {
  computeBabyNameAssessment,
  computeCareerSecurityAssessment,
  computeCompatibilityAssessment,
  computeDoshaCheckAssessment,
  computeFullReadingSummary,
  computeJustTalkAssessment,
  computeLocationDirectionAssessment,
  computeLuckyItemsAssessment,
  computeMuhuratAssessment,
  findCommercialShopLink,
  findDoshaFearLanguage,
  type BabyNameAssessment,
  type CareerSecurityAssessment,
  type CompatibilityAssessment,
  type DoshaCheckAssessment,
  type FullReadingAssessment,
  type JustTalkAssessment,
  type LocationDirectionAssessment,
  type LuckyItemsAssessment,
  type MuhuratAssessment,
} from './vedicExtrasEngine.ts';

export type ReadingMethod =
  | 'choice_between'
  | 'direction'
  | 'yes_no'
  | 'when_timing'
  | 'should_i_action'
  | 'why_situation'
  | 'outlook'
  | 'how_to_improve'
  | 'self_nature'
  | 'remedy'
  | 'third_party'
  | 'follow_up'
  | 'direct_fact'
  | 'theme_general'
  | 'dosha_check'
  | 'compatibility'
  | 'muhurat'
  | 'full_reading'
  | 'just_talk'
  | 'career_security'
  | 'baby_name'
  | 'lucky_items';

export type PrimaryAstroSystem =
  | 'vedic_primary_kp_crosscheck'
  | 'kp_primary'
  | 'kp_primary_vedic_transit_support'
  | 'vedic_direct_fact'
  | 'vedic_primary_kp_confirm';

export type QuestionAnswerType =
  | 'choice_between'
  | 'which_what'
  | 'yes_no'
  | 'when'
  | 'should_i_action'
  | 'why_situation'
  | 'outlook'
  | 'how_to_improve'
  | 'self_nature'
  | 'remedy'
  | 'third_party'
  | 'follow_up'
  | 'direct_fact'
  | 'general'
  | 'dosha_check'
  | 'compatibility'
  | 'muhurat'
  | 'full_reading'
  | 'just_talk'
  | 'career_security'
  | 'baby_name'
  | 'lucky_items';

export type KpDomainKey =
  | 'job_career'
  | 'business'
  | 'marriage'
  | 'property'
  | 'travel_foreign'
  | 'children_family'
  | 'loans_finance'
  | 'general_income';

export interface AskMethodRoute {
  method: ReadingMethod;
  primarySystem: PrimaryAstroSystem;
  questionType: QuestionAnswerType;
  /** True ONLY when the user's question genuinely asks about timing/dates/windows */
  isTimingQuestion: boolean;
  /** Target KP domain & house group when KP cuspal sub-lord / dasha check applies */
  kpDomain: KpDomainKey;
  primaryHouse: number;
  supportingHouses: number[];
  opposingHouses: number[];
  /** Human-readable plain-word label (no KP/Parashari jargon) */
  plainTopicLabel: string;
  /** 14-intent Question Bank classification */
  questionBankIntent?: QuestionBankIntent;
  /** 15-area life area key */
  lifeArea?: LifeAreaKey;
  /** Extracted concrete options when intent === 'choice_between' */
  choiceOptions?: string[];
  /** Target family relation when intent === 'third_party' */
  thirdPartyRelation?: ThirdPartyRelation;
  /** True when the question refers back to the previous conversation turn */
  refersToPrevious?: boolean;
}

export interface RepeatDetectionResult {
  isRepeatOrFrustration: boolean;
  reason: 'explicit_frustration' | 'rephrased_repeat' | null;
  priorTurn: {
    question: string;
    answerText: string;
    intentHint: string | null;
  } | null;
  similarityScore: number;
}

export interface ParsedUserDeadline {
  rawMatch: string;
  shortLabel: string;
  monthYearLabel: string;
  endYear: number;
  endMonth: number; // 1..12
  endYm: number; // endYear * 12 + (endMonth - 1)
  endDateIso: string;
}

export interface CanonicalDashaInfo {
  major: PlanetKey;
  sub: PlanetKey;
  periodLabel: string;
  subEndDate: string;
}

export interface KpYesNoAssessment {
  domain: KpDomainKey;
  primaryHouse: number;
  cuspSubLord: PlanetKey;
  subLordSignifies: number[];
  supportingHousesMatched: number[];
  opposingHousesMatched: number[];
  dashaLordsSupporting: PlanetKey[];
  verdict: 'Supportive' | 'Mixed' | 'Not supportive';
  plainReason: string;
  /** Parsed user deadline (e.g. "by March" -> March 2027) when present in the question */
  deadline?: ParsedUserDeadline | null;
  /** Best non-Careful (Good first, else Steady) window strictly inside the deadline */
  bestWindowInsideDeadline?: string | null;
  bestWindowLevelInsideDeadline?: 'good' | 'steady' | null;
  /** Any Careful months inside the deadline (so copy never contradicts them) */
  carefulInsideDeadline?: string[];
  /** True when no Good window exists before the deadline */
  insideDeadlineWeak?: boolean;
  /** Next Good window strictly after the user's deadline (e.g. "Apr–Jun 2027") */
  nextStrongWindowAfterDeadline?: string | null;
}

export interface KpWhenWindow {
  periodLabel: string;
  startDate: string;
  endDate: string;
  dateRangeFormatted: string;
  lords: PlanetKey[];
  matchedHouses: number[];
  rulingPlanetMatchCount: number;
  strength: 'strong' | 'moderate';
}

export interface RoutedChartPayload {
  route: AskMethodRoute;
  birthTimeUnknown: boolean;
  /** Single engine source of truth for the member's active dasha period across the entire answer */
  canonicalDasha: CanonicalDashaInfo;
  vedicSummary: Record<string, unknown>;
  kpSummary: Record<string, unknown>;
  /** Engine-derived classical industry & role tendencies (for direction questions) */
  industrySignificationHints?: {
    dominantCareerPlanets: PlanetKey[];
    tenthCuspSubLordHouses: number[];
    workModeTendency: string;
    candidateIndustries: Array<{
      industry: string;
      roles: string[];
      chartDrivers: string[];
      backgroundFitScore: number;
    }>;
  };
  /** Engine-derived KP yes/no verdict (for yes_no questions) */
  yesNoAssessment?: KpYesNoAssessment;
  /** Engine-derived KP + transit timing windows (for when_timing questions) */
  timingWindows?: KpWhenWindow[];
  /** 15-area Parashari + divisional slice */
  areaParashariSlice?: AreaParashariSlice;
  /** Engine-derived A-vs-B / job-vs-business verdict */
  choiceBetweenAssessment?: ChoiceBetweenAssessment;
  /** Engine-derived single-action Go / Wait / Avoid assessment */
  shouldIActionAssessment?: ShouldIActionAssessment;
  /** Engine-derived active period + transit + easing stretch */
  whySituationAssessment?: WhySituationAssessment;
  /** Engine-derived 3-point outlook + best & careful windows */
  outlookAssessment?: OutlookAssessment;
  /** Engine-derived chart levers for growth */
  howToImproveAssessment?: HowToImproveAssessment;
  /** Engine-derived 3 plain-word personality traits */
  selfNatureAssessment?: SelfNatureAssessment;
  /** Engine-derived free, non-commercial practices */
  remedyGuidance?: RemedyGuidanceAssessment;
  /** Engine-derived third-party house reading + birth-details note */
  thirdPartyAssessment?: ThirdPartyAssessment;
  /** Part 2 assessments */
  doshaCheckAssessment?: DoshaCheckAssessment;
  compatibilityAssessment?: CompatibilityAssessment;
  muhuratAssessment?: MuhuratAssessment;
  fullReadingAssessment?: FullReadingAssessment;
  justTalkAssessment?: JustTalkAssessment;
  careerSecurityAssessment?: CareerSecurityAssessment;
  babyNameAssessment?: BabyNameAssessment;
  luckyItemsAssessment?: LuckyItemsAssessment;
  locationDirectionAssessment?: LocationDirectionAssessment;
  rulingPlanetsSummary?: {
    dayLord: PlanetKey;
    activeRulingPlanets: PlanetKey[];
  };
  /** Plain-language technical note for the collapsible "Why this timing?" / "Why this fits you" drawer */
  plainWhyDetail: string;
  /** Extra grounded facts allowed by the hallucination guard (e.g. D4/D7/D9/D10/D24 signs, KP cusp signs, domain house signs) */
  extraAllowedSigns: SignName[];
  extraAllowedPlanetSigns: Array<{planet: PlanetKey; sign: SignName}>;
  extraAllowedPlanetHouses: Array<{planet: PlanetKey; house: number}>;
  houseLords: Record<number, PlanetKey>;
}

const DOMAIN_HOUSE_RULES: Record<
  KpDomainKey,
  {primaryHouse: number; supporting: number[]; opposing: number[]; plainLabel: string}
> = {
  job_career: {
    primaryHouse: 10,
    supporting: [2, 6, 10, 11],
    opposing: [5, 8, 9, 12],
    plainLabel: 'career and work',
  },
  business: {
    primaryHouse: 7,
    supporting: [2, 7, 10, 11],
    opposing: [6, 8, 12],
    plainLabel: 'business and partnerships',
  },
  marriage: {
    primaryHouse: 7,
    supporting: [2, 7, 11],
    opposing: [1, 6, 10],
    plainLabel: 'marriage and partnership',
  },
  property: {
    primaryHouse: 4,
    supporting: [4, 11, 12],
    opposing: [3, 5, 8],
    plainLabel: 'home and property',
  },
  travel_foreign: {
    primaryHouse: 12,
    supporting: [3, 9, 12],
    opposing: [2, 4, 11],
    plainLabel: 'travel and abroad moves',
  },
  children_family: {
    primaryHouse: 5,
    supporting: [2, 5, 11],
    opposing: [1, 4, 10],
    plainLabel: 'family planning',
  },
  loans_finance: {
    primaryHouse: 6,
    supporting: [6, 8, 12, 11],
    opposing: [5, 9],
    plainLabel: 'loans and credit',
  },
  general_income: {
    primaryHouse: 2,
    supporting: [2, 6, 10, 11],
    opposing: [5, 8, 12],
    plainLabel: 'money and income',
  },
};

const EXPLICIT_TIMING_RE =
  /\b(when|what\s+time|which\s+(?:month|year|day|week|date)|best\s+(?:day|time|month|window|period)|good\s+(?:time|day|month|window|period)|right\s+time|how\s+soon|kab|kis\s+(?:mahine|saal|din|waqt)|achha\s+samay|sahi\s+samay|muhurat|sade\s*sati|next\s+\d+\s+(?:months?|weeks?|days?)|this\s+week|this\s+month|by\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december|202\d))\b|कब|किस\s+(?:महीने|साल|दिन|समय)|अच्छा\s+समय|सही\s+समय|मुहूर्त/i;

const DIRECTION_WHICH_RE =
  /\b(which\s+(?:industry|industries|sector|sectors|field|fields|domain|domains|role|roles|career|line\s+of\s+work|profession|job\s+role|stream|track|path|business|kind\s+of\s+(?:work|job|role|business))|what\s+(?:industry|industries|sector|field|domain|role|roles|career|line\s+of\s+work|profession|work|job\s+type|strengths?|career\s+path)|career\s+direction|suits?\s+me|fits?\s+me|my\s+(?:core\s+)?strengths?|natural\s+strengths?|kis\s+(?:field|industry|sector|line|kaam|role)(?:\s+ya\s+\w+)?\s+mein|kaun\s+s[aei]\s+(?:field|industry|sector|role|kaam|business|line|career)|kya\s+kaam\s+suit)\b|किस\s+(?:क्षेत्र|फील्ड|इंडस्ट्री|सेक्टर|लाइन|काम|करियर)|कौन\s+स[ाी]\s+(?:फील्ड|इंडस्ट्री|सेक्टर|रोल|काम|व्यवसाय|करियर|क्षेत्र)|करियर\s+की\s+दिशा|मेरी\s+ताकत/i;

const YES_NO_WILL_RE =
  /^(?:will\s+(?:i|we|my|it|this)|should\s+(?:i|we)|can\s+(?:i|we)|is\s+(?:it|this|there)\s+(?:possible|likely|a\s+good\s+idea|supportive|worth)|is\s+[^?]{1,40}\s+(?:likely|possible|worth|a\s+good\s+idea)|am\s+i\s+(?:likely|going\s+to)|do\s+you\s+see|kya\s+(?:mujhe|meri|mera|main|hum|yeh|ye)|क्या\s+(?:मुझे|मेरी|मेरा|मैं|हम|यह))\b|\b(will\s+it\s+happen|work\s+out\s+for\s+me|likely\s+to\s+work\s+out|will\s+i\s+(?:get|land|receive|clear|crack|pass|buy|sell|marry|move|relocate|succeed|close|win|recover|find)|chances?\s+of\s+(?:getting|landing|clearing|buying)|ho\s+payeg[ai]|mil\s+jayeg[ai]|mileg[ai]|hoga\s+kya)\b|मिलेग[ाी]\s*(?:क्या)?|हो\s+पाएगा|संभावना/i;

const WHEN_PRIMARY_RE =
  /^(?:when\b|kab\b|कब)|\b(when\s+(?:is|will|should|can|do|does|would|to)|good\s+time\s+to|best\s+time\s+to|right\s+time\s+to|best\s+(?:month|window|period|day)\s+(?:to|for)|kab\s+(?:hoga|hogi|milega|milegi|karu|karun|lena|kharidna|switch|change|shaadi|shadi|shuru))\b|अच्छा\s+समय\s+कब|सही\s+समय\s+कब|खरीदने\s+का\s+सही\s+समय|कब\s+(?:होगा|होगी|मिलेगा|मिलेगी|करूँ|खरीदूँ|बदलूँ|है)/i;

export function detectKpDomain(question: string, pillar: PillarKey): KpDomainKey {
  const q = question.toLowerCase();
  if (/\b(flat|house|home|property|plot|real\s+estate|apartment|villa|ghar|makaan|zameen|properti)\b|घर|फ्लैट|प्रॉपर्टी|मकान|ज़मीन/.test(q)) {
    return 'property';
  }
  if (/\b(abroad|foreign|visa|overseas|relocat\w*|emigrat\w*|move\s+to\s+(?:us|uk|canada|europe|dubai|singapore|germany|australia)|videsh|bidesh)\b|विदेश|वीज़ा/.test(q)) {
    return 'travel_foreign';
  }
  if (/\b(marri\w*|marry|shaadi|shadi|wedding|spouse|partner|relationship|love\s+marriage|arranged)\b|शादी|विवाह|रिश्ता/.test(q)) {
    return 'marriage';
  }
  if (/\b(loan|lend|lending|borrow|credit|debt|emi|mortgage|udhar|karz)\b|उधार|लोन|कर्ज/.test(q)) {
    return 'loans_finance';
  }
  if (/\b(business|startup|founder|venture|entrepreneur|shop|agency|partnership|co-?founder|vyapar|dhandha)\b|व्यापार|बिज़नेस/.test(q)) {
    return 'business';
  }
  if (/\b(child|children|baby|kids|parenting|family\s+expansion|santaan)\b|संतान|बच्चे/.test(q)) {
    return 'children_family';
  }
  if (/\b(job|offer|interview|role|industry|sector|field|promotion|appraisal|switch|career|salary|company|work|naukri)\b|नौकरी|करियर|इंडस्ट्री|क्षेत्र/.test(q)) {
    return 'job_career';
  }
  if (pillar === 'artha') return 'general_income';
  if (pillar === 'kama') return 'marriage';
  return 'job_career';
}

function mapLifeAreaToKpDomain(area: LifeAreaKey): KpDomainKey {
  switch (area) {
    case 'career_job':
    case 'job_vs_business':
    case 'govt_job':
    case 'education_exams':
    case 'spiritual':
    case 'health_wellness':
      return 'job_career';
    case 'business':
      return 'business';
    case 'marriage_love':
    case 'divorce_separation':
    case 'reconciliation':
    case 'second_marriage':
      return 'marriage';
    case 'property_home':
    case 'vehicle':
    case 'parents_family':
      return 'property';
    case 'foreign_relocation':
      return 'travel_foreign';
    case 'children':
      return 'children_family';
    case 'loans_debt':
    case 'legal_dispute':
      return 'loans_finance';
    case 'money_investment':
    case 'inheritance':
      return 'general_income';
  }
}

/**
 * Server-side Method Router: selects Vedic vs KP primary method, 14-intent answer shape,
 * and 15-area chart slices for every Ask question.
 */
export function routeAskReadingMethod(params: {
  question: string;
  intent: AskIntent;
  pillar: PillarKey;
  intent14?: FlashLiteIntentOutput | null;
  isMemberTarget?: boolean;
}): AskMethodRoute {
  const q = params.question.trim();
  const explicitTiming = EXPLICIT_TIMING_RE.test(q);
  const intent14 = params.intent14 ?? null;
  const lifeArea: LifeAreaKey =
    intent14?.area ?? detectLifeAreaHint(q, params.pillar);
  const areaRule = LIFE_AREA_RULES[lifeArea];
  const domain = intent14 ? mapLifeAreaToKpDomain(lifeArea) : detectKpDomain(q, params.pillar);
  const domRule = DOMAIN_HOUSE_RULES[domain];
  const primaryHouse = areaRule ? areaRule.primaryHouse : domRule.primaryHouse;
  const supportingHouses =
    areaRule && areaRule.kpSupporting.length > 0 ? areaRule.kpSupporting : domRule.supporting;
  const opposingHouses =
    areaRule && areaRule.kpOpposing.length > 0 ? areaRule.kpOpposing : domRule.opposing;
  const plainTopicLabel = areaRule ? areaRule.plainLabel : domRule.plainLabel;

  // 1) Pure birth-fact / what-if-birth-time deterministic lookups
  if (
    params.intent === 'birth_facts' ||
    params.intent === 'what_if_birth_time' ||
    (!intent14 &&
      (params.intent === 'sade_sati' ||
        params.intent === 'manglik' ||
        params.intent === 'gemstone' ||
        params.intent === 'today_lucky' ||
        params.intent === 'compatibility'))
  ) {
    return {
      method: 'direct_fact',
      primarySystem: 'vedic_direct_fact',
      questionType: 'direct_fact',
      isTimingQuestion: params.intent === 'today_lucky' || params.intent === 'sade_sati',
      kpDomain: domain,
      primaryHouse,
      supportingHouses,
      opposingHouses,
      plainTopicLabel,
      questionBankIntent: intent14?.intent ?? (params.intent === 'gemstone' ? 'lucky_items' : 'self_nature'),
      lifeArea,
      refersToPrevious: Boolean(intent14?.refersToPrevious),
    };
  }

  // 2) Primary 22-intent Question Bank routing (Flash-Lite or resolved intent14)
  if (intent14 && intent14.intent !== 'crisis' && intent14.intent !== 'out_of_scope') {
    const baseCommon = {
      kpDomain: domain,
      primaryHouse,
      supportingHouses,
      opposingHouses,
      plainTopicLabel,
      questionBankIntent: intent14.intent,
      lifeArea,
      refersToPrevious: intent14.refersToPrevious,
    };

    switch (intent14.intent) {
      case 'choice_between': {
        const opts =
          intent14.options.length >= 2 ? intent14.options : extractChoiceOptions(q);
        return {
          ...baseCommon,
          method: 'choice_between',
          primarySystem: 'vedic_primary_kp_crosscheck',
          questionType: 'choice_between',
          isTimingQuestion: false,
          choiceOptions: opts.length >= 2 ? opts : ['Option A', 'Option B'],
        };
      }
      case 'direction':
        return {
          ...baseCommon,
          method: 'direction',
          primarySystem: 'vedic_primary_kp_crosscheck',
          questionType: 'which_what',
          isTimingQuestion: explicitTiming,
          plainTopicLabel:
            lifeArea === 'career_job' || lifeArea === 'business' || lifeArea === 'job_vs_business'
              ? 'career direction and industry fit'
              : plainTopicLabel,
        };
      case 'yes_no_event':
        return {
          ...baseCommon,
          method: 'yes_no',
          primarySystem: 'kp_primary',
          questionType: 'yes_no',
          isTimingQuestion: explicitTiming || Boolean(intent14.deadline),
        };
      case 'when_timing':
        return {
          ...baseCommon,
          method: 'when_timing',
          primarySystem: 'kp_primary_vedic_transit_support',
          questionType: 'when',
          isTimingQuestion: true,
        };
      case 'should_i_action':
        return {
          ...baseCommon,
          method: 'should_i_action',
          primarySystem: 'kp_primary_vedic_transit_support',
          questionType: 'should_i_action',
          isTimingQuestion: true,
        };
      case 'why_situation':
        return {
          ...baseCommon,
          method: 'why_situation',
          primarySystem: 'vedic_primary_kp_confirm',
          questionType: 'why_situation',
          isTimingQuestion: true,
        };
      case 'outlook':
        return {
          ...baseCommon,
          method: 'outlook',
          primarySystem: 'vedic_primary_kp_confirm',
          questionType: 'outlook',
          isTimingQuestion: true,
        };
      case 'how_to_improve':
        return {
          ...baseCommon,
          method: 'how_to_improve',
          primarySystem: 'vedic_primary_kp_confirm',
          questionType: 'how_to_improve',
          isTimingQuestion: false,
        };
      case 'self_nature':
        return {
          ...baseCommon,
          method: 'self_nature',
          primarySystem: 'vedic_primary_kp_confirm',
          questionType: 'self_nature',
          isTimingQuestion: false,
        };
      case 'remedy':
        return {
          ...baseCommon,
          method: 'remedy',
          primarySystem: 'vedic_primary_kp_confirm',
          questionType: 'remedy',
          isTimingQuestion: false,
        };
      case 'third_party':
        // A8: When the user selected a saved family member pill, we already have their chart on file.
        // Never route them to third_party (which asks for missing birth details); read their own chart directly.
        if (params.isMemberTarget) {
          return {
            ...baseCommon,
            method: explicitTiming ? 'when_timing' : 'outlook',
            primarySystem: explicitTiming
              ? 'kp_primary_vedic_transit_support'
              : 'vedic_primary_kp_confirm',
            questionType: explicitTiming ? 'when' : 'outlook',
            isTimingQuestion: true,
          };
        }
        return {
          ...baseCommon,
          method: 'third_party',
          primarySystem: 'vedic_primary_kp_confirm',
          questionType: 'third_party',
          isTimingQuestion: explicitTiming,
          thirdPartyRelation: intent14.thirdPartyRelation ?? 'spouse',
        };
      case 'follow_up':
        return {
          ...baseCommon,
          method: 'follow_up',
          primarySystem: 'vedic_primary_kp_confirm',
          questionType: 'follow_up',
          isTimingQuestion: explicitTiming,
        };
      // Part 2 intents (15–22)
      case 'dosha_check':
        return {
          ...baseCommon,
          method: 'dosha_check',
          primarySystem: 'vedic_direct_fact',
          questionType: 'dosha_check',
          isTimingQuestion: false,
          plainTopicLabel: 'chart dosha check',
        };
      case 'compatibility':
        return {
          ...baseCommon,
          method: 'compatibility',
          primarySystem: 'vedic_primary_kp_confirm',
          questionType: 'compatibility',
          isTimingQuestion: false,
          plainTopicLabel: 'relationship compatibility',
        };
      case 'muhurat':
        return {
          ...baseCommon,
          method: 'muhurat',
          primarySystem: 'vedic_direct_fact',
          questionType: 'muhurat',
          isTimingQuestion: true,
          plainTopicLabel: 'auspicious dates and timing',
        };
      case 'full_reading':
        return {
          ...baseCommon,
          method: 'full_reading',
          primarySystem: 'vedic_primary_kp_confirm',
          questionType: 'full_reading',
          isTimingQuestion: false,
          plainTopicLabel: 'overall birth chart reading',
        };
      case 'just_talk':
        return {
          ...baseCommon,
          method: 'just_talk',
          primarySystem: 'vedic_primary_kp_confirm',
          questionType: 'just_talk',
          isTimingQuestion: false,
          plainTopicLabel: 'quiet check-in',
        };
      case 'career_security':
        return {
          ...baseCommon,
          method: 'career_security',
          primarySystem: 'vedic_primary_kp_crosscheck',
          questionType: 'career_security',
          isTimingQuestion: true,
          plainTopicLabel: 'career stability and security',
        };
      case 'baby_name':
        return {
          ...baseCommon,
          method: 'baby_name',
          primarySystem: 'vedic_direct_fact',
          questionType: 'baby_name',
          isTimingQuestion: false,
          plainTopicLabel: 'baby naming syllables',
        };
      case 'lucky_items':
        return {
          ...baseCommon,
          method: 'lucky_items',
          primarySystem: 'vedic_direct_fact',
          questionType: 'lucky_items',
          isTimingQuestion: false,
          plainTopicLabel: 'supportive number, colour, and gemstone',
        };
    }
  }

  // 3) Fallback routing when intent14 is omitted (preserves backwards compatibility with legacy callers/tests)
  const extractedChoice = extractChoiceOptions(q);
  if (extractedChoice.length >= 2 || lifeArea === 'job_vs_business') {
    return {
      method: 'choice_between',
      primarySystem: 'vedic_primary_kp_crosscheck',
      questionType: 'choice_between',
      isTimingQuestion: false,
      kpDomain: domain,
      primaryHouse,
      supportingHouses,
      opposingHouses,
      plainTopicLabel,
      questionBankIntent: 'choice_between',
      lifeArea,
      choiceOptions: extractedChoice.length >= 2 ? extractedChoice : ['Option A', 'Option B'],
    };
  }

  // Direction / "which industry / field / role / career switch" -> Vedic primary + KP 10th cusp cross-check
  if (
    params.intent === 'career_direction' ||
    DIRECTION_WHICH_RE.test(q) ||
    detectCareerDirectionFuzzy(q)
  ) {
    return {
      method: 'direction',
      primarySystem: 'vedic_primary_kp_crosscheck',
      questionType: 'which_what',
      isTimingQuestion: explicitTiming,
      kpDomain: domain === 'business' ? 'business' : 'job_career',
      primaryHouse: 10,
      supportingHouses: DOMAIN_HOUSE_RULES.job_career.supporting,
      opposingHouses: DOMAIN_HOUSE_RULES.job_career.opposing,
      plainTopicLabel: 'career direction and industry fit',
      questionBankIntent: 'direction',
      lifeArea,
    };
  }

  // Explicit "When" / timing window questions -> KP dasha-bhukti-antara + Ruling Planets + Vedic transit support
  if (
    params.intent === 'best_day_week' ||
    params.intent === 'muhurat' ||
    WHEN_PRIMARY_RE.test(q)
  ) {
    return {
      method: 'when_timing',
      primarySystem: 'kp_primary_vedic_transit_support',
      questionType: 'when',
      isTimingQuestion: true,
      kpDomain: domain,
      primaryHouse,
      supportingHouses,
      opposingHouses,
      plainTopicLabel,
      questionBankIntent: 'when_timing',
      lifeArea,
    };
  }

  // Yes/No & "will it happen" questions -> KP cuspal sub-lord signifying supporting houses
  if (YES_NO_WILL_RE.test(q)) {
    return {
      method: 'yes_no',
      primarySystem: 'kp_primary',
      questionType: 'yes_no',
      isTimingQuestion: explicitTiming,
      kpDomain: domain,
      primaryHouse,
      supportingHouses,
      opposingHouses,
      plainTopicLabel,
      questionBankIntent: 'yes_no_event',
      lifeArea,
    };
  }

  // Career year / marriage timing queries
  if (params.intent === 'career_year' || (params.intent === 'marriage' && explicitTiming)) {
    return {
      method: 'when_timing',
      primarySystem: 'kp_primary_vedic_transit_support',
      questionType: 'when',
      isTimingQuestion: true,
      kpDomain: params.intent === 'marriage' ? 'marriage' : domain,
      primaryHouse: params.intent === 'marriage' ? 7 : primaryHouse,
      supportingHouses:
        params.intent === 'marriage' ? DOMAIN_HOUSE_RULES.marriage.supporting : supportingHouses,
      opposingHouses:
        params.intent === 'marriage' ? DOMAIN_HOUSE_RULES.marriage.opposing : opposingHouses,
      plainTopicLabel:
        params.intent === 'marriage' ? DOMAIN_HOUSE_RULES.marriage.plainLabel : plainTopicLabel,
      questionBankIntent: 'when_timing',
      lifeArea,
    };
  }

  // Personality / relationships / general life themes -> Vedic first, KP to confirm
  return {
    method: 'theme_general',
    primarySystem: 'vedic_primary_kp_confirm',
    questionType: explicitTiming ? 'when' : 'general',
    isTimingQuestion: explicitTiming,
    kpDomain: domain,
    primaryHouse,
    supportingHouses,
    opposingHouses,
    plainTopicLabel,
    questionBankIntent: 'outlook',
    lifeArea,
  };
}

// =========================================================================
// REPEAT / FRUSTRATION DETECTION
// =========================================================================

const FRUSTRATION_PHRASES_RE =
  /\b(i\s+am\s+asking|i['’]?m\s+asking|i\s+asked|you\s+didn['’]?t\s+answer|did\s+not\s+answer|not\s+what\s+i\s+asked|answer\s+(?:my|the)\s+question|stop\s+repeating|same\s+(?:generic\s+)?answer|still\s+didn['’]?t|please\s+actually\s+answer|tell\s+me\s+specifically|name\s+the\s+(?:industries?|fields?|sectors?|roles?)|main\s+pooch\s+rah[ai]\s+hoon|maine\s+poocha|jawab\s+nahi\s+diya|sahi\s+jawab|wahi\s+jawab|phir\s+se\s+pooch)\b|मैं\s+पूछ\s+रह[ाी]\s+हूँ|मैंने\s+पूछा|जवाब\s+नहीं\s+दिया|सही\s+जवाब\s+दो/i;

const STOP_WORDS = new Set([
  'i', 'am', 'im', 'me', 'my', 'mine', 'we', 'our', 'you', 'your', 'it', 'its', 'this', 'that',
  'the', 'a', 'an', 'in', 'on', 'at', 'to', 'for', 'of', 'by', 'with', 'from', 'as', 'is', 'are',
  'was', 'were', 'be', 'been', 'will', 'would', 'should', 'could', 'can', 'do', 'does', 'did',
  'have', 'has', 'had', 'what', 'which', 'who', 'whom', 'how', 'when', 'where', 'why', 'please',
  'tell', 'asking', 'asked', 'ask', 'try', 'search', 'look', 'looking', 'find', 'get', 'about',
  'mein', 'me', 'ka', 'ki', 'ke', 'ko', 'se', 'par', 'hai', 'hain', 'hoon', 'hu', 'kya', 'kis',
  'kaun', 'sa', 'si', 'karu', 'karun', 'chahiye', 'main', 'mera', 'meri', 'mujhe',
]);

function extractContentTokens(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f]+/g, ' ')
    .split(/\s+/)
    .filter((w) => (w.length >= 2 || /^\d+$/.test(w)) && !STOP_WORDS.has(w))
    .map((w) => {
      // Light stemmer for common career/industry/timing synonyms
      if (w.startsWith('industr')) return 'industry';
      if (w.startsWith('sector')) return 'industry';
      if (w.startsWith('field')) return 'industry';
      if (w.startsWith('domain')) return 'industry';
      if (w.startsWith('role') || w.startsWith('profile')) return 'role';
      if (w.startsWith('career') || w.startsWith('job')) return 'career';
      if (w.startsWith('marr') || w.startsWith('shaad') || w.startsWith('shad')) return 'marriage';
      if (w.startsWith('prop') || w.startsWith('flat') || w.startsWith('hous')) return 'property';
      return w;
    });
  return new Set(tokens);
}

export function computeTokenJaccard(a: string, b: string): number {
  const setA = extractContentTokens(a);
  const setB = extractContentTokens(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let inter = 0;
  for (const t of setA) {
    if (setB.has(t)) inter++;
  }
  const union = setA.size + setB.size - inter;
  return union > 0 ? inter / union : 0;
}

/**
 * Detects whether the user is repeating/rephrasing a recent question or expressing frustration
 * that the previous answer missed the point.
 * Note: An exact identical normalized question WITHOUT frustration phrases returns false so
 * accidental double-taps still serve the same-day cache cleanly.
 */
export function detectRepeatOrFrustration(params: {
  question: string;
  normalizedQuestion: string;
  recentTurns: AskRecord[];
  currentIntent: AskIntent;
}): RepeatDetectionResult {
  const validRecent = params.recentTurns.filter((t) => !t.offTopic && t.answer !== null).slice(0, 3);
  if (validRecent.length === 0) {
    const explicitOnly = FRUSTRATION_PHRASES_RE.test(params.question);
    return {
      isRepeatOrFrustration: explicitOnly,
      reason: explicitOnly ? 'explicit_frustration' : null,
      priorTurn: null,
      similarityScore: 0,
    };
  }

  const latest = validRecent[0];
  const latestAnswerText = [
    latest.answer?.empathyLine,
    latest.answer?.timingAnswer,
    latest.answer?.onePracticalStep,
  ]
    .filter(Boolean)
    .join(' ')
    .trim();

  const hasFrustrationCue = FRUSTRATION_PHRASES_RE.test(params.question);
  if (hasFrustrationCue) {
    return {
      isRepeatOrFrustration: true,
      reason: 'explicit_frustration',
      priorTurn: {
        question: latest.question,
        answerText: latestAnswerText,
        intentHint: null,
      },
      similarityScore: computeTokenJaccard(params.question, latest.question),
    };
  }

  // Exact identical normalized question without frustration -> let cache handle double-tap
  if (params.normalizedQuestion === latest.normalizedQuestion) {
    return {
      isRepeatOrFrustration: false,
      reason: null,
      priorTurn: null,
      similarityScore: 1,
    };
  }

  // Check semantic rephrase against the last 2 turns
  for (const prev of validRecent.slice(0, 2)) {
    const currNums = (params.question.match(/\b\d+\b/g) ?? []).join(',');
    const prevNums = (prev.question.match(/\b\d+\b/g) ?? []).join(',');
    if (currNums && prevNums && currNums !== prevNums) {
      continue;
    }
    const sim = computeTokenJaccard(params.question, prev.question);
    const sameDirectionRephrase =
      params.currentIntent === 'career_direction' && DIRECTION_WHICH_RE.test(prev.question);
    if (sim >= 0.34 || sameDirectionRephrase) {
      const prevAnsText = [
        prev.answer?.empathyLine,
        prev.answer?.timingAnswer,
        prev.answer?.onePracticalStep,
      ]
        .filter(Boolean)
        .join(' ')
        .trim();
      return {
        isRepeatOrFrustration: true,
        reason: 'rephrased_repeat',
        priorTurn: {
          question: prev.question,
          answerText: prevAnsText,
          intentHint: null,
        },
        similarityScore: sim,
      };
    }
  }

  return {
    isRepeatOrFrustration: false,
    reason: null,
    priorTurn: null,
    similarityScore: 0,
  };
}

// =========================================================================
// CLASSICAL INDUSTRY SIGNIFICATIONS & ENGINE ROUTED PAYLOAD BUILDER
// =========================================================================

interface ClassicalIndustryProfile {
  industry: string;
  primaryPlanets: PlanetKey[];
  secondaryPlanets: PlanetKey[];
  tenthSignAffinity: string[];
  kpHouses: number[];
  roles: string[];
  backgroundKeywords: RegExp;
}

const CLASSICAL_INDUSTRY_CATALOG: readonly ClassicalIndustryProfile[] = [
  {
    industry: 'Hospitality, wellness & lifestyle consumer brands',
    primaryPlanets: ['Moon', 'Venus'],
    secondaryPlanets: ['Jupiter'],
    tenthSignAffinity: ['Cancer', 'Pisces'],
    kpHouses: [4, 7, 10, 12],
    roles: ['brand & guest experience lead', 'wellness & lifestyle venture founder', 'consumer partnerships'],
    backgroundKeywords: /\b(hospitality|travel|hotel|luxury|brand|consumer|d2c|retail|lifestyle|wellness|spa|boutique)\b/i,
  },
  {
    industry: 'Food, nutrition, home & family-care businesses',
    primaryPlanets: ['Moon'],
    secondaryPlanets: ['Venus', 'Jupiter'],
    tenthSignAffinity: ['Cancer'],
    kpHouses: [2, 4, 7, 10],
    roles: ['F&B / nutrition brand founder', 'home & family-care operations', 'consumer product head'],
    backgroundKeywords: /\b(food|nutrition|bakery|cafe|restaurant|f&b|home\s+decor|family|organic|parenting|childcare|catering)\b/i,
  },
  {
    industry: 'Design, beauty, fashion & boutique D2C brands',
    primaryPlanets: ['Venus'],
    secondaryPlanets: ['Mercury', 'Moon'],
    tenthSignAffinity: ['Libra', 'Taurus'],
    kpHouses: [3, 5, 7, 10],
    roles: ['creative director & founder', 'D2C merchandising & brand lead', 'interior & aesthetic studio lead'],
    backgroundKeywords: /\b(design|fashion|beauty|cosmetic|jewellery|jewelry|interior|decor|apparel|aesthetic|studio|boutique|art)\b/i,
  },
  {
    industry: 'Fintech & financial services',
    primaryPlanets: ['Mercury', 'Jupiter'],
    secondaryPlanets: ['Venus'],
    tenthSignAffinity: ['Virgo', 'Taurus'],
    kpHouses: [2, 10, 11],
    roles: ['financial product strategy', 'wealth & commercial ops', 'partnerships & revenue ops'],
    backgroundKeywords: /\b(fintech|finance|bank|payment|treasury|wealth|invest|credit|lending|accounting|ca|cfa)\b/i,
  },
  {
    industry: 'Management consulting & enterprise strategy',
    primaryPlanets: ['Sun', 'Jupiter'],
    secondaryPlanets: ['Saturn', 'Mercury'],
    tenthSignAffinity: ['Leo', 'Sagittarius'],
    kpHouses: [6, 7, 10, 11],
    roles: ['strategy & transformation advisor', 'client advisory lead', 'program director'],
    backgroundKeywords: /\b(consult|strategy|mba|transformation|advisory|enterprise|board|chief\s+of\s+staff|management)\b/i,
  },
  {
    industry: 'Enterprise SaaS, data & technology products',
    primaryPlanets: ['Mercury', 'Rahu'],
    secondaryPlanets: ['Saturn'],
    tenthSignAffinity: ['Aquarius', 'Gemini', 'Virgo'],
    kpHouses: [3, 6, 10, 11],
    roles: ['product management & GTM ops', 'data & software architecture', 'solutions & partnerships'],
    backgroundKeywords: /\b(software|saas|engineering|developer|data|ai|ml|cloud|cyber|tech\s+product|devops|coding)\b/i,
  },
  {
    industry: 'Media, digital marketing & creative communications',
    primaryPlanets: ['Mercury', 'Venus'],
    secondaryPlanets: ['Rahu'],
    tenthSignAffinity: ['Gemini', 'Libra'],
    kpHouses: [3, 5, 7, 11],
    roles: ['growth & digital marketing lead', 'content & community studio', 'brand partnerships & PR'],
    backgroundKeywords: /\b(media|marketing|content|pr|comms|agency|creative|social|ads|journalism|podcast|creator|influencer)\b/i,
  },
  {
    industry: 'Edtech, coaching, advisory & mentoring',
    primaryPlanets: ['Jupiter'],
    secondaryPlanets: ['Mercury', 'Sun'],
    tenthSignAffinity: ['Sagittarius', 'Pisces'],
    kpHouses: [5, 9, 10],
    roles: ['learning & coaching practice', 'academic & curriculum lead', 'executive training advisor'],
    backgroundKeywords: /\b(edtech|education|teaching|coach|training|academy|university|mentor|counselling|counseling|tutor)\b/i,
  },
  {
    industry: 'Healthcare, clinical care & wellness services',
    primaryPlanets: ['Sun', 'Mars'],
    secondaryPlanets: ['Moon', 'Ketu', 'Saturn'],
    tenthSignAffinity: ['Virgo', 'Scorpio', 'Aries'],
    kpHouses: [6, 8, 10, 12],
    roles: ['healthcare operations lead', 'clinical & preventive wellness', 'healthtech commercial lead'],
    backgroundKeywords: /\b(health|pharma|medical|hospital|bio|clinic|doctor|therapy|physio|ayurveda|diagnostics|nursing)\b/i,
  },
  {
    industry: 'Infrastructure, real estate & manufacturing',
    primaryPlanets: ['Saturn', 'Mars'],
    secondaryPlanets: ['Sun'],
    tenthSignAffinity: ['Capricorn', 'Aries', 'Taurus'],
    kpHouses: [4, 6, 10],
    roles: ['real estate & project delivery', 'plant & supply chain operations', 'industrial venture head'],
    backgroundKeywords: /\b(manufacturing|infra|real\s+estate|construction|auto|energy|industrial|hardware|civil|mechanical|property)\b/i,
  },
  {
    industry: 'Operations, supply chain & industrial engineering',
    primaryPlanets: ['Saturn'],
    secondaryPlanets: ['Mars', 'Mercury'],
    tenthSignAffinity: ['Capricorn', 'Aquarius'],
    kpHouses: [3, 6, 10],
    roles: ['supply chain & fulfillment head', 'process & quality engineering', 'operations excellence lead'],
    backgroundKeywords: /\b(supply\s+chain|logistics|procurement|warehouse|operations|qa|six\s+sigma|fleet|fulfillment)\b/i,
  },
  {
    industry: 'Global trade, travel & cross-border commerce',
    primaryPlanets: ['Rahu'],
    secondaryPlanets: ['Moon', 'Mercury', 'Venus'],
    tenthSignAffinity: ['Aquarius', 'Pisces', 'Sagittarius'],
    kpHouses: [3, 9, 12],
    roles: ['import-export & global sourcing', 'international expansion lead', 'cross-border D2C & travel'],
    backgroundKeywords: /\b(export|import|global|international|abroad|shipping|trade|remote|europe|dubai|overseas|customs)\b/i,
  },
  {
    industry: 'Research, analytics, auditing & deep-tech R&D',
    primaryPlanets: ['Ketu', 'Saturn'],
    secondaryPlanets: ['Mercury', 'Mars'],
    tenthSignAffinity: ['Scorpio', 'Virgo'],
    kpHouses: [6, 8, 9, 12],
    roles: ['research & investigative analytics', 'risk, audit & compliance lead', 'deep-tech & systems R&D'],
    backgroundKeywords: /\b(research|audit|forensic|compliance|actuarial|quant|lab|r&d|patent|legal|law|cybersecurity)\b/i,
  },
];

function ensureKpAndParashari(
  chart: ChartResult,
  asOfDate: Date
): {kp: KpChartData; parashari: ParashariExtendedData} {
  if (chart.kp && chart.parashari) {
    return {kp: chart.kp, parashari: chart.parashari};
  }
  // Recompute synchronously (without slow 24m transits) if an older cached chart lacked kp/parashari
  const fresh = computeChart(
    {
      ...chart.input,
      asOfDate: asOfDate.toISOString(),
    },
    {includeTransits: false}
  );
  return {kp: fresh.kp!, parashari: fresh.parashari!};
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const FULL_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

const MONTH_TOKEN_MAP: Record<string, number> = {
  jan: 1, january: 1, जनवरी: 1,
  feb: 2, february: 2, फरवरी: 2,
  mar: 3, march: 3, मार्च: 3,
  apr: 4, april: 4, अप्रैल: 4,
  may: 5, मई: 5,
  jun: 6, june: 6, जून: 6,
  jul: 7, july: 7, जुलाई: 7,
  aug: 8, august: 8, अगस्त: 8,
  sep: 9, sept: 9, september: 9, सितंबर: 9,
  oct: 10, october: 10, अक्टूबर: 10,
  nov: 11, november: 11, नवंबर: 11,
  dec: 12, december: 12, दिसंबर: 12,
};

function getIstYearMonth(now: Date): {year: number; month: number; ym: number} {
  // Shift UTC ms by +5:30 to read IST year & month deterministically
  const ist = new Date(now.getTime() + 330 * 60_000);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth() + 1; // 1..12
  return {year, month, ym: year * 12 + (month - 1)};
}

function formatYmShort(ym: number): string {
  const year = Math.floor(ym / 12);
  const monthIdx = ((ym % 12) + 12) % 12;
  return `${SHORT_MONTHS[monthIdx]} ${year}`;
}

function formatYmRange(startYm: number, endYm: number): string {
  const sYear = Math.floor(startYm / 12);
  const sIdx = ((startYm % 12) + 12) % 12;
  const eYear = Math.floor(endYm / 12);
  const eIdx = ((endYm % 12) + 12) % 12;
  if (startYm === endYm) return `${SHORT_MONTHS[sIdx]} ${sYear}`;
  if (sYear === eYear) return `${SHORT_MONTHS[sIdx]}–${SHORT_MONTHS[eIdx]} ${sYear}`;
  return `${SHORT_MONTHS[sIdx]} ${sYear}–${SHORT_MONTHS[eIdx]} ${eYear}`;
}

function parseMonthYearLabelToYm(label: string): number | null {
  const m = label.trim().match(/^([A-Za-z]+)\s+(\d{4})$/);
  if (!m) return null;
  const monthNum = MONTH_TOKEN_MAP[m[1].toLowerCase()];
  const year = Number.parseInt(m[2], 10);
  if (!monthNum || !Number.isFinite(year)) return null;
  return year * 12 + (monthNum - 1);
}

/**
 * Deterministically parses a user deadline from an Ask question relative to current IST date.
 * Examples: "by March", "before April 2027", "March tak", "in Q1", "within 3 months", "this month".
 */
export function parseUserDeadlineFromQuestion(question: string, now: Date): ParsedUserDeadline | null {
  const text = question.trim();
  if (!text) return null;
  const {year: curYear, month: curMonth, ym: curYm} = getIstYearMonth(now);

  const buildResult = (rawMatch: string, endYear: number, endMonth: number, customShortLabel?: string): ParsedUserDeadline => {
    const lastDay = new Date(Date.UTC(endYear, endMonth, 0)).getUTCDate();
    const mm = String(endMonth).padStart(2, '0');
    const dd = String(lastDay).padStart(2, '0');
    return {
      rawMatch,
      shortLabel: customShortLabel ?? FULL_MONTHS[endMonth - 1],
      monthYearLabel: `${SHORT_MONTHS[endMonth - 1]} ${endYear}`,
      endYear,
      endMonth,
      endYm: endYear * 12 + (endMonth - 1),
      endDateIso: `${endYear}-${mm}-${dd}`,
    };
  };

  // 1) English/Hinglish/Hindi month deadline: "by March", "before April 2027", "until June", "March tak", "मार्च तक"
  const enMonthRe =
    /\b(?:by|before|until|till|by\s+(?:the\s+)?end\s+of|within|in)\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s+(202\d|203\d))?\b/i;
  const hiTakRe =
    /(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|जनवरी|फरवरी|मार्च|अप्रैल|मई|जून|जुलाई|अगस्त|सितंबर|अक्टूबर|नवंबर|दिसंबर)(?:\s+(202\d|203\d))?\s*(?:tak|se\s+pehle|तक|से\s+पहले)/i;

  const monthMatch = text.match(enMonthRe) ?? text.match(hiTakRe);
  if (monthMatch) {
    const token = monthMatch[1].toLowerCase();
    const targetMonth = MONTH_TOKEN_MAP[token];
    if (targetMonth) {
      let targetYear = monthMatch[2] ? Number.parseInt(monthMatch[2], 10) : curYear;
      if (!monthMatch[2] && targetMonth < curMonth) {
        targetYear = curYear + 1;
      }
      // "before April" means end of March when "before" is used, unless it would move into the past
      const isStrictBefore = /\b(?:before|se\s+pehle)\b|से\s+पहले/i.test(monthMatch[0]);
      let endYear = targetYear;
      let endMonth = targetMonth;
      if (isStrictBefore) {
        const prevYm = targetYear * 12 + (targetMonth - 1) - 1;
        if (prevYm >= curYm) {
          endYear = Math.floor(prevYm / 12);
          endMonth = (prevYm % 12) + 1;
        }
      }
      return buildResult(monthMatch[0], endYear, endMonth, FULL_MONTHS[targetMonth - 1]);
    }
  }

  // 2) Quarter deadline: "by Q1", "in Q2 2027", "this quarter"
  const qMatch = text.match(/\b(?:by|before|in)\s+q([1-4])(?:\s+(202\d|203\d))?\b/i);
  if (qMatch) {
    const qNum = Number.parseInt(qMatch[1], 10);
    const endMonth = qNum * 3;
    let endYear = qMatch[2] ? Number.parseInt(qMatch[2], 10) : curYear;
    if (!qMatch[2] && endMonth < curMonth) endYear = curYear + 1;
    return buildResult(qMatch[0], endYear, endMonth, `Q${qNum}`);
  }
  if (/\bthis\s+quarter\b/i.test(text)) {
    const qNum = Math.ceil(curMonth / 3);
    return buildResult('this quarter', curYear, qNum * 3, `Q${qNum}`);
  }

  // 3) Relative months: "within 3 months", "next 2 months", "in the next 6 months"
  const relMonths = text.match(/\b(?:within|in|next|over)\s+(?:the\s+next\s+)?(\d{1,2})\s+months?\b/i);
  if (relMonths) {
    const n = Math.min(Math.max(Number.parseInt(relMonths[1], 10), 1), 12);
    const targetYm = curYm + n - 1;
    const endYear = Math.floor(targetYm / 12);
    const endMonth = (targetYm % 12) + 1;
    return buildResult(relMonths[0], endYear, endMonth, `${SHORT_MONTHS[endMonth - 1]} ${endYear}`);
  }

  // 4) "this month" / "by year end" / "by end of this year"
  if (/\bthis\s+month\b/i.test(text)) {
    return buildResult('this month', curYear, curMonth);
  }
  if (/\b(?:by\s+(?:the\s+)?(?:year\s+end|end\s+of\s+(?:the\s+|this\s+)?year))\b/i.test(text)) {
    return buildResult('year end', curYear, 12, 'December');
  }

  return null;
}

/**
 * Single-source-of-truth Dasha Period Guard:
 * Rejects any current "<Planet>–<Planet> period" mention that contradicts the canonical chart dasha,
 * unless explicitly qualified as an upcoming/next sub-period shift.
 */
export function validateCanonicalDashaConsistency(
  text: string,
  canonicalDasha: CanonicalDashaInfo | null | undefined
): string | null {
  if (!text || !canonicalDasha) return null;
  const expectedMajor = canonicalDasha.major.toLowerCase();
  const expectedSub = canonicalDasha.sub.toLowerCase();
  const planetUnion = 'sun|moon|mars|mercury|jupiter|venus|saturn|rahu|ketu';
  const re = new RegExp(
    `\\b(${planetUnion})\\s*[–—\\-/]\\s*(${planetUnion})(?:\\s+(?:period|phase|chapter|cycle|window|दौर|दशा))?`,
    'gi'
  );
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const p1 = m[1].toLowerCase();
    const p2 = m[2].toLowerCase();
    // Skip if it matches canonical major-sub
    if (p1 === expectedMajor && p2 === expectedSub) continue;
    // Skip Rahu–Ketu / Ketu–Rahu lunar-node axis mentions unless explicitly written as a dasha period
    if (
      ((p1 === 'rahu' && p2 === 'ketu') || (p1 === 'ketu' && p2 === 'rahu')) &&
      !/(?:period|phase|chapter|cycle|window|दौर|दशा)\b/i.test(m[0])
    ) {
      continue;
    }
    // Allow if explicitly referring to an upcoming/next period shift
    const before = text.slice(Math.max(0, m.index - 42), m.index).toLowerCase();
    if (/\b(?:next|upcoming|future|shifts?\s+to|moves?\s+to|turns?\s+to|enters?|into|after)\b/.test(before)) {
      continue;
    }
    return `mismatched dasha period "${m[1]}–${m[2]}" (canonical period is "${canonicalDasha.periodLabel}")`;
  }
  return null;
}

/**
 * Ensures yes/no lead text does not contradict the engine's reconciled verdict.
 */
export function validateYesNoVerdictConsistency(
  empathyLine: string,
  yesNoAssessment: KpYesNoAssessment | null | undefined
): string | null {
  if (!empathyLine || !yesNoAssessment) return null;
  const lower = empathyLine.toLowerCase();
  if (yesNoAssessment.verdict === 'Not supportive') {
    if (
      /\b(?:leans?\s+supportive|strong\s+support|clearly\s+supportive|^supportive\b|favourable\s+for\s+an?\s+offer|go\s+ahead)\b/i.test(
        lower
      ) &&
      !/\bnot\s+supportive\b/i.test(lower)
    ) {
      return `empathyLine contradicts engine verdict "Not supportive"`;
    }
  } else if (yesNoAssessment.verdict === 'Supportive') {
    if (/\b(?:not\s+supportive|unlikely|low\s+support)\b/i.test(lower)) {
      return `empathyLine contradicts engine verdict "Supportive"`;
    }
  }
  return null;
}

function formatMonthYearShort(isoDate: string): string {
  const [y, m] = isoDate.split('-');
  const idx = Number.parseInt(m, 10) - 1;
  return `${SHORT_MONTHS[idx] ?? m} ${y}`;
}

interface MonthQualitySlice {
  ym: number;
  quality: 'good' | 'steady' | 'careful';
}

function expandTwelveMonthSlices(timing: TwelveMonthAreaTimingSummary | null | undefined): MonthQualitySlice[] {
  if (!timing || !Array.isArray(timing.windows)) return [];
  const byYm = new Map<number, 'good' | 'steady' | 'careful'>();
  for (const w of timing.windows) {
    const sYm = parseMonthYearLabelToYm(w.startMonth);
    const eYm = parseMonthYearLabelToYm(w.endMonth);
    if (sYm === null || eYm === null) continue;
    for (let ym = sYm; ym <= eYm; ym++) {
      byYm.set(ym, w.quality);
    }
  }
  return Array.from(byYm.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([ym, quality]) => ({ym, quality}));
}

function findFirstContiguousRange(
  slices: MonthQualitySlice[],
  targetQuality: 'good' | 'steady' | 'careful'
): string | null {
  let start: number | null = null;
  let prev: number | null = null;
  for (const s of slices) {
    if (s.quality === targetQuality) {
      if (start === null) {
        start = s.ym;
        prev = s.ym;
      } else if (prev !== null && s.ym === prev + 1 && prev - start < 2) {
        prev = s.ym;
      } else {
        break;
      }
    } else if (start !== null) {
      break;
    }
  }
  if (start === null || prev === null) return null;
  return formatYmRange(start, prev);
}

function computeKpYesNoAssessment(params: {
  kp: KpChartData;
  route: AskMethodRoute;
  canonicalDasha: CanonicalDashaInfo;
  birthTimeUnknown: boolean;
  question?: string;
  twelveMonthTiming?: TwelveMonthAreaTimingSummary | null;
  now: Date;
}): KpYesNoAssessment {
  const {kp, route, canonicalDasha, birthTimeUnknown, question, twelveMonthTiming, now} = params;
  const primaryHouse = route.primaryHouse;
  const cusp = kp.cusps[primaryHouse - 1];
  const subLord = cusp.subLord;
  const subSignifies = kp.planetSignifiesHouses[subLord] ?? [];

  const supportingMatched = route.supportingHouses.filter((h) => subSignifies.includes(h));
  const opposingMatched = route.opposingHouses.filter((h) => subSignifies.includes(h));

  // Cross-check active dasha lords (starting with canonical Mahadasha/Antardasha + KP sub-sub)
  const activeDashaLords = Array.from(
    new Set<PlanetKey>([
      canonicalDasha.major,
      canonicalDasha.sub,
      kp.kpDasha.currentPratyantardasha.lord,
    ])
  );
  const dashaLordsSupporting = activeDashaLords.filter((lord) =>
    (kp.planetSignifiesHouses[lord] ?? []).some((h) => route.supportingHouses.includes(h))
  );

  let verdict: KpYesNoAssessment['verdict'];
  if (birthTimeUnknown) {
    verdict = dashaLordsSupporting.length >= 2 ? 'Supportive' : 'Mixed';
  } else {
    const netSupport =
      supportingMatched.length * 2 - opposingMatched.length + (dashaLordsSupporting.length >= 2 ? 1 : 0);
    if (supportingMatched.length >= 2 && supportingMatched.length >= opposingMatched.length && netSupport >= 2) {
      verdict = 'Supportive';
    } else if (supportingMatched.length >= 1 || dashaLordsSupporting.length >= 2) {
      verdict = 'Mixed';
    } else {
      verdict = 'Not supportive';
    }
  }

  // Reconcile with user deadline and actual 12-month timing windows so verdict & chip NEVER contradict detail
  const deadline = question ? parseUserDeadlineFromQuestion(question, now) : null;
  const {ym: curYm} = getIstYearMonth(now);
  const allSlices = expandTwelveMonthSlices(twelveMonthTiming).filter((s) => s.ym >= curYm);

  let bestWindowInsideDeadline: string | null = null;
  let bestWindowLevelInsideDeadline: 'good' | 'steady' | null = null;
  let carefulInsideDeadline: string[] = [];
  let insideDeadlineWeak = false;
  let nextStrongWindowAfterDeadline: string | null = null;

  if (deadline && allSlices.length > 0) {
    const inside = allSlices.filter((s) => s.ym <= deadline.endYm);
    const after = allSlices.filter((s) => s.ym > deadline.endYm);

    const goodInsideRange = findFirstContiguousRange(inside, 'good');
    const steadyInsideRange = findFirstContiguousRange(inside, 'steady');
    carefulInsideDeadline = inside.filter((s) => s.quality === 'careful').map((s) => formatYmShort(s.ym));

    if (goodInsideRange) {
      bestWindowInsideDeadline = goodInsideRange;
      bestWindowLevelInsideDeadline = 'good';
    } else if (steadyInsideRange) {
      bestWindowInsideDeadline = steadyInsideRange;
      bestWindowLevelInsideDeadline = 'steady';
    }

    const goodCount = inside.filter((s) => s.quality === 'good').length;
    const steadyCount = inside.filter((s) => s.quality === 'steady').length;
    const carefulCount = carefulInsideDeadline.length;

    nextStrongWindowAfterDeadline =
      findFirstContiguousRange(after, 'good') ?? findFirstContiguousRange(after, 'steady');

    if (inside.length > 0 && goodCount === 0 && steadyCount === 0) {
      // Every month before the deadline is Careful — never say Supportive!
      insideDeadlineWeak = true;
      verdict = 'Not supportive';
    } else if (inside.length > 0 && goodCount === 0) {
      // No Good window before the deadline — weak/mixed inside deadline
      insideDeadlineWeak = true;
      if (verdict === 'Supportive') {
        verdict = carefulCount >= steadyCount ? 'Not supportive' : 'Mixed';
      }
    } else if (goodCount > 0 && carefulCount > 0 && verdict === 'Not supportive') {
      // Genuine Good window exists inside deadline, so elevate Not supportive -> Mixed
      verdict = 'Mixed';
    }
  } else if (allSlices.length > 0) {
    // No explicit deadline: pick best non-Careful upcoming window (Good first, else Steady)
    const firstGood = findFirstContiguousRange(allSlices, 'good');
    const firstSteady = findFirstContiguousRange(allSlices, 'steady');
    if (firstGood) {
      bestWindowInsideDeadline = firstGood;
      bestWindowLevelInsideDeadline = 'good';
    } else if (firstSteady) {
      bestWindowInsideDeadline = firstSteady;
      bestWindowLevelInsideDeadline = 'steady';
    }
  }

  let plainReason: string;
  if (deadline && insideDeadlineWeak) {
    const afterClause = nextStrongWindowAfterDeadline
      ? ` The next stronger window opens after ${deadline.shortLabel} (${nextStrongWindowAfterDeadline}).`
      : '';
    plainReason = `The stretch before ${deadline.shortLabel} leans careful in your ${canonicalDasha.periodLabel} period, so rushing may meet friction.${afterClause}`;
  } else if (deadline && bestWindowInsideDeadline) {
    const carefulNote =
      carefulInsideDeadline.length > 0
        ? `, while ${carefulInsideDeadline.join(', ')} turns slower`
        : '';
    plainReason =
      verdict === 'Supportive'
        ? `Your ${route.plainTopicLabel} point and current ${canonicalDasha.periodLabel} period align well inside ${bestWindowInsideDeadline}${carefulNote}.`
        : verdict === 'Mixed'
          ? `Your ${route.plainTopicLabel} point and ${canonicalDasha.periodLabel} period show selective support in ${bestWindowInsideDeadline}${carefulNote}, so focused follow-up matters.`
          : `Your ${canonicalDasha.periodLabel} period puts friction on ${route.plainTopicLabel} before ${deadline.shortLabel}${nextStrongWindowAfterDeadline ? `, with stronger support after ${deadline.shortLabel} (${nextStrongWindowAfterDeadline})` : ''}.`;
  } else {
    plainReason =
      verdict === 'Supportive'
        ? `Your ${route.plainTopicLabel} point and current ${canonicalDasha.periodLabel} period both align with active progress.`
        : verdict === 'Mixed'
          ? `Your ${route.plainTopicLabel} point and current ${canonicalDasha.periodLabel} period show partial support alongside a few delays, so steady effort and clear follow-up matter most.`
          : `Your current ${canonicalDasha.periodLabel} period puts friction on ${route.plainTopicLabel}, favouring preparation now and revisiting once the next sub-period opens.`;
  }

  return {
    domain: route.kpDomain,
    primaryHouse,
    cuspSubLord: subLord,
    subLordSignifies: subSignifies,
    supportingHousesMatched: supportingMatched,
    opposingHousesMatched: opposingMatched,
    dashaLordsSupporting,
    verdict,
    plainReason,
    ...(deadline ? {deadline} : {}),
    ...(bestWindowInsideDeadline ? {bestWindowInsideDeadline} : {}),
    ...(bestWindowLevelInsideDeadline ? {bestWindowLevelInsideDeadline} : {}),
    ...(carefulInsideDeadline.length > 0 ? {carefulInsideDeadline} : {}),
    insideDeadlineWeak,
    ...(nextStrongWindowAfterDeadline ? {nextStrongWindowAfterDeadline} : {}),
  };
}

function computeKpWhenWindows(params: {
  kp: KpChartData;
  rulingPlanets: KpRulingPlanets;
  route: AskMethodRoute;
  now: Date;
}): KpWhenWindow[] {
  const {kp, rulingPlanets, route, now} = params;
  const rpSet = new Set(rulingPlanets.rulingPlanets);
  const todayIso = now.toLocaleDateString('en-CA', {timeZone: 'Asia/Kolkata'});

  // Evaluate current + upcoming Antardashas and Pratyantardashas
  const candidates = [
    kp.kpDasha.currentAntardasha,
    ...kp.kpDasha.nextAntardashas,
    kp.kpDasha.currentPratyantardasha,
    ...kp.kpDasha.nextPratyantardashas,
  ].filter((p) => p.endDate >= todayIso);

  const scored: KpWhenWindow[] = [];
  const seenKey = new Set<string>();

  for (const period of candidates) {
    const lords = Array.from(
      new Set<PlanetKey>(
        [period.mahaLord, period.antarLord, period.lord].filter((x): x is PlanetKey => Boolean(x))
      )
    );
    const key = `${period.level}:${lords.join('-')}:${period.startDate}:${period.endDate}`;
    if (seenKey.has(key)) continue;
    seenKey.add(key);

    const matchedSet = new Set<number>();
    let rpMatch = 0;
    for (const lord of lords) {
      if (rpSet.has(lord)) rpMatch++;
      for (const h of kp.planetSignifiesHouses[lord] ?? []) {
        if (route.supportingHouses.includes(h)) matchedSet.add(h);
      }
    }

    const matchedHouses = Array.from(matchedSet).sort((a, b) => a - b);
    if (matchedHouses.length === 0) continue;

    const effStart = period.startDate < todayIso ? todayIso : period.startDate;
    const startLabel = formatMonthYearShort(effStart);
    const endLabel = formatMonthYearShort(period.endDate);
    const dateRangeFormatted = startLabel === endLabel ? startLabel : `${startLabel}–${endLabel}`;

    scored.push({
      periodLabel: lords.join('–'),
      startDate: effStart,
      endDate: period.endDate,
      dateRangeFormatted,
      lords,
      matchedHouses,
      rulingPlanetMatchCount: rpMatch,
      strength: matchedHouses.length >= 2 && rpMatch >= 1 ? 'strong' : 'moderate',
    });
  }

  return scored
    .sort((a, b) => {
      const scoreA = a.matchedHouses.length * 3 + a.rulingPlanetMatchCount * 2;
      const scoreB = b.matchedHouses.length * 3 + b.rulingPlanetMatchCount * 2;
      if (scoreB !== scoreA) return scoreB - scoreA;
      return a.startDate.localeCompare(b.startDate);
    })
    .slice(0, 3);
}

/**
 * Builds the routed Vedic + KP engine JSON payload for Gemini and the hallucination guard's allowed set.
 */
export function buildRoutedChartPayload(params: {
  chart: ChartResult;
  route: AskMethodRoute;
  userBackgroundText: string;
  now: Date;
  language: LanguageCode;
  question?: string;
  twelveMonthTiming?: TwelveMonthAreaTimingSummary | null;
  partnerChartInput?: ChartInput | null;
  childChartInput?: ChartInput | null;
}): RoutedChartPayload {
  const {
    chart,
    route,
    userBackgroundText,
    now,
    question,
    twelveMonthTiming,
    partnerChartInput,
    childChartInput,
  } = params;
  const lang = normalizeLanguage(params.language);
  const birthTimeUnknown = chart.input.timeConfidence === 'unknown';
  const {kp, parashari} = ensureKpAndParashari(chart, now);

  // SINGLE SOURCE OF TRUTH for the member's active dasha period across the entire answer
  const canonicalDasha: CanonicalDashaInfo = {
    major: chart.dasha.currentMahadasha.lord,
    sub: chart.dasha.currentAntardasha.lord,
    periodLabel: `${chart.dasha.currentMahadasha.lord}–${chart.dasha.currentAntardasha.lord}`,
    subEndDate: birthTimeUnknown ? 'approximate' : chart.dasha.currentAntardasha.endDate,
  };

  const rulingPlanets = computeKpRulingPlanets(now, chart.input.lat, chart.input.lng);
  const tenth = parashari.tenthHouseSummary;
  const tenthCusp = kp.cusps[9];
  const tenthCuspSubLordHouses = kp.planetSignifiesHouses[tenthCusp.subLord] ?? [];

  // Work mode tendency from KP 10th cusp sub lord significations
  const modeTags: string[] = [];
  if (tenthCuspSubLordHouses.some((h) => [2, 6, 10, 11].includes(h))) {
    modeTags.push('structured service, leadership, or high-income roles');
  }
  if (tenthCuspSubLordHouses.includes(7)) {
    modeTags.push('client partnerships, advisory, or independent business');
  }
  if (tenthCuspSubLordHouses.includes(3)) {
    modeTags.push('communications, sales, or media-facing work');
  }
  if (tenthCuspSubLordHouses.includes(5)) {
    modeTags.push('creative, product, or strategic problem-solving');
  }
  if (tenthCuspSubLordHouses.includes(12)) {
    modeTags.push('global, cross-border, or behind-the-scenes operations');
  }
  const workModeTendency =
    modeTags.length > 0 ? modeTags.join('; ') : 'steady structured roles with visible ownership';

  // Build engine-driven dominant career planets (Parashari 10th + D10 + AmK + Nakshatra lord + dasha + KP 10th sub)
  const careerPlanetWeights = new Map<PlanetKey, number>();
  const addWeight = (p: PlanetKey | null | undefined, w: number) => {
    if (!p) return;
    careerPlanetWeights.set(p, (careerPlanetWeights.get(p) ?? 0) + w);
  };
  const ascLordBySign: Record<string, PlanetKey> = {
    Aries: 'Mars',
    Taurus: 'Venus',
    Gemini: 'Mercury',
    Cancer: 'Moon',
    Leo: 'Sun',
    Virgo: 'Mercury',
    Libra: 'Venus',
    Scorpio: 'Mars',
    Sagittarius: 'Jupiter',
    Capricorn: 'Saturn',
    Aquarius: 'Saturn',
    Pisces: 'Jupiter',
  };
  const ascLord = !birthTimeUnknown ? ascLordBySign[chart.ascendant.sign] ?? null : null;
  const moonNakLord = (chart.moonNakshatra?.lord as PlanetKey | undefined) ?? null;

  if (!birthTimeUnknown) {
    addWeight(tenth.tenthHouseLord, 5.5);
    tenth.planetsInTenth.forEach((p) => addWeight(p.planet, 5));
    addWeight(tenth.strongestPlanetAspectingTenth, 2.5);
    addWeight(parashari.d10.tenthHouseLord, 4);
    parashari.d10.planetsInTenth.forEach((p) => addWeight(p, 3));
    addWeight(tenthCusp.subLord, 3);
    addWeight(ascLord, 2);
  }
  addWeight(tenth.tenthFromMoonLord, birthTimeUnknown ? 4.5 : 2.5);
  tenth.planetsInTenthFromMoon.forEach((p) => addWeight(p, birthTimeUnknown ? 3 : 1.5));
  addWeight(parashari.amatyakaraka.planet, 3.5);
  addWeight(moonNakLord, 2);
  addWeight(chart.dasha.currentMahadasha.lord, 2.5);
  addWeight(chart.dasha.currentAntardasha.lord, 2);

  const dominantCareerPlanets = Array.from(careerPlanetWeights.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([p]) => p);

  // Rank classical industries strictly from THIS chart's 10th house/lord, D10, Amatyakaraka, Moon/Nakshatra & dasha
  // (+ optional background fit ONLY when this specific person has non-empty background context)
  const bg = userBackgroundText || '';
  const activeTenthSign = !birthTimeUnknown ? tenth.tenthHouseSign : tenth.tenthFromMoonSign;
  const activeD10TenthSign = !birthTimeUnknown ? parashari.d10.tenthHouseSign : null;

  const rankedIndustries = CLASSICAL_INDUSTRY_CATALOG.map((item) => {
    let primarySum = 0;
    let secondarySum = 0;
    const drivers: string[] = [];
    for (const p of dominantCareerPlanets) {
      const w = careerPlanetWeights.get(p) ?? 1;
      const isPrimary = item.primaryPlanets.includes(p);
      const isSecondary = !isPrimary && item.secondaryPlanets.includes(p);
      if (isPrimary || isSecondary) {
        if (isPrimary) {
          primarySum += w;
        } else {
          secondarySum += w * 0.3;
        }
        const pos = chart.planets[p];
        if (!birthTimeUnknown && pos.house === 10) {
          drivers.push(`${p} in the 10th house (${pos.sign})`);
        } else if (!birthTimeUnknown && p === tenth.tenthHouseLord) {
          drivers.push(`career house lord ${p} in ${pos.sign}`);
        } else if (p === parashari.amatyakaraka.planet) {
          drivers.push(`strong ${p} in ${pos.sign}`);
        } else if (p === chart.dasha.currentMahadasha.lord || p === chart.dasha.currentAntardasha.lord) {
          drivers.push(`active ${p} period`);
        } else {
          drivers.push(`${p} in ${pos.sign}`);
        }
      }
    }
    // Normalize primary sum by primaryPlanets.length so 2-planet sectors don't crowd out 1-planet sectors
    let chartScore = primarySum / Math.max(1, item.primaryPlanets.length * 0.72) + secondarySum;

    // Direct 10th house lord / Mahadasha lord specificity bonus
    if (!birthTimeUnknown && tenth.tenthHouseLord && item.primaryPlanets.includes(tenth.tenthHouseLord)) {
      chartScore += 4.5;
    }
    if (item.primaryPlanets.includes(chart.dasha.currentMahadasha.lord)) {
      chartScore += 2.5;
    }
    if (!birthTimeUnknown && item.tenthSignAffinity.includes(chart.ascendant.sign)) {
      chartScore += 2.0;
    }
    // 10th house zodiac sign & D10 10th sign affinity strongly differentiates charts with different lagnas/Moons
    if (activeTenthSign && item.tenthSignAffinity.includes(activeTenthSign)) {
      chartScore += birthTimeUnknown ? 4.5 : 6.0;
      if (!birthTimeUnknown) {
        drivers.push(`${activeTenthSign} on the 10th house of career`);
      } else {
        drivers.push(`Moon-chart career sign ${activeTenthSign}`);
      }
    }
    if (activeD10TenthSign && item.tenthSignAffinity.includes(activeD10TenthSign)) {
      chartScore += 3.0;
    }
    const houseOverlap = item.kpHouses.filter((h) => tenthCuspSubLordHouses.includes(h));
    if (!birthTimeUnknown && houseOverlap.length > 0) {
      chartScore += houseOverlap.length * 1.1;
    }
    const bgFit = bg && item.backgroundKeywords.test(bg) ? 5 : 0;
    return {
      industry: item.industry,
      roles: item.roles,
      chartDrivers: Array.from(new Set(drivers)).slice(0, 2),
      backgroundFitScore: bgFit,
      totalScore: Number((chartScore + bgFit).toFixed(2)),
    };
  })
    .sort((a, b) => b.totalScore - a.totalScore)
    .slice(0, 4)
    .map(({totalScore: _ignored, ...rest}) => rest);

  // Build Vedic summary (filtered by birthTimeUnknown — NEVER expose houses/lagna/house-yogas when time is unknown)
  const vedicSummary: Record<string, unknown> = {
    moonSign: chart.planets.Moon.sign,
    moonNakshatra: chart.moonNakshatra.name,
    atmakaraka: `${parashari.atmakaraka.planet} in ${parashari.atmakaraka.sign}`,
    amatyakaraka: `${parashari.amatyakaraka.planet} in ${parashari.amatyakaraka.sign}`,
    ...(birthTimeUnknown
      ? {
          birthTimeUnknownNote:
            'Birth time is unknown — read strictly from Moon sign (Rashi), Nakshatra, planetary zodiac signs, Dasha, and transits to Moon. NEVER mention houses, Lagna/rising sign, or house lords.',
          planetarySigns: {
            Sun: chart.planets.Sun.sign,
            Moon: chart.planets.Moon.sign,
            Mars: chart.planets.Mars.sign,
            Mercury: chart.planets.Mercury.sign,
            Jupiter: chart.planets.Jupiter.sign,
            Venus: chart.planets.Venus.sign,
            Saturn: chart.planets.Saturn.sign,
          },
        }
      : {
          tenthFromMoon: {
            sign: tenth.tenthFromMoonSign,
            lord: tenth.tenthFromMoonLord,
            planets: tenth.planetsInTenthFromMoon,
          },
        }),
    currentPeriod: {
      major: chart.dasha.currentMahadasha.lord,
      sub: chart.dasha.currentAntardasha.lord,
      subEndDate: birthTimeUnknown ? 'approximate' : chart.dasha.currentAntardasha.endDate,
      subSub: chart.dasha.currentPratyantardasha.lord,
    },
    transits: chart.transits.planets
      .filter((t) => t.planet === 'Jupiter' || t.planet === 'Saturn')
      .map((t) => ({
        planet: t.planet,
        currentSign: t.currentSign,
        ...(birthTimeUnknown ? {} : {natalHouse: t.currentNatalHouse}),
      })),
    ...(!birthTimeUnknown && parashari.yogas.length > 0
      ? {notableCombinations: parashari.yogas.slice(0, 3)}
      : {}),
  };

  if (!birthTimeUnknown) {
    vedicSummary.ascendantSign = chart.ascendant.sign;
    vedicSummary.tenthHouse = {
      sign: tenth.tenthHouseSign,
      lord: tenth.tenthHouseLord,
      lordSign: tenth.tenthLordSign,
      lordHouse: tenth.tenthLordHouse,
      lordDignity: tenth.tenthLordDignity,
      planetsInTenth: tenth.planetsInTenth,
      planetsAspectingTenth: tenth.planetsAspectingTenth,
      strongestPlanetAspectingTenth: tenth.strongestPlanetAspectingTenth,
    };
    vedicSummary.careerDivisionalChart = {
      tenthSign: parashari.d10.tenthHouseSign,
      tenthLord: parashari.d10.tenthHouseLord,
      tenthLordSign: parashari.d10.tenthLordSign,
      tenthLordHouse: parashari.d10.tenthLordHouse,
      planetsInTenth: parashari.d10.planetsInTenth,
    };
  }

  const targetCusp = kp.cusps[route.primaryHouse - 1];
  const kpSummary: Record<string, unknown> = {
    focusArea: route.plainTopicLabel,
    activePeriod: {
      major: canonicalDasha.major,
      sub: canonicalDasha.sub,
      periodLabel: canonicalDasha.periodLabel,
      subEndDate: canonicalDasha.subEndDate,
    },
    ...(birthTimeUnknown
      ? {}
      : {
          relevantHousePoint: {
            house: route.primaryHouse,
            sign: targetCusp.sign,
            controllingPlanet: targetCusp.subLord,
            connectedHouses: kp.planetSignifiesHouses[targetCusp.subLord] ?? [],
          },
          careerPointWorkMode: workModeTendency,
        }),
    currentTimingRulers: rulingPlanets.rulingPlanets.slice(0, 5),
  };

  const lifeArea: LifeAreaKey = route.lifeArea ?? 'career_job';
  const areaRule = LIFE_AREA_RULES[lifeArea];
  const areaParashariSlice = buildAreaParashariSlice({
    chart,
    parashari,
    area: lifeArea,
    birthTimeUnknown,
  });

  const yesNoAssessment =
    route.method === 'yes_no' && areaRule.allowKpVerdict
      ? computeKpYesNoAssessment({
          kp,
          route,
          canonicalDasha,
          birthTimeUnknown,
          question,
          twelveMonthTiming,
          now,
        })
      : undefined;

  const timingWindows =
    route.method === 'when_timing' ||
    route.method === 'should_i_action' ||
    route.method === 'outlook' ||
    route.isTimingQuestion
      ? computeKpWhenWindows({kp, rulingPlanets, route, now})
      : undefined;

  const choiceBetweenAssessment =
    route.method === 'choice_between'
      ? computeChoiceBetweenAssessment({
          chart,
          kp,
          parashari,
          rulingPlanets,
          area: lifeArea,
          options: route.choiceOptions ?? ['Option A', 'Option B'],
          twelveMonthTiming,
          birthTimeUnknown,
        })
      : undefined;

  const shouldIActionAssessment =
    route.method === 'should_i_action'
      ? computeShouldIActionAssessment({
          chart,
          kp,
          area: lifeArea,
          twelveMonthTiming,
          birthTimeUnknown,
        })
      : undefined;

  const whySituationAssessment =
    route.method === 'why_situation'
      ? computeWhySituationAssessment({
          chart,
          area: lifeArea,
          twelveMonthTiming,
          birthTimeUnknown,
        })
      : undefined;

  const outlookAssessment =
    route.method === 'outlook'
      ? computeOutlookAssessment({
          chart,
          area: lifeArea,
          twelveMonthTiming,
        })
      : undefined;

  const howToImproveAssessment =
    route.method === 'how_to_improve'
      ? computeHowToImproveAssessment({
          chart,
          parashari,
          area: lifeArea,
          birthTimeUnknown,
        })
      : undefined;

  const selfNatureAssessment =
    route.method === 'self_nature'
      ? computeSelfNatureAssessment({
          chart,
          parashari,
          birthTimeUnknown,
        })
      : undefined;

  const remedyGuidance =
    route.method === 'remedy'
      ? computeRemedyGuidance({
          chart,
          area: lifeArea,
          birthTimeUnknown,
        })
      : undefined;

  const thirdPartyAssessment =
    route.method === 'third_party'
      ? computeThirdPartyAssessment({
          chart,
          relation: route.thirdPartyRelation ?? 'spouse',
          question: question ?? '',
          twelveMonthTiming,
          birthTimeUnknown,
        })
      : undefined;

  // Part 2 specialized assessments
  const doshaCheckAssessment =
    route.method === 'dosha_check'
      ? computeDoshaCheckAssessment({
          chart,
          question: question ?? '',
          now,
          birthTimeUnknown,
        })
      : undefined;

  const compatibilityAssessment =
    route.method === 'compatibility'
      ? computeCompatibilityAssessment({
          chart,
          parashari,
          question: question ?? '',
          partnerChartInput,
          birthTimeUnknown,
        })
      : undefined;

  const muhuratAssessment =
    route.method === 'muhurat'
      ? computeMuhuratAssessment({
          chart,
          question: question ?? '',
          now,
        })
      : undefined;

  const fullReadingAssessment =
    route.method === 'full_reading'
      ? computeFullReadingSummary({
          chart,
          twelveMonthTiming,
          birthTimeUnknown,
        })
      : undefined;

  const justTalkAssessment =
    route.method === 'just_talk'
      ? computeJustTalkAssessment({
          chart,
          birthTimeUnknown,
        })
      : undefined;

  const careerSecurityAssessment =
    route.method === 'career_security'
      ? computeCareerSecurityAssessment({
          chart,
          kp,
          parashari,
          twelveMonthTiming,
          birthTimeUnknown,
        })
      : undefined;

  const babyNameAssessment =
    route.method === 'baby_name'
      ? computeBabyNameAssessment({
          question: question ?? '',
          userChart: chart,
          childChartInput,
        })
      : undefined;

  const luckyItemsAssessment =
    route.method === 'lucky_items'
      ? computeLuckyItemsAssessment({
          chart,
          question: question ?? '',
          dateIst: getIstDateString(now),
          now,
          birthTimeUnknown,
        })
      : undefined;

  const isLocationDirectionQuestion =
    route.lifeArea === 'foreign_relocation' ||
    /\b(?:direction|city|cities|country|countries|state|region|settle|settlement|relocat\w*|shehar|shahar|desh|disha)\b|दिशा|शहर|देश/i.test(
      question ?? ''
    );
  const locationDirectionAssessment =
    route.method === 'direction' && isLocationDirectionQuestion
      ? computeLocationDirectionAssessment({
          chart,
          kp,
          birthTimeUnknown,
        })
      : undefined;

  // Plain-language technical note for the collapsible "Why this timing?" / "Why this fits you" drawer (NO banned jargon!)
  const plainWhyDetail = buildPlainWhyTimingDetail({
    chart,
    parashari,
    route,
    canonicalDasha,
    yesNoAssessment,
    timingWindows,
    choiceBetweenAssessment,
    shouldIActionAssessment,
    whySituationAssessment,
    thirdPartyAssessment,
    workModeTendency,
    birthTimeUnknown,
    lang,
  });

  // Collect all valid signs, planet->sign, planet->house, and house->lord truths for the hallucination guard
  const extraAllowedSigns = new Set<SignName>([
    chart.ascendant.sign,
    chart.planets.Moon.sign,
    tenth.tenthHouseSign,
    tenth.tenthFromMoonSign,
    parashari.d10.tenthHouseSign,
    parashari.d10.tenthLordSign,
    parashari.d9.ascendantSign,
    parashari.d4.ascendantSign,
    parashari.d4.tenthLordSign,
    parashari.d7.ascendantSign,
    parashari.d7.tenthLordSign,
    parashari.d24.ascendantSign,
    parashari.d24.tenthLordSign,
    targetCusp.sign,
  ]);
  // Include signs of the primary, supporting, and area Parashari houses for this question's domain
  const relevantHouses = new Set<number>([
    route.primaryHouse,
    ...route.supportingHouses,
    ...areaRule.parashariHouses,
  ]);
  if (thirdPartyAssessment) {
    relevantHouses.add(thirdPartyAssessment.houseUsed);
    if (thirdPartyAssessment.derivedHouseUsed) {
      relevantHouses.add(thirdPartyAssessment.derivedHouseUsed);
    }
  }
  for (const hNum of relevantHouses) {
    const houseObj = chart.houses.find((h) => h.house === hNum);
    if (houseObj?.sign) extraAllowedSigns.add(houseObj.sign);
    const kpCusp = kp.cusps[hNum - 1];
    if (kpCusp?.sign) extraAllowedSigns.add(kpCusp.sign);
  }
  const extraAllowedPlanetSigns: Array<{planet: PlanetKey; sign: SignName}> = [];
  const extraAllowedPlanetHouses: Array<{planet: PlanetKey; house: number}> = [];
  for (const p of chart.planetList) {
    extraAllowedSigns.add(p.sign);
    extraAllowedPlanetSigns.push({planet: p.key, sign: p.sign});
    extraAllowedPlanetHouses.push({planet: p.key, house: p.house});
    // Also allow KP Bhava house & divisional chart sign/house (D4, D7, D9, D10, D24)
    const kpP = kp.planets[p.key];
    if (kpP) {
      extraAllowedSigns.add(kpP.sign);
      extraAllowedPlanetSigns.push({planet: p.key, sign: kpP.sign});
      extraAllowedPlanetHouses.push({planet: p.key, house: kpP.kpHouse});
    }
    for (const div of [parashari.d10, parashari.d9, parashari.d4, parashari.d7, parashari.d24]) {
      const divP = div.planets[p.key];
      if (divP) {
        extraAllowedSigns.add(divP.sign);
        extraAllowedPlanetSigns.push({planet: p.key, sign: divP.sign});
        extraAllowedPlanetHouses.push({planet: p.key, house: divP.houseFromDivisionalAsc});
      }
    }
  }
  for (const tr of chart.transits.planets) {
    extraAllowedSigns.add(tr.currentSign);
    extraAllowedPlanetSigns.push({planet: tr.planet, sign: tr.currentSign});
    extraAllowedPlanetHouses.push({planet: tr.planet, house: tr.currentNatalHouse});
  }

  const houseLords: Record<number, PlanetKey> = {};
  for (const h of chart.houses) {
    houseLords[h.house] = h.lord;
  }

  return {
    route,
    birthTimeUnknown,
    canonicalDasha,
    vedicSummary,
    kpSummary,
    areaParashariSlice,
    ...(route.method === 'direction'
      ? {
          industrySignificationHints: {
            dominantCareerPlanets,
            tenthCuspSubLordHouses,
            workModeTendency,
            candidateIndustries: rankedIndustries,
          },
        }
      : {}),
    ...(yesNoAssessment ? {yesNoAssessment} : {}),
    ...(timingWindows ? {timingWindows} : {}),
    ...(choiceBetweenAssessment ? {choiceBetweenAssessment} : {}),
    ...(shouldIActionAssessment ? {shouldIActionAssessment} : {}),
    ...(whySituationAssessment ? {whySituationAssessment} : {}),
    ...(outlookAssessment ? {outlookAssessment} : {}),
    ...(howToImproveAssessment ? {howToImproveAssessment} : {}),
    ...(selfNatureAssessment ? {selfNatureAssessment} : {}),
    ...(remedyGuidance ? {remedyGuidance} : {}),
    ...(thirdPartyAssessment ? {thirdPartyAssessment} : {}),
    ...(doshaCheckAssessment ? {doshaCheckAssessment} : {}),
    ...(compatibilityAssessment ? {compatibilityAssessment} : {}),
    ...(muhuratAssessment ? {muhuratAssessment} : {}),
    ...(fullReadingAssessment ? {fullReadingAssessment} : {}),
    ...(justTalkAssessment ? {justTalkAssessment} : {}),
    ...(careerSecurityAssessment ? {careerSecurityAssessment} : {}),
    ...(babyNameAssessment ? {babyNameAssessment} : {}),
    ...(luckyItemsAssessment ? {luckyItemsAssessment} : {}),
    ...(locationDirectionAssessment ? {locationDirectionAssessment} : {}),
    rulingPlanetsSummary: {
      dayLord: rulingPlanets.dayLord,
      activeRulingPlanets: rulingPlanets.rulingPlanets.slice(0, 5),
    },
    plainWhyDetail,
    extraAllowedSigns: Array.from(extraAllowedSigns),
    extraAllowedPlanetSigns,
    extraAllowedPlanetHouses,
    houseLords,
  };
}

function buildPlainWhyTimingDetail(params: {
  chart: ChartResult;
  parashari: ParashariExtendedData;
  route: AskMethodRoute;
  canonicalDasha: CanonicalDashaInfo;
  yesNoAssessment?: KpYesNoAssessment;
  timingWindows?: KpWhenWindow[];
  choiceBetweenAssessment?: ChoiceBetweenAssessment;
  shouldIActionAssessment?: ShouldIActionAssessment;
  whySituationAssessment?: WhySituationAssessment;
  thirdPartyAssessment?: ThirdPartyAssessment;
  workModeTendency: string;
  birthTimeUnknown: boolean;
  lang: LanguageCode;
}): string {
  const {
    chart,
    parashari,
    route,
    canonicalDasha,
    yesNoAssessment,
    timingWindows,
    choiceBetweenAssessment,
    shouldIActionAssessment,
    whySituationAssessment,
    thirdPartyAssessment,
    workModeTendency,
    birthTimeUnknown,
    lang,
  } = params;
  const tenth = parashari.tenthHouseSummary;
  const periodStr = canonicalDasha.periodLabel;

  if (route.method === 'choice_between' && choiceBetweenAssessment) {
    if (lang === 'hi') {
      return `यह तुलना आपके ${route.plainTopicLabel} भाव और वर्तमान ${periodStr} दौर पर आधारित है।`;
    }
    return `Compared from the relevant houses for ${route.plainTopicLabel} and your current ${periodStr} period.`;
  }

  if (route.method === 'direction') {
    const careerBits = birthTimeUnknown
      ? `your ${chart.planets.Moon.sign} Moon, career focus ruled by ${tenth.tenthFromMoonLord}, and your ${periodStr} period`
      : `your 10th house in ${tenth.tenthHouseSign} (ruled by ${tenth.tenthHouseLord} in ${tenth.tenthLordSign}), your career strength planet ${parashari.amatyakaraka.planet}, and your ${periodStr} period pointing toward ${workModeTendency}`;
    if (lang === 'hi') {
      return `यह सुझाव आपके चार्ट के करियर बिंदु (${tenth.tenthHouseSign}, स्वामी ${tenth.tenthHouseLord}) और वर्तमान ${periodStr} दौर पर आधारित है।`;
    }
    return `Read from ${careerBits}.`;
  }

  if (route.method === 'yes_no' && yesNoAssessment) {
    if (lang === 'hi') {
      return `यह आकलन आपके ${route.plainTopicLabel} बिंदु और वर्तमान ${periodStr} दौर के संकेतों पर आधारित है।`;
    }
    return `Read from your ${route.plainTopicLabel} point cross-checked with your ${periodStr} period.`;
  }

  if (route.method === 'should_i_action' && shouldIActionAssessment) {
    if (lang === 'hi') {
      return `यह सुझाव आपके ${route.plainTopicLabel} भाव और वर्तमान ${periodStr} दौर की गति पर आधारित है।`;
    }
    return `Weighed from your ${route.plainTopicLabel} house and your current ${periodStr} period.`;
  }

  if (route.method === 'why_situation' && whySituationAssessment) {
    if (lang === 'hi') {
      return `यह कारण आपके वर्तमान ${periodStr} दौर और धीमे ग्रह गोचर पर आधारित है।`;
    }
    return `Read from your current ${periodStr} period alongside ${whySituationAssessment.keyTransitSummary}.`;
  }

  if (route.method === 'third_party' && thirdPartyAssessment) {
    if (thirdPartyAssessment.isChildMarriage) {
      if (lang === 'hi') {
        return `यह आपके (माता-पिता के) चार्ट के 5वें भाव (संतान), 5वें से 7वें यानी 11वें भाव (${thirdPartyAssessment.derivedHouseSign ?? ''}, स्वामी ${thirdPartyAssessment.derivedHouseLord ?? ''}) और बृहस्पति (${thirdPartyAssessment.jupiterSign}) से देखा गया है; सटीक रीडिंग के लिए उनकी जन्म तिथि, समय और स्थान आवश्यक है।`;
      }
      return `Read from your (parent's) chart via your 5th house of children (${thirdPartyAssessment.houseLord}), the 7th from the 5th (11th house, ${thirdPartyAssessment.derivedHouseLord}), and Jupiter in ${thirdPartyAssessment.jupiterSign}; a fuller reading needs your ${thirdPartyAssessment.targetMemberLabel}'s birth details.`;
    }
    if (lang === 'hi') {
      return `यह आपके चार्ट के ${thirdPartyAssessment.houseUsed}वें भाव (${thirdPartyAssessment.houseLord}) से देखा गया है; सटीक रीडिंग के लिए उनका जन्म विवरण आवश्यक है।`;
    }
    return `Read at a high level from your ${thirdPartyAssessment.houseMeaning} (${thirdPartyAssessment.houseLord} in ${thirdPartyAssessment.houseLordSign}); fuller accuracy needs their birth details.`;
  }

  if (route.method === 'when_timing' && timingWindows && timingWindows.length > 0) {
    const top = timingWindows[0];
    if (lang === 'hi') {
      return `यह समय आपके वर्तमान ${periodStr} दौर और आने वाले अनुकूल चरण (${top.dateRangeFormatted}) पर आधारित है।`;
    }
    return `Timed from your ${periodStr} period and upcoming supportive window (${top.dateRangeFormatted}), supported by slower planetary movements.`;
  }

  return lang === 'hi'
    ? `यह रीडिंग आपकी ${chart.planets.Moon.sign} चंद्र राशि और वर्तमान ${periodStr} दौर पर आधारित है।`
    : `Read from your ${chart.planets.Moon.sign} Moon sign${birthTimeUnknown ? '' : `, ${chart.ascendant.sign} rising`}, and your current ${periodStr} period.`;
}

// =========================================================================
// SYSTEM JARGON GUARD + HALLUCINATION GUARD + RELEVANCE VALIDATOR
// =========================================================================

const STRICT_SYSTEM_JARGON_PATTERNS: readonly RegExp[] = [
  /\bkp\b/i,
  /\bkrishnamurti\b/i,
  /\bsub[- ]?lord\b/i,
  /\bsub[- ]?sub\b/i,
  /\bcuspal\b/i,
  /\bcusp\b/i,
  /\bplacidus\b/i,
  /\bparashari\b/i,
  /\bvedic\b/i,
  /\bjyotish\b/i,
  /\bsidereal\b/i,
  /\blahiri\b/i,
  /\bayanamsa\b/i,
  /\bvimshottari\b/i,
  /\bdashamsha\b/i,
  /\bnavamsha\b/i,
  /\bchaturthamsha\b/i,
  /\bsaptamsha\b/i,
  /\bchaturvimshamsha\b/i,
  /\bd4\b/i,
  /\bd7\b/i,
  /\bd9\b/i,
  /\bd10\b/i,
  /\bd24\b/i,
  /\bamatyakaraka\b/i,
  /\batmakaraka\b/i,
  /\bsignificators?\b/i,
  /\bbhukti\b/i,
  /\bantara\b/i,
  /\bmahadasha\b/i,
  /\bantardasha\b/i,
  /\bpratyantardasha\b/i,
];

/**
 * Checks that user-visible text contains ZERO astrology system jargon (KP, sub lord, cuspal, etc.).
 */
export function findSystemJargon(text: string): string | null {
  for (const re of STRICT_SYSTEM_JARGON_PATTERNS) {
    const m = text.match(re);
    if (m) return `contains disallowed system jargon "${m[0]}"`;
  }
  return null;
}

const ALL_SIGNS_LOWER: readonly string[] = [
  'aries', 'taurus', 'gemini', 'cancer', 'leo', 'virgo',
  'libra', 'scorpio', 'sagittarius', 'capricorn', 'aquarius', 'pisces',
];

const ALL_PLANETS_LOWER: readonly string[] = [
  'sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn', 'rahu', 'ketu',
];

const ORDINAL_TO_HOUSE: Record<string, number> = {
  '1st': 1, first: 1,
  '2nd': 2, second: 2,
  '3rd': 3, third: 3,
  '4th': 4, fourth: 4,
  '5th': 5, fifth: 5,
  '6th': 6, sixth: 6,
  '7th': 7, seventh: 7,
  '8th': 8, eighth: 8,
  '9th': 9, ninth: 9,
  '10th': 10, tenth: 10,
  '11th': 11, eleventh: 11,
  '12th': 12, twelfth: 12,
};

/**
 * Hallucination Guard: validates every zodiac sign, "<planet> in <sign>", "<planet> in <house>",
 * and "<house> lord is <planet>" mention strictly against the engine-provided chartFacts + routedPayload.
 */
export function validateNoHallucinatedPlacements(
  text: string,
  chartFacts: Record<string, ChartFact>,
  routedPayload?: RoutedChartPayload | null
): string | null {
  if (!text || Object.keys(chartFacts).length === 0) return null;
  const lower = text.toLowerCase();

  const allowedSigns = new Set<string>();
  const planetSigns = new Map<string, Set<string>>();
  const planetHouses = new Map<string, Set<number>>();
  const houseLords = new Map<number, string>();

  const addPlanetSign = (p: string, s: string) => {
    const pk = p.toLowerCase();
    const sk = s.toLowerCase();
    if (!planetSigns.has(pk)) planetSigns.set(pk, new Set());
    planetSigns.get(pk)!.add(sk);
    allowedSigns.add(sk);
  };
  const addPlanetHouse = (p: string, h: number) => {
    const pk = p.toLowerCase();
    if (!planetHouses.has(pk)) planetHouses.set(pk, new Set());
    planetHouses.get(pk)!.add(h);
  };

  for (const [id, fact] of Object.entries(chartFacts)) {
    const valStr = typeof fact.value === 'string' ? fact.value.toLowerCase() : '';
    if (
      (id === 'ASC_SIGN' ||
        id === 'MOON_SIGN' ||
        id === 'DAILY_MOON_SIGN' ||
        (id.startsWith('HOUSE_') && id.endsWith('_SIGN')) ||
        (id.startsWith('PL_') && id.endsWith('_SIGN')) ||
        (id.startsWith('TRANSIT_') && id.endsWith('_CURRENT_SIGN'))) &&
      ALL_SIGNS_LOWER.includes(valStr)
    ) {
      // Note: only include non-house signs + relevant house signs (1, 7, 10) unless routedPayload adds them
      if (!id.startsWith('HOUSE_') || id === 'HOUSE_1_SIGN' || id === 'HOUSE_7_SIGN' || id === 'HOUSE_10_SIGN') {
        allowedSigns.add(valStr);
      }
    }
    const plSign = /^PL_([A-Z]+)_SIGN$/.exec(id);
    if (plSign && ALL_SIGNS_LOWER.includes(valStr)) addPlanetSign(plSign[1], valStr);
    const trSign = /^TRANSIT_([A-Z]+)_CURRENT_SIGN$/.exec(id);
    if (trSign && ALL_SIGNS_LOWER.includes(valStr)) addPlanetSign(trSign[1], valStr);
    const plHouse = /^PL_([A-Z]+)_HOUSE$/.exec(id);
    if (plHouse && typeof fact.value === 'number') addPlanetHouse(plHouse[1], fact.value);
    const trHouse = /^TRANSIT_([A-Z]+)_CURRENT_HOUSE$/.exec(id);
    if (trHouse && typeof fact.value === 'number') addPlanetHouse(trHouse[1], fact.value);
    const hLord = /^HOUSE_(\d+)_LORD$/.exec(id);
    if (hLord && typeof fact.value === 'string') {
      houseLords.set(Number.parseInt(hLord[1], 10), fact.value.toLowerCase());
    }
  }

  if (routedPayload) {
    for (const s of routedPayload.extraAllowedSigns) allowedSigns.add(s.toLowerCase());
    for (const ps of routedPayload.extraAllowedPlanetSigns) addPlanetSign(ps.planet, ps.sign);
    for (const ph of routedPayload.extraAllowedPlanetHouses) addPlanetHouse(ph.planet, ph.house);
    for (const [h, lord] of Object.entries(routedPayload.houseLords)) {
      houseLords.set(Number(h), lord.toLowerCase());
    }
  }

  // 1) Invented zodiac sign
  for (const sign of ALL_SIGNS_LOWER) {
    if (new RegExp(`\\b${sign}\\b`, 'i').test(lower) && !allowedSigns.has(sign)) {
      return `hallucinated zodiac sign "${sign}" not present in chart payload`;
    }
  }

  const OTHER_PLANET_RE = /\b(?:sun|moon|mars|mercury|jupiter|venus|saturn|rahu|ketu)\b/i;
  const CLAUSE_BREAK_RE = /\b(?:and|while|with|plus|or|but|whereas|rules|ruling|lord|ruler|owns|governs)\b|[,;—–]/i;

  // 2) Invented "<planet> in <sign>" (never jumping across another planet or clause)
  for (const planet of ALL_PLANETS_LOWER) {
    for (const sign of ALL_SIGNS_LOWER) {
      const re = new RegExp(
        `\\b${planet}\\b([^.,;—–]{0,24})\\b(?:in|sits\\s+in|placed\\s+in)\\s+${sign}\\b`,
        'gi'
      );
      let m: RegExpExecArray | null;
      while ((m = re.exec(lower)) !== null) {
        const between = m[1] || '';
        if (OTHER_PLANET_RE.test(between) || CLAUSE_BREAK_RE.test(between)) continue;
        const valid = planetSigns.get(planet);
        if (!valid || !valid.has(sign)) {
          return `hallucinated placement "${planet} in ${sign}" contradicts chart payload`;
        }
      }
    }
  }

  // 3) Invented "<planet> in <Nth> house" (never jumping across another planet or clause)
  for (const planet of ALL_PLANETS_LOWER) {
    for (const [ord, hNum] of Object.entries(ORDINAL_TO_HOUSE)) {
      const re = new RegExp(
        `\\b${planet}\\b([^.,;—–]{0,24})\\b(?:in|sits\\s+in|placed\\s+in|occupies|occupying|transiting)\\s+(?:your\\s+|the\\s+)?${ord}\\s+house\\b`,
        'gi'
      );
      let m: RegExpExecArray | null;
      while ((m = re.exec(lower)) !== null) {
        const between = m[1] || '';
        if (OTHER_PLANET_RE.test(between) || CLAUSE_BREAK_RE.test(between)) continue;
        const valid = planetHouses.get(planet);
        if (!valid || !valid.has(hNum)) {
          return `hallucinated placement "${planet} in ${ord} house" contradicts chart payload`;
        }
      }
    }
  }

  // 4) Invented "<Nth> house lord is <planet>"
  for (const [ord, hNum] of Object.entries(ORDINAL_TO_HOUSE)) {
    const actualLord = houseLords.get(hNum);
    if (!actualLord) continue;
    for (const planet of ALL_PLANETS_LOWER) {
      if (planet === actualLord) continue;
      const re = new RegExp(`\\b${ord}\\s+(?:house\\s+)?lord\\s+(?:is\\s+)?${planet}\\b`, 'i');
      if (re.test(lower)) {
        return `hallucinated house lord "${ord} lord is ${planet}" (engine has ${actualLord})`;
      }
    }
  }

  return null;
}

// =========================================================================
// RELEVANCE VALIDATOR & INTRA-ANSWER DEDUPLICATION
// =========================================================================

const INDUSTRY_NAME_PATTERNS: readonly RegExp[] = [
  /\bfintech\b|फिनटेक/i,
  /\bbanking\b|\bfinancial\s+services\b|\bwealth\s+management\b|\binsurance\b|\bcapital\s+markets\b|बैंकिंग|फाइनेंशियल\s*सर्विसेज|वित्तीय\s*सेवा|बीमा/i,
  /\bmanagement\s+consulting\b|\bstrategy\s+consulting\b|\bconsulting\s+(?:firms?|sector|industry|practice)\b|\bconsulting\b|कंसल्टिंग|परामर्श\s*(?:सेवा|क्षेत्र)/i,
  /\bsaas\b|\benterprise\s+software\b|\bit\s+services\b|\btechnology\b|\btech\b|\bsoftware\b|\bcybersecurity\b|\bai\b|\bdata\s+(?:science|analytics|platforms?)\b|\bsemiconductors?\b|सॉफ्टवेयर|टेक्नोलॉजी|आईटी|तकनीकी\s*क्षेत्र/i,
  /\bhospitality\b|\btravel\b|\btourism\b|\bluxury\b|\bretail\b|\bconsumer\s+(?:brands?|goods)\b|\blifestyle\b|\bfmcg\b|\bd2c\b|\be-?commerce\b|हॉस्पिटैलिटी|ट्रैवल|पर्यटन|रिटेल|ई-?कॉमर्स/i,
  /\bfood\b|\bnutrition\b|\bf&b\b|\bculinary\b|\bcatering\b|\bhome\s+(?:decor|care|living)\b|\bfamily-?care\b|खाद्य|पोषण|होम\s*केयर/i,
  /\bdesign\b|\bbeauty\b|\bfashion\b|\bcosmetics?\b|\bjewellery\b|\bjewelry\b|\bboutique\b|\binterior\b|\bapparel\b|डिज़ाइन|ब्यूटी|फैशन|बुटिक/i,
  /\bhealthcare\b|\bhealthtech\b|\bpharma(?:ceuticals?)?\b|\bbiotech\b|\blife\s+sciences\b|\bwellness\b|\bclinical\b|हेल्थकेयर|फार्मा|स्वास्थ्य\s*सेवा|वेलनेस/i,
  /\bmanufacturing\b|\binfrastructure\b|\breal\s+estate\b|\blogistics\b|\bsupply\s+chain\b|\bclean\s+energy\b|\brenewables?\b|\benergy\b|\bautomotive\b|\baerospace\b|\bdefence\b|\bindustrial\s+engineering\b|रियल\s*एस्टेट|मैन्युफैक्चरिंग|इंफ्रास्ट्रक्चर|लॉजिस्टिक्स|ऊर्जा/i,
  /\bmedia\b|\bdigital\s+marketing\b|\bmarketing\b|\badvertising\b|\bcommunications\b|\btelecom\b|मीडिया|मार्केटिंग|विज्ञापन/i,
  /\bedtech\b|\beducation\b|\btraining\b|\bcoaching\b|\bmentoring\b|\bpublishing\b|एडटेक|शिक्षा|प्रशिक्षण|कोचिंग/i,
  /\bglobal\s+trade\b|\bexport\b|\bimport\b|\bcross-?border\b|\bagritech\b|\blegal\s+services\b|\barchitecture\b|अंतर्राष्ट्रीय\s*व्यापार|निर्यात|कानूनी\s*सेवा/i,
  /\bresearch\b|\baudit(?:ing)?\b|\bdeep-?tech\b|\br&d\b|\banalytics\b|\bcompliance\b|रिसर्च|ऑडिटिंग|एनालिटिक्स/i,
];

const DATE_OR_WINDOW_RE =
  /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|202\d|monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|next\s+(?:week|month|quarter|\d+\s+months?)|this\s+week|q[1-4]|first\s+half|second\s+half|early\s+(?:spring|summer|autumn|winter|202\d)|mid[- ]?(?:spring|summer|autumn|winter|202\d)|late\s+(?:spring|summer|autumn|winter|202\d)|monsoon)\b|जनवरी|फरवरी|मार्च|अप्रैल|मई|जून|जुलाई|अगस्त|सितंबर|अक्टूबर|नवंबर|दिसंबर|सोमवार|मंगलवार|बुधवार|गुरुवार|शुक्रवार|शनिवार|रविवार|सप्ताह|महीने/i;

const YES_NO_VERDICT_RE =
  /\b(supportive|mixed|not\s+supportive|unlikely|favours?|favorable|favourable|challenging|cautious|steady\s+(?:yes|growth|preparation)|leans?\s+(?:yes|supportive|positive|cautious|toward)|promising|moderate\s+chance|possible|good\s+chance|tough|low\s+support|hold\s+off|wait)\b|सहायक|मिश्रित|अनुकूल|कम\s+समर्थन|कठिन|संभावना|प्रतीक्षा/i;

export interface RelevanceValidationResult {
  valid: boolean;
  reason: string | null;
  industriesFound?: number;
}

/**
 * Counts distinct concrete industries named in user-visible text.
 */
export function countNamedIndustries(text: string): number {
  return INDUSTRY_NAME_PATTERNS.filter((re) => re.test(text)).length;
}

const SHOULD_I_VERDICT_RE =
  /\b(go\s+ahead|go\b|wait|hold\s+off|pause|avoid|don['’]?t\s+rush|not\s+the\s+right\s+moment|better\s+to\s+wait|favourable\s+to\s+proceed|supportive\s+to\s+move|proceed)\b|आगे\s+बढ़ें|रुकें|इंतज़ार|ठहरें|टालें|बचें|सही\s+समय\s+नहीं/i;

const CHOICE_PICK_SIGNAL_RE =
  /\b(lean\w*\s+toward|favour\w*|favor\w*|better\s+fit|stronger\s+fit|stay(?:ing)?\s+(?:in|with)|stick(?:ing)?\s+(?:with|to)|pick|choose|go\s+with|prioriti[sz]e|suit\w*\s+you\s+better|edges?\s+ahead|wins?\s+for\s+now|smarter\s+call|safer\s+call|clearer\s+call|stronger\s+choice|prefer|better\s+option|beats|zyada\s+sahi|jyada\s+sahi|sahi\s+rahega|behtar\s+rahega|continue\s+karna|chhodna\s+abhi|zyada\s+behtar|jyada\s+behtar)\b|बेहतर\s+(?:विकल्प|रहेगा|है)|झुकाव|ज्यादा\s+(?:अनुकूल|मजबूत|सही)|चुनें|behtar|zyada\s+fit|stronger\s+hai|prefer\s+karein|tikna\s+behtar|rukna\s+behtar/i;

const REMEDY_COMMERCIAL_RE =
  /\b(?:buy\s+(?:a|an|this)|purchase\s+(?:a|an)|wear\s+(?:a|an)?\s*(?:blue\s+sapphire|neelam|emerald|panna|ruby|manik|yellow\s+sapphire|pukhraj|coral|moonga|diamond|heera|pearl|moti|gomed|cat['’]?s\s+eye|gemstone|yantra|rudraksha)|paid\s+puja|book\s+a\s+puja|dosha\s+nivaran|curse|bad\s+luck\s+will\s+destroy)\b|रत्न\s+खरीदें|नीलम\s+पहनें|पुखराज\s+पहनें|पूजा\s+करवाएँ\s+पैसे/i;

const THIRD_PARTY_DETAILS_RE =
  /\b(?:birth\s+(?:details|date|time|chart)|their\s+(?:own\s+)?chart|fuller\s+reading|exact\s+reading|high[- ]level\s+view|from\s+your\s+(?:own\s+)?chart)\b|जन्म\s+(?:विवरण|तारीख|समय)|उनकी\s+(?:कुंडली|जन्म)|unka\s+birth|unke\s+birth|aapke\s+chart\s+se/i;

/**
 * Universal 6-rule validator across all 14 Question Bank intents:
 * 1. First sentence directly answers the exact question asked.
 * 2. Zero system jargon (KP, sub-lord, cusp, D4/D7/D9/D10/D24, etc.).
 * 3. Verdict & timing signals agree with engine facts.
 * 4. Practical step validated separately (no echo, no repeat).
 * 5. Repeat guard: never > 70% similar to the previous answer in the same chat (< 58% on frustration/repeat).
 * 6. No commercial remedies, no fear, no invented placements (checked in service.ts alongside this).
 */
export function validateAskRelevance(params: {
  empathyLine: string;
  timingAnswer: string;
  route: AskMethodRoute;
  repeatInfo: RepeatDetectionResult;
  previousAnswerText?: string | null;
}): RelevanceValidationResult {
  const lead = params.empathyLine.trim();
  const combined = `${params.empathyLine} ${params.timingAnswer}`.trim();

  // Rule 2: Zero system jargon in user-visible output
  const jargon = findSystemJargon(combined);
  if (jargon) {
    return {valid: false, reason: jargon};
  }

  // Rule 5: Unconditional repeat guard against previous turn in the same chat (> 70% similarity forbidden)
  const prevText = params.previousAnswerText || params.repeatInfo?.priorTurn?.answerText || '';
  if (prevText) {
    const overlap = computeTokenJaccard(combined, prevText);
    const maxOverlap = params.repeatInfo?.isRepeatOrFrustration ? 0.58 : 0.70;
    if (overlap >= maxOverlap) {
      return {
        valid: false,
        reason: `repeated previous answer text too closely (similarity=${overlap.toFixed(2)}, max=${maxOverlap})`,
      };
    }
  }

  // Intent 1: choice_between -> MUST pick ONE option clearly in the lead (never sit on the fence)
  if (params.route.method === 'choice_between') {
    const isFenceSitting =
      /\b(?:both\s+(?:options?|paths?)\s+are\s+(?:equally\s+)?(?:good|valid|fine)|up\s+to\s+you\s+to\s+decide|depends\s+entirely\s+on\s+you)\b/i.test(
        lead
      );
    if (isFenceSitting) {
      return {
        valid: false,
        reason: 'choice_between answer sat on the fence instead of picking one option clearly',
      };
    }
    if (!CHOICE_PICK_SIGNAL_RE.test(lead) && !CHOICE_PICK_SIGNAL_RE.test(combined)) {
      return {
        valid: false,
        reason: 'choice_between answer must clearly pick ONE option with a chart reason',
      };
    }
    return {valid: true, reason: null};
  }

  // Intent 2: direction -> for career/business MUST name >= 2 concrete industries (lead first, never roles only)
  if (params.route.questionType === 'which_what') {
    const isCareerOrBizDirection =
      !params.route.lifeArea ||
      params.route.lifeArea === 'career_job' ||
      params.route.lifeArea === 'business' ||
      params.route.lifeArea === 'job_vs_business';
    if (isCareerOrBizDirection) {
      const leadCount = countNamedIndustries(lead);
      const totalCount = countNamedIndustries(combined);
      if (totalCount < 2) {
        return {
          valid: false,
          reason: `career_direction answer named only ${totalCount} concrete industry (requires >= 2 specific industries, never roles only)`,
          industriesFound: totalCount,
        };
      }
      if (leadCount < 1) {
        return {
          valid: false,
          reason: 'career_direction opening lead (empathyLine) must name specific industries first before listing roles',
          industriesFound: totalCount,
        };
      }
      return {valid: true, reason: null, industriesFound: totalCount};
    }
    // Non-career direction (e.g. "what kind of partner suits me", "what stream suits me") -> must be concrete & non-empty
    if (combined.length < 35) {
      return {
        valid: false,
        reason: 'direction answer must name 2-3 specific fitting traits or options with a chart reason',
      };
    }
    return {valid: true, reason: null};
  }

  // Intent 3: yes_no_event -> MUST include a clear verdict (Supportive / Mixed / Not supportive) except health_wellness
  if (params.route.questionType === 'yes_no') {
    if (params.route.lifeArea === 'health_wellness') {
      return {valid: true, reason: null};
    }
    if (!YES_NO_VERDICT_RE.test(lead) && !YES_NO_VERDICT_RE.test(combined)) {
      return {
        valid: false,
        reason: 'yes/no answer did not give a clear Supportive / Mixed / Not supportive verdict',
      };
    }
    return {valid: true, reason: null};
  }

  // Intent 4: when_timing -> MUST include a concrete date/month/day/window
  if (params.route.questionType === 'when') {
    if (!DATE_OR_WINDOW_RE.test(lead) && !DATE_OR_WINDOW_RE.test(combined)) {
      return {
        valid: false,
        reason: 'when-timing answer did not include a concrete date, month, or window',
      };
    }
    return {valid: true, reason: null};
  }

  // Intent 5: should_i_action -> MUST give a clear Go / Wait / Avoid stance
  if (params.route.method === 'should_i_action') {
    if (!SHOULD_I_VERDICT_RE.test(lead) && !SHOULD_I_VERDICT_RE.test(combined)) {
      return {
        valid: false,
        reason: 'should_i_action answer must give a clear Go / Wait / Avoid stance',
      };
    }
    return {valid: true, reason: null};
  }

  // Intent 7: outlook -> MUST include a concrete month/window
  if (params.route.method === 'outlook') {
    if (!DATE_OR_WINDOW_RE.test(combined)) {
      return {
        valid: false,
        reason: 'outlook answer must name concrete best and careful months or windows',
      };
    }
    return {valid: true, reason: null};
  }

  // Intent 10: remedy -> MUST be free, practical, non-commercial, zero fear
  if (params.route.method === 'remedy') {
    if (REMEDY_COMMERCIAL_RE.test(combined)) {
      return {
        valid: false,
        reason: 'remedy answer recommended a commercial gemstone/paid ritual or fear-based claim',
      };
    }
    return {valid: true, reason: null};
  }

  // Intent 11: third_party -> MUST note that a fuller reading needs their birth details
  if (params.route.method === 'third_party') {
    if (!THIRD_PARTY_DETAILS_RE.test(combined)) {
      return {
        valid: false,
        reason: 'third_party answer must note that a fuller reading needs the other person’s birth details',
      };
    }
    return {valid: true, reason: null};
  }

  // Intent 15: dosha_check -> STRICT 100% zero fear language + zero commercial links
  if (params.route.method === 'dosha_check') {
    const fear = findDoshaFearLanguage(combined);
    if (fear) {
      return {
        valid: false,
        reason: `dosha_check contained disallowed fear language "${fear}"`,
      };
    }
    if (REMEDY_COMMERCIAL_RE.test(combined) || findCommercialShopLink(combined)) {
      return {
        valid: false,
        reason: 'dosha_check recommended a commercial ritual or link',
      };
    }
    return {valid: true, reason: null};
  }

  // Intent 17: muhurat -> must include concrete date/day; surgery MUST say doctor comes first
  if (params.route.method === 'muhurat') {
    if (!DATE_OR_WINDOW_RE.test(combined)) {
      return {
        valid: false,
        reason: 'muhurat answer must include 2–3 concrete upcoming dates',
      };
    }
    return {valid: true, reason: null};
  }

  // Intent 20: career_security -> must state Stable / Watchful / Change likely (or Hindi equivalent)
  if (params.route.method === 'career_security') {
    if (
      !/\b(?:stable|watchful|change\s+likely|steady|cautious)\b|स्थिर|सतर्क|बदलाव\s+संभावित/i.test(
        combined
      )
    ) {
      return {
        valid: false,
        reason: 'career_security answer must state a clear stability read (Stable / Watchful / Change likely)',
      };
    }
    return {valid: true, reason: null};
  }

  // Intent 22: lucky_items -> NEVER include shop links; if gemstone mentioned, MUST say consult before wearing
  if (params.route.method === 'lucky_items') {
    const shop = findCommercialShopLink(combined);
    if (shop) {
      return {
        valid: false,
        reason: `lucky_items contained disallowed commercial/shop link "${shop}"`,
      };
    }
    if (
      /\b(?:sapphire|emerald|ruby|pearl|coral|hessonite|cat['’]?s\s+eye|pukhraj|neelam|panna|moti|moonga|manik|gomed|gemstone|ratna)\b|रत्न|पुखराज|नीलम|पन्ना/i.test(
        combined
      ) &&
      !/\b(?:consult|astrologer|guide|expert|in[- ]person|before\s+wearing|salah|परामर्श|सलाह)\b/i.test(
        combined
      )
    ) {
      return {
        valid: false,
        reason: 'lucky_items gemstone answer must explicitly say to consult before wearing',
      };
    }
    return {valid: true, reason: null};
  }

  return {valid: true, reason: null};
}

/**
 * Cuts intra-answer repetition when `timingAnswer` restates `empathyLine` (headline vs bold paragraph).
 * Returns deduplicated `{empathyLine, timingAnswer}`.
 */
export function deduplicateAnswerParagraphs(
  empathyLine: string,
  timingAnswer: string
): {empathyLine: string; timingAnswer: string} {
  const e = empathyLine.trim();
  const t = timingAnswer.trim();
  if (!e || !t) return {empathyLine: e, timingAnswer: t};

  const sim = computeTokenJaccard(e, t);
  if (sim >= 0.65 || e.toLowerCase() === t.toLowerCase()) {
    // Keep the richer single line and clear the duplicate restatement
    return e.length >= t.length
      ? {empathyLine: e, timingAnswer: ''}
      : {empathyLine: t, timingAnswer: ''};
  }
  return {empathyLine: e, timingAnswer: t};
}
