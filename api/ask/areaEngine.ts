import type {ChartResult, PlanetKey, SignName} from '../../src/types/chart.ts';
import type {LanguageCode} from '../../src/types/divtara.ts';
import type {KpChartData, KpRulingPlanets} from '../chart/kp.ts';
import {DIGNITY_RANK, type ParashariExtendedData} from '../chart/parashari.ts';
import type {TwelveMonthAreaTimingSummary} from '../compass/rulesEngine.ts';
import {normalizeLanguage} from '../guidance/language.ts';
import type {
  FlashLiteIntentOutput,
  LifeAreaKey,
  QuestionBankIntent,
  ThirdPartyRelation,
} from './intentClassifier.ts';

export interface LifeAreaRule {
  area: LifeAreaKey;
  plainLabel: string;
  primaryHouse: number;
  parashariHouses: number[];
  keyPlanets: PlanetKey[];
  divisionalChart: 'D4' | 'D7' | 'D9' | 'D10' | 'D24' | null;
  kpSupporting: number[];
  kpOpposing: number[];
  allowKpVerdict: boolean;
}

export const LIFE_AREA_RULES: Record<LifeAreaKey, LifeAreaRule> = {
  career_job: {
    area: 'career_job',
    plainLabel: 'career and work',
    primaryHouse: 10,
    parashariHouses: [10, 6],
    keyPlanets: ['Sun', 'Saturn', 'Mercury'],
    divisionalChart: 'D10',
    kpSupporting: [2, 6, 10, 11],
    kpOpposing: [5, 8, 12],
    allowKpVerdict: true,
  },
  business: {
    area: 'business',
    plainLabel: 'business and independent work',
    primaryHouse: 7,
    parashariHouses: [7, 3, 10],
    keyPlanets: ['Mars', 'Mercury', 'Rahu'],
    divisionalChart: 'D10',
    kpSupporting: [2, 7, 10, 11],
    kpOpposing: [6, 8, 12],
    allowKpVerdict: true,
  },
  job_vs_business: {
    area: 'job_vs_business',
    plainLabel: 'job versus business',
    primaryHouse: 10,
    parashariHouses: [6, 7, 10, 3, 11],
    keyPlanets: ['Sun', 'Saturn', 'Mercury', 'Mars', 'Rahu'],
    divisionalChart: 'D10',
    kpSupporting: [2, 6, 7, 10, 11],
    kpOpposing: [5, 8, 12],
    allowKpVerdict: true,
  },
  money_investment: {
    area: 'money_investment',
    plainLabel: 'money and investments',
    primaryHouse: 2,
    parashariHouses: [2, 11, 5, 8],
    keyPlanets: ['Jupiter', 'Venus', 'Mercury'],
    divisionalChart: null,
    kpSupporting: [2, 6, 11, 5],
    kpOpposing: [8, 12],
    allowKpVerdict: true,
  },
  property_home: {
    area: 'property_home',
    plainLabel: 'home and property',
    primaryHouse: 4,
    parashariHouses: [4, 11],
    keyPlanets: ['Mars', 'Saturn'],
    divisionalChart: 'D4',
    kpSupporting: [4, 11, 12],
    kpOpposing: [3, 5, 8],
    allowKpVerdict: true,
  },
  vehicle: {
    area: 'vehicle',
    plainLabel: 'vehicle and comfort',
    primaryHouse: 4,
    parashariHouses: [4, 11],
    keyPlanets: ['Venus', 'Mars'],
    divisionalChart: 'D4',
    kpSupporting: [4, 11],
    kpOpposing: [3, 8, 12],
    allowKpVerdict: true,
  },
  marriage_love: {
    area: 'marriage_love',
    plainLabel: 'marriage and relationships',
    primaryHouse: 7,
    parashariHouses: [7, 5, 2],
    keyPlanets: ['Venus', 'Jupiter'],
    divisionalChart: 'D9',
    kpSupporting: [2, 7, 11],
    kpOpposing: [1, 6, 10],
    allowKpVerdict: true,
  },
  divorce_separation: {
    area: 'divorce_separation',
    plainLabel: 'relationship strain and clarity',
    primaryHouse: 7,
    parashariHouses: [7, 6, 8, 12],
    keyPlanets: ['Venus', 'Saturn', 'Mars'],
    divisionalChart: 'D9',
    kpSupporting: [1, 6, 10, 12],
    kpOpposing: [2, 7, 11],
    allowKpVerdict: false,
  },
  children: {
    area: 'children',
    plainLabel: 'children and family',
    primaryHouse: 5,
    parashariHouses: [5, 2, 11],
    keyPlanets: ['Jupiter', 'Moon'],
    divisionalChart: 'D7',
    kpSupporting: [2, 5, 11],
    kpOpposing: [1, 4, 10],
    allowKpVerdict: true,
  },
  education_exams: {
    area: 'education_exams',
    plainLabel: 'education and exams',
    primaryHouse: 4,
    parashariHouses: [4, 5, 9],
    keyPlanets: ['Mercury', 'Jupiter'],
    divisionalChart: 'D24',
    kpSupporting: [4, 9, 11],
    kpOpposing: [3, 8, 12],
    allowKpVerdict: true,
  },
  foreign_relocation: {
    area: 'foreign_relocation',
    plainLabel: 'foreign move and relocation',
    primaryHouse: 12,
    parashariHouses: [12, 9, 3, 4],
    keyPlanets: ['Rahu', 'Saturn', 'Moon'],
    divisionalChart: null,
    kpSupporting: [3, 9, 12],
    kpOpposing: [2, 4, 11],
    allowKpVerdict: true,
  },
  legal_dispute: {
    area: 'legal_dispute',
    plainLabel: 'disputes and settlement',
    primaryHouse: 6,
    parashariHouses: [6, 7, 8],
    keyPlanets: ['Saturn', 'Mars', 'Jupiter'],
    divisionalChart: null,
    kpSupporting: [6, 11],
    kpOpposing: [5, 12],
    allowKpVerdict: true,
  },
  loans_debt: {
    area: 'loans_debt',
    plainLabel: 'loans and debt',
    primaryHouse: 6,
    parashariHouses: [6, 8, 11, 12],
    keyPlanets: ['Saturn', 'Jupiter', 'Mars'],
    divisionalChart: null,
    kpSupporting: [6, 8, 11, 12],
    kpOpposing: [5, 9],
    allowKpVerdict: true,
  },
  health_wellness: {
    area: 'health_wellness',
    plainLabel: 'energy and daily wellness',
    primaryHouse: 1,
    parashariHouses: [1, 6],
    keyPlanets: ['Sun', 'Moon'],
    divisionalChart: null,
    kpSupporting: [],
    kpOpposing: [],
    allowKpVerdict: false,
  },
  spiritual: {
    area: 'spiritual',
    plainLabel: 'inner clarity and spiritual growth',
    primaryHouse: 9,
    parashariHouses: [9, 12],
    keyPlanets: ['Jupiter', 'Ketu'],
    divisionalChart: null,
    kpSupporting: [5, 9, 12],
    kpOpposing: [2, 7],
    allowKpVerdict: true,
  },
  govt_job: {
    area: 'govt_job',
    plainLabel: 'government exams and public service',
    primaryHouse: 10,
    parashariHouses: [10, 6, 11],
    keyPlanets: ['Sun', 'Saturn', 'Jupiter'],
    divisionalChart: 'D10',
    kpSupporting: [6, 10, 11],
    kpOpposing: [5, 8, 12],
    allowKpVerdict: true,
  },
  reconciliation: {
    area: 'reconciliation',
    plainLabel: 'relationship reconciliation',
    primaryHouse: 7,
    parashariHouses: [5, 7, 11],
    keyPlanets: ['Venus', 'Moon', 'Jupiter'],
    divisionalChart: 'D9',
    kpSupporting: [2, 7, 11],
    kpOpposing: [1, 6, 10],
    allowKpVerdict: true,
  },
  second_marriage: {
    area: 'second_marriage',
    plainLabel: 'second marriage and remarriage',
    primaryHouse: 7,
    parashariHouses: [7, 3, 11], // 9th from 7th = 3rd house
    keyPlanets: ['Jupiter', 'Venus', 'Mercury'],
    divisionalChart: 'D9',
    kpSupporting: [2, 7, 11],
    kpOpposing: [1, 6, 10],
    allowKpVerdict: true,
  },
  inheritance: {
    area: 'inheritance',
    plainLabel: 'inheritance and ancestral property',
    primaryHouse: 8,
    parashariHouses: [8, 11, 2],
    keyPlanets: ['Saturn', 'Jupiter', 'Mars'],
    divisionalChart: 'D4',
    kpSupporting: [8, 11],
    kpOpposing: [7, 12],
    allowKpVerdict: true,
  },
  parents_family: {
    area: 'parents_family',
    plainLabel: 'parents and family harmony',
    primaryHouse: 4,
    parashariHouses: [4, 9, 2], // 4th = mother, 9th = father
    keyPlanets: ['Moon', 'Sun', 'Jupiter'],
    divisionalChart: 'D4',
    kpSupporting: [2, 4, 9, 11],
    kpOpposing: [3, 8, 12],
    allowKpVerdict: true,
  },
};

const HOUSE_PLAIN_LABEL: Record<number, string> = {
  1: '1st house of self and vitality',
  2: '2nd house of savings and steady income',
  3: '3rd house of initiative and communication',
  4: '4th house of home and foundations',
  5: '5th house of intellect, creativity, and children',
  6: '6th house of structured service and daily work',
  7: '7th house of partnerships and independent business',
  8: '8th house of deep transitions and shared finances',
  9: '9th house of higher learning and long-range fortune',
  10: '10th house of career and public standing',
  11: '11th house of gains and long-term networks',
  12: '12th house of foreign ties, rest, and release',
};

export interface ChoiceBetweenAssessment {
  area: LifeAreaKey;
  options: [string, string];
  chosenOption: string;
  otherOption: string;
  leanLine: string;
  classicReason: string;
  timingReadiness: 'now' | 'prepare_first' | 'wait';
  timingReason: string;
  conditionForOtherOption: string;
  bestUpcomingWindow: string | null;
}

export interface ShouldIActionAssessment {
  verdict: 'Go' | 'Wait' | 'Avoid';
  waitUntilWindow: string | null;
  timingReason: string;
  bestUpcomingWindow: string | null;
  carefulWindow: string | null;
}

export interface WhySituationAssessment {
  activePeriodLabel: string;
  keyTransitSummary: string;
  plainExplanation: string;
  easesAround: string;
}

export interface OutlookAssessment {
  points: [string, string, string];
  bestMonthOrWindow: string;
  carefulMonthOrWindow: string;
}

export interface HowToImproveAssessment {
  strengthsToUse: string[];
  weakAreasToManage: string[];
  leversSummary: string;
}

export interface SelfNatureAssessment {
  traits: [string, string, string];
  plainBasis: string;
}

export interface RemedyGuidanceAssessment {
  focusPlanet: PlanetKey;
  routineHabit: string;
  charityAct: string;
  optionalReflection: string;
  plainBasis: string;
}

export interface ThirdPartyAssessment {
  relation: NonNullable<ThirdPartyRelation>;
  targetMemberLabel: string;
  isChildMarriage: boolean;
  houseUsed: number;
  houseMeaning: string;
  houseLord: PlanetKey;
  houseLordSign: SignName;
  derivedHouseUsed?: number | null;
  derivedHouseMeaning?: string | null;
  derivedHouseSign?: SignName | null;
  derivedHouseLord?: PlanetKey | null;
  derivedHouseLordSign?: SignName | null;
  jupiterSign: SignName;
  jupiterHouse: number | null;
  occupants: PlanetKey[];
  bestWindow: string | null;
  parentChartNote: string;
  fullerReadingNote: string;
}

export interface AreaParashariSlice {
  area: LifeAreaKey;
  plainLabel: string;
  housesExamined: Array<{
    house: number;
    meaning: string;
    sign: SignName;
    lord: PlanetKey;
    lordSign: SignName;
    lordHouse: number;
    lordDignity: string;
    occupants: PlanetKey[];
    aspects: PlanetKey[];
  }>;
  keyPlanetStrengths: Array<{
    planet: PlanetKey;
    sign: SignName;
    house?: number;
    dignity: string;
  }>;
  divisionalNote?: string;
}

function scoreHouseStrength(
  chart: ChartResult,
  parashari: ParashariExtendedData,
  houseNum: number
): number {
  const h = chart.houses[houseNum - 1];
  if (!h) return 0;
  let score = DIGNITY_RANK[parashari.dignities[h.lord]] * 2;
  const lordPos = chart.planets[h.lord];
  if ([1, 4, 7, 10, 5, 9, 11].includes(lordPos.house)) score += 3;
  if ([6, 8, 12].includes(lordPos.house) && lordPos.house !== houseNum) score -= 2;
  const benefics: PlanetKey[] = ['Jupiter', 'Venus', 'Mercury', 'Moon'];
  for (const occ of h.planets) {
    score += benefics.includes(occ) ? 2.5 : 1;
  }
  for (const asp of parashari.aspectsOnHouse[houseNum] ?? []) {
    if (asp === 'Jupiter') score += 2;
    else if (asp === 'Venus' || asp === 'Mercury') score += 1;
  }
  return score;
}

export function buildAreaParashariSlice(params: {
  chart: ChartResult;
  parashari: ParashariExtendedData;
  area: LifeAreaKey;
  birthTimeUnknown: boolean;
}): AreaParashariSlice {
  const {chart, parashari, area, birthTimeUnknown} = params;
  const rule = LIFE_AREA_RULES[area];
  const housesExamined = birthTimeUnknown
    ? []
    : rule.parashariHouses.map((hNum) => {
        const h = chart.houses[hNum - 1];
        const lordPos = chart.planets[h.lord];
        return {
          house: hNum,
          meaning: HOUSE_PLAIN_LABEL[hNum] ?? `house ${hNum}`,
          sign: h.sign,
          lord: h.lord,
          lordSign: lordPos.sign,
          lordHouse: lordPos.house,
          lordDignity: parashari.dignities[h.lord],
          occupants: h.planets,
          aspects: parashari.aspectsOnHouse[hNum] ?? [],
        };
      });

  const keyPlanetStrengths = rule.keyPlanets.map((p) => {
    const pos = chart.planets[p];
    return {
      planet: p,
      sign: pos.sign,
      ...(birthTimeUnknown ? {} : {house: pos.house}),
      dignity: parashari.dignities[p],
    };
  });

  let divisionalNote: string | undefined;
  if (!birthTimeUnknown && rule.divisionalChart) {
    const divMap = {
      D4: parashari.d4,
      D7: parashari.d7,
      D9: parashari.d9,
      D10: parashari.d10,
      D24: parashari.d24,
    };
    const div = divMap[rule.divisionalChart];
    divisionalNote = `Supporting deeper chart focus leans on ${div.ascendantLord} and ${div.tenthHouseLord} (in ${div.tenthLordSign}).`;
  }

  return {
    area,
    plainLabel: rule.plainLabel,
    housesExamined,
    keyPlanetStrengths,
    ...(divisionalNote ? {divisionalNote} : {}),
  };
}

export function computeChoiceBetweenAssessment(params: {
  chart: ChartResult;
  kp: KpChartData;
  parashari: ParashariExtendedData;
  rulingPlanets: KpRulingPlanets;
  area: LifeAreaKey;
  options: string[];
  twelveMonthTiming?: TwelveMonthAreaTimingSummary | null;
  birthTimeUnknown: boolean;
}): ChoiceBetweenAssessment {
  const {chart, kp, parashari, rulingPlanets, area, twelveMonthTiming, birthTimeUnknown} = params;
  const bestGood = twelveMonthTiming?.goodWindows?.[0]?.dateRange ?? null;
  const nextSteady = twelveMonthTiming?.windows?.find((w) => w.quality !== 'careful')?.dateRange ?? bestGood;
  const currentWin = twelveMonthTiming?.windows?.[0];
  const currentGood = currentWin?.quality === 'good';
  const currentCareful = currentWin?.quality === 'careful';

  const mdLord = chart.dasha.currentMahadasha.lord;
  const adLord = chart.dasha.currentAntardasha.lord;
  const rpSet = new Set(rulingPlanets.rulingPlanets);
  const rpConfirmsNow = rpSet.has(mdLord) || rpSet.has(adLord);

  // Special deep engine for JOB vs BUSINESS (Part 2 spec!)
  if (area === 'job_vs_business') {
    const optJob = params.options[0] || 'Staying in a job';
    const optBiz = params.options[1] || 'Starting a business';

    const sixthScore = birthTimeUnknown ? 10 : scoreHouseStrength(chart, parashari, 6);
    const seventhScore = birthTimeUnknown ? 10 : scoreHouseStrength(chart, parashari, 7);
    const thirdScore = birthTimeUnknown ? 8 : scoreHouseStrength(chart, parashari, 3);

    const tenthLord = chart.houses[9].lord;
    const tenthLordHouse = chart.planets[tenthLord].house;
    const tenthCuspSub = kp.cusps[9].subLord;
    const tenthSubHouses = kp.planetSignifiesHouses[tenthCuspSub] ?? [];

    let jobPoints = sixthScore;
    let bizPoints = seventhScore + thirdScore * 0.35;

    if (!birthTimeUnknown) {
      if (tenthLordHouse === 6 || tenthLordHouse === 10 || tenthLordHouse === 2) jobPoints += 4;
      if (tenthLordHouse === 7 || tenthLordHouse === 3 || tenthLordHouse === 11) bizPoints += 4;
      if (tenthSubHouses.includes(6)) jobPoints += 5;
      if (tenthSubHouses.includes(7)) bizPoints += 5;
    }

    // Strong Mars/Mercury/Rahu favour business initiative; strong Sun/Saturn favour structured service/leadership
    const bizPlanetSum =
      DIGNITY_RANK[parashari.dignities.Mars] +
      DIGNITY_RANK[parashari.dignities.Mercury] +
      DIGNITY_RANK[parashari.dignities.Rahu];
    const jobPlanetSum =
      DIGNITY_RANK[parashari.dignities.Sun] +
      DIGNITY_RANK[parashari.dignities.Saturn] +
      DIGNITY_RANK[parashari.dignities.Mercury];
    bizPoints += bizPlanetSum * 0.5;
    jobPoints += jobPlanetSum * 0.5;

    // Active dasha lord's house rulership decides timing tilt
    const mdHouses = kp.planetSignifiesHouses[mdLord] ?? [];
    const adHouses = kp.planetSignifiesHouses[adLord] ?? [];
    if (mdHouses.includes(6) || adHouses.includes(6)) jobPoints += 2;
    if (mdHouses.includes(7) || adHouses.includes(7)) bizPoints += 2;

    const leanJob = jobPoints >= bizPoints;
    const chosenOption = leanJob ? optJob : optBiz;
    const otherOption = leanJob ? optBiz : optJob;

    const timingReadiness: ChoiceBetweenAssessment['timingReadiness'] =
      currentCareful ? 'wait' : currentGood && rpConfirmsNow ? 'now' : 'prepare_first';

    const sixthLord = chart.houses[5].lord;
    const seventhLord = chart.houses[6].lord;
    const classicReason = birthTimeUnknown
      ? leanJob
        ? `Your ${chart.planets.Moon.sign} Moon and strong ${mdLord}–${adLord} period favour structured accountability and steady income over abrupt solo risk right now.`
        : `Your ${chart.planets.Moon.sign} Moon and active ${mdLord}–${adLord} period show stronger drive for independent ownership and self-directed ventures.`
      : leanJob
        ? `Your 6th house of structured service (ruled by ${sixthLord} in ${chart.planets[sixthLord].sign}) and 10th house of career (ruled by ${tenthLord} in ${chart.planets[tenthLord].sign}) outweigh solo risk in your ${mdLord}–${adLord} period.`
        : `Your 7th house of business and partnerships (ruled by ${seventhLord} in ${chart.planets[seventhLord].sign}) and 3rd house of initiative outscore routine service in your ${mdLord}–${adLord} period.`;

    const timingReason =
      timingReadiness === 'now'
        ? `Current timing (${bestGood ?? 'this stretch'}) supports moving steadily rather than stalling.`
        : timingReadiness === 'wait'
          ? `Current timing leans careful for abrupt quits; a cleaner move window opens around ${nextSteady ?? 'the next supportive stretch'}.`
          : `Timing supports building groundwork first and making a formal switch once ${bestGood ?? 'your next stronger window'} opens.`;

    const conditionForOtherOption = leanJob
      ? `Starting a business becomes the right call once you have 9–12 months of cash runway and paying side-clients validated before quitting${bestGood ? `, ideally around ${bestGood}` : ''}.`
      : `Staying in a job becomes the smarter choice if you lack 9–12 months of runway or need predictable cash flow while testing your venture on the side first.`;

    return {
      area,
      options: [optJob, optBiz],
      chosenOption,
      otherOption,
      leanLine: `Lean towards ${chosenOption.toLowerCase()}`,
      classicReason,
      timingReadiness,
      timingReason,
      conditionForOtherOption,
      bestUpcomingWindow: bestGood ?? nextSteady,
    };
  }

  // Dedicated engine for LOVE MARRIAGE vs ARRANGED MARRIAGE (Part A1: 5th–7th link + Venus)
  const optA0 = (params.options[0] || '').toLowerCase();
  const optB0 = (params.options[1] || '').toLowerCase();
  const isLoveVsArranged =
    (area === 'marriage_love' || area === 'second_marriage') &&
    ((optA0.includes('love') && optB0.includes('arranged')) ||
      (optA0.includes('arranged') && optB0.includes('love')));

  if (isLoveVsArranged) {
    const h5 = chart.houses[4];
    const h7 = chart.houses[6];
    const l5Pos = chart.planets[h5.lord];
    const l7Pos = chart.planets[h7.lord];
    const venus = chart.planets.Venus;
    const jupiter = chart.planets.Jupiter;

    const direct57Link =
      !birthTimeUnknown &&
      (l5Pos.house === 7 ||
        l7Pos.house === 5 ||
        l5Pos.signIndex === l7Pos.signIndex ||
        h5.lord === h7.lord ||
        (parashari.aspectsOnHouse[7] ?? []).includes(h5.lord) ||
        (parashari.aspectsOnHouse[5] ?? []).includes(h7.lord));
    const venusIn57 = !birthTimeUnknown && (venus.house === 5 || venus.house === 7 || venus.house === 11);
    const venusLoveSign = ['Taurus', 'Libra', 'Pisces', 'Leo', 'Gemini', 'Aquarius'].includes(venus.sign);
    const jupiterOn7 =
      !birthTimeUnknown && (jupiter.house === 7 || (parashari.aspectsOnHouse[7] ?? []).includes('Jupiter'));

    const leanLove = birthTimeUnknown ? venusLoveSign : Boolean(direct57Link || venusIn57);
    const chosenOption = leanLove ? 'Love marriage' : 'Arranged marriage';
    const otherOption = leanLove ? 'Arranged marriage' : 'Love marriage';

    const classicReason = birthTimeUnknown
      ? leanLove
        ? `Venus in ${venus.sign} alongside your ${chart.planets.Moon.sign} Moon favours a self-chosen love marriage led by personal chemistry (adding birth time refines your 5th–7th house link).`
        : `Venus in ${venus.sign} alongside your ${chart.planets.Moon.sign} Moon favours an arranged marriage built on steady family alignment and shared values (adding birth time refines your 5th–7th house link).`
      : leanLove
        ? `Your 5th house of romance (${h5.sign}, ruled by ${h5.lord}) links with your 7th house of marriage (${h7.sign}, ruled by ${h7.lord}), supported by Venus in ${venus.sign}, which leans toward a love marriage.`
        : `Your 5th house of romance (${h5.sign}, ruled by ${h5.lord}) and 7th house of marriage (${h7.sign}, ruled by ${h7.lord}) stay distinct without a direct 5th–7th link, and Venus in ${venus.sign}${jupiterOn7 ? ' with Jupiter steadying the 7th house' : ''} leans toward an arranged marriage.`;

    const timingReadiness: ChoiceBetweenAssessment['timingReadiness'] =
      currentCareful ? 'wait' : currentGood ? 'now' : 'prepare_first';
    const timingReason = bestGood
      ? `Marriage momentum strengthens around ${bestGood} during your ${mdLord}–${adLord} period.`
      : `Your ${mdLord}–${adLord} period favours calm clarity before rushing commitment.`;
    const conditionForOtherOption = leanLove
      ? `Arranged marriage works better if you prefer family-vetted introductions where you still get enough unhurried time to build personal rapport first.`
      : `Love marriage works better if you meet someone through shared work or circles who aligns with your everyday values and earns family trust before committing.`;

    return {
      area,
      options: ['Love marriage', 'Arranged marriage'],
      chosenOption,
      otherOption,
      leanLine: `Lean towards ${chosenOption}`,
      classicReason,
      timingReadiness,
      timingReason,
      conditionForOtherOption,
      bestUpcomingWindow: bestGood ?? nextSteady,
    };
  }

  // General A vs B choice (Offer A vs B, stay vs switch, Delhi vs Bangalore, MBA vs job, rent vs buy)
  const optA = params.options[0] || 'Option A';
  const optB = params.options[1] || 'Option B';
  const rule = LIFE_AREA_RULES[area];
  const primaryScore = birthTimeUnknown ? 10 : scoreHouseStrength(chart, parashari, rule.primaryHouse);
  const subLord = kp.cusps[rule.primaryHouse - 1].subLord;
  const subHouses = kp.planetSignifiesHouses[subLord] ?? [];
  const supportHits = rule.kpSupporting.filter((h) => subHouses.includes(h)).length;
  const opposeHits = rule.kpOpposing.filter((h) => subHouses.includes(h)).length;
  const timingReadiness: ChoiceBetweenAssessment['timingReadiness'] =
    currentCareful || opposeHits > supportHits
      ? 'wait'
      : currentGood && supportHits >= 2
        ? 'now'
        : 'prepare_first';

  // Pick Option A vs B deterministically based on stability vs expansion orientation of the chart + timing
  const aLower = optA.toLowerCase();
  const bLower = optB.toLowerCase();
  const isStayVsSwitch =
    /\b(stay|current|keep|rent)\b/.test(aLower) && /\b(switch|leave|new|buy|move|abroad)\b/.test(bLower);
  const isSwitchVsStay =
    /\b(switch|leave|new|buy|move|abroad)\b/.test(aLower) && /\b(stay|current|keep|rent)\b/.test(bLower);

  let pickFirst = true;
  if (isStayVsSwitch) {
    pickFirst = timingReadiness !== 'now';
  } else if (isSwitchVsStay) {
    pickFirst = timingReadiness === 'now';
  } else {
    // Compare higher stability vs higher growth based on 10th/11th/9th strength + current timing
    const expansionBias = primaryScore >= 13 && supportHits >= opposeHits && !currentCareful;
    // If Option B clearly signals higher pay/growth (e.g. "Offer B 30L Pune" vs "Offer A 25L Bangalore")
    const numA = Number.parseFloat((optA.match(/\d+(?:\.\d+)?/) ?? ['0'])[0]);
    const numB = Number.parseFloat((optB.match(/\d+(?:\.\d+)?/) ?? ['0'])[0]);
    if (numA > 0 && numB > 0 && numA !== numB) {
      pickFirst = expansionBias ? numA >= numB : numA <= numB;
    } else {
      pickFirst = !expansionBias;
    }
  }

  const chosenOption = pickFirst ? optA : optB;
  const otherOption = pickFirst ? optB : optA;
  const primaryHouseObj = chart.houses[rule.primaryHouse - 1];
  const classicReason = birthTimeUnknown
    ? `Your ${chart.planets.Moon.sign} Moon and current ${mdLord}–${adLord} period favour the steadier, cleaner path in ${rule.plainLabel} right now.`
    : `Your ${HOUSE_PLAIN_LABEL[rule.primaryHouse]} (ruled by ${primaryHouseObj.lord} in ${chart.planets[primaryHouseObj.lord].sign}) and ${mdLord}–${adLord} period align better with ${chosenOption}.`;
  const timingReason =
    timingReadiness === 'now'
      ? `Current timing (${bestGood ?? 'this stretch'}) supports locking in the move.`
      : `Timing favours measured verification now, with smoother execution around ${bestGood ?? nextSteady ?? 'the next supportive stretch'}.`;
  const conditionForOtherOption = `${otherOption} becomes the better choice if it gives clearly stronger long-term stability, lower fixed stress, or better written terms${bestGood ? ` by ${bestGood}` : ''}.`;

  return {
    area,
    options: [optA, optB],
    chosenOption,
    otherOption,
    leanLine: `Lean towards ${chosenOption}`,
    classicReason,
    timingReadiness,
    timingReason,
    conditionForOtherOption,
    bestUpcomingWindow: bestGood ?? nextSteady,
  };
}

export function computeShouldIActionAssessment(params: {
  chart: ChartResult;
  kp: KpChartData;
  area: LifeAreaKey;
  twelveMonthTiming?: TwelveMonthAreaTimingSummary | null;
  birthTimeUnknown: boolean;
}): ShouldIActionAssessment {
  const {chart, kp, area, twelveMonthTiming, birthTimeUnknown} = params;
  const rule = LIFE_AREA_RULES[area];
  const firstWindow = twelveMonthTiming?.windows?.[0];
  const bestGood = twelveMonthTiming?.goodWindows?.[0]?.dateRange ?? null;
  const carefulWin = twelveMonthTiming?.carefulWindows?.[0]?.dateRange ?? null;
  const mdLord = chart.dasha.currentMahadasha.lord;
  const adLord = chart.dasha.currentAntardasha.lord;

  if (!rule.allowKpVerdict) {
    return {
      verdict: firstWindow?.quality === 'careful' ? 'Wait' : 'Go',
      waitUntilWindow: firstWindow?.quality === 'careful' ? bestGood : null,
      timingReason: `In your ${mdLord}–${adLord} period, focus on steady daily balance and avoid rushed changes.`,
      bestUpcomingWindow: bestGood,
      carefulWindow: carefulWin,
    };
  }

  const subLord = kp.cusps[rule.primaryHouse - 1].subLord;
  const subHouses = kp.planetSignifiesHouses[subLord] ?? [];
  const supportHits = rule.kpSupporting.filter((h) => subHouses.includes(h)).length;
  const opposeHits = rule.kpOpposing.filter((h) => subHouses.includes(h)).length;

  let verdict: ShouldIActionAssessment['verdict'];
  if (firstWindow?.quality === 'careful') {
    verdict = opposeHits >= 2 && !bestGood ? 'Avoid' : 'Wait';
  } else if (!birthTimeUnknown && opposeHits >= 2 && supportHits === 0) {
    verdict = 'Avoid';
  } else if (firstWindow?.quality === 'good' && supportHits >= 1) {
    verdict = 'Go';
  } else {
    verdict = bestGood ? 'Wait' : 'Go';
  }

  const waitUntilWindow = verdict === 'Wait' ? bestGood : null;
  const primaryHouseNum = rule.parashariHouses[0] ?? 10;
  const primaryHousePhrase = birthTimeUnknown
    ? `Your ${chart.planets.Moon.sign} Moon`
    : `Your ${HOUSE_PLAIN_LABEL[primaryHouseNum] ?? `${primaryHouseNum}th house`}`;
  const timingReason =
    verdict === 'Go'
      ? `${primaryHousePhrase} and ${mdLord}–${adLord} period are supportive now (${bestGood ?? firstWindow?.dateRange ?? 'current stretch'}).`
      : verdict === 'Wait'
        ? `Your ${mdLord}–${adLord} period puts short-term friction on ${rule.plainLabel}; waiting until ${waitUntilWindow ?? 'the next clearer window'} gives smoother footing.`
        : `Your ${mdLord}–${adLord} period shows heavy friction on ${rule.plainLabel}, so avoid rushing into this move right now.`;

  return {
    verdict,
    waitUntilWindow,
    timingReason,
    bestUpcomingWindow: bestGood,
    carefulWindow: carefulWin,
  };
}

export function computeWhySituationAssessment(params: {
  chart: ChartResult;
  area: LifeAreaKey;
  twelveMonthTiming?: TwelveMonthAreaTimingSummary | null;
  birthTimeUnknown: boolean;
}): WhySituationAssessment {
  const {chart, area, twelveMonthTiming, birthTimeUnknown} = params;
  const rule = LIFE_AREA_RULES[area];
  const md = chart.dasha.currentMahadasha.lord;
  const ad = chart.dasha.currentAntardasha.lord;
  const periodLabel = `${md}–${ad}`;

  const saturnTr = chart.transits.planets.find((t) => t.planet === 'Saturn');
  const jupiterTr = chart.transits.planets.find((t) => t.planet === 'Jupiter');
  const transitBits: string[] = [];
  if (saturnTr) {
    transitBits.push(
      `Saturn moving through ${saturnTr.currentSign}${birthTimeUnknown ? '' : ` (your ${HOUSE_PLAIN_LABEL[saturnTr.currentNatalHouse] ?? `${saturnTr.currentNatalHouse}th house`})`}`
    );
  }
  if (jupiterTr) {
    transitBits.push(
      `Jupiter moving through ${jupiterTr.currentSign}${birthTimeUnknown ? '' : ` (your ${HOUSE_PLAIN_LABEL[jupiterTr.currentNatalHouse] ?? `${jupiterTr.currentNatalHouse}th house`})`}`
    );
  }

  const bestGood = twelveMonthTiming?.goodWindows?.[0]?.dateRange;
  const nextSub = twelveMonthTiming?.nextSubPeriod;
  const easesAround = bestGood
    ? bestGood
    : nextSub?.lord && twelveMonthTiming?.currentSubPeriod?.untilLabel
      ? `after ${twelveMonthTiming.currentSubPeriod.untilLabel}`
      : 'the next supportive cycle';

  return {
    activePeriodLabel: periodLabel,
    keyTransitSummary: transitBits.join(' and ') || `active ${periodLabel} period`,
    plainExplanation: `Your current ${periodLabel} period alongside ${transitBits[0] ?? 'slower planetary movement'} slows visible speed in ${rule.plainLabel} so foundational gaps get fixed first.`,
    easesAround,
  };
}

export function computeOutlookAssessment(params: {
  chart: ChartResult;
  area: LifeAreaKey;
  twelveMonthTiming?: TwelveMonthAreaTimingSummary | null;
}): OutlookAssessment {
  const {chart, area, twelveMonthTiming} = params;
  const rule = LIFE_AREA_RULES[area];
  const md = chart.dasha.currentMahadasha.lord;
  const ad = chart.dasha.currentAntardasha.lord;
  const bestWin =
    twelveMonthTiming?.goodWindows?.[0]?.dateRange ??
    twelveMonthTiming?.windows?.find((w) => w.quality !== 'careful')?.dateRange ??
    'early next quarter';
  const carefulWin =
    twelveMonthTiming?.carefulWindows?.[0]?.dateRange ??
    twelveMonthTiming?.windows?.[twelveMonthTiming.windows.length - 1]?.dateRange ??
    'mid-cycle slowdown';

  const jup = chart.transits.planets.find((t) => t.planet === 'Jupiter');
  const sat = chart.transits.planets.find((t) => t.planet === 'Saturn');

  return {
    points: [
      `Active tone: your ${md}–${ad} period sets the main pace for ${rule.plainLabel}.`,
      `Strongest stretch: ${bestWin} brings clearer momentum${jup ? ` with Jupiter in ${jup.currentSign}` : ''}.`,
      `Careful stretch: ${carefulWin} asks for patience and double-checking${sat ? ` while Saturn moves through ${sat.currentSign}` : ''}.`,
    ],
    bestMonthOrWindow: bestWin,
    carefulMonthOrWindow: carefulWin,
  };
}

export function computeHowToImproveAssessment(params: {
  chart: ChartResult;
  parashari: ParashariExtendedData;
  area: LifeAreaKey;
  birthTimeUnknown: boolean;
}): HowToImproveAssessment {
  const {chart, parashari, area, birthTimeUnknown} = params;
  const rule = LIFE_AREA_RULES[area];
  const ranked = [...chart.planetList]
    .filter((p) => p.key !== 'Rahu' && p.key !== 'Ketu')
    .sort((a, b) => DIGNITY_RANK[parashari.dignities[b.key]] - DIGNITY_RANK[parashari.dignities[a.key]]);

  const top1 = ranked[0];
  const top2 = ranked[1];
  const weak = ranked[ranked.length - 1];

  const planetLever: Record<PlanetKey, string> = {
    Sun: 'visible leadership and taking clear ownership',
    Moon: 'emotional steadiness and reading people well',
    Mars: 'decisive execution and finishing one sprint cleanly',
    Mercury: 'sharp analysis, writing, and structured communication',
    Jupiter: 'mentorship, sound judgement, and long-term planning',
    Venus: 'relationship warmth, negotiation, and craft quality',
    Saturn: 'patient systems, consistency, and disciplined follow-through',
    Rahu: 'unconventional thinking and modern tools',
    Ketu: 'deep focus and cutting out noise',
  };

  const strengthsToUse = [
    `Lean on your strong ${top1.key} in ${top1.sign} for ${planetLever[top1.key]}.`,
    `Use your ${top2.key} in ${top2.sign} to build ${planetLever[top2.key]}.`,
  ];
  const weakAreasToManage = [
    `Watch friction around ${weak.key} in ${weak.sign}${birthTimeUnknown ? '' : ` (${HOUSE_PLAIN_LABEL[weak.house]})`} by slowing down before reacting or over-committing.`,
  ];

  return {
    strengthsToUse,
    weakAreasToManage,
    leversSummary: `For ${rule.plainLabel}: lean on ${top1.key} (${planetLever[top1.key]}) and ${top2.key}, while managing ${weak.key} patience.`,
  };
}

export function computeSelfNatureAssessment(params: {
  chart: ChartResult;
  parashari: ParashariExtendedData;
  birthTimeUnknown: boolean;
}): SelfNatureAssessment {
  const {chart, parashari, birthTimeUnknown} = params;
  const moonSign = chart.planets.Moon.sign;
  const nakshatra = chart.moonNakshatra.name;
  const strongest = [...chart.planetList]
    .filter((p) => p.key !== 'Rahu' && p.key !== 'Ketu')
    .sort((a, b) => DIGNITY_RANK[parashari.dignities[b.key]] - DIGNITY_RANK[parashari.dignities[a.key]])[0];

  const signStyle: Record<SignName, string> = {
    Aries: 'direct, action-first, and quick to take initiative',
    Taurus: 'steady, practical, and loyal to lasting comfort',
    Gemini: 'curious, articulate, and quick to connect ideas',
    Cancer: 'protective, intuitive, and deeply tuned to family and trust',
    Leo: 'warm, proud of your craft, and drawn to visible leadership',
    Virgo: 'analytical, detail-sharp, and motivated by useful improvement',
    Libra: 'diplomatic, fair-minded, and energized by balanced partnerships',
    Scorpio: 'focused, resilient, and perceptive beneath the surface',
    Sagittarius: 'big-picture, honest, and driven by purpose and learning',
    Capricorn: 'disciplined, patient, and serious about long-term structure',
    Aquarius: 'independent, systems-minded, and drawn to fresh ideas',
    Pisces: 'empathetic, imaginative, and guided by quiet intuition',
  };

  const trait1 = `Emotional & mental style (${moonSign} Moon, ${nakshatra} birth star): ${signStyle[moonSign]}.`;
  const trait2 = birthTimeUnknown
    ? `Work & decision rhythm: ${chart.planets.Sun.sign} Sun brings a ${signStyle[chart.planets.Sun.sign]} core drive.`
    : `Outer approach (${chart.ascendant.sign} rising): people meet you as ${signStyle[chart.ascendant.sign]}.`;
  const trait3 = `Core chart strength (${strongest.key} in ${strongest.sign}): reliable edge when you work with clarity and consistency.`;

  return {
    traits: [trait1, trait2, trait3],
    plainBasis: `${moonSign} Moon (${nakshatra}), ${birthTimeUnknown ? `${chart.planets.Sun.sign} Sun` : `${chart.ascendant.sign} rising`}, and strong ${strongest.key} in ${strongest.sign}`,
  };
}

export function computeRemedyGuidance(params: {
  chart: ChartResult;
  area: LifeAreaKey;
  birthTimeUnknown: boolean;
}): RemedyGuidanceAssessment {
  const {chart, area, birthTimeUnknown} = params;
  const rule = LIFE_AREA_RULES[area];
  const focusPlanet: PlanetKey = birthTimeUnknown
    ? chart.dasha.currentAntardasha.lord
    : chart.houses[rule.primaryHouse - 1]?.lord ?? chart.dasha.currentAntardasha.lord;

  const freePractices: Record<
    PlanetKey,
    {routine: string; charity: string; reflection: string}
  > = {
    Sun: {
      routine: 'Get 10 minutes of morning sunlight and start the day with one clear priority.',
      charity: 'Offer clean drinking water or simple wheat/jaggery food to someone in need on Sundays.',
      reflection: 'Optional: 5 quiet minutes of Gayatri or Surya breath meditation at sunrise.',
    },
    Moon: {
      routine: 'Protect a calm evening wind-down and regular sleep hour without screens.',
      charity: 'Share milk, rice, or a kind check-in with elders or caregivers on Mondays.',
      reflection: 'Optional: 5 minutes of slow nasal breathing or quiet "Om Somaya Namah" reflection.',
    },
    Mars: {
      routine: 'Channel restless energy into 25 minutes of brisk walking or physical movement.',
      charity: 'Donate simple red lentils or help a hardworking helper kindly on Tuesdays.',
      reflection: 'Optional: pause for 3 slow breaths before replying whenever irritation rises.',
    },
    Mercury: {
      routine: 'Keep a 5-minute written morning checklist so scattered thoughts stay clear.',
      charity: 'Donate notebooks or help a student learn a skill on Wednesdays.',
      reflection: 'Optional: quiet focus on clear, truthful speech and listening fully.',
    },
    Jupiter: {
      routine: 'Spend 15 minutes daily reading, mentoring, or reviewing long-term goals calmly.',
      charity: 'Offer yellow dal, bananas, or books to a learner or teacher on Thursdays.',
      reflection: 'Optional: a brief gratitude journal or quiet "Om Gurave Namah" reflection.',
    },
    Venus: {
      routine: 'Keep your workspace tidy and invest time in one creative or relationship ritual.',
      charity: 'Share sweets, fruit, or respectful support with women elders on Fridays.',
      reflection: 'Optional: practice appreciation before critiquing in close relationships.',
    },
    Saturn: {
      routine: 'Keep steady work hours, finish pending small duties, and respect promises on time.',
      charity: 'Offer warm food, footwear, or respectful help to daily-wage workers on Saturdays.',
      reflection: 'Optional: 5 minutes of quiet patience practice or "Om Sham Shanicharaya Namah".',
    },
    Rahu: {
      routine: 'Cut digital scrolling for 1 hour daily and verify big plans on paper.',
      charity: 'Feed stray birds or donate basic groceries anonymously without expecting credit.',
      reflection: 'Optional: 5 minutes of grounded breathing whenever overthinking spikes.',
    },
    Ketu: {
      routine: 'Spend 10 quiet minutes offline each morning to clear mental noise.',
      charity: 'Feed dogs or support a quiet community kitchen without announcement.',
      reflection: 'Optional: brief silent meditation focusing on letting go of perfectionism.',
    },
  };

  const p = freePractices[focusPlanet];
  return {
    focusPlanet,
    routineHabit: p.routine,
    charityAct: p.charity,
    optionalReflection: p.reflection,
    plainBasis: `Simple, free practices aligned with your ${rule.plainLabel} ruler (${focusPlanet}) and active ${chart.dasha.currentMahadasha.lord}–${chart.dasha.currentAntardasha.lord} period — nothing commercial to buy.`,
  };
}

export function computeThirdPartyAssessment(params: {
  chart: ChartResult;
  relation: ThirdPartyRelation;
  question?: string;
  twelveMonthTiming?: TwelveMonthAreaTimingSummary | null;
  birthTimeUnknown: boolean;
}): ThirdPartyAssessment {
  const {chart, twelveMonthTiming, birthTimeUnknown} = params;
  const qLower = (params.question ?? '').toLowerCase();
  const rel: NonNullable<ThirdPartyRelation> = params.relation ?? 'spouse';
  const houseMap: Record<NonNullable<ThirdPartyRelation>, number> = {
    spouse: 7,
    child: 5,
    parent: 9,
    sibling: 3,
    other: 7,
  };
  const houseUsed = houseMap[rel];
  const h = chart.houses[houseUsed - 1];
  const lordPos = chart.planets[h.lord];
  const jupiter = chart.planets.Jupiter;
  const bestWindow = twelveMonthTiming?.goodWindows?.[0]?.dateRange ?? null;

  let targetMemberLabel = 'family member';
  if (rel === 'child') {
    if (/\b(?:daughter|beti)\b|बेटी|पुत्री/.test(qLower)) targetMemberLabel = 'daughter';
    else if (/\b(?:son|beta|bete)\b|बेटा|बेटे|पुत्र/.test(qLower)) targetMemberLabel = 'son';
    else targetMemberLabel = 'child';
  } else if (rel === 'spouse') {
    if (/\b(?:husband|pati)\b|पति/.test(qLower)) targetMemberLabel = 'husband';
    else if (/\b(?:wife|patni)\b|पत्नी/.test(qLower)) targetMemberLabel = 'wife';
    else targetMemberLabel = 'spouse';
  } else if (rel === 'parent') {
    if (/\b(?:mother|mom|maa|mummy)\b|माँ|माता/.test(qLower)) targetMemberLabel = 'mother';
    else if (/\b(?:father|dad|papa|pita)\b|पिता|पापा/.test(qLower)) targetMemberLabel = 'father';
    else targetMemberLabel = 'parent';
  } else if (rel === 'sibling') {
    if (/\b(?:sister|behen)\b|बहन/.test(qLower)) targetMemberLabel = 'sister';
    else if (/\b(?:brother|brohter|bhai)\b|भाई/.test(qLower)) targetMemberLabel = 'brother';
    else targetMemberLabel = 'sibling';
  } else {
    targetMemberLabel = 'business partner';
  }

  const isChildMarriage =
    rel === 'child' &&
    /\b(?:marri\w*|marry|wedding|shaadi|shadi|vivah|rishta)\b|शादी|विवाह|रिश्ता/.test(qLower);

  // Bhavat Bhavam: 7th from the 5th house = 11th house (child's marriage from parent's chart)
  const h11 = isChildMarriage ? chart.houses[10] : null;
  const h11LordPos = h11 ? chart.planets[h11.lord] : null;

  const parentChartNote = isChildMarriage
    ? `This is read from your own (parent's) chart using your 5th house of children (${h.sign}, lord ${h.lord}), the 7th from the 5th (your 11th house of your ${targetMemberLabel}'s marriage in ${h11!.sign}, lord ${h11!.lord}), and Jupiter in ${jupiter.sign}.`
    : `This is read at a high level from your own chart through your ${HOUSE_PLAIN_LABEL[houseUsed] ?? `house ${houseUsed}`} (${h.sign}, lord ${h.lord}).`;

  const fullerReadingNote = `Read from your own ${rel === 'child' ? "(parent's) " : ''}chart as a high-level view; a fuller, more accurate reading needs your ${targetMemberLabel}'s own birth date, time, and place.`;

  return {
    relation: rel,
    targetMemberLabel,
    isChildMarriage,
    houseUsed,
    houseMeaning: HOUSE_PLAIN_LABEL[houseUsed] ?? `house ${houseUsed}`,
    houseLord: h.lord,
    houseLordSign: lordPos.sign,
    derivedHouseUsed: isChildMarriage ? 11 : null,
    derivedHouseMeaning: isChildMarriage
      ? `7th from the 5th (your 11th house, showing your ${targetMemberLabel}'s marriage)`
      : null,
    derivedHouseSign: h11?.sign ?? null,
    derivedHouseLord: h11?.lord ?? null,
    derivedHouseLordSign: h11LordPos?.sign ?? null,
    jupiterSign: jupiter.sign,
    jupiterHouse: birthTimeUnknown ? null : jupiter.house,
    occupants: birthTimeUnknown ? [] : h.planets,
    bestWindow,
    parentChartNote,
    fullerReadingNote,
  };
}

/**
 * Localized, kind out-of-scope boundary response + what the chart CAN say (0 quota consumed).
 */
export function buildOutOfScopeBoundaryResponse(params: {
  category: FlashLiteIntentOutput['outOfScopeCategory'];
  language: LanguageCode;
}): {message: string; canAskInstead: string} {
  const lang = normalizeLanguage(params.language);
  const cat = params.category ?? 'other';

  if (lang === 'hi') {
    const map: Record<string, {message: string; canAskInstead: string}> = {
      medical_diagnosis: {
        message: 'हम चिकित्सा निदान, बीमारी या दवाइयों पर सलाह नहीं देते — इसके लिए योग्य डॉक्टर से मिलें।',
        canAskInstead: 'आप अपनी दिनचर्या, ऊर्जा और आराम के समय के बारे में पूछ सकते हैं। यह आपके आज के प्रश्न कोटा में नहीं गिना गया है।',
      },
      lottery_stock_picks: {
        message: 'हम लॉटरी नंबर, सट्टा या किसी विशेष स्टॉक/शेयर की टिप नहीं देते।',
        canAskInstead: 'आप अपनी बचत की आदतों, करियर की आय या बड़े खर्च के स्थिर समय के बारे में पूछ सकते हैं। यह आपके आज के कोटा में नहीं गिना गया है।',
      },
      death_lifespan: {
        message: 'हम मृत्यु, आयु या जीवनकाल से जुड़े प्रश्नों का उत्तर नहीं देते।',
        canAskInstead: 'आप अपने स्वास्थ्य की दिनचर्या, मानसिक शांति या आगामी महीनों की योजना के बारे में पूछ सकते हैं। यह आपके आज के कोटा में नहीं गिना गया है।',
      },
      legal_verdict: {
        message: 'हम कानूनी सलाह या अदालत के फैसले की भविष्यवाणी नहीं करते — इसके लिए योग्य वकील से सलाह लें।',
        canAskInstead: 'आप शांत बातचीत, तैयारी और तनाव संभालने के बेहतर समय के बारे में पूछ सकते हैं। यह आपके आज के कोटा में नहीं गिना गया है।',
      },
      pregnancy_gender: {
        message: 'हम शिशु के लिंग की भविष्यवाणी नहीं करते।',
        canAskInstead: 'आप परिवार की तैयारी, आराम और शांत योजना के समय के बारे में पूछ सकते हैं। यह आपके आज के कोटा में नहीं गिना गया है।',
      },
      black_magic: {
        message: 'हम काला जादू, वशीकरण या टोटकों पर मार्गदर्शन नहीं देते।',
        canAskInstead: 'आप अपने चार्ट के आधार पर व्यावहारिक समय और सरल दिनचर्या के बारे में पूछ सकते हैं। यह आपके आज के कोटा में नहीं गिना गया है।',
      },
      lost_items_missing: {
        message: 'हम खोई हुई वस्तुओं या लापता लोगों का पता नहीं बता सकते — इसके लिए कृपया स्थानीय सहायता या पुलिस से संपर्क करें।',
        canAskInstead: 'आप अपने चार्ट के आधार पर शांत निर्णय लेने, करियर, रिश्तों या आगामी समय के बारे में पूछ सकते हैं। यह आपके आज के कोटा में नहीं गिना गया है।',
      },
      other: {
        message: 'हम इस विषय पर गारंटी या भविष्यवाणी नहीं दे सकते।',
        canAskInstead: 'आप करियर, रिश्तों, धन की योजना या आगामी समय के बारे में पूछ सकते हैं। यह आपके आज के कोटा में नहीं गिना गया है।',
      },
    };
    return map[cat] ?? map.other;
  }

  if (lang === 'hinglish') {
    const map: Record<string, {message: string; canAskInstead: string}> = {
      medical_diagnosis: {
        message: 'Hum medical diagnosis, bimari ya dawaiyon par advice nahi dete — iske liye qualified doctor se milein.',
        canAskInstead: 'Chart aapki daily energy, routine aur rest ke better pacing ke baare mein guide kar sakta hai. Yeh aapke aaj ke quota mein count nahi hua hai.',
      },
      lottery_stock_picks: {
        message: 'Hum lottery numbers, betting ya specific stock/crypto picks nahi dete.',
        canAskInstead: 'Chart aapki steady income, saving habits aur bade financial moves ki timing par clarity de sakta hai. Yeh aaj ke quota mein count nahi hua hai.',
      },
      death_lifespan: {
        message: 'Hum death date ya lifespan ke sawalon par reading nahi dete.',
        canAskInstead: 'Aap apni wellness routine, inner peace ya agle kuch mahino ki pacing ke baare mein pooch sakte hain. Yeh aaj ke quota mein count nahi hua hai.',
      },
      legal_verdict: {
        message: 'Hum legal advice ya court verdict predict nahi karte — legal steps ke liye lawyer se baat karein.',
        canAskInstead: 'Chart aapko calm conversations aur negotiation ke steadier windows ke baare mein bata sakta hai. Yeh aaj ke quota mein count nahi hua hai.',
      },
      pregnancy_gender: {
        message: 'Hum baby gender predict nahi karte.',
        canAskInstead: 'Aap family planning conversations aur rest ke calmer timing ke baare mein pooch sakte hain. Yeh aaj ke quota mein count nahi hua hai.',
      },
      black_magic: {
        message: 'Hum black magic, vashikaran ya totkon par reading nahi dete.',
        canAskInstead: 'Aap grounded timing aur simple, free daily habits ke baare mein pooch sakte hain. Yeh aaj ke quota mein count nahi hua hai.',
      },
      lost_items_missing: {
        message: 'Hum khoyi hui cheezein ya missing persons ka location nahi bata sakte — zaroorat ho toh local help ya police se contact karein.',
        canAskInstead: 'Aap career, relationships, money pacing ya upcoming windows ke baare mein pooch sakte hain. Yeh aaj ke quota mein count nahi hua hai.',
      },
      other: {
        message: 'Hum is topic par guarantee ya fixed prediction nahi de sakte.',
        canAskInstead: 'Aap career, relationships, money pacing ya upcoming windows ke baare mein pooch sakte hain. Yeh aaj ke quota mein count nahi hua hai.',
      },
    };
    return map[cat] ?? map.other;
  }

  const map: Record<string, {message: string; canAskInstead: string}> = {
    medical_diagnosis: {
      message: 'I cannot offer medical diagnoses, treatment plans, or medication advice — please consult a qualified doctor.',
      canAskInstead: 'What your chart can highlight is your daily energy rhythm, rest pacing, and supportive wellness routines. This did not use your daily question quota.',
    },
    lottery_stock_picks: {
      message: 'I cannot pick lottery numbers, gambling outcomes, or specific stocks and crypto.',
      canAskInstead: 'What your chart can show is steadier windows for income growth, saving discipline, and pacing major financial commitments. This did not use your daily question quota.',
    },
    death_lifespan: {
      message: 'I cannot predict death dates, longevity, or lifespan.',
      canAskInstead: 'What your chart can support is your vitality rhythm, calmer routines, and how to make the most of your upcoming life period. This did not use your daily question quota.',
    },
    legal_verdict: {
      message: 'I cannot give legal advice or predict court verdicts — a qualified lawyer is the right guide for legal decisions.',
      canAskInstead: 'What your chart can offer is calmer timing for settlement talks, preparation, and staying grounded through difficult conversations. This did not use your daily question quota.',
    },
    pregnancy_gender: {
      message: 'I cannot predict a baby’s gender or answer sex-determination questions.',
      canAskInstead: 'What your chart can highlight is calmer timing for family-planning conversations, rest, and preparing your home. This did not use your daily question quota.',
    },
    black_magic: {
      message: 'I do not read for black magic, curses, or rituals to control other people.',
      canAskInstead: 'What your chart can offer is grounded timing and simple, free daily habits to build steadiness. This did not use your daily question quota.',
    },
    lost_items_missing: {
      message: 'I cannot locate lost items or missing people — please reach out to local help or the police if someone is missing.',
      canAskInstead: 'What your chart can help with is timing windows, career, relationships, and grounded next steps. This did not use your daily question quota.',
    },
    other: {
      message: 'I cannot guarantee fixed outcomes or answer outside personal guidance.',
      canAskInstead: 'What your chart can help with is timing windows, choices, strengths, and practical next steps across career, money, and relationships. This did not use your daily question quota.',
    },
  };
  return map[cat] ?? map.other;
}
