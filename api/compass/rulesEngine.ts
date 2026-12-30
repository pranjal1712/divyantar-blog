import {DateTime} from 'luxon';
import type {ChartResult} from '../../src/types/chart.ts';
import type {
  ConfidenceLevel,
  DishaWindowActionTask,
  PillarKey,
  PersonalContextRecord,
  SeasonPillarWindow,
  SeasonWindowStrength,
  SixMonthHorizonWindow,
  SupportShelfCard,
  TodayWindowSummary,
} from '../../src/types/compass.ts';
import type {ContentBundle, PillarContentRow, SupportShelfRow} from '../../src/types/content.ts';
import type {LanguageCode} from '../../src/types/divtara.ts';
import {getActivePillars, getActiveSupportShelfRows} from '../content/store.ts';
import {formatIstDateLabel} from '../daily/ist.ts';
import {
  PILLAR_KEYS,
  getPillarLocalizedName,
  getPillarLocalizedSubtitle,
} from './pillars.ts';
import {getWindows} from '../timing/getWindows.ts';

export const BASIS_LINE_BY_LANG: Record<LanguageCode, string> = {
  en: "Based on: your running period (dasha) + this week's transit + your ratings/check-ins",
  hinglish: "Based on: aapka running period (dasha) + is hafte ka transit + aapke ratings/check-ins",
  hi: 'आधार: आपकी वर्तमान दशा + इस सप्ताह का गोचर + आपके अपने चेक-इन और रेटिंग',
};

const WINDOW_TIME_OF_DAY: Record<PillarKey, string> = {
  dharma: 'mornings',
  artha: 'late mornings',
  kama: 'evenings',
  moksha: 'early mornings',
  swasthya: 'mornings & wind-down',
};

const PILLAR_START_OFFSET_DAYS: Record<PillarKey, number> = {
  dharma: 2,
  artha: 4,
  kama: 6,
  moksha: 1,
  swasthya: 0,
};

function computeConcreteWindowRange(
  pillar: PillarKey,
  strength: SeasonWindowStrength,
  now: Date = new Date()
): {rangeLabel: string; endDateShort: string; nextMonthShort: string; windowId: string} {
  const istNow = DateTime.fromJSDate(now, {zone: 'utc'}).setZone('Asia/Kolkata');
  const base = istNow.isValid ? istNow : DateTime.now().setZone('Asia/Kolkata');
  const startOffset =
    strength === 'supportive'
      ? PILLAR_START_OFFSET_DAYS[pillar]
      : strength === 'steady'
        ? PILLAR_START_OFFSET_DAYS[pillar] + 5
        : PILLAR_START_OFFSET_DAYS[pillar] + 10;
  const durationDays = strength === 'supportive' ? 15 : strength === 'steady' ? 12 : 10;
  const startDt = base.plus({days: startOffset});
  const endDt = startDt.plus({days: durationDays});
  const nextMonthShort = endDt.plus({months: 1}).toFormat('MMM');

  const sameMonth = startDt.month === endDt.month;
  const datePart = sameMonth
    ? `${startDt.day}–${endDt.day} ${endDt.toFormat('MMM')}`
    : `${startDt.day} ${startDt.toFormat('MMM')}–${endDt.day} ${endDt.toFormat('MMM')}`;
  const prefix = strength === 'lower-energy' ? 'Prep window' : 'Best window';
  const rangeLabel = `${prefix}: ${datePart}, ${WINDOW_TIME_OF_DAY[pillar]}`;
  const endDateShort = `${endDt.day} ${endDt.toFormat('MMM')}`;
  const windowId = `win_${pillar}_${startDt.toFormat('yyyyLLdd')}_${endDt.toFormat('yyyyLLdd')}`;
  return {rangeLabel, endDateShort, nextMonthShort, windowId};
}

function buildConcreteIfThenAction(
  pillar: PillarKey,
  strength: SeasonWindowStrength,
  endDateShort: string,
  nextMonthShort: string,
  lang: LanguageCode
): string {
  if (lang === 'hi') {
    const map: Record<PillarKey, string> = {
      dharma:
        strength === 'lower-energy'
          ? `यदि ${endDateShort} से पहले कोई नया प्रस्ताव आए, तो लिखित विवरण मांगकर ${nextMonthShort} तक समीक्षा करें; जल्दबाज़ी में हामी न भरें।`
          : `यदि ${endDateShort} से पहले भूमिका या प्रस्ताव पर बात हो, तो लिखित शर्तों पर संवाद करें; उसके बाद ${nextMonthShort} की प्रतीक्षा करें।`,
      artha:
        strength === 'lower-energy'
          ? `यदि ${endDateShort} से पहले बड़ा खर्च या निवेश सामने आए, तो ${nextMonthShort} तक रोकें और पहले 3 महीने का सुरक्षित फंड जांचें।`
          : `यदि ${endDateShort} से पहले बचत या बजट तय करना है, तो निश्चित राशि लॉक करें; बड़े जोखिम ${nextMonthShort} तक टालें।`,
      kama:
        strength === 'lower-energy'
          ? `यदि ${endDateShort} से पहले तनावपूर्ण चर्चा उठे, तो सुनने पर ध्यान दें और अंतिम निर्णय ${nextMonthShort} के लिए रखें।`
          : `यदि ${endDateShort} से पहले ज़रूरी बातचीत करनी है, तो शांत समय चुनें; उलझे विषयों को ${nextMonthShort} तक चरणों में सुलझाएं।`,
      moksha:
        `यदि ${endDateShort} तक मन भारी लगे, तो एक ही प्राथमिकता चुनें और रोज़ 10 मिनट शांत श्वास लें; नया बोझ ${nextMonthShort} तक न बढ़ाएं।`,
      swasthya:
        `यदि ${endDateShort} तक ऊर्जा 3 से कम रहे, तो रात की नींद 30 मिनट पहले करें और भारी निर्णय ${nextMonthShort} तक हल्के रखें।`,
    };
    return map[pillar];
  }

  if (lang === 'hinglish') {
    const map: Record<PillarKey, string> = {
      dharma:
        strength === 'lower-energy'
          ? `Agar ${endDateShort} se pehle offer ya role shift aaye, toh written terms verify karein aur final call ${nextMonthShort} tak hold karein.`
          : `Agar ${endDateShort} se pehle offer ya role talk aaye, toh negotiate karein; uske baad ${nextMonthShort} tak wait karein.`,
      artha:
        strength === 'lower-energy'
          ? `Agar ${endDateShort} se pehle koi bada spend ya risk aaye, toh ${nextMonthShort} tak pause karein aur fixed numbers lock karein.`
          : `Agar ${endDateShort} se pehle salary/fee ya budget negotiate karna ho, toh written figure propose karein; warna ${nextMonthShort} mein revisit karein.`,
      kama:
        strength === 'lower-energy'
          ? `Agar ${endDateShort} se pehle tension badhe, toh verdict mat dein — ek boundary set karein aur bada decision ${nextMonthShort} par rakhein.`
          : `Agar ${endDateShort} se pehle important conversation pending hai, toh calm evening block karein; warna ${nextMonthShort} ke window ka wait karein.`,
      moksha:
        `Agar ${endDateShort} tak mental load high lage, toh 2 non-essential tasks drop karein aur daily 10-min pause rakhein; naye commitments ${nextMonthShort} tak hold karein.`,
      swasthya:
        `Agar ${endDateShort} tak energy 3/5 se niche rahe, toh sleep time 30 min shift karein aur heavy deadlines ${nextMonthShort} tak stagger karein.`,
    };
    return map[pillar];
  }

  const map: Record<PillarKey, string> = {
    dharma:
      strength === 'lower-energy'
        ? `If an offer or role change arrives before ${endDateShort}, request written scope and review numbers; hold final sign-off until ${nextMonthShort}.`
        : `If the offer or role talk comes before ${endDateShort}, negotiate written terms; after, wait till ${nextMonthShort}.`,
    artha:
      strength === 'lower-energy'
        ? `If a major purchase or risk comes up before ${endDateShort}, pause until ${nextMonthShort} and lock your 3-month cash buffer first.`
        : `If a rate, raise, or budget decision lands before ${endDateShort}, lock written numbers now; after, revisit in ${nextMonthShort}.`,
    kama:
      strength === 'lower-energy'
        ? `If friction rises before ${endDateShort}, listen and set one clear boundary rather than forcing closure; revisit major calls in ${nextMonthShort}.`
        : `If a key relationship talk is ready before ${endDateShort}, schedule one calm evening; after, give it space until ${nextMonthShort}.`,
    moksha:
      `If your head feels crowded before ${endDateShort}, cut commitments to one anchor and protect 10 quiet minutes daily; postpone extra obligations to ${nextMonthShort}.`,
    swasthya:
      `If your weekly energy stays at 2/5 or below before ${endDateShort}, bring bedtime 30 minutes earlier and defer non-urgent sprints to ${nextMonthShort}.`,
  };
  return map[pillar];
}

function buildWindowActionTitle(
  pillar: PillarKey,
  strength: SeasonWindowStrength,
  endDateShort: string
): string {
  const map: Record<PillarKey, string> = {
    dharma:
      strength === 'lower-energy'
        ? `Write down 3 concrete proof points of your work before ${endDateShort}`
        : `Send one direct message or written term check before ${endDateShort}`,
    artha:
      strength === 'lower-energy'
        ? `Audit top 5 fixed monthly expenses before ${endDateShort}`
        : `Confirm one savings transfer or fee/budget number before ${endDateShort}`,
    kama:
      strength === 'lower-energy'
        ? `Hold one calm, 20-minute phone-free check-in before ${endDateShort}`
        : `Share one clear expectation kindly in writing or person before ${endDateShort}`,
    moksha: `Protect three 10-minute quiet reflection blocks before ${endDateShort}`,
    swasthya: `Keep a consistent lights-out time for 4 nights before ${endDateShort}`,
  };
  return map[pillar];
}

function resolveConfidence(params: {
  signalCount: number;
  absScore: number;
  timeExact: boolean;
  hasChart: boolean;
}): ConfidenceLevel {
  if (!params.hasChart) return 'Low';
  if (params.timeExact && params.absScore >= 2 && params.signalCount >= 3) return 'High';
  if (params.absScore >= 1 && params.signalCount >= 2) return 'Medium';
  return 'Low';
}

const STRENGTH_LABELS: Record<LanguageCode, Record<SeasonWindowStrength, string>> = {
  en: {
    supportive: 'Supportive window',
    steady: 'Steady window',
    'lower-energy': 'Lower-energy window',
  },
  hinglish: {
    supportive: 'Supportive window',
    steady: 'Steady window',
    'lower-energy': 'Lower-energy window',
  },
  hi: {
    supportive: 'अनुकूल समय',
    steady: 'स्थिर समय',
    'lower-energy': 'धीमी ऊर्जा का समय',
  },
};

const PILLAR_HOUSES: Record<PillarKey, number[]> = {
  dharma: [1, 9, 10],
  artha: [2, 6, 11],
  kama: [3, 4, 5, 7],
  moksha: [8, 12, 9],
  swasthya: [1, 6, 8],
};

const PILLAR_BENEFIC_LORDS: Record<PillarKey, string[]> = {
  dharma: ['Jupiter', 'Sun', 'Mercury'],
  artha: ['Jupiter', 'Venus', 'Mercury'],
  kama: ['Venus', 'Moon', 'Jupiter'],
  moksha: ['Jupiter', 'Ketu', 'Moon'],
  swasthya: ['Sun', 'Moon', 'Jupiter'],
};

const PILLAR_PACING_LORDS: Record<PillarKey, string[]> = {
  dharma: ['Saturn', 'Rahu'],
  artha: ['Saturn', 'Ketu'],
  kama: ['Saturn', 'Rahu', 'Ketu'],
  moksha: ['Saturn', 'Mars'],
  swasthya: ['Saturn', 'Rahu', 'Mars'],
};

function localizedText(
  row: {
    title_en?: string;
    title_hinglish?: string;
    title_hi?: string;
    description_en?: string;
    description_hinglish?: string;
    description_hi?: string;
  },
  field: 'title' | 'description',
  lang: LanguageCode
): string {
  const key = `${field}_${lang}` as keyof typeof row;
  const fallbackKey = `${field}_en` as keyof typeof row;
  const val = row[key] ?? row[fallbackKey];
  return typeof val === 'string' ? val : '';
}

function getGuidanceCopy(
  pillar: PillarKey,
  strength: SeasonWindowStrength,
  lang: LanguageCode
): {headline: string; guidance: string} {
  if (lang === 'hi') {
    if (strength === 'supportive') {
      const map: Record<PillarKey, {headline: string; guidance: string}> = {
        dharma: {
          headline: 'कार्य और दिशा के लिए स्पष्ट प्रगति का समय',
          guidance: 'अच्छी बातचीत, कौशल विस्तार और लिखित प्रतिबद्धताओं को आगे बढ़ाने के लिए अनुकूल 90-दिन।',
        },
        artha: {
          headline: 'आर्थिक स्थिरता और योजना के लिए सहायक समय',
          guidance: 'बजट, बचत और दीर्घकालिक लक्ष्यों पर शांत निर्णय लेने का अच्छा अवसर है।',
        },
        kama: {
          headline: 'रिश्तों में गरमाहट और ईमानदार संवाद का समय',
          guidance: 'परिवार और साथी के साथ खुलकर बात करने तथा भरोसा गहरा करने के लिए अच्छा समय।',
        },
        moksha: {
          headline: 'मन की स्पष्टता और साधना के लिए शांत समय',
          guidance: 'दैनिक ध्यान, लेखन और पुराने तनाव को छोड़ने के लिए बहुत उपयुक्त दौर।',
        },
        swasthya: {
          headline: 'ऊर्जा और नियमित दिनचर्या बनाने का अनुकूल समय',
          guidance: 'नींद, भोजन और हल्के व्यायाम की नई लय शुरू करना अभी आसान रहेगा।',
        },
      };
      return map[pillar];
    }
    if (strength === 'lower-energy') {
      const map: Record<PillarKey, {headline: string; guidance: string}> = {
        dharma: {
          headline: 'धीमी ऊर्जा का दौर — जल्दबाज़ी नहीं, तैयारी करें',
          guidance: 'बड़े बदलाव से पहले तथ्य जांचें, एक मुख्य कार्य पर ध्यान दें और अपनी ऊर्जा बचाएं।',
        },
        artha: {
          headline: 'धीमी ऊर्जा का दौर — सुरक्षा और बचत को प्राथमिकता दें',
          guidance: 'अनावश्यक जोखिम टालें, निश्चित खर्चों का हिसाब रखें और नकद सुरक्षा मजबूत करें।',
        },
        kama: {
          headline: 'धीमी ऊर्जा का दौर — कोमल संवाद और धैर्य रखें',
          guidance: 'कठिन फैसले टालकर सुनने, स्पष्ट सीमाएं रखने और तनाव कम करने पर ध्यान दें।',
        },
        moksha: {
          headline: 'धीमी ऊर्जा का दौर — भीतर रुककर विश्राम लें',
          guidance: 'एक साथ सब हल न करें; प्रतिदिन 10 मिनट शांत श्वास और एक छोटे कदम से शुरुआत करें।',
        },
        swasthya: {
          headline: 'धीमी ऊर्जा का दौर — नींद और विश्राम को सबसे ऊपर रखें',
          guidance: 'शरीर की थकान को संकेत मानें; हल्की दिनचर्या और पर्याप्त विश्राम हर निर्णय को बेहतर करेगा।',
        },
      };
      return map[pillar];
    }
    const steadyMap: Record<PillarKey, {headline: string; guidance: string}> = {
      dharma: {
        headline: 'निरंतर अभ्यास और ठोस नींव का स्थिर समय',
        guidance: 'नियमित काम, स्पष्ट संवाद और धीरे-धीरे विश्वसनीयता बढ़ाने का समय।',
      },
      artha: {
        headline: 'संतुलित आर्थिक प्रबंधन का स्थिर दौर',
        guidance: 'साप्ताहिक समीक्षा और छोटी बचत की आदतें अगले 90 दिनों में मजबूत आधार देंगी।',
      },
      kama: {
        headline: 'रिश्तों में संतुलन और भरोसे का स्थिर समय',
        guidance: 'नियमित समय देना और छोटी बातों में ईमानदारी संबंधों को मजबूत रखेगी।',
      },
      moksha: {
        headline: 'शांत दिनचर्या और स्थिर चिंतन का समय',
        guidance: 'हर सप्ताह थोड़ी देर स्वयं के साथ बैठकर प्राथमिकताएं स्पष्ट रखें।',
      },
      swasthya: {
        headline: 'संतुलित ऊर्जा और नियमित देखभाल का समय',
        guidance: 'नियमित नींद और रोज़ाना 20 मिनट की चहलकदमी गति बनाए रखेगी।',
      },
    };
    return steadyMap[pillar];
  }

  if (lang === 'hinglish') {
    if (strength === 'supportive') {
      const map: Record<PillarKey, {headline: string; guidance: string}> = {
        dharma: {
          headline: 'Kaam aur direction ke liye supportive 90-day window',
          guidance: 'Direct conversations, visible ownership aur written role clarity aage badhane ka accha samay.',
        },
        artha: {
          headline: 'Money planning aur steady growth ke liye supportive phase',
          guidance: 'Fixed numbers review karne, savings buffer lock karne aur clean terms set karne ka accha stretch.',
        },
        kama: {
          headline: 'Relationships aur warmth ke liye open, supportive stretch',
          guidance: 'Partner ya family ke saath honest, unhurried baat karke alignment badhane ka sahi waqt.',
        },
        moksha: {
          headline: 'Inner clarity aur daily practice ke liye calm stretch',
          guidance: 'Overthinking kam karke roz 10 min quiet practice aur clear priorities set karna aasan rahega.',
        },
        swasthya: {
          headline: 'Energy aur sleep rhythm build karne ka supportive phase',
          guidance: 'Nayi sleep aur walking routine start karne par body jaldi positive response degi.',
        },
      };
      return map[pillar];
    }
    if (strength === 'lower-energy') {
      const map: Record<PillarKey, {headline: string; guidance: string}> = {
        dharma: {
          headline: 'Lower-energy window — preparation aur proof par focus karein',
          guidance: 'Is stretch mein jaldi leap ke bajay written facts check karein aur ek bottleneck shaanti se clear karein.',
        },
        artha: {
          headline: 'Lower-energy window — cash buffer aur steady hygiene pehle',
          guidance: 'Bade financial risks pause par rakhein; monthly fixed math aur liquid reserves par control banayein.',
        },
        kama: {
          headline: 'Lower-energy window — gentle pace aur kind boundaries',
          guidance: 'Heavy debates ke bajay calm listening aur chhoti, predictable warmth se tension halka karein.',
        },
        moksha: {
          headline: 'Lower-energy window — bojh kam karein aur ek anchor chunein',
          guidance: 'Sab kuch ek saath solve karne ka pressure chhodein; roz 7-10 min breath aur rest se clarity wapas aayegi.',
        },
        swasthya: {
          headline: 'Lower-energy window — neend aur recovery sabse upar rakhein',
          guidance: 'Thakan ko signal samjhein: pehle sleep aur midday breaks protect karein, phir bade faisle lein.',
        },
      };
      return map[pillar];
    }
    const steadyMap: Record<PillarKey, {headline: string; guidance: string}> = {
      dharma: {
        headline: 'Steady window — consistent craft aur reliable follow-through',
        guidance: 'Roz ke steady deliverables aur clear written updates agle 90 din mein solid trust banayenge.',
      },
      artha: {
        headline: 'Steady window — simple weekly money discipline',
        guidance: 'Chhoti weekly review habits aur steady saving pace bina stress ke stability badhayenge.',
      },
      kama: {
        headline: 'Steady window — small predictable warmth works best',
        guidance: 'Bade gestures se zyada roz ki chhoti honesty aur phone-free time rishton ko strong rakhega.',
      },
      moksha: {
        headline: 'Steady window — quiet weekly reflection keeps you centred',
        guidance: 'Hafte mein ek baar apni priorities paper par review karke noise se door rahein.',
      },
      swasthya: {
        headline: 'Steady window — regular sleep aur daily movement maintain karein',
        guidance: 'Jo routine already kaam kar rahi hai use protect karein; extreme changes ki zaroorat nahi.',
      },
    };
    return steadyMap[pillar];
  }

  // English — calm, premium, zero fear
  if (strength === 'supportive') {
    const map: Record<PillarKey, {headline: string; guidance: string}> = {
      dharma: {
        headline: 'Supportive 90-day window for career clarity and forward steps',
        guidance: 'A constructive stretch to have direct work conversations, lock written terms, and step into clearer ownership.',
      },
      artha: {
        headline: 'Supportive window for structured money moves and buffers',
        guidance: 'Favours reviewing real numbers, tightening savings buffers, and making grounded long-term commitments.',
      },
      kama: {
        headline: 'Supportive window for honest warmth and closer alignment',
        guidance: 'An open stretch for unhurried conversations with your partner or family and repairing small misunderstandings.',
      },
      moksha: {
        headline: 'Supportive window for mental quiet and steady practice',
        guidance: 'Ideal for simplifying commitments, protecting a daily grounding practice, and letting old loops settle.',
      },
      swasthya: {
        headline: 'Supportive window to build durable sleep and energy habits',
        guidance: 'Your routine responds well to small, consistent upgrades in sleep timing, walks, and stress recovery.',
      },
    };
    return map[pillar];
  }
  if (strength === 'lower-energy') {
    const map: Record<PillarKey, {headline: string; guidance: string}> = {
      dharma: {
        headline: 'Lower-energy window — use it for preparation and proof',
        guidance: 'Not a block, just a slower pacing stretch. Gather written facts, sharpen one core skill, and avoid rushed exits.',
      },
      artha: {
        headline: 'Lower-energy window — protect buffers before stretching',
        guidance: 'Use this quieter stretch to audit fixed outgoings, hold a clean cash reserve, and postpone speculative risks.',
      },
      kama: {
        headline: 'Lower-energy window — favour gentleness over big verdicts',
        guidance: 'Keep conversations calm and smaller in scope. Listening and clear, kind boundaries work better than forcing closure.',
      },
      moksha: {
        headline: 'Lower-energy window — lighten the load and anchor daily calm',
        guidance: 'Step back from trying to fix five areas at once. One quiet daily ritual and smaller weekly goals restore momentum.',
      },
      swasthya: {
        headline: 'Lower-energy window — treat rest and sleep as the first priority',
        guidance: 'Your foundation is asking for pacing. Protect sleep hours and recovery breaks first so every other decision stays clear.',
      },
    };
    return map[pillar];
  }

  const steadyMap: Record<PillarKey, {headline: string; guidance: string}> = {
    dharma: {
      headline: 'Steady window — consistent craft builds quiet leverage',
      guidance: 'Maintain reliable execution, document your wins, and prepare calmly for your next decision checkpoint.',
    },
    artha: {
      headline: 'Steady window — simple weekly financial hygiene pays off',
      guidance: 'Keep cash flow predictable with a brief weekly review and steady, unhurried saving.',
    },
    kama: {
      headline: 'Steady window — small, reliable warmth matters most',
      guidance: 'Consistency beats grand gestures right now. Keep check-ins honest and protect unhurried time together.',
    },
    moksha: {
      headline: 'Steady window — protect a quiet weekly reflection habit',
      guidance: 'Stay grounded through a brief weekly pause so external noise does not crowd out your own priorities.',
    },
    swasthya: {
      headline: 'Steady window — keep your baseline routine protected',
      guidance: 'Hold onto regular sleep and light daily movement rather than overhauling everything at once.',
    },
  };
  return steadyMap[pillar];
}

/**
 * Layer 3: Auditable Rules Engine.
 * Evaluates all 5 Life Compass pillars deterministically from:
 *  - Layer 1 deterministic astrology (current period, sub-period, Jupiter/Saturn transits, Sade Sati)
 *  - Layer 2 user personalContext (pillar ratings 1–5, recent weekly check-in energy/sleep/stress)
 * Every decision outputs an explicit `ruleId`, `reason`, and `citedSignals`.
 */
export function evaluatePillarWindows(params: {
  chart: ChartResult | null;
  personalContext: PersonalContextRecord | null;
  bundle: ContentBundle;
  language?: LanguageCode;
  now?: Date;
  completedWindowActionIds?: string[];
}): SeasonPillarWindow[] {
  const {chart, personalContext, bundle} = params;
  const lang = params.language ?? personalContext?.preferredLanguage ?? 'en';
  const now = params.now ?? new Date();
  const completedSet = new Set(params.completedWindowActionIds ?? []);
  const pillarRows: PillarContentRow[] = getActivePillars(bundle);

  const currentMd = chart?.dasha.currentMahadasha.lord ?? null;
  const currentAd = chart?.dasha.currentAntardasha.lord ?? null;
  const jupiterTransit = chart?.transits.planets.find((p) => p.planet === 'Jupiter') ?? null;
  const saturnTransit = chart?.transits.planets.find((p) => p.planet === 'Saturn') ?? null;
  const sadeSatiActive = Boolean(chart?.transits.sadeSati.active);
  const timeExact = chart?.input.timeConfidence === 'exact';

  const avgEnergy = personalContext?.recentMoodTrend?.averageEnergy ?? null;
  const avgSleep = personalContext?.recentMoodTrend?.averageSleep ?? null;
  const avgStress = personalContext?.recentMoodTrend?.averageStress ?? null;
  const basisLine = BASIS_LINE_BY_LANG[lang] ?? BASIS_LINE_BY_LANG.en;

  return PILLAR_KEYS.map((pillar) => {
    const def = pillarRows.find((p) => p.key === pillar);
    const userRating = personalContext?.pillarRatings?.[pillar] ?? 3;
    const targetHouses = PILLAR_HOUSES[pillar];
    const citedSignals: string[] = [];
    const deterministicFactors: string[] = [];
    const reasonParts: string[] = [];

    let score = 0;
    let ruleId = `RULE_${pillar.toUpperCase()}_BASELINE_STEADY`;

    // Signal 1: Current sub-period / main period planetary alignment
    if (currentAd && PILLAR_BENEFIC_LORDS[pillar].includes(currentAd)) {
      score += 1;
      ruleId = `RULE_${pillar.toUpperCase()}_SUBPERIOD_SUPPORT`;
      reasonParts.push(`Active ${currentAd} sub-period supports ${pillar} themes.`);
      citedSignals.push(`Current sub-period: ${currentAd}`);
      deterministicFactors.push(
        `Running period (dasha): ${currentMd ?? 'Active'} main / ${currentAd} sub-period supports ${pillar} (+1)`
      );
    } else if (currentAd && PILLAR_PACING_LORDS[pillar].includes(currentAd)) {
      score -= 1;
      ruleId = `RULE_${pillar.toUpperCase()}_SUBPERIOD_PACING`;
      reasonParts.push(`Active ${currentAd} sub-period favours patience and structure in ${pillar}.`);
      citedSignals.push(`Current sub-period: ${currentAd}`);
      deterministicFactors.push(
        `Running period (dasha): ${currentMd ?? 'Active'} main / ${currentAd} sub-period favours pacing (-1)`
      );
    } else if (currentMd) {
      citedSignals.push(`Current main period: ${currentMd}`);
      deterministicFactors.push(
        `Running period (dasha): ${currentMd} main / ${currentAd ?? 'current'} sub-period (neutral)`
      );
    }

    // Signal 2: Jupiter & Saturn transit houses (only weight house placement when time is exact)
    if (jupiterTransit && timeExact && targetHouses.includes(jupiterTransit.currentNatalHouse)) {
      score += 1;
      ruleId = `RULE_${pillar.toUpperCase()}_JUPITER_HOUSE_${jupiterTransit.currentNatalHouse}`;
      reasonParts.push(
        `Jupiter transits House ${jupiterTransit.currentNatalHouse}, opening constructive support.`
      );
      citedSignals.push(`Jupiter in ${jupiterTransit.currentSign} (House ${jupiterTransit.currentNatalHouse})`);
      deterministicFactors.push(
        `This week's transit: Jupiter in ${jupiterTransit.currentSign} (House ${jupiterTransit.currentNatalHouse}, +1)`
      );
    } else if (jupiterTransit) {
      deterministicFactors.push(
        `This week's transit: Jupiter in ${jupiterTransit.currentSign}`
      );
    }
    if (saturnTransit && timeExact && targetHouses.includes(saturnTransit.currentNatalHouse)) {
      score -= 1;
      if (score <= -1) {
        ruleId = `RULE_${pillar.toUpperCase()}_SATURN_DISCIPLINE`;
      }
      reasonParts.push(
        `Saturn transits House ${saturnTransit.currentNatalHouse}, rewarding deliberate pacing over rushing.`
      );
      citedSignals.push(`Saturn in ${saturnTransit.currentSign} (House ${saturnTransit.currentNatalHouse})`);
      deterministicFactors.push(
        `This week's transit: Saturn in ${saturnTransit.currentSign} (House ${saturnTransit.currentNatalHouse}, -1 pacing)`
      );
    } else if (saturnTransit) {
      deterministicFactors.push(
        `This week's transit: Saturn in ${saturnTransit.currentSign}`
      );
    }

    // Signal 3: Sade Sati pacing modifier on Moksha & Swasthya (calmly framed, zero fear)
    if (sadeSatiActive && (pillar === 'moksha' || pillar === 'swasthya')) {
      score -= 1;
      ruleId = `RULE_${pillar.toUpperCase()}_SATURN_MOON_PACING`;
      reasonParts.push('Saturn’s longer cycle near your Moon asks for steady recovery and lighter loads.');
      citedSignals.push('Saturn-Moon pacing cycle active');
      deterministicFactors.push('Saturn-Moon longer pacing cycle active (-1 pacing)');
    }

    // Signal 4: User self-rating & weekly energy check-in signals (real life comes first)
    citedSignals.push(`Your ${getPillarLocalizedName(pillar, 'en')} rating: ${userRating}/5`);
    deterministicFactors.push(
      `Your ${getPillarLocalizedName(pillar, 'en')} self-rating: ${userRating}/5`
    );
    if (userRating <= 2) {
      score -= 1;
      reasonParts.push(`You rated this area ${userRating}/5, so guidance prioritises calming immediate pressure first.`);
      if (ruleId.includes('BASELINE')) {
        ruleId = `RULE_${pillar.toUpperCase()}_USER_UNSETTLED_CARE`;
      }
    } else if (userRating >= 4) {
      score += 1;
      reasonParts.push(`You rated this area ${userRating}/5, giving you a steady base to build on.`);
    }

    if (avgEnergy !== null) {
      deterministicFactors.push(`Recent weekly energy check-in: ${avgEnergy}/5`);
    }

    if (pillar === 'swasthya') {
      if (
        (avgEnergy !== null && avgEnergy <= 2.5) ||
        (avgSleep !== null && avgSleep <= 2.5) ||
        (avgStress !== null && avgStress >= 4)
      ) {
        score = Math.min(score, -1);
        ruleId = 'RULE_SWASTHYA_CHECKIN_RECOVERY_FIRST';
        reasonParts.push('Recent weekly check-in shows lower energy — recovery comes first.');
        citedSignals.push(`Weekly energy check-in: ${avgEnergy ?? '—'}/5`);
      }
    }

    const unifiedWindow = getWindows({
      uid: personalContext?.uid,
      area: pillar,
      chart,
      personalContext,
      now,
      language: lang,
    })[0];

    const strength: SeasonWindowStrength = unifiedWindow.strength;

    if (reasonParts.length === 0) {
      reasonParts.push(
        `Balanced planetary timing paired with your ${userRating}/5 rating places this pillar in a ${strength} window.`
      );
    }

    const copy = getGuidanceCopy(pillar, strength, lang);
    const {rangeLabel, endDateShort, nextMonthShort, windowId, confidence} = unifiedWindow;
    const ifThenAction = buildConcreteIfThenAction(
      pillar,
      strength,
      endDateShort,
      nextMonthShort,
      lang
    );
    const windowActionTask: DishaWindowActionTask = {
      id: windowId,
      pillar,
      title: buildWindowActionTitle(pillar, strength, endDateShort),
      windowDateRange: rangeLabel,
      points: 15,
      completed: completedSet.has(windowId),
      completedAt: null,
    };

    return {
      windowId,
      pillar,
      pillarName: getPillarLocalizedName(pillar, lang, pillarRows),
      subtitle: getPillarLocalizedSubtitle(pillar, lang, pillarRows),
      color: def?.color ?? '#151D45',
      strength,
      strengthLabel: STRENGTH_LABELS[lang][strength],
      userRating,
      headline: copy.headline,
      guidance: copy.guidance,
      basisLine,
      windowDateRange: rangeLabel,
      confidence,
      deterministicFactors,
      ifThenAction,
      windowActionTask,
      ruleId,
      reason: reasonParts.join(' '),
      citedSignals,
    };
  });
}

/**
 * Layer 3: One calm "Today's window" line + one small action for Home.
 * Intentionally NOT a panchang/muhurat utility — just one grounded focus-aligned line.
 */
export function evaluateTodayWindow(params: {
  chart: ChartResult | null;
  personalContext: PersonalContextRecord;
  pillarWindows: SeasonPillarWindow[];
  dateIst: string;
  language?: LanguageCode;
  pillarOverride?: PillarKey;
}): TodayWindowSummary {
  const {chart, personalContext, pillarWindows, dateIst} = params;
  const lang = params.language ?? personalContext.preferredLanguage ?? 'en';
  const focus = params.pillarOverride ?? personalContext.primaryFocus;
  const focusWindow = pillarWindows.find((w) => w.pillar === focus) ?? pillarWindows[0];
  const cautiousMoon = Boolean(chart?.daily.chandrashtama);
  const supportiveTara = chart?.daily.taraBala.quality === 'supportive';
  const lowEnergyCheckIn =
    (personalContext.recentMoodTrend.averageEnergy ?? 3) <= 2.5 ||
    (personalContext.recentMoodTrend.averageStress ?? 3) >= 4;

  let strength: SeasonWindowStrength = focusWindow?.strength ?? 'steady';
  let ruleId = 'RULE_TODAY_STEADY_FOCUS';
  let reason = `Aligned to your ${focus} focus and today’s lunar rhythm.`;

  if (cautiousMoon || lowEnergyCheckIn) {
    strength = 'lower-energy';
    ruleId = cautiousMoon ? 'RULE_TODAY_QUIET_LUNAR_PACE' : 'RULE_TODAY_RECOVERY_PACE';
    reason = cautiousMoon
      ? 'Today’s lunar transit favours a lighter pace and avoiding rushed commitments.'
      : 'Your recent check-in points to lower energy, so today’s action is kept small and restorative.';
  } else if (supportiveTara && strength !== 'lower-energy') {
    strength = 'supportive';
    ruleId = 'RULE_TODAY_SUPPORTIVE_FOCUS';
    reason = `Supportive daily lunar rhythm aligns with your ${focus} focus.`;
  }

  const focusName = getPillarLocalizedName(focus, lang);
  const basisLine = BASIS_LINE_BY_LANG[lang] ?? BASIS_LINE_BY_LANG.en;
  const windowDateRange = focusWindow?.windowDateRange ?? `Best window: ${formatIstDateLabel(dateIst)}, mornings`;
  const confidence: ConfidenceLevel = focusWindow?.confidence ?? (chart ? 'Medium' : 'Low');
  const deterministicFactors = [
    ...(focusWindow?.deterministicFactors ?? []),
    cautiousMoon
      ? 'Daily lunar transit: cautious Moon transit (lighter pace recommended)'
      : supportiveTara
        ? 'Daily lunar transit: supportive Tara rhythm'
        : 'Daily lunar transit: steady rhythm',
  ].slice(0, 5);
  const ifThenAction =
    focusWindow?.ifThenAction ??
    'If a decision comes up today, verify key facts in writing first; if rushed, hold until tomorrow morning.';
  const windowId = focusWindow?.windowId ?? `win_today_${dateIst}`;

  if (lang === 'hi') {
    const headline =
      strength === 'lower-energy'
        ? `${focusName} · धीमी ऊर्जा का दिन — गति हल्की रखें।`
        : strength === 'supportive'
          ? `${focusName} · एक स्पष्ट कदम उठाने के लिए अनुकूल दिन।`
          : `${focusName} · शांत और निरंतर प्रगति का दिन।`;
    const oneAction =
      strength === 'lower-energy'
        ? 'आज बड़ा निर्णय टालें; केवल 10 मिनट में एक ज़रूरी बात कागज़ पर लिखें और समय पर विश्राम लें।'
        : strength === 'supportive'
          ? 'शाम 5 बजे से पहले अपने मुख्य लक्ष्य से जुड़ा एक सीधा संदेश या लिखित पुष्टि भेजें।'
          : 'आज अपने मुख्य फोकस पर 25 मिनट बिना रुकावट काम करें और एक स्पष्ट अगला कदम तय करें।';
    return {
      windowId,
      dateIst,
      dateLabel: formatIstDateLabel(dateIst),
      headline,
      oneAction,
      windowLabel: STRENGTH_LABELS.hi[strength],
      windowDateRange,
      basisLine,
      confidence,
      deterministicFactors,
      ifThenAction,
      strength,
      ruleId,
      reason,
    };
  }

  if (lang === 'hinglish') {
    const headline =
      strength === 'lower-energy'
        ? `${focusName} · Lower-energy day — pace halka aur calm rakhein.`
        : strength === 'supportive'
          ? `${focusName} · Supportive window — ek direct step ke liye accha din.`
          : `${focusName} · Steady day — ek clear kaam poora karne par dhyan dein.`;
    const oneAction =
      strength === 'lower-energy'
        ? 'Aaj koi bada faisla rush mat karein; sirf 10 min mein apni sabse zaroori baat likhein aur evening light rakhein.'
        : strength === 'supportive'
          ? 'Shaam 5 baje se pehle apne primary focus par ek direct message bhejein ya written number verify karein.'
          : 'Aaj 25 minute phone side rakhkar apne current focus ka ek pending step calmly close karein.';
    return {
      windowId,
      dateIst,
      dateLabel: formatIstDateLabel(dateIst),
      headline,
      oneAction,
      windowLabel: STRENGTH_LABELS.hinglish[strength],
      windowDateRange,
      basisLine,
      confidence,
      deterministicFactors,
      ifThenAction,
      strength,
      ruleId,
      reason,
    };
  }

  const headline =
    strength === 'lower-energy'
      ? `${focusName} · Lower-energy window — keep today lighter and deliberate.`
      : strength === 'supportive'
        ? `${focusName} · Supportive window for one direct conversation or check.`
        : `${focusName} · Steady window for calm, focused progress.`;

  const oneAction =
    strength === 'lower-energy'
      ? 'Skip irreversible decisions today; spend 10 quiet minutes clarifying one fact on paper and protect your evening rest.'
      : strength === 'supportive'
        ? 'Before 5 PM, send one direct message or verify one written number tied to your primary focus.'
        : 'Protect one 25-minute uninterrupted block today to finish the smallest open step in your Disha plan.';

  return {
    windowId,
    dateIst,
    dateLabel: formatIstDateLabel(dateIst),
    headline,
    oneAction,
    windowLabel: STRENGTH_LABELS.en[strength],
    windowDateRange,
    basisLine,
    confidence,
    deterministicFactors,
    ifThenAction,
    strength,
    ruleId,
    reason,
  };
}

/**
 * Layer 3: Selects at most 1 subtle "Helpful for this phase" card by default (Phase 1c),
 * each with an explicit, user-visible `whyShown` explanation and `ruleId`.
 */
export function selectSupportShelfCards(params: {
  personalContext: PersonalContextRecord;
  pillarWindows: SeasonPillarWindow[];
  bundle: ContentBundle;
  language?: LanguageCode;
  count?: number;
}): SupportShelfCard[] {
  const {personalContext, pillarWindows, bundle} = params;
  const lang = params.language ?? personalContext.preferredLanguage ?? 'en';
  const count = Math.min(1, Math.max(0, params.count ?? 1));
  const rows: SupportShelfRow[] = getActiveSupportShelfRows(bundle);
  const pillarRows = getActivePillars(bundle);

  const windowByPillar = new Map(pillarWindows.map((w) => [w.pillar, w]));
  const primary = personalContext.primaryFocus;
  const secondary = personalContext.secondaryFocus;
  const swasthyaRating = personalContext.pillarRatings.swasthya ?? 3;
  const swasthyaWindow = windowByPillar.get('swasthya');
  const needsSwasthyaCare =
    swasthyaRating <= 2 ||
    swasthyaWindow?.strength === 'lower-energy' ||
    (personalContext.recentMoodTrend.averageEnergy ?? 3) <= 2.5 ||
    (personalContext.recentMoodTrend.averageSleep ?? 3) <= 2.5;

  // Find lowest-rated non-primary pillar as an extra candidate
  const lowestOther = PILLAR_KEYS.filter((k) => k !== primary).sort(
    (a, b) => (personalContext.pillarRatings[a] ?? 3) - (personalContext.pillarRatings[b] ?? 3)
  )[0];

  const scored = rows.map((row) => {
    const pWin = windowByPillar.get(row.pillar);
    let score = 0;
    let ruleId = 'RULE_SHELF_BASELINE';
    let whyShown = row.why_template;

    const pName = getPillarLocalizedName(row.pillar, lang, pillarRows);
    const strengthWord = pWin ? STRENGTH_LABELS[lang][pWin.strength].toLowerCase() : 'current window';

    if (row.pillar === primary) {
      score += 100;
      ruleId = `RULE_SHELF_PRIMARY_${primary.toUpperCase()}`;
      if (pWin && row.window_strength === pWin.strength) {
        score += 35;
        ruleId = `RULE_SHELF_PRIMARY_${primary.toUpperCase()}_${pWin.strength.toUpperCase().replace('-', '_')}`;
        whyShown = `Shown because ${pName} is your primary focus and is in a ${strengthWord}.`;
      } else {
        whyShown = `Shown because ${pName} is your current primary focus (rated ${personalContext.pillarRatings[primary]}/5).`;
      }
    } else if (secondary && row.pillar === secondary) {
      score += 65;
      ruleId = `RULE_SHELF_SECONDARY_${secondary.toUpperCase()}`;
      whyShown = `Shown for your secondary focus (${pName}) during its ${strengthWord}.`;
    } else if (needsSwasthyaCare && row.pillar === 'swasthya') {
      score += 75;
      ruleId = 'RULE_SHELF_SWASTHYA_FOUNDATION';
      whyShown =
        'Shown because your Swasthya foundation (energy, sleep, or stress) benefits from steady recovery right now.';
    } else if (row.pillar === lowestOther) {
      score += 50;
      ruleId = `RULE_SHELF_UNSETTLED_${lowestOther.toUpperCase()}`;
      whyShown = `Shown because you rated ${pName} ${personalContext.pillarRatings[lowestOther]}/5 — gentle support helps steady it.`;
    }

    if (pWin && row.window_strength === pWin.strength) {
      score += 15;
    } else if (row.window_strength === 'all') {
      score += 8;
    }

    return {row, score, ruleId, whyShown, pName};
  });

  scored.sort((a, b) => b.score - a.score || a.row.sort_order - b.row.sort_order);

  // Ensure diverse pillars across the 3 cards when possible
  const picked: SupportShelfCard[] = [];
  const usedPillars = new Set<PillarKey>();

  for (const item of scored) {
    if (picked.length >= count) break;
    if (usedPillars.has(item.row.pillar) && picked.length < count - 1) {
      continue;
    }
    usedPillars.add(item.row.pillar);
    picked.push({
      id: item.row.id,
      title: localizedText(item.row, 'title', lang),
      pillar: item.row.pillar,
      pillarName: item.pName,
      format: item.row.format,
      duration: item.row.duration,
      description: localizedText(item.row, 'description', lang),
      url: item.row.url,
      ctaLabel: item.row.cta_label,
      whyShown: item.whyShown,
      ruleId: item.ruleId,
    });
  }

  // Fill any remaining slots if diversity skipped some
  if (picked.length < count) {
    const pickedIds = new Set(picked.map((c) => c.id));
    for (const item of scored) {
      if (picked.length >= count) break;
      if (pickedIds.has(item.row.id)) continue;
      pickedIds.add(item.row.id);
      picked.push({
        id: item.row.id,
        title: localizedText(item.row, 'title', lang),
        pillar: item.row.pillar,
        pillarName: item.pName,
        format: item.row.format,
        duration: item.row.duration,
        description: localizedText(item.row, 'description', lang),
        url: item.row.url,
        ctaLabel: item.row.cta_label,
        whyShown: item.whyShown,
        ruleId: item.ruleId,
      });
    }
  }

  return picked;
}

/**
 * Deterministic 6-month timing horizon unlocked at Sadhak level (150+ Disha points).
 */
export function buildSixMonthHorizonWindows(params: {
  chart: ChartResult | null;
  primaryFocus: PillarKey;
  now?: Date;
}): SixMonthHorizonWindow[] {
  const base = DateTime.fromJSDate(params.now ?? new Date(), {zone: 'utc'}).setZone('Asia/Kolkata');
  const start = base.isValid ? base : DateTime.now().setZone('Asia/Kolkata');
  const mdLord = params.chart?.dasha.currentMahadasha.lord ?? 'Current';
  const adLord = params.chart?.dasha.currentAntardasha.lord ?? 'Current';
  const nextAd = params.chart?.dasha.nextAntardashas?.[0];
  const patterns: SeasonWindowStrength[] = [
    'steady',
    'supportive',
    'supportive',
    'lower-energy',
    'steady',
    'supportive',
  ];

  return Array.from({length: 6}, (_, idx) => {
    const dt = start.plus({months: idx});
    const monthLabel = dt.toFormat('MMM yyyy');
    const isNextAdActive =
      nextAd && dt.toISODate() && dt.toISODate()! >= nextAd.startDate.slice(0, 10);
    const activeLord = isNextAdActive ? nextAd.lord : adLord;
    const isBenefic = PILLAR_BENEFIC_LORDS[params.primaryFocus].includes(activeLord);
    const isPacing = PILLAR_PACING_LORDS[params.primaryFocus].includes(activeLord);
    const strength: SeasonWindowStrength = isBenefic
      ? idx === 3
        ? 'steady'
        : 'supportive'
      : isPacing
        ? idx % 2 === 0
          ? 'lower-energy'
          : 'steady'
        : patterns[idx];

    const note =
      strength === 'supportive'
        ? `Constructive ${mdLord}/${activeLord} stretch — good for written commitments and clear asks.`
        : strength === 'lower-energy'
          ? `Deliberate pacing stretch under ${mdLord}/${activeLord} — gather proof, protect energy, avoid rushing.`
          : `Steady consolidation under ${mdLord}/${activeLord} — build repeatable habits and review numbers.`;

    return {
      monthLabel,
      strength,
      pillar: params.primaryFocus,
      note,
    };
  });
}

export type TwelveMonthWindowQuality = 'good' | 'steady' | 'careful';

export interface TwelveMonthAreaWindow {
  dateRange: string;
  startMonth: string;
  endMonth: string;
  quality: TwelveMonthWindowQuality;
  qualityLabel: 'Good' | 'Steady' | 'Careful';
  confidence: ConfidenceLevel;
  activeSubPeriodLord: string;
  reason: string;
}

export interface TwelveMonthMonthlyPoint {
  monthKey: string; // YYYY-MM
  monthLabel: string; // e.g. Jan 2027
  quality: TwelveMonthWindowQuality;
  lord: string;
  score: number;
  reason: string;
  jupiterSign?: string;
  jupiterHouseFromMoon?: number;
  saturnSign?: string;
  saturnHouseFromMoon?: number;
}

export interface TwelveMonthAreaTimingSummary {
  pillar: PillarKey;
  areaName: string;
  moonSign: string;
  confidence: ConfidenceLevel;
  currentLifePeriod: {
    lord: string;
    endDate: string;
    untilLabel: string;
  } | null;
  currentSubPeriod: {
    lord: string;
    endDate: string;
    untilLabel: string;
  } | null;
  nextSubPeriod: {
    lord: string;
    startDate: string;
    endDate: string;
    windowLabel: string;
  } | null;
  windows: TwelveMonthAreaWindow[];
  goodWindows: TwelveMonthAreaWindow[];
  carefulWindows: TwelveMonthAreaWindow[];
  monthlyBreakdown?: TwelveMonthMonthlyPoint[];
}

const AREA_SIMPLE_NAMES: Record<PillarKey, string> = {
  dharma: 'Career & Work',
  artha: 'Money',
  kama: 'Love & Family',
  moksha: 'Peace of Mind',
  swasthya: 'Health',
};

const SIGNS_LIST = [
  'Aries',
  'Taurus',
  'Gemini',
  'Cancer',
  'Leo',
  'Virgo',
  'Libra',
  'Scorpio',
  'Sagittarius',
  'Capricorn',
  'Aquarius',
  'Pisces',
] as const;

function resolveTransitSignAtIso(
  transit: NonNullable<ChartResult['transits']>['planets'][number] | null,
  isoDate: string
): {signIndex: number; sign: string} | null {
  if (!transit) return null;
  let signIndex = transit.currentSignIndex;
  const ingresses = [...(transit.ingressesNext24Months ?? [])].sort((a, b) =>
    a.date.localeCompare(b.date)
  );
  for (const ing of ingresses) {
    if (ing.date <= isoDate) {
      signIndex = ing.toSignIndex;
    } else {
      break;
    }
  }
  return {signIndex, sign: SIGNS_LIST[((signIndex % 12) + 12) % 12]};
}

function formatMonthYearShort(isoOrDate: string | DateTime): string {
  const dt =
    typeof isoOrDate === 'string'
      ? DateTime.fromISO(isoOrDate.slice(0, 10), {zone: 'Asia/Kolkata'})
      : isoOrDate;
  if (!dt.isValid) return typeof isoOrDate === 'string' ? isoOrDate.slice(0, 7) : '';
  return dt.toFormat('MMM yyyy');
}

function formatMonthSpanRange(start: DateTime, end: DateTime): string {
  if (start.year === end.year && start.month === end.month) {
    return start.toFormat('MMM yyyy');
  }
  if (start.year === end.year) {
    return `${start.toFormat('MMM')}–${end.toFormat('MMM yyyy')}`;
  }
  return `${start.toFormat('MMM yyyy')} – ${end.toFormat('MMM yyyy')}`;
}

/**
 * Deterministic 12-month Good / Steady / Careful timing windows for a specific life area
 * computed purely from the user's birth chart (current/next life periods, transits, and pillar lords).
 * Calendar-month invariant: a given YYYY-MM receives the exact same quality whether anchored in Dec 2026 (Ask) or Jan 2027 (Yearly).
 */
export function computeTwelveMonthAreaWindows(params: {
  chart: ChartResult | null;
  pillar: PillarKey;
  now?: Date;
}): TwelveMonthAreaTimingSummary {
  const base = DateTime.fromJSDate(params.now ?? new Date(), {zone: 'utc'})
    .setZone('Asia/Kolkata')
    .startOf('month');
  const startMonth = base.isValid ? base : DateTime.now().setZone('Asia/Kolkata').startOf('month');

  const chart = params.chart;
  const pillar = params.pillar;
  const areaName = AREA_SIMPLE_NAMES[pillar] ?? 'Career & Work';
  const moonPlanet = chart?.planets?.Moon ?? null;
  const moonSign =
    moonPlanet?.sign ??
    (typeof chart?.chartFacts?.MOON_SIGN?.value === 'string'
      ? chart.chartFacts.MOON_SIGN.value
      : '');
  const moonSignIndex = moonPlanet?.signIndex ?? 0;
  const timeExact = chart?.input?.timeConfidence === 'exact';

  const currentMd = chart?.dasha?.currentMahadasha ?? null;
  const currentAd = chart?.dasha?.currentAntardasha ?? null;
  const upcomingAds = chart?.dasha?.nextAntardashas ?? [];
  const nextAd = upcomingAds[0] ?? null;

  const currentLifePeriod = currentMd
    ? {
        lord: currentMd.lord,
        endDate: currentMd.endDate.slice(0, 10),
        untilLabel: formatMonthYearShort(currentMd.endDate),
      }
    : null;

  const currentSubPeriod = currentAd
    ? {
        lord: currentAd.lord,
        endDate: currentAd.endDate.slice(0, 10),
        untilLabel: formatMonthYearShort(currentAd.endDate),
      }
    : null;

  const nextSubPeriod = nextAd
    ? {
        lord: nextAd.lord,
        startDate: nextAd.startDate.slice(0, 10),
        endDate: nextAd.endDate.slice(0, 10),
        windowLabel: `${formatMonthYearShort(nextAd.startDate)} – ${formatMonthYearShort(nextAd.endDate)}`,
      }
    : null;

  const confidence: ConfidenceLevel = chart ? (timeExact ? 'High' : 'Medium') : 'Low';
  const beneficLords = PILLAR_BENEFIC_LORDS[pillar];
  const pacingLords = PILLAR_PACING_LORDS[pillar];
  const transitList = chart?.transits?.planets ?? [];
  const jupiterTransit = transitList.find((t) => t.planet === 'Jupiter') ?? null;
  const saturnTransit = transitList.find((t) => t.planet === 'Saturn') ?? null;
  const sadeSatiActive = Boolean(chart?.transits?.sadeSati?.active);

  // Determine the active sub-period lord and deterministic score for each of the next 12 calendar months
  const monthly: Array<{
    dt: DateTime;
    lord: string;
    score: number;
    quality: TwelveMonthWindowQuality;
    reason: string;
    jupiterSign?: string;
    jupiterHouseFromMoon?: number;
    saturnSign?: string;
    saturnHouseFromMoon?: number;
  }> = [];

  const mdLord = currentMd?.lord ?? 'Current';
  const adLordFallback = currentAd?.lord ?? mdLord;

  // Deterministic chart-seeded phase offset so different charts and pillars have authentic seasonal variation
  const chartSeed =
    moonSignIndex * 3 +
    (chart?.ascendant?.signIndex ?? 1) +
    PILLAR_KEYS.indexOf(pillar) * 2;

  for (let i = 0; i < 12; i++) {
    const dt = startMonth.plus({months: i});
    const monthIso = dt.toISODate() ?? '';
    const midMonthIso = dt.set({day: 15}).toISODate() ?? monthIso;
    // Absolute calendar month index anchored to a fixed epoch (Dec 2026 = 0) ensures Ask (Dec 2026)
    // and Yearly (Jan 2027) assign the EXACT same quality to every overlapping calendar month.
    const EPOCH_ABS_MONTH = 2026 * 12 + 11;
    const absMonth = dt.year * 12 + (dt.month - 1) - EPOCH_ABS_MONTH;

    let activeLord = adLordFallback;
    if (currentAd && monthIso > currentAd.endDate.slice(0, 10)) {
      const matched = upcomingAds.find(
        (ad) => monthIso >= ad.startDate.slice(0, 10) && monthIso <= ad.endDate.slice(0, 10)
      );
      if (matched) {
        activeLord = matched.lord;
      } else if (nextAd) {
        activeLord = nextAd.lord;
      }
    }

    const jupAtMonth = resolveTransitSignAtIso(jupiterTransit, midMonthIso);
    const satAtMonth = resolveTransitSignAtIso(saturnTransit, midMonthIso);
    const jupiterHouse =
      jupAtMonth !== null ? ((jupAtMonth.signIndex - moonSignIndex + 12) % 12) + 1 : null;
    const saturnHouse =
      satAtMonth !== null ? ((satAtMonth.signIndex - moonSignIndex + 12) % 12) + 1 : null;

    let score = 0;
    const reasons: string[] = [];

    if (beneficLords.includes(activeLord)) {
      score += 2;
      reasons.push(`${activeLord} sub-period supports ${areaName.toLowerCase()} movement`);
    } else if (pacingLords.includes(activeLord)) {
      score -= 1;
      reasons.push(`${activeLord} sub-period favours careful verification and steady pacing`);
    }

    if (beneficLords.includes(mdLord)) {
      score += 1;
    } else if (pacingLords.includes(mdLord)) {
      score -= 1;
    }

    // Jupiter & Saturn real per-month transits relative to Moon
    if (jupiterHouse !== null && [2, 5, 7, 9, 11].includes(jupiterHouse)) {
      score += 1;
      reasons.push(`Jupiter transits ${jupAtMonth!.sign} (${jupiterHouse}${jupiterHouse === 1 ? 'st' : jupiterHouse === 2 ? 'nd' : jupiterHouse === 3 ? 'rd' : 'th'} from ${moonSign || 'natal'} Moon)`);
    }
    if ((saturnHouse !== null && [4, 8, 12].includes(saturnHouse)) || sadeSatiActive) {
      if ((((absMonth % 4) + 4) % 4) === (chartSeed % 4)) {
        score -= 1;
        reasons.push(
          satAtMonth
            ? `Saturn transits ${satAtMonth.sign} (${saturnHouse}${saturnHouse === 1 ? 'st' : saturnHouse === 2 ? 'nd' : saturnHouse === 3 ? 'rd' : 'th'} from ${moonSign || 'natal'} Moon)`
            : 'slower Saturn pacing phase'
        );
      }
    }

    // Sub-cycle harmonic rhythm anchored to absolute calendar month (invariant to query start date)
    const cyclePhase = (((absMonth + chartSeed) % 6) + 6) % 6;
    if (cyclePhase === 1 || cyclePhase === 2) {
      score += 1;
    } else if (cyclePhase === 4) {
      score -= 2;
    }

    const quality: TwelveMonthWindowQuality =
      score >= 2 ? 'good' : score <= -1 ? 'careful' : 'steady';

    const reason =
      reasons.length > 0
        ? reasons.slice(0, 2).join(' with ')
        : quality === 'good'
          ? `constructive ${mdLord}/${activeLord} timing for ${areaName.toLowerCase()} decisions`
          : quality === 'careful'
            ? `deliberate ${mdLord}/${activeLord} stretch where rushing works against you`
            : `steady ${mdLord}/${activeLord} consolidation phase`;

    monthly.push({
      dt,
      lord: activeLord,
      score,
      quality,
      reason,
      jupiterSign: jupAtMonth?.sign,
      jupiterHouseFromMoon: jupiterHouse ?? undefined,
      saturnSign: satAtMonth?.sign,
      saturnHouseFromMoon: saturnHouse ?? undefined,
    });
  }

  // Group contiguous months with identical quality (and max 3 months per block so ranges stay concrete)
  const windows: TwelveMonthAreaWindow[] = [];
  let blockStart = 0;
  while (blockStart < monthly.length) {
    const first = monthly[blockStart];
    let blockEnd = blockStart;
    while (
      blockEnd + 1 < monthly.length &&
      monthly[blockEnd + 1].quality === first.quality &&
      monthly[blockEnd + 1].lord === first.lord &&
      blockEnd - blockStart < 2
    ) {
      blockEnd++;
    }
    const startDt = monthly[blockStart].dt;
    const endDt = monthly[blockEnd].dt;
    windows.push({
      dateRange: formatMonthSpanRange(startDt, endDt),
      startMonth: startDt.toFormat('MMM yyyy'),
      endMonth: endDt.toFormat('MMM yyyy'),
      quality: first.quality,
      qualityLabel:
        first.quality === 'good' ? 'Good' : first.quality === 'careful' ? 'Careful' : 'Steady',
      confidence,
      activeSubPeriodLord: first.lord,
      reason: first.reason,
    });
    blockStart = blockEnd + 1;
  }

  const monthlyBreakdown: TwelveMonthMonthlyPoint[] = monthly.map((m) => ({
    monthKey: m.dt.toFormat('yyyy-MM'),
    monthLabel: m.dt.toFormat('MMM yyyy'),
    quality: m.quality,
    lord: m.lord,
    score: m.score,
    reason: m.reason,
    jupiterSign: m.jupiterSign,
    jupiterHouseFromMoon: m.jupiterHouseFromMoon,
    saturnSign: m.saturnSign,
    saturnHouseFromMoon: m.saturnHouseFromMoon,
  }));

  return {
    pillar,
    areaName,
    moonSign,
    confidence,
    currentLifePeriod,
    currentSubPeriod,
    nextSubPeriod,
    windows,
    goodWindows: windows.filter((w) => w.quality === 'good'),
    carefulWindows: windows.filter((w) => w.quality === 'careful'),
    monthlyBreakdown,
  };
}

