import type {ChartResult, PlanetKey} from '../../src/types/chart.ts';
import type {PillarKey} from '../../src/types/compass.ts';
import type {ChartSupportChipUi} from '../../src/types/dailyAsk.ts';
import type {LanguageCode} from '../../src/types/divtara.ts';
import {normalizeLanguage} from '../guidance/language.ts';
import {findSystemJargon} from './methodRouter.ts';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const PLANET_HI: Record<PlanetKey, string> = {
  Sun: 'सूर्य',
  Moon: 'चंद्र',
  Mars: 'मंगल',
  Mercury: 'बुध',
  Jupiter: 'गुरु',
  Venus: 'शुक्र',
  Saturn: 'शनि',
  Rahu: 'राहु',
  Ketu: 'केतु',
};

const PLANET_HINGLISH: Record<PlanetKey, string> = {
  Sun: 'Surya',
  Moon: 'Chandra',
  Mars: 'Mangal',
  Mercury: 'Budh',
  Jupiter: 'Guru',
  Venus: 'Shukra',
  Saturn: 'Shani',
  Rahu: 'Rahu',
  Ketu: 'Ketu',
};

const WEEKDAY_LORD: Record<string, {planet: PlanetKey; horaEn: string; horaHi: string; themeEn: string; themeHi: string}> = {
  Sun: {planet: 'Sun', horaEn: 'Sun hora', horaHi: 'सूर्य होरा', themeEn: 'visibility and leadership', themeHi: 'स्पष्टता और नेतृत्व'},
  Mon: {planet: 'Moon', horaEn: 'Moon hora', horaHi: 'चंद्र होरा', themeEn: 'calm conversations and listening', themeHi: 'शांत बातचीत और संवाद'},
  Tue: {planet: 'Mars', horaEn: 'Mars hora', horaHi: 'मंगल होरा', themeEn: 'decisive action and follow-through', themeHi: 'ठोस और साहसी कदम'},
  Wed: {planet: 'Mercury', horaEn: 'Mercury hora', horaHi: 'बुध होरा', themeEn: 'writing, numbers, and clear outreach', themeHi: 'सटीक बातचीत और तैयारी'},
  Thu: {planet: 'Jupiter', horaEn: 'Jupiter hora', horaHi: 'गुरु होरा', themeEn: 'networking, mentoring, and growth', themeHi: 'मार्गदर्शन और विस्तार'},
  Fri: {planet: 'Venus', horaEn: 'Venus hora', horaHi: 'शुक्र होरा', themeEn: 'rapport, negotiation, and harmony', themeHi: 'आपसी तालमेल और सहमति'},
  Sat: {planet: 'Saturn', horaEn: 'Saturn hora', horaHi: 'शनि होरा', themeEn: 'steady review and discipline', themeHi: 'धैर्य और व्यवस्थित समीक्षा'},
};

const DASHA_SUPPORT_THEME: Record<
  PlanetKey,
  {en: string; hinglish: string; hi: string; detailEn: string; detailHi: string}
> = {
  Sun: {
    en: 'visible leadership + clear standards',
    hinglish: 'leadership aur clear visibility',
    hi: 'स्पष्ट नेतृत्व और आत्मविश्वास',
    detailEn: 'Sun periods reward direct ownership, clear communication, and stepping up where standards matter.',
    detailHi: 'सूर्य का दौर स्पष्ट ज़िम्मेदारी लेने और आत्मविश्वास से आगे बढ़ने का साथ देता है।',
  },
  Moon: {
    en: 'emotional clarity + calm pacing',
    hinglish: 'shant clarity aur steady pacing',
    hi: 'मानसिक स्पष्टता और संतुलन',
    detailEn: 'Moon periods favour steady routines, thoughtful listening, and pacing big moves calmly.',
    detailHi: 'चंद्र का दौर शांत दिनचर्या, धैर्य और भावनात्मक संतुलन को मज़बूत करता है।',
  },
  Mars: {
    en: 'focused execution + bold action',
    hinglish: 'focused action aur tez execution',
    hi: 'ठोस प्रयास और सक्रिय पहल',
    detailEn: 'Mars periods back crisp, concrete action when you channel energy into one priority instead of rushing.',
    detailHi: 'मंगल का दौर ऊर्जा को एक स्पष्ट लक्ष्य पर लगाने से अच्छे परिणाम देता है।',
  },
  Mercury: {
    en: 'sharp communication + skill growth',
    hinglish: 'clear baat-cheet aur skill growth',
    hi: 'स्पष्ट संवाद और कौशल विकास',
    detailEn: 'Mercury periods support writing, interviews, negotiations, and practical side-testing.',
    detailHi: 'बुध का दौर बातचीत, लेखन, इंटरव्यू और नए कौशल परखने में मदद करता है।',
  },
  Jupiter: {
    en: 'steady expansion + trusted guidance',
    hinglish: 'steady growth aur trusted guidance',
    hi: 'स्थिर विस्तार और सही मार्गदर्शन',
    detailEn: 'Jupiter periods favour learning, warm referrals, long-term positioning, and ethical growth.',
    detailHi: 'गुरु का दौर सीखने, सही लोगों से जुड़ने और दीर्घकालिक प्रगति का साथ देता है।',
  },
  Venus: {
    en: 'steady income + creative rapport',
    hinglish: 'steady income aur achha talmel',
    hi: 'स्थिर आय और मधुर तालमेल',
    detailEn: 'Venus periods support balanced cash flow, relationship warmth, and collaborative work.',
    detailHi: 'शुक्र का दौर संतुलित आय, रिश्तों में मधुरता और सहयोगी काम को बढ़ावा देता है।',
  },
  Saturn: {
    en: 'patient groundwork + lasting stability',
    hinglish: 'patient groundwork aur long-term stability',
    hi: 'धैर्यपूर्ण तैयारी और टिकाऊ स्थिरता',
    detailEn: 'Saturn periods reward methodical preparation, clean paperwork, and durable long-term habits.',
    detailHi: 'शनि का दौर अनुशासन, लिखित तैयारी और मजबूत नींव रखने वालों को स्थायी लाभ देता है।',
  },
  Rahu: {
    en: 'careful verification + fresh paths',
    hinglish: 'naye raaste + dhyan se verification',
    hi: 'नए अवसर और सावधानीपूर्वक जांच',
    detailEn: 'Rahu periods open unconventional paths and ambition, working best when every detail is verified in writing.',
    detailHi: 'राहु का दौर नए और अलग अवसर लाता है, जहाँ हर विवरण की शांत जांच जरूरी होती है।',
  },
  Ketu: {
    en: 'quiet simplification + deep focus',
    hinglish: 'simple focus aur clarity',
    hi: 'सरलता और गहन एकाग्रता',
    detailEn: 'Ketu periods help you cut noise, simplify commitments, and rely on proven mastery.',
    detailHi: 'केतु का दौर अनावश्यक बोझ घटाकर मुख्य काम पर गहरी एकाग्रता का साथ देता है।',
  },
};

const AREA_TRANSIT_BENEFIT: Record<PillarKey, {en: string; hi: string}> = {
  dharma: {en: 'supports visibility and steady career outreach', hi: 'करियर विस्तार और सही पहचान में सहायक'},
  artha: {en: 'supports disciplined savings and clean terms', hi: 'संतुलित बचत और स्पष्ट वित्तीय निर्णयों में सहायक'},
  kama: {en: 'supports warm honesty and family alignment', hi: 'रिश्तों में सहज संवाद और तालमेल में सहायक'},
  moksha: {en: 'supports calm perspective and lighter routines', hi: 'मानसिक शांति और स्पष्ट दृष्टिकोण में सहायक'},
  swasthya: {en: 'supports grounded energy and daily rhythm', hi: 'नियमित दिनचर्या और ऊर्जा संतुलन में सहायक'},
};

function fmtMonYear(iso: string | null | undefined): string {
  if (!iso || iso.length < 7) return 'upcoming shift';
  const [y, m] = iso.split('-');
  const idx = Number.parseInt(m, 10) - 1;
  return `${MONTHS_SHORT[idx] ?? m} ${y}`;
}

export interface ChartSupportBundle {
  stepAstroTimingLine: string;
  chartSupportChips: ChartSupportChipUi[];
  /** Compact one-line chart reason usable on Home cards, Brain Dump items, and room cards */
  astroReasonChip: string;
  dashaPlainLabel: string;
  transitPlainLabel: string;
}

export function buildChartSupportBundle(params: {
  chart: ChartResult | null | undefined;
  pillar: PillarKey;
  language: LanguageCode;
  /** Strictly future slot display, e.g. "Thu 9:30–11:00 AM" or "Thursday, 9:30–11:00 AM IST" */
  futureSlotDisplay?: string | null;
  /** Optional weekday short like "Thu" or "Thursday" */
  futureSlotWeekday?: string | null;
  /** Whether to include the 3rd Timing chip (default true when futureSlotDisplay exists) */
  includeTimingChip?: boolean;
}): ChartSupportBundle {
  const {chart, pillar, futureSlotDisplay, futureSlotWeekday} = params;
  const lang = normalizeLanguage(params.language);

  const md: PlanetKey = chart?.dasha?.currentMahadasha?.lord ?? 'Jupiter';
  const ad: PlanetKey = chart?.dasha?.currentAntardasha?.lord ?? 'Mercury';
  const adEnd = fmtMonYear(chart?.dasha?.currentAntardasha?.endDate);

  const adTheme = DASHA_SUPPORT_THEME[ad] ?? DASHA_SUPPORT_THEME.Jupiter;
  const mdTheme = DASHA_SUPPORT_THEME[md] ?? DASHA_SUPPORT_THEME.Jupiter;

  const dashaPairEn = `${md}–${ad}`;
  const dashaPairHinglish = `${PLANET_HINGLISH[md]}–${PLANET_HINGLISH[ad]}`;
  const dashaPairHi = `${PLANET_HI[md]}–${PLANET_HI[ad]}`;

  // Choose primary transit (Jupiter for expansion/relationships/learning, Saturn for structure/discipline when active)
  const transitList = chart?.transits?.planets ?? [];
  const jupTransit = transitList.find((t) => t.planet === 'Jupiter');
  const satTransit = transitList.find((t) => t.planet === 'Saturn');
  const primaryTransit = jupTransit ?? satTransit ?? transitList[0];
  const areaBenefit = AREA_TRANSIT_BENEFIT[pillar] ?? AREA_TRANSIT_BENEFIT.dharma;

  // Determine weekday hora / day lord from slot
  const slotStr = (futureSlotDisplay ?? '').trim();
  const wkKey = (() => {
    const raw = (futureSlotWeekday || slotStr).slice(0, 3);
    const norm = raw.charAt(0).toUpperCase() + raw.slice(1, 3).toLowerCase();
    return WEEKDAY_LORD[norm] ? norm : 'Thu';
  })();
  const wkInfo = WEEKDAY_LORD[wkKey] ?? WEEKDAY_LORD.Thu;

  // 1. Dasha chip (REQUIRED on every practical step — zero jargon like "antardasha" in English!)
  const dashaChip: ChartSupportChipUi =
    lang === 'hi'
      ? {
          kind: 'dasha',
          label: `${dashaPairHi} दशा · ${adEnd} तक · ${adTheme.hi}`,
          detail: `आप अभी ${dashaPairHi} दौर में हैं (${adEnd} तक)। ${adTheme.detailHi}`,
        }
      : lang === 'hinglish'
        ? {
            kind: 'dasha',
            label: `${dashaPairHinglish} dasha · ${adEnd} tak · ${adTheme.hinglish}`,
            detail: `Aap abhi ${dashaPairHinglish} period mein hain (${adEnd} tak), jo ${adTheme.hinglish} ko support karta hai.`,
          }
        : {
            kind: 'dasha',
            label: `${dashaPairEn} period till ${adEnd} · ${adTheme.en}`,
            detail: `Your active ${dashaPairEn} period runs until ${adEnd}. ${adTheme.detailEn}`,
          };

  // 2. Transit chip (from engine transit calculation)
  const transitPlanetName: PlanetKey = primaryTransit?.planet ?? 'Jupiter';
  const transitSign = primaryTransit?.currentSign ?? chart?.planets?.Jupiter?.sign ?? 'Gemini';
  const transitChip: ChartSupportChipUi =
    lang === 'hi'
      ? {
          kind: 'transit',
          label: `${PLANET_HI[transitPlanetName]} ${transitSign} में · ${areaBenefit.hi}`,
          detail: `वर्तमान में ${PLANET_HI[transitPlanetName]} का ${transitSign} गोचर ${areaBenefit.hi} है।`,
        }
      : lang === 'hinglish'
        ? {
            kind: 'transit',
            label: `${PLANET_HINGLISH[transitPlanetName]} in ${transitSign} · ${areaBenefit.en}`,
            detail: `${PLANET_HINGLISH[transitPlanetName]} abhi ${transitSign} mein transit kar raha hai, jo ${areaBenefit.en}.`,
          }
        : {
            kind: 'transit',
            label: `${transitPlanetName} in ${transitSign} · ${areaBenefit.en}`,
            detail: `${transitPlanetName} currently moving through ${transitSign} ${areaBenefit.en} alongside your ${mdTheme.en}.`,
          };

  // 3. Timing chip (when a future slot is present)
  const compactSlot = slotStr
    .replace(/\s*IST\b/i, '')
    .replace(/Monday/i, 'Mon')
    .replace(/Tuesday/i, 'Tue')
    .replace(/Wednesday/i, 'Wed')
    .replace(/Thursday/i, 'Thu')
    .replace(/Friday/i, 'Fri')
    .replace(/Saturday/i, 'Sat')
    .replace(/Sunday/i, 'Sun')
    .trim();

  const includeTiming = params.includeTimingChip !== false && Boolean(compactSlot);
  const timingChip: ChartSupportChipUi | null = includeTiming
    ? lang === 'hi'
      ? {
          kind: 'timing',
          label: `${compactSlot} · ${wkInfo.horaHi}`,
          detail: `${compactSlot} इस सप्ताह का सबसे साफ समय है (${wkInfo.horaHi}), जो ${wkInfo.themeHi} के लिए अनुकूल है।`,
        }
      : lang === 'hinglish'
        ? {
            kind: 'timing',
            label: `${compactSlot} · ${wkInfo.horaEn}`,
            detail: `${compactSlot} is hafte ka sabse saaf slot hai (${wkInfo.planet} ka din), jo ${wkInfo.themeEn} ko support karta hai.`,
          }
        : {
            kind: 'timing',
            label: `${compactSlot} · ${wkInfo.horaEn}`,
            detail: `${compactSlot} is your clearest upcoming slot this week (${wkInfo.planet}'s day), supporting ${wkInfo.themeEn}.`,
          }
    : null;

  const chartSupportChips: ChartSupportChipUi[] = timingChip
    ? [dashaChip, transitChip, timingChip]
    : [dashaChip, transitChip];

  // F2: First small astro-timing line above the action (strictly grounded in engine facts)
  const stepAstroTimingLine =
    lang === 'hi'
      ? compactSlot
        ? `${compactSlot} इस सप्ताह आपका सबसे अनुकूल समय है — ${PLANET_HI[wkInfo.planet]} का दिन और आपका ${dashaPairHi} दौर (${adEnd} तक) ${wkInfo.themeHi} का साथ देता है।`
        : `आपका ${dashaPairHi} दौर (${adEnd} तक) और ${transitSign} में ${PLANET_HI[transitPlanetName]} का गोचर ${areaBenefit.hi} है।`
      : lang === 'hinglish'
        ? compactSlot
          ? `${compactSlot} is hafte aapka strongest slot hai — ${wkInfo.planet} ka din aur aapki ${dashaPairHinglish} dasha (${adEnd} tak) ${wkInfo.themeEn} ko support karti hai.`
          : `Aapki ${dashaPairHinglish} dasha (${adEnd} tak) aur ${transitSign} mein ${PLANET_HINGLISH[transitPlanetName]} ${areaBenefit.en}.`
        : compactSlot
          ? `${compactSlot} is your strongest slot this week — ${wkInfo.planet}'s day during your ${dashaPairEn} period (until ${adEnd}), which favours ${wkInfo.themeEn}.`
          : `Your ${dashaPairEn} period (until ${adEnd}) with ${transitPlanetName} in ${transitSign} ${areaBenefit.en}.`;

  const astroReasonChip =
    lang === 'hi'
      ? `${dashaPairHi} दौर · ${PLANET_HI[transitPlanetName]} ${transitSign} में`
      : lang === 'hinglish'
        ? `${dashaPairHinglish} dasha · ${PLANET_HINGLISH[transitPlanetName]} in ${transitSign}`
        : `${dashaPairEn} period · ${transitPlanetName} in ${transitSign}`;

  return {
    stepAstroTimingLine,
    chartSupportChips,
    astroReasonChip,
    dashaPlainLabel: dashaChip.label,
    transitPlainLabel: transitChip.label,
  };
}

/**
 * Validator for Part B F2 + F4:
 * - Every practical step MUST include a grounded astro-timing line tied to engine facts.
 * - Every practical step MUST include at least the Dasha chip in chartSupportChips.
 * - Zero system jargon (never "antardasha" / "mahadasha" / "KP" / "sub-lord") in English answers.
 */
export function validatePracticalStepAstroLayer(params: {
  practicalStep: string | null | undefined;
  stepAstroTimingLine: string | null | undefined;
  chartSupportChips: ChartSupportChipUi[] | null | undefined;
  language: LanguageCode;
}): {valid: boolean; reason: string | null} {
  const step = (params.practicalStep ?? '').trim();
  if (!step) return {valid: true, reason: null};

  const astroLine = (params.stepAstroTimingLine ?? '').trim();
  if (!astroLine || astroLine.length < 15) {
    return {valid: false, reason: 'practical step is missing an astro-timing line tied to engine facts'};
  }

  const chips = params.chartSupportChips ?? [];
  const hasDashaChip = chips.some((c) => c.kind === 'dasha' && c.label.trim().length > 5);
  if (!hasDashaChip) {
    return {valid: false, reason: 'practical step is missing the required Dasha chart-support chip'};
  }

  const lang = normalizeLanguage(params.language);
  if (lang === 'en') {
    const combined = [astroLine, ...chips.map((c) => `${c.label} ${c.detail}`)].join(' ');
    const jargon = findSystemJargon(combined);
    if (jargon) {
      return {valid: false, reason: `chart support strip ${jargon}`};
    }
  }

  return {valid: true, reason: null};
}
