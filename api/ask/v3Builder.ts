import type {ChartResult, PlanetKey} from '../../src/types/chart.ts';
import type {PillarKey} from '../../src/types/compass.ts';
import type {
  AskColorTimelineItemUi,
  AskRecord,
  AskV3Answer,
  AskV3ChartFactor,
  AskV3ConfidenceChip,
  AskV3Milestone,
  AskV3PracticalStep,
  AskV3PrecisionQuestion,
  AskV3RealSubQuestion,
  AskV3RoadAheadPhase,
} from '../../src/types/dailyAsk.ts';
import type {LanguageCode} from '../../src/types/divtara.ts';
import type {RulesEvaluationResult} from '../../src/types/astroRules.ts';
import type {FamilyDayCell, FamilyMemberRecord} from '../../src/types/v2BuildB.ts';
import type {QuestionHorizon} from './elaborateBuilder.ts';
import {
  localizeHindiInlineText,
  localizePlanetNameServer,
  localizeSignNameServer,
  MULTILINGUAL_BANNED_GENERIC_PATTERN,
  normalizeHindiMonthsToShortEnglish,
  normalizeLanguage,
  validateModelOutputLanguage,
} from '../guidance/language.ts';
import type {AskIntent} from './safetyAndIntent.ts';
import type {AskMethodRoute, RoutedChartPayload} from './methodRouter.ts';
import {validateVerdictTextConsistency} from './verdictConsistency.ts';
import {containsPastDateReference} from '../../src/lib/askProfileHelpers.ts';
import {getFirstName} from '../../src/lib/homeProfileHelpers.ts';

export interface TwelveMonthTimingResult {
  areaName?: string;
  windows: Array<{
    dateRange: string;
    qualityLabel: string;
    reason: string;
  }>;
}

const V3_EXTRA_FILLER_RE =
  /\b(?:good\s+things\s+are\s+coming|stars\s+are\s+aligning|positive\s+energy\s+surrounds\s+you|everything\s+will\s+work\s+out\s+in\s+the\s+end|stay\s+patient\s+and\s+good\s+things\s+happen|hard\s+work\s+always\s+pays\s+off|bright\s+future\s+ahead)\b/i;

const HOUSE_MENTION_RE =
  /\b(?:(?:1st|2nd|3rd|4th|5th|6th|7th|8th|9th|10th|11th|12th|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth)\s+house|house\s+(?:[1-9]|1[0-2])|lagna|ascendant|rising\s+sign|\bbhav\b)\b|लग्न|\d+वें\s+भाव|(?:^|[\s(])भाव(?:[\s.,)]|$)/i;

const PLANET_PLAIN_ROLE: Record<PlanetKey, Record<LanguageCode, string>> = {
  Sun: {
    en: 'visibility, leadership, and steady authority',
    hinglish: 'visibility, leadership aur self-respect',
    hi: 'पहचान, नेतृत्व और आत्मविश्वास',
  },
  Moon: {
    en: 'emotional rhythm, peace of mind, and everyday comfort',
    hinglish: 'mann ki shanti, emotional rhythm aur daily comfort',
    hi: 'मानसिक शांति, भावनात्मक संतुलन और रोज़मर्रा का सुकून',
  },
  Mars: {
    en: 'drive, initiative, and decisive execution',
    hinglish: 'josh, initiative aur tez execution',
    hi: 'ऊर्जा, पहल और ठोस कार्रवाई',
  },
  Mercury: {
    en: 'communication, analysis, contracts, and skill-building',
    hinglish: 'baatcheet, analysis, paperwork aur skills',
    hi: 'संवाद, विश्लेषण, कागज़ी काम और कौशल',
  },
  Jupiter: {
    en: 'expansion, wisdom, mentors, and long-term stability',
    hinglish: 'growth, sahi guidance, mentors aur long-term stability',
    hi: 'विस्तार, सही मार्गदर्शन, और दीर्घकालिक स्थिरता',
  },
  Venus: {
    en: 'harmony, partnerships, comfort, and value creation',
    hinglish: 'harmony, relationships, comfort aur value creation',
    hi: 'सामंजस्य, रिश्ते, सुख-सुविधा और रचनात्मकता',
  },
  Saturn: {
    en: 'discipline, patience, structure, and durable results',
    hinglish: 'discipline, patience, structure aur tikau results',
    hi: 'अनुशासन, धैर्य, ठोस ढांचा और टिकाऊ परिणाम',
  },
  Rahu: {
    en: 'ambition, unconventional turns, and rapid change',
    hinglish: 'badi ambition, naye paths aur tez badlaav',
    hi: 'बड़ी महत्वाकांक्षा, नए रास्ते और तेज़ बदलाव',
  },
  Ketu: {
    en: 'detachment, streamlining, and letting go of clutter',
    hinglish: 'clarity, simplicity aur purani cheezein chhodne ka samay',
    hi: 'स्पष्टता, सादगी और अनावश्यक चीज़ें छोड़ने का समय',
  },
};

const TOPIC_PLANET_ROLE: Partial<
  Record<TopicBucket, Record<PlanetKey, Record<LanguageCode, string>>>
> = {
  health: {
    Sun: {
      en: 'daytime vitality, stamina, and steady immune strength',
      hinglish: 'din ki energy, stamina aur steady immunity',
      hi: 'दिन की ऊर्जा, शारीरिक शक्ति और रोग-प्रतिरोधक संतुलन',
    },
    Moon: {
      en: 'sleep rhythm, nervous calm, and emotional recovery',
      hinglish: 'neend ka rhythm, mansik shanti aur emotional recovery',
      hi: 'नींद की लय, मानसिक शांति और भावनात्मक पुनर्प्राप्ति',
    },
    Mars: {
      en: 'physical energy, inflammation balance, and pacing exertion',
      hinglish: 'sharirik energy, inflammation balance aur exertion pacing',
      hi: 'शारीरिक ऊर्जा, संतुलित परिश्रम और थकान नियंत्रण',
    },
    Mercury: {
      en: 'nervous-system calm, mental fatigue management, and daily routine habits',
      hinglish: 'mental thakaan control, nervous calm aur regular routine habits',
      hi: 'मानसिक थकान प्रबंधन, तंत्रिका शांति और नियमित दिनचर्या',
    },
    Jupiter: {
      en: 'steady physical resilience, balanced digestion, and long-term recovery',
      hinglish: 'steady physical recovery, achha digestion aur resilience',
      hi: 'शारीरिक पुनर्प्राप्ति, संतुलित पाचन और दीर्घकालिक स्वास्थ्य',
    },
    Venus: {
      en: 'physical rest, nourishment, comfort, and restorative sleep',
      hinglish: 'sharirik aaram, sahi poshan aur sukoon bhari neend',
      hi: 'शारीरिक विश्राम, संतुलित पोषण और गहरी नींद',
    },
    Saturn: {
      en: 'energy conservation, rest boundaries, and steady recovery discipline',
      hinglish: 'energy bachana, rest boundaries aur regular health discipline',
      hi: 'ऊर्जा संरक्षण, विश्राम की सीमाएं और नियमित स्वास्थ्य अनुशासन',
    },
    Rahu: {
      en: 'restless nervous energy, irregular schedules, and overstimulation',
      hinglish: 'bechaini, irregular sleep schedule aur mental overstimulation',
      hi: 'बेचैन मानसिक ऊर्जा, अनियमित दिनचर्या और अत्यधिक थकान',
    },
    Ketu: {
      en: 'mental decompression, simplifying daily load, and quiet recovery',
      hinglish: 'mental load kam karna, sadgi aur shaant recovery',
      hi: 'मानसिक बोझ कम करना, सरल दिनचर्या और शांत विश्राम',
    },
  },
  family: {
    Sun: {
      en: 'respectful leadership, warmth, and clear boundaries at home',
      hinglish: 'ghar mein izzat, warmth aur clear boundaries',
      hi: 'घर में सम्मान, अपनापन और स्पष्ट सीमाएं',
    },
    Moon: {
      en: 'emotional warmth, nurturing, and domestic peace',
      hinglish: 'ghar mein emotional warmth, care aur sukoon',
      hi: 'घर में भावनात्मक जुड़ाव, स्नेह और शांति',
    },
    Mars: {
      en: 'protective energy and keeping domestic debates calm',
      hinglish: 'parivaar ki suraksha aur ghar ki behas ko shaant rakhna',
      hi: 'परिवार की रक्षा और घरेलू संवाद में संयम',
    },
    Mercury: {
      en: 'open listening, clear family dialogue, and resolving misunderstandings',
      hinglish: 'khuli baatcheet, dhyan se sunna aur galatfehmi suljhana',
      hi: 'खुला संवाद, ध्यान से सुनना और गलतफहमियां दूर करना',
    },
    Jupiter: {
      en: 'shared family values, elders’ goodwill, and harmony at home',
      hinglish: 'parivaar ke shared values, badon ka saath aur ghar ka sukoon',
      hi: 'पारिवारिक मूल्य, बड़ों का सहयोग और घर में सामंजस्य',
    },
    Venus: {
      en: 'affection, shared comforts, and warm togetherness at home',
      hinglish: 'pyaar, mil-baant kar rehna aur ghar mein warmth',
      hi: 'स्नेह, आपसी सौहार्द और घर में सुखद वातावरण',
    },
    Saturn: {
      en: 'dependable family responsibility, patience, and steady support',
      hinglish: 'parivaar ki zimmedari, sabr aur bharosemand saath',
      hi: 'पारिवारिक उत्तरदायित्व, धैर्य और विश्वसनीय सहयोग',
    },
    Rahu: {
      en: 'changing household dynamics and adjusting to different viewpoints',
      hinglish: 'ghar ke badalte dynamics aur alag nazariyon ko samajhna',
      hi: 'बदलती पारिवारिक परिस्थितियां और अलग दृष्टिकोणों का सामंजस्य',
    },
    Ketu: {
      en: 'releasing old family friction and keeping home life simple',
      hinglish: 'purani ghar ki friction chhodna aur mahol simple rakhna',
      hi: 'पुराने घरेलू तनाव छोड़ना और सहज वातावरण बनाए रखना',
    },
  },
  education: {
    Sun: {
      en: 'self-belief, exam presence, and focused academic effort',
      hinglish: 'self-confidence, exam presence aur focused padhai',
      hi: 'आत्मविश्वास, परीक्षा में एकाग्रता और नियमित अध्ययन',
    },
    Moon: {
      en: 'memory retention, calm study rhythm, and exam composure',
      hinglish: 'memory retention, shaant study routine aur exam composure',
      hi: 'स्मरण शक्ति, शांत अध्ययन लय और परीक्षा धैर्य',
    },
    Mars: {
      en: 'problem-solving drive, timed practice, and competitive grit',
      hinglish: 'problem-solving speed, timed practice aur competitive grit',
      hi: 'समस्या-समाधान ऊर्जा, समयबद्ध अभ्यास और दृढ़ संकल्प',
    },
    Mercury: {
      en: 'sharp comprehension, note-taking, and clear exam recall',
      hinglish: 'tez samajh, clean notes aur sharp exam recall',
      hi: 'तीव्र समझ, स्पष्ट नोट्स और सटीक स्मरण',
    },
    Jupiter: {
      en: 'deep conceptual mastery, good mentors, and higher learning',
      hinglish: 'deep conceptual clarity, achhe mentors aur higher study',
      hi: 'गहन वैचारिक समझ, योग्य मार्गदर्शन और उच्च शिक्षा',
    },
    Venus: {
      en: 'creative expression, enjoyable study habits, and balanced pacing',
      hinglish: 'creative learning, balanced study routine aur steady motivation',
      hi: 'रचनात्मक अध्ययन, संतुलित गति और रुचिपूर्ण अभ्यास',
    },
    Saturn: {
      en: 'disciplined revision schedules and consistent daily practice',
      hinglish: 'disciplined revision timetable aur rozana steady practice',
      hi: 'अनुशासित पुनरावृत्ति और नियमित दैनिक अभ्यास',
    },
    Rahu: {
      en: 'unconventional courses, technical mastery, and ambitious academic targets',
      hinglish: 'naye specialized courses, technical depth aur ambitious study goals',
      hi: 'नए आधुनिक विषय, तकनीकी दक्षता और महत्वाकांक्षी शैक्षणिक लक्ष्य',
    },
    Ketu: {
      en: 'deep solo research, cutting distractions, and focused mastery',
      hinglish: 'gehra solo study, distractions hatana aur focused revision',
      hi: 'गहन एकांत अध्ययन, भटकाव से दूरी और केंद्रित अभ्यास',
    },
  },
  property: {
    Sun: {
      en: 'clear ownership standing and well-lit, durable spaces',
      hinglish: 'clear ownership aur durable, well-chosen property',
      hi: 'स्पष्ट स्वामित्व और टिकाऊ संपत्ति का चयन',
    },
    Moon: {
      en: 'emotional comfort of home and everyday livability',
      hinglish: 'ghar ka emotional sukoon aur daily livability',
      hi: 'घर का भावनात्मक सुकून और दैनिक सुविधा',
    },
    Mars: {
      en: 'land, construction quality, and decisive site verification',
      hinglish: 'zameen, construction quality aur thorough site check',
      hi: 'भूमि, निर्माण गुणवत्ता और ठोस स्थल निरीक्षण',
    },
    Mercury: {
      en: 'title paperwork, cost comparisons, and clear contract terms',
      hinglish: 'title paperwork, budget comparison aur clear agreement terms',
      hi: 'दस्तावेज़ सत्यापन, लागत तुलना और स्पष्ट अनुबंध शर्तें',
    },
    Jupiter: {
      en: 'long-term livability, sound value, and family comfort',
      hinglish: 'long-term value, family comfort aur sound investment',
      hi: 'दीर्घकालिक मूल्य, पारिवारिक सुख और सुरक्षित निवेश',
    },
    Venus: {
      en: 'home comfort, aesthetics, and pleasant neighborhood fit',
      hinglish: 'ghar ka comfort, ambience aur achhi locality',
      hi: 'घर की सुख-सुविधा, सौंदर्य और अच्छा परिवेश',
    },
    Saturn: {
      en: 'structural durability, conservative budgets, and patient due diligence',
      hinglish: 'strong structure, conservative budget aur patient due diligence',
      hi: 'मज़बूत निर्माण, सुरक्षित बजट और धैर्यपूर्ण जांच',
    },
    Rahu: {
      en: 'fast-growing locations and double-checking hyped property claims',
      hinglish: 'fast-growing areas aur hyped claims ko double-check karna',
      hi: 'तेज़ी से बढ़ते क्षेत्र और प्रचारित दावों की सावधानीपूर्वक जांच',
    },
    Ketu: {
      en: 'simplifying living space and avoiding unnecessary debt burden',
      hinglish: 'practical living setup aur extra loan burden se bachna',
      hi: 'व्यावहारिक आवास और अनावश्यक ऋण बोझ से बचाव',
    },
  },
  travel: {
    Sun: {
      en: 'clear travel purpose and confident logistics',
      hinglish: 'clear travel purpose aur confident planning',
      hi: 'स्पष्ट यात्रा उद्देश्य और सुव्यवस्थित योजना',
    },
    Moon: {
      en: 'adapting smoothly to a new environment and emotional ease away from home',
      hinglish: 'naye mahaul mein adjust hona aur safar mein comfort',
      hi: 'नए वातावरण में सहज अनुकूलन और यात्रा में मानसिक सुकून',
    },
    Mars: {
      en: 'decisive relocation steps and active coordination',
      hinglish: 'tez execution aur active travel coordination',
      hi: 'सक्रिय तैयारी और सुव्यवस्थित यात्रा समन्वय',
    },
    Mercury: {
      en: 'visa paperwork, itineraries, and clear documentation',
      hinglish: 'visa paperwork, itinerary aur clear documentation',
      hi: 'वीज़ा दस्तावेज़, यात्रा कार्यक्रम और स्पष्ट कागज़ी तैयारी',
    },
    Jupiter: {
      en: 'long-distance opportunities, meaningful relocation, and broadening horizons',
      hinglish: 'long-distance opportunities, meaningful move aur naye horizons',
      hi: 'लंबी दूरी के अवसर, सार्थक स्थानांतरण और व्यापक दृष्टिकोण',
    },
    Venus: {
      en: 'comfortable living arrangements and pleasant travel pacing',
      hinglish: 'comfortable stay arrangements aur smooth travel pace',
      hi: 'सुखद आवास व्यवस्था और सहज यात्रा गति',
    },
    Saturn: {
      en: 'patient visa timelines, realistic budgets, and thorough preparation',
      hinglish: 'patient visa timelines, realistic budget aur pakki taiyaari',
      hi: 'धैर्यपूर्ण वीज़ा प्रक्रिया, व्यावहारिक बजट और पूरी तैयारी',
    },
    Rahu: {
      en: 'foreign ties, unconventional moves, and sudden relocation openings',
      hinglish: 'foreign links, naye destinations aur unexpected move openings',
      hi: 'विदेश संपर्क, नए स्थान और अप्रत्याशित स्थानांतरण अवसर',
    },
    Ketu: {
      en: 'lightening ties before a move and traveling with minimal clutter',
      hinglish: 'move se pehle cheezein simplify karna aur light planning',
      hi: 'यात्रा से पूर्व सरल व्यवस्था और अनावश्यक बोझ से मुक्ति',
    },
  },
};

function getPlanetTopicMeaning(
  planet: PlanetKey,
  bucket: TopicBucket,
  lang: LanguageCode
): string {
  const topicBank = TOPIC_PLANET_ROLE[bucket];
  if (topicBank?.[planet]?.[lang]) return topicBank[planet][lang];
  return PLANET_PLAIN_ROLE[planet][lang];
}

interface MemberPronouns {
  subj: string; // "he" | "she" | "they" | "you"
  subjCap: string;
  obj: string; // "him" | "her" | "them" | "you"
  pos: string; // "his" | "her" | "their" | "your"
  posCap: string;
  verbS: boolean; // true for he/she ("steadies"), false for they/you ("steady")
}

function getMemberPronouns(params: {
  isMemberTarget: boolean;
  relation?: string | null;
  gender?: string | null;
  question?: string;
}): MemberPronouns {
  if (!params.isMemberTarget) {
    return {subj: 'you', subjCap: 'You', obj: 'you', pos: 'your', posCap: 'Your', verbS: false};
  }
  const g = (params.gender ?? '').toLowerCase();
  const rel = (params.relation ?? '').toLowerCase();
  const q = (params.question ?? '').toLowerCase();
  const isMale =
    g === 'male' ||
    g === 'm' ||
    /\b(?:brother|father|dad|son|husband|bhai|pita|beta)\b/.test(`${rel} ${q}`) ||
    /\b(?:his\s+health|his\s+job|his\s+career|his\s+life|he\s+has|he\s+is)\b/.test(q);
  const isFemale =
    g === 'female' ||
    g === 'f' ||
    /\b(?:sister|mother|mom|daughter|wife|behen|maa|beti)\b/.test(`${rel} ${q}`) ||
    /\b(?:her\s+health|her\s+job|her\s+career|her\s+life|she\s+has|she\s+is)\b/.test(q);
  if (isMale && !isFemale) {
    return {subj: 'he', subjCap: 'He', obj: 'him', pos: 'his', posCap: 'His', verbS: true};
  }
  if (isFemale && !isMale) {
    return {subj: 'she', subjCap: 'She', obj: 'her', pos: 'her', posCap: 'Her', verbS: true};
  }
  return {subj: 'they', subjCap: 'They', obj: 'them', pos: 'their', posCap: 'Their', verbS: false};
}

function isWindowStartAfterIsoDate(
  windowLabel: string,
  isoDate: string,
  refYear = 2026
): boolean {
  if (!windowLabel || !isoDate) return false;
  const bounds = parseWindowDateBounds(windowLabel, refYear);
  const adTs = Date.parse(isoDate);
  if (!bounds || Number.isNaN(adTs)) return false;
  return bounds.startTs > adTs;
}

const HOUSE_PLAIN_DOMAIN: Record<number, Record<LanguageCode, string>> = {
  1: {en: 'personal direction and vitality', hinglish: 'apni disha aur personal energy', hi: 'व्यक्तिगत दिशा और ऊर्जा'},
  2: {en: 'savings, cash flow, and family voice', hinglish: 'savings, cash flow aur family stability', hi: 'बचत, आय और पारिवारिक स्थिरता'},
  3: {en: 'effort, outreach, and bold initiative', hinglish: 'mehnat, outreach aur naye efforts', hi: 'प्रयास, संवाद और नई पहल'},
  4: {en: 'home comfort, property, and emotional grounding', hinglish: 'ghar ka sukh, property aur inner peace', hi: 'घर, संपत्ति और मानसिक सुकून'},
  5: {en: 'creativity, learning, romance, and judgment', hinglish: 'creativity, learning, romance aur judgment', hi: 'रचनात्मकता, शिक्षा और सही निर्णय'},
  6: {en: 'daily routine, competition, and problem-solving', hinglish: 'daily routine, competition aur kaam ki discipline', hi: 'दिनचर्या, प्रतिस्पर्धा और काम का अनुशासन'},
  7: {en: 'marriage, committed partnerships, and key alliances', hinglish: 'shaadi, partnership aur key alliances', hi: 'विवाह, साझेदारी और प्रमुख रिश्ते'},
  8: {en: 'deep transitions, shared resources, and resilience', hinglish: 'gehra badlaav, joint finances aur inner resilience', hi: 'गहरे बदलाव, साझा संसाधन और धैर्य'},
  9: {en: 'mentors, higher study, travel, and wider perspective', hinglish: 'mentors, higher study, travel aur naya nazariya', hi: 'मार्गदर्शन, उच्च शिक्षा और लंबी यात्रा'},
  10: {en: 'career visibility, role responsibility, and public work', hinglish: 'career growth, responsibility aur public standing', hi: 'करियर, जिम्मेदारी और कार्यक्षेत्र में पहचान'},
  11: {en: 'gains, networks, and long-term goals paying off', hinglish: 'income gains, network aur bade goals ka result', hi: 'लाभ, नेटवर्क और लक्ष्यों की पूर्ति'},
  12: {en: 'rest, behind-the-scenes work, foreign links, and expenses', hinglish: 'rest, quiet prep, foreign links aur kharche par control', hi: 'विश्राम, शांत तैयारी, विदेश संपर्क और खर्च नियंत्रण'},
};

const AREA_HOUSES_MAP: Record<string, number[]> = {
  career: [10, 6, 11, 1],
  work: [10, 6, 11, 1],
  marriage: [7, 2, 5, 11],
  love: [5, 7, 11, 2],
  relationships: [7, 5, 2, 11],
  money: [2, 11, 6, 9],
  'health-general': [1, 6, 4, 8],
  family: [4, 2, 7, 1],
  education: [5, 4, 9, 1],
  study: [5, 4, 9, 1],
  travel: [9, 12, 3, 4],
  property: [4, 11, 2, 1],
  timing: [10, 11, 1, 9],
};

const AREA_PLAIN_LABEL: Record<string, Record<LanguageCode, string>> = {
  career: {
    en: 'career and work growth',
    hinglish: 'career aur work growth',
    hi: 'करियर और कार्यक्षेत्र की प्रगति',
  },
  work: {
    en: 'career and work growth',
    hinglish: 'career aur work growth',
    hi: 'करियर और कार्यक्षेत्र की प्रगति',
  },
  marriage: {
    en: 'marriage and committed partnership',
    hinglish: 'shaadi aur committed partnership',
    hi: 'विवाह और स्थायी साझेदारी',
  },
  love: {
    en: 'relationship clarity and commitment',
    hinglish: 'relationship clarity aur commitment',
    hi: 'रिश्ते की स्पष्टता और समर्पण',
  },
  relationships: {
    en: 'relationships and partnerships',
    hinglish: 'relationships aur partnerships',
    hi: 'रिश्ते और साझेदारी',
  },
  money: {
    en: 'income, savings, and financial decisions',
    hinglish: 'income, savings aur financial decisions',
    hi: 'आय, बचत और वित्तीय निर्णय',
  },
  property: {
    en: 'home and property decisions',
    hinglish: 'ghar aur property decisions',
    hi: 'घर और संपत्ति के निर्णय',
  },
  family: {
    en: 'family harmony and home life',
    hinglish: 'family harmony aur ghar ka mahol',
    hi: 'पारिवारिक सामंजस्य और गृहस्थ जीवन',
  },
  'health-general': {
    en: 'energy, rest, and daily balance',
    hinglish: 'energy, rest aur daily balance',
    hi: 'ऊर्जा, विश्राम और दैनिक संतुलन',
  },
  education: {
    en: 'studies, exams, and skill growth',
    hinglish: 'padhai, exams aur skill growth',
    hi: 'शिक्षा, परीक्षा और कौशल विकास',
  },
  travel: {
    en: 'travel and relocation plans',
    hinglish: 'travel aur relocation plans',
    hi: 'यात्रा और स्थान परिवर्तन की योजना',
  },
  timing: {
    en: 'timing and major decisions',
    hinglish: 'timing aur bade decisions',
    hi: 'सही समय और महत्वपूर्ण निर्णय',
  },
};

function getAreaPlainLabel(area: string, lang: LanguageCode): string {
  const key = area.toLowerCase();
  if (AREA_PLAIN_LABEL[key]) return AREA_PLAIN_LABEL[key][lang];
  if (key.includes('career') || key.includes('job') || key.includes('work') || key.includes('biz')) {
    return AREA_PLAIN_LABEL.career[lang];
  }
  if (key.includes('marri') || key.includes('shaadi') || key.includes('love') || key.includes('relat')) {
    return AREA_PLAIN_LABEL.marriage[lang];
  }
  if (key.includes('money') || key.includes('finan') || key.includes('loan') || key.includes('debt')) {
    return AREA_PLAIN_LABEL.money[lang];
  }
  if (key.includes('prop') || key.includes('home') || key.includes('house')) {
    return AREA_PLAIN_LABEL.property[lang];
  }
  if (key.includes('fam') || key.includes('parent') || key.includes('child')) {
    return AREA_PLAIN_LABEL.family[lang];
  }
  if (key.includes('health') || key.includes('well')) {
    return AREA_PLAIN_LABEL['health-general'][lang];
  }
  if (key.includes('edu') || key.includes('exam') || key.includes('study')) {
    return AREA_PLAIN_LABEL.education[lang];
  }
  if (key.includes('travel') || key.includes('move') || key.includes('foreign')) {
    return AREA_PLAIN_LABEL.travel[lang];
  }
  return AREA_PLAIN_LABEL.timing[lang];
}

export type TopicBucket =
  | 'career'
  | 'marriage'
  | 'money'
  | 'property'
  | 'family'
  | 'health'
  | 'education'
  | 'travel'
  | 'default';

export interface ResolvedAskTopic {
  intent: AskIntent;
  area: string;
  bucket: TopicBucket;
  topicPhrase: Record<LanguageCode, string>;
  forProfileId: string;
  profileName: string;
  isMemberTarget: boolean;
  relation: string;
}

function getAreaBucket(area: string): TopicBucket {
  const key = (area || '').toLowerCase();
  if (key.includes('health') || key.includes('well') || key.includes('swasthya')) {
    return 'health';
  }
  if (key.includes('edu') || key.includes('exam') || key.includes('study')) {
    return 'education';
  }
  if (key.includes('prop') || key.includes('real_estate') || key.includes('real-estate')) {
    return 'property';
  }
  if (key.includes('travel') || key.includes('reloc') || key.includes('abroad') || key.includes('foreign')) {
    return 'travel';
  }
  if (key.includes('fam') || key.includes('parent') || key.includes('child') || key.includes('moksha')) {
    return 'family';
  }
  if (key.includes('career') || key.includes('job') || key.includes('work') || key.includes('business') || key.includes('dharma')) {
    return 'career';
  }
  if (key.includes('marri') || key.includes('love') || key.includes('relat') || key.includes('shaadi') || key.includes('kama')) {
    return 'marriage';
  }
  if (key.includes('money') || key.includes('finan') || key.includes('loan') || key.includes('artha')) {
    return 'money';
  }
  return 'default';
}

const PROPERTY_INTENT_RE =
  /\b(?:property|real\s+estate|flat|apartment|plot|land|mortgage|home\s+loan|makaan)\b|\b(?:buy|purchase|sell|rent|shift\s+to\s+a\s+new|kharid\w*|bechn\w*)\s+(?:a\s+|my\s+|new\s+)?(?:house|home|flat|plot|property|ghar)\b|प्रॉपर्टी|मकान|घर\s*खरीद/i;

export function resolveAskTopic(params: {
  question: string;
  intent: AskIntent;
  area: string;
  forProfileId?: string;
  profileName?: string;
  isMemberTarget?: boolean;
  relation?: string;
}): ResolvedAskTopic {
  const q = (params.question || '').toLowerCase();
  const isMember = Boolean(params.isMemberTarget);
  const name = (params.profileName || '').trim();
  const relation = (params.relation || (isMember ? 'member' : 'self')).trim();
  const subjectEn = isMember && name ? `${name}'s` : 'your';
  const subjectHi = isMember && name ? `${name} की` : 'आपकी';
  const subjectHinglish = isMember && name ? `${name} ki` : 'aapki';

  // 1) Explicit health keywords ALWAYS take top priority so sibling/home never leaks into property/career
  if (
    /(health|sehat|illness|sick|recover|recovery|sleep|stress|energy|stamina|medical|surgery|pain|wellbeing|well-being|fitness|immunity|सेहत|स्वास्थ्य|बीमार|नींद|तनाव|इलाज)/i.test(
      q
    ) ||
    params.area.toLowerCase().includes('health')
  ) {
    return {
      intent: params.intent,
      area: 'health-general',
      bucket: 'health',
      topicPhrase: {
        en: `steadying ${subjectEn} health, energy, and recovery rhythm`,
        hinglish: `${subjectHinglish} sehat, energy aur daily recovery balance`,
        hi: `${subjectHi} सेहत, ऊर्जा और दैनिक संतुलन`,
      },
      forProfileId: params.forProfileId || 'self',
      profileName: name,
      isMemberTarget: isMember,
      relation,
    };
  }

  // 2) Education / exams / studies
  if (/(exam|study|studies|college|university|degree|admission|school|padhai|scholarship|पढ़ाई|परीक्षा|शिक्षा)/i.test(q)) {
    return {
      intent: params.intent,
      area: 'education',
      bucket: 'education',
      topicPhrase: {
        en: `focusing ${subjectEn} studies, exams, and academic growth`,
        hinglish: `${subjectHinglish} padhai, exams aur academic progress`,
        hi: `${subjectHi} पढ़ाई, परीक्षा और शैक्षणिक प्रगति`,
      },
      forProfileId: params.forProfileId || 'self',
      profileName: name,
      isMemberTarget: isMember,
      relation,
    };
  }

  // 3) Property / real estate ONLY when explicit real-estate / buy-sell-loan intent is present
  if (PROPERTY_INTENT_RE.test(q) || params.area.toLowerCase().includes('prop')) {
    return {
      intent: params.intent,
      area: 'property',
      bucket: 'property',
      topicPhrase: {
        en: 'buying property or making a real-estate commitment',
        hinglish: 'ghar ya property kharidne ke faisle',
        hi: 'घर या संपत्ति खरीदने के निर्णय',
      },
      forProfileId: params.forProfileId || 'self',
      profileName: name,
      isMemberTarget: isMember,
      relation,
    };
  }

  // 4) Travel / relocation / abroad
  if (/(abroad|foreign|visa|relocat|migrate|move\s+city|new\s+city|overseas|विदेश|शहर\s+बदल)/i.test(q)) {
    return {
      intent: params.intent,
      area: 'travel',
      bucket: 'travel',
      topicPhrase: {
        en: 'planning a relocation or overseas move',
        hinglish: 'relocation ya abroad move ke plan',
        hi: 'स्थान परिवर्तन या विदेश अवसर',
      },
      forProfileId: params.forProfileId || 'self',
      profileName: name,
      isMemberTarget: isMember,
      relation,
    };
  }

  // 5) Career / business / switch / promotion
  if (/(business|startup|venture|company|freelanc|vyapar|व्यापार|बिज़नेस|dukaan)/i.test(q)) {
    return {
      intent: params.intent,
      area: 'career',
      bucket: 'career',
      topicPhrase: {
        en: `starting or scaling ${subjectEn} own business`,
        hinglish: 'business ya naya venture shuru karne',
        hi: 'अपना व्यवसाय शुरू करने या बढ़ाने',
      },
      forProfileId: params.forProfileId || 'self',
      profileName: name,
      isMemberTarget: isMember,
      relation,
    };
  }
  if (/(switch|change|leave|resign|new\s+job|naukri\s+badal|नौकरी\s+बदल|जॉब\s+बदल|job\s+change|offer)/i.test(q)) {
    return {
      intent: params.intent,
      area: 'career',
      bucket: 'career',
      topicPhrase: {
        en: 'timing a job switch and picking the right role',
        hinglish: 'job switch aur sahi role chunne ke faisle',
        hi: 'नौकरी बदलने और सही अवसर चुनने',
      },
      forProfileId: params.forProfileId || 'self',
      profileName: name,
      isMemberTarget: isMember,
      relation,
    };
  }
  if (/(promot|appraisal|hike|salary|raise|tarakki|पदोन्नति|इंक्रीमेंट|interview|career|naukri|job|work|करियर|नौकरी)/i.test(q)) {
    return {
      intent: params.intent,
      area: 'career',
      bucket: 'career',
      topicPhrase: {
        en: `growing ${subjectEn} career and timing key work moves`,
        hinglish: `${isMember && name ? `${name} ke` : 'aapke'} career growth aur work moves`,
        hi: `${isMember && name ? `${name} के` : 'आपके'} करियर और कार्यक्षेत्र की प्रगति`,
      },
      forProfileId: params.forProfileId || 'self',
      profileName: name,
      isMemberTarget: isMember,
      relation,
    };
  }

  // 6) Marriage / love / relationships
  if (/(marri|shaadi|shadi|wedding|rishta|शादी|विवाह|रिश्ता)/i.test(q)) {
    return {
      intent: params.intent,
      area: 'marriage',
      bucket: 'marriage',
      topicPhrase: {
        en: 'marriage timing and choosing a lasting match',
        hinglish: 'shaadi ke sahi samay aur rishta final karne',
        hi: 'विवाह के सही समय और जीवनसाथी के चुनाव',
      },
      forProfileId: params.forProfileId || 'self',
      profileName: name,
      isMemberTarget: isMember,
      relation,
    };
  }
  if (/(love|partner|relationship|spouse|husband|wife|boyfriend|girlfriend|breakup|ex|प्यार|रिश्ते)/i.test(q)) {
    return {
      intent: params.intent,
      area: 'relationships',
      bucket: 'marriage',
      topicPhrase: {
        en: `building clarity and trust in ${subjectEn} relationship`,
        hinglish: 'relationship mein clarity aur bharosa banane',
        hi: 'रिश्ते में भरोसा और भावनात्मक तालमेल',
      },
      forProfileId: params.forProfileId || 'self',
      profileName: name,
      isMemberTarget: isMember,
      relation,
    };
  }

  // 7) Money / finances / savings / investments / loans
  if (/(loan|debt|karz|emi|invest|stock|savings|money|wealth|financ|paisa|पैसा|निवेश|कर्ज़|बचत)/i.test(q)) {
    return {
      intent: params.intent,
      area: 'money',
      bucket: 'money',
      topicPhrase: {
        en: 'protecting cash flow and timing financial moves',
        hinglish: 'paise, savings aur financial decision',
        hi: 'पैसों, निवेश और वित्तीय सुरक्षा',
      },
      forProfileId: params.forProfileId || 'self',
      profileName: name,
      isMemberTarget: isMember,
      relation,
    };
  }

  // 8) Family harmony / peace at home
  if (/(family|peace\s+at\s+home|home\s+peace|ghar\s+mein\s+shanti|parivaar|parent|mother|father|sibling|brother|sister|child|baby|परिवार|घर\s+में\s+शांति|माता|पिता|बच्चे)/i.test(q)) {
    return {
      intent: params.intent,
      area: 'family',
      bucket: 'family',
      topicPhrase: {
        en: 'keeping family harmony and shared decisions steady',
        hinglish: 'parivaar ki shanti aur aapsi talmel',
        hi: 'परिवार की शांति और सामंजस्य',
      },
      forProfileId: params.forProfileId || 'self',
      profileName: name,
      isMemberTarget: isMember,
      relation,
    };
  }

  const fallbackBucket = getAreaBucket(params.area);
  return {
    intent: params.intent,
    area: params.area || 'timing',
    bucket: fallbackBucket,
    topicPhrase: {
      en: getAreaPlainLabel(params.area, 'en'),
      hinglish: getAreaPlainLabel(params.area, 'hinglish'),
      hi: getAreaPlainLabel(params.area, 'hi'),
    },
    forProfileId: params.forProfileId || 'self',
    profileName: name,
    isMemberTarget: isMember,
    relation,
  };
}

const LEADING_SECTION_PREFIX_RE =
  /^(?:(?:Bottom\s+line|Overall|In\s+short|Summary|Poora\s+nichod)\s*[:,]\s*|(?:कुल\s+मिलाकर|सारांश)\s*[:,]\s*)+/i;

const SUPERLATIVE_WINDOW_CLAIM_RE =
  /\b(?:steadiest\s+recovery\s+stretch|most\s+supportive\s+stretch|cleanest\s+(?:supportive\s+)?window|strongest\s+window|highest-traction\s+stretch|steadier\s+recovery\s+builds\s+in|sabse\s+(?:clear|supportive|strong|favourable)\s+(?:window|stretch|phase)|सबसे\s+(?:सहायक|अनुकूल|स्पष्ट)\s+चरण)\b/i;

const PROPER_NOUN_SLOT_ALLOWLIST = new Set([
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  'Sun', 'Moon', 'Mars', 'Mercury', 'Jupiter', 'Venus', 'Saturn', 'Rahu', 'Ketu', 'Sade',
  'Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo', 'Libra', 'Scorpio',
  'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces', 'India', 'IST', 'HR', 'CV',
]);

function stripLeadingSectionPrefix(text: string): string {
  const trimmed = (text || '').trim();
  if (!trimmed) return '';
  const stripped = trimmed.replace(LEADING_SECTION_PREFIX_RE, '').trim();
  if (!stripped) return trimmed;
  return stripped.charAt(0).toUpperCase() + stripped.slice(1);
}

function lowerSlotStart(text: string, profileName?: string): string {
  const s = (text || '').trim();
  if (!s) return '';
  const firstWord = s.split(/[\s,.:;!?–—-]+/)[0] || '';
  if (
    PROPER_NOUN_SLOT_ALLOWLIST.has(firstWord) ||
    (profileName && firstWord.toLowerCase() === profileName.trim().toLowerCase()) ||
    /^[A-Z]{2,}$/.test(firstWord)
  ) {
    return s;
  }
  return s.charAt(0).toLowerCase() + s.slice(1);
}

function getCleanTopicNounPhrase(resolvedTopic: ResolvedAskTopic, lang: LanguageCode): string {
  const isMember = resolvedTopic.isMemberTarget;
  const name = resolvedTopic.profileName?.trim();
  const posEn = isMember && name ? `${name}'s` : 'your';
  const rawEn = (resolvedTopic.topicPhrase.en || '').toLowerCase();

  if (lang !== 'en') {
    return resolvedTopic.topicPhrase[lang];
  }
  switch (resolvedTopic.bucket) {
    case 'health':
      return isMember && name ? `${name}'s health and recovery` : 'health and recovery';
    case 'education':
      return `${posEn} studies and exams`;
    case 'property':
      return 'a property purchase';
    case 'travel':
      return 'a relocation or overseas move';
    case 'career':
      if (/business|startup|venture/.test(rawEn)) return `${posEn} business plans`;
      if (/job\s+switch|switch/.test(rawEn)) return 'a job switch';
      return `${posEn} career move`;
    case 'marriage':
      if (resolvedTopic.area === 'relationships') return `${posEn} relationship`;
      return 'marriage plans';
    case 'money':
      return 'financial decisions';
    case 'family':
      return 'home and family harmony';
    default:
      return 'this decision';
  }
}

function ordinal(n: number): string {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return `${n}th`;
}

function cleanSentence(text: string): string {
  const s = (text || '').replace(/\s+/g, ' ').replace(/~/g, '').trim();
  if (!s) return '';
  return /[.!?।]$/.test(s) ? s : `${s}.`;
}

function formatShortDate(isoDate?: string | null): string {
  if (!isoDate) return '';
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return isoDate;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mo = months[Number(m[2]) - 1] ?? m[2];
  return `${Number(m[3])} ${mo} ${m[1]}`;
}

/**
 * Determines whether a question should use the compact v3 short form (sections 0, 2, 7)
 * vs full structured v3 form (sections 0–8).
 */
export function isQuickOrTimingOnlyQuestion(params: {
  question: string;
  intent: AskIntent;
  readingMethod?: string;
  horizon?: QuestionHorizon;
}): boolean {
  const {question, intent, readingMethod, horizon} = params;
  if (
    intent === 'today_lucky' ||
    intent === 'best_day_week' ||
    intent === 'muhurat' ||
    readingMethod === 'muhurat'
  ) {
    return true;
  }
  const q = question.trim().toLowerCase();
  const wordCount = q.split(/\s+/).filter(Boolean).length;
  if (horizon === 'this_week' && wordCount <= 16) {
    return true;
  }
  const isPureQuickTiming =
    wordCount <= 12 &&
    /\b(?:best\s+day|good\s+day|lucky\s+day|which\s+day|kaunsa\s+din|aaj\s+ka\s+din|is\s+today\s+good|shubh\s+muhurat|best\s+time\s+today|when\s+this\s+week|आज\s+का\s+दिन|कौन\s+सा\s+दिन|शुभ\s+मुहूर्त)\b/i.test(
      q
    );
  return isPureQuickTiming;
}

export interface EngineOnlyFallbackParams {
  question: string;
  language: LanguageCode;
  chart: ChartResult;
  timeUnknown: boolean;
  area: string;
  pillar: PillarKey;
  rulesEvaluation: RulesEvaluationResult | null;
  routedPayload: RoutedChartPayload | null;
  twelveMonthTiming: TwelveMonthTimingResult;
  bestDaySlot: string | null;
  horizon: QuestionHorizon;
  profileName: string;
  isMemberTarget: boolean;
  validFactIds: string[];
}

export interface EngineOnlyFallbackAstroResult {
  empathyLine: string;
  timingAnswer: string;
  basedOnLine: string;
  factIds: string[];
  rawElaborate: {
    directAnswer: string;
    chartReading: string;
    whyTiming: string;
    whatItMeansForYou: string;
    whatToDoSteps: Array<{step: string; why: string}>;
    watchOutFor: string;
  };
}

/**
 * Deterministic engine-only fallback built strictly from matched rules + verified chart facts.
 * Guarantees users NEVER hit a dead-end "Couldn't prepare your answer" screen even if all LLM calls fail.
 */
export function buildEngineOnlyFallbackAstro(
  params: EngineOnlyFallbackParams
): EngineOnlyFallbackAstroResult {
  const {
    language,
    chart,
    timeUnknown,
    rulesEvaluation,
    routedPayload,
    twelveMonthTiming,
    bestDaySlot,
    horizon,
    profileName,
    isMemberTarget,
    validFactIds,
  } = params;
  const lang = normalizeLanguage(language);
  const md = chart.dasha.currentMahadasha;
  const ad = chart.dasha.currentAntardasha;
  const moonSign = chart.planets.Moon.sign;
  const moonNak = chart.planets.Moon.nakshatra.name;
  const lagnaSign = chart.ascendant.sign;
  const subjectPrefix = isMemberTarget && profileName
    ? lang === 'hi'
      ? `${profileName} की कुंडली के अनुसार, `
      : lang === 'hinglish'
        ? `${profileName} ke chart ke hisaab se, `
        : `For ${profileName}, `
    : '';

  const topRule = rulesEvaluation?.matchedRules?.[0]?.rule;
  const ruleDirection = rulesEvaluation?.direction ?? 'mixed';
  const explicitGoodWindow =
    twelveMonthTiming.windows.find((w) => w.qualityLabel === 'Good') ?? null;
  const hasExplicitGoodWindow = Boolean(explicitGoodWindow);
  const goodWindow = explicitGoodWindow ?? twelveMonthTiming.windows[0];
  const windowLabel =
    horizon === 'this_week' && bestDaySlot
      ? bestDaySlot
      : explicitGoodWindow?.dateRange || '';

  const ruleInsight =
    topRule
      ? lang === 'hi'
        ? topRule.effect.en
        : lang === 'hinglish'
          ? topRule.effect.hinglish || topRule.effect.en
          : topRule.effect.en
      : '';

  const periodRange = `${formatShortDate(ad.startDate)} – ${formatShortDate(ad.endDate)}`;

  const resolvedFbTopic = resolveAskTopic({
    question: params.question,
    intent: horizon === 'this_week' ? 'best_day_week' : 'general_area',
    area: params.area,
    forProfileId: isMemberTarget ? profileName || 'member' : 'self',
    profileName,
    isMemberTarget,
  });
  const fbBucket = resolvedFbTopic.bucket;
  const fbPronouns = getMemberPronouns({isMemberTarget, question: params.question});
  const adEndMonth = formatMonthYearOnly(ad.endDate);
  const mdRole = getPlanetTopicMeaning(md.lord, fbBucket, lang);
  const winAfterAd = Boolean(
    horizon !== 'this_week' &&
      goodWindow?.dateRange &&
      isWindowStartAfterIsoDate(goodWindow.dateRange, ad.endDate, new Date().getUTCFullYear())
  );

  let empathyLine = '';
  let timingAnswer = '';
  let basedOnLine = '';
  let chartReading = '';
  let whyTiming = '';
  let whatItMeansForYou = '';
  let watchOutFor = '';
  let steps: Array<{step: string; why: string}> = [];

  const localizedFallbackSteps = buildLocalizedPracticalFallbacks({
    lang,
    bucket: fbBucket,
    mdLord: md.lord,
    adLord: ad.lord,
    moonSign,
    bestWindow: windowLabel,
    isMemberTarget,
    profileName,
    pronouns: fbPronouns,
  });
  steps = localizedFallbackSteps.map((s) => ({step: s.action, why: s.chartReason}));

  if (lang === 'hi') {
    const nextSubNote = winAfterAd ? ' (अगली अंतर्दशा शुरू होने के बाद)' : '';
    if (horizon === 'this_week' && bestDaySlot) {
      empathyLine = cleanSentence(
        localizeHindiInlineText(
          `${subjectPrefix}इस सप्ताह सबसे स्पष्ट समय ${bestDaySlot} है। ${md.lord}–${ad.lord} दशा (${adEndMonth} तक) और ${moonSign} चंद्र राशि इस समय स्पष्ट संवाद का समर्थन करते हैं`
        )
      );
      timingAnswer = cleanSentence(
        `दिन के कम-स्पष्ट घंटों में जल्दबाज़ी या अधूरी बात भेजने से बचें`
      );
    } else if (fbBucket === 'health') {
      empathyLine = cleanSentence(
        localizeHindiInlineText(
          `${subjectPrefix}अभी नियमित नींद, हल्की दिनचर्या और ज़रूरत होने पर समय से चिकित्सीय जांच पर ध्यान दें। वर्तमान ${md.lord}–${ad.lord} उप-दशा ${adEndMonth} तक चल रही है`
        )
      );
      timingAnswer = cleanSentence(
        localizeHindiInlineText(
          hasExplicitGoodWindow && windowLabel
            ? `बेहतर ऊर्जा और स्वास्थ्य लय के लिए ${windowLabel}${nextSubNote} सबसे सहायक चरण दिख रहा है`
            : `अगले 6 महीनों में कोई विशेष मज़बूत अनुकूल चरण नहीं दिख रहा है, इसलिए समय की प्रतीक्षा से अधिक नियमित दिनचर्या और समय पर चिकित्सीय देखभाल मायने रखती है`
        )
      );
    } else {
      const stance =
        ruleDirection === 'supportive'
          ? 'सोच-समझकर आगे बढ़ने का समय अनुकूल है'
          : ruleDirection === 'caution'
            ? 'अभी बड़े कदम के बजाय शांत तैयारी रखना बेहतर है'
            : 'पूरी छलांग से पहले शांत तैयारी और तुलना करना बेहतर है';
      empathyLine = cleanSentence(
        localizeHindiInlineText(
          `${subjectPrefix}${stance}। वर्तमान ${md.lord}–${ad.lord} उप-दशा ${adEndMonth} तक है और ${moonSign} चंद्र राशि स्थिर गति का संकेत देती है`
        )
      );
      timingAnswer = cleanSentence(
        localizeHindiInlineText(
          hasExplicitGoodWindow && windowLabel
            ? `मुख्य कदम के लिए ${windowLabel}${nextSubNote} सबसे स्पष्ट और सहायक चरण दिख रहा है`
            : `अगले 6 महीनों में कोई विशेष तेज़ अनुकूल चरण नहीं दिख रहा है, इसलिए शांत तैयारी और नियमित अनुशासन अधिक मायने रखते हैं`
        )
      );
    }
    basedOnLine = timeUnknown
      ? cleanSentence(
          localizeHindiInlineText(
            `आधार: ${moonSign} चंद्र राशि (${moonNak}) और ${md.lord}–${ad.lord} उप-दशा (${adEndMonth} तक); जन्म समय न होने से यह चंद्र-आधारित अनुमान है`
          )
        )
      : cleanSentence(
          localizeHindiInlineText(
            `आधार: ${lagnaSign} लग्न, ${moonSign} चंद्र राशि (${moonNak}) और ${md.lord}–${ad.lord} उप-दशा (${adEndMonth} तक)`
          )
        );
    chartReading = cleanSentence(
      localizeHindiInlineText(
        timeUnknown
          ? `${moonSign} चंद्र राशि और ${md.lord}–${ad.lord} दशा (${mdRole}) इस समय प्राथमिक दिशा तय कर रही है। सटीक भाव-विश्लेषण के लिए जन्म समय जोड़ें`
          : `${lagnaSign} लग्न और ${moonSign} चंद्र राशि के साथ ${md.lord}–${ad.lord} दशा (${mdRole}) सक्रिय है${ruleInsight ? `, मुख्य संकेत: ${ruleInsight}` : ''}`
      )
    );
    whyTiming = cleanSentence(
      localizeHindiInlineText(
        `${ad.lord} उप-दशा ${adEndMonth} तक चल रही है, और ${windowLabel}${nextSubNote} अधिक संतुलित गति देता है`
      )
    );
    whatItMeansForYou = cleanSentence(
      fbBucket === 'health'
        ? `दैनिक विश्राम, समय पर भोजन और चिकित्सक के मार्गदर्शन को प्राथमिकता देने से ऊर्जा स्थिर रहती है`
        : `दबाव में बड़ा फैसला लेने के बजाय लिखित तथ्य, स्पष्ट शर्तें और शांत गति अपनाने से बेहतर परिणाम मिलते हैं`
    );
    watchOutFor = cleanSentence(
      fbBucket === 'health'
        ? `लगातार थकान या नींद की कमी को नज़रअंदाज़ न करें; लक्षण बने रहें तो डॉक्टर से परामर्श लें`
        : `अधूरी जानकारी पर तुरंत प्रतिक्रिया देने या बिना तुलना किए प्रतिबद्धता जताने से बचें`
    );
  } else if (lang === 'hinglish') {
    const nextSubNote = winAfterAd
      ? ` (${isMemberTarget && profileName ? `${profileName} ki ` : ''}agli sub-period shuru hone ke baad)`
      : '';
    if (horizon === 'this_week' && bestDaySlot) {
      empathyLine = cleanSentence(
        `${subjectPrefix}is hafte sabse clear slot ${bestDaySlot} hai — abhi ki ${md.lord}–${ad.lord} sub-period (${adEndMonth} tak) aur ${moonSign} Moon is waqt saaf baatcheet ko support karte hain`
      );
      timingAnswer = cleanSentence(
        `Din ke low-clarity hours mein jaldi ya adhoori detail bhejne se bachein`
      );
    } else if (fbBucket === 'health') {
      empathyLine = cleanSentence(
        `${subjectPrefix}abhi regular neend, halka schedule aur zaroorat ho toh timely doctor checkup par focus karein — chal rahi ${md.lord}–${ad.lord} sub-period ${adEndMonth} tak hai`
      );
      timingAnswer = cleanSentence(
        hasExplicitGoodWindow && windowLabel
          ? `Energy aur recovery steady hone ke liye ${windowLabel}${nextSubNote} sabse supportive stretch dikhta hai`
          : `Agle 6 mahinon mein koi strong supportive window nahi dikhta — timing ka intezaar karne se zyada regular routine aur daily care mayne rakhti hai`
      );
    } else {
      const stance =
        ruleDirection === 'supportive'
          ? 'Soch-samajh kar aage badh sakte hain'
          : ruleDirection === 'caution'
            ? 'Abhi jaldi bade step ke bajay shaant taiyaari better rahegi'
            : 'Abhi full jump ke bajay steady groundwork shuru karein';
      empathyLine = cleanSentence(
        `${subjectPrefix}${stance} — abhi ki ${md.lord}–${ad.lord} sub-period ${adEndMonth} tak chal rahi hai aur ${moonSign} Moon calm pacing ko favour karta hai`
      );
      timingAnswer = cleanSentence(
        hasExplicitGoodWindow && windowLabel
          ? `Main move ke liye ${windowLabel}${nextSubNote} sabse clear aur supportive window dikhta hai`
          : `Agle 6 mahinon mein koi strong supportive window nahi dikhta — steady routine aur shaant taiyaari timing se zyada mayne rakhti hai`
      );
    }
    basedOnLine = timeUnknown
      ? cleanSentence(
          `Basis: ${moonSign} Moon sign (${moonNak}) aur ${md.lord}–${ad.lord} sub-period (${adEndMonth} tak); birth time unknown hone se yeh Moon-chart estimate hai`
        )
      : cleanSentence(
          `Basis: ${lagnaSign} Lagna, ${moonSign} Moon sign (${moonNak}) aur ${md.lord}–${ad.lord} sub-period (${adEndMonth} tak)`
        );
    chartReading = cleanSentence(
      timeUnknown
        ? `${moonSign} Moon sign aur ${md.lord}–${ad.lord} period (${mdRole}) abhi main rhythm set kar rahe hain. Exact birth time add karne par house-level clarity bhi mil jayegi`
        : `${lagnaSign} Lagna aur ${moonSign} Moon sign ke saath ${md.lord}–${ad.lord} period (${mdRole}) active hai${ruleInsight ? ` — key rule signal: ${ruleInsight}` : ''}`
    );
    whyTiming = cleanSentence(
      `${ad.lord} sub-period ${adEndMonth} tak chal raha hai, aur ${windowLabel}${nextSubNote} decision ke liye zyada supportive dikhta hai`
    );
    whatItMeansForYou = cleanSentence(
      fbBucket === 'health'
        ? `Regular neend, light routine aur timely checkup ko priority dene se energy zyada steady rehti hai`
        : `Pressure mein jaldi haan ya na bolne ke bajay clear facts aur steady pace par focus karna zyada faydemand rahega`
    );
    watchOutFor = cleanSentence(
      fbBucket === 'health'
        ? `Lagataar thakaan ya neend ki dikkat ko ignore na karein; symptoms bane rahein toh doctor se zaroor milein`
        : `Half-information par react karne ya pressure mein jaldi commitment dene se bachein`
    );
  } else {
    const nextSubNote = winAfterAd
      ? ` (after ${isMemberTarget ? fbPronouns.pos : 'your'} next sub-period begins)`
      : '';
    if (horizon === 'this_week' && bestDaySlot) {
      empathyLine = cleanSentence(
        `${bestDaySlot} is ${isMemberTarget && profileName ? `${profileName}'s` : 'your'} clearest slot this week — ${isMemberTarget && profileName ? `${fbPronouns.pos}` : 'your'} active ${md.lord}–${ad.lord} sub-period (through ${adEndMonth}) and ${moonSign} Moon support crisp communication then`
      );
      timingAnswer = cleanSentence(
        `Avoid sending rushed or unverified messages during lower-clarity windows earlier in the day`
      );
    } else if (fbBucket === 'health') {
      empathyLine = cleanSentence(
        isMemberTarget && profileName
          ? `Focus on steady sleep, lighter schedules, and a timely medical checkup for ${profileName} right now — ${fbPronouns.pos} active ${md.lord}–${ad.lord} sub-period runs through ${adEndMonth} alongside a ${moonSign} Moon`
          : `Focus on steady sleep, lighter schedules, and a timely medical checkup right now — your active ${md.lord}–${ad.lord} sub-period runs through ${adEndMonth} alongside a ${moonSign} Moon`
      );
      timingAnswer = cleanSentence(
        hasExplicitGoodWindow && windowLabel
          ? `${windowLabel}${nextSubNote} stands out as the most supportive stretch for rebuilding steady energy`
          : `No strong supportive window shows up in the next 6 months — steady daily routine, rest, and timely medical care matter more than waiting on timing`
      );
    } else {
      const stance =
        ruleDirection === 'supportive'
          ? 'Go ahead with care'
          : ruleDirection === 'caution'
            ? 'Wait on any rushed commitment and prepare calmly now'
            : 'Wait on a full move and start quiet groundwork now';
      empathyLine = cleanSentence(
        `${subjectPrefix}${stance} — ${isMemberTarget ? fbPronouns.pos : 'your'} active ${md.lord}–${ad.lord} sub-period runs through ${adEndMonth}, and ${isMemberTarget ? fbPronouns.pos : 'your'} ${moonSign} Moon favours measured pacing`
      );
      timingAnswer = cleanSentence(
        hasExplicitGoodWindow && windowLabel
          ? `${windowLabel}${nextSubNote} stands out as the cleanest upcoming window to act`
          : `No strong supportive window shows up in the next 6 months — steady routine and calm preparation matter more than waiting on timing`
      );
    }
    basedOnLine = timeUnknown
      ? cleanSentence(
          `Based on ${moonSign} Moon (${moonNak}) and ${md.lord}–${ad.lord} sub-period (through ${adEndMonth}); approximate reading without exact birth time`
        )
      : cleanSentence(
          `Based on ${lagnaSign} Lagna, ${moonSign} Moon (${moonNak}), and ${md.lord}–${ad.lord} sub-period (through ${adEndMonth})`
        );
    chartReading = cleanSentence(
      timeUnknown
        ? `${moonSign} Moon and the ${md.lord}–${ad.lord} period (${mdRole}) anchor this reading. Add an exact birth time whenever available for house-level precision`
        : `${lagnaSign} Lagna and ${moonSign} Moon pair with the ${md.lord}–${ad.lord} period (${mdRole})${ruleInsight ? ` — matched chart principle: ${ruleInsight}` : ''}`
    );
    whyTiming = cleanSentence(
      `The ${ad.lord} sub-period runs through ${adEndMonth}, and ${windowLabel}${nextSubNote} offers cleaner footing`
    );
    whatItMeansForYou = cleanSentence(
      fbBucket === 'health'
        ? `Protecting sleep, keeping schedules lighter, and checking physical baselines promptly restores stamina faster than pushing through fatigue`
        : `Measured preparation, written clarity, and pacing key conversations serve far better than forcing an immediate outcome`
    );
    watchOutFor = cleanSentence(
      fbBucket === 'health'
        ? `Do not delay a medical checkup if fatigue or poor sleep persists`
        : `Avoid committing under pressure or skipping written verification during mixed days`
    );
  }

  // Incorporate industry hints cleanly if direction method
  if (routedPayload?.industrySignificationHints?.candidateIndustries?.length) {
    const sectors = routedPayload.industrySignificationHints.candidateIndustries
      .slice(0, 3)
      .map((c) => c.industry)
      .join(', ');
    if (lang === 'en') {
      empathyLine = cleanSentence(
        `${subjectPrefix}your ${md.lord}–${ad.lord} period and ${moonSign} Moon align best with ${sectors}`
      );
    } else if (lang === 'hinglish') {
      empathyLine = cleanSentence(
        `${subjectPrefix}aapki ${md.lord}–${ad.lord} dasha aur ${moonSign} Moon ke hisaab se ${sectors} sabse achhe fit lagte hain`
      );
    } else {
      empathyLine = cleanSentence(
        `${subjectPrefix}आपकी ${md.lord}–${ad.lord} दशा और ${moonSign} चंद्र राशि के अनुसार ${sectors} सबसे अनुकूल क्षेत्र दिखते हैं`
      );
    }
  }

  const factIds = validFactIds.slice(0, 3);
  if (factIds.length === 0) {
    factIds.push('dasha_current', 'moon_sign');
  }

  return {
    empathyLine,
    timingAnswer,
    basedOnLine,
    factIds,
    rawElaborate: {
      directAnswer: empathyLine,
      chartReading,
      whyTiming,
      whatItMeansForYou,
      whatToDoSteps: steps,
      watchOutFor,
    },
  };
}

export interface BuildV3AnswerParams {
  question: string;
  language: LanguageCode;
  intent: AskIntent;
  area: string;
  pillar: PillarKey;
  methodRoute: AskMethodRoute;
  chart: ChartResult;
  timeUnknown: boolean;
  rulesEvaluation: RulesEvaluationResult | null;
  routedPayload: RoutedChartPayload | null;
  twelveMonthTiming: TwelveMonthTimingResult;
  colorTimeline: AskColorTimelineItemUi[];
  empathyLine: string;
  timingAnswer: string;
  practicalStep: string | null;
  watchOutFor: string;
  whatToDoSteps: Array<{step: string; why: string}>;
  followUpQuestions: string[];
  horizon: QuestionHorizon;
  bestDaySlot: string | null;
  profileNinetyDayCells?: FamilyDayCell[];
  profileName: string;
  isMemberTarget: boolean;
  savedContextAnswers?: Record<string, string>;
  engineFallbackUsed?: boolean;
  canonicalTimeline?: CanonicalV3TimelineResult | null;
  resolvedTopic?: ResolvedAskTopic | null;
  allowedContextText?: string;
  relation?: string;
  now?: Date;
}

export interface CanonicalV3TimelineItem {
  dateRange: string;
  status: 'good' | 'prepare' | 'careful';
  startTs: number;
  endTs: number;
}

export interface CanonicalV3TimelineResult {
  items: CanonicalV3TimelineItem[];
  bestWindow: string;
  bestStatus: 'good' | 'prepare' | 'careful';
  includeExactDays: boolean;
}

const MONTH_NAME_TO_IDX: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Parses start and end timestamps for any month/range or day label so phases can always be
 * sorted chronologically and compared accurately across sections.
 */
export function parseWindowDateBounds(
  label: string,
  refYear = 2026
): {startTs: number; endTs: number} | null {
  const s = normalizeHindiMonthsToShortEnglish(label || '').replace(/–|—/g, '-').trim();
  if (!s) return null;

  // Format: "Sat 19 Dec · 11:00 AM – 12:30 PM" or "19 Dec 2026" or "19 Dec"
  const dayFirst = s.match(
    /(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+)?(\d{1,2})\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)(?:\s+(\d{4}))?/i
  );
  if (dayFirst) {
    const day = Number(dayFirst[1]);
    const mo = MONTH_NAME_TO_IDX[dayFirst[2].toLowerCase()];
    const yr = dayFirst[3] ? Number(dayFirst[3]) : refYear;
    if (mo !== undefined && day >= 1 && day <= 31) {
      const ts = Date.UTC(yr, mo, day);
      return {startTs: ts, endTs: ts + 86_400_000 - 1};
    }
  }

  // Format: "Dec 2026 - Jan 2027" or "Jul 2027 - Nov 2027"
  const fullRange = s.match(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{4})\s*(?:-|to|se)\s*(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{4})\b/i
  );
  if (fullRange) {
    const m1 = MONTH_NAME_TO_IDX[fullRange[1].toLowerCase()];
    const y1 = Number(fullRange[2]);
    const m2 = MONTH_NAME_TO_IDX[fullRange[3].toLowerCase()];
    const y2 = Number(fullRange[4]);
    if (m1 !== undefined && m2 !== undefined) {
      return {
        startTs: Date.UTC(y1, m1, 1),
        endTs: Date.UTC(y2, m2 + 1, 0, 23, 59, 59),
      };
    }
  }

  // Format: "Apr-May 2027" or "Feb-Apr 2027" or "July-Nov 2027"
  const sameYearRange = s.match(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s*(?:-|to|se)\s*(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{4})\b/i
  );
  if (sameYearRange) {
    const m1 = MONTH_NAME_TO_IDX[sameYearRange[1].toLowerCase()];
    const m2 = MONTH_NAME_TO_IDX[sameYearRange[2].toLowerCase()];
    const y2 = Number(sameYearRange[3]);
    const y1 = m1 > m2 ? y2 - 1 : y2;
    if (m1 !== undefined && m2 !== undefined) {
      return {
        startTs: Date.UTC(y1, m1, 1),
        endTs: Date.UTC(y2, m2 + 1, 0, 23, 59, 59),
      };
    }
  }

  // Format: "May 2027" or "December 2026"
  const singleMonth = s.match(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{4})\b/i
  );
  if (singleMonth) {
    const m1 = MONTH_NAME_TO_IDX[singleMonth[1].toLowerCase()];
    const y1 = Number(singleMonth[2]);
    if (m1 !== undefined) {
      return {
        startTs: Date.UTC(y1, m1, 1),
        endTs: Date.UTC(y1, m1 + 1, 0, 23, 59, 59),
      };
    }
  }

  return null;
}

function formatMonthRangeLabel(startDate: Date, endDate: Date): string {
  const sm = SHORT_MONTHS[startDate.getUTCMonth()];
  const sy = startDate.getUTCFullYear();
  const em = SHORT_MONTHS[endDate.getUTCMonth()];
  const ey = endDate.getUTCFullYear();
  if (sy === ey && sm === em) return `${sm} ${sy}`;
  if (sy === ey) return `${sm}–${em} ${sy}`;
  return `${sm} ${sy} – ${em} ${ey}`;
}

/**
 * Computes ONE single chronological timeline used across prompts, Short Answer (0),
 * Real Questions (1), Road Ahead (2), Milestones (5), and Overall Reading (7).
 */
export function buildCanonicalV3Timeline(params: {
  chart: ChartResult;
  twelveMonthTiming: TwelveMonthTimingResult;
  colorTimeline?: AskColorTimelineItemUi[];
  profileNinetyDayCells?: FamilyDayCell[];
  includeExactDays: boolean;
  now?: Date;
}): CanonicalV3TimelineResult {
  const {
    chart,
    twelveMonthTiming,
    colorTimeline = [],
    profileNinetyDayCells,
    includeExactDays,
    now = new Date(),
  } = params;
  const refYear = now.getUTCFullYear();

  if (includeExactDays) {
    if (profileNinetyDayCells && profileNinetyDayCells.length >= 3) {
      const items: CanonicalV3TimelineItem[] = profileNinetyDayCells
        .slice(1, 5)
        .map((cell, idx) => {
          const label = `${cell.weekdayShort} ${cell.dateShort} · ${cell.bestSlot}`;
          const parsed = parseWindowDateBounds(cell.dateShort, refYear);
          const startTs = parsed?.startTs ?? now.getTime() + (idx + 1) * 86_400_000;
          return {
            dateRange: label,
            status: cell.status,
            startTs,
            endTs: startTs + 86_400_000 - 1,
          };
        })
        .sort((a, b) => a.startTs - b.startTs);
      const best =
        items.find((i) => i.status === 'good') ??
        items.find((i) => i.status === 'prepare') ??
        items[0];
      return {
        items,
        bestWindow: best?.dateRange ?? '',
        bestStatus: best?.status ?? 'prepare',
        includeExactDays: true,
      };
    }
    // Never fall through to a 12-month timeline for a day-of-week / short-form timing query
    return {
      items: [],
      bestWindow: '',
      bestStatus: 'good',
      includeExactDays: true,
    };
  }

  const rawCandidates: CanonicalV3TimelineItem[] = [];
  const seenKey = new Set<string>();

  const pushCandidate = (dateRange: string, status: 'good' | 'prepare' | 'careful') => {
    const clean = dateRange.replace(/~\s*/g, '').replace(/\s+/g, ' ').trim();
    if (!clean) return;
    // Never include single-day labels in long-form timelines
    if (/^\d{1,2}\s+[A-Za-z]{3}(?:\s+\d{4})?$/.test(clean)) return;
    const bounds = parseWindowDateBounds(clean, refYear);
    if (!bounds) return;
    const key = `${bounds.startTs}:${bounds.endTs}`;
    if (seenKey.has(key)) return;
    seenKey.add(key);
    rawCandidates.push({
      dateRange: clean,
      status,
      startTs: bounds.startTs,
      endTs: bounds.endTs,
    });
  };

  for (const w of twelveMonthTiming.windows ?? []) {
    const status: 'good' | 'prepare' | 'careful' =
      w.qualityLabel === 'Good' ? 'good' : w.qualityLabel === 'Careful' ? 'careful' : 'prepare';
    pushCandidate(w.dateRange, status);
  }

  for (const c of colorTimeline) {
    pushCandidate(c.windowLabel, c.status);
  }

  // If the next Antardasha opens within 10 months and extends past the last collected window,
  // include that upcoming shift window chronologically so post-rollover months (e.g. Jul–Nov 2027) are never missing.
  const nextAd = chart.dasha.nextAntardashas?.[0];
  if (nextAd?.startDate) {
    const adStartMs = new Date(`${nextAd.startDate}T00:00:00Z`).getTime();
    const horizonEndMs = Date.UTC(now.getUTCFullYear() + 1, now.getUTCMonth(), 1);
    const maxEnd = rawCandidates.reduce((acc, item) => Math.max(acc, item.endTs), 0);
    if (
      Number.isFinite(adStartMs) &&
      adStartMs > now.getTime() &&
      adStartMs < horizonEndMs &&
      adStartMs > maxEnd - 15 * 86_400_000
    ) {
      const startMonthDate = new Date(
        Date.UTC(
          new Date(adStartMs).getUTCFullYear(),
          new Date(adStartMs).getUTCMonth() + (new Date(adStartMs).getUTCDate() > 12 ? 1 : 0),
          1
        )
      );
      const endMonthDate = new Date(
        Date.UTC(startMonthDate.getUTCFullYear(), startMonthDate.getUTCMonth() + 4, 1)
      );
      const beneficLords = new Set<PlanetKey>(['Jupiter', 'Venus', 'Mercury', 'Moon']);
      const status: 'good' | 'prepare' = beneficLords.has(nextAd.lord) ? 'good' : 'prepare';
      pushCandidate(formatMonthRangeLabel(startMonthDate, endMonthDate), status);
    }
  }

  // Sort strictly chronologically
  rawCandidates.sort((a, b) => a.startTs - b.startTs || a.endTs - b.endTs);

  // Deduplicate heavily overlapping windows (keep the stronger status or wider range)
  const deduped: CanonicalV3TimelineItem[] = [];
  for (const cand of rawCandidates) {
    const prev = deduped[deduped.length - 1];
    if (prev && cand.startTs <= prev.startTs + 15 * 86_400_000) {
      const rank = (st: 'good' | 'prepare' | 'careful') => (st === 'good' ? 3 : st === 'prepare' ? 2 : 1);
      if (rank(cand.status) > rank(prev.status)) {
        deduped[deduped.length - 1] = cand;
      }
      continue;
    }
    deduped.push(cand);
  }

  // Ensure at least 3 chronological windows if input was sparse
  while (deduped.length < 3) {
    const lastEnd =
      deduped.length > 0
        ? new Date(deduped[deduped.length - 1].endTs + 86_400_000 * 2)
        : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const startM = new Date(Date.UTC(lastEnd.getUTCFullYear(), lastEnd.getUTCMonth(), 1));
    const endM = new Date(Date.UTC(lastEnd.getUTCFullYear(), lastEnd.getUTCMonth() + 2, 1));
    const status: 'good' | 'prepare' | 'careful' =
      deduped.length === 0 ? 'prepare' : deduped.length === 1 ? 'good' : 'careful';
    deduped.push({
      dateRange: formatMonthRangeLabel(startM, endM),
      status,
      startTs: startM.getTime(),
      endTs: Date.UTC(endM.getUTCFullYear(), endM.getUTCMonth() + 1, 0, 23, 59, 59),
    });
  }

  const firstGoodInDeduped = deduped.findIndex((i) => i.status === 'good');
  const finalItems =
    firstGoodInDeduped >= 5
      ? [...deduped.slice(0, 4), deduped[firstGoodInDeduped]]
      : deduped.slice(0, 5);
  const bestItem =
    finalItems.find((i) => i.status === 'good') ??
    finalItems.find((i) => i.status === 'prepare') ??
    finalItems[0];

  return {
    items: finalItems,
    bestWindow: bestItem.dateRange,
    bestStatus: bestItem.status,
    includeExactDays: false,
  };
}

function buildPrecisionQuestionsForArea(
  bucket: TopicBucket,
  language: LanguageCode,
  savedContextAnswers?: Record<string, string>,
  opts?: {timeUnknown?: boolean; isMemberTarget?: boolean; profileName?: string}
): AskV3PrecisionQuestion[] {
  const lang = normalizeLanguage(language);
  const isMember = Boolean(opts?.isMemberTarget);
  const name = (opts?.profileName || '').trim();
  const timeUnknown = Boolean(opts?.timeUnknown);
  const subjEn = isMember && name ? `${name}'s` : 'your';
  const subjHi = isMember && name ? `${name} की` : 'आपकी';
  const subjHinglish = isMember && name ? `${name} ki` : 'aapki';
  const subjKeHinglish = isMember && name ? `${name} ke` : 'aapke';

  const bank: Record<TopicBucket, AskV3PrecisionQuestion[]> = {
    career: [
      {
        id: 'career_stage',
        question:
          lang === 'hi'
            ? `अभी ${subjHi} नौकरी या काम की स्थिति क्या है?`
            : lang === 'hinglish'
              ? `Abhi ${subjHinglish} current work situation kya hai?`
              : `What is ${subjEn} current work situation?`,
        options:
          lang === 'hi'
            ? ['नौकरी में बदलाव सोच रहे हैं', 'ऑफ़र हाथ में है', 'प्रमोशन या ग्रोथ', 'अपना बिज़नेस']
            : lang === 'hinglish'
              ? ['Job switch soch rahe hain', 'Offer haath mein hai', 'Promotion / growth', 'Apna business']
              : ['Exploring a switch', 'Offer in hand', 'Aiming for promotion', 'Running own business'],
      },
      {
        id: 'career_priority',
        question:
          lang === 'hi'
            ? 'अगले 12 महीनों में सबसे ज़रूरी क्या है?'
            : lang === 'hinglish'
              ? 'Agle 12 mahinon mein sabse badi priority kya hai?'
              : 'What matters most over the next 12 months?',
        options:
          lang === 'hi'
            ? ['बेहतर सैलरी', 'स्थिरता और सुकून', 'रोल और सीखना', 'शहर बदलना']
            : lang === 'hinglish'
              ? ['Salary hike', 'Stability & peace', 'Role & learning', 'City change']
              : ['Higher pay', 'Stability & balance', 'Bigger role & learning', 'Relocation'],
      },
    ],
    marriage: [
      {
        id: 'marriage_stage',
        question:
          lang === 'hi'
            ? 'रिश्ते या विवाह की वर्तमान स्थिति क्या है?'
            : lang === 'hinglish'
              ? 'Abhi relationship ya shaadi ka stage kya hai?'
              : 'Where are things right now?',
        options:
          lang === 'hi'
            ? ['नए रिश्ते देख रहे हैं', 'बातचीत चल रही है', 'पार्टनर के साथ हैं', 'विवाहित हैं']
            : lang === 'hinglish'
              ? ['Proposals dekh rahe hain', 'Baat chal rahi hai', 'In a relationship', 'Married']
              : ['Exploring proposals', 'In active talks', 'In a relationship', 'Married'],
      },
      {
        id: 'marriage_blocker',
        question:
          lang === 'hi'
            ? 'सबसे बड़ा सवाल या अड़चन क्या लग रही है?'
            : lang === 'hinglish'
              ? 'Sabse bada sawaal ya blocker kya lag raha hai?'
              : 'What feels like the biggest open question?',
        options:
          lang === 'hi'
            ? ['सही समय', 'परिवार की सहमति', 'आपसी समझ', 'करियर और शहर']
            : lang === 'hinglish'
              ? ['Sahi timing', 'Family alignment', 'Mutual clarity', 'Career & city']
              : ['Right timing', 'Family alignment', 'Mutual clarity', 'Work & location'],
      },
    ],
    money: [
      {
        id: 'money_goal',
        question:
          lang === 'hi'
            ? 'इस समय पैसे से जुड़ा मुख्य लक्ष्य क्या है?'
            : lang === 'hinglish'
              ? 'Abhi money se juda main goal kya hai?'
              : 'What is the main financial priority right now?',
        options:
          lang === 'hi'
            ? ['आय बढ़ाना', 'कर्ज़ / EMI घटाना', 'घर या बड़ी खरीद', 'बचत बढ़ाना']
            : lang === 'hinglish'
              ? ['Income badhana', 'Debt / EMI kam karna', 'Property / big purchase', 'Savings build karna']
              : ['Grow income', 'Reduce debt / EMI', 'Home / big purchase', 'Build steady savings'],
      },
      {
        id: 'money_horizon',
        question:
          lang === 'hi'
            ? 'इस फैसले के लिए समयसीमा क्या है?'
            : lang === 'hinglish'
              ? 'Is decision ke liye target time window kya hai?'
              : 'What timeframe are you planning for?',
        options:
          lang === 'hi'
            ? ['3 महीने के भीतर', '6–12 महीने', '1–2 साल']
            : lang === 'hinglish'
              ? ['3 mahine ke andar', '6–12 mahine', '1–2 saal']
              : ['Within 3 months', '6–12 months', '1–2 years'],
      },
    ],
    property: [
      {
        id: 'property_goal',
        question:
          lang === 'hi'
            ? 'संपत्ति से जुड़ा मुख्य निर्णय क्या है?'
            : lang === 'hinglish'
              ? 'Property se juda main decision kya hai?'
              : 'What property move are you considering?',
        options:
          lang === 'hi'
            ? ['खुद रहने के लिए घर', 'निवेश के लिए प्रॉपर्टी', 'संपत्ति बेचना', 'रिनोवेशन / शिफ्टिंग']
            : lang === 'hinglish'
              ? ['Self-use home buy', 'Investment property', 'Property sell karna', 'Renovation / shift']
              : ['Home to live in', 'Investment property', 'Selling a property', 'Renovating or shifting'],
      },
      {
        id: 'property_horizon',
        question:
          lang === 'hi'
            ? 'आप कितने समय में यह कदम उठाना चाहते हैं?'
            : lang === 'hinglish'
              ? 'Aap kitne time mein yeh move plan kar rahe hain?'
              : 'What timeline are you aiming for?',
        options:
          lang === 'hi'
            ? ['3 महीने के भीतर', '6–12 महीने', '1–2 साल']
            : lang === 'hinglish'
              ? ['3 mahine ke andar', '6–12 mahine', '1–2 saal']
              : ['Within 3 months', '6–12 months', '1–2 years'],
      },
    ],
    health: [
      {
        id: 'health_focus',
        question:
          lang === 'hi'
            ? `${subjHi} सेहत में अभी मुख्य ध्यान किस बात पर है?`
            : lang === 'hinglish'
              ? `${subjHinglish} sehat mein abhi main focus kis baat par hai?`
              : `What is the main wellness focus for ${isMember && name ? name : 'you'} right now?`,
        options:
          lang === 'hi'
            ? ['नींद और ऊर्जा', 'तनाव संतुलन', 'नियमित दिनचर्या', 'स्वास्थ्य सुधार']
            : lang === 'hinglish'
              ? ['Neend aur energy', 'Stress balance', 'Daily routine', 'Recovery aur rest']
              : ['Sleep & energy', 'Stress balance', 'Daily routine', 'Steady recovery'],
      },
      {
        id: 'health_support',
        question:
          lang === 'hi'
            ? 'क्या अभी कोई नियमित दिनचर्या या चिकित्सीय परामर्श चल रहा है?'
            : lang === 'hinglish'
              ? 'Kya abhi koi regular routine ya doctor follow-up chal raha hai?'
              : 'Is there an ongoing routine or doctor follow-up in place?',
        options:
          lang === 'hi'
            ? ['हाँ, नियमित चल रहा है', 'शुरू करने की योजना है', 'बस सामान्य सावधानी']
            : lang === 'hinglish'
              ? ['Haan, regular chal raha hai', 'Shuru karne ka plan hai', 'Bas general care']
              : ['Yes, regularly', 'Planning to start', 'Just general wellness'],
      },
    ],
    family: [
      {
        id: 'family_focus',
        question:
          lang === 'hi'
            ? 'परिवार में इस समय सबसे अहम विषय क्या है?'
            : lang === 'hinglish'
              ? 'Parivaar mein abhi sabse important topic kya hai?'
              : 'What matters most at home right now?',
        options:
          lang === 'hi'
            ? ['आपसी संवाद और शांति', 'बुज़ुर्गों की देखभाल', 'बच्चों के फैसले', 'साझा जिम्मेदारियाँ']
            : lang === 'hinglish'
              ? ['Aapsi samvad aur shanti', 'Elders ki care', 'Children ke decisions', 'Shared responsibilities']
              : ['Calm communication', 'Caring for elders', 'Decisions for children', 'Shared household plans'],
      },
      {
        id: 'family_horizon',
        question:
          lang === 'hi'
            ? 'यह विषय कितने समय से चल रहा है?'
            : lang === 'hinglish'
              ? 'Yeh topic kitne samay se chal raha hai?'
              : 'How long has this been on your mind?',
        options:
          lang === 'hi'
            ? ['हाल ही में शुरू हुआ', 'कुछ महीनों से', 'लंबे समय से']
            : lang === 'hinglish'
              ? ['Haal hi mein shuru hua', 'Kuch mahinon se', 'Lambe samay se']
              : ['Just came up', 'A few months', 'Longer term'],
      },
    ],
    education: [
      {
        id: 'edu_stage',
        question:
          lang === 'hi'
            ? `${subjHi} पढ़ाई या परीक्षा का मुख्य लक्ष्य क्या है?`
            : lang === 'hinglish'
              ? `${subjHinglish} padhai ya exam ka main target kya hai?`
              : `What is the main study goal for ${isMember && name ? name : 'you'}?`,
        options:
          lang === 'hi'
            ? ['प्रतियोगी परीक्षा', 'बोर्ड / कॉलेज परीक्षा', 'उच्च शिक्षा / विदेश', 'नया कौशल सीखना']
            : lang === 'hinglish'
              ? ['Competitive exam', 'Board / college exam', 'Higher studies / abroad', 'New skill / certification']
              : ['Competitive exam', 'School / college exam', 'Higher studies', 'New skill or certification'],
      },
      {
        id: 'edu_horizon',
        question:
          lang === 'hi'
            ? 'मुख्य परीक्षा या प्रवेश कब है?'
            : lang === 'hinglish'
              ? 'Main exam ya admission kab schedule hai?'
              : 'When is the key exam or application deadline?',
        options:
          lang === 'hi'
            ? ['अगले 3 महीनों में', '3–6 महीनों में', '6–12 महीनों में']
            : lang === 'hinglish'
              ? ['Agle 3 mahinon mein', '3–6 mahinon mein', '6–12 mahinon mein']
              : ['Within 3 months', 'In 3–6 months', 'In 6–12 months'],
      },
    ],
    travel: [
      {
        id: 'travel_goal',
        question:
          lang === 'hi'
            ? 'यह यात्रा या स्थान परिवर्तन किस उद्देश्य से है?'
            : lang === 'hinglish'
              ? 'Yeh relocation ya travel kis purpose se plan ho raha hai?'
              : 'What is the main reason for the move or travel?',
        options:
          lang === 'hi'
            ? ['नौकरी / करियर', 'उच्च शिक्षा', 'परिवार के साथ बसना', 'छोटी यात्रा']
            : lang === 'hinglish'
              ? ['Job / career', 'Higher studies', 'Family ke saath shift', 'Short travel']
              : ['Work or career', 'Higher studies', 'Family relocation', 'Short trip'],
      },
      {
        id: 'travel_horizon',
        question:
          lang === 'hi'
            ? 'अपेक्षित समयसीमा क्या है?'
            : lang === 'hinglish'
              ? 'Expected timeline kya hai?'
              : 'What timeframe are you aiming for?',
        options:
          lang === 'hi'
            ? ['3 महीने के भीतर', '6–12 महीने', '1–2 साल']
            : lang === 'hinglish'
              ? ['3 mahine ke andar', '6–12 mahine', '1–2 saal']
              : ['Within 3 months', '6–12 months', '1–2 years'],
      },
    ],
    default: [
      {
        id: 'decision_urgency',
        question:
          lang === 'hi'
            ? 'यह निर्णय कितनी जल्दी लेना है?'
            : lang === 'hinglish'
              ? 'Yeh decision kitni jaldi lena hai?'
              : 'How soon do you need to decide?',
        options:
          lang === 'hi'
            ? ['इसी महीने', 'अगले 3–6 महीने', 'बस आगे की तैयारी']
            : lang === 'hinglish'
              ? ['Isi mahine', 'Agle 3–6 mahine', 'Bas aage ki planning']
              : ['This month', 'Next 3–6 months', 'Planning ahead'],
      },
      ...(timeUnknown
        ? [
            {
              id: 'decision_focus',
              question:
                lang === 'hi'
                  ? `${subjKeHinglish ? 'मुख्य' : ''} प्राथमिकता अभी क्या है?`
                  : lang === 'hinglish'
                    ? `${subjKeHinglish} liye abhi sabse badi priority kya hai?`
                    : `What feels like the top priority for ${isMember && name ? name : 'you'} right now?`,
              options:
                lang === 'hi'
                  ? ['स्थिरता बनाए रखना', 'सही समय का इंतज़ार', 'नया कदम उठाना']
                  : lang === 'hinglish'
                    ? ['Stability banaye rakhna', 'Sahi timing ka wait', 'Naya step lena']
                    : ['Protecting stability', 'Waiting for the right window', 'Taking a fresh step'],
            },
          ]
        : [
            {
              id: 'birth_time_note',
              question:
                lang === 'hi'
                  ? 'क्या जन्म समय का सटीक रिकॉर्ड उपलब्ध है?'
                  : lang === 'hinglish'
                    ? `Kya ${isMember && name ? `${name} ka` : 'aapka'} exact birth time record available hai?`
                    : `How exact is ${subjEn} birth time on file?`,
              options:
                lang === 'hi'
                  ? ['अस्पताल का सटीक समय', 'लगभग 15–30 मिनट', 'समय पक्का नहीं']
                  : lang === 'hinglish'
                    ? ['Exact hospital time', 'Approx 15–30 mins', 'Time sure nahi hai']
                    : ['Exact hospital time', 'Within 15–30 mins', 'Approximate / unsure'],
            },
          ]),
    ],
  };

  const rawPool = bank[bucket] ?? bank.default;
  // NEVER ask "How exact is the birth time?" when birth time is already marked unknown (A8)
  const pool = timeUnknown ? rawPool.filter((q) => q.id !== 'birth_time_note') : rawPool;
  const unanswered = pool.filter((q) => !savedContextAnswers?.[q.id]);
  return (unanswered.length >= 2 ? unanswered : pool).slice(0, 3);
}

const TECHNICAL_RULE_LEAK_RE =
  /\b(kp\s+reader|kp\b|golden\s+rule|krishnamurti|sub-?lord|cuspal?|bhukti|significator|pratyantardasha|dashamsha|navamsha|saptamsha|chaturthamsha|placidus|parashari|amatyakaraka|atmakaraka|d-?9|d-?10|d-?7|d-?4)\b|\bH?\d{1,2}\/\d{1,2}(?:\/\d{1,2})?\b/i;

const DUPLICATED_CONNECT_PHRASE_RE = /\b([^\s.;:]{3,}(?:,?\s+[^\s.;:]{2,}){1,8})\s+(?:ko|with|to|को)\s+\1\b/i;

const ROAD_AHEAD_JARGON_RE =
  /\b(dasha|mahadasha|antardasha|bhukti|sub-period|nakshatra|lagna|ascendant|rashi|transit|cusp|sub-lord|significator|planet|mercury|venus|mars|jupiter|saturn|rahu|ketu|sun\s+in|moon\s+in|aries|taurus|gemini|cancer|leo|virgo|libra|scorpio|sagittarius|capricorn|aquarius|pisces|\d{1,2}(?:st|nd|rd|th)\s+house|भाव|नक्षत्र|दशा|महादशा|अंतर्दशा|गोचर|लग्न)\b/i;

const PINPOINTED_CALENDAR_DAY_RE =
  /\b(?:(?:today|tomorrow|aaj|kal),?\s+(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(?:3[01]|[12]\d|0?[1-9])(?!\d)|(?:3[01]|[12]\d|0?[1-9])(?!\d)\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?))|(?:Mon(?:day)?|Tue(?:sday)?|Wed(?:nesday)?|Thu(?:rsday)?|Fri(?:day)?|Sat(?:urday)?|Sun(?:day)?),?\s+(?:3[01]|[12]\d|0?[1-9])(?!\d)\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)|(?:3[01]|[12]\d|0?[1-9])(?!\d)\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)(?:\s+\d{4})?|(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(?:3[01]|[12]\d|0?[1-9])(?:st|nd|rd|th)?(?!\d)(?:,\s*\d{4})?)\b/gi;

const LONG_FORM_MONTH_YEAR_WINDOW_RE =
  /\b(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{4}\s*(?:–|—|-|to|se)\s*(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{4}|(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s*(?:–|—|-|to|se)\s*(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{4}|(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{4})\b/gi;

const BARE_DAY_MONTH_DATE_RE =
  /\b(?:(?:3[01]|[12]\d|0?[1-9])(?!\d)\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)|(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(?:3[01]|[12]\d|0?[1-9])(?:st|nd|rd|th)?(?!\d))\b/i;

const BEFORE_WINDOW_CUE_RE =
  /\b(?:before|ahead\s+of)\s+(?:the\s+)?|se\s+pehle\b|से\s+पहले/i;

function hasBeforeActiveWindowPhrase(text: string, now: Date, refYear: number): boolean {
  if (!text || !BEFORE_WINDOW_CUE_RE.test(text)) return false;
  const nowMonthStartUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const wins = extractMonthYearWindowsFromText(text);
  for (const w of wins) {
    const bounds = parseWindowDateBounds(w, refYear);
    if (bounds && bounds.startTs <= nowMonthStartUtc && nowMonthStartUtc <= bounds.endTs) {
      return true;
    }
  }
  return false;
}

function formatMonthYearOnly(dateStr: string): string {
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr || '');
  if (iso) {
    const idx = Math.max(0, Math.min(11, Number(iso[2]) - 1));
    return `${SHORT_MONTHS[idx]} ${iso[1]}`;
  }
  const dmy = /^\d{1,2}\s+([A-Z][a-z]{2})\s+(\d{4})$/.exec((dateStr || '').trim());
  if (dmy) {
    return `${dmy[1]} ${dmy[2]}`;
  }
  return dateStr;
}

function formatDayMonthYear(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate || '');
  if (!m) return isoDate;
  const idx = Math.max(0, Math.min(11, Number(m[2]) - 1));
  const day = Number(m[3]);
  return `${day} ${SHORT_MONTHS[idx]} ${m[1]}`;
}

function scrubPinpointedDaysFromLongFormText(
  text: string,
  lang: LanguageCode,
  bestWindowLabel?: string
): string {
  if (!text || !text.trim()) return text;
  let out = text;

  const fallbackPhaseLabel = bestWindowLabel
    ? bestWindowLabel
    : lang === 'hi'
      ? 'आने वाले अनुकूल चरण'
      : lang === 'hinglish'
        ? 'agle supportive window'
        : 'your upcoming supportive window';

  // Replace "today, December 18" / "tomorrow, December 19" cleanly
  out = out.replace(
    /\b(?:today|tomorrow),?\s+(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(?:3[01]|[12]\d|0?[1-9])(?:st|nd|rd|th)?(?!\d)(?:,\s*\d{4})?|(?:3[01]|[12]\d|0?[1-9])(?!\d)\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)(?:\s+\d{4})?)\b/gi,
    lang === 'hi' ? 'इस चरण में' : lang === 'hinglish' ? 'is phase mein' : 'right now'
  );

  // Strip day-first dates like "19 Dec", "Sat 19 Dec · 11:00 AM – 12:30 PM", "16 Jun 2027"
  out = out.replace(
    /(?:(?:on|by|from|around|starting|before|until|ahead of)\s+)?(?:(?:Mon(?:day)?|Tue(?:sday)?|Wed(?:nesday)?|Thu(?:rsday)?|Fri(?:day)?|Sat(?:urday)?|Sun(?:day)?),?\s+)?\b(?:3[01]|[12]\d|0?[1-9])(?!\d)\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)(?:\s+\d{4})?(?:\s*[·•–-]\s*\d{1,2}:\d{2}\s*[AP]M(?:\s*[–-]\s*\d{1,2}:\d{2}\s*[AP]M)?)?/gi,
    (match) => {
      const ym = match.match(
        /(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{4})/i
      );
      const prefix = /^(on|by|from|around|starting|before|until|ahead of)\s+/i.exec(match)?.[1];
      const cleanPrefix = prefix && prefix.toLowerCase() === 'on' ? 'in ' : prefix ? `${prefix} ` : '';
      if (ym) {
        return `${cleanPrefix}${ym[1].slice(0, 3)} ${ym[2]}`;
      }
      return `${cleanPrefix}${fallbackPhaseLabel}`;
    }
  );

  // Strip month-first day dates like "December 18", "Dec 19, 2026" — NEVER matching "May 2027" thanks to (?!\d)
  out = out.replace(
    /(?:(?:on|by|from|around|starting|before|until|ahead of)\s+)?\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(?:3[01]|[12]\d|0?[1-9])(?:st|nd|rd|th)?(?!\d)(?:,\s*\d{4})?/gi,
    (match) => {
      const ym = match.match(
        /(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(?:3[01]|[12]\d|0?[1-9])(?:st|nd|rd|th)?,\s*(\d{4})/i
      );
      const prefix = /^(on|by|from|around|starting|before|until|ahead of)\s+/i.exec(match)?.[1];
      const cleanPrefix = prefix && prefix.toLowerCase() === 'on' ? 'in ' : prefix ? `${prefix} ` : '';
      if (ym) {
        return `${cleanPrefix}${ym[1].slice(0, 3)} ${ym[2]}`;
      }
      return `${cleanPrefix}${fallbackPhaseLabel}`;
    }
  );

  // Clean up any double prepositions, stray punctuation, and ensure first letter is capitalized
  out = out
    .replace(/\b(in|on|until|before|ahead of)\s+in\s+/gi, '$1 ')
    .replace(/\b(mein)\s+(se\s+pehle|ke|mein)\b/gi, '$2')
    .replace(/\(\s*\)/g, '')
    .replace(/\s+([.,;!?])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (out && /^[a-z]/.test(out)) {
    out = out.charAt(0).toUpperCase() + out.slice(1);
  }

  return out;
}

export function extractMonthYearWindowsFromText(text: string): string[] {
  if (!text) return [];
  const normalized = normalizeHindiMonthsToShortEnglish(text);
  const matches = normalized.match(LONG_FORM_MONTH_YEAR_WINDOW_RE) ?? [];
  return Array.from(new Set(matches.map((m) => m.replace(/\s+/g, ' ').trim())));
}

function isWindowCoveredByRoadAhead(
  windowText: string,
  roadAhead: AskV3RoadAheadPhase[],
  refYear = 2026
): boolean {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/–|—/g, '-')
      .replace(/\bto\b|\bse\b/g, '-')
      .replace(/\s+/g, ' ')
      .trim();

  const targetNorm = norm(windowText);
  if (roadAhead.some((p) => norm(p.dateRange) === targetNorm || norm(p.dateRange).includes(targetNorm))) {
    return true;
  }

  const targetBounds = parseWindowDateBounds(windowText, refYear);
  if (!targetBounds) return false;
  const targetLen = Math.max(1, targetBounds.endTs - targetBounds.startTs);

  // Check single phase overlap OR combined coverage across roadAhead phases
  let coveredMs = 0;
  for (const p of roadAhead) {
    const pb = parseWindowDateBounds(p.dateRange, refYear);
    if (!pb) continue;
    const overlapStart = Math.max(targetBounds.startTs, pb.startTs);
    const overlapEnd = Math.min(targetBounds.endTs, pb.endTs);
    if (overlapEnd >= overlapStart) {
      coveredMs += overlapEnd - overlapStart;
      // Single-month reference contained inside a phase counts as covered
      if (targetBounds.startTs >= pb.startTs && targetBounds.endTs <= pb.endTs) {
        return true;
      }
    }
  }
  return coveredMs / targetLen >= 0.7;
}

function scrubEnglishHinglishLeak(text: string): string {
  return text
    .replace(/\bAchha\s+samay\b/gi, 'Supportive')
    .replace(/\bTaiyaari\b/gi, 'Prepare')
    .replace(/\bSambhal\s+kar\b/gi, 'Careful');
}

function ensureTargetLanguageLine(
  text: string,
  fallback: string,
  lang: LanguageCode
): string {
  const cleaned = cleanSentence(lang === 'en' ? scrubEnglishHinglishLeak(text) : text);
  if (!cleaned) return cleanSentence(fallback);
  if (TECHNICAL_RULE_LEAK_RE.test(cleaned)) return cleanSentence(fallback);
  const check = validateModelOutputLanguage(cleaned, lang);
  return check.valid ? cleaned : cleanSentence(fallback);
}

function deduplicateWindowStrings(text: string): string {
  if (!text) return '';
  let out = text;
  // Collapse duplicated range strings like "Dec 2026 – Feb 2027 – Dec 2026 – Feb 2027"
  const monthWin =
    '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)(?:\\s+\\d{4})?(?:\\s*[–—-]\\s*(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\\s+\\d{4})?';
  const dupWinRe = new RegExp(`\\b(${monthWin})\\s*[–—-]\\s*\\1\\b`, 'gi');
  out = out.replace(dupWinRe, '$1');
  // Collapse exact duplicated day slots like "Mon 21 Dec · 10:30 AM – 12:00 PM" repeated right next to itself
  out = out.replace(/(\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+\d{1,2}\s+[A-Za-z]{3}\s*·\s*\d{1,2}:\d{2}\s*[AP]M\s*[–-]\s*\d{1,2}:\d{2}\s*[AP]M)(?:\s*[–—,;]\s*\1)+/gi, '$1');
  return out.replace(/\s{2,}/g, ' ').trim();
}

export interface InventedFactStripResult {
  cleaned: string;
  strippedFacts: string[];
}

const INVENTED_FACT_CHECKS: Array<{
  tag: string;
  claimRe: RegExp;
  allowedRe: RegExp;
}> = [
  {
    tag: 'invented_career_offer',
    claimRe:
      /(?:you\s+have\s+a\s+new\s+(?:career\s+|job\s+|external\s+)?offer|your\s+(?:new|external)\s+offer|offer\s+in\s+hand|email\s+(?:hr|the\s+hiring\s+recruiter)[^.!?।]*|fixed\s+component\s+breakdown|0\s*[–-]\s*3\s+years?\s+(?:of\s+)?experience)/i,
    allowedRe: /\b(offer|recruiter|hr|0[\s–-]3\s*yr|fixed\s+component|variable\s+pay)\b/i,
  },
  {
    tag: 'invented_relationship_status',
    claimRe:
      /\b(?:since\s+you\s+are\s+(?:married|single|divorced)|as\s+a\s+(?:married|single)\s+person|your\s+(?:husband|wife|spouse|fianc[eé]|boyfriend|girlfriend))\b/i,
    allowedRe: /\b(married|single|divorced|husband|wife|spouse|partner|fianc|boyfriend|girlfriend|shaadi|patni|pati)\b/i,
  },
  {
    tag: 'invented_children',
    claimRe: /\b(?:your\s+(?:son|daughter|children|kids|baby)|as\s+a\s+parent\s+of)\b/i,
    allowedRe: /\b(son|daughter|child|children|kid|kids|baby|beta|beti|bacch|बच्च)\b/i,
  },
  {
    tag: 'invented_debt_loan',
    claimRe: /\b(?:your\s+(?:current|existing|heavy)\s+(?:debt|emi|loan|mortgage))\b/i,
    allowedRe: /\b(debt|emi|loan|mortgage|karz|कर्ज़)\b/i,
  },
  {
    tag: 'invented_medical_condition',
    claimRe: /\b(?:your\s+(?:chronic\s+illness|diabetes|thyroid|surgery|diagnosis|medication))\b/i,
    allowedRe: /\b(chronic|diabetes|thyroid|surgery|diagnosis|medication|doctor|illness)\b/i,
  },
  {
    tag: 'presupposed_career_stage',
    claimRe:
      /\b(?:schedule\s+final\s+interviews|target\s+final-round\s+interviews|final-round\s+interviews|lock\s+in\s+written\s+offer\s+terms|negotiate\s+role\s+scope\s+and\s+compensation|before\s+resigning|handing\s+in\s+(?:a\s+|your\s+)?(?:formal\s+)?resignation|hand\s+in\s+(?:a\s+|your\s+)?(?:formal\s+)?resignation|formal\s+resignation|submitting\s+(?:a\s+|your\s+)?resignation|put(?:ting)?\s+in\s+(?:your\s+)?papers|double-check\s+notice\s+period\s+terms|notice\s+period\s+terms|fixed\s+salary\s+details|without\s+a\s+written\s+appointment\s+letter|written\s+appointment\s+letter|burning\s+bridges\s+during\s+handover|rushing\s+an\s+exit|final\s+interviews\s+schedule\s+karein|salary\s+negotiate\s+karein)\b/i,
    allowedRe:
      /\b(interview|interviewing|offer|resign|resigning|notice\s+period|handover|appointment\s+letter|negotiate|salary\s+offer)\b/i,
  },
];

const CONDITIONAL_CAREER_STAGE_RE =
  /\b(?:if\s+(?:an?\s+|the\s+)?(?:concrete\s+)?offer|if\s+you(?:'re|\s+are)\s+(?:already\s+)?(?:interviewing|holding|considering|evaluating|in\s+discussions)|if\s+a\s+concrete\s+role|once\s+(?:an?\s+)?offer|when\s+(?:an?\s+)?offer|agar\s+(?:koi\s+)?(?:concrete\s+)?offer|agar\s+aap\s+pehle\s+se)\b|यदि\s+(?:कोई\s+)?(?:ठोस\s+)?(?:ऑफ़र|अवसर)|यदि\s+आप\s+पहले\s+से/i;

export function stripInventedPersonalFacts(
  text: string,
  allowedContextText: string
): InventedFactStripResult {
  if (!text || !text.trim()) return {cleaned: text, strippedFacts: []};
  const allowed = (allowedContextText || '').toLowerCase();
  const strippedFacts: string[] = [];
  const sentences = text.split(/(?<=[.!?।])\s+/);
  const kept: string[] = [];

  for (const sentence of sentences) {
    let badTag: string | null = null;
    for (const rule of INVENTED_FACT_CHECKS) {
      if (rule.claimRe.test(sentence) && !rule.allowedRe.test(allowed)) {
        // Conditional phrasing ("If an offer comes through, confirm notice period before resigning") is allowed!
        if (rule.tag === 'presupposed_career_stage' && CONDITIONAL_CAREER_STAGE_RE.test(sentence)) {
          continue;
        }
        badTag = rule.tag;
        break;
      }
    }
    if (badTag) {
      strippedFacts.push(badTag);
    } else {
      kept.push(sentence);
    }
  }

  return {
    cleaned: kept.join(' ').replace(/\s{2,}/g, ' ').trim(),
    strippedFacts: Array.from(new Set(strippedFacts)),
  };
}

function buildChartFactors(params: {
  chart: ChartResult;
  timeUnknown: boolean;
  resolvedTopic: ResolvedAskTopic;
  language: LanguageCode;
  rulesEvaluation: RulesEvaluationResult | null;
  pronouns?: MemberPronouns;
}): {
  factors: AskV3ChartFactor[];
  watchOutFactor: AskV3ChartFactor;
  hasSignalConflict: boolean;
} {
  const {chart, timeUnknown, resolvedTopic, language, rulesEvaluation} = params;
  const lang = normalizeLanguage(language);
  const area = resolvedTopic.area;
  const bucket = resolvedTopic.bucket;
  const isMember = resolvedTopic.isMemberTarget;
  const name = resolvedTopic.profileName;
  const pr =
    params.pronouns ??
    getMemberPronouns({isMemberTarget: isMember, relation: resolvedTopic.relation});

  // Use name ONCE per factor, then pronoun (he/his, she/her, they/their) to eliminate awkward repetition (Round 2 #8)
  const posNameEn = isMember && name ? `${name}'s` : 'your';
  const posNameCapEn = isMember && name ? `${name}'s` : 'Your';
  const posProEn = isMember ? pr.pos : 'your';
  const subjProEn = isMember ? pr.subj : 'you';
  const verbSteadyEn = isMember && pr.verbS ? 'steadies' : 'steady';
  const posKaHinglish = isMember && name ? `${name} ka` : 'aapka';
  const posKeHinglish = isMember && name ? `${name} ke` : 'aapke';
  const posUnkaHinglish = isMember ? 'unka' : 'aapka';
  const posUnkeHinglish = isMember ? 'unke' : 'aapke';
  const posKaHi = isMember && name ? `${name} का` : 'आपका';
  const posKeHi = isMember && name ? `${name} के` : 'आपके';
  const posUnkaHi = isMember ? 'उनका' : 'आपका';
  const posUnkeHi = isMember ? 'उनके' : 'आपके';

  const md = chart.dasha.currentMahadasha;
  const ad = chart.dasha.currentAntardasha;
  const moon = chart.planets.Moon;
  const targetHouses = AREA_HOUSES_MAP[area] ?? AREA_HOUSES_MAP[bucket] ?? [10, 11, 1, 7];
  const areaLabel = getAreaPlainLabel(area, lang);
  // Strip repeated member name inside focusCue so we don't repeat a member name multiple times in one factor
  const rawFocusCue = resolvedTopic.topicPhrase[lang];
  const focusCue =
    isMember && name
      ? rawFocusCue
          .replace(new RegExp(`\\b${name}'s\\b`, 'gi'), posProEn)
          .replace(new RegExp(`${name}\\s+की`, 'gi'), 'उनकी')
          .replace(new RegExp(`${name}\\s+के`, 'gi'), 'उनके')
          .replace(new RegExp(`${name}\\s+का`, 'gi'), 'उनका')
          .replace(new RegExp(`\\b${name}\\s+ki\\b`, 'gi'), 'unki')
          .replace(new RegExp(`\\b${name}\\s+ke\\b`, 'gi'), 'unke')
          .replace(new RegExp(`\\b${name}\\s+ka\\b`, 'gi'), 'unka')
      : rawFocusCue;
  const factors: AskV3ChartFactor[] = [];

  const moonRole = getPlanetTopicMeaning('Moon', bucket, lang);
  const mdRole = getPlanetTopicMeaning(md.lord, bucket, lang);
  const adRole = getPlanetTopicMeaning(ad.lord, bucket, lang);

  // Factor 1: Moon sign (+ house only if birth time known)
  const moonTech = timeUnknown
    ? lang === 'hi'
      ? `${moon.sign} राशि में चंद्रमा (${moon.nakshatra.name} नक्षत्र)`
      : lang === 'hinglish'
        ? `${moon.sign} Moon sign (${moon.nakshatra.name} Nakshatra)`
        : `Moon in ${moon.sign} (${moon.nakshatra.name} Nakshatra)`
    : lang === 'hi'
      ? `${moon.sign} राशि में चंद्रमा, ${posKeHi} ${moon.house}वें भाव में (${moon.nakshatra.name})`
      : lang === 'hinglish'
        ? `${moon.sign} Moon, ${posKeHinglish} ${ordinal(moon.house)} house mein (${moon.nakshatra.name})`
        : `Moon in ${moon.sign} in ${posNameEn} ${ordinal(moon.house)} house (${moon.nakshatra.name})`;
  const moonPlain = timeUnknown
    ? lang === 'hi'
      ? `यह दिखाता है कि ${isMember && name ? name : 'आप'} दबाव में रोज़मर्रा की लय कैसे संभालते हैं (${moonRole})।`
      : lang === 'hinglish'
        ? `Yeh batata hai ki ${isMember && name ? name : 'aap'} pressure mein apna daily rhythm kaise handle karte hain (${moonRole}).`
        : `This describes ${posNameEn} day-to-day rhythm and how ${subjProEn} ${verbSteadyEn} energy under stress (${moonRole}).`
    : lang === 'hi'
      ? `यह ${posUnkeHi} ${HOUSE_PLAIN_DOMAIN[moon.house]?.hi ?? 'जीवन क्षेत्र'} से मानसिक लय को जोड़ता है।`
      : lang === 'hinglish'
        ? `Yeh ${posUnkeHinglish} mental rhythm ko ${HOUSE_PLAIN_DOMAIN[moon.house]?.hinglish ?? 'is area'} se jodta hai.`
        : `Links ${posProEn} emotional focus directly to ${HOUSE_PLAIN_DOMAIN[moon.house]?.en ?? 'this life area'}.`;
  const moonWhy =
    bucket === 'health'
      ? lang === 'hi'
        ? `${focusCue} में ${moon.sign} चंद्रमा नियमित नींद और शांत दिनचर्या को सबसे अहम बनाता है।`
        : lang === 'hinglish'
          ? `${focusCue} mein ${moon.sign} Moon regular neend aur calm pacing ko sabse zaroori banata hai.`
          : `For ${focusCue}, ${posProEn} ${moon.sign} Moon makes steady sleep and pacing essential.`
      : lang === 'hi'
        ? `${focusCue} में ${moon.sign} चंद्रमा टिकाऊ गति और दबाव का फ़र्क़ दिखाता है।`
        : lang === 'hinglish'
          ? `${focusCue} mein ${moon.sign} Moon batata hai kaunsa pace sustainable hai aur kahan pressure galti karwata hai.`
          : `For ${focusCue}, ${posProEn} ${moon.sign} Moon separates sustainable pacing from burnout.`;
  const moonMeans =
    bucket === 'health'
      ? lang === 'hi'
        ? `नियमित नींद से दिन की थकान सबसे जल्दी घटती है।`
        : lang === 'hinglish'
          ? `Sleep rhythm fix karne se thakaan jaldi kam hoti hai.`
          : `Steady bedtime lifts daytime energy fastest.`
      : lang === 'hi'
        ? `शांत तुलना के बाद लिया कदम अधिक टिकता है।`
        : lang === 'hinglish'
          ? `Calm comparison ke baad liya step zyada tikta hai.`
          : `Calm comparison beats reacting to urgency.`;
  factors.push({
    technicalLine: moonTech,
    plainTranslation: moonPlain,
    whyItMatters: moonWhy,
    whatThisMeansForYou: moonMeans,
  });

  // Factor 2: Active Mahadasha lord placement (never citing house if timeUnknown)
  const mdPlanet = chart.planets[md.lord];
  if (mdPlanet) {
    const mdEndMonth = formatMonthYearOnly(md.endDate);
    const mdTech = timeUnknown
      ? lang === 'hi'
        ? `${md.lord} ${mdPlanet.sign} राशि में (वर्तमान महादशा स्वामी)`
        : lang === 'hinglish'
          ? `${md.lord} ${mdPlanet.sign} mein (active Mahadasha lord)`
          : `${md.lord} in ${mdPlanet.sign} (active Mahadasha lord)`
      : lang === 'hi'
        ? `${md.lord} ${mdPlanet.sign} राशि में, ${posKeHi} ${mdPlanet.house}वें भाव में (वर्तमान महादशा स्वामी)`
        : lang === 'hinglish'
          ? `${md.lord} ${mdPlanet.sign} mein, ${posKeHinglish} ${ordinal(mdPlanet.house)} house mein (active Mahadasha lord)`
          : `${md.lord} in ${mdPlanet.sign} in ${posNameEn} ${ordinal(mdPlanet.house)} house (active Mahadasha lord)`;
    const mdPlain =
      lang === 'hi'
        ? `यह मुख्य जीवन-अध्याय ${mdRole} पर प्रभाव डालता है।`
        : lang === 'hinglish'
          ? `${isMember && name ? `${name} ka` : 'Aapka'} chal raha main chapter ${mdRole} ko shape karta hai.`
          : `${posNameCapEn} main life chapter shapes ${mdRole}.`;
    const mdWhy =
      bucket === 'health'
        ? lang === 'hi'
          ? `${mdEndMonth} तक सक्रिय ${md.lord} महादशा में ${mdRole} को संतुलित रखने से थकान जल्दी काबू में आती है।`
          : lang === 'hinglish'
            ? `${mdEndMonth} tak active ${md.lord} Mahadasha mein ${mdRole} ko steady rakhne se thakaan jaldi control hoti hai.`
            : `Through ${mdEndMonth}, ${posProEn} ${md.lord} period ties recovery to ${mdRole}.`
        : lang === 'hi'
          ? `${mdEndMonth} तक सक्रिय ${md.lord} महादशा ${focusCue} में ${mdRole} से जुड़े कदमों को बल देती है।`
          : lang === 'hinglish'
            ? `${mdEndMonth} tak active ${md.lord} Mahadasha ${focusCue} mein ${mdRole} par tike steps ko support deti hai.`
            : `Through ${mdEndMonth}, ${posProEn} ${md.lord} period backs ${focusCue} via ${mdRole}.`;
    const mdMeans =
      bucket === 'health'
        ? lang === 'hi'
          ? `छोटी दैनिक आदतें और जांच ऊर्जा टिकाती हैं।`
          : lang === 'hinglish'
            ? `Daily meals, rest aur checkups stamina banate hain.`
            : `Steady habits and checkups beat occasional bursts.`
        : lang === 'hi'
          ? `ठोस तैयारी और स्पष्ट रिकॉर्ड से परिणाम साफ़ दिखते हैं।`
          : lang === 'hinglish'
            ? `Solid proof of work is daur mein best response deta hai.`
            : `Documented groundwork outweighs hurried moves now.`;
    factors.push({
      technicalLine: mdTech,
      plainTranslation: mdPlain,
      whyItMatters: mdWhy,
      whatThisMeansForYou: mdMeans,
    });
  }

  // Factor 3: Relevant house / lord (if time known) OR Antardasha lord (if time unknown)
  if (!timeUnknown) {
    const primaryHouseNum = targetHouses[0] ?? 10;
    const houseObj = chart.houses.find((h) => h.house === primaryHouseNum);
    const houseLord = houseObj?.lord;
    const lordPos = houseLord ? chart.planets[houseLord] : null;
    if (houseObj && houseLord && lordPos) {
      const isOwnHouse = lordPos.house === primaryHouseNum;
      const primaryDomain = HOUSE_PLAIN_DOMAIN[primaryHouseNum];
      const placedDomain = HOUSE_PLAIN_DOMAIN[lordPos.house];
      const hTech = isOwnHouse
        ? lang === 'hi'
          ? `${primaryHouseNum}वें भाव का स्वामी ${houseLord}, अपने ही ${primaryHouseNum}वें भाव (${lordPos.sign}) में`
          : lang === 'hinglish'
            ? `${ordinal(primaryHouseNum)} house (${houseObj.sign}) ka lord ${houseLord} apne hi ${ordinal(primaryHouseNum)} house mein`
            : `${ordinal(primaryHouseNum)} house (${houseObj.sign}) lord ${houseLord} placed in its own ${ordinal(primaryHouseNum)} house`
        : lang === 'hi'
          ? `${primaryHouseNum}वें भाव का स्वामी ${houseLord}, ${lordPos.sign} में (${posKeHi} ${lordPos.house}वें भाव में)`
          : lang === 'hinglish'
            ? `${ordinal(primaryHouseNum)} house (${houseObj.sign}) ka lord ${houseLord}, ${lordPos.sign} mein (${posKeHinglish} ${ordinal(lordPos.house)} house)`
            : `${ordinal(primaryHouseNum)} house (${houseObj.sign}) lord ${houseLord} in ${lordPos.sign} in ${posNameEn} ${ordinal(lordPos.house)} house`;
      const hPlain = isOwnHouse
        ? lang === 'hi'
          ? `इस भाव का स्वामी अपने ही स्थान में स्थित है — यानी ${primaryDomain?.hi ?? 'इस विषय'} को स्वाभाविक मज़बूती मिलती है।`
          : lang === 'hinglish'
            ? `Yeh lord apne hi house mein baitha hai — matlab ${primaryDomain?.hinglish ?? 'is area'} ko natural aur self-supported strength milti hai.`
            : `With this ruler sitting in its own house, ${primaryDomain?.en ?? 'this focus area'} carries natural, self-supported stability.`
        : lang === 'hi'
          ? `यह ${primaryDomain?.hi ?? 'मुख्य क्षेत्र'} को ${placedDomain?.hi ?? 'व्यावहारिक दिनचर्या'} से जोड़ता है।`
          : lang === 'hinglish'
            ? `Yeh ${primaryDomain?.hinglish ?? 'is area'} ko ${placedDomain?.hinglish ?? 'steady routine'} ke saath connect karta hai.`
            : `This connects ${primaryDomain?.en ?? 'this focus area'} directly with ${placedDomain?.en ?? 'steady everyday habits'}.`;
      const hWhy = isOwnHouse
        ? lang === 'hi'
          ? `${focusCue} में ${houseLord} की स्वराशि स्थिति दिखाती है कि नियमित और आत्मनिर्भर प्रयास ही सबसे मज़बूत परिणाम देंगे।`
          : lang === 'hinglish'
            ? `${focusCue} ke liye ${houseLord} ka apne hi house mein hona dikhata hai ki steady consistency aur direct care sabse zyada kaam aayegi.`
            : `For ${focusCue}, ${houseLord} sitting in its own house means steady, self-driven habits outperform waiting on outside fixes.`
        : lang === 'hi'
          ? `${focusCue} में प्रगति ${houseLord} के ${lordPos.sign} स्थान के कारण ${placedDomain?.hi ?? 'व्यावहारिक प्रयास'} के रास्ते से खुलती है।`
          : lang === 'hinglish'
            ? `${focusCue} mein actual progress ${houseLord} (${lordPos.sign}) ki wajah se ${placedDomain?.hinglish ?? 'practical consistency'} ke zariye khulti hai.`
            : `For ${focusCue}, ${houseLord} placed in ${lordPos.sign} routes the clearest improvement through ${placedDomain?.en ?? 'steady daily consistency'}.`;
      const hMeans =
        bucket === 'health'
          ? lang === 'hi'
            ? `हल्की दैनिक गति और समयबद्ध जांच से सेहत स्थिर रहती है।`
            : lang === 'hinglish'
              ? `Roz ka light movement aur timely checkup recovery steady rakhta hai.`
              : `Consistent light movement and a timely checkup lift energy cleanly.`
          : lang === 'hi'
            ? `स्पष्ट शर्तों और अपनी पहल से बेहतर अवसर खुलते हैं।`
            : lang === 'hinglish'
              ? `Apni initiative aur clear criteria se strong options khulte hain.`
              : `Self-driven outreach and clear criteria unlock stronger options.`;
      factors.push({
        technicalLine: hTech,
        plainTranslation: hPlain,
        whyItMatters: hWhy,
        whatThisMeansForYou: hMeans,
      });
    }
  } else {
    const adPlanet = chart.planets[ad.lord];
    if (adPlanet && ad.lord !== md.lord) {
      const adEndMonth = formatMonthYearOnly(ad.endDate);
      factors.push({
        technicalLine:
          lang === 'hi'
            ? `${ad.lord} ${adPlanet.sign} राशि में (वर्तमान अंतर्दशा स्वामी)`
            : lang === 'hinglish'
              ? `${ad.lord} ${adPlanet.sign} mein (active Antardasha lord)`
              : `${ad.lord} in ${adPlanet.sign} (active Antardasha lord)`,
        plainTranslation:
          lang === 'hi'
            ? `यह उप-अवधि ${adRole} को आगे लाती है।`
            : lang === 'hinglish'
              ? `Yeh current sub-period ${adRole} ko highlight karta hai.`
              : `This sub-period puts ${adRole} front and center right now.`,
        whyItMatters:
          bucket === 'health'
            ? lang === 'hi'
              ? `${adEndMonth} तक चलने वाली ${ad.lord} की यह अंतर्दशा ${adRole} को प्राथमिकता देने पर सबसे बेहतर सुधार दिखाती है।`
              : lang === 'hinglish'
                ? `${adEndMonth} tak chal rahi ${ad.lord} sub-period ${adRole} ko priority dene par sabse achha steady recovery support deti hai.`
                : `Running until ${adEndMonth}, ${posProEn} ${ad.lord} sub-period responds best when ${adRole} come first each day.`
            : lang === 'hi'
              ? `${adEndMonth} तक ${ad.lord} की यह उप-अवधि ${focusCue} में ${adRole} से जुड़े निकटतम सुधार खोलती है।`
              : lang === 'hinglish'
                ? `${adEndMonth} tak ${ad.lord} ka sub-period ${focusCue} mein ${adRole} ke through near-term shifts bana raha hai.`
                : `Running until ${adEndMonth}, ${posProEn} ${ad.lord} sub-period drives near-term shifts in ${focusCue} via ${adRole}.`,
        whatThisMeansForYou:
          bucket === 'health'
            ? lang === 'hi'
              ? `अगले कुछ महीनों में आराम और नियमित जांच को सबसे ऊपर रखने से ऊर्जा जल्दी संभलेगी।`
              : lang === 'hinglish'
                ? `Agle kuch mahinon mein rest aur regular checkups ko top par rakhne se energy jaldi sambhlegi.`
                : `Over the next few months, putting rest and basic checkups first steadies day-to-day energy quickest.`
            : lang === 'hi'
              ? `अगले कुछ महीनों में छोटे और स्पष्ट कदम उठाना बड़े अचानक बदलाव से अधिक असरदार रहेगा।`
              : lang === 'hinglish'
                ? `Agle kuch mahinon mein chhote, clear aur verified steps lena achanak bade leap se zyada effective rahega.`
                : `Over the next few months, measured, well-verified moves outperform forcing an abrupt leap.`,
      });
    }
  }

  // Factor 4: Matched rules-engine signal translated into 100% layperson language
  const positiveRules = (rulesEvaluation?.matchedRules ?? []).filter(
    (m) => m.rule.polarity === 'positive'
  );
  const cautionRules = (rulesEvaluation?.matchedRules ?? []).filter(
    (m) => m.rule.polarity === 'caution'
  );
  const matchedPositiveRule = positiveRules[0] ?? null;
  const cautionRule = cautionRules[0] ?? null;

  if (matchedPositiveRule && factors.length < 4) {
    const multiSignal = positiveRules.length >= 2;
    const rawCandidate =
      lang === 'hinglish'
        ? matchedPositiveRule.rule.effect.hinglish || matchedPositiveRule.rule.effect.en
        : lang === 'en'
          ? matchedPositiveRule.rule.effect.en
          : '';
    const layFallback =
      lang === 'hi'
        ? `${multiSignal ? 'दो स्वतंत्र कुंडली संकेत' : 'कुंडली का प्रमुख संकेत'} दिखाते हैं कि ${areaLabel} के लिए अभी व्यावहारिक समर्थन सक्रिय है।`
        : lang === 'hinglish'
          ? `${multiSignal ? 'Do alag chart signals' : `${posKeHinglish} chart ka main signal`} dikhate hain ki ${areaLabel} ke liye abhi practical support active hai.`
          : `${multiSignal ? 'Two independent chart signals' : `A supporting signal in ${posNameEn} chart`} agree that ${areaLabel} is actively supported right now.`;
    const candidateClean =
      rawCandidate &&
      !TECHNICAL_RULE_LEAK_RE.test(rawCandidate) &&
      (!timeUnknown || !HOUSE_MENTION_RE.test(rawCandidate)) &&
      !isMember
        ? ensureTargetLanguageLine(rawCandidate, layFallback, lang)
        : layFallback;

    factors.push({
      technicalLine:
        lang === 'hi'
          ? `${multiSignal ? 'दो स्वतंत्र कुंडली संकेत' : 'कुंडली का सहायक संकेत'} — ${areaLabel} सक्रिय`
          : lang === 'hinglish'
            ? `${multiSignal ? 'Do independent chart signals' : 'Supporting chart signal'} — ${areaLabel} active hai`
            : `${multiSignal ? 'Two independent chart signals' : 'Supporting chart alignment'} — ${areaLabel} active now`,
      plainTranslation: candidateClean,
      whyItMatters:
        lang === 'hi'
          ? `${focusCue} के लिए ${md.lord}–${ad.lord} समय और कुंडली के ${multiSignal ? 'एकाधिक' : 'सहायक'} संकेत एक दिशा में हैं।`
          : lang === 'hinglish'
            ? `${focusCue} ke liye ${md.lord}–${ad.lord} daur aur chart ke ${multiSignal ? 'do alag' : 'supporting'} signals ek taraf hone se sahi window mein steady progress milti hai.`
            : `Because ${multiSignal ? 'multiple independent chart signals' : 'this supporting alignment'} agree with ${posProEn} ${md.lord}–${ad.lord} period, steady steps around ${focusCue} gain clearer traction.`,
      whatThisMeansForYou:
        lang === 'hi'
          ? `अच्छे चरण में उठाया गया ठोस कदम अपेक्षा से अधिक सहज प्रतिक्रिया लाता है।`
          : lang === 'hinglish'
            ? `Supportive window mein uthaya gaya focused step kam friction ke saath clear result deta hai.`
            : `Focused action inside the supportive stretch meets noticeably less resistance than forcing timing early.`,
    });
  }

  const hasSadeSati = Boolean(
    chart.transits?.sadeSati?.active && chart.transits.sadeSati.currentPhase !== 'none'
  );
  const hasSignalConflict = Boolean(
    (matchedPositiveRule && cautionRule) ||
      rulesEvaluation?.direction === 'mixed' ||
      (matchedPositiveRule && hasSadeSati) ||
      (cautionRule && rulesEvaluation?.direction === 'supportive')
  );

  // Topic-aware watch-out line (health gets rest/doctor wording, NEVER contract/terms/legal negotiation)
  const saturnTransit = chart.transits?.planets?.find((p) => p.planet === 'Saturn');
  let watchOutFactor: AskV3ChartFactor;

  const cautionLayFallback =
    bucket === 'health'
      ? lang === 'hi'
        ? `${focusCue} में थकान या अनियमित दिनचर्या से बचें; लक्षण बने रहने पर योग्य डॉक्टर से परामर्श सबसे सुरक्षित कदम है।`
        : lang === 'hinglish'
          ? `${focusCue} mein overexertion aur irregular routine se bachein; koi persistent symptom ho toh qualified doctor se checkup zaroor karwayein.`
          : `For ${focusCue}, avoid overexertion and irregular sleep; check in promptly with a qualified doctor for any persistent symptoms.`
      : lang === 'hi'
        ? `${focusCue} में यह प्रतिसंतुलित संकेत देरी या अतिरिक्त जांच की ज़रूरत दिखाता है; अंतिम कदम से पहले सभी तथ्य शांत मन से जांचें।`
        : lang === 'hinglish'
          ? `${focusCue} mein yeh counter-signal thodi delay ya friction dikhata hai — final step se pehle saare facts aur backup plan zaroor verify karein.`
          : `For ${focusCue}, this counter-signal points to occasional delays or friction — verify key details and keep a calm backup ready before committing.`;

  const cautionSafeWhy = (() => {
    if (!cautionRule || bucket === 'health' || isMember) return null;
    const raw =
      lang === 'hinglish'
        ? cautionRule.rule.effect.hinglish || cautionRule.rule.effect.en
        : lang === 'en'
          ? cautionRule.rule.effect.en
          : '';
    if (!raw || TECHNICAL_RULE_LEAK_RE.test(raw) || (timeUnknown && HOUSE_MENTION_RE.test(raw))) {
      return cautionLayFallback;
    }
    return ensureTargetLanguageLine(raw, cautionLayFallback, lang);
  })();

  if (hasSadeSati && chart.transits?.sadeSati) {
    watchOutFactor = {
      technicalLine:
        lang === 'hi'
          ? `शनि गोचर: साढ़े साती (${chart.transits.sadeSati.currentPhase}) — ${saturnTransit?.currentSign ?? ''} में शनि`
          : lang === 'hinglish'
            ? `Saturn transit: Sade Sati (${chart.transits.sadeSati.currentPhase} phase) — ${saturnTransit?.currentSign ?? ''} mein`
            : `Saturn transit: Sade Sati (${chart.transits.sadeSati.currentPhase} phase) in ${saturnTransit?.currentSign ?? 'current sign'}`,
      plainTranslation:
        bucket === 'health'
          ? lang === 'hi'
            ? 'यह कोई डर की बात नहीं, बल्कि शरीर को पर्याप्त विश्राम और नियमित दिनचर्या देने का संकेत है।'
            : lang === 'hinglish'
              ? 'Yeh darne ki baat nahi hai — bas body aur mind ko thoda zyada rest, regular sleep aur gentle pace chahiye.'
              : 'This is not bad luck — it simply asks for extra rest, steady sleep, and unhurried daily pacing.'
          : lang === 'hi'
            ? 'यह कोई डर की बात नहीं, बल्कि धीमी और अनुशासित प्रगति की परीक्षा का दौर है।'
            : lang === 'hinglish'
              ? 'Yeh darne ki baat nahi hai — bas har cheez thoda zyada patience aur discipline maangti hai.'
              : 'This is not bad luck — it simply asks for extra patience, clear checks, and realistic timelines.',
      whyItMatters:
        cautionSafeWhy ??
        (bucket === 'health'
          ? cautionLayFallback
          : lang === 'hi'
            ? `साढ़े साती के दौरान ${focusCue} में जल्दबाज़ी या अधूरी तैयारी से देरी बढ़ सकती है; धैर्य और स्पष्ट जांच से काम सधेगा।`
            : lang === 'hinglish'
              ? `Sade Sati ke dauran ${focusCue} mein shortcut ya jaldi commitment friction badha sakti hai; steady prep aur patience se kaam niklega.`
              : `During Sade Sati, rushing ${getCleanTopicNounPhrase(resolvedTopic, 'en')} invites avoidable friction; steady pacing and thorough checks protect ${posProEn} outcome.`),
    };
  } else if (saturnTransit) {
    const satTech = timeUnknown
      ? lang === 'hi'
        ? `शनि का ${saturnTransit.currentSign} राशि में गोचर`
        : lang === 'hinglish'
          ? `Saturn ka ${saturnTransit.currentSign} mein transit`
          : `Saturn transiting ${saturnTransit.currentSign}`
      : lang === 'hi'
        ? `शनि का ${saturnTransit.currentSign} राशि में गोचर (${posKeHi} ${saturnTransit.currentNatalHouse}वें भाव में)`
        : lang === 'hinglish'
          ? `Saturn ka ${saturnTransit.currentSign} mein transit (${posKeHinglish} ${ordinal(saturnTransit.currentNatalHouse)} house mein)`
          : `Saturn transiting ${saturnTransit.currentSign} through ${posNameEn} ${ordinal(saturnTransit.currentNatalHouse)} house`;
    watchOutFactor = {
      technicalLine: satTech,
      plainTranslation:
        bucket === 'health'
          ? lang === 'hi'
            ? 'शनि का गोचर शरीर और दिनचर्या में अनुशासन व पर्याप्त आराम की मांग करता है।'
            : lang === 'hinglish'
              ? 'Saturn transit body aur routine mein steady discipline aur proper rest maangta hai.'
              : 'Saturn slows surface pace so recovery, rest, and steady habits stay protected.'
          : lang === 'hi'
            ? 'शनि का गोचर गति को थोड़ा धीमा करके गुणवत्ता और मज़बूती की जांच करता है।'
            : lang === 'hinglish'
              ? 'Saturn transit speed ko thoda slow karke strong foundation aur patience test karta hai.'
              : 'Saturn slows surface speed so foundations stay solid rather than rushed.',
      whyItMatters:
        cautionSafeWhy ??
        (bucket === 'health'
          ? cautionLayFallback
          : lang === 'hi'
            ? `${saturnTransit.currentSign} में शनि का गोचर ${focusCue} में हर विवरण, समयसीमा और विकल्प की शांति से जांच ज़रूरी बनाता है।`
            : lang === 'hinglish'
              ? `${saturnTransit.currentSign} mein Saturn ka transit ${focusCue} mein har detail, timeline aur backup buffer double-check karna zaroori banata hai.`
              : `Saturn's transit through ${saturnTransit.currentSign} tests weak assumptions in ${focusCue}, so verify details and timelines patiently.`),
    };
  } else {
    const rahuPos = chart.planets.Rahu;
    watchOutFactor = {
      technicalLine: timeUnknown
        ? lang === 'hi'
          ? `राहु ${rahuPos.sign} राशि में`
          : lang === 'hinglish'
            ? `Rahu ${rahuPos.sign} sign mein`
            : `Rahu in ${rahuPos.sign}`
        : lang === 'hi'
          ? `राहु ${rahuPos.sign} राशि में (${posKeHi} ${rahuPos.house}वें भाव में)`
          : lang === 'hinglish'
            ? `Rahu ${rahuPos.sign} mein (${posKeHinglish} ${ordinal(rahuPos.house)} house mein)`
            : `Rahu in ${rahuPos.sign} in ${posNameEn} ${ordinal(rahuPos.house)} house`,
      plainTranslation:
        lang === 'hi'
          ? 'राहु तेज़ बदलाव और बेचैनी जगा सकता है, इसलिए शांत गति बनाए रखना सहायक होता है।'
          : lang === 'hinglish'
            ? 'Rahu jaldi badlaav ya restlessness badha sakta hai, isliye steady pace rakhna helpful hota hai.'
            : 'Rahu can amplify urgency and restlessness, making calm pacing especially valuable.',
      whyItMatters:
        cautionSafeWhy ??
        (bucket === 'health'
          ? cautionLayFallback
          : lang === 'hi'
            ? `${rahuPos.sign} में राहु ${focusCue} में जल्दबाज़ी जगा सकता है, इसलिए तथ्य जांचे बिना बड़ा कदम न उठाएं।`
            : lang === 'hinglish'
              ? `${rahuPos.sign} mein Rahu ${focusCue} mein jaldi jump karne ki urgency laa sakta hai — ground reality check ke bina bada move mat lock karein.`
              : `Rahu in ${rahuPos.sign} can stir urgency around ${focusCue}, so verify ground facts before locking in a big step.`),
    };
  }

  // Ensure watchOutFactor always includes a concise question-tied plain-language takeaway
  if (!watchOutFactor.whatThisMeansForYou) {
    watchOutFactor.whatThisMeansForYou =
      bucket === 'health'
        ? lang === 'hi'
          ? `लगातार थकान न टालें — आराम बढ़ाएं और जांच कराएं।`
          : lang === 'hinglish'
            ? `Lagaataar thakaan ignore na karein — rest aur checkup karwayein.`
            : `Don't ignore lingering fatigue — rest early and check basic markers.`
        : lang === 'hi'
          ? `बड़े कदम से पहले समयसीमा और शर्तें लिखित जांच लें।`
          : lang === 'hinglish'
            ? `Bade step se pehle timeline aur terms verify karein.`
            : `Verify terms and timelines in writing before committing.`;
  }

  const selectedFactors =
    !timeUnknown && factors.length >= 3 ? [factors[0], factors[2]] : factors.slice(0, 2);
  return {factors: selectedFactors, watchOutFactor, hasSignalConflict};
}

interface PhaseCopyTemplate {
  phaseNames: {en: string[]; hinglish: string[]; hi: string[]};
  whatToDo: {en: string[]; hinglish: string[]; hi: string[]};
  whatToWatch: {en: string[]; hinglish: string[]; hi: string[]};
}

const PHASE_COPY_BY_AREA_AND_STATUS: Record<
  string,
  Record<'good' | 'prepare' | 'careful', PhaseCopyTemplate>
> = {
  career: {
    good: {
      phaseNames: {
        en: ['Supportive move window', 'Visibility & momentum phase', 'Career growth window'],
        hinglish: ['Strong move window', 'Visibility aur momentum phase', 'Career growth phase'],
        hi: ['अवसर और बदलाव का चरण', 'प्रगति और पहचान का चरण', 'विकास और विस्तार का चरण'],
      },
      whatToDo: {
        en: [
          'Start focused conversations, share measurable results, and actively explore stronger roles or broader scope.',
          'Reach out to trusted contacts, present your key wins clearly, and weigh serious options side by side.',
          'If you are already in discussions or receive a concrete role proposal, verify scope, growth path, and written details before making any shift.',
        ],
        hinglish: [
          'Focused conversations shuru karein, apne measurable wins share karein aur stronger roles ya scope explore karein.',
          'Trusted contacts se connect karein, apna track record clearly rakhein aur serious options ko side-by-side compare karein.',
          'Agar aap pehle se baat kar rahe hain ya concrete role samne aata hai, toh role scope, timeline aur written details verify karke hi agla step lein.',
        ],
        hi: [
          'लक्षित बातचीत शुरू करें, अपनी ठोस उपलब्धियां साझा करें और बेहतर भूमिका या कार्यक्षेत्र के विकल्प तलाशें।',
          'भरोसेमंद संपर्कों से जुड़ें, अपना कार्य अनुभव स्पष्ट रखें और गंभीर विकल्पों की शांत तुलना करें।',
          'यदि आप पहले से चर्चा में हैं या नया ठोस अवसर सामने आता है, तो भूमिका और लिखित विवरण स्पष्ट होने के बाद ही अंतिम निर्णय लें।',
        ],
      },
      whatToWatch: {
        en: [
          'Do not chase a bigger title without checking team stability and real decision-making authority.',
          'Avoid rushing any career move before expectations, growth path, and role clarity are confirmed in writing.',
          'Avoid splitting energy across too many unrelated directions; stay focused on your top two paths.',
        ],
        hinglish: [
          'Sirf bade title ke chakkar mein team stability aur actual role clarity check karna mat bhoolein.',
          'Jab tak expectations, growth path aur role clarity written mein confirm na ho, jaldi move karne se bachein.',
          'Ek saath bahut saare unrelated options mein energy mat bikhrayein; top 2 directions par tickein.',
        ],
        hi: [
          'केवल बड़े पदनाम के लिए टीम की स्थिरता और वास्तविक कार्यक्षेत्र की जांच करना न भूलें।',
          'जब तक अपेक्षाएं, विकास पथ और भूमिका लिखित रूप में स्पष्ट न हों, जल्दबाज़ी में बदलाव न करें।',
          'एक साथ कई असंबद्ध दिशाओं में ऊर्जा न बिखेरें; केवल दो सर्वश्रेष्ठ विकल्पों पर टिके रहें।',
        ],
      },
    },
    prepare: {
      phaseNames: {
        en: ['Positioning & prep phase', 'Network & research phase', 'Skill & leverage phase'],
        hinglish: ['Positioning aur taiyaari phase', 'Network aur research phase', 'Skill aur leverage phase'],
        hi: ['तैयारी और नींव का चरण', 'संपर्क और शोध का चरण', 'कौशल और मज़बूती का चरण'],
      },
      whatToDo: {
        en: [
          'Tighten your profile with concrete metrics, map target companies, and reconnect with five trusted industry contacts.',
          'Run quiet exploratory calls, benchmark market pay bands, and close one high-value skill gap.',
          'Document key project outcomes from your current work so you enter upcoming conversations from a position of strength.',
        ],
        hinglish: [
          'Apna profile concrete numbers ke saath update karein, target companies list karein aur 5 trusted contacts se baat shuru karein.',
          'Quiet exploratory calls karein, market pay band check karein aur ek key skill gap close karein.',
          'Current work ke measurable results note kar lein taaki aage ki conversations mein aapka case solid rahe.',
        ],
        hi: [
          'अपनी कार्य-प्रोफ़ाइल ठोस आंकड़ों के साथ तैयार करें, लक्षित कंपनियों की सूची बनाएं और पांच भरोसेमंद संपर्कों से जुड़ें।',
          'शांत मन से शुरुआती बातचीत करें, बाज़ार के वेतन स्तर की जांच करें और एक ज़रूरी कौशल निखारें।',
          'वर्तमान कार्य के ठोस परिणाम लिखकर रखें ताकि अगली बातचीत में आपकी स्थिति मज़बूत रहे।',
        ],
      },
      whatToWatch: {
        en: [
          'Avoid walking away out of short-term frustration before a clearly stronger option is on the table.',
          'Keep your career exploration private at work until your direction is firm.',
          'Avoid staying stuck in planning without starting real conversations in the market.',
        ],
        hinglish: [
          'Short-term frustration mein bina solid backup option ke jaldi faisla mat lein.',
          'Jab tak aapki direction pakki na ho, office mein apni switch planning casually share mat karein.',
          'Sirf planning mein mat atke rahein — chhote real conversations bhi saath-saath rakhein.',
        ],
        hi: [
          'अस्थायी नाराज़गी में बिना ठोस विकल्प के जल्दबाज़ी में बड़ा कदम न उठाएं।',
          'जब तक आपकी दिशा पक्की न हो, कार्यस्थल पर अपनी योजना साझा न करें।',
          'केवल योजना बनाने में समय न गंवाएं; वास्तविक संवाद भी साथ में बढ़ाएं।',
        ],
      },
    },
    careful: {
      phaseNames: {
        en: ['Consolidation & audit phase', 'Boundary & patience phase', 'Stability check phase'],
        hinglish: ['Review aur stability phase', 'Patience aur clarity phase', 'Risk-check phase'],
        hi: ['समीक्षा और स्थिरता का चरण', 'धैर्य और स्पष्टता का चरण', 'जोखिम-जांच का चरण'],
      },
      whatToDo: {
        en: [
          'Protect your current standing, get all role commitments in writing, and verify financial runway before making big bets.',
          'If a concrete offer comes through, review role scope, notice period, and written terms slowly rather than agreeing under urgency.',
          'Keep delivery steady at work while calmly evaluating what genuinely improves your long-term path.',
        ],
        hinglish: [
          'Current role mein delivery steady rakhein, saare commitments written mein lein aur savings runway check karein.',
          'Agar koi concrete offer aaye toh role scope, notice period aur variable pay details aaram se verify karein — pressure mein haan mat bolein.',
          'Office politics se door rahkar apni long-term priorities shaanti se evaluate karein.',
        ],
        hi: [
          'वर्तमान कार्य में स्थिर प्रदर्शन बनाए रखें, सभी वादे लिखित रूप में लें और वित्तीय सुरक्षा जांचें।',
          'यदि कोई ठोस अवसर सामने आए तो भूमिका, नोटिस अवधि और वेतन विवरण शांति से पढ़ें — दबाव में सहमति न दें।',
          'कार्यस्थल के अनावश्यक विवादों से बचकर अपने दीर्घकालिक लक्ष्य स्पष्ट रखें।',
        ],
      },
      whatToWatch: {
        en: [
          'Watch out for verbal promises about fast promotions or bonuses that are not backed on paper.',
          'Avoid heated confrontations with leadership or hasty exits during a noisy stretch.',
          'Do not commit to an unfamiliar team without checking culture and day-to-day expectations first.',
        ],
        hinglish: [
          'Bina written proof ke verbal promotion ya bonus promises par bharosa karne se bachein.',
          'Gusse ya stress mein manager se sharp argument ya hasty exit karne se bachein.',
          'Kisi nayi team ko bina culture aur day-to-day clarity check kiye jaldi haan mat bolein.',
        ],
        hi: [
          'बिना लिखित प्रमाण के मौखिक पदोन्नति या बोनस के वादों पर भरोसा करने से बचें।',
          'तनाव के क्षण में वरिष्ठों से तीखी बहस या आवेश में बड़ा कदम उठाने से बचें।',
          'टीम के माहौल और कार्य-अपेक्षाओं को जाने बिना नया कदम जल्दबाज़ी में न उठाएं।',
        ],
      },
    },
  },
  marriage: {
    good: {
      phaseNames: {
        en: ['Warm alignment window', 'Commitment & family talks phase', 'Clear progress phase'],
        hinglish: ['Positive rishta window', 'Family talks aur commitment phase', 'Clear aage badhne ka phase'],
        hi: ['सकारात्मक रिश्ता चरण', 'परिवार बातचीत और सहमति चरण', 'निर्णायक प्रगति का चरण'],
      },
      whatToDo: {
        en: [
          'Arrange unhurried meetings, involve key family members, and speak openly about lifestyle, values, and timelines.',
          'Move promising conversations toward clear next steps instead of keeping good prospects in endless limbo.',
          'Finalize mutual expectations around home, career balance, and family support while goodwill is high.',
        ],
        hinglish: [
          'Serious rishton ke liye unhurried meetings rakhein, family ko involve karein aur values, lifestyle aur timeline par open baat karein.',
          'Jo conversations promising lag rahi hain unhe clear next step par le jaayein, bina unnecessary delay ke.',
          'Career balance, city preference aur family expectations par mutual clarity lock karein.',
        ],
        hi: [
          'गंभीर प्रस्तावों के लिए शांत मुलाकातें रखें, परिवार को जोड़ें और जीवनशैली व मूल्यों पर खुलकर बात करें।',
          'जो बातचीत सकारात्मक दिख रही है उसे अनावश्यक टालमटोल के बिना अगले स्पष्ट कदम तक बढ़ाएं।',
          'करियर संतुलन, निवास और पारिवारिक अपेक्षाओं पर आपसी सहमति पक्की करें।',
        ],
      },
      whatToWatch: {
        en: [
          'Avoid judging compatibility only on surface credentials while skipping everyday communication style.',
          'Do not let external social pressure rush commitment before both people feel genuinely heard.',
          'Watch against overlooking practical alignment on finances, work flexibility, and living arrangements.',
        ],
        hinglish: [
          'Sirf biodata ya surface checklist dekhkar everyday communication aur comfort level ignore mat karein.',
          'Relative ya social pressure mein aakar bina dono ke genuinely comfortable hue jaldi haan mat bolein.',
          'Finances, work flexibility aur living setup jaise practical points par chuppi mat rakhein.',
        ],
        hi: [
          'केवल बाहरी परिचय देखकर रोज़मर्रा के संवाद और स्वभाव के मेल को नज़रअंदाज़ न करें।',
          'सामाजिक या रिश्तेदारों के दबाव में दोनों की सच्ची सहमति से पहले जल्दबाज़ी न करें।',
          'वित्तीय समझ, कामकाज और रहन-सहन जैसे व्यावहारिक विषयों पर मौन न रहें।',
        ],
      },
    },
    prepare: {
      phaseNames: {
        en: ['Clarity & shortlist phase', 'Getting-to-know phase', 'Readiness & alignment phase'],
        hinglish: ['Clarity aur shortlist phase', 'Samajhne aur filter karne ka phase', 'Taiyaari aur alignment phase'],
        hi: ['स्पष्टता और चयन का चरण', 'परख और संवाद का चरण', 'तैयारी और संतुलन का चरण'],
      },
      whatToDo: {
        en: [
          'Write down your three non-negotiable partner values and widen quality introductions through trusted family and friends.',
          'Have calm, unscripted conversations to test emotional maturity, conflict style, and long-term goals.',
          'Align with close family on realistic preferences so everyone pulls in the same direction when the right match arrives.',
        ],
        hinglish: [
          'Apni top 3 non-negotiable values clear likhein aur trusted family ya friends ke through quality introductions badhayein.',
          'Natural aur calm conversations karke emotional maturity, conflict handling aur long-term goals samjhein.',
          'Family ke saath realistic preferences align karein taaki sahi match aane par confusion na ho.',
        ],
        hi: [
          'अपने तीन सबसे ज़रूरी जीवन-मूल्य स्पष्ट करें और भरोसेमंद परिवार व मित्रों के ज़रिये अच्छे परिचय बढ़ाएं।',
          'सहज और शांत बातचीत से भावनात्मक परिपक्वता, संवाद शैली और भविष्य के लक्ष्य समझें।',
          'परिवार के साथ व्यावहारिक अपेक्षाओं पर एकमत हों ताकि सही प्रस्ताव आने पर दुविधा न रहे।',
        ],
      },
      whatToWatch: {
        en: [
          'Avoid dismissing steady, grounded prospects just because the first meeting felt quiet or low-drama.',
          'Do not over-invest emotionally before basic values and family timelines are clear.',
          'Avoid letting past disappointment make you overly guarded during fresh introductions.',
        ],
        hinglish: [
          'Pehli meeting thodi simple ya quiet lage toh sirf us wajah se steady aur genuine person ko reject mat karein.',
          'Basic values aur timeline clear hone se pehle zyada emotional attachment mat banayein.',
          'Purane mixed experiences ki wajah se naye genuine matches par unnecessary wall mat khadi karein.',
        ],
        hi: [
          'पहली मुलाकात शांत या सरल लगने भर से किसी संतुलित और सच्चे व्यक्ति को खारिज न करें।',
          'बुनियादी मूल्य और समयसीमा स्पष्ट हुए बिना अत्यधिक भावनात्मक जुड़ाव से बचें।',
          'पुराने अनुभवों के कारण नए सच्चे प्रस्तावों के प्रति अनावश्यक संदेह न पालें।',
        ],
      },
    },
    careful: {
      phaseNames: {
        en: ['Slow-pace & verification phase', 'Patience & reflection phase', 'Careful filter phase'],
        hinglish: ['Slow-pace aur verification phase', 'Patience aur reflection phase', 'Dhyan se filter karne ka phase'],
        hi: ['धीमी गति और जांच का चरण', 'धैर्य और आत्ममंथन का चरण', 'सावधानीपूर्वक परख का चरण'],
      },
      whatToDo: {
        en: [
          'Keep meetings paced, verify practical details respectfully, and give new connections time to show consistency.',
          'Clarify misunderstandings directly instead of relying on third-party messages between families.',
          'Focus on personal peace, career rhythm, and clear boundaries while waiting for smoother momentum.',
        ],
        hinglish: [
          'Meetings ki speed comfortable rakhein, practical details respectfully verify karein aur consistency dekhne ka time dein.',
          'Misunderstandings ko third-party ke bajay direct aur calm conversation se clear karein.',
          'Is stretch mein apni personal peace aur clear boundaries par focus rakhein jab tak momentum smooth na ho.',
        ],
        hi: [
          'मुलाकातों की गति सहज रखें, व्यावहारिक विवरण सम्मानपूर्वक जांचें और निरंतरता देखने का समय दें।',
          'गलतफहमियों को तीसरे व्यक्ति के बजाय सीधे और शांत संवाद से दूर करें।',
          'इस दौरान अपने व्यक्तिगत संतुलन और स्पष्ट सीमाओं पर ध्यान दें।',
        ],
      },
      whatToWatch: {
        en: [
          'Avoid locking in engagement dates or major commitments while unanswered red flags remain.',
          'Watch out for minor family ego clashes blowing small logistical issues out of proportion.',
          'Do not compare timelines with peers; rushing a lifelong choice creates avoidable strain.',
        ],
        hinglish: [
          'Agar koi unanswered doubt ya red flag ho toh jaldi engagement ya commitment lock mat karein.',
          'Chhoti logistical baaton par family ego clash ya misunderstanding ko badhne mat dein.',
          'Doosron ki timeline se compare karke pressure mein jaldi decision mat lein.',
        ],
        hi: [
          'यदि कोई बड़ा संदेह बाकी हो तो जल्दबाज़ी में सगाई या अंतिम वादा न करें।',
          'छोटी व्यवस्थागत बातों पर पारिवारिक अहं या तनाव को न बढ़ने दें।',
          'दूसरों की समयसीमा से तुलना करके दबाव में जीवन-भर का फैसला न लें।',
        ],
      },
    },
  },
  money: {
    good: {
      phaseNames: {
        en: ['Income & closing window', 'Asset growth phase', 'Financial traction phase'],
        hinglish: ['Income aur closing window', 'Savings aur growth phase', 'Financial momentum phase'],
        hi: ['आय और निर्णय का चरण', 'बचत और वृद्धि का चरण', 'आर्थिक गति का चरण'],
      },
      whatToDo: {
        en: [
          'Advance fee negotiations, structured investments, or property paperwork where numbers already check out.',
          'Channel surplus cash flow into pre-decided goals rather than letting extra liquidity drift.',
          'Close well-vetted agreements and automate monthly savings allocations while inflows are steadier.',
        ],
        hinglish: [
          'Jahan numbers verify ho chuke hain wahan fee negotiation, structured investment ya paperwork aage badhayein.',
          'Extra cash flow ko pre-decided goals aur debt reduction mein lagayein, idle mat chhodein.',
          'Vetted agreements close karein aur monthly savings ya SIP structure lock kar lein.',
        ],
        hi: [
          'जहां आंकड़े पूरी तरह स्पष्ट हैं, वहां आय बढ़ाने, निवेश या संपत्ति के कागज़ात आगे बढ़ाएं।',
          'अतिरिक्त आय को पूर्व-निर्धारित लक्ष्यों और बचत में लगाएं, अनावश्यक खर्च में न जाने दें।',
          'जांचे-परखे समझौते पूरे करें और नियमित बचत व्यवस्था को सुदृढ़ करें।',
        ],
      },
      whatToWatch: {
        en: [
          'Avoid inflating fixed monthly expenses right after one good inflow.',
          'Do not skip independent legal or tax checks just because a deal feels timely.',
          'Avoid concentrating too much capital in a single illiquid bet.',
        ],
        hinglish: [
          'Ek achhe inflow ke turant baad fixed monthly kharche ya EMI burden mat badhayein.',
          'Deal achi lag rahi ho tab bhi independent legal ya tax check skip mat karein.',
          'Saara paisa ek hi illiquid ya risky option mein daalne se bachein.',
        ],
        hi: [
          'एक अच्छे लाभ के तुरंत बाद स्थायी मासिक खर्च या कर्ज का बोझ न बढ़ाएं।',
          'सौदा अच्छा लगे तब भी कानूनी और कर संबंधी जांच न छोड़ें।',
          'सारी पूंजी एक ही अस्थिर या जोखिम भरे विकल्प में लगाने से बचें।',
        ],
      },
    },
    prepare: {
      phaseNames: {
        en: ['Budget & audit phase', 'Buffer-building phase', 'Comparison & planning phase'],
        hinglish: ['Budget aur audit phase', 'Buffer banane ka phase', 'Comparison aur planning phase'],
        hi: ['बजट और समीक्षा चरण', 'सुरक्षा कोष निर्माण चरण', 'तुलना और योजना चरण'],
      },
      whatToDo: {
        en: [
          'Map all recurring outflows, trim silent leaks, and ring-fence a six-month emergency reserve.',
          'Compare at least three competing quotes, interest rates, or property options before committing capital.',
          'Clear high-interest dues first so your cash flow stays flexible when opportunities open.',
        ],
        hinglish: [
          'Saare recurring kharche aur EMIs ek sheet par likhein aur emergency fund buffer mazboot karein.',
          'Paisa lagane se pehle kam se kam 3 quotes, interest rates ya options compare karein.',
          'High-interest dues ko priority par kam karein taaki agle window mein flexibility rahe.',
        ],
        hi: [
          'सभी नियमित खर्च और किश्तों की सूची बनाएं तथा छह महीने का आपातकालीन कोष सुरक्षित करें।',
          'पूंजी लगाने से पहले कम से कम तीन विकल्पों, ब्याज दरों या प्रस्तावों की तुलना करें।',
          'अधिक ब्याज वाले बकाया को प्राथमिकता से घटाएं ताकि आगे लचीलापन बना रहे।',
        ],
      },
      whatToWatch: {
        en: [
          'Avoid informal lending without clear repayment dates.',
          'Do not rely on hot tips or urgency-driven sales pitches.',
          'Avoid delaying tax or documentation hygiene until the last minute.',
        ],
        hinglish: [
          'Bina clear repayment date ke informal udhaar dene ya lene se bachein.',
          'Hot tips ya urgency dikhane wale sales pitches par jaldi paisa mat lagayein.',
          'Tax aur paperwork hygiene ko last minute tak mat taalein.',
        ],
        hi: [
          'स्पष्ट वापसी तिथि के बिना अनौपचारिक लेन-देन से बचें।',
          'अपुष्ट सुझावों या जल्दबाज़ी के प्रचार पर निवेश न करें।',
          'कर और दस्तावेज़ों का कार्य अंतिम समय तक न टालें।',
        ],
      },
    },
    careful: {
      phaseNames: {
        en: ['Capital-protection phase', 'Cash-flow guard phase', 'Conservative review phase'],
        hinglish: ['Paisa safe rakhne ka phase', 'Cash-flow guard phase', 'Careful review phase'],
        hi: ['पूंजी-सुरक्षा चरण', 'नकदी संरक्षण चरण', 'सावधानीपूर्ण समीक्षा चरण'],
      },
      whatToDo: {
        en: [
          'Hold liquidity, read fine print line by line, and postpone speculative or high-leverage commitments.',
          'Re-verify title deeds, hidden fees, and exit penalties before transferring any token amount.',
          'Stick to conservative, transparent instruments until financial visibility improves.',
        ],
        hinglish: [
          'Liquidity safe rakhein, fine print dhyan se padhein aur high-leverage ya speculative bets hold par rakhein.',
          'Koi bhi token amount dene se pehle paperwork, hidden fees aur exit terms verify karein.',
          'Conservative aur transparent options par tikein jab tak visibility aur clear na ho.',
        ],
        hi: [
          'नकदी सुरक्षित रखें, अनुबंध की बारीक शर्तें पढ़ें और जोखिम भरे या उधार आधारित सौदे टालें।',
          'कोई भी अग्रिम राशि देने से पहले कागज़ात, छिपे शुल्क और वापसी की शर्तें जांचें।',
          'जब तक स्पष्टता न बढ़े, सुरक्षित और पारदर्शी विकल्पों पर टिके रहें।',
        ],
      },
      whatToWatch: {
        en: [
          'Watch out for under-documented deals, hurried token payments, or inflated return claims.',
          'Avoid signing guarantees for someone else’s loan during a tight stretch.',
          'Do not dip into core emergency savings for non-essential upgrades.',
        ],
        hinglish: [
          'Adhoore paperwork, jaldi token payment aur unrealistic return promises se door rahein.',
          'Is phase mein kisi aur ke loan ka guarantor banne se bachein.',
          'Core emergency savings ko non-essential kharchon mein mat kharch karein.',
        ],
        hi: [
          'अधूरे कागज़ात, जल्दबाज़ी की अग्रिम राशि और अवास्तविक लाभ के दावों से दूर रहें।',
          'इस चरण में किसी अन्य के ऋण की गारंटी देने से बचें।',
          'आपातकालीन बचत को गैर-ज़रूरी खर्चों में न लगाएं।',
        ],
      },
    },
  },
  health: {
    good: {
      phaseNames: {
        en: ['Recovery & vitality window', 'Steady energy phase', 'Routine momentum phase'],
        hinglish: ['Recovery aur energy window', 'Steady vitality phase', 'Routine momentum phase'],
        hi: ['स्वास्थ्य सुधार और ऊर्जा का चरण', 'स्थिर जीवनशक्ति का चरण', 'नियमित दिनचर्या का चरण'],
      },
      whatToDo: {
        en: [
          'Build consistent sleep, hydration, and light daily movement while energy responds well.',
          'Schedule overdue preventive checkups or follow-ups with a qualified doctor and lock in sustainable habits.',
          'Use this calmer stretch to simplify meal timings and protect restorative rest.',
        ],
        hinglish: [
          'Regular neend, paani aur halka daily movement set karein jab energy smoothly respond kar rahi ho.',
          'Pending routine checkups ya doctor follow-ups schedule karein aur sustainable habits pakki karein.',
          'Is calm stretch mein meal timing aur evening wind-down ko simple aur steady banayein.',
        ],
        hi: [
          'नियमित नींद, पर्याप्त पानी और हल्की दैनिक कसरत को स्थिर करें जब ऊर्जा अच्छा साथ दे रही हो।',
          'बकाया स्वास्थ्य जांच या डॉक्टर से नियमित परामर्श तय करें और टिकाऊ आदतें अपनाएं।',
          'इस शांत चरण में भोजन का समय और रात्रि विश्राम व्यवस्थित करें।',
        ],
      },
      whatToWatch: {
        en: [
          'Avoid pushing into sudden high-intensity workouts just because energy feels brighter.',
          'Do not skip prescribed medicines or follow-up checkups when symptoms start easing.',
          'Watch against late-night screen fatigue eroding daytime stamina.',
        ],
        hinglish: [
          'Energy achhi lagne par ekdum se extreme workout ya overexertion karne se bachein.',
          'Symptoms halka hone par doctor ki advice ya follow-up skip mat karein.',
          'Der raat tak screen fatigue ko daily stamina kam karne mat dein.',
        ],
        hi: [
          'ऊर्जा बेहतर लगने पर अचानक अत्यधिक शारीरिक श्रम या थकान से बचें।',
          'लक्षण कम होने पर डॉक्टर की सलाह या नियमित जांच बीच में न छोड़ें।',
          'देर रात तक जागने और स्क्रीन की थकान से ऊर्जा घटने न दें।',
        ],
      },
    },
    prepare: {
      phaseNames: {
        en: ['Routine & baseline phase', 'Rest & reset phase', 'Gentle pacing phase'],
        hinglish: ['Routine aur baseline phase', 'Rest aur reset phase', 'Gentle pacing phase'],
        hi: ['दिनचर्या और संतुलन का चरण', 'विश्राम और पुनर्स्थापन का चरण', 'सहज गति का चरण'],
      },
      whatToDo: {
        en: [
          'Track sleep hours, stress triggers, and energy dips calmly so patterns become easy to spot.',
          'Set one simple daily anchor — a fixed bedtime, morning walk, or balanced meals — and keep it consistent.',
          'Gather past health records and note any recurring questions before the next doctor visit.',
        ],
        hinglish: [
          'Neend ke ghante, stress triggers aur energy dips calmly note karein taaki clear pattern dikhe.',
          'Ek simple daily anchor set karein — fixed bedtime, morning walk ya balanced meals — aur regular rakhein.',
          'Purani health reports ek jagah rakhein aur agle doctor checkup ke liye sawaal note kar lein.',
        ],
        hi: [
          'नींद के घंटे, तनाव के कारण और थकान के समय शांत मन से नोट करें ताकि सही पैटर्न समझ आए।',
          'एक सरल दैनिक आदत तय करें — समय पर सोना, सुबह की सैर या संतुलित भोजन — और उसे नियमित रखें।',
          'पुरानी स्वास्थ्य रिपोर्ट व्यवस्थित रखें और अगले चिकित्सीय परामर्श के प्रश्न लिख लें।',
        ],
      },
      whatToWatch: {
        en: [
          'Avoid self-diagnosing from internet searches instead of speaking with a qualified clinician.',
          'Do not treat exhaustion as something to power through without proper recovery.',
          'Avoid abrupt diet or supplement experiments without medical guidance.',
        ],
        hinglish: [
          'Qualified doctor se baat karne ke bajay internet par self-diagnose karne se bachein.',
          'Thakaan ko ignore karke bina rest ke khud ko push mat karein.',
          'Medical guidance ke bina achanak extreme diet ya supplements try mat karein.',
        ],
        hi: [
          'योग्य चिकित्सक से सलाह लेने के बजाय इंटरनेट पर स्वयं निदान करने से बचें।',
          'लगातार थकान को नज़रअंदाज़ करके बिना आराम के शरीर पर ज़ोर न डालें।',
          'चिकित्सीय सलाह के बिना अचानक कठोर आहार या सप्लीमेंट न अपनाएं।',
        ],
      },
    },
    careful: {
      phaseNames: {
        en: ['Extra rest & care phase', 'Low-strain protection phase', 'Recovery guard phase'],
        hinglish: ['Extra rest aur care phase', 'Low-strain protection phase', 'Recovery guard phase'],
        hi: ['अतिरिक्त विश्राम और देखभाल का चरण', 'कम दबाव और संरक्षण का चरण', 'स्वास्थ्य सुरक्षा का चरण'],
      },
      whatToDo: {
        en: [
          'Prioritize sleep, hydration, and lighter schedules; check with a doctor promptly if symptoms linger.',
          'Trim non-essential commitments so physical and emotional bandwidth stay protected.',
          'Stick to familiar, gentle foods and calm recovery routines rather than heavy exertion.',
        ],
        hinglish: [
          'Neend, paani aur halka schedule priority par rakhein; koi symptom rahe toh doctor se jaldi consult karein.',
          'Extra commitments kam karein taaki physical aur mental bandwidth safe rahe.',
          'Halka, ghar ka khana aur gentle recovery routine follow karein aur heavy exertion se bachein.',
        ],
        hi: [
          'नींद, पानी और हल्की दिनचर्या को प्राथमिकता दें; लक्षण बने रहने पर शीघ्र डॉक्टर से मिलें।',
          'गैर-ज़रूरी काम कम करें ताकि शारीरिक और मानसिक ऊर्जा सुरक्षित रहे।',
          'हल्का, सुपाच्य भोजन और शांत विश्राम अपनाएं तथा भारी श्रम से बचें।',
        ],
      },
      whatToWatch: {
        en: [
          'Do not delay a medical checkup if fatigue, pain, or sleep trouble persists.',
          'Avoid stacking travel, late nights, and emotional stress in the same week.',
          'Avoid skipping meals or relying on caffeine to mask low energy.',
        ],
        hinglish: [
          'Agar thakaan, dard ya neend ki dikkat bani rahe toh doctor visit delay mat karein.',
          'Ek hi hafte mein travel, late nights aur heavy stress ek saath mat jodein.',
          'Meals skip karke ya zyada caffeine lekar low energy chhupane se bachein.',
        ],
        hi: [
          'यदि थकान, दर्द या नींद की समस्या बनी रहे तो डॉक्टर से मिलना न टालें।',
          'एक ही सप्ताह में यात्रा, देर रात जागना और अधिक तनाव एक साथ न जोड़ें।',
          'भोजन छोड़कर या अधिक कैफीन से कम ऊर्जा को छिपाने का प्रयास न करें।',
        ],
      },
    },
  },
  family: {
    good: {
      phaseNames: {
        en: ['Warm family alignment window', 'Shared harmony phase', 'Home peace phase'],
        hinglish: ['Warm parivaar alignment window', 'Shared harmony phase', 'Ghar ki shanti ka phase'],
        hi: ['पारिवारिक सामंजस्य का चरण', 'आपसी सहयोग का चरण', 'गृहस्थ शांति का चरण'],
      },
      whatToDo: {
        en: [
          'Plan unhurried family time and resolve shared household decisions while warmth is naturally higher.',
          'Hold calm check-ins with parents, siblings, or children so everyone feels heard.',
          'Close lingering household arrangements or family visits while cooperation flows easily.',
        ],
        hinglish: [
          'Family ke saath unhurried time plan karein aur pending household baatein pyaar se suljhayein.',
          'Parents, siblings ya bachon ke saath calm check-in rakhein taaki har kisi ki baat suni jaaye.',
          'Ghar ke pending plans ya family visits is supportive stretch mein smoothly complete karein.',
        ],
        hi: [
          'परिवार के साथ शांत समय बिताएं और साझा घरेलू निर्णयों पर आपसी सहमति बनाएं।',
          'माता-पिता, भाई-बहन या बच्चों से खुलकर संवाद करें ताकि सबका मन जुड़ा रहे।',
          'लंबित पारिवारिक योजनाएं या मुलाकातें इस अनुकूल चरण में पूरी करें।',
        ],
      },
      whatToWatch: {
        en: [
          'Avoid reopening old grievances just when the mood at home is settling.',
          'Do not assume silent agreement — ask gently what each family member actually needs.',
          'Avoid letting outside busyness crowd out quiet time together.',
        ],
        hinglish: [
          'Jab ghar ka mahol shaant ho raha ho tab purani shikayatein dobara mat ukhadein.',
          'Chuppi ko haan mat samjhein — pyaar se poochhein ki sabko sach mein kya chahiye.',
          'Bahar ki busyness mein family ke saath quiet time chhootne mat dein.',
        ],
        hi: [
          'जब घर का वातावरण शांत हो रहा हो तब पुरानी शिकायतें दोबारा न उठाएं।',
          'मौन को सहमति मानने के बजाय विनम्रता से सबकी वास्तविक अपेक्षा पूछें।',
          'बाहरी व्यस्तता में परिवार के साथ शांत समय को कम न होने दें।',
        ],
      },
    },
    prepare: {
      phaseNames: {
        en: ['Listening & routine phase', 'Gentle alignment phase', 'Household rhythm phase'],
        hinglish: ['Listening aur routine phase', 'Gentle alignment phase', 'Ghar ka rhythm phase'],
        hi: ['संवाद और दिनचर्या का चरण', 'सहज तालमेल का चरण', 'गृहस्थ लय का चरण'],
      },
      whatToDo: {
        en: [
          'Keep daily routines predictable and handle sensitive family topics one-on-one rather than in a crowd.',
          'Clarify household responsibilities calmly so small chores do not build silent resentment.',
          'Listen patiently first before suggesting solutions during family check-ins.',
        ],
        hinglish: [
          'Daily routine steady rakhein aur sensitive parivaar topics sabke samne nahi, akele shaanti se discuss karein.',
          'Ghar ki responsibilities calmly baant lein taaki chhoti baaton par tension na jame.',
          'Family check-ins mein turant advice dene se pehle poori baat dhyan se sunein.',
        ],
        hi: [
          'दैनिक दिनचर्या स्थिर रखें और संवेदनशील पारिवारिक विषयों पर भीड़ के बजाय एकांत में शांति से बात करें।',
          'घरेलू ज़िम्मेदारियां स्पष्ट रूप से बांटें ताकि छोटी बातों से मनमुटाव न बढ़े।',
          'परिवार की बातचीत में तुरंत सुझाव देने से पहले धैर्यपूर्वक पूरी बात सुनें।',
        ],
      },
      whatToWatch: {
        en: [
          'Avoid reacting sharply to tone when someone at home is simply tired.',
          'Do not pass sensitive messages through intermediaries inside the family.',
          'Avoid trying to settle every generational difference in one evening.',
        ],
        hinglish: [
          'Jab ghar mein koi thaka ho toh unke tone par turant react karne se bachein.',
          'Parivaar ke andar sensitive baatein kisi teesre ke through bhejne se bachein.',
          'Ek hi shaam mein har purana difference solve karne ka pressure mat rakhein.',
        ],
        hi: [
          'जब घर में कोई थका हो तो उसके स्वर पर तुरंत प्रतिक्रिया देने से बचें।',
          'परिवार के भीतर संवेदनशील संदेश किसी तीसरे व्यक्ति के माध्यम से न भेजें।',
          'एक ही शाम में हर पीढ़ीगत अंतर को सुलझाने का दबाव न डालें।',
        ],
      },
    },
    careful: {
      phaseNames: {
        en: ['Calm boundary phase', 'Patience at home phase', 'Low-friction care phase'],
        hinglish: ['Calm boundary phase', 'Ghar mein patience phase', 'Low-friction care phase'],
        hi: ['शांत सीमा और संयम का चरण', 'घर में धैर्य का चरण', 'सौम्य देखभाल का चरण'],
      },
      whatToDo: {
        en: [
          'Keep home conversations brief, respectful, and focused on immediate practical needs.',
          'Take a quiet breather before replying if household stress rises.',
          'Defer big family financial or living-arrangement debates to a calmer stretch.',
        ],
        hinglish: [
          'Ghar ki baatcheet respectful aur practical rakhein — chhoti friction ko bada mat hone dein.',
          'Agar mahol garam lage toh jawaab dene se pehle thoda shaant breather lein.',
          'Bade family ya living-setup faisle agle calmer stretch tak calmly hold rakhein.',
        ],
        hi: [
          'घर की बातचीत संक्षिप्त, सम्मानजनक और व्यावहारिक रखें।',
          'यदि तनाव बढ़े तो तुरंत उत्तर देने के बजाय थोड़ा शांत विराम लें।',
          'बड़े पारिवारिक या रहन-सहन के निर्णयों को अधिक शांत चरण तक टालें।',
        ],
      },
      whatToWatch: {
        en: [
          'Avoid bringing work stress into dinner-table conversations.',
          'Do not let small logistical mix-ups escalate into personal blame.',
          'Avoid making ultimatums when emotions are running high.',
        ],
        hinglish: [
          'Office ya bahar ka stress ghar ke dinner table par mat laayein.',
          'Chhoti schedule mistake ko personal blame mein badalne mat dein.',
          'Tez emotions mein koi harsh ultimatum dene se bachein.',
        ],
        hi: [
          'काम का तनाव घर के भोजन या पारिवारिक समय में न लाएं।',
          'छोटी व्यवस्थागत चूक को व्यक्तिगत दोषारोपण में न बदलने दें।',
          'भावनात्मक आवेश में कोई कठोर शर्त या अंतिम निर्णय न सुनाएं।',
        ],
      },
    },
  },
  education: {
    good: {
      phaseNames: {
        en: ['Peak focus & exam window', 'Clear learning momentum phase', 'Strong study traction phase'],
        hinglish: ['Strong focus aur exam window', 'Clear padhai momentum phase', 'Study traction phase'],
        hi: ['एकाग्रता और परीक्षा का अनुकूल चरण', 'स्पष्ट अध्ययन गति का चरण', 'शैक्षणिक सफलता का चरण'],
      },
      whatToDo: {
        en: [
          'Sit key exams, submit applications, and complete timed mock revisions while focus is sharpest.',
          'Seek feedback from a mentor or teacher on weak topics and convert practice into measurable scores.',
          'Lock in admissions paperwork and target deadlines while clarity runs high.',
        ],
        hinglish: [
          'Key exams, timed mock tests aur important applications is strong stretch mein complete karein.',
          'Teacher ya mentor se weak topics par feedback lein aur regular practice se score pakka karein.',
          'Admission forms aur deadlines ko clear checklist ke saath time par submit karein.',
        ],
        hi: [
          'मुख्य परीक्षाएं, समयबद्ध अभ्यास और महत्वपूर्ण आवेदन इस अनुकूल चरण में पूरे करें।',
          'शिक्षक या मार्गदर्शक से कठिन विषयों पर सलाह लें और अभ्यास से परिणाम सुधारें।',
          'प्रवेश और समयसीमा से जुड़े सभी कार्य स्पष्ट सूची के साथ पूरे करें।',
        ],
      },
      whatToWatch: {
        en: [
          'Avoid overconfidence that leads to skipping final revision of fundamentals.',
          'Do not switch study materials or coaching strategies right before key exams.',
          'Avoid sacrificing sleep right before test days.',
        ],
        hinglish: [
          'Overconfidence mein basic concepts ka final revision skip mat karein.',
          'Main exam ke kareeb aakar nayi books ya strategy mat badlein.',
          'Test se pehle neend kharab karke focus kam mat hone dein.',
        ],
        hi: [
          'अति-आत्मविश्वास में बुनियादी विषयों का अंतिम दोहराव न छोड़ें।',
          'मुख्य परीक्षा के ठीक पहले अध्ययन सामग्री या रणनीति न बदलें।',
          'परीक्षा से पहले नींद कम करके एकाग्रता न बिगाड़ें।',
        ],
      },
    },
    prepare: {
      phaseNames: {
        en: ['Concept-building phase', 'Revision & timetable phase', 'Steady practice phase'],
        hinglish: ['Concept-building phase', 'Revision aur timetable phase', 'Steady practice phase'],
        hi: ['मूल सिद्धांत निर्माण चरण', 'दोहराव और समय-सारणी चरण', 'नियमित अभ्यास चरण'],
      },
      whatToDo: {
        en: [
          'Build a realistic daily study timetable and close core conceptual gaps one chapter at a time.',
          'Review past papers quietly and keep concise revision notes for high-weight topics.',
          'Balance study blocks with short breaks so retention stays high.',
        ],
        hinglish: [
          'Realistic daily study timetable banayein aur ek-ek chapter karke core concepts strong karein.',
          'Past papers calmly solve karein aur high-weight topics ke short revision notes ready rakhein.',
          'Study blocks ke saath chhote breaks rakhein taaki yaad rakhna aasaan rahe.',
        ],
        hi: [
          'व्यावहारिक दैनिक समय-सारणी बनाएं और एक-एक अध्याय करके मूल विषय मज़बूत करें।',
          'पिछले प्रश्नपत्र हल करें और प्रमुख विषयों के संक्षिप्त नोट्स तैयार रखें।',
          'अध्ययन के बीच छोटे विराम रखें ताकि स्मरण शक्ति बनी रहे।',
        ],
      },
      whatToWatch: {
        en: [
          'Avoid comparing study speed with peers instead of tracking personal accuracy.',
          'Do not let phone distractions break deep study blocks.',
          'Avoid cramming new topics without revising earlier chapters.',
        ],
        hinglish: [
          'Doosron ki speed se compare karne ke bajay apni accuracy track karein.',
          'Deep study hours mein phone distractions ko beech mein mat aane dein.',
          'Purane chapters revise kiye bina naye topics ratne se bachein.',
        ],
        hi: [
          'दूसरों की गति से तुलना करने के बजाय अपनी सटीकता पर ध्यान दें।',
          'गहन अध्ययन के समय फ़ोन और अनावश्यक भटकाव से दूर रहें।',
          'पुराने अध्याय दोहराए बिना केवल नए विषय रटने से बचें।',
        ],
      },
    },
    careful: {
      phaseNames: {
        en: ['Calm revision & error-check phase', 'Focus-guard phase', 'Low-pressure review phase'],
        hinglish: ['Calm revision aur error-check phase', 'Focus-guard phase', 'Low-pressure review phase'],
        hi: ['शांत दोहराव और त्रुटि-सुधार चरण', 'एकाग्रता संरक्षण चरण', 'तनाव-मुक्त समीक्षा चरण'],
      },
      whatToDo: {
        en: [
          'Audit silly mistakes, double-check exam dates and forms, and keep daily study targets manageable.',
          'Focus on consolidating known syllabus rather than panicking over unstudied material.',
          'Keep sleep and meal times steady so mental fatigue stays low.',
        ],
        hinglish: [
          'Silly mistakes check karein, exam forms aur dates double-check karein aur daily targets manageable rakhein.',
          'Naye panic ke bajay jo syllabus padha hai use pakka consolidate karein.',
          'Neend aur khane ka time steady rakhein taaki mental fatigue kam rahe.',
        ],
        hi: [
          'छोटी गलतियों की जांच करें, परीक्षा तिथि व फॉर्म दोबारा सत्यापित करें और लक्ष्य व्यावहारिक रखें।',
          'घबराहट के बजाय पढ़े हुए पाठ्यक्रम को मज़बूत करें।',
          'नींद और भोजन नियमित रखें ताकि मानसिक थकान न बढ़े।',
        ],
      },
      whatToWatch: {
        en: [
          'Avoid last-minute form errors or missing application documents.',
          'Do not spiral into self-doubt after a single rough mock score.',
          'Avoid all-nighters that impair recall.',
        ],
        hinglish: [
          'Last-minute form mistakes ya missing documents ki galti se bachein.',
          'Ek tough mock test ke baad self-doubt mein mat jaayein.',
          'Raat bhar jaagkar padhne se bachein — isse recall kam hota hai.',
        ],
        hi: [
          'अंतिम समय में फॉर्म की त्रुटि या अधूरे दस्तावेज़ों से बचें।',
          'एक कठिन अभ्यास परीक्षा के बाद आत्मविश्वास न खोएं।',
          'रात भर जागकर पढ़ने से बचें क्योंकि इससे स्मरण शक्ति घटती है।',
        ],
      },
    },
  },
  property: {
    good: {
      phaseNames: {
        en: ['Property closing window', 'Home commitment phase', 'Clean acquisition phase'],
        hinglish: ['Property closing window', 'Ghar final karne ka phase', 'Clean registry phase'],
        hi: ['संपत्ति निर्णय और पंजीकरण चरण', 'घर पक्का करने का चरण', 'स्पष्ट खरीद का चरण'],
      },
      whatToDo: {
        en: [
          'Advance final site visits, price negotiation, and clean legal registry on vetted properties.',
          'Lock in home-loan sanction terms and clear handover milestones in writing.',
          'Move ahead with the shortlisted option whose title, budget, and location all check out.',
        ],
        hinglish: [
          'Vetted property par final site visit, price negotiation aur legal registry aage badhayein.',
          'Home-loan sanction terms aur handover dates written mein lock karein.',
          'Usi shortlisted option par aage badhein jiska title, budget aur location sab clear ho.',
        ],
        hi: [
          'जांची-परखी संपत्ति पर अंतिम निरीक्षण, मूल्य बातचीत और कानूनी पंजीकरण आगे बढ़ाएं।',
          'गृह ऋण की शर्तें और कब्ज़े की समयसीमा लिखित में तय करें।',
          'उसी विकल्प को अंतिम रूप दें जिसका शीर्षक, बजट और स्थान पूरी तरह स्पष्ट हो।',
        ],
      },
      whatToWatch: {
        en: [
          'Avoid skipping an independent title-deed and encumbrance check even on a promising deal.',
          'Do not stretch monthly EMIs past comfortable household cash flow.',
          'Avoid verbal possession promises that are not written into the sale agreement.',
        ],
        hinglish: [
          'Deal achi lag rahi ho tab bhi independent title-deed aur legal check skip mat karein.',
          'Monthly EMI ko comfortable family budget se upar mat khinchein.',
          'Builder ya seller ke verbal possession promises bina written agreement ke mat maanein.',
        ],
        hi: [
          'सौदा अच्छा लगे तब भी स्वतंत्र कानूनी शीर्षक जांच न छोड़ें।',
          'मासिक किश्त को परिवार की सहज आय सीमा से अधिक न बढ़ाएं।',
          'मौखिक कब्ज़ा वादों पर बिना लिखित अनुबंध के भरोसा न करें।',
        ],
      },
    },
    prepare: {
      phaseNames: {
        en: ['Shortlist & legal check phase', 'Budget & location audit phase', 'Property research phase'],
        hinglish: ['Shortlist aur legal check phase', 'Budget aur area audit phase', 'Property research phase'],
        hi: ['चयन और कानूनी जांच चरण', 'बजट और स्थान समीक्षा चरण', 'संपत्ति शोध चरण'],
      },
      whatToDo: {
        en: [
          'Compare at least three localities, verify RERA/title records, and calculate full all-in costs.',
          'Line up loan pre-approval and down-payment liquidity without touching emergency reserves.',
          'Visit shortlisted properties at different times of day to test commute and surroundings.',
        ],
        hinglish: [
          'Kam se kam 3 areas compare karein, RERA/title records check karein aur stamp duty sahit full cost jod lein.',
          'Emergency fund chhedhe bina loan pre-approval aur down-payment liquidity arrange karein.',
          'Shortlisted ghar ko din ke alag time par visit karke commute aur neighbourhood check karein.',
        ],
        hi: [
          'कम से कम तीन क्षेत्रों की तुलना करें, कानूनी दस्तावेज़ जांचें और कुल लागत की गणना करें।',
          'आपातकालीन बचत को छुए बिना ऋण पूर्व-स्वीकृति और अग्रिम राशि की व्यवस्था करें।',
          'चयनित संपत्ति को दिन के अलग-अलग समय पर जाकर देखें।',
        ],
      },
      whatToWatch: {
        en: [
          'Avoid paying a non-refundable booking token before legal review.',
          'Do not overlook hidden maintenance, parking, or registration fees.',
          'Avoid rushed broker pressure claiming the price jumps tomorrow.',
        ],
        hinglish: [
          'Legal review se pehle non-refundable token amount dene se bachein.',
          'Hidden maintenance, parking ya registration charges ignore mat karein.',
          'Broker ke "kal price badh jayega" pressure mein jaldi faisla mat karein.',
        ],
        hi: [
          'कानूनी जांच से पहले गैर-वापसी योग्य अग्रिम राशि न दें।',
          'रखरखाव, पार्किंग या पंजीकरण के अतिरिक्त खर्च न भूलें।',
          'दलाल के जल्दबाज़ी के दबाव में आकर तुरंत निर्णय न लें।',
        ],
      },
    },
    careful: {
      phaseNames: {
        en: ['Paperwork guard phase', 'Hold & verify phase', 'Conservative property review'],
        hinglish: ['Paperwork guard phase', 'Hold aur verify phase', 'Careful property review'],
        hi: ['कागज़ात सुरक्षा चरण', 'रुककर जांचने का चरण', 'सावधानीपूर्ण संपत्ति समीक्षा'],
      },
      whatToDo: {
        en: [
          'Pause rushed token transfers, review every clause with a property lawyer, and protect liquidity.',
          'Check builder delivery track record and society NOCs before signing anything binding.',
          'Keep negotiating calmly and wait for complete documentation before closing.',
        ],
        hinglish: [
          'Jaldi token transfer hold rakhein, property lawyer se har clause check karwayein aur cash safe rakhein.',
          'Sign karne se pehle builder ka track record aur society NOCs verify karein.',
          'Calm negotiation rakhein aur complete papers ke baad hi final closure karein.',
        ],
        hi: [
          'जल्दबाज़ी में अग्रिम भुगतान रोकें, वकील से हर शर्त जांचें और नकदी सुरक्षित रखें।',
          'हस्ताक्षर से पहले बिल्डर का पिछला रिकॉर्ड और आवश्यक स्वीकृतियां जांचें।',
          'पूरे कागज़ात मिलने के बाद ही अंतिम निर्णय करें।',
        ],
      },
      whatToWatch: {
        en: [
          'Watch out for unclear land titles, missing approvals, or unverified resale chains.',
          'Avoid borrowing from informal sources to bridge a down-payment gap.',
          'Do not sign an agreement with open-ended penalty clauses.',
        ],
        hinglish: [
          'Unclear land title, missing approvals ya adhoore resale papers se door rahein.',
          'Down-payment gap bharne ke liye informal udhaar lene se bachein.',
          'Open-ended penalty clauses wale agreement par sign mat karein.',
        ],
        hi: [
          'अस्पष्ट स्वामित्व, अधूरी स्वीकृतियों या अपूर्ण कागज़ात से सावधान रहें।',
          'अग्रिम राशि के लिए अनौपचारिक उधार लेने से बचें।',
          'अस्पष्ट दंड शर्तों वाले समझौते पर हस्ताक्षर न करें।',
        ],
      },
    },
  },
  travel: {
    good: {
      phaseNames: {
        en: ['Smooth move & travel window', 'Relocation traction phase', 'Clear transit phase'],
        hinglish: ['Smooth move aur travel window', 'Relocation momentum phase', 'Clear shift phase'],
        hi: ['सुगम यात्रा और स्थान परिवर्तन चरण', 'स्थानांतरण गति चरण', 'स्पष्ट यात्रा चरण'],
      },
      whatToDo: {
        en: [
          'Submit visa applications, confirm relocation logistics, or schedule key travel while approvals flow smoothly.',
          'Finalize housing, transfers, and support contacts in the destination city.',
          'Coordinate move dates cleanly with work and family commitments.',
        ],
        hinglish: [
          'Visa applications, relocation logistics ya key travel is clear stretch mein aage badhayein.',
          'Naye shahar mein stay, transfer aur local support contacts finalize karein.',
          'Work aur family schedule ke saath move dates smoothly align karein.',
        ],
        hi: [
          'वीज़ा आवेदन, स्थानांतरण व्यवस्था या मुख्य यात्रा इस अनुकूल चरण में आगे बढ़ाएं।',
          'नए स्थान पर आवास और आवश्यक संपर्क पहले से पक्के करें।',
          'कार्य और परिवार की समयसीमा के साथ यात्रा तिथियां संतुलित करें।',
        ],
      },
      whatToWatch: {
        en: [
          'Avoid booking non-refundable tickets before core approvals or dates are locked.',
          'Do not underestimate relocation setup costs and local paperwork timelines.',
          'Avoid leaving passport, visa, or insurance checks to the final week.',
        ],
        hinglish: [
          'Core approvals lock hone se pehle non-refundable bookings karne se bachein.',
          'Naye shahar ke setup costs aur local paperwork time ko underestimate mat karein.',
          'Passport, visa ya insurance checks last week par mat chhodein.',
        ],
        hi: [
          'मुख्य स्वीकृति से पहले गैर-वापसी योग्य टिकट बुक न करें।',
          'नए स्थान पर बसने के खर्च और कागज़ी समय का कम आकलन न करें।',
          'पासपोर्ट, वीज़ा या बीमा जांच अंतिम सप्ताह के लिए न छोड़ें।',
        ],
      },
    },
    prepare: {
      phaseNames: {
        en: ['Documents & route planning phase', 'Cost & city research phase', 'Pre-move groundwork'],
        hinglish: ['Documents aur planning phase', 'Cost aur city research phase', 'Pre-move taiyaari'],
        hi: ['दस्तावेज़ और योजना चरण', 'लागत और स्थान शोध चरण', 'यात्रा-पूर्व व्यवस्था चरण'],
      },
      whatToDo: {
        en: [
          'Organize passports, visas, transcripts, and budget buffers well ahead of target dates.',
          'Speak with two people already living in the destination city to verify real living costs.',
          'Keep flexible timelines while paperwork processes quietly.',
        ],
        hinglish: [
          'Passport, visa papers aur budget buffer target date se kaafi pehle ready rakhein.',
          'Destination city mein rehne wale 2 logon se real living cost aur setup samjhein.',
          'Paperwork chalne tak timeline mein thoda practical buffer rakhein.',
        ],
        hi: [
          'पासपोर्ट, वीज़ा कागज़ात और वित्तीय बफर समय से पहले व्यवस्थित रखें।',
          'गंतव्य शहर में रहने वाले परिचितों से वास्तविक खर्च और माहौल समझें।',
          'दस्तावेज़ी प्रक्रिया पूरी होने तक समयसीमा में लचीलापन रखें।',
        ],
      },
      whatToWatch: {
        en: [
          'Avoid relying on unverified agents for visa or relocation filings.',
          'Do not quit local anchors before destination plans are confirmed.',
          'Avoid overlooking family support needs during the transition.',
        ],
        hinglish: [
          'Visa ya relocation ke liye unverified agents par bharosa mat karein.',
          'Destination confirm hone se pehle yahan ke anchors jaldi mat chhodein.',
          'Transition ke waqt family support aur comfort ignore mat karein.',
        ],
        hi: [
          'वीज़ा या स्थानांतरण के लिए अपुष्ट एजेंटों पर भरोसा न करें।',
          'नई व्यवस्था पक्की हुए बिना वर्तमान आधार जल्दबाज़ी में न छोड़ें।',
          'बदलाव के समय परिवार की सुविधा और सहयोग को नज़रअंदाज़ न करें।',
        ],
      },
    },
    careful: {
      phaseNames: {
        en: ['Buffer & verification phase', 'Schedule-check phase', 'Caution in transit phase'],
        hinglish: ['Buffer aur verification phase', 'Schedule-check phase', 'Careful travel phase'],
        hi: ['अतिरिक्त समय और जांच चरण', 'समय-सत्यापन चरण', 'सावधानीपूर्ण यात्रा चरण'],
      },
      whatToDo: {
        en: [
          'Double-check bookings, travel documents, and cancellation rules; keep extra time buffer.',
          'Postpone non-urgent relocations until paperwork and living logistics are airtight.',
          'Keep backup copies of essential IDs and confirmations handy.',
        ],
        hinglish: [
          'Bookings, travel papers aur cancellation rules double-check karein aur extra buffer rakhein.',
          'Non-urgent relocation ko tab tak hold rakhein jab tak paperwork poora clear na ho.',
          'Zaroori IDs aur confirmations ki backup copy saath rakhein.',
        ],
        hi: [
          'बुकिंग, यात्रा दस्तावेज़ और रद्दीकरण नियम दोबारा जांचें तथा अतिरिक्त समय रखें।',
          'गैर-आवश्यक स्थानांतरण को कागज़ात स्पष्ट होने तक टालें।',
          'ज़रूरी पहचान पत्रों और पुष्टि की प्रतियां साथ रखें।',
        ],
      },
      whatToWatch: {
        en: [
          'Watch out for last-minute itinerary shifts, missing paperwork, or tight layovers.',
          'Avoid rushing an overseas commitment without verified housing and income clarity.',
          'Do not skip travel or health coverage before departing.',
        ],
        hinglish: [
          'Last-minute schedule changes, missing papers ya tight layovers se savdhaan rahein.',
          'Verified housing aur income clarity ke bina jaldi abroad commitment mat karein.',
          'Travel ya health cover bina dekhe trip shuru mat karein.',
        ],
        hi: [
          'अंतिम समय के बदलाव, अधूरे दस्तावेज़ या कम अंतराल वाली यात्रा से सावधान रहें।',
          'आवास और आय की स्पष्टता के बिना विदेश जाने का त्वरित निर्णय न लें।',
          'यात्रा और स्वास्थ्य बीमा की जांच किए बिना प्रस्थान न करें।',
        ],
      },
    },
  },
  default: {
    good: {
      phaseNames: {
        en: ['Opening & momentum phase', 'Decision & progress phase', 'Clear traction phase'],
        hinglish: ['Aage badhne ka phase', 'Decision aur momentum phase', 'Clear progress phase'],
        hi: ['अवसर और गति का चरण', 'निर्णय और प्रगति का चरण', 'स्पष्ट सफलता का चरण'],
      },
      whatToDo: {
        en: [
          'Initiate your key conversations, lock in concrete next steps, and act on your strongest option.',
          'Convert months of preparation into a clear commitment with written milestones.',
          'Follow up consistently with the people who can move your main goal forward.',
        ],
        hinglish: [
          'Apni main conversations aage badhayein, concrete next steps lock karein aur top option par action lein.',
          'Jo taiyaari aapne ki hai use written milestones aur clear commitment mein badlein.',
          'Un logon ke saath steady follow-up karein jo aapke goal ko real traction de sakte hain.',
        ],
        hi: [
          'अपनी मुख्य बातचीत आगे बढ़ाएं, ठोस अगला कदम तय करें और सर्वश्रेष्ठ विकल्प पर काम करें।',
          'अपनी तैयारी को लिखित समयसीमा और स्पष्ट निर्णय में बदलें।',
          'उन लोगों के साथ नियमित संवाद रखें जो आपके लक्ष्य को आगे बढ़ा सकते हैं।',
        ],
      },
      whatToWatch: {
        en: [
          'Avoid spreading your energy across too many competing side tracks at once.',
          'Do not skip written confirmation just because the mood feels encouraging.',
          'Avoid over-committing your calendar before your top priority is settled.',
        ],
        hinglish: [
          'Ek saath bahut saare side options mein apna focus mat bikhrayein.',
          'Positive mood mein bhi written details aur expectations confirm karna mat bhoolein.',
          'Main priority settle hone se pehle naye heavy commitments mat lein.',
        ],
        hi: [
          'एक साथ कई बिखरे हुए विकल्पों में अपनी ऊर्जा न बांटें।',
          'सकारात्मक माहौल में भी लिखित पुष्टि और स्पष्ट शर्तें लेना न भूलें।',
          'मुख्य प्राथमिकता तय होने से पहले अतिरिक्त बड़ी ज़िम्मेदारियां न उठाएं।',
        ],
      },
    },
    prepare: {
      phaseNames: {
        en: ['Preparation & groundwork phase', 'Research & alignment phase', 'Steady build phase'],
        hinglish: ['Taiyaari aur groundwork phase', 'Research aur alignment phase', 'Steady build phase'],
        hi: ['तैयारी और नींव का चरण', 'शोध और संतुलन का चरण', 'स्थिर निर्माण का चरण'],
      },
      whatToDo: {
        en: [
          'Gather facts, compare your top two alternatives calmly, and organize key details.',
          'Test assumptions through quiet, low-stakes conversations before making a public move.',
          'Build daily routine discipline and close small pending tasks that could slow you down later.',
        ],
        hinglish: [
          'Facts collect karein, apne top 2 options calmly compare karein aur zaroori details ready rakhein.',
          'Bada step lene se pehle chhoti aur low-stakes conversations se apni assumptions test karein.',
          'Pending kaam nipatayein aur steady routine banayein taaki agle window mein smooth speed mile.',
        ],
        hi: [
          'तथ्य जुटाएं, अपने दो प्रमुख विकल्पों की शांत तुलना करें और ज़रूरी विवरण व्यवस्थित रखें।',
          'बड़ा कदम उठाने से पहले छोटी और शांत बातचीत से अपनी धारणाओं की परख करें।',
          'अटके हुए छोटे काम पूरे करें ताकि अगले चरण में बिना बाधा गति मिल सके।',
        ],
      },
      whatToWatch: {
        en: [
          'Avoid forcing an immediate answer while key details are still settling.',
          'Do not mistake a quieter preparation phase for a permanent block.',
          'Avoid second-guessing your plan every time you hear a conflicting opinion.',
        ],
        hinglish: [
          'Jab tak key details settle na hon, zabardasti immediate result mat khinchein.',
          'Slow ya quiet prep phase ko permanent rukawat mat samjhein.',
          'Har alag opinion sunkar baar-baar apna plan badalne se bachein.',
        ],
        hi: [
          'जब तक मुख्य तथ्य स्पष्ट न हों, तुरंत अंतिम परिणाम के लिए दबाव न डालें।',
          'शांत तैयारी के चरण को स्थायी रुकावट समझने की भूल न करें।',
          'हर अलग राय सुनकर बार-बार अपनी योजना बदलने से बचें।',
        ],
      },
    },
    careful: {
      phaseNames: {
        en: ['Review & verification phase', 'Pacing & boundary phase', 'Consolidation phase'],
        hinglish: ['Review aur verification phase', 'Pacing aur boundary phase', 'Consolidation phase'],
        hi: ['समीक्षा और जांच का चरण', 'संयम और सीमा का चरण', 'स्थिरता का चरण'],
      },
      whatToDo: {
        en: [
          'Slow the pace, verify every detail calmly, and keep a clean backup plan ready.',
          'Focus on protecting existing stability rather than launching risky new changes.',
          'Ask clarifying questions twice and let tense conversations cool before responding.',
        ],
        hinglish: [
          'Pace thoda slow rakhein, har detail calmly verify karein aur clean backup plan ready rakhein.',
          'Naye risky changes ke bajay jo abhi chal raha hai use stable aur strong rakhein.',
          'Doubt hone par dobara clarify karein aur tense baat par turant react karne ke bajay thanda hone dein.',
        ],
        hi: [
          'गति थोड़ी धीमी रखें, हर विवरण शांति से जांचें और एक सुरक्षित विकल्प तैयार रखें।',
          'नए जोखिम भरे बदलाव के बजाय वर्तमान स्थिति को स्थिर और मज़बूत बनाए रखें।',
          'संदेह होने पर दोबारा स्पष्टता लें और तनावपूर्ण बातचीत में तुरंत प्रतिक्रिया से बचें।',
        ],
      },
      whatToWatch: {
        en: [
          'Avoid high-stakes commitments made under time pressure or incomplete facts.',
          'Watch out for avoidable miscommunication when expectations are left unspoken.',
          'Do not react emotionally to temporary delays; let facts speak first.',
        ],
        hinglish: [
          'Time pressure ya adhoori jaankari mein bade final commitments karne se bachein.',
          'Unspoken expectations ki wajah se hone wali miscommunication par dhyan rakhein.',
          'Temporary delay par emotional reaction mat dein; pehle poora fact check karein.',
        ],
        hi: [
          'समय के दबाव या अधूरी जानकारी में बड़े अंतिम निर्णय करने से बचें।',
          'अनकही अपेक्षाओं से पैदा होने वाली गलतफहमी से सावधान रहें।',
          'अस्थायी देरी पर भावनात्मक प्रतिक्रिया न दें; पहले पूरे तथ्य जांचें।',
        ],
      },
    },
  },
};

const POST_GOOD_FOLLOWTHROUGH_NAMES: Record<LanguageCode, string[]> = {
  en: ['Follow-through & steady rhythm', 'Consolidation & review', 'Protect gains & settle in'],
  hinglish: ['Follow-through aur stability', 'Consolidation aur review', 'Gains protect aur settle-in'],
  hi: ['निरंतरता और स्थिरता का चरण', 'समेकन और समीक्षा का चरण', 'उपलब्धि संरक्षण का चरण'],
};

const POST_GOOD_COPY_BY_AREA: Record<TopicBucket, PhaseCopyTemplate> = {
  career: {
    phaseNames: POST_GOOD_FOLLOWTHROUGH_NAMES,
    whatToDo: {
      en: [
        'Settle into your updated role or direction, deliver two visible early wins, and build trust with key peers.',
        'Review results from the prior stretch, protect the gains you made, and deepen reliability before taking on new bets.',
        'Keep work rhythm steady, document completed outcomes, and strengthen working alliances calmly.',
      ],
      hinglish: [
        'Nayi direction ya updated responsibility mein settle hon, 2 clear early wins deliver karein aur team trust mazboot karein.',
        'Pichhle window ke results review karein, jo gains mile unhe protect karein aur steady delivery banaye rakhein.',
        'Kaam ki rhythm smooth rakhein, completed outcomes track karein aur core relationships deepen karein.',
      ],
      hi: [
        'नई दिशा या ज़िम्मेदारी में सहज रूप से स्थापित हों, शुरुआती ठोस परिणाम दें और टीम का विश्वास मज़बूत करें।',
        'पिछले चरण के परिणामों की समीक्षा करें, प्राप्त उपलब्धियों की रक्षा करें और कार्य-गति स्थिर रखें।',
        'दैनिक कार्य-संतुलन बनाए रखें और मुख्य सहयोगियों के साथ तालमेल गहरा करें।',
      ],
    },
    whatToWatch: {
      en: [
        'Avoid overcommitting to extra side projects before your core cadence feels settled.',
        'Do not let early momentum fade into scattered focus; protect quality on your main deliverables.',
        'Avoid making another abrupt shift while recent progress is still compounding.',
      ],
      hinglish: [
        'Core routine settle hone se pehle extra side tasks mein overcommit karne se bachein.',
        'Shuruati momentum ke baad focus bikharne mat dein — main deliverables ki quality protect karein.',
        'Jab recent progress compound ho rahi ho toh bina wajah ek aur sudden shift karne se bachein.',
      ],
      hi: [
        'मुख्य कार्य-लय स्थिर होने से पहले अतिरिक्त ज़िम्मेदारियां लेने से बचें।',
        'शुरुआती प्रगति के बाद ध्यान भटकने न दें; मुख्य कार्य की गुणवत्ता बनाए रखें।',
        'जब हाल की प्रगति फल दे रही हो तो अनावश्यक नया बदलाव करने से बचें।',
      ],
    },
  },
  marriage: {
    phaseNames: POST_GOOD_FOLLOWTHROUGH_NAMES,
    whatToDo: {
      en: [
        'Nurture everyday warmth, review how shared routines feel, and protect unhurried time together.',
        'Consolidate mutual trust through consistent follow-through on small promises.',
        'Keep family expectations calm and clear as your next chapter settles into place.',
      ],
      hinglish: [
        'Rozmarra ki warmth aur mutual comfort badhayein, aur bina rush ke saath waqt protect karein.',
        'Chhote vaadon par steady follow-through rakhkar bharosa aur gehra karein.',
        'Dono parivaaron ke saath expectations simple aur shaant rakhein jaise naya rhythm settle ho.',
      ],
      hi: [
        'दैनिक आत्मीयता और सहज संवाद बढ़ाएं तथा साथ बिताने का शांत समय सुरक्षित रखें।',
        'छोटे वादों को नियमित निभाकर आपसी विश्वास को और गहरा करें।',
        'नए चरण के स्थिर होने पर पारिवारिक अपेक्षाएं सरल और स्पष्ट रखें।',
      ],
    },
    whatToWatch: {
      en: [
        'Avoid letting busy weeks erode the open communication you built earlier.',
        'Do not leave small misunderstandings unspoken while routines settle.',
        'Avoid external comparison; protect the pace that feels genuinely right for both of you.',
      ],
      hinglish: [
        'Busy weeks ki wajah se jo open baatcheet bani hai use kam hone mat dein.',
        'Chhoti galatfehmiyon ko andar mat dabaye rakhein — pyaar se turant clear karein.',
        'Bahar ke logon se comparison karne se bachein; apni natural rhythm protect karein.',
      ],
      hi: [
        'व्यस्तता के कारण पहले बने खुले संवाद को कम न होने दें।',
        'छोटी गलतफहमियों को अनकहा न छोड़ें; शांति से समय पर सुलझाएं।',
        'बाहरी तुलना से बचें और अपनी सहज गति की रक्षा करें।',
      ],
    },
  },
  money: {
    phaseNames: POST_GOOD_FOLLOWTHROUGH_NAMES,
    whatToDo: {
      en: [
        'Protect recent gains, review cash flow calmly, and keep monthly savings on autopilot.',
        'Audit recurring outflows and preserve a comfortable liquidity buffer.',
        'Consolidate existing commitments rather than stretching into fresh speculative risks.',
      ],
      hinglish: [
        'Recent financial gains protect karein, cash flow shaanti se review karein aur monthly savings steady rakhein.',
        'Recurring expenses check karein aur comfortable emergency buffer banaye rakhein.',
        'Jo commitments chal rahi hain unhe consolidate karein, naye risky bets se door rahein.',
      ],
      hi: [
        'हाल की आर्थिक उपलब्धियों की रक्षा करें, नकदी प्रवाह की समीक्षा करें और नियमित बचत जारी रखें।',
        'नियमित खर्चों का आकलन करें और पर्याप्त सुरक्षित कोष बनाए रखें।',
        'वर्तमान व्यवस्था को सुदृढ़ करें और नए जोखिम भरे निवेश से बचें।',
      ],
    },
    whatToWatch: {
      en: [
        'Avoid lifestyle creep right after a supportive inflow stretch.',
        'Do not leave recurring fees or credit balances unchecked.',
        'Avoid lending or locking funds impulsively without keeping your own cushion intact.',
      ],
      hinglish: [
        'Achhe inflow ke turant baad unnecessary lifestyle expenses badhane se bachein.',
        'Recurring charges aur credit balances ko unchecked mat chhodein.',
        'Apna safety cushion kam karke impulsive lending ya lock-in se bachein.',
      ],
      hi: [
        'अच्छी आय के तुरंत बाद अनावश्यक खर्च बढ़ाने से बचें।',
        'नियमित शुल्कों और बकाया राशि की अनदेखी न करें।',
        'अपनी सुरक्षा राशि कम करके आवेग में धन फंसाने से बचें।',
      ],
    },
  },
  property: {
    phaseNames: POST_GOOD_FOLLOWTHROUGH_NAMES,
    whatToDo: {
      en: [
        'Complete post-move settling, check utility and society records, and protect a small maintenance reserve.',
        'Review living comfort and keep ongoing household paperwork neatly organized.',
        'Focus on enjoying stability at home rather than rushing into further large outlays.',
      ],
      hinglish: [
        'Post-move settling poori karein, utility aur society records verify karein aur maintenance reserve alag rakhein.',
        'Ghar ke comfort aur zaroori paperwork ko neatly organized rakhein.',
        'Bade naye kharchon mein jaldi karne ke bajay ghar ki stability enjoy karein.',
      ],
      hi: [
        'स्थापना और आवश्यक कागज़ात व्यवस्थित रखें तथा रखरखाव के लिए छोटा कोष सुरक्षित रखें।',
        'घरेलू सुविधा और दस्तावेज़ों का नियमित क्रम बनाए रखें।',
        'नए बड़े खर्चों में जल्दबाज़ी के बजाय घर की स्थिरता को मजबूत करें।',
      ],
    },
    whatToWatch: {
      en: [
        'Avoid overspending on cosmetic upgrades before core setup costs settle.',
        'Do not leave warranty, possession, or society receipts unfiled.',
        'Avoid verbal agreements for repair or interior work without clear written estimates.',
      ],
      hinglish: [
        'Core setup settle hone se pehle cosmetic upgrades par overspend mat karein.',
        'Warranty, possession ya society receipts ko unfiled mat chhodein.',
        'Repair ya interior kaam bina clear written estimate ke start mat karein.',
      ],
      hi: [
        'मूल व्यवस्था स्थिर होने से पहले सजावट पर अधिक खर्च करने से बचें।',
        'रसीदों और आवश्यक प्रमाणपत्रों को असंगठित न छोड़ें।',
        'बिना लिखित अनुमान के मरम्मत या आंतरिक कार्य शुरू न करें।',
      ],
    },
  },
  health: {
    phaseNames: POST_GOOD_FOLLOWTHROUGH_NAMES,
    whatToDo: {
      en: [
        'Protect the sleep, meal, and recovery rhythm that works best and keep routine checkups current.',
        'Review energy patterns week by week and adjust daily load early before fatigue builds.',
        'Maintain calm evening wind-down and gentle movement so gains hold steadily.',
      ],
      hinglish: [
        'Jo neend, khana aur recovery rhythm achha kaam kar raha hai use protect karein aur routine checkups maintain rakhein.',
        'Har hafte energy aur rest ka balance review karein aur thakaan badhne se pehle load adjust karein.',
        'Calm evening routine aur halka daily movement jari rakhein taaki improvement tikka rahe.',
      ],
      hi: [
        'जो नींद, भोजन और विश्राम की दिनचर्या लाभ दे रही है उसे बनाए रखें और नियमित जांच जारी रखें।',
        'साप्ताहिक ऊर्जा स्तर की समीक्षा करें और थकान बढ़ने से पहले कार्यभार संतुलित करें।',
        'शांत रात्रि विश्राम और हल्के व्यायाम की निरंतरता बनाए रखें।',
      ],
    },
    whatToWatch: {
      en: [
        'Avoid slipping back into late nights once energy feels steadier.',
        'Do not ignore recurring fatigue when schedules turn busier.',
        'Avoid skipping hydration, meals, or follow-up doctor visits.',
      ],
      hinglish: [
        'Energy behtar lagne par phir se late nights aur irregular routine par lautne se bachein.',
        'Busy hafton mein baar-baar aane wali thakaan ko ignore mat karein.',
        'Paani, regular meals aur follow-up doctor checkups skip mat karein.',
      ],
      hi: [
        'ऊर्जा बेहतर महसूस होने पर फिर से देर रात जागने की आदत न डालें।',
        'व्यस्त सप्ताहों में बार-बार आने वाली थकान को नज़रअंदाज़ न करें।',
        'पानी, समय पर भोजन और चिकित्सकीय फॉलो-अप न छोड़ें।',
      ],
    },
  },
  family: {
    phaseNames: POST_GOOD_FOLLOWTHROUGH_NAMES,
    whatToDo: {
      en: [
        'Protect one unhurried weekly family meal or check-in and reinforce the goodwill built earlier.',
        'Review household responsibilities calmly so everyone feels supported.',
        'Notice and appreciate small everyday acts of care at home.',
      ],
      hinglish: [
        'Hafte mein ek bina distraction wala family meal ya check-in protect karein aur positive mahol banaye rakhein.',
        'Ghar ki zimmedariyon ka balance shaanti se review karein taaki sab supported feel karein.',
        'Ghar mein chhote support aur care ko notice karein aur warmly appreciate karein.',
      ],
      hi: [
        'सप्ताह में एक शांत पारिवारिक समय सुरक्षित रखें और पहले बने सौहार्द को बनाए रखें।',
        'घरेलू ज़िम्मेदारियों के संतुलन की शांत समीक्षा करें ताकि सभी सहज रहें।',
        'परिवार में छोटे सहयोगों को स्नेहपूर्वक सराहें।',
      ],
    },
    whatToWatch: {
      en: [
        'Avoid letting work urgency crowd out family time once things feel calmer.',
        'Do not reopen settled disagreements unnecessarily.',
        'Avoid multitasking on screens during important home conversations.',
      ],
      hinglish: [
        'Mahol shaant hone ke baad work urgency ko family time par haavi mat hone dein.',
        'Jo puraani baatein sulajh chuki hain unhe dobara khinchne se bachein.',
        'Ghar ki zaroori baat ke waqt phone par dhyan mat bhatkayein.',
      ],
      hi: [
        'वातावरण शांत होने पर काम की व्यस्तता को पारिवारिक समय पर हावी न होने दें।',
        'सुलझ चुके पुराने विवादों को दोबारा न उछालें।',
        'महत्वपूर्ण पारिवारिक बातचीत में फ़ोन पर ध्यान न भटकाएं।',
      ],
    },
  },
  education: {
    phaseNames: POST_GOOD_FOLLOWTHROUGH_NAMES,
    whatToDo: {
      en: [
        'Consolidate what you mastered, keep light review notes fresh, and protect steady sleep.',
        'Review feedback from recent milestones and reinforce strong study habits.',
        'Balance ongoing coursework with calm rest so focus stays crisp.',
      ],
      hinglish: [
        'Jo topics pakke ho gaye hain unhe consolidate karein, light revision notes rakhein aur neend protect karein.',
        'Recent milestones ka feedback review karein aur apni study rhythm maintain rakhein.',
        'Padhai ke saath calm rest balance rakhein taaki focus sharp bana rahe.',
      ],
      hi: [
        'सीखे हुए विषयों को समेकित करें, संक्षिप्त दोहराव जारी रखें और पर्याप्त नींद लें।',
        'हाल के परिणामों की समीक्षा करें और अपनी अध्ययन लय बनाए रखें।',
        'पढ़ाई और विश्राम का संतुलन बनाए रखें ताकि एकाग्रता बनी रहे।',
      ],
    },
    whatToWatch: {
      en: [
        'Avoid dropping steady weekly review once initial pressure eases.',
        'Do not trade sleep for late-night cramming.',
        'Avoid spreading attention across unrelated distractions.',
      ],
      hinglish: [
        'Shuruati pressure kam hone par weekly review chhodne se bachein.',
        'Neend kharab karke late-night cramming mat karein.',
        'Unrelated distractions mein apna focus mat bhatkayein.',
      ],
      hi: [
        'शुरुआती दबाव कम होने पर साप्ताहिक दोहराव न छोड़ें।',
        'नींद त्यागकर देर रात तक रटने से बचें।',
        'अनावश्यक भटकाव से अपनी एकाग्रता बचाएं।',
      ],
    },
  },
  travel: {
    phaseNames: POST_GOOD_FOLLOWTHROUGH_NAMES,
    whatToDo: {
      en: [
        'Settle into local routines, confirm essential contacts, and keep documents safely organized.',
        'Review budgets and pace comfortably once the main move or trip completes.',
        'Build steady community and day-to-day rhythm in your new setting.',
      ],
      hinglish: [
        'Local routine mein settle hon, zaroori contacts confirm karein aur documents safely organize rakhein.',
        'Main trip ya shift ke baad budget aur daily pace shaanti se review karein.',
        'Naye mahol mein steady day-to-day rhythm aur support circle build karein.',
      ],
      hi: [
        'स्थानीय दिनचर्या में सहजता से बसें, आवश्यक संपर्क पक्के करें और दस्तावेज़ सुरक्षित रखें।',
        'मुख्य यात्रा या स्थानांतरण के बाद बजट और गति की शांत समीक्षा करें।',
        'नए परिवेश में संतुलित दैनिक क्रम स्थापित करें।',
      ],
    },
    whatToWatch: {
      en: [
        'Avoid overpacking your schedule before you have recovered from transition fatigue.',
        'Do not neglect local registration, renewal, or compliance dates.',
        'Avoid rushing new commitments before day-to-day logistics feel settled.',
      ],
      hinglish: [
        'Transition ki thakaan utarne se pehle apna schedule overpack karne se bachein.',
        'Local registration ya renewal dates ko miss mat karein.',
        'Daily logistics settle hone se pehle naye commitments jaldi mat uthayein.',
      ],
      hi: [
        'यात्रा या बदलाव की थकान उतरे बिना कार्यक्रम को अत्यधिक व्यस्त न बनाएं।',
        'स्थानीय पंजीकरण या नवीनीकरण तिथियों की अनदेखी न करें।',
        'दैनिक व्यवस्था स्थिर होने से पहले नई ज़िम्मेदारियां जल्दबाज़ी में न लें।',
      ],
    },
  },
  default: {
    phaseNames: POST_GOOD_FOLLOWTHROUGH_NAMES,
    whatToDo: {
      en: [
        'Settle into your updated rhythm, review results from the prior stretch, and protect the gains you made.',
        'Keep steady weekly checkpoints so progress compounds calmly without avoidable strain.',
        'Simplify your next two priorities and reinforce what worked well.',
      ],
      hinglish: [
        'Apne updated rhythm mein settle hon, pichhle stretch ke results review karein aur gains protect karein.',
        'Steady weekly check-in rakhein taaki progress bina strain ke compound hoti rahe.',
        'Agle 2 priorities simple rakhein aur jo kaam aaya use strengthen karein.',
      ],
      hi: [
        'अपनी नई लय में स्थिर हों, पिछले चरण के परिणामों की समीक्षा करें और प्राप्त प्रगति की रक्षा करें।',
        'साप्ताहिक समीक्षा बनाए रखें ताकि प्रगति बिना तनाव के आगे बढ़े।',
        'अगली दो प्राथमिकताएं सरल रखें और सफल आदतों को सुदृढ़ करें।',
      ],
    },
    whatToWatch: {
      en: [
        'Avoid losing steady habits once initial urgency fades.',
        'Do not overcommit to extra side obligations before recent gains feel solid.',
        'Avoid unnecessary detours while your core direction is working.',
      ],
      hinglish: [
        'Shuruati urgency kam hone par apni steady habits mat chhodein.',
        'Recent gains solid hone se pehle extra commitments mat uthayein.',
        'Jab core direction kaam kar rahi ho toh bina wajah naye detours se bachein.',
      ],
      hi: [
        'शुरुआती तात्कालिकता कम होने पर नियमित आदतें न छोड़ें।',
        'हाल की प्रगति स्थिर होने से पहले अतिरिक्त ज़िम्मेदारियां न लें।',
        'जब मुख्य दिशा सही चल रही हो तो अनावश्यक भटकाव से बचें।',
      ],
    },
  },
};

const EXTRA_DISTINCT_DO: Record<TopicBucket, Record<LanguageCode, string[]>> = {
  career: {
    en: ['Check progress against your 90-day work goals and protect steady delivery.', 'Keep trusted mentors updated on completed milestones so goodwill stays strong.'],
    hinglish: ['Apne 90-day work goals par progress review karein aur steady delivery protect karein.', 'Trusted mentors ko completed milestones ke updates dete rahein taaki goodwill strong rahe.'],
    hi: ['अपने कार्य लक्ष्यों की प्रगति की समीक्षा करें और स्थिर प्रदर्शन बनाए रखें।', 'भरोसेमंद मार्गदर्शकों से जुड़े रहें ताकि सहयोग सहजता से बना रहे।'],
  },
  marriage: {
    en: ['Review how communication feels in everyday moments and keep expectations clear.', 'Give steady space for both families to stay comfortable with the pace.'],
    hinglish: ['Dekhein ki everyday communication kaisa lag raha hai aur expectations simple rakhein.', 'Dono parivaaron ko comfortable pace ke liye steady space dein.'],
    hi: ['दैनिक संवाद के सहज अनुभव की समीक्षा करें और अपेक्षाएं सरल रखें।', 'दोनों परिवारों को सहज गति के लिए पर्याप्त समय दें।'],
  },
  money: {
    en: ['Re-check monthly savings targets and keep fixed obligations comfortable.', 'Review asset allocation calmly once inflows settle.'],
    hinglish: ['Monthly savings target re-check karein aur fixed expenses comfortable limit mein rakhein.', 'Inflows settle hone par apni savings allocation shaanti se review karein.'],
    hi: ['मासिक बचत लक्ष्य की समीक्षा करें और स्थायी खर्च सीमित रखें।', 'आय स्थिर होने पर अपनी बचत व्यवस्था का शांत मूल्यांकन करें।'],
  },
  property: {
    en: ['Verify handover milestones, utility transfers, and maintenance paperwork cleanly.', 'Keep a small reserve set aside for post-move setup or repairs.'],
    hinglish: ['Handover milestones, utility transfers aur society paperwork cleanly check karein.', 'Post-move setup aur chhote repairs ke liye thoda reserve alag rakhein.'],
    hi: ['कब्ज़े की प्रक्रिया और आवश्यक कागज़ात व्यवस्थित रूप से जांचें।', 'शिफ्टिंग या मरम्मत के लिए एक छोटा अतिरिक्त कोष अलग रखें।'],
  },
  health: {
    en: ['Keep morning light, steady meals, and calm evening wind-down consistent week to week.', 'Review energy and sleep patterns gently and adjust workload before fatigue builds.'],
    hinglish: ['Subah ki dhoop, regular meals aur calm evening routine har hafte consistent rakhein.', 'Energy aur neend ka pattern gently review karein aur thakaan badhne se pehle load kam karein.'],
    hi: ['सुबह की रोशनी, नियमित भोजन और शांत रात्रि विश्राम को हर सप्ताह बनाए रखें।', 'ऊर्जा और नींद के स्तर की समीक्षा करें और थकान बढ़ने से पहले कार्यभार संतुलित करें।'],
  },
  family: {
    en: ['Protect one unhurried weekly family meal or check-in without distractions.', 'Notice small acts of support at home and acknowledge them warmly.'],
    hinglish: ['Hafte mein ek bina phone wala family meal ya shaant check-in protect karein.', 'Ghar mein chhote support ko notice karein aur pyaar se appreciate karein.'],
    hi: ['सप्ताह में एक शांत पारिवारिक भोजन या संवाद का समय सुरक्षित रखें।', 'घर में छोटे सहयोगों को स्नेहपूर्वक सराहें।'],
  },
  education: {
    en: ['Consolidate revision notes and test recall with short timed quizzes.', 'Balance study hours with light exercise so concentration stays crisp.'],
    hinglish: ['Short revision notes consolidate karein aur timed practice se recall check karein.', 'Padhai ke saath halka movement rakhein taaki focus sharp rahe.'],
    hi: ['संक्षिप्त नोट्स समेकित करें और समयबद्ध अभ्यास से स्मरण जांचें।', 'पढ़ाई के साथ हल्का व्यायाम रखें ताकि एकाग्रता बनी रहे।'],
  },
  travel: {
    en: ['Confirm local routines, transport, and support contacts once settled.', 'Keep travel schedules flexible enough to absorb minor delays calmly.'],
    hinglish: ['Settle hone par local routine, transport aur zaroori contacts confirm kar lein.', 'Travel schedule mein thoda buffer rakhein taaki chhoti delay stress na de.'],
    hi: ['नए स्थान पर बसने के बाद दैनिक व्यवस्था और संपर्क पक्के करें।', 'यात्रा कार्यक्रम में थोड़ा अतिरिक्त समय रखें ताकि छोटी देरी से तनाव न हो।'],
  },
  default: {
    en: ['Review what worked so far and simplify your next two priorities.', 'Keep steady weekly checkpoints so progress stays calm and measurable.'],
    hinglish: ['Ab tak jo kaam aaya use review karein aur agle 2 priorities simple rakhein.', 'Steady weekly check-in rakhein taaki progress calm aur measurable rahe.'],
    hi: ['अब तक जो सफल रहा उसकी समीक्षा करें और अगली दो प्राथमिकताएं सरल रखें।', 'साप्ताहिक समीक्षा रखें ताकि प्रगति शांत और स्थिर बनी रहे।'],
  },
};

const EXTRA_DISTINCT_WATCH: Record<TopicBucket, Record<LanguageCode, string[]>> = {
  career: {
    en: ['Avoid letting minor workplace noise pull focus away from your main goal.', 'Do not overcommit to side tasks that dilute core work quality.'],
    hinglish: ['Chhoti office friction ko apne main career goal se focus hatane mat dein.', 'Side tasks mein itna mat uljhein ki core work quality kam ho.'],
    hi: ['छोटी कार्यालयी उलझनों को अपने मुख्य लक्ष्य से ध्यान न भटकाने दें।', 'अतिरिक्त छोटे कामों में उलझकर मुख्य कार्य की गुणवत्ता न घटाएं।'],
  },
  marriage: {
    en: ['Avoid letting busy schedules turn into emotional distance.', 'Do not read silence as rejection before asking calmly.'],
    hinglish: ['Busy schedule ki wajah se emotional distance mat badhne dein.', 'Calmly pooche bina chuppi ko galat matlab mat dein.'],
    hi: ['व्यस्तता के कारण भावनात्मक दूरी न बढ़ने दें।', 'शांति से पूछे बिना मौन का गलत अर्थ न निकालें।'],
  },
  money: {
    en: ['Avoid impulse upgrades before quarterly cash flow is reviewed.', 'Do not leave recurring subscriptions or small fees unchecked.'],
    hinglish: ['Cash flow check kiye bina impulse upgrades karne se bachein.', 'Recurring charges aur chhoti fees ko unchecked mat chhodein.'],
    hi: ['नकदी प्रवाह जांचे बिना आवेग में बड़े खर्च न करें।', 'नियमित छोटे खर्चों और शुल्कों की अनदेखी न करें।'],
  },
  property: {
    en: ['Avoid verbal changes to finishing specs or handover scope.', 'Do not rush final sign-off without inspecting snag items carefully.'],
    hinglish: ['Finishing specs ya handover scope mein verbal changes mat maanein.', 'Snag list check kiye bina final sign-off mein jaldi mat karein.'],
    hi: ['अंतिम सुविधाओं या कब्ज़े की शर्तों में मौखिक बदलाव न मानें।', 'पूरी जांच के बिना अंतिम स्वीकृति देने में जल्दबाज़ी न करें।'],
  },
  health: {
    en: ['Avoid letting work deadlines crowd out sleep and hydration.', 'Do not ignore recurring fatigue signals when your schedule gets busy.'],
    hinglish: ['Deadlines ke chakkar mein neend aur paani skip karne se bachein.', 'Busy weeks mein baar-baar aane wali thakaan ko ignore mat karein.'],
    hi: ['काम की व्यस्तता में नींद और पानी की अनदेखी न करें।', 'व्यस्त सप्ताहों में बार-बार आने वाली थकान के संकेतों को नज़रअंदाज़ न करें।'],
  },
  family: {
    en: ['Avoid multitasking on your phone during important family talks.', 'Do not let minor misunderstandings linger unspoken for weeks.'],
    hinglish: ['Zaroori parivaar baat ke dauran phone par dhyan mat bhatkayein.', 'Chhoti galatfehmi ko hafton tak andar mat dabaye rakhein.'],
    hi: ['महत्वपूर्ण पारिवारिक बातचीत के दौरान फ़ोन पर ध्यान न भटकाएं।', 'छोटी गलतफहमियों को लंबे समय तक अनकहा न छोड़ें।'],
  },
  education: {
    en: ['Avoid skipping weekly self-tests when routine gets comfortable.', 'Do not let exam anxiety rush careful reading of questions.'],
    hinglish: ['Routine comfortable lagne par weekly practice test skip mat karein.', 'Exam pressure mein sawaal dhyan se padhe bina jaldi tick mat karein.'],
    hi: ['दिनचर्या सहज लगने पर साप्ताहिक अभ्यास परीक्षा न छोड़ें।', 'दबाव में प्रश्न ध्यान से पढ़े बिना जल्दबाज़ी में उत्तर न दें।'],
  },
  travel: {
    en: ['Avoid overpacking itineraries with back-to-back commitments.', 'Do not ignore local weather or transit advisories before setting out.'],
    hinglish: ['Itinerary mein back-to-back tight plans bharne se bachein.', 'Nikalne se pehle local weather aur transit updates check karna mat bhoolein.'],
    hi: ['यात्रा कार्यक्रम को लगातार व्यस्त योजनाओं से न भरें।', 'प्रस्थान से पहले मौसम और यातायात की जानकारी अवश्य जांचें।'],
  },
  default: {
    en: ['Avoid losing steady habits once initial urgency fades.', 'Do not take on extra commitments without checking your bandwidth first.'],
    hinglish: ['Shuruati urgency kam hone par apni steady habits mat chhodein.', 'Apni bandwidth check kiye bina naye commitments mat uthayein.'],
    hi: ['शुरुआती तात्कालिकता कम होने पर नियमित आदतें न छोड़ें।', 'अपनी क्षमता जांचे बिना अतिरिक्त ज़िम्मेदारियां न लें।'],
  },
};

const DAY_LEVEL_PHASE_COPY = {
  en: {
    goodDo: [
      'Send your key message, proposal, or priority outreach inside this clear slot.',
      'Use this clear slot to follow up, share your key points, and ask for a crisp next step.',
      'Close pending confirmations or schedule your highest-priority conversation during this window.',
      'Lock in scheduling or align with decision-makers while clarity is high.',
    ],
    prepDo: [
      'Rehearse key points, proofread your draft, and double-check attachments calmly.',
      'Organize references, numbers, and backup examples so your message lands cleanly.',
      'Handle routine coordination and confirm logistics ahead of your main slot.',
      'Refine your written summary and check timing details quietly.',
    ],
    carefulDo: [
      'Keep interactions light, stick to routine tasks, and double-check written details before sending.',
      'Use this day for solo review and quiet edits rather than forcing high-stakes outreach.',
      'Hold sensitive requests for a clearer slot and gather facts calmly.',
      'Confirm logistics calmly without pushing for an immediate final answer.',
    ],
    watch: [
      'Avoid rushing into a final commitment without confirming written details.',
      'Avoid over-explaining under pressure; keep your points concise and factual.',
      'Watch out for last-minute schedule changes or unclear expectations.',
      'Avoid heated back-and-forth or reacting to vague messages before verifying.',
    ],
  },
  hinglish: {
    goodDo: [
      'Apna sabse important message, proposal ya key baat is clear slot mein rakhein.',
      'Is supportive slot mein follow-up karein, key points rakhein aur clear next step maangein.',
      'High-priority message ya confirmation is window mein bhejna sabse smooth rahega.',
      'Decision-makers ke saath alignment ya schedule lock karne ke liye yeh slot best rahega.',
    ],
    prepDo: [
      'Apne main points revise karein, draft check karein aur attachments calmly verify karein.',
      'References, numbers aur examples ek jagah organize karein taaki baat clear rahe.',
      'Routine coordination aur logistics confirm kar lein taaki main slot mein rush na ho.',
      'Apna written summary refine karein aur timing details calmly check karein.',
    ],
    carefulDo: [
      'Din ko light rakhein, routine kaam nipatayein aur koi bhi message bhejne se pehle double-check karein.',
      'High-stakes outreach ke bajay solo review aur quiet edits ke liye yeh din zyada sahi hai.',
      'Sensitive baat ko agle clear slot par rakhein aur abhi sirf facts collect karein.',
      'Immediate final haan ya na khinchne ke bajay calmly logistics verify karein.',
    ],
    watch: [
      'Bina written confirmation ke jaldi final commitment karne se bachein.',
      'Pressure mein over-explain karne ke bajay baat short aur factual rakhein.',
      'Last-minute schedule mismatch ya unclear expectations par dhyan rakhein.',
      'Vague message ya chhoti friction par turant react karne se bachein.',
    ],
  },
  hi: {
    goodDo: [
      'अपना सबसे महत्वपूर्ण संदेश, प्रस्ताव या बातचीत इस अनुकूल समय में रखें।',
      'इस स्पष्ट समय में फॉलो-अप करें, मुख्य बिंदु रखें और अगला ठोस कदम तय करें।',
      'प्राथमिक संदेश या पुष्टि भेजने के लिए इस अवधि का उपयोग करें।',
      'निर्णायक लोगों से समय तय करने या सहमति बनाने के लिए यह चरण श्रेष्ठ है।',
    ],
    prepDo: [
      'अपने मुख्य बिंदुओं का अभ्यास करें, मसौदा जांचें और आवश्यक दस्तावेज़ तैयार रखें।',
      'आंकड़े, संदर्भ और उदाहरण व्यवस्थित करें ताकि बात स्पष्ट रहे।',
      'सामान्य समन्वय और व्यवस्थाएं पहले से पक्की कर लें।',
      'अपना लिखित सारांश सुधारें और समय की बारीकियां शांत मन से जांचें।',
    ],
    carefulDo: [
      'दिन को हल्का रखें, नियमित कार्य निपटाएं और कोई भी संदेश भेजने से पहले दोबारा पढ़ें।',
      'बड़ी पहल के बजाय शांत तैयारी और समीक्षा के लिए इस दिन का उपयोग करें।',
      'संवेदनशील विषय को अधिक स्पष्ट दिन के लिए टालें और केवल तथ्य जुटाएं।',
      'तुरंत अंतिम उत्तर लेने के बजाय शांति से व्यवस्था की पुष्टि करें।',
    ],
    watch: [
      'लिखित पुष्टि के बिना जल्दबाज़ी में अंतिम वादा करने से बचें।',
      'दबाव में अनावश्यक विस्तार के बजाय संक्षिप्त और तथ्यात्मक बात रखें।',
      'अंतिम समय के समय-परिवर्तन या अस्पष्ट अपेक्षाओं से सावधान रहें।',
      'अस्पष्ट संदेश या छोटी उलझन पर तुरंत प्रतिक्रिया देने से बचें।',
    ],
  },
};

const TRANSIT_SIGNS_V3 = [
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

const MONTH_ABBR_TO_NUM_V3: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function parsePhaseStartIso(dateRange: string): string | null {
  const m = String(dateRange || '').match(
    /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)(?:\s*[–-]\s*(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec))?\s+(\d{4})\b/i
  );
  if (!m) return null;
  const mon = MONTH_ABBR_TO_NUM_V3[m[1].slice(0, 3).toLowerCase()];
  const yr = Number.parseInt(m[2], 10);
  if (!mon || !yr) return null;
  return `${yr}-${String(mon).padStart(2, '0')}-15`;
}

function getComputedTransitForPhase(
  chart: ChartResult | undefined,
  planet: 'Jupiter' | 'Saturn',
  phaseIso: string | null,
  moonSignIndex: number,
  ascSignIndex: number
): {sign: string; houseFromMoon: number; houseFromLagna: number} | null {
  const t = chart?.transits?.planets?.find((p) => p.planet === planet);
  if (!t) return null;
  let signIdx = t.currentSignIndex;
  if (phaseIso && t.ingressesNext24Months?.length) {
    const sorted = [...t.ingressesNext24Months].sort((a, b) => a.date.localeCompare(b.date));
    for (const ing of sorted) {
      if (ing.date <= phaseIso) {
        signIdx = ing.toSignIndex;
      } else {
        break;
      }
    }
  }
  const safeIdx = ((signIdx % 12) + 12) % 12;
  return {
    sign: TRANSIT_SIGNS_V3[safeIdx],
    houseFromMoon: ((safeIdx - moonSignIndex + 12) % 12) + 1,
    houseFromLagna: ((safeIdx - ascSignIndex + 12) % 12) + 1,
  };
}

function buildPhaseChartReason(params: {
  status: 'good' | 'prepare' | 'careful';
  isPostGoodPhase: boolean;
  bucket: TopicBucket;
  mdLord: string;
  adLord: string;
  moonSign: string;
  hasSadeSati: boolean;
  sadeSatiPhase?: string;
  lang: LanguageCode;
  chart?: ChartResult;
  timeUnknown?: boolean;
  dateRange?: string;
  idx?: number;
}): string {
  const {
    status,
    isPostGoodPhase,
    bucket,
    mdLord,
    adLord,
    moonSign,
    hasSadeSati,
    sadeSatiPhase,
    lang,
    chart,
    timeUnknown = false,
    dateRange = '',
    idx = 0,
  } = params;

  const moonSignIndex = chart?.planets?.Moon?.signIndex ?? 0;
  const ascSignIndex = chart?.ascendant?.signIndex ?? 0;
  const phaseIso = parsePhaseStartIso(dateRange);
  const sat = getComputedTransitForPhase(chart, 'Saturn', phaseIso, moonSignIndex, ascSignIndex);
  const jup = getComputedTransitForPhase(chart, 'Jupiter', phaseIso, moonSignIndex, ascSignIndex);

  const adEndIso = chart?.dasha?.currentAntardasha?.endDate?.slice(0, 10) ?? '';
  const nextAdLord = chart?.dasha?.nextAntardashas?.[0]?.lord ?? '';
  const adEndMonthLabel = adEndIso ? formatMonthYearOnly(adEndIso) : '';
  const phaseMonthPrefix = phaseIso ? phaseIso.slice(0, 7) : '';
  const adShiftInOrNearPhase = Boolean(
    adEndIso &&
      nextAdLord &&
      phaseMonthPrefix &&
      (adEndIso.slice(0, 7) === phaseMonthPrefix ||
        (phaseMonthPrefix > adEndIso.slice(0, 7) && idx >= 1))
  );

  const satHouseEn = sat
    ? !timeUnknown
      ? `${ordinal(sat.houseFromLagna)} from lagna`
      : `${ordinal(sat.houseFromMoon)} from ${moonSign} Moon`
    : '';
  const jupHouseEn = jup
    ? !timeUnknown
      ? `${ordinal(jup.houseFromLagna)} from lagna`
      : `${ordinal(jup.houseFromMoon)} from ${moonSign} Moon`
    : '';
  const satHouseHi = sat
    ? !timeUnknown
      ? `लग्न से ${sat.houseFromLagna}वें भाव`
      : `${moonSign} चंद्र से ${sat.houseFromMoon}वें भाव`
    : '';
  const jupHouseHi = jup
    ? !timeUnknown
      ? `लग्न से ${jup.houseFromLagna}वें भाव`
      : `${moonSign} चंद्र से ${jup.houseFromMoon}वें भाव`
    : '';

  if (status === 'good') {
    if (jup) {
      if (lang === 'hi') {
        return `गोचर गुरु ${jup.sign} (${jupHouseHi}) और ${mdLord}–${adLord} दशा कदमों को बल देते हैं।`;
      }
      if (lang === 'hinglish') {
        return `Jupiter ${jup.sign} mein (${jupHouseEn}) aur ${mdLord}–${adLord} active steps ko support dete hain.`;
      }
      return `Jupiter in ${jup.sign} (${jupHouseEn}) under ${mdLord}–${adLord} — backs action.`;
    }
    if (lang === 'hi') return `${mdLord}–${adLord} दशा और ${moonSign} चंद्र का सीधा सहयोग सक्रिय है।`;
    if (lang === 'hinglish') return `${mdLord}–${adLord} dasha aur ${moonSign} Moon ka direct support active hai.`;
    return `${mdLord}–${adLord} period aligns directly with ${moonSign} Moon — backs action.`;
  }

  if (status === 'careful') {
    if (hasSadeSati && sat) {
      if (lang === 'hi') {
        return `शनि ${sat.sign} में (${moonSign} चंद्र पर साढ़े साती) — धीमी और जाँची हुई गति रखें।`;
      }
      if (lang === 'hinglish') {
        return `Saturn ${sat.sign} mein (${moonSign} Moon par Sade Sati) — pace slow aur verified rakhein.`;
      }
      return `Saturn in ${sat.sign} (Sade Sati ${sadeSatiPhase || 'active'} over ${moonSign} Moon) — slow down, verify.`;
    }
    if (sat) {
      const tailEn = bucket === 'health' ? 'protect rest and avoid strain' : 'slow down, verify terms';
      const tailHinglish = bucket === 'health' ? 'neend aur rest ko priority dein' : 'slow chalein aur terms verify karein';
      const tailHi = bucket === 'health' ? 'आराम और नींद को प्राथमिकता दें' : 'धीमी गति रखें और शर्तें जाँचें';
      if (lang === 'hi') {
        return `शनि ${sat.sign} में (${satHouseHi}) गोचर कर रहा है — ${tailHi}।`;
      }
      if (lang === 'hinglish') {
        return `Saturn ${sat.sign} mein (${satHouseEn}) transit kar raha hai — ${tailHinglish}.`;
      }
      return `Saturn in ${sat.sign} (${satHouseEn}) — ${tailEn}.`;
    }
    if (lang === 'hi') return `${mdLord}–${adLord} चक्र में ${moonSign} चंद्र पर दबाव धीमी गति मांगता है।`;
    if (lang === 'hinglish') return `${mdLord}–${adLord} mein ${moonSign} Moon par pressure slow pace maangta hai.`;
    return `Pressure across ${moonSign} Moon in ${mdLord}–${adLord} — slow down and verify.`;
  }

  if (adShiftInOrNearPhase && nextAdLord && adEndMonthLabel) {
    if (lang === 'hi') {
      return `${adEndMonthLabel} में ${adLord} से ${nextAdLord} अंतर्दशा बदलाव — ${isPostGoodPhase ? 'प्राप्त स्थिरता संभालें' : 'तैयारी पूरी रखें'}।`;
    }
    if (lang === 'hinglish') {
      return `${adEndMonthLabel} mein ${adLord} se ${nextAdLord} Antardasha shift — ${isPostGoodPhase ? 'gains consolidate karein' : 'groundwork ready rakhein'}.`;
    }
    return `${adLord} shifts to ${nextAdLord} sub-period (${adEndMonthLabel}) — ${isPostGoodPhase ? 'protect gains' : 'finish groundwork'}.`;
  }

  if (idx % 2 === 1 && jup) {
    const tailEn = isPostGoodPhase ? 'consolidate results steadily' : 'build quiet groundwork';
    const tailHinglish = isPostGoodPhase ? 'results steady karein' : 'quiet groundwork banayein';
    const tailHi = isPostGoodPhase ? 'परिणाम स्थिर रखें' : 'शांत तैयारी मजबूत करें';
    if (lang === 'hi') {
      return `गोचर गुरु ${jup.sign} (${jupHouseHi}) और ${mdLord}–${adLord} — ${tailHi}।`;
    }
    if (lang === 'hinglish') {
      return `Jupiter ${jup.sign} mein (${jupHouseEn}) under ${mdLord}–${adLord} — ${tailHinglish}.`;
    }
    return `Jupiter in ${jup.sign} (${jupHouseEn}) — ${tailEn}.`;
  }

  if (sat) {
    const tailEn = isPostGoodPhase
      ? 'steady pace locks earlier wins'
      : bucket === 'health'
        ? 'consistent daily rhythm protects stamina'
        : 'patient preparation pays off';
    const tailHinglish = isPostGoodPhase
      ? 'steady pace gains bachata hai'
      : bucket === 'health'
        ? 'regular routine stamina bachata hai'
        : 'patient groundwork kaam aata hai';
    const tailHi = isPostGoodPhase
      ? 'स्थिर गति पिछले परिणाम सुरक्षित रखती है'
      : bucket === 'health'
        ? 'नियमित दिनचर्या ऊर्जा बचाती है'
        : 'धैर्यपूर्ण तैयारी लाभ देती है';
    if (lang === 'hi') {
      return `गोचर शनि ${sat.sign} (${satHouseHi}) — ${tailHi}।`;
    }
    if (lang === 'hinglish') {
      return `Saturn ${sat.sign} mein (${satHouseEn}) — ${tailHinglish}.`;
    }
    return `Saturn in ${sat.sign} (${satHouseEn}) — ${tailEn}.`;
  }

  if (lang === 'hi') return `${mdLord}–${adLord} और ${moonSign} चंद्र — ${isPostGoodPhase ? 'नियमित गति बनाए रखें' : 'ठोस तैयारी रखें'}।`;
  if (lang === 'hinglish') return `${mdLord}–${adLord} aur ${moonSign} Moon — ${isPostGoodPhase ? 'steady rhythm rakhein' : 'groundwork ready rakhein'}.`;
  return `${mdLord}–${adLord} across ${moonSign} Moon — ${isPostGoodPhase ? 'hold a steady rhythm' : 'build clear groundwork'}.`;
}

function tokenOverlapScore(a: string, b: string): number {
  const toSet = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .replace(/[^a-z0-9\u0900-\u097f]+/g, ' ')
        .trim()
        .split(/\s+/)
        .filter((w) => w.length >= 3)
    );
  const sa = toSet(a);
  const sb = toSet(b);
  if (sa.size === 0 || sb.size === 0) return 0;
  let inter = 0;
  for (const t of sa) {
    if (sb.has(t)) inter++;
  }
  return inter / Math.min(sa.size, sb.size);
}

function buildConciseSecondAction(params: {
  bucket: TopicBucket;
  status: 'good' | 'prepare' | 'careful';
  isPostGoodPhase: boolean;
  lang: LanguageCode;
  idx: number;
  usedDo: Set<string>;
  primaryDo: string;
}): string {
  const {bucket, status, isPostGoodPhase, lang, idx, usedDo, primaryDo} = params;

  const getPool = (): string[] => {
    if (isPostGoodPhase) {
      if (bucket === 'health') {
        if (lang === 'hi') {
          return [
            'नींद और शाम के विश्राम के घंटे नियमित रखें।',
            'साप्ताहिक ऊर्जा स्तर देखकर कार्यभार संतुलित रखें।',
            'सुबह की हल्की सैर और पानी की आदत जारी रखें।',
            'लक्षण दोबारा उभरें तो समय पर डॉक्टर से फ़ॉलो-अप करें।',
          ];
        }
        if (lang === 'hinglish') {
          return [
            'Sleep aur evening rest rhythm steady rakhein.',
            'Weekly energy patterns review karke load balanced rakhein.',
            'Subah ki light walk aur regular hydration continue rakhein.',
            'Doctor follow-up aur basic vitals ka simple rhythm banaye rakhein.',
          ];
        }
        return [
          'Keep sleep and evening recovery hours consistent.',
          'Review weekly energy patterns and keep load balanced.',
          'Maintain light morning movement and regular hydration.',
          'Keep routine medical follow-ups on a steady schedule.',
        ];
      }
      if (lang === 'hi') {
        return [
          'मुख्य कार्य-परिणाम दर्ज करें और कार्यभार संतुलित रखें।',
          'साप्ताहिक प्राथमिकताएँ सीमित रखें ताकि गुणवत्ता बनी रहे।',
          'नए दायित्व लेने से पहले मौजूदा काम की स्थिरता जाँचें।',
          'टीम या परिजनों के साथ अपेक्षाएँ सरल और लिखित रखें।',
        ];
      }
      if (lang === 'hinglish') {
        return [
          'Completed outcomes note karein aur workload balanced rakhein.',
          'Weekly priorities narrow rakhein taaki quality steady rahe.',
          'Naye commitments se pehle existing deliverables settle karein.',
          'Key expectations aur timelines simple aur written rakhein.',
        ];
      }
      return [
        'Log key outcomes and keep workload steady.',
        'Keep weekly priorities narrow and focused.',
        'Settle current deliverables before adding scope.',
        'Keep expectations and timelines written clearly.',
      ];
    }

    if (bucket === 'health') {
      if (status === 'good') {
        if (lang === 'hi') {
          return [
            'हल्का दैनिक व्यायाम और नियमित भोजन समय तय करें।',
            'सुबह की धूप और समय पर विश्राम की आदत पक्की करें।',
            'साप्ताहिक ऊर्जा और नींद का सरल रिकॉर्ड रखें।',
            'लंबित सामान्य स्वास्थ्य जाँच इसी चरण में पूरी करें।',
          ];
        }
        if (lang === 'hinglish') {
          return [
            'Light daily movement aur regular meal timings lock karein.',
            'Subah ki dhoop aur fixed bedtime habit pakki karein.',
            'Weekly energy aur sleep hours ka simple track rakhein.',
            'Pending preventive health checkup isi stretch mein complete karein.',
          ];
        }
        return [
          'Lock consistent meal timings and gentle daily movement.',
          'Anchor morning sunlight and a fixed wind-down bedtime.',
          'Track weekly energy and sleep hours to lock what works.',
          'Complete any pending routine preventive checkups now.',
        ];
      }
      if (status === 'careful') {
        if (lang === 'hi') {
          return [
            'लगातार थकान पर डॉक्टर से सामान्य जाँच तय करें।',
            'शाम का स्क्रीन समय और देर रात का काम कम करें।',
            'दोपहर में छोटा विश्राम और पर्याप्त पानी सुनिश्चित करें।',
            'एक ही सप्ताह में यात्रा और भारी तनाव साथ न जोड़ें।',
          ];
        }
        if (lang === 'hinglish') {
          return [
            'Lagatar thakaan ho toh doctor se basic checkup karwayein.',
            'Shaam ka screen load aur late-night kaam kam karein.',
            'Din mein hydration aur short recovery breaks fix rakhein.',
            'Heavy travel aur high-stress tasks ko alag hafton mein baantein.',
          ];
        }
        return [
          'Schedule a routine medical checkup if fatigue persists.',
          'Cut back evening screen load and late-night work hours.',
          'Keep hydration and short daytime recovery breaks steady.',
          'Avoid stacking heavy travel with high-stress deadlines.',
        ];
      }
      // health prepare
      if (lang === 'hi') {
        return [
          'नींद के घंटे और भोजन समय का एक सप्ताह रिकॉर्ड रखें।',
          'हल्की सैर या स्ट्रेचिंग रोज़ 20 मिनट निश्चित करें।',
          'थकान बढ़ाने वाले काम के समय पहचानकर आराम जोड़ें।',
          'बुनियादी स्वास्थ्य जाँच की सूची तैयार करें।',
        ];
      }
      if (lang === 'hinglish') {
        return [
          'Sleep hours aur meal timings ka ek hafte ka simple log rakhein.',
          'Roz 20 minute light walk ya gentle stretching add karein.',
          'Energy drain karne wale triggers note karke shaam ko rest badhayein.',
          'Doctor visit ke liye basic symptoms aur questions note karke rakhein.',
        ];
      }
      return [
        'Keep a simple one-week log of sleep hours and meal timings.',
        'Add 20 minutes of gentle daily walking or stretching.',
        'Note what drains energy fastest and protect evening rest.',
        'List recurring fatigue questions ahead of a routine checkup.',
      ];
    }

    if (bucket === 'career') {
      if (status === 'good') {
        if (lang === 'hi') {
          return [
            'स्पष्ट भूमिका और लिखित शर्तों पर ध्यान केंद्रित रखें।',
            'चयनित अवसरों में टीम और निर्णय-अधिकार की तुलना करें।',
            'प्रमुख उपलब्धियों का संक्षिप्त विवरण बातचीत में साझा करें।',
            'समयसीमा और अपेक्षाएँ लिखित रूप में स्पष्ट करें।',
          ];
        }
        if (lang === 'hinglish') {
          return [
            'Role scope aur written terms par clear focus rakhein.',
            'Shortlisted roles mein team stability aur growth compare karein.',
            'Key measurable wins ko conversations mein crisp tareeke se rakhein.',
            'Timelines aur expectations hamesha written mein confirm karein.',
          ];
        }
        return [
          'Confirm role scope and terms in writing.',
          'Compare team stability and real ownership.',
          'Lead with 2–3 measurable recent wins.',
          'Confirm timelines and deliverables in writing.',
        ];
      }
      if (lang === 'hi') {
        return [
          'अपनी 2–3 मुख्य उपलब्धियाँ संक्षिप्त रूप में दर्ज करें।',
          'लक्ष्य भूमिका की तीन प्रमुख शर्तें पहले से तय रखें।',
          'मौजूदा काम की गुणवत्ता और विश्वसनीयता मजबूत रखें।',
          'विश्वसनीय सहकर्मियों से बाज़ार की स्थिति शांति से समझें।',
        ];
      }
      if (lang === 'hinglish') {
        return [
          'Apne 2–3 measurable outcomes short note mein ready rakhein.',
          'Target role ke 3 non-negotiable criteria likh kar clear rakhein.',
          'Current work deliverables par quality aur reliability strong rakhein.',
          'Trusted peers se market context shaanti se samjhein.',
        ];
      }
      return [
        'Keep a short note of 2–3 measurable wins.',
        'List three must-have criteria for your role.',
        'Keep quality steady on current deliverables.',
        'Gather quiet market feedback from trusted peers.',
      ];
    }

    if (bucket === 'money' || bucket === 'property') {
      if (lang === 'hi') {
        return [
          'हर बड़े खर्च से पहले सुरक्षित आपात कोष बनाए रखें।',
          'सभी कागज़ात, शुल्क और समयसीमा लिखित रूप में जाँचें।',
          'निश्चित मासिक बचत और नकदी प्रवाह अलग सुरक्षित रखें।',
          'अंतिम भुगतान से पहले स्वतंत्र तुलना और समीक्षा करें।',
        ];
      }
      if (lang === 'hinglish') {
        return [
          'Har bade commitment se pehle emergency buffer safe rakhein.',
          'Paperwork, hidden costs aur payment dates written mein verify karein.',
          'Monthly cashflow aur fixed savings target ko ring-fence rakhein.',
          'Final lock se pehle do options ka independent comparison karein.',
        ];
      }
      return [
        'Protect a liquid safety buffer before major outlays.',
        'Verify all paperwork, fees, and timelines in writing.',
        'Keep monthly cashflow and fixed savings ring-fenced.',
        'Compare two concrete alternatives before locking terms.',
      ];
    }

    if (bucket === 'marriage' || bucket === 'family') {
      if (lang === 'hi') {
        return [
          'बातचीत शांत, स्पष्ट और एक विषय पर केंद्रित रखें।',
          'साझा पारिवारिक प्राथमिकताओं पर बिना जल्दबाज़ी समय दें।',
          'अपेक्षाएँ और समयसीमा खुलकर और सम्मान से साझा करें।',
          'दैनिक पारिवारिक दिनचर्या में छोटा शांत समय निश्चित करें।',
        ];
      }
      if (lang === 'hinglish') {
        return [
          'Conversations shaant, direct aur bina urgency ke rakhein.',
          'Shared priorities aur timelines par calm check-in schedule karein.',
          'Expectations aur boundaries respect ke saath clearly share karein.',
          'Har hafte bina distraction ke thoda steady family time rakhein.',
        ];
      }
      return [
        'Keep conversations calm, direct, and unhurried.',
        'Schedule a calm check-in on shared timelines and priorities.',
        'Share expectations and boundaries clearly and respectfully.',
        'Protect regular, distraction-free time together each week.',
      ];
    }

    if (lang === 'hi') {
      return [
        'मुख्य बिंदु लिखकर एक समय में एक कदम बढ़ाएँ।',
        'सप्ताह के अंत में प्रगति की शांत समीक्षा करें।',
        'बड़े निर्णय से पहले मुख्य तथ्यों की दोबारा जाँच करें।',
        'सीमित प्राथमिकताओं पर ध्यान टिकाकर गति स्थिर रखें।',
      ];
    }
    if (lang === 'hinglish') {
      return [
        'Key points likh kar ek waqt par ek step aage badhayein.',
        'Hafte ke end mein progress ka calm review lein.',
        'Bade decision se pehle core facts dobara verify karein.',
        'Priorities narrow rakhkar apna pace steady banayein.',
      ];
    }
    return [
      'Write down key criteria and move one step at a time.',
      'Do a calm weekly review of what actually moved forward.',
      'Double-check core facts before making major commitments.',
      'Keep priorities narrow so execution stays consistent.',
    ];
  };

  const pool = getPool();
  const isAlreadyUsed = (cand: string): boolean => {
    const norm = cand.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').trim();
    if (usedDo.has(norm)) return true;
    if (primaryDo && tokenOverlapScore(cand, primaryDo) >= 0.65) return true;
    for (const prev of usedDo) {
      if (tokenOverlapScore(cand, prev) >= 0.7) return true;
    }
    return false;
  };

  for (let offset = 0; offset < pool.length; offset++) {
    const cand = pool[(idx + offset) % pool.length];
    if (!isAlreadyUsed(cand)) {
      return cand;
    }
  }
  return pool[idx % pool.length];
}

function buildRoadAheadPhases(params: {
  canonicalTimeline: CanonicalV3TimelineResult;
  bucket: TopicBucket;
  language: LanguageCode;
  mdLord?: string;
  adLord?: string;
  moonSign?: string;
  hasSadeSati?: boolean;
  sadeSatiPhase?: string;
  chart?: ChartResult;
  timeUnknown?: boolean;
}): AskV3RoadAheadPhase[] {
  const {
    canonicalTimeline,
    bucket,
    language,
    mdLord = 'Jupiter',
    adLord = 'Mercury',
    moonSign = 'Moon',
    hasSadeSati = false,
    sadeSatiPhase,
    chart,
    timeUnknown = false,
  } = params;
  const lang = normalizeLanguage(language);

  if (canonicalTimeline.includeExactDays) {
    if (canonicalTimeline.items.length === 0) return [];
    const dayBank = DAY_LEVEL_PHASE_COPY[lang];
    let goodIdx = 0;
    let prepIdx = 0;
    let carefulIdx = 0;
    const dayNames: Record<'good' | 'prepare' | 'careful', Record<LanguageCode, string[]>> = {
      good: {
        en: ['Best opening', 'Supportive window', 'Clear slot', 'Steady opening'],
        hinglish: ['Sabse clear din', 'Supportive din', 'Achha slot', 'Clear window'],
        hi: ['श्रेष्ठ अनुकूल दिन', 'सहायक दिन', 'स्पष्ट अवसर', 'अनुकूल समय'],
      },
      prepare: {
        en: ['Groundwork day', 'Planning day', 'Steady day', 'Review day'],
        hinglish: ['Taiyaari ka din', 'Planning ka din', 'Steady din', 'Review ka din'],
        hi: ['तैयारी का दिन', 'योजना का दिन', 'स्थिर दिन', 'समीक्षा का दिन'],
      },
      careful: {
        en: ['Low-stakes day', 'Quiet day', 'Paced day', 'Routine day'],
        hinglish: ['Sambhal kar chalne ka din', 'Quiet din', 'Routine din', 'Light din'],
        hi: ['संभलने का दिन', 'शांत दिन', 'सामान्य दिन', 'संयम का दिन'],
      },
    };
    const usedDayDo = new Set<string>();
    return canonicalTimeline.items.slice(0, 4).map((item, idx) => {
      const phaseName =
        item.status === 'good'
          ? dayNames.good[lang][goodIdx % dayNames.good[lang].length]
          : item.status === 'careful'
            ? dayNames.careful[lang][carefulIdx % dayNames.careful[lang].length]
            : dayNames.prepare[lang][prepIdx % dayNames.prepare[lang].length];
      const whatToDo =
        item.status === 'good'
          ? dayBank.goodDo[goodIdx++ % dayBank.goodDo.length]
          : item.status === 'careful'
            ? dayBank.carefulDo[carefulIdx++ % dayBank.carefulDo.length]
            : dayBank.prepDo[prepIdx++ % dayBank.prepDo.length];
      const whatToWatch = dayBank.watch[idx % dayBank.watch.length];
      usedDayDo.add(whatToDo.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').trim());
      const do2 = buildConciseSecondAction({
        bucket,
        status: item.status,
        isPostGoodPhase: false,
        lang,
        idx,
        usedDo: usedDayDo,
        primaryDo: whatToDo,
      });
      usedDayDo.add(do2.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').trim());
      return {
        phaseName,
        dateRange: item.dateRange,
        whatToDo,
        doActions: [whatToDo, do2],
        whatToWatch,
        chartReason: buildPhaseChartReason({
          status: item.status,
          isPostGoodPhase: false,
          bucket,
          mdLord,
          adLord,
          moonSign,
          hasSadeSati,
          sadeSatiPhase,
          lang,
          chart,
          timeUnknown,
          dateRange: item.dateRange,
          idx,
        }),
        status: item.status,
      };
    });
  }

  const areaBank = PHASE_COPY_BY_AREA_AND_STATUS[bucket] ?? PHASE_COPY_BY_AREA_AND_STATUS.default;
  const fallbackBank = PHASE_COPY_BY_AREA_AND_STATUS.default;
  const postGoodBank = POST_GOOD_COPY_BY_AREA[bucket] ?? POST_GOOD_COPY_BY_AREA.default;
  const postGoodFallback = POST_GOOD_COPY_BY_AREA.default;
  const extraDo = EXTRA_DISTINCT_DO[bucket]?.[lang] ?? EXTRA_DISTINCT_DO.default[lang];
  const extraWatch = EXTRA_DISTINCT_WATCH[bucket]?.[lang] ?? EXTRA_DISTINCT_WATCH.default[lang];

  const allItems = canonicalTimeline.items;
  const rawGoodIdx = allItems.findIndex((it) => it.status === 'good');
  // Keep 3 concise phases by default, expanding as needed to always include the shared best window + follow-through
  const items =
    rawGoodIdx >= 5
      ? [...allItems.slice(0, 3), allItems[rawGoodIdx]]
      : allItems.slice(
          0,
          rawGoodIdx >= 0
            ? Math.min(allItems.length, Math.max(3, rawGoodIdx + 2))
            : Math.min(3, allItems.length)
        );
  const firstGoodIdx = items.findIndex((it) => it.status === 'good');
  const usedDoAll = new Set<string>();
  const usedWatch = new Set<string>();
  const statusCounts: Record<'good' | 'prepare' | 'careful', number> = {
    good: 0,
    prepare: 0,
    careful: 0,
  };
  let postGoodIdx = 0;

  return items.map((item, idx) => {
    const sIdx = statusCounts[item.status]++;
    const tpl = areaBank[item.status];
    const fb = fallbackBank[item.status];

    // Choose phase copy by POSITION relative to best window (before / during / after), NOT just by status!
    // Any non-good phase AFTER firstGoodIdx uses post-window copy (settle in, review results, protect gains — ZERO prep verbs).
    const isPostGoodPhase = firstGoodIdx >= 0 && idx > firstGoodIdx && item.status !== 'good';
    const pgIdx = isPostGoodPhase ? postGoodIdx++ : 0;

    const namePool = isPostGoodPhase
      ? postGoodBank.phaseNames[lang]
      : [...tpl.phaseNames[lang], ...fb.phaseNames[lang]];
    const phaseName = isPostGoodPhase
      ? namePool[pgIdx % namePool.length]
      : namePool[sIdx % namePool.length];

    const rawDoPool = isPostGoodPhase
      ? [...postGoodBank.whatToDo[lang], ...postGoodFallback.whatToDo[lang]]
      : [...tpl.whatToDo[lang], ...extraDo, ...fb.whatToDo[lang]];
    const doPool = Array.from(new Set(rawDoPool));
    const watchPool = isPostGoodPhase
      ? [...postGoodBank.whatToWatch[lang], ...postGoodFallback.whatToWatch[lang], ...extraWatch]
      : [...tpl.whatToWatch[lang], ...extraWatch, ...fb.whatToWatch[lang]];

    const pickIdx = isPostGoodPhase ? pgIdx : sIdx;
    const normStr = (s: string) => s.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').trim();
    let do1 = doPool[pickIdx % doPool.length];
    if (usedDoAll.has(normStr(do1))) {
      do1 = doPool.find((c) => !usedDoAll.has(normStr(c))) ?? doPool[(idx + 2) % doPool.length];
    }
    usedDoAll.add(normStr(do1));

    const do2 = buildConciseSecondAction({
      bucket,
      status: item.status,
      isPostGoodPhase,
      lang,
      idx,
      usedDo: usedDoAll,
      primaryDo: do1,
    });
    usedDoAll.add(normStr(do2));

    let whatToWatch = watchPool[pickIdx % watchPool.length];
    if (usedWatch.has(whatToWatch)) {
      whatToWatch = watchPool.find((c) => !usedWatch.has(c)) ?? watchPool[(idx + 2) % watchPool.length];
    }
    usedWatch.add(whatToWatch);

    const chartReason = buildPhaseChartReason({
      status: item.status,
      isPostGoodPhase,
      bucket,
      mdLord,
      adLord,
      moonSign,
      hasSadeSati,
      sadeSatiPhase,
      lang,
      chart,
      timeUnknown,
      dateRange: item.dateRange,
      idx,
    });

    return {
      phaseName,
      dateRange: deduplicateWindowStrings(item.dateRange),
      whatToDo: do1,
      doActions: [do1, do2],
      whatToWatch,
      chartReason,
      status: item.status,
    };
  });
}

function buildLocalizedPracticalFallbacks(params: {
  lang: LanguageCode;
  bucket: TopicBucket;
  mdLord: string;
  adLord: string;
  moonSign: string;
  bestWindow: string;
  isMemberTarget?: boolean;
  profileName?: string;
  pronouns?: MemberPronouns;
}): AskV3PracticalStep[] {
  const {lang, bucket, mdLord, adLord, moonSign, bestWindow, isMemberTarget, profileName, pronouns} = params;
  const pr = pronouns ?? getMemberPronouns({isMemberTarget: Boolean(isMemberTarget)});
  const win = bestWindow || (lang === 'hi' ? 'अगले अनुकूल चरण' : lang === 'hinglish' ? 'agle clear window' : 'the next supportive window');
  const posEn = isMemberTarget && profileName ? `${profileName}'s` : 'Your';
  const posLowEn = isMemberTarget && profileName ? pr.pos : 'your';
  const targetEn = isMemberTarget && profileName ? profileName : 'yourself';
  const nameTagHi = isMemberTarget && profileName ? `${profileName} की ` : '';
  const nameTagHinglish = isMemberTarget && profileName ? `${profileName} ke ` : '';

  if (lang === 'hi') {
    if (bucket === 'health') {
      return [
        {
          chartReason: `${nameTagHi}${mdLord}–${adLord} दशा नियमित नींद और शांत दिनचर्या को सहारा देती है।`,
          action: `इस सप्ताह सोने-जागने का समय तय करें और हल्की दैनिक सैर शुरू करें।`,
        },
        {
          chartReason: `${moonSign} चंद्र राशि के लिए समय पर जांच अनावश्यक चिंता घटाती है।`,
          action: `लगातार थकान या लक्षण बने रहने पर योग्य डॉक्टर से सामान्य स्वास्थ्य जांच कराएं।`,
        },
        {
          chartReason: `शाम का तनाव कम करने से ${mdLord}–${adLord} दौर में रिकवरी जल्दी स्थिर होती है।`,
          action: `अगले दो सप्ताह पानी, हल्के भोजन और स्क्रीन समय पर सरल ध्यान रखें।`,
        },
      ];
    }
    if (bucket === 'career') {
      return [
        {
          chartReason: `${nameTagHi}${mdLord}–${adLord} दशा ठोस उपलब्धियों के साथ की गई तैयारी को बल देती है।`,
          action: `इस सप्ताह मुख्य उपलब्धियां अपडेट करके भरोसेमंद संपर्कों से बातचीत शुरू करें।`,
        },
        {
          chartReason: `${moonSign} चंद्र राशि में स्पष्ट तुलना से जल्दबाज़ी का दबाव घटता है।`,
          action: `मुख्य करियर संवाद और गंभीर अवसरों की चर्चा ${win} के चरण में केंद्रित रखें।`,
        },
        {
          chartReason: `${mdLord} की अवधि में भूमिका और कार्य-संतुलन पहले से तय रखना लाभदायक है।`,
          action: `किसी भी नए विकल्प की भूमिका, टीम और समयसीमा लिखित रूप में तुलना करें।`,
        },
      ];
    }
    return [
      {
        chartReason: `${nameTagHi}${mdLord}–${adLord} दशा में व्यवस्थित और लिखित योजना से भ्रम घटता है।`,
        action: `इस सप्ताह प्रमुख विकल्प, शर्तें और सीमाएं एक पन्ने पर साफ़ लिखकर तुलना करें।`,
      },
      {
        chartReason: `${moonSign} चंद्र राशि के लिए चरणबद्ध तैयारी से निर्णय शांत और सटीक रहता है।`,
        action: `मुख्य बातचीत या अंतिम कदम ${win} के अनुकूल चरण में योजनाबद्ध करें।`,
      },
      {
        chartReason: `${mdLord} की दशा में समय-बफर रखने से अनावश्यक दबाव से बचाव होता है।`,
        action: `बड़े निर्णय से पहले 24 घंटे रुककर मुख्य तथ्यों की दोबारा जांच करें।`,
      },
    ];
  }

  if (lang === 'hinglish') {
    if (bucket === 'health') {
      return [
        {
          chartReason: `${nameTagHinglish}${mdLord}–${adLord} period regular neend aur calm routine ko sabse zyada support deta hai.`,
          action: `Is hafte fixed bedtime aur roz 20 minute ka halka walk ya stretching shuru karein.`,
        },
        {
          chartReason: `${moonSign} Moon ke liye timely medical clarity stress aur guesswork dono kam karti hai.`,
          action: `Agar thakaan ya kamzori bani rahe toh qualified doctor se routine checkup jald karwayein.`,
        },
        {
          chartReason: `Shaam ka screen load aur late nights kam karne se recovery rhythm jaldi steady hota hai.`,
          action: `Agle 2 hafton tak neend, paani aur simple meals ka daily track rakhein.`,
        },
      ];
    }
    if (bucket === 'career') {
      return [
        {
          chartReason: `${nameTagHinglish}${mdLord}–${adLord} period measurable work track record ko reward karta hai.`,
          action: `Is hafte key achievements update karein aur 3–5 trusted contacts se exploratory baat shuru karein.`,
        },
        {
          chartReason: `${moonSign} Moon ke liye written comparison rushed decisions rokta hai.`,
          action: `Serious role discussions aur main outreach ko ${win} ke supportive window mein focus karein.`,
        },
        {
          chartReason: `${mdLord} cycle mein role clarity aur steady pace long-term growth bachate hain.`,
          action: `Har option ka role scope, team stability aur timeline side-by-side likhkar check karein.`,
        },
      ];
    }
    return [
      {
        chartReason: `${nameTagHinglish}${mdLord}–${adLord} period structured aur calm action ko reward karta hai.`,
        action: `Is hafte top 2 options ke facts, pros aur timeline ek sheet par likhkar compare karein.`,
      },
      {
        chartReason: `${moonSign} Moon ke liye written checkpoints unnecessary stress kam karte hain.`,
        action: `Main conversation ya final step ko ${win} ke supportive window mein anchor karein.`,
      },
      {
        chartReason: `${mdLord} daur mein practical buffer rakhne se last-minute friction avoid hota hai.`,
        action: `Kisi bhi bade commitment se pehle 24 ghante ka calm pause lekar terms verify karein.`,
      },
    ];
  }

  // English
  if (bucket === 'health') {
    return [
      {
        chartReason: `${posEn} ${mdLord}–${adLord} period responds fastest to steady sleep and gentle daily pacing.`,
        action: `Set a consistent bedtime and light daily movement routine for ${targetEn} this week.`,
      },
      {
        chartReason: `With Moon in ${moonSign}, early medical clarity removes guesswork and lowers stress quickly.`,
        action: `Schedule a routine checkup with a qualified doctor if fatigue or low energy persists.`,
      },
      {
        chartReason: `Trimming evening overload protects recovery across ${posLowEn} active ${mdLord} cycle.`,
        action: `Track sleep hours, hydration, and daytime energy for two weeks to spot what restores stamina best.`,
      },
    ];
  }
  if (bucket === 'career') {
    return [
      {
        chartReason: `${posEn} ${mdLord}–${adLord} period rewards documented results.`,
        action: `Update ${posLowEn} profile with recent wins and message three contacts this week.`,
      },
      {
        chartReason: `Moon in ${moonSign} favours written comparison over reactive moves.`,
        action: `Focus serious outreach inside ${win}, weighing role scope and stability.`,
      },
      {
        chartReason: `${posEn} ${mdLord} cycle favours verified terms over speed.`,
        action: `List top three role criteria to evaluate any future option objectively.`,
      },
    ];
  }
  if (bucket === 'family') {
    return [
      {
        chartReason: `${posEn} ${mdLord}–${adLord} period supports calm, respectful communication at home.`,
        action: `Set aside one unhurried conversation this week to listen first and align on shared priorities.`,
      },
      {
        chartReason: `With Moon in ${moonSign}, predictable routines and gentle check-ins reduce friction quickly.`,
        action: `Schedule key family discussions or household plans inside ${win}.`,
      },
      {
        chartReason: `Clear expectations prevent misunderstandings during ${posLowEn} active cycle.`,
        action: `Keep shared timelines and responsibilities simple and agreed in advance.`,
      },
    ];
  }
  if (bucket === 'education') {
    return [
      {
        chartReason: `${posEn} ${mdLord}–${adLord} period rewards steady timetables and focused daily revision.`,
        action: `List the top three weak topics this week and lock in daily timed practice blocks.`,
      },
      {
        chartReason: `With Moon in ${moonSign}, calm sleep and short review notes keep recall sharp.`,
        action: `Focus major exams, mock milestones, or applications inside ${win}.`,
      },
      {
        chartReason: `Consistent weekly reviews compound faster than last-minute cramming.`,
        action: `Run one timed review each weekend to measure steady progress.`,
      },
    ];
  }
  if (bucket === 'property') {
    return [
      {
        chartReason: `${posEn} ${mdLord}–${adLord} period rewards thorough legal checks and realistic budgets.`,
        action: `Map total all-in costs and shortlist vetted options this week before paying any token.`,
      },
      {
        chartReason: `With Moon in ${moonSign}, unhurried comparison prevents costly rushed commitments.`,
        action: `Aim for final site checks, loan sanction, and registration inside ${win}.`,
      },
      {
        chartReason: `Documented verification protects against hidden delays in this cycle.`,
        action: `Have title papers and builder timelines reviewed independently before signing.`,
      },
    ];
  }
  if (bucket === 'travel') {
    return [
      {
        chartReason: `${posEn} ${mdLord}–${adLord} period favours organized documents and realistic timelines.`,
        action: `Verify passport, visa, and destination living costs on one checklist this week.`,
      },
      {
        chartReason: `With Moon in ${moonSign}, keeping a practical schedule buffer lowers travel stress.`,
        action: `Target key filings, bookings, or relocation dates inside ${win}.`,
      },
      {
        chartReason: `Early backup planning keeps transit delays manageable.`,
        action: `Keep flexible refund or date-change terms on major bookings.`,
      },
    ];
  }
  if (bucket === 'marriage') {
    return [
      {
        chartReason: `${posEn} ${mdLord}–${adLord} period rewards clear values and unhurried alignment over rushed choices.`,
        action: `Write down top three non-negotiable values and expand trusted introductions this week.`,
      },
      {
        chartReason: `With Moon in ${moonSign}, calm pacing keeps family and partner discussions grounded.`,
        action: `Focus serious family meetings and commitment conversations inside ${win}.`,
      },
      {
        chartReason: `Honest expectations build stronger trust across ${posLowEn} current cycle.`,
        action: `Clarify lifestyle and family expectations openly before accelerating timelines.`,
      },
    ];
  }
  return [
    {
      chartReason: `${posEn} ${mdLord}–${adLord} period rewards concrete, verified action over guesswork.`,
      action: `Put the top two options, key facts, and non-negotiables on one page this week.`,
    },
    {
      chartReason: `With Moon in ${moonSign}, written checkpoints keep decisions calm and objective.`,
      action: `Anchor key conversations or commitments inside ${win}.`,
    },
    {
      chartReason: `A short cooling-off check protects against reactive calls in this cycle.`,
      action: `Pause 24 hours to verify numbers and expectations before locking in any big step.`,
    },
  ];
}

/**
 * Builds the complete Divyantar v3 structured answer (full sections 0–8, or short form 0/2/7 for quick/timing queries).
 */
export function buildV3Answer(params: BuildV3AnswerParams): AskV3Answer {
  const {
    question,
    language,
    intent,
    area,
    methodRoute,
    chart,
    timeUnknown,
    rulesEvaluation,
    twelveMonthTiming,
    colorTimeline,
    empathyLine,
    timingAnswer,
    practicalStep,
    watchOutFor,
    whatToDoSteps,
    followUpQuestions,
    horizon,
    bestDaySlot,
    profileNinetyDayCells,
    profileName,
    isMemberTarget,
    savedContextAnswers,
    engineFallbackUsed,
    allowedContextText,
    relation,
    now = new Date(),
  } = params;

  const lang = normalizeLanguage(language);
  const refYear = now.getUTCFullYear();
  const resolvedTopic: ResolvedAskTopic =
    params.resolvedTopic ??
    resolveAskTopic({
      question,
      intent,
      area,
      forProfileId: isMemberTarget ? profileName || 'member' : 'self',
      profileName,
      isMemberTarget,
      relation,
    });
  const bucket = resolvedTopic.bucket;
  const pronouns = getMemberPronouns({isMemberTarget, relation, question});
  const posEn = isMemberTarget && profileName ? `${profileName}'s` : 'your';
  const posCapEn = isMemberTarget && profileName ? `${profileName}'s` : 'Your';
  const posAfterNameEn = isMemberTarget && profileName ? pronouns.pos : 'your';
  const targetEn = isMemberTarget && profileName ? profileName : 'yourself';
  const namePrefixEn = isMemberTarget && profileName ? `For ${profileName}, ` : '';
  const namePrefixHi = isMemberTarget && profileName ? `${profileName} के लिए ` : '';
  const namePrefixHinglish = isMemberTarget && profileName ? `${profileName} ke liye ` : '';
  const allowedText = `${question} ${allowedContextText ?? ''} ${Object.values(savedContextAnswers ?? {}).join(' ')}`;

  const shortForm = isQuickOrTimingOnlyQuestion({
    question,
    intent,
    readingMethod: methodRoute.method,
    horizon,
  });

  const includeExactDays =
    shortForm ||
    horizon === 'this_week' ||
    intent === 'today_lucky' ||
    intent === 'best_day_week' ||
    intent === 'muhurat';

  const md = chart.dasha.currentMahadasha;
  const ad = chart.dasha.currentAntardasha;
  const nextMd = chart.dasha.nextMahadashas?.[0] ?? null;
  const followingMd = chart.dasha.nextMahadashas?.[1] ?? null;
  const moonSign = chart.planets.Moon.sign;
  const adStartMonthOnly = formatMonthYearOnly(ad.startDate);
  const adEndMonthOnly = formatMonthYearOnly(ad.endDate);
  const mdStartMonthOnly = formatMonthYearOnly(md.startDate);
  const mdEndMonthOnly = formatMonthYearOnly(md.endDate);

  // 1) ONE SINGLE SOURCE OF TRUTH for timing windows across Sections 0, 1, 2, 5, 7
  const canonicalTimeline =
    params.canonicalTimeline ??
    buildCanonicalV3Timeline({
      chart,
      twelveMonthTiming,
      colorTimeline,
      profileNinetyDayCells,
      includeExactDays,
      now,
    });

  const hasSadeSati = Boolean(
    chart.transits?.sadeSati?.active && chart.transits.sadeSati.currentPhase !== 'none'
  );
  const sadeSatiPhase = chart.transits?.sadeSati?.currentPhase;

  const roadAhead = buildRoadAheadPhases({
    canonicalTimeline,
    bucket,
    language: lang,
    mdLord: md.lord,
    adLord: ad.lord,
    moonSign,
    hasSadeSati,
    sadeSatiPhase,
    chart,
    timeUnknown,
  });

  const goodPhase = roadAhead.find((p) => p.status === 'good') ?? null;
  const hasGoodPhase = Boolean(goodPhase);
  const bestPhase = includeExactDays
    ? (roadAhead.find((p) => p.dateRange === canonicalTimeline.bestWindow) ?? roadAhead[0] ?? null)
    : goodPhase;
  const bestWindowLabel = bestPhase ? deduplicateWindowStrings(bestPhase.dateRange) : '';
  // NEVER let cautionPhase collide with bestWindowLabel (A3)
  const cautionPhase =
    roadAhead.find((p) => p.status === 'careful' && p.dateRange !== bestWindowLabel) ??
    roadAhead.find((p) => p.dateRange !== bestWindowLabel && p.status !== 'good') ??
    null;

  const bestWindowAfterCurrentDasha =
    !includeExactDays &&
    hasGoodPhase &&
    Boolean(bestWindowLabel) &&
    isWindowStartAfterIsoDate(bestWindowLabel, ad.endDate, refYear);

  const afterDashaNoteEn = bestWindowAfterCurrentDasha
    ? ` (after ${posAfterNameEn} next sub-period begins)`
    : '';
  const afterDashaNoteHinglish = bestWindowAfterCurrentDasha
    ? ' (agle sub-period shuru hone ke baad)'
    : '';
  const afterDashaNoteHi = bestWindowAfterCurrentDasha
    ? ' (अगली अंतर्दशा शुरू होने के बाद)'
    : '';

  // Build Section 3 factors early so conflict detection feeds into confidenceChip & Section 6
  const {factors, watchOutFactor, hasSignalConflict} = buildChartFactors({
    chart,
    timeUnknown,
    resolvedTopic,
    language: lang,
    rulesEvaluation,
    pronouns,
  });

  // Conflict-aware confidence: cap at Moderate whenever a watch-out / caution conflicts with main signal
  const confidenceChip: AskV3ConfidenceChip = timeUnknown
    ? 'Approximate'
    : hasSignalConflict
      ? 'Moderate'
      : rulesEvaluation &&
          rulesEvaluation.activeMatchCount >= 2 &&
          rulesEvaluation.direction !== 'mixed'
        ? 'Strong'
        : 'Moderate';

  // Clean prose: strip invented user facts, scrub Hinglish/pinpointed days, deduplicate window strings, fix member pronouns
  const sanitizeProse = (raw: string): string => {
    let s = cleanSentence(lang === 'en' ? scrubEnglishHinglishLeak(raw) : raw);
    s = stripInventedPersonalFacts(s, allowedText).cleaned;
    // Strip false "needs sibling's/member's own birth date, time and place" when member chart IS already on file (A8)
    if (isMemberTarget) {
      s = s
        .replace(/[^.!?।]*(?:needs|need|require[sd]?)\s+(?:your\s+)?(?:sibling|brother|sister|mother|father|parent|spouse|partner|wife|husband|child|son|daughter|family\s+member)['’]?s?\s+(?:own\s+)?birth\s+date[^.!?।]*[.!?।]?/gi, '')
        .replace(/\byour\s+chart\b/gi, `${posEn} chart`)
        .replace(/\byour\s+(\d{1,2}(?:st|nd|rd|th)\s+house)\b/gi, `${posEn} $1`);
    }
    if (!includeExactDays) {
      s = scrubPinpointedDaysFromLongFormText(s, lang, bestWindowLabel);
    }
    s = deduplicateWindowStrings(s);
    return cleanSentence(s);
  };

  const GENERIC_SHORT_FILLER_RE =
    /(?:points\s+to\s+steady,\s*step-by-step\s+progress\s+on\s+this\s+question|favour[s]?\s+steady\s+pacing\s+rather\s+than\s+rushing|steady\s+progress\s+on\s+this\s+question|steady\s+taiyaari\s+ko\s+support\s+karte\s+hain)/i;

  let safeEmpathy = sanitizeProse(empathyLine);
  let safeTiming = sanitizeProse(timingAnswer);

  if (GENERIC_SHORT_FILLER_RE.test(safeEmpathy)) {
    safeEmpathy = '';
  }

  // Check if Section 0 names any month-year window NOT in roadAhead OR disagrees with bestWindowLabel
  // CRITICAL: NEVER replace adEndMonthOnly (the active dasha end month, e.g. "May 2027") with bestWindowLabel!
  const noStrongWindowTimingLine =
    bucket === 'health'
      ? lang === 'hi'
        ? 'अगले 6 महीनों में कोई विशेष मज़बूत अनुकूल चरण नहीं दिख रहा है — समय की प्रतीक्षा से अधिक नियमित दिनचर्या, विश्राम और समय पर चिकित्सीय देखभाल मायने रखती है।'
        : lang === 'hinglish'
          ? 'Agle 6 mahinon mein koi strong supportive window nahi dikhta — timing ka intezaar karne se zyada regular routine, neend aur doctor ki salah mayne rakhti hai.'
          : 'No strong supportive window shows up in the next 6 months — steady daily routine, rest, and timely medical care matter more than waiting on timing.'
      : lang === 'hi'
        ? 'अगले 6 महीनों में कोई विशेष तेज़ अनुकूल चरण नहीं दिख रहा है — समय की प्रतीक्षा से अधिक नियमित दिनचर्या और शांत तैयारी मायने रखती है।'
        : lang === 'hinglish'
          ? 'Agle 6 mahinon mein koi strong supportive window nahi dikhta — timing ke intezaar se zyada steady routine aur shaant taiyaari mayne rakhti hai.'
          : 'No strong supportive window shows up in the next 6 months — steady routine and calm preparation matter more than waiting on timing.';

  if (!includeExactDays && roadAhead.length > 0 && !hasGoodPhase) {
    // When NO phase in roadAhead is marked supportive/good, NEVER claim any prepare/careful phase is "steadiest"/"strongest"/"most supportive"
    if (SUPERLATIVE_WINDOW_CLAIM_RE.test(safeEmpathy)) {
      safeEmpathy = '';
    }
    safeTiming = noStrongWindowTimingLine;
  } else if (!includeExactDays && roadAhead.length > 0 && bestWindowLabel) {
    const adEndLower = adEndMonthOnly.toLowerCase();
    const empathyWindows = extractMonthYearWindowsFromText(safeEmpathy);
    const timingWindows = extractMonthYearWindowsFromText(safeTiming);
    const unlistedInEmpathy = empathyWindows.filter(
      (w) => w.toLowerCase() !== adEndLower && !isWindowCoveredByRoadAhead(w, roadAhead, refYear)
    );
    const unlistedInTiming = timingWindows.filter(
      (w) => w.toLowerCase() !== adEndLower && !isWindowCoveredByRoadAhead(w, roadAhead, refYear)
    );
    const bestMentionedInShort = [...empathyWindows, ...timingWindows].some((w) =>
      isWindowCoveredByRoadAhead(bestWindowLabel, [{phaseName: '', dateRange: w, whatToDo: '', whatToWatch: '', status: 'good'}], refYear)
    );

    for (const badWin of unlistedInEmpathy) {
      safeEmpathy = safeEmpathy.replace(badWin, bestWindowLabel);
    }

    if (unlistedInTiming.length > 0 || (timingWindows.length > 0 && !bestMentionedInShort) || !safeTiming) {
      safeTiming =
        bucket === 'health'
          ? lang === 'hi'
            ? `ऊर्जा और दिनचर्या के सुधार के लिए ${bestWindowLabel}${afterDashaNoteHi} सबसे सहायक चरण दिख रहा है; अभी से नियमित नींद और डॉक्टर की सलाह को प्राथमिकता दें।`
            : lang === 'hinglish'
              ? `Recovery aur energy steady hone ke liye ${bestWindowLabel}${afterDashaNoteHinglish} sabse supportive stretch dikhta hai; tab tak aaj se hi neend aur routine care par dhyan dein.`
              : `Steadier recovery builds in ${bestWindowLabel}${afterDashaNoteEn}; start sleep, nutrition, and routine checkups now rather than waiting.`
          : lang === 'hi'
            ? `सबसे स्पष्ट और अनुकूल समय ${bestWindowLabel}${afterDashaNoteHi} दिख रहा है; तब तक शांत तैयारी और जांच पक्की रखें।`
            : lang === 'hinglish'
              ? `Sabse clear aur supportive window ${bestWindowLabel}${afterDashaNoteHinglish} mein banta hai; usse pehle apni groundwork aur leverage strong karein.`
              : `The cleanest supportive window sits in ${bestWindowLabel}${afterDashaNoteEn}; build leverage and compare options calmly before then.`;
    }
  } else if (includeExactDays && (bestDaySlot || bestWindowLabel)) {
    const daySlot = (bestDaySlot || bestWindowLabel).trim();
    const hasExactDayOrClock =
      /\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b|\b\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b|\b\d{1,2}:\d{2}\s*(?:AM|PM)\b/i.test(
        `${safeEmpathy} ${safeTiming}`
      );
    const dayPrefix = daySlot.split('·')[0]?.trim() || daySlot;
    if (!hasExactDayOrClock && !`${safeEmpathy} ${safeTiming}`.toLowerCase().includes(dayPrefix.toLowerCase())) {
      safeTiming =
        lang === 'hi'
          ? `इस सप्ताह सबसे स्पष्ट समय ${daySlot} दिख रहा है।`
          : lang === 'hinglish'
            ? `Is hafte sabse clear aur supportive slot ${daySlot} dikh raha hai.`
            : `The clearest upcoming slot this week is ${daySlot}.`;
    }
  }

  const capFirst = (s: string): string => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

  const exactSlotMatch = includeExactDays
    ? `${safeTiming} ${safeEmpathy}`.match(
        /(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)(?:\s*[·(]\s*\d{1,2}:\d{2}\s*(?:AM|PM)\s*[–-]\s*\d{1,2}:\d{2}\s*(?:AM|PM)\)?)?/i
      )
    : null;
  const headlineSlot =
    (includeExactDays && bestDaySlot ? bestDaySlot.trim() : '') ||
    exactSlotMatch?.[0]?.trim() ||
    bestWindowLabel;

  const currentPhaseIsGood = roadAhead[0]?.status === 'good';

  const adEndOverlapsBest = Boolean(
    adEndMonthOnly &&
      bestWindowLabel &&
      bestWindowLabel.toLowerCase().includes(adEndMonthOnly.toLowerCase())
  );
  const adEndClauseEn = adEndOverlapsBest ? '' : ` (through ${adEndMonthOnly})`;
  const adEndClauseHi = adEndOverlapsBest ? '' : ` (${adEndMonthOnly} तक)`;
  const adEndClauseHinglish = adEndOverlapsBest ? '' : ` (${adEndMonthOnly} tak)`;

  // Direct, non-generic Short Answer fallbacks per topic and language
  const buildDirectShortFallback = (): string => {
    if (includeExactDays) {
      const slotTxt = headlineSlot || (lang === 'hi' ? 'इस सप्ताह का अनुकूल समय' : lang === 'hinglish' ? 'is hafte ka clear slot' : 'the clearest slot this week');
      if (lang === 'hi') {
        return `${slotTxt} इस सप्ताह सबसे स्पष्ट समय है (${md.lord}–${ad.lord} दशा और ${moonSign} चंद्र का सहयोग)। सावधानी: भेजने से पहले सभी विवरण और समयसीमा दोबारा जांच लें।`;
      }
      if (lang === 'hinglish') {
        return `${slotTxt} is hafte sabse saaf slot hai, kyunki ${md.lord}–${ad.lord} period aur ${moonSign} Moon is samay achha support dete hain. Dhyan rakhein: bhejne se pehle zaroori details aur dates ek baar check kar lein.`;
      }
      return `${slotTxt} is the clearest window this week, supported by ${posEn} ${md.lord}–${ad.lord} period and ${moonSign} Moon. Watch out: double-check attachments and expectations before hitting send.`;
    }
    if (!hasGoodPhase) {
      if (bucket === 'health') {
        if (lang === 'hi') {
          return `${namePrefixHi}अभी से नियमित नींद, हल्के भोजन और चिकित्सीय जांच को प्राथमिकता दें — वर्तमान ${md.lord}–${ad.lord} अंतर्दशा${adEndClauseHi} दैनिक देखभाल मांगती है, और अगले 6 महीनों में कोई विशेष मज़बूत अनुकूल चरण न होने से नियमित दिनचर्या ही सबसे अधिक मायने रखती है।`;
        }
        if (lang === 'hinglish') {
          return `${namePrefixHinglish}abhi se regular neend, simple meals aur routine medical checkup ko priority dein — current ${md.lord}–${ad.lord} sub-period${adEndClauseHinglish} daily care maangta hai, aur agle 6 mahinon mein koi strong window nahi dikhta isliye steady routine sabse zaroori hai.`;
        }
        return capFirst(
          `${namePrefixEn}prioritise steady sleep, simple meals, and a routine medical checkup${isMemberTarget && profileName ? '' : ' for yourself'} now — ${posAfterNameEn} ${md.lord}–${ad.lord} sub-period${adEndClauseEn} asks for consistent daily care, and no strong supportive window shows up in the next 6 months so steady routine matters more than timing.`
        );
      }
      if (lang === 'hi') {
        return `${namePrefixHi}वर्तमान ${md.lord}–${ad.lord} अंतर्दशा${adEndClauseHi} में जल्दबाज़ी के बजाय शांत तैयारी रखें — अगले 6 महीनों में कोई विशेष मज़बूत अनुकूल चरण नहीं दिखता, इसलिए नियमित प्रयास और तथ्य-जांच अधिक मायने रखती है।`;
      }
      if (lang === 'hinglish') {
        return `${namePrefixHinglish}current ${md.lord}–${ad.lord} sub-period${adEndClauseHinglish} mein jaldi faisle ke bajay steady prep rakhein — agle 6 mahinon mein koi strong supportive window nahi dikhta, isliye consistent routine timing se zyada kaam aayega.`;
      }
      return capFirst(
        `${namePrefixEn}focus on quiet groundwork during ${posAfterNameEn} ${md.lord}–${ad.lord} sub-period${adEndClauseEn} — no strong supportive window shows up in the next 6 months, so steady routine and careful verification matter more than waiting on timing.`
      );
    }
    const winTxt = bestWindowLabel || (lang === 'hi' ? 'आने वाला अनुकूल चरण' : lang === 'hinglish' ? 'agla supportive window' : 'the next supportive window');
    if (bucket === 'health') {
      if (lang === 'hi') {
        return `${namePrefixHi}अभी से नियमित नींद, हल्के भोजन और चिकित्सीय जांच को प्राथमिकता दें — वर्तमान ${md.lord}–${ad.lord} अंतर्दशा${adEndClauseHi} दैनिक देखभाल मांगती है, और ${winTxt}${afterDashaNoteHi} में ऊर्जा अधिक स्थिर होगी।`;
      }
      if (lang === 'hinglish') {
        return `${namePrefixHinglish}abhi se regular neend, simple meals aur routine medical checkup ko priority dein — current ${md.lord}–${ad.lord} sub-period${adEndClauseHinglish} daily care maangta hai, aur ${winTxt}${afterDashaNoteHinglish} mein recovery zyada steady hogi.`;
      }
      return capFirst(
        `${namePrefixEn}prioritise steady sleep, simple meals, and a routine medical checkup${isMemberTarget && profileName ? '' : ' for yourself'} now rather than waiting — ${posAfterNameEn} ${md.lord}–${ad.lord} sub-period${adEndClauseEn} asks for consistent daily care, with ${winTxt}${afterDashaNoteEn} bringing steadier recovery.`
      );
    }
    if (bucket === 'career') {
      if (lang === 'hi') {
        return currentPhaseIsGood
          ? `${namePrefixHi}वर्तमान ${md.lord}–${ad.lord} दशा${adEndClauseHi} सक्रिय कदम का समर्थन करती है — ${winTxt}${afterDashaNoteHi} मुख्य बातचीत और बदलाव के लिए सबसे स्पष्ट चरण है।`
          : `${namePrefixHi}अभी जल्दबाज़ी में बदलाव न करें — वर्तमान ${md.lord}–${ad.lord} अंतर्दशा${adEndClauseHi} तैयारी और विकल्प मजबूत करने का समय है, जबकि ${winTxt}${afterDashaNoteHi} बदलाव के लिए सबसे स्पष्ट चरण है।`;
      }
      if (lang === 'hinglish') {
        return currentPhaseIsGood
          ? `${namePrefixHinglish}abhi ki ${md.lord}–${ad.lord} sub-period${adEndClauseHinglish} active conversations ko support karti hai, aur ${winTxt}${afterDashaNoteHinglish} career move ke liye sabse clear window hai.`
          : `${namePrefixHinglish}abhi jaldi switch mat karein — current ${md.lord}–${ad.lord} sub-period${adEndClauseHinglish} apna track record aur options strong karne ka samay hai, aur ${winTxt}${afterDashaNoteHinglish} move ke liye sabse clear window khulta hai.`;
      }
      return capFirst(
        currentPhaseIsGood
          ? `${namePrefixEn}momentum supports active career conversations now inside ${posAfterNameEn} ${md.lord}–${ad.lord} sub-period${adEndClauseEn}, with ${winTxt}${afterDashaNoteEn} offering the strongest window to make a move.`
          : `${namePrefixEn}don't rush a switch right now — ${posAfterNameEn} ${md.lord}–${ad.lord} sub-period${adEndClauseEn} rewards building leverage first, while ${winTxt}${afterDashaNoteEn} opens the cleanest window to move.`
      );
    }
    if (lang === 'hi') {
      return `${namePrefixHi}अभी सोच-समझकर तैयारी और स्पष्ट तुलना पर ध्यान दें — वर्तमान ${md.lord}–${ad.lord} अंतर्दशा${adEndClauseHi} आधार मजबूत करती है, और ${winTxt}${afterDashaNoteHi} निर्णायक कदम के लिए सबसे अनुकूल है।`;
    }
    if (lang === 'hinglish') {
      return `${namePrefixHinglish}abhi calm groundwork aur clear comparison par focus rakhein — current ${md.lord}–${ad.lord} sub-period${adEndClauseHinglish} base strong banata hai, aur ${winTxt}${afterDashaNoteHinglish} main step ke liye sabse clear window hai.`;
    }
    return capFirst(
      `${namePrefixEn}take a measured approach now rather than forcing a quick call — ${posAfterNameEn} ${md.lord}–${ad.lord} sub-period${adEndClauseEn} favours clear groundwork, with ${winTxt}${afterDashaNoteEn} opening the strongest window to act.`
    );
  };

  const directShortFallback = buildDirectShortFallback();

  safeEmpathy = ensureTargetLanguageLine(safeEmpathy, directShortFallback, lang);
  safeTiming = ensureTargetLanguageLine(
    safeTiming,
    !includeExactDays && !hasGoodPhase
      ? noStrongWindowTimingLine
      : lang === 'hi'
        ? `सबसे स्पष्ट और अनुकूल चरण ${headlineSlot || 'आने वाला समय'}${afterDashaNoteHi} दिख रहा है।`
        : lang === 'hinglish'
          ? `Sabse clear window ${headlineSlot || 'agle stretch'}${afterDashaNoteHinglish} mein dikhta hai.`
          : `The clearest window ahead sits in ${headlineSlot || 'the upcoming supportive phase'}${afterDashaNoteEn}.`,
    lang
  );

  // If bestWindow is after current Antardasha endDate, ensure Section 0 explicitly clarifies the sub-period boundary
  const needsSubPeriodBoundaryInShort =
    bestWindowAfterCurrentDasha &&
    !/(?:next\s+sub-period|sub-period\s+begins|dasha\s+shift|agle\s+sub-period|agli\s+antardasha|अगली\s+अंतर्दशा|अंतर्दशा\s+शुरू)/i.test(
      `${safeEmpathy} ${safeTiming}`
    );
  if (needsSubPeriodBoundaryInShort) {
    safeEmpathy = directShortFallback;
  }

  // Prevent Section 0 from repeating the exact same bestWindowLabel / day slot twice (A7)
  const normWinCheck = headlineSlot.toLowerCase();
  const empathyHasBest = Boolean(normWinCheck && safeEmpathy.toLowerCase().includes(normWinCheck));
  const timingHasBest = Boolean(normWinCheck && safeTiming.toLowerCase().includes(normWinCheck));
  const empathyHasDistantMonthYear =
    includeExactDays && extractMonthYearWindowsFromText(safeEmpathy).length > 0;
  const combinedShortCandidate = includeExactDays
    ? empathyHasBest && !empathyHasDistantMonthYear
      ? safeEmpathy
      : directShortFallback
    : empathyHasBest && timingHasBest
      ? safeEmpathy
      : empathyHasBest
        ? safeEmpathy
        : `${safeEmpathy} ${safeTiming}`.trim();

  // Check if combinedShortCandidate accidentally repeats any month-year window (e.g. adEndMonthOnly == bestWindowLabel)
  const shortWinHits = new Map<string, number>();
  for (const w of extractMonthYearWindowsFromText(combinedShortCandidate)) {
    const k = w.toLowerCase();
    shortWinHits.set(k, (shortWinHits.get(k) ?? 0) + 1);
  }
  const hasDoubleWindowInShort = [...shortWinHits.values()].some((c) => c >= 2);
  const combinedShortBase = hasDoubleWindowInShort ? directShortFallback : combinedShortCandidate;

  // Ensure Section 0 carries at least one person-specific chart/dasha anchor cleanly
  const dashaAnchor = `${md.lord}–${ad.lord}`;
  const rawShortLines = deduplicateWindowStrings(combinedShortBase);
  const hasSpecificAnchorInShort =
    rawShortLines.toLowerCase().includes(md.lord.toLowerCase()) ||
    rawShortLines.toLowerCase().includes(ad.lord.toLowerCase()) ||
    rawShortLines.toLowerCase().includes(moonSign.toLowerCase());
  const rawShortBase = capFirst(
    deduplicateWindowStrings(
      hasSpecificAnchorInShort
        ? rawShortLines
        : lang === 'hi'
          ? `${rawShortLines} (${dashaAnchor} दशा · ${moonSign} चंद्र)`
          : lang === 'hinglish'
            ? `${rawShortLines} (${dashaAnchor} dasha · ${moonSign} Moon)`
            : `${rawShortLines} (${dashaAnchor} period · ${moonSign} Moon)`
    )
  );
  // Never repeat the member's name twice inside Section 0 (use name once, then pronouns)
  const shortLines = (() => {
    if (!isMemberTarget || !profileName || lang !== 'en') return rawShortBase;
    const esc = profileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    let seen = 0;
    return rawShortBase
      .replace(new RegExp(`\\bfor\\s+${esc}\\b`, 'gi'), (m) => {
        seen += 1;
        return seen === 1 ? m : `for ${pronouns.obj}`;
      })
      .replace(new RegExp(`\\b${esc}('s)?\\b`, 'gi'), (m, poss: string | undefined) => {
        seen += 1;
        if (seen <= 1) return m;
        return poss ? pronouns.pos : pronouns.obj;
      });
  })();

  // Section 7: Overall reading — distinct synthesis (NOT a repeat of Section 0 or Section 1!), zero double prefixes
  const overallReading = capFirst(
    stripLeadingSectionPrefix(
      deduplicateWindowStrings(
        includeExactDays
          ? lang === 'hi'
            ? `${headlineSlot || 'यह अनुकूल समय'} स्पष्ट संवाद और समय पर उत्तर के लिए श्रेष्ठ है; संवेदनशील या जटिल विवरण पहले से लिखकर तैयार रखें।`
            : lang === 'hinglish'
              ? `${headlineSlot || 'Yeh clear slot'} crisp outreach aur smooth response ke liye sabse reliable hai; bhejne se pehle draft aur expectations clean rakhein.`
              : `Aim your key outreach for ${headlineSlot || 'this clear slot'} when clarity runs highest, and keep your written ask concise and factual.`
          : !hasGoodPhase
            ? bucket === 'health'
              ? lang === 'hi'
                ? `${namePrefixHi}${adEndMonthOnly} तक बाहरी संयोग पर निर्भर रहने के बजाय संतुलित आहार, पर्याप्त आराम और डॉक्टर से समयबद्ध परामर्श को ही अपना मुख्य आधार बनाएं।`
                : lang === 'hinglish'
                  ? `${namePrefixHinglish}${adEndMonthOnly} tak kisi lucky date par depend rehne ke bajay acchi neend, light schedule aur doctor ka guidance hi asli fark layega.`
                  : `${namePrefixEn}no standout supportive stretch appears over the next 6 months, so protecting sleep, pacing stress, and following up with a doctor through ${adEndMonthOnly} will do far more than waiting on timing.`
              : lang === 'hi'
                ? `${namePrefixHi}${adEndMonthOnly} तक किसी बड़े उछाल का इंतज़ार करने के बजाय स्पष्ट विकल्प, लिखित जांच और धीमे-मज़बूत कदम आपकी स्थिति को सुरक्षित रखेंगे।`
                : lang === 'hinglish'
                  ? `${namePrefixHinglish}${adEndMonthOnly} tak kisi achanak breakthrough ke bajay clear facts, written comparison aur steady effort aapko zyada solid result dega.`
                  : `${namePrefixEn}because no strongly supportive breakout window appears over the next 6 months, quiet discipline, verified facts, and steady execution through ${adEndMonthOnly} matter more than forcing timing.`
            : bucket === 'health'
              ? bestWindowAfterCurrentDasha
                ? lang === 'hi'
                  ? `${namePrefixHi}अभी से रोज़मर्रा के विश्राम और चिकित्सा जांच पर टिके रहना सबसे ज़रूरी है, ताकि ${adEndMonthOnly} तक दिनचर्या स्थिर रहे और ${bestWindowLabel || 'अनुकूल चरण'}${afterDashaNoteHi} में ऊर्जा मज़बूती से उभरे।`
                  : lang === 'hinglish'
                    ? `${namePrefixHinglish}aaj ki daily care aur medical follow-through sabse bada fark dalegi — ${adEndMonthOnly} tak steady pacing rakhein taaki ${bestWindowLabel || 'sabse clear window'}${afterDashaNoteHinglish} mein energy solidly bounce back kare.`
                    : `${namePrefixEn}consistent daily habits and timely medical checkups matter most right now; keeping ${posAfterNameEn} routine calm through ${adEndMonthOnly} sets up steadier vitality by ${bestWindowLabel || 'the clearest supportive window'}${afterDashaNoteEn}.`
                : lang === 'hi'
                  ? `${namePrefixHi}अभी से नियमित नींद और चिकित्सा जांच पर टिके रहें — ${bestWindowLabel || 'अनुकूल चरण'} में ऊर्जा अधिक स्थिर होगी और ${adEndMonthOnly} तक की अवधि में संतुलन बना रहेगा।`
                  : lang === 'hinglish'
                    ? `${namePrefixHinglish}aaj se regular neend aur medical follow-through sabse bada fark dalegi — ${bestWindowLabel || 'sabse clear window'} mein recovery zyada steady hogi aur ${adEndMonthOnly} tak ki current cycle mein balance bana rahega.`
                    : `${namePrefixEn}consistent daily rest and timely medical checkups matter most starting now; steadier vitality builds inside ${bestWindowLabel || 'the clearest supportive window'} and holds through the rest of this cycle${adEndClauseEn}.`
              : bestWindowAfterCurrentDasha
                ? lang === 'hi'
                  ? `${namePrefixHi}${adEndMonthOnly} तक धैर्य और ठोस तैयारी बनाए रखें, फिर ${bestWindowLabel || 'अनुकूल चरण'}${afterDashaNoteHi} में मुख्य कदम उठाएं।`
                  : lang === 'hinglish'
                    ? `${namePrefixHinglish}${adEndMonthOnly} tak solid taiyaari aur calm comparison rakhein, phir ${bestWindowLabel || 'sabse clear window'}${afterDashaNoteHinglish} mein main move par focus karein.`
                    : `${namePrefixEn}treat the stretch through ${adEndMonthOnly} as structured groundwork, then lean into ${bestWindowLabel || 'the cleanest window'}${afterDashaNoteEn} when timing turns cleanly in ${posAfterNameEn} favour.`
                : lang === 'hi'
                  ? `${namePrefixHi}इस सक्रिय ${md.lord}–${ad.lord} अवधि${adEndClauseHi} का संतुलित उपयोग करें: अभी तैयारी पक्की करें, ${bestWindowLabel || 'अनुकूल चरण'} में मुख्य कदम उठाएं और उसके बाद परिणाम मज़बूत करें।`
                  : lang === 'hinglish'
                    ? `${namePrefixHinglish}is active ${md.lord}–${ad.lord} daur${adEndClauseHinglish} ko planning ke saath use karein: abhi solid taiyaari karein, ${bestWindowLabel || 'sabse clear window'} mein main move par focus karein, aur uske baad gains consolidate karein.`
                    : `${namePrefixEn}use this active ${md.lord}–${ad.lord} cycle${adEndClauseEn} deliberately: build leverage first, lean into ${bestWindowLabel || 'the cleanest window'} when momentum peaks, and protect your gains in the months that follow.`
      )
    )
  );

  const hiFixShort = (s: string): string => (lang === 'hi' ? localizeHindiInlineText(s) : s);

  if (shortForm) {
    return {
      version: 'v3',
      form: 'short',
      shortAnswer: {
        lines: hiFixShort(shortLines),
        confidenceChip,
      },
      roadAhead: roadAhead.map((p) => ({
        ...p,
        dateRange: hiFixShort(p.dateRange),
        whatToDo: hiFixShort(p.whatToDo),
        whatToWatch: hiFixShort(p.whatToWatch),
      })),
      overallReading: hiFixShort(overallReading),
      ...(engineFallbackUsed ? {engineFallbackUsed: true} : {}),
    };
  }

  // Full form: Sections 0–8
  const defaultWatchFallback =
    bucket === 'health'
      ? lang === 'hi'
        ? 'थकान को नज़रअंदाज़ करने और अनियमित दिनचर्या से बचें; लगातार लक्षण होने पर डॉक्टर से मिलें।'
        : lang === 'hinglish'
          ? 'Thakaan ko ignore karne aur irregular neend se bachein; koi persistent symptom ho toh doctor se zaroor milein.'
          : 'Avoid pushing through persistent fatigue or irregular sleep; consult a qualified doctor if symptoms continue.'
      : lang === 'hi'
        ? 'अधूरी जानकारी या जल्दबाज़ी में बड़े कदम उठाने से बचें।'
        : lang === 'hinglish'
          ? 'Adhoori jaankari ya pressure mein final haan bolne se bachein.'
          : 'Avoid making high-stakes commitments under pressure or incomplete facts.';

  const safeWatchOut = ensureTargetLanguageLine(
    sanitizeProse(
      bucket === 'health'
        ? cautionPhase?.whatToWatch || defaultWatchFallback
        : watchOutFor || cautionPhase?.whatToWatch || ''
    ),
    cautionPhase?.whatToWatch || defaultWatchFallback,
    lang
  );

  // Section 1 Q1–Q3 answers: 2–3 crisp sentences each (what's happening + named chart factor + what to do)
  const distinctQ1Health =
    lang === 'hi'
      ? `${moonSign} चंद्र राशि और सक्रिय ${md.lord}–${ad.lord} दशा में अभी ऊर्जा थोड़ी उतार-चढ़ाव भरी लग सकती है। अभी से नियमित नींद, हल्का भोजन और डॉक्टर से सामान्य जांच कराने पर सबसे तेज़ राहत मिलती है।`
      : lang === 'hinglish'
        ? `${moonSign} Moon aur active ${md.lord}–${ad.lord} dasha mein abhi energy uneven feel ho sakti hai. Late nights kam karne, light schedule rakhne aur routine checkup se sabse jaldi relief milta hai.`
        : `Energy can feel uneven right now under ${posEn} ${moonSign} Moon and active ${md.lord}–${ad.lord} cycle. Simplifying evening rest and booking a routine medical checkup brings the clearest early relief.`;

  const distinctQ1General =
    bucket === 'career'
      ? lang === 'hi'
        ? currentPhaseIsGood
          ? `${moonSign} चंद्र राशि और ${md.lord}–${ad.lord} दशा में बातचीत की गति खुल रही है। ठोस उपलब्धियां सामने रखकर भूमिका, टीम और कार्य-स्थिरता की शांत तुलना करें।`
          : `अभी बाहरी गति धीमी लग सकती है क्योंकि ${md.lord}–${ad.lord} दशा पहले आधार जांचती है। ${moonSign} चंद्र के साथ शांत तैयारी और भरोसेमंद संपर्कों से बातचीत मज़बूत बढ़त देगी।`
        : lang === 'hinglish'
          ? currentPhaseIsGood
            ? `${moonSign} Moon aur ${md.lord}–${ad.lord} daur ke saath outreach ka response behtar mil raha hai. Serious options compare karte waqt role scope aur team stability zaroor parakhein.`
            : `Abhi baahar se movement thodi slow lag sakti hai kyunki ${md.lord}–${ad.lord} period pehle groundwork test karta hai. Quiet preparation aur selective conversations agle window mein strong edge dengi.`
          : currentPhaseIsGood
            ? `Momentum is opening for ${getCleanTopicNounPhrase(resolvedTopic, 'en')} under ${posEn} ${md.lord}–${ad.lord} period and ${moonSign} Moon. Prioritize quality conversations and weigh role scope and stability calmly.`
            : `Traction feels measured while ${posEn} ${md.lord}–${ad.lord} period and ${moonSign} Moon favour groundwork. Build clear proof of work and hold exploratory talks before moving.`
      : lang === 'hi'
        ? `अभी बाहरी गति संतुलित है और ${md.lord}–${ad.lord} दशा तथ्यों की स्पष्टता मांगती है। ${moonSign} चंद्र के साथ छोटे, जांचे हुए कदम उठाने से सबसे अधिक स्थिरता मिलेगी।`
        : lang === 'hinglish'
          ? `Abhi pace thoda measured hai kyunki ${md.lord}–${ad.lord} period clear groundwork maangta hai. ${moonSign} Moon ke saath facts verify karke ek solid step lena sabse zyada clarity deta hai.`
          : `Pace feels measured as ${posEn} ${md.lord}–${ad.lord} period and ${moonSign} Moon reward clarity. Verify facts first and test one practical step at a time.`;

  const distinctQ2Health = cleanSentence(
    hasGoodPhase && bestPhase
      ? lang === 'hi'
        ? `${bestPhase.dateRange}${afterDashaNoteHi} में ${md.lord}–${ad.lord} गोचर का सहयोग दैनिक लय और रिकवरी को अधिक स्थिर करता है। तब तक नियमित नींद, हल्की सक्रियता और डॉक्टर का मार्गदर्शन जारी रखें।`
        : lang === 'hinglish'
          ? `${bestPhase.dateRange}${afterDashaNoteHinglish} recovery aur steady routine ke liye sabse favourable phase hai kyunki ${md.lord}–${ad.lord} transit support badhta hai. Tab tak regular neend aur doctor ka follow-up consistent rakhein.`
          : `${bestPhase.dateRange}${afterDashaNoteEn} offers the steadiest recovery stretch as transits align with ${posEn} ${md.lord}–${ad.lord} cycle. Keep sleep, simple meals, and routine care steady starting today.`
      : lang === 'hi'
        ? `अगले 6 महीनों में ${md.lord}–${ad.lord} दशा में कोई अलग से तेज़ सुधार चरण नहीं दिखता। नियमित नींद, हल्की दिनचर्या और चिकित्सक का मार्गदर्शन ही सबसे भरोसेमंद सहारा रहेगा।`
        : lang === 'hinglish'
          ? `Agle 6 mahinon mein ${md.lord}–${ad.lord} period mein koi alag strong recovery surge nahi dikhta. Regular neend, halka schedule aur doctor ka follow-up hi sabse zyada madad karega.`
          : `No single high-peak recovery surge stands out across ${posEn} ${md.lord}–${ad.lord} cycle over 6 months. Consistent sleep, lighter evenings, and prompt medical follow-through will help most.`
  );

  const distinctQ2General = cleanSentence(
    hasGoodPhase && bestPhase
      ? lang === 'hi'
        ? `${bestPhase.dateRange}${afterDashaNoteHi} (${bestPhase.phaseName}) में ${md.lord}–${ad.lord} सहयोग सबसे स्पष्ट दिखता है। इस अवधि में ${bestPhase.whatToDo.replace(/\.$/, '')}।`
        : lang === 'hinglish'
          ? `${bestPhase.dateRange}${afterDashaNoteHinglish} (${bestPhase.phaseName}) sabse strong stretch hai kyunki ${md.lord}–${ad.lord} support yahan peak par rehta hai. Is dauran ${lowerSlotStart(bestPhase.whatToDo.replace(/\.$/, ''), profileName)}.`
          : `${bestPhase.dateRange}${afterDashaNoteEn} (${bestPhase.phaseName}) is the highest-traction stretch under ${posEn} ${md.lord}–${ad.lord} alignment. During it, ${lowerSlotStart(bestPhase.whatToDo.replace(/\.$/, ''), profileName)}.`
      : lang === 'hi'
        ? `अगले 6 महीनों में ${md.lord}–${ad.lord} दशा में कोई विशेष तेज़ अवसर चरण नहीं दिखता। शांत चरणों में तैयारी मज़बूत रखें और बड़े कदम सोच-समझकर उठाएं।`
        : lang === 'hinglish'
          ? `Agle 6 mahinon mein ${md.lord}–${ad.lord} period mein koi alag breakout window nahi dikhta. Shaant stretches mein groundwork strong karein aur bade faisle verification ke baad lein.`
          : `No single breakout phase appears across ${posEn} ${md.lord}–${ad.lord} cycle over 6 months. Build quiet leverage and verify details before major commitments.`
  );

  const watchSecondSentence =
    bucket === 'health'
      ? lang === 'hi'
        ? `${watchOutFactor.technicalLine} के कारण अनियमित आराम से थकान बढ़ सकती है, इसलिए लक्षण बने रहें तो डॉक्टर से सलाह लें।`
        : lang === 'hinglish'
          ? `${watchOutFactor.technicalLine} ki wajah se irregular sleep energy gira sakti hai — persistent symptoms par doctor se milein.`
          : `With ${watchOutFactor.technicalLine}, skipping rest drains stamina fast, so consult a doctor if symptoms linger.`
      : lang === 'hi'
        ? `${watchOutFactor.technicalLine} जल्दबाज़ी में चूक बढ़ा सकता है, इसलिए हर बड़ी शर्त लिखित जांचें।`
        : lang === 'hinglish'
          ? `${watchOutFactor.technicalLine} jaldi calls mein friction badha sakta hai — final step se pehle written clarity rakhein.`
          : `With ${watchOutFactor.technicalLine}, rushed calls add friction, so confirm key terms calmly first.`;
  const distinctQ3Watch = cleanSentence(
    safeWatchOut.split(/(?<=[.!?।])\s+/).filter((s) => s.trim().length > 5).length >= 2
      ? safeWatchOut
      : `${safeWatchOut} ${watchSecondSentence}`
  );

  const realQuestions: AskV3RealSubQuestion[] =
    bucket === 'health'
      ? [
          {
            question:
              lang === 'hi'
                ? 'अभी ऊर्जा और सेहत का रुझान कैसा दिख रहा है?'
                : lang === 'hinglish'
                  ? 'Abhi energy aur sehat ka trend kaisa dikh raha hai?'
                  : `What does the current energy and wellness rhythm look like${isMemberTarget && profileName ? ` for ${getFirstName(profileName, profileName)}` : ''}?`,
            answer: distinctQ1Health,
          },
          {
            question:
              lang === 'hi'
                ? 'स्वास्थ्य सुधार और नियमितता के लिए सबसे सहायक चरण कब है?'
                : lang === 'hinglish'
                  ? 'Recovery aur steady routine ke liye sabse supportive stretch kab hai?'
                  : 'When is the most supportive stretch for steady energy and routine care?',
            answer: distinctQ2Health,
          },
          {
            question:
              lang === 'hi'
                ? 'किन बातों से विशेष सावधानी रखनी चाहिए?'
                : lang === 'hinglish'
                  ? 'Kin cheezon se sabse zyada bachna zaroori hai?'
                  : 'What should be watched most carefully?',
            answer: distinctQ3Watch,
          },
        ]
      : [
          {
            question:
              lang === 'hi'
                ? 'क्या अभी कदम उठाना सही है या थोड़ा इंतज़ार बेहतर है?'
                : lang === 'hinglish'
                  ? 'Kya abhi move karna sahi hai ya thoda wait better rahega?'
                  : isMemberTarget && profileName
                    ? `Should ${getFirstName(profileName, profileName)} act now or pace the timing?`
                    : 'Should you act now or pace your timing?',
            answer: distinctQ1General,
          },
          {
            question:
              lang === 'hi'
                ? 'सबसे स्पष्ट और सहायक समय कब दिख रहा है?'
                : lang === 'hinglish'
                  ? 'Sabse clear aur supportive window kab khul raha hai?'
                  : 'When is the cleanest window to move?',
            answer: distinctQ2General,
          },
          {
            question:
              lang === 'hi'
                ? 'किस बात से बचना सबसे ज़रूरी है?'
                : lang === 'hinglish'
                  ? 'Kis cheez se bachna sabse zaroori hai?'
                  : 'What is the main trap to avoid?',
            answer: distinctQ3Watch,
          },
        ];

  const mdMeaning = getPlanetTopicMeaning(md.lord, bucket, lang);
  const adMeaning = getPlanetTopicMeaning(ad.lord, bucket, lang);
  const dashaPlainMeaning =
    lang === 'hi'
      ? `${md.lord} महादशा (${mdEndMonthOnly} तक) ${mdMeaning} की दिशा देती है, जबकि ${ad.lord} अंतर्दशा (${adEndMonthOnly} तक) ${adMeaning} पर केंद्रित है।`
      : lang === 'hinglish'
        ? `${md.lord} Mahadasha (${mdEndMonthOnly} tak) ${mdMeaning} ka backdrop set karti hai, aur ${ad.lord} Antardasha (${adEndMonthOnly} tak) ${adMeaning} par focus karti hai.`
        : `${md.lord} Mahadasha (through ${mdEndMonthOnly}) shapes ${mdMeaning}, while ${ad.lord} Antardasha (through ${adEndMonthOnly}) focuses near-term effort on ${adMeaning}.`;

  // Section 4: Practical steps — strictly topic-matched, language-pure, immediate for health, member-pronoun-safe
  const practicalWindowHint =
    bestWindowLabel ||
    (lang === 'hi' ? 'आने वाले महीनों' : lang === 'hinglish' ? 'aane wale mahinon' : 'the coming months');
  const practicalFallbacks = buildLocalizedPracticalFallbacks({
    lang,
    bucket,
    mdLord: md.lord,
    adLord: ad.lord,
    moonSign,
    bestWindow: practicalWindowHint,
    isMemberTarget,
    profileName,
    pronouns,
  });

  const practicalSteps: AskV3PracticalStep[] = [];
  const seenActions = new Set<string>();
  const OFF_TOPIC_FOR_HEALTH_RE =
    /\b(?:resume|cv|interview|recruiter|offer\s+letter|salary|appraisal|compensation|real\s+estate|property\s+title|broker|registry|legal\s+negotiation|contract\s+clauses|key\s+options|non-negotiables|anchor\s+(?:the\s+)?(?:main|key)\s+conversation|one\s+page|experienced\s+person|reality\s+check|decision-maker)\b|अनुभवी\s+व्यक्ति/i;

  const tryPushPractical = (rawReason: string, rawAction: string, isFromFallback = false) => {
    const cleanAct = sanitizeProse(rawAction);
    const cleanWhy = sanitizeProse(rawReason);
    if (!cleanAct || !cleanWhy) return;
    if (TECHNICAL_RULE_LEAK_RE.test(cleanAct) || TECHNICAL_RULE_LEAK_RE.test(cleanWhy)) return;
    if (bucket === 'health') {
      if (OFF_TOPIC_FOR_HEALTH_RE.test(cleanAct) || OFF_TOPIC_FOR_HEALTH_RE.test(cleanWhy)) {
        return;
      }
      // Never defer immediate health care to a distant month-year window!
      if (!isFromFallback && extractMonthYearWindowsFromText(cleanAct).length > 0) {
        return;
      }
    }
    // Never leak second-person "your" in English member-target steps
    if (isMemberTarget && lang === 'en' && !isFromFallback && /\byour\b/i.test(`${cleanAct} ${cleanWhy}`)) {
      return;
    }
    if (!validateModelOutputLanguage(cleanAct, lang).valid) return;
    if (!validateModelOutputLanguage(cleanWhy, lang).valid) return;
    const key = cleanAct.toLowerCase().slice(0, 48);
    if (seenActions.has(key)) return;
    seenActions.add(key);
    practicalSteps.push({chartReason: cleanWhy, action: cleanAct});
  };

  if (practicalStep) {
    const stepReason =
      lang === 'hi'
        ? `${md.lord}–${ad.lord} दशा में व्यवस्थित और ठोस कदम सबसे प्रभावी होते हैं।`
        : lang === 'hinglish'
          ? `${md.lord}–${ad.lord} period structured aur calm action ko reward karta hai.`
          : `${posCapEn} ${md.lord}–${ad.lord} period rewards concrete, steady action.`;
    tryPushPractical(stepReason, practicalStep);
  }
  for (const s of whatToDoSteps.slice(0, 3)) {
    if (practicalSteps.length >= 3) break;
    if (s.step && s.why) {
      tryPushPractical(s.why, s.step);
    }
  }
  for (const fb of practicalFallbacks) {
    if (practicalSteps.length >= 3) break;
    tryPushPractical(fb.chartReason, fb.action, true);
  }
  // Ensure at least one step explicitly targets this week
  const hasThisWeekStep = practicalSteps.some((s) =>
    /\b(?:this\s+week|is\s+hafte)\b|इस\s+सप्ताह/i.test(s.action)
  );
  if (!hasThisWeekStep && practicalFallbacks[0]) {
    practicalSteps[0] = practicalFallbacks[0];
  }

  // Section 5: Milestones — ALWAYS 2–3 non-empty topic-appropriate month-wise checks tied to roadAhead (A6)
  const milestonePhases: AskV3RoadAheadPhase[] = (() => {
    if (roadAhead.length <= 3) return roadAhead;
    const picked: AskV3RoadAheadPhase[] = [roadAhead[0]];
    const bestIdx = bestPhase ? roadAhead.indexOf(bestPhase) : -1;
    const midIdx =
      bestIdx > 1 ? Math.floor(bestIdx / 2) : Math.min(1, roadAhead.length - 1);
    if (midIdx > 0 && midIdx !== bestIdx && roadAhead[midIdx]) {
      picked.push(roadAhead[midIdx]);
    }
    if (bestPhase && !picked.includes(bestPhase)) {
      picked.push(bestPhase);
    }
    for (const p of roadAhead) {
      if (picked.length >= 3) break;
      if (!picked.includes(p)) picked.push(p);
    }
    return picked
      .slice(0, 3)
      .sort((a, b) => roadAhead.indexOf(a) - roadAhead.indexOf(b));
  })();

  const milestones: AskV3Milestone[] = milestonePhases.map((phase, idx) => ({
    monthLabel: phase.dateRange,
    check:
      bucket === 'health'
        ? idx === 0
          ? lang === 'hi'
            ? 'जांचें: क्या नींद का समय और दैनिक ऊर्जा का स्तर अधिक स्थिर महसूस हो रहा है?'
            : lang === 'hinglish'
              ? 'Check karein: kya neend ka schedule aur daily energy pehle se zyada steady lag rahi hai?'
              : 'Check whether sleep consistency and daytime energy feel steadier week to week.'
          : idx === 1
            ? lang === 'hi'
              ? 'जांचें: क्या नियमित जांच, हल्की कसरत और विश्राम की आदतें सुचारु चल रही हैं?'
              : lang === 'hinglish'
                ? 'Check karein: kya routine checkups, halka movement aur rest habits smoothly chal rahi hain?'
                : 'Check whether preventive checkups, light movement, and recovery habits are holding steady.'
            : lang === 'hi'
              ? 'जांचें: क्या तनाव का स्तर कम और शारीरिक संतुलन पहले से बेहतर है?'
              : lang === 'hinglish'
                ? 'Check karein: kya stress load kam hai aur overall physical balance pehle se behtar lag raha hai?'
                : 'Check whether daily stress feels more manageable and overall recovery is compounding.'
        : idx === 0
          ? lang === 'hi'
            ? 'जांचें: क्या प्राथमिक तैयारी और बातचीत में स्पष्टता बढ़ रही है?'
            : lang === 'hinglish'
              ? 'Check karein: kya groundwork aur key conversations mein real movement dikh rahi hai?'
              : 'Check whether concrete conversations, callbacks, or clarity are picking up speed.'
          : idx === 1
            ? lang === 'hi'
              ? 'जांचें: क्या प्रमुख विवरण, समयसीमा और समर्थन अपेक्षा से मेल खा रहे हैं?'
              : lang === 'hinglish'
                ? 'Check karein: kya key details, timelines aur support expectations se match ho rahe hain?'
                : 'Check whether key details, timelines, or commitments align with real priorities.'
            : lang === 'hi'
              ? 'जांचें: क्या इस दिशा में आगे बढ़ने से रोज़मर्रा का संतुलन बेहतर हुआ है?'
              : lang === 'hinglish'
                ? 'Check karein: kya liya gaya step long-term stability aur peace add kar raha hai?'
                : 'Check whether the direction chosen is compounding steadily without avoidable strain.',
  }));

  const whatWouldChangeThisReading = (() => {
    const birthNoteEn = timeUnknown ? 'Adding an exact birth time (to unlock house rulers) or ' : '';
    const birthNoteHinglish = timeUnknown ? 'Exact birth time add karna (houses dekhne ke liye) ya ' : '';
    const birthNoteHi = timeUnknown ? 'सटीक जन्म समय जोड़ना (भावों के विश्लेषण के लिए) या ' : '';
    if (bucket === 'health') {
      if (lang === 'hi') {
        return `${birthNoteHi}डॉक्टर की ताज़ा जांच रिपोर्ट, नींद का पैटर्न या काम का दबाव बदलने से यह मार्गदर्शन और सटीक होगा।`;
      }
      if (lang === 'hinglish') {
        return `${birthNoteHinglish}doctor ki recent report, sleep pattern ya daily work load share karne se yeh guidance aur exact ho jayegi.`;
      }
      return `${birthNoteEn}${birthNoteEn ? 'a' : 'A'} recent medical report, sleep-pattern details, or changes in daily workload would sharpen this reading.`;
    }
    if (bucket === 'career') {
      if (lang === 'hi') {
        return `${birthNoteHi}किसी लिखित अवसर, अप्रेज़ल तिथि या लक्ष्य भूमिका की जानकारी से समयसीमा और सटीक होगी।`;
      }
      if (lang === 'hinglish') {
        return `${birthNoteHinglish}written offer details, appraisal timeline ya target role batane se timing aur sharp ho jayegi.`;
      }
      return `${birthNoteEn}${birthNoteEn ? 'a' : 'A'} confirmed offer, appraisal date, or target role would sharpen this timing.`;
    }
    if (bucket === 'marriage' || bucket === 'family') {
      if (lang === 'hi') {
        return `${birthNoteHi}पार्टनर या परिवार के सदस्य की जन्म जानकारी और पारिवारिक समयसीमा से यह रीडिंग और स्पष्ट होगी।`;
      }
      if (lang === 'hinglish') {
        return `${birthNoteHinglish}partner ki birth details ya family timeline add karne se yeh reading aur clear ho jayegi.`;
      }
      return `${birthNoteEn}${birthNoteEn ? 'a' : 'A'} partner's birth chart or a concrete family timeline would refine this reading further.`;
    }
    if (lang === 'hi') {
      return `${birthNoteHi}बजट, समयसीमा या किसी ठोस प्रस्ताव का विवरण जोड़ने से यह मार्गदर्शन और सटीक होगा।`;
    }
    if (lang === 'hinglish') {
      return `${birthNoteHinglish}concrete budget, timeline ya actual numbers share karne se yeh reading aur precise ho jayegi.`;
    }
    return `${birthNoteEn}${birthNoteEn ? 'a' : 'A'} confirmed budget, firm deadline, or written terms would sharpen this timing reading.`;
  })();

  // Section 6: How sure we are — ALWAYS populated with birth-time certainty, what's approximate & limits (A6, A8)
  const howSure = {
    whatIsApproximate: timeUnknown
      ? lang === 'hi'
        ? `${isMemberTarget && profileName ? `${getFirstName(profileName, profileName)} का ` : ''}जन्म समय उपलब्ध न होने के कारण यह रीडिंग चंद्र राशि और दशा पर आधारित है (भावों का उपयोग नहीं किया गया)। सटीक जन्म समय जोड़ने से समयसीमा और अधिक सटीक होगी।`
        : lang === 'hinglish'
          ? `${isMemberTarget && profileName ? `${getFirstName(profileName, profileName)} ka ` : ''}exact birth time unknown hone ki wajah se yeh reading Moon sign aur dasha par based hai (houses use nahi kiye gaye). Birth time add karne par precision aur badh jayegi.`
          : `Because ${posEn} birth time is unknown, this reading uses ${posAfterNameEn} Moon sign and dasha cycle without houses. Adding an exact birth time sharpens timing windows further.`
      : hasSignalConflict
        ? lang === 'hi'
          ? `यह रीडिंग ${isMemberTarget && profileName ? `${getFirstName(profileName, profileName)} के ` : ''}सटीक जन्म समय और ${md.lord}–${ad.lord} दशा पर आधारित है, लेकिन चार्ट में सहायक और सावधानी के संकेत एक साथ मौजूद हैं — इसलिए विश्वास स्तर 'मध्यम' (Moderate) रखा गया है। वास्तविक परिस्थितियों से सूक्ष्म विवरण और स्पष्ट होते हैं।`
          : lang === 'hinglish'
            ? `Yeh reading ${isMemberTarget && profileName ? `${getFirstName(profileName, profileName)} ke ` : 'aapke '}exact birth chart aur ${md.lord}–${ad.lord} dasha par based hai, par chart mein support aur caution ke signals ek saath dikhte hain — isliye confidence ko Moderate rakha gaya hai. Real-life constraints aur extra context se timing aur sharp hoti hai.`
            : `Grounded in ${posEn} exact birth chart and active ${md.lord}–${ad.lord} cycle, though supportive and caution signals both appear for this area so confidence is kept Moderate rather than Strong. Adding personal context narrows fine timing further.`
        : lang === 'hi'
          ? `यह रीडिंग ${isMemberTarget && profileName ? `${getFirstName(profileName, profileName)} के ` : ''}सटीक जन्म समय और वर्तमान ${md.lord}–${ad.lord} दशा पर आधारित है; फिर भी वास्तविक परिस्थितियों और अतिरिक्त जानकारी से सूक्ष्म विवरण और स्पष्ट होते हैं।`
          : lang === 'hinglish'
            ? `Yeh reading ${isMemberTarget && profileName ? `${getFirstName(profileName, profileName)} ke ` : 'aapke '}exact birth chart aur ${md.lord}–${ad.lord} dasha par based hai; phir bhi real-life constraints aur extra context se timing aur sharp hoti hai.`
            : `Grounded in ${posEn} exact birth chart and active ${md.lord}–${ad.lord} cycle, though real-life constraints and personal context can shift fine details.`,
    whatAstrologyCannotDecide:
      bucket === 'health'
        ? lang === 'hi'
          ? 'ज्योतिष केवल ऊर्जा और समय की प्रवृत्ति दिखाता है — चिकित्सीय निदान, उपचार या दवा का निर्णय हमेशा योग्य डॉक्टर के परामर्श से ही लें।'
          : lang === 'hinglish'
            ? 'Astrology sirf energy rhythm aur timing patterns dikhati hai — medical diagnosis, treatment ya medicines ka faisla hamesha qualified doctor ke saath karein.'
            : 'Astrology highlights energy rhythms and timing patterns — it never replaces a qualified doctor, medical diagnosis, or treatment plan.'
        : lang === 'hi'
          ? 'ज्योतिष केवल समय की अनुकूलता और प्रवृत्ति दिखाता है — अंतिम निर्णय, मेहनत, और कानूनी/चिकित्सीय/वित्तीय सत्यापन हमेशा आपके हाथ में रहते हैं।'
          : lang === 'hinglish'
            ? 'Astrology sirf timing aur patterns dikhati hai — final choice, effort, aur medical/legal/financial decisions hamesha aapke aur experts ke haath mein hote hain.'
            : 'Astrology highlights timing rhythms and tendencies — it never replaces personal judgment, preparation, or qualified medical, legal, or financial advice.',
    whatWouldChangeThisReading,
  };

  // Section 8: Contextual suggested next questions — built from THIS answer's specifics:
  // 2 deeper same-topic questions + at most 1 chart-relevant adjacent area, every one anchored to roadAhead / dasha / transit / user cue.
  const firstProfileName = getFirstName(profileName, profileName);
  const memberSubjEn = isMemberTarget && firstProfileName ? firstProfileName : 'I';
  const memberPosEn = isMemberTarget && firstProfileName ? `${firstProfileName}'s` : 'my';
  const memberProPosEn = isMemberTarget ? pronouns.pos : 'my';
  const primaryWin = bestWindowLabel || roadAhead[0]?.dateRange || '';
  const watchWin =
    cautionPhase?.dateRange && cautionPhase.dateRange !== primaryWin
      ? cautionPhase.dateRange
      : roadAhead.find((p) => p.dateRange !== primaryWin)?.dateRange || primaryWin;
  const dashaFactorLabel = `${md.lord}–${ad.lord}`;
  const sadeFactorEn = hasSadeSati ? `Sade Sati (${sadeSatiPhase || 'active'} phase)` : `${dashaFactorLabel} period`;
  const sadeFactorHinglish = hasSadeSati ? `Sade Sati (${sadeSatiPhase || 'active'} phase)` : `${dashaFactorLabel} daur`;
  const sadeFactorHi = hasSadeSati ? 'साढ़े साती' : `${dashaFactorLabel} दशा`;

  // Extract concrete user cue from the actual question so suggestions echo the user's own focus
  const qLower = question.toLowerCase();
  const userHealthCue = /tired|fatigue|thakaan|थकान|exhaust|drain/i.test(qLower)
    ? lang === 'hi'
      ? 'थकान'
      : lang === 'hinglish'
        ? 'thakaan'
        : 'tiredness'
    : /sleep|neend|नींद|insomnia/i.test(qLower)
      ? lang === 'hi'
        ? 'नींद'
        : lang === 'hinglish'
          ? 'neend'
          : 'sleep'
      : /stress|tension|तनाव|anxiety/i.test(qLower)
        ? lang === 'hi'
          ? 'तनाव'
          : lang === 'hinglish'
            ? 'stress'
            : 'stress'
        : lang === 'hi'
          ? 'ऊर्जा'
          : lang === 'hinglish'
            ? 'energy'
            : 'energy';

  const savedCtxValues = Object.values(savedContextAnswers ?? {})
    .map((v) => String(v || '').trim())
    .filter((v) => v.length >= 2 && v.length <= 40);
  const savedCtxHint = savedCtxValues[0] || '';

  const contextualSuggestions: string[] = (() => {
    const winRef = primaryWin || `${dashaFactorLabel} period`;
    const cautionRef = watchWin || winRef;

    if (bucket === 'health') {
      if (lang === 'hi') {
        const who = isMemberTarget && firstProfileName ? `${firstProfileName} के लिए` : 'मेरे लिए';
        const whoPos = isMemberTarget && firstProfileName ? `${firstProfileName} की` : 'मेरी';
        return [
          `${winRef} में ${whoPos} ${userHealthCue} कम करने के लिए कौन सी दैनिक आदत सबसे ज़्यादा मदद करेगी?`,
          `${sadeFactorHi} के दौरान ${cautionRef} में किन तनाव या थकान के कारणों से सबसे ज़्यादा बचना चाहिए?`,
          `${dashaFactorLabel} दशा में काम के दबाव और आराम का संतुलन ${who} ऊर्जा सुधारने में कैसे मदद करेगा?`,
        ];
      }
      if (lang === 'hinglish') {
        const who = isMemberTarget && firstProfileName ? `${firstProfileName} ke liye` : 'mere liye';
        const whoPos = isMemberTarget && firstProfileName ? `${firstProfileName} ki` : 'meri';
        return [
          `${winRef} ke dauran ${whoPos} ${userHealthCue} kam karne ke liye kaunsi daily routine sabse zyada help karegi?`,
          `${sadeFactorHinglish} mein ${cautionRef} ke dauran kin fatigue ya sleep triggers se sabse zyada bachna chahiye?`,
          `${dashaFactorLabel} daur mein work load aur rest ka balance ${who} stamina improve karne mein kitna help karega?`,
        ];
      }
      return [
        primaryWin
          ? `While ${memberPosEn} ${userHealthCue} steadies through ${primaryWin}, which daily routine helps most right now?`
          : `During ${memberPosEn} ${dashaFactorLabel} period, which daily routine helps most with ${userHealthCue}?`,
        cautionRef !== primaryWin
          ? `What fatigue or sleep triggers should ${memberSubjEn} watch closely during ${cautionRef} under ${sadeFactorEn}?`
          : `Under ${sadeFactorEn}, what specific routine slip drains ${memberProPosEn} energy fastest right now?`,
        `How does balancing daily workload affect ${memberPosEn} recovery during ${dashaFactorLabel}?`,
      ];
    }

    if (bucket === 'career') {
      if (lang === 'hi') {
        const who = isMemberTarget && firstProfileName ? `${firstProfileName} को` : 'मुझे';
        return [
          `${winRef} में सक्रिय करियर बातचीत शुरू करने पर ${cautionRef} में किस जोखिम से बचना चाहिए?`,
          `${dashaFactorLabel} दशा${savedCtxHint ? ` (${savedCtxHint})` : ''} में भूमिका बदलने से पहले किन दो बातों की जांच सबसे ज़रूरी है?`,
          `${sadeFactorHi} के इस दौर में करियर बदलाव के साथ बचत और आर्थिक सुरक्षा कैसे संतुलित रखें?`,
        ];
      }
      if (lang === 'hinglish') {
        const who = isMemberTarget && firstProfileName ? `${firstProfileName} ko` : 'mujhe';
        return [
          `Agar ${winRef} mein active career discussions shuru karein, toh ${cautionRef} mein kis risk par sabse zyada dhyan dena chahiye?`,
          `${dashaFactorLabel} daur mein job switch ya role upgrade se pehle ${who} kin 2 checks par sabse zyada focus karna chahiye?`,
          `${sadeFactorHinglish} ke is phase mein career move ke saath money aur savings buffer kab aur kaise plan karein?`,
        ];
      }
      return [
        cautionRef !== primaryWin
          ? `If ${memberSubjEn} start${isMemberTarget && pronouns.verbS ? 's' : ''} active career outreach in ${winRef}, what should ${memberSubjEn} watch in ${cautionRef}?`
          : `Inside ${winRef}, which role criteria matter most under ${memberPosEn} ${dashaFactorLabel} cycle?`,
        `Under ${sadeFactorEn}${savedCtxHint ? ` with ${savedCtxHint}` : ''}, what trap could slow ${memberProPosEn} career move if rushed?`,
        `How should ${memberSubjEn} pace major financial commitments alongside a career shift during ${dashaFactorLabel}?`,
      ];
    }

    if (bucket === 'money' || bucket === 'property') {
      if (lang === 'hi') {
        return [
          `${sadeFactorHi} में ${cautionRef} के दौरान कौन से बड़े आर्थिक निर्णय टालना सबसे सुरक्षित रहेगा?`,
          `${winRef} में निवेश या बड़ी खरीदारी तय करते समय कौन सी दो शर्तें जांचनी चाहिए?`,
          `${dashaFactorLabel} दशा में आय की स्थिरता के लिए करियर की कौन सी प्राथमिकता सबसे सहायक रहेगी?`,
        ];
      }
      if (lang === 'hinglish') {
        return [
          `${sadeFactorHinglish} mein ${cautionRef} ke dauran kaunse bade financial commitments avoid karna sabse safe rahega?`,
          `${winRef} mein money ya property step finalise karte waqt kin 2 checks ko verify karna zaroori hai?`,
          `${dashaFactorLabel} daur mein steady cashflow ke liye career aur income growth ka sabse strong focus kya hai?`,
        ];
      }
      return [
        `During ${sadeFactorEn}, which large financial commitments should ${memberSubjEn} avoid in ${cautionRef}?`,
        `What two checks matter most when committing inside ${winRef} under ${dashaFactorLabel}?`,
        `How does ${memberPosEn} career stability support cash flow through ${dashaFactorLabel}?`,
      ];
    }

    if (bucket === 'marriage' || bucket === 'family') {
      if (lang === 'hi') {
        return [
          `${winRef} में रिश्ते की अहम बातचीत आगे बढ़ाते समय ${cautionRef} में किस गलतफहमी से बचना चाहिए?`,
          `${dashaFactorLabel} दशा में आपसी भरोसा और स्पष्टता बढ़ाने का सबसे शांत तरीका क्या है?`,
          `${sadeFactorHi} के दौरान घर-परिवार की ज़िम्मेदारियों और व्यक्तिगत समय में संतुलन कैसे रखें?`,
        ];
      }
      if (lang === 'hinglish') {
        return [
          `${winRef} mein important relationship baat aage badhate waqt ${cautionRef} mein kis friction se bachna chahiye?`,
          `${dashaFactorLabel} daur mein trust aur clear expectations build karne ka sabse calm tarika kya rahega?`,
          `${sadeFactorHinglish} ke is phase mein family responsibilities aur personal peace kaise balance karein?`,
        ];
      }
      return [
        `When moving key relationship conversations forward in ${winRef}, what friction should ${memberSubjEn} avoid in ${cautionRef}?`,
        `Under ${memberPosEn} ${dashaFactorLabel} period, what conversation builds clarity without adding pressure?`,
        `How can ${memberSubjEn} keep home and family expectations calm during ${sadeFactorEn}?`,
      ];
    }

    // Default (education / travel / general)
    if (lang === 'hi') {
      return [
        `${winRef} में मुख्य कदम उठाते समय ${cautionRef} में किस जोखिम का सबसे अधिक ध्यान रखें?`,
        `${dashaFactorLabel} दशा में अभी कौन सी एक तैयारी सबसे बड़ा अंतर लाएगी?`,
        `${sadeFactorHi} के इस दौर में ऊर्जा और दैनिक अनुशासन को कैसे मज़बूत रखें?`,
      ];
    }
    if (lang === 'hinglish') {
      return [
        `${winRef} mein main step lete waqt ${cautionRef} ke dauran kis risk par sabse zyada dhyan dein?`,
        `${dashaFactorLabel} daur mein abhi kaunsi ek focused preparation sabse zyada fark dalegi?`,
        `${sadeFactorHinglish} ke is phase mein apni energy aur daily consistency kaise steady rakhein?`,
      ];
    }
    return [
      `When acting inside ${winRef}, what risk should ${memberSubjEn} watch during ${cautionRef}?`,
      `Under ${memberPosEn} ${dashaFactorLabel} period, what single groundwork step gives the highest leverage now?`,
      `How can ${memberSubjEn} keep daily energy and routine steady during ${sadeFactorEn}?`,
    ];
  })();

  const GENERIC_SUGGESTION_RE =
    /\b(?:fit\s+[\w'’]+\s+chart\s+best|next\s+supportive\s+window\s+for\s+relationships\s+and\s+harmony|is\s+the\s+outlook\s+the\s+same\s+for\s+next\s+year|is\s+the\s+wellness\s+rhythm\s+the\s+same\s+next\s+year|which\s+upcoming\s+phase\s+over\s+the\s+next\s+6\s+months\s+matters\s+most|what\s+single\s+step\s+helps\s+most\s+during\s+the\s+coming\s+months|which\s+career\s+or\s+business\s+sectors\s+fit)\b/i;

  const hasSpecificAnchorInSuggestion = (sq: string): boolean => {
    const citesRoadWin = roadAhead.some(
      (p) =>
        sq.includes(p.dateRange) ||
        p.dateRange
          .split(/[–-]/)
          .some((part) => part.trim().length >= 6 && sq.toLowerCase().includes(part.trim().toLowerCase()))
    );
    const citesFactor = new RegExp(
      `\\b(?:${md.lord}|${ad.lord}|${moonSign}|Sade\\s+Sati)\\b|साढ़े\\s+साती|${md.lord}|${ad.lord}`,
      'i'
    ).test(sq);
    return citesRoadWin || citesFactor;
  };

  const realQuestionNorms = new Set(realQuestions.map((rq) => rq.question.trim().toLowerCase()));
  const cleanFollowUps: string[] = [];
  for (const fq of followUpQuestions) {
    if (cleanFollowUps.length >= 3) break;
    const cleaned = sanitizeProse(fq).replace(/\.$/, '?');
    if (!cleaned) continue;
    if (containsPastDateReference(cleaned, now)) continue;
    if (GENERIC_SUGGESTION_RE.test(cleaned)) continue;
    if (!hasSpecificAnchorInSuggestion(cleaned)) continue;
    if (realQuestionNorms.has(cleaned.toLowerCase())) continue;
    PINPOINTED_CALENDAR_DAY_RE.lastIndex = 0;
    const hasPinpointedDay = PINPOINTED_CALENDAR_DAY_RE.test(cleaned);
    PINPOINTED_CALENDAR_DAY_RE.lastIndex = 0;
    if (hasPinpointedDay) continue;
    if (!includeExactDays && BARE_DAY_MONTH_DATE_RE.test(cleaned)) continue;
    if (bucket === 'health' && OFF_TOPIC_FOR_HEALTH_RE.test(cleaned)) continue;
    if (!validateModelOutputLanguage(cleaned, lang).valid) continue;
    // Every month-year window named in a suggested follow-up MUST exist in roadAhead (A7)
    const mentionedWins = extractMonthYearWindowsFromText(cleaned);
    const hasUnlistedWindow = mentionedWins.some((w) => !isWindowCoveredByRoadAhead(w, roadAhead, refYear));
    if (hasUnlistedWindow) continue;
    // Never say "before <X> opens" / "ahead of <X>" / "<X> se pehle" if <X> is already active/open now
    if (hasBeforeActiveWindowPhrase(cleaned, now, refYear)) continue;
    if (!cleanFollowUps.includes(cleaned)) cleanFollowUps.push(cleaned);
  }
  for (const dfq of contextualSuggestions) {
    if (cleanFollowUps.length >= 3) break;
    const cleaned = deduplicateWindowStrings(dfq.trim());
    if (!cleanFollowUps.includes(cleaned)) cleanFollowUps.push(cleaned);
  }

  const hiFix = (s: string): string => (lang === 'hi' ? localizeHindiInlineText(s) : s);

  return {
    version: 'v3',
    form: 'full',
    shortAnswer: {
      lines: hiFix(shortLines),
      confidenceChip,
    },
    realQuestions: realQuestions.map((r) => ({
      ...r,
      question: hiFix(r.question),
      answer: hiFix(r.answer),
    })),
    roadAhead: roadAhead.map((p) => ({
      ...p,
      dateRange: hiFix(p.dateRange),
      whatToDo: hiFix(p.whatToDo),
      whatToWatch: hiFix(p.whatToWatch),
    })),
    whatChartSays: {
      factors: factors.map((f) => ({
        ...f,
        technicalLine: hiFix(f.technicalLine),
        plainTranslation: hiFix(f.plainTranslation),
        whyItMatters: hiFix(f.whyItMatters),
        ...(f.whatThisMeansForYou
          ? {whatThisMeansForYou: hiFix(f.whatThisMeansForYou)}
          : {}),
      })),
      watchOutFactor: {
        ...watchOutFactor,
        technicalLine: hiFix(watchOutFactor.technicalLine),
        plainTranslation: hiFix(watchOutFactor.plainTranslation),
        whyItMatters: hiFix(watchOutFactor.whyItMatters),
        ...(watchOutFactor.whatThisMeansForYou
          ? {whatThisMeansForYou: hiFix(watchOutFactor.whatThisMeansForYou)}
          : {}),
      },
      dasha: {
        mahadasha: md.lord,
        antardasha: ad.lord,
        startDate: formatDayMonthYear(ad.startDate),
        endDate: formatDayMonthYear(ad.endDate),
        mahaStartDate: formatDayMonthYear(md.startDate),
        mahaEndDate: formatDayMonthYear(md.endDate),
        plainMeaning: hiFix(dashaPlainMeaning),
        nextMahadasha: nextMd
          ? {
              lord: nextMd.lord,
              startDate: formatDayMonthYear(nextMd.startDate),
              endDate: formatDayMonthYear(nextMd.endDate),
            }
          : null,
        followingMahadasha: followingMd
          ? {
              lord: followingMd.lord,
              startDate: formatDayMonthYear(followingMd.startDate),
              endDate: formatDayMonthYear(followingMd.endDate),
            }
          : null,
      },
      whatWouldChangeThisReading: hiFix(whatWouldChangeThisReading),
    },
    practicalSteps: practicalSteps.slice(0, 3).map((s) => ({
      ...s,
      chartReason: hiFix(s.chartReason),
      action: hiFix(s.action),
    })),
    milestones: milestones.map((m) => ({
      ...m,
      monthLabel: hiFix(m.monthLabel),
      check: hiFix(m.check),
    })),
    howSure: {
      ...howSure,
      whatIsApproximate: hiFix(howSure.whatIsApproximate),
      whatAstrologyCannotDecide: hiFix(howSure.whatAstrologyCannotDecide),
    },
    overallReading: hiFix(overallReading),
    helpBeMorePrecise: {
      contextQuestions: buildPrecisionQuestionsForArea(bucket, lang, savedContextAnswers, {
        timeUnknown,
        isMemberTarget,
        profileName,
      }),
      suggestedNextQuestions: cleanFollowUps.slice(0, 3).map(hiFix),
    },
    ...(engineFallbackUsed ? {engineFallbackUsed: true} : {}),
  };
}

export interface V3ValidationResult {
  valid: boolean;
  reasons: string[];
}

/**
 * Strict v3 quality & person-specificity validator:
 * - Rejects answers with zero person-specific engine chart facts in sections 0–3.
 * - Rejects generic filler lines across all sections.
 * - Rejects untranslated technical factors in section 3.
 * - Rejects house mentions when birth time is unknown.
 */
export function validateV3PersonSpecificity(
  v3: AskV3Answer,
  chart: ChartResult,
  timeUnknown: boolean
): V3ValidationResult {
  const reasons: string[] = [];

  const mdLord = chart.dasha.currentMahadasha.lord.toLowerCase();
  const adLord = chart.dasha.currentAntardasha.lord.toLowerCase();
  const moonSign = chart.planets.Moon.sign.toLowerCase();
  const moonNak = chart.planets.Moon.nakshatra.name.toLowerCase();
  const lagnaSign = chart.ascendant.sign.toLowerCase();

  const sections0to3Text = [
    v3.shortAnswer?.lines ?? '',
    ...(v3.realQuestions ?? []).flatMap((r) => [r.question, r.answer]),
    ...(v3.roadAhead ?? []).flatMap((p) => [p.phaseName, p.dateRange, p.whatToDo, p.whatToWatch]),
    ...(v3.whatChartSays?.factors ?? []).flatMap((f) => [
      f.technicalLine,
      f.plainTranslation,
      f.whyItMatters,
    ]),
    v3.whatChartSays?.watchOutFactor?.technicalLine ?? '',
    v3.whatChartSays?.watchOutFactor?.plainTranslation ?? '',
    v3.whatChartSays?.dasha
      ? `${v3.whatChartSays.dasha.mahadasha} ${v3.whatChartSays.dasha.antardasha} ${v3.whatChartSays.dasha.plainMeaning}`
      : '',
  ]
    .join(' ')
    .toLowerCase();

  const personFacts = [
    mdLord,
    adLord,
    moonSign,
    moonNak,
    localizePlanetNameServer(chart.dasha.currentMahadasha.lord, 'hi'),
    localizePlanetNameServer(chart.dasha.currentAntardasha.lord, 'hi'),
    localizeSignNameServer(chart.planets.Moon.sign, 'hi'),
    ...(timeUnknown ? [] : [lagnaSign, lagnaSign ? localizeSignNameServer(lagnaSign, 'hi') : '']),
  ].map((t) => (t || '').toLowerCase());
  const hasPersonFact = personFacts.some((token) => token && sections0to3Text.includes(token));
  if (!hasPersonFact) {
    reasons.push('Missing person-specific chart fact (dasha/sign/nakshatra) in sections 0–3');
  }

  const allText = [
    sections0to3Text,
    ...(v3.practicalSteps ?? []).flatMap((s) => [s.chartReason, s.action]),
    ...(v3.milestones ?? []).map((m) => m.check),
    v3.overallReading ?? '',
  ].join(' ');

  if (MULTILINGUAL_BANNED_GENERIC_PATTERN.test(allText) || V3_EXTRA_FILLER_RE.test(allText)) {
    reasons.push('Contains banned generic filler line');
  }

  if (v3.form === 'full' && v3.whatChartSays) {
    for (const f of [...v3.whatChartSays.factors, v3.whatChartSays.watchOutFactor]) {
      if (!f.technicalLine.trim() || !f.plainTranslation.trim() || !f.whyItMatters.trim()) {
        reasons.push('Section 3 chart factor missing technicalLine, plainTranslation, or whyItMatters');
        break;
      }
    }
  }

  if (timeUnknown && HOUSE_MENTION_RE.test(allText)) {
    reasons.push('Mentioned house/Lagna despite birth time being unknown');
  }

  return {valid: reasons.length === 0, reasons};
}

// =========================================================================
// PHASE 1B QUALITY VALIDATORS (ONE SOURCE OF TRUTH, CHRONOLOGY, LANGUAGE,
// NO PINPOINTED DAYS, LAYPERSON SECTION 3, CONFLICT-AWARE CONFIDENCE)
// =========================================================================

/**
 * Validator 1: Single source of truth for timing windows across Sections 0, 1, 2, 5, and 7.
 * Fails if any window named in sections 0, 1, 5, or 7 is missing from section 2 (roadAhead),
 * or if sections disagree on the best window.
 */
export function validateV3TimingConsistency(
  v3: AskV3Answer,
  refYear = 2026
): V3ValidationResult {
  const reasons: string[] = [];
  const roadAhead = v3.roadAhead ?? [];
  if (roadAhead.length === 0) {
    if (v3.form === 'short') {
      return {valid: true, reasons: []};
    }
    return {valid: false, reasons: ['Section 2 (roadAhead) has no timing phases']};
  }

  const dashaEndMonth = v3.whatChartSays?.dasha?.endDate
    ? formatMonthYearOnly(v3.whatChartSays.dasha.endDate).toLowerCase()
    : '';
  const mahaEndMonth = v3.whatChartSays?.dasha?.mahaEndDate
    ? formatMonthYearOnly(v3.whatChartSays.dasha.mahaEndDate).toLowerCase()
    : '';

  // Check Section 0, 1, 5, 7 windows against Section 2 (roadAhead)
  const checkWindowsInText = (sectionName: string, text: string) => {
    const found = extractMonthYearWindowsFromText(text);
    for (const win of found) {
      const wLower = win.toLowerCase();
      // Allow the active dasha/mahadasha end month (e.g. "through May 2027") in Sections 0, 1, and 7
      if (
        (dashaEndMonth && wLower === dashaEndMonth) ||
        (mahaEndMonth && wLower === mahaEndMonth)
      ) {
        continue;
      }
      if (!isWindowCoveredByRoadAhead(win, roadAhead, refYear)) {
        reasons.push(`${sectionName} names window "${win}" which is missing from Section 2 (roadAhead)`);
      }
    }
  };

  checkWindowsInText('Section 0 (shortAnswer)', v3.shortAnswer?.lines ?? '');
  for (const rq of v3.realQuestions ?? []) {
    checkWindowsInText('Section 1 (realQuestions)', rq.answer);
  }
  for (const ms of v3.milestones ?? []) {
    checkWindowsInText('Section 5 (milestones)', ms.monthLabel);
  }
  checkWindowsInText('Section 7 (overallReading)', v3.overallReading ?? '');

  // Best-window agreement across Section 0, Section 1 Q2, Section 2, and Section 7
  const roadGoodPhases = roadAhead.filter((p) => p.status === 'good');
  const q2Text = v3.realQuestions?.[1]?.answer ?? '';
  const q2Windows = extractMonthYearWindowsFromText(q2Text).filter(
    (w) => w.toLowerCase() !== dashaEndMonth && w.toLowerCase() !== mahaEndMonth
  );
  const shortWindows = extractMonthYearWindowsFromText(v3.shortAnswer?.lines ?? '').filter(
    (w) => w.toLowerCase() !== dashaEndMonth && w.toLowerCase() !== mahaEndMonth
  );

  if (q2Windows.length > 0 && shortWindows.length > 0) {
    const q2Primary = q2Windows[0];
    const shortAgreesWithQ2 = shortWindows.some((sw) =>
      isWindowCoveredByRoadAhead(
        q2Primary,
        [{phaseName: '', dateRange: sw, whatToDo: '', whatToWatch: '', status: 'good'}],
        refYear
      )
    );
    if (!shortAgreesWithQ2) {
      reasons.push(
        `Best window disagreement: Section 0 names "${shortWindows.join(', ')}" while Section 1 Q2 names "${q2Primary}"`
      );
    }
  }

  if (q2Windows.length > 0 && roadGoodPhases.length > 0) {
    const q2Primary = q2Windows[0];
    const inRoadGood = isWindowCoveredByRoadAhead(q2Primary, roadGoodPhases, refYear);
    if (!inRoadGood) {
      reasons.push(
        `Best window "${q2Primary}" in Section 1 Q2 is not marked as a supportive/good phase in Section 2`
      );
    }
  }

  if (roadAhead.length > 0 && roadGoodPhases.length === 0) {
    const timingClaimsText = `${v3.shortAnswer?.lines ?? ''} ${q2Text} ${v3.overallReading ?? ''}`;
    if (SUPERLATIVE_WINDOW_CLAIM_RE.test(timingClaimsText)) {
      reasons.push(
        'No phase in Section 2 (roadAhead) is marked supportive/good, yet Sections 0/1/7 claim a steadiest/strongest/supportive window'
      );
    }
  }

  return {valid: reasons.length === 0, reasons};
}

/**
 * Validator 2: Road ahead must be strictly chronological, give each phase its OWN
 * specific whatToDo and whatToWatch (zero duplicates), and contain zero raw chart jargon.
 */
export function validateV3RoadAheadQuality(
  v3: AskV3Answer,
  refYear = 2026
): V3ValidationResult {
  const reasons: string[] = [];
  const roadAhead = v3.roadAhead ?? [];
  if (roadAhead.length === 0) {
    if (v3.form === 'short') {
      return {valid: true, reasons: []};
    }
    return {valid: false, reasons: ['Section 2 (roadAhead) is empty']};
  }

  let prevStartTs: number | null = null;
  const seenDo = new Set<string>();
  const seenWatch = new Set<string>();

  for (let i = 0; i < roadAhead.length; i++) {
    const p = roadAhead[i];
    const bounds = parseWindowDateBounds(p.dateRange, refYear);
    if (bounds) {
      if (prevStartTs !== null && bounds.startTs < prevStartTs) {
        reasons.push(
          `Section 2 (roadAhead) is out of chronological order: "${p.dateRange}" comes after "${roadAhead[i - 1].dateRange}"`
        );
      }
      prevStartTs = bounds.startTs;
    }

    const normDo = p.whatToDo.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').trim();
    const normWatch = p.whatToWatch.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').trim();

    if (!normDo) {
      reasons.push(`Phase ${i + 1} ("${p.dateRange}") is missing whatToDo`);
    } else if (seenDo.has(normDo)) {
      reasons.push(`Duplicate whatToDo across phases at phase ${i + 1} ("${p.dateRange}")`);
    } else {
      seenDo.add(normDo);
    }

    // Extend duplicate & near-duplicate check across ALL doActions (including 2nd "do" items)
    if (p.doActions && p.doActions.length > 0) {
      for (let dIdx = 0; dIdx < p.doActions.length; dIdx++) {
        const rawAct = String(p.doActions[dIdx] || '').trim();
        const normAct = rawAct.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').trim();
        if (!normAct) {
          reasons.push(`Phase ${i + 1} ("${p.dateRange}") has empty doAction[${dIdx}]`);
          continue;
        }
        // Skip dIdx === 0 when it is identical to whatToDo (already recorded in seenDo above)
        if (dIdx === 0 && normAct === normDo) continue;
        if (seenDo.has(normAct)) {
          reasons.push(
            `Duplicate doAction[${dIdx}] across roadAhead phases at phase ${i + 1} ("${p.dateRange}")`
          );
        } else {
          for (const prev of seenDo) {
            if (tokenOverlapScore(normAct, prev) >= 0.78) {
              reasons.push(
                `Near-duplicate doAction[${dIdx}] across roadAhead phases at phase ${i + 1} ("${p.dateRange}")`
              );
              break;
            }
          }
          seenDo.add(normAct);
        }
      }
    }

    if (!normWatch) {
      reasons.push(`Phase ${i + 1} ("${p.dateRange}") is missing whatToWatch`);
    } else if (seenWatch.has(normWatch)) {
      reasons.push(`Duplicate whatToWatch across phases at phase ${i + 1} ("${p.dateRange}")`);
    } else {
      seenWatch.add(normWatch);
    }

    const phaseProse = `${p.phaseName} ${p.whatToDo} ${p.whatToWatch}`;
    const jargonHit = phaseProse.match(ROAD_AHEAD_JARGON_RE);
    if (jargonHit) {
      reasons.push(`Raw chart jargon "${jargonHit[0]}" found in Section 2 phase "${p.dateRange}"`);
    }
  }

  return {valid: reasons.length === 0, reasons};
}

/**
 * Validator 3: Long-form answers must NOT contain pinpointed calendar days
 * (e.g. "today, December 18", "19 Dec", "tomorrow, December 19") unless allowExactDays is true.
 */
export function validateV3NoPinpointedDaysInLongForm(
  v3: AskV3Answer,
  allowExactDays: boolean
): V3ValidationResult {
  if (allowExactDays) return {valid: true, reasons: []};

  const reasons: string[] = [];
  const sectionsToCheck: Array<{name: string; text: string}> = [
    {name: 'Section 0 (shortAnswer)', text: v3.shortAnswer?.lines ?? ''},
    {
      name: 'Section 1 (realQuestions)',
      text: (v3.realQuestions ?? []).map((q) => `${q.question} ${q.answer}`).join(' '),
    },
    {
      name: 'Section 2 (roadAhead)',
      text: (v3.roadAhead ?? [])
        .map((p) => `${p.phaseName} ${p.dateRange} ${p.whatToDo} ${p.whatToWatch}`)
        .join(' '),
    },
    {
      name: 'Section 4 (practicalSteps)',
      text: (v3.practicalSteps ?? []).map((s) => `${s.chartReason} ${s.action}`).join(' '),
    },
    {
      name: 'Section 5 (milestones)',
      text: (v3.milestones ?? []).map((m) => `${m.monthLabel} ${m.check}`).join(' '),
    },
    {name: 'Section 7 (overallReading)', text: v3.overallReading ?? ''},
    {
      name: 'Section 8 (suggestedNextQuestions)',
      text: (v3.helpBeMorePrecise?.suggestedNextQuestions ?? []).join(' '),
    },
  ];

  for (const sec of sectionsToCheck) {
    PINPOINTED_CALENDAR_DAY_RE.lastIndex = 0;
    const match = PINPOINTED_CALENDAR_DAY_RE.exec(sec.text);
    if (match) {
      reasons.push(`Pinpointed calendar day "${match[0]}" found in long-form ${sec.name}`);
    }
    PINPOINTED_CALENDAR_DAY_RE.lastIndex = 0;
  }

  return {valid: reasons.length === 0, reasons};
}

/**
 * Validator 4: Strict language purity across all user-facing prose sections.
 * Catches pure-English template leaks in Hinglish/Hindi and Hinglish/Devanagari leaks in English.
 */
export function validateV3LanguagePurity(
  v3: AskV3Answer,
  targetLanguage: LanguageCode
): V3ValidationResult {
  const lang = normalizeLanguage(targetLanguage);
  const reasons: string[] = [];

  const proseFields: Array<{label: string; text: string}> = [
    {label: 'Section 0 (shortAnswer)', text: v3.shortAnswer?.lines ?? ''},
    ...(v3.realQuestions ?? []).flatMap((r, i) => [
      {label: `Section 1 Q${i + 1} question`, text: r.question},
      {label: `Section 1 Q${i + 1} answer`, text: r.answer},
    ]),
    ...(v3.roadAhead ?? []).flatMap((p, i) => [
      {label: `Section 2 phase ${i + 1} whatToDo`, text: p.whatToDo},
      {label: `Section 2 phase ${i + 1} whatToWatch`, text: p.whatToWatch},
    ]),
    ...(v3.whatChartSays?.factors ?? []).flatMap((f, i) => [
      {label: `Section 3 factor ${i + 1} plainTranslation`, text: f.plainTranslation},
      {label: `Section 3 factor ${i + 1} whyItMatters`, text: f.whyItMatters},
    ]),
    ...(v3.whatChartSays?.watchOutFactor
      ? [
          {
            label: 'Section 3 watchOutFactor plainTranslation',
            text: v3.whatChartSays.watchOutFactor.plainTranslation,
          },
          {
            label: 'Section 3 watchOutFactor whyItMatters',
            text: v3.whatChartSays.watchOutFactor.whyItMatters,
          },
        ]
      : []),
    ...(v3.whatChartSays?.dasha?.plainMeaning
      ? [{label: 'Section 3 dasha.plainMeaning', text: v3.whatChartSays.dasha.plainMeaning}]
      : []),
    ...(v3.practicalSteps ?? []).flatMap((s, i) => [
      {label: `Section 4 step ${i + 1} chartReason`, text: s.chartReason},
      {label: `Section 4 step ${i + 1} action`, text: s.action},
    ]),
    ...(v3.milestones ?? []).map((m, i) => ({
      label: `Section 5 milestone ${i + 1}`,
      text: m.check,
    })),
    ...(v3.howSure
      ? [
          {label: 'Section 6 whatIsApproximate', text: v3.howSure.whatIsApproximate},
          {label: 'Section 6 whatAstrologyCannotDecide', text: v3.howSure.whatAstrologyCannotDecide},
        ]
      : []),
    {label: 'Section 7 (overallReading)', text: v3.overallReading ?? ''},
    ...(v3.helpBeMorePrecise?.suggestedNextQuestions ?? []).map((q, i) => ({
      label: `Section 8 follow-up ${i + 1}`,
      text: q,
    })),
  ];

  for (const field of proseFields) {
    if (!field.text || !field.text.trim()) continue;
    const res = validateModelOutputLanguage(field.text, lang);
    if (!res.valid) {
      reasons.push(`Language purity failure in ${field.label}: ${res.reason}`);
    }
  }

  return {valid: reasons.length === 0, reasons};
}

/**
 * Validator 5: Section 3 must be layperson-readable (no internal rule names like
 * "KP Reader III", no raw codes like "H6/10/11", "6/12", "8/12", "sub-lord", "cusp",
 * and no duplicated own-house phrasing like "X ko X ke saath").
 */
const GENERIC_WHY_IT_MATTERS_RE =
  /which levers actually move the needle|shows which levers/i;

export function validateV3Section3LaypersonReadability(v3: AskV3Answer): V3ValidationResult {
  if (v3.form !== 'full' || !v3.whatChartSays) return {valid: true, reasons: []};
  const reasons: string[] = [];
  const allFactors = [...v3.whatChartSays.factors, v3.whatChartSays.watchOutFactor];

  for (let i = 0; i < allFactors.length; i++) {
    const f = allFactors[i];
    const combined = `${f.technicalLine} ${f.plainTranslation} ${f.whyItMatters}`;
    const techLeak = combined.match(TECHNICAL_RULE_LEAK_RE);
    if (techLeak) {
      reasons.push(`Section 3 factor ${i + 1} exposes technical/rule code "${techLeak[0]}"`);
    }
    const dupMatch = f.plainTranslation.match(DUPLICATED_CONNECT_PHRASE_RE);
    if (dupMatch) {
      reasons.push(`Section 3 factor ${i + 1} repeats duplicated domain phrase "${dupMatch[1]}"`);
    }
    if (GENERIC_WHY_IT_MATTERS_RE.test(f.whyItMatters)) {
      reasons.push(`Section 3 factor ${i + 1} uses generic whyItMatters boilerplate`);
    }
  }

  return {valid: reasons.length === 0, reasons};
}

/**
 * Validator 6: Confidence chip & Section 6 must accurately reflect conflicting chart signals.
 * If hasConflict is true, confidenceChip must NOT be 'Strong' and Section 6 must state the conflict.
 */
export function validateV3ConfidenceReflectsConflicts(
  v3: AskV3Answer,
  hasConflict: boolean,
  timeUnknown: boolean
): V3ValidationResult {
  const reasons: string[] = [];
  const chip = v3.shortAnswer?.confidenceChip;

  if (timeUnknown && chip !== 'Approximate') {
    reasons.push(`Expected confidenceChip "Approximate" when birth time is unknown, got "${chip}"`);
  }

  if (hasConflict && !timeUnknown) {
    if (chip === 'Strong') {
      reasons.push('confidenceChip cannot be "Strong" when chart contains conflicting caution signals');
    }
    if (v3.form === 'full') {
      const approx = v3.howSure?.whatIsApproximate ?? '';
      if (!/(conflict|caution|mixed|counter|moderate|सावधानी|मध्यम|संतुलित)/i.test(approx)) {
        reasons.push('Section 6 (howSure.whatIsApproximate) must explicitly note the conflicting/caution signals');
      }
    }
  }

  return {valid: reasons.length === 0, reasons};
}

export function validateV3Phase1bQuality(
  v3: AskV3Answer,
  opts: {
    targetLanguage: LanguageCode;
    allowExactDays: boolean;
    hasConflict: boolean;
    timeUnknown: boolean;
    refYear?: number;
  }
): V3ValidationResult {
  const checks = [
    validateV3TimingConsistency(v3, opts.refYear),
    validateV3RoadAheadQuality(v3, opts.refYear),
    validateV3NoPinpointedDaysInLongForm(v3, opts.allowExactDays),
    validateV3LanguagePurity(v3, opts.targetLanguage),
    validateV3Section3LaypersonReadability(v3),
    validateV3ConfidenceReflectsConflicts(v3, opts.hasConflict, opts.timeUnknown),
  ];
  const reasons = checks.flatMap((c) => c.reasons);
  return {valid: reasons.length === 0, reasons};
}

export interface LaunchReadinessValidationOptions {
  chart: ChartResult;
  resolvedTopic: ResolvedAskTopic;
  targetLanguage: LanguageCode;
  allowExactDays: boolean;
  hasConflict: boolean;
  timeUnknown: boolean;
  allowedContextText: string;
  sharedBestWindow?: string | null;
  verdictChip?: string | null;
  refYear?: number;
  now?: Date;
}

export interface LaunchReadinessValidationResult extends V3ValidationResult {
  categories: {
    topicMismatch: V3ValidationResult;
    contradictions: V3ValidationResult;
    inventedFacts: V3ValidationResult;
    emptySections: V3ValidationResult;
    duplicates: V3ValidationResult;
    languagePurity: V3ValidationResult;
    timelineConsistency: V3ValidationResult;
    memberAccuracy: V3ValidationResult;
  };
}

const POST_GOOD_PREP_BODY_RE =
  /\b(?:tighten\s+your\s+resume|update\s+your\s+resume|resume|map\s+target\s+companies|target\s+companies\s+list|exploratory\s+calls|benchmark\s+market|market\s+salary\s+benchmark|start\s+outreach|close\s+one\s+high-value\s+skill\s+gap|skill\s+gap\s+close|jab\s+tak\s+interviews\s+serious\s+na\s+hon|before\s+interviews\s+turn\s+serious|refining\s+your\s+shortlist|shortlist\s+quietly\s+sharpen|reconnect\s+with\s+five|baat\s+shuru\s+karein|bina\s+solid\s+backup\s+offer)\b|बायोडाटा|लक्षित\s+कंपनियों/i;

const GENERIC_SHORT_ANSWER_CHECK_RE =
  /(?:points\s+to\s+steady,\s*step-by-step\s+progress\s+on\s+this\s+question|favour[s]?\s+steady\s+pacing\s+rather\s+than\s+rushing|steady\s+progress\s+on\s+this\s+question)/i;

const RAW_ISO_DATE_RE = /\b\d{4}-\d{2}-\d{2}\b/;

const HEALTH_CAREER_STEP_LEAK_RE =
  /(?:put\s+your\s+key\s+options|non-negotiables\s+on\s+one\s+page|anchor\s+(?:the\s+)?(?:main|key)\s+conversation|ambition,\s*unconventional\s+turns|partnerships,\s*comfort,\s*and\s+value\s+creation)/i;

function computeTokenJaccard(a: string, b: string): number {
  const tok = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .replace(/[^a-z0-9\u0900-\u097f]+/g, ' ')
        .trim()
        .split(/\s+/)
        .filter((w) => w.length >= 3)
    );
  const setA = tok(a);
  const setB = tok(b);
  if (setA.size < 5 || setB.size < 5) return 0;
  let inter = 0;
  for (const w of setA) {
    if (setB.has(w)) inter++;
  }
  const minSize = Math.min(setA.size, setB.size);
  const unionSize = setA.size + setB.size - inter;
  // Catch both high Jaccard AND >=80% containment of one sentence inside another
  return Math.max(inter / unionSize, inter / minSize);
}

/**
 * Comprehensive Launch-Readiness Validator (A9 + Round 2 Root-Cause Checks) used both in Ask runtime pipeline
 * (to trigger regenerate-once -> safe engine fallback and report truthful console Valid status)
 * and in the 40-profile synthetic QA evaluation harness.
 */
export function validateV3LaunchReadiness(
  v3: AskV3Answer,
  opts: LaunchReadinessValidationOptions
): LaunchReadinessValidationResult {
  const refYear = opts.refYear ?? 2026;
  const dashaObj = v3.whatChartSays?.dasha;
  const dashaDatesText = dashaObj
    ? [
        dashaObj.startDate,
        dashaObj.endDate,
        dashaObj.mahaStartDate ?? '',
        dashaObj.mahaEndDate ?? '',
        dashaObj.plainMeaning ?? '',
        dashaObj.nextMahadasha?.startDate ?? '',
        dashaObj.nextMahadasha?.endDate ?? '',
        dashaObj.followingMahadasha?.startDate ?? '',
        dashaObj.followingMahadasha?.endDate ?? '',
      ].join(' ')
    : '';

  const allProse = [
    v3.shortAnswer?.lines ?? '',
    ...(v3.realQuestions ?? []).flatMap((r) => [r.question, r.answer]),
    ...(v3.roadAhead ?? []).flatMap((p) => [p.phaseName, p.dateRange, p.whatToDo, p.whatToWatch]),
    ...(v3.whatChartSays?.factors ?? []).flatMap((f) => [f.technicalLine, f.plainTranslation, f.whyItMatters]),
    v3.whatChartSays?.watchOutFactor?.technicalLine ?? '',
    v3.whatChartSays?.watchOutFactor?.plainTranslation ?? '',
    v3.whatChartSays?.watchOutFactor?.whyItMatters ?? '',
    dashaDatesText,
    ...(v3.practicalSteps ?? []).flatMap((s) => [s.chartReason, s.action]),
    ...(v3.milestones ?? []).map((m) => `${m.monthLabel} ${m.check}`),
    v3.howSure?.whatIsApproximate ?? '',
    v3.howSure?.whatAstrologyCannotDecide ?? '',
    v3.overallReading ?? '',
    ...(v3.helpBeMorePrecise?.suggestedNextQuestions ?? []),
  ].join(' ');

  const phases = v3.roadAhead ?? [];

  // 1) Topic mismatch (A1 + Round 2 Items 3 & 4)
  const topicReasons: string[] = [];
  if (opts.resolvedTopic.bucket === 'health') {
    if (/(?:buying\s+property|real-estate\s+commitment|offer\s+negotiation|resume|hiring\s+recruiter|legal\s+negotiation|contract\s+clauses|compensation\s+step-up)/i.test(allProse)) {
      topicReasons.push('Health answer leaked property/career/legal-negotiation copy');
    }
    if (HEALTH_CAREER_STEP_LEAK_RE.test(allProse)) {
      topicReasons.push('Health answer leaked career/generic step copy or mismatched planet meaning');
    }
    for (const st of v3.practicalSteps ?? []) {
      if (extractMonthYearWindowsFromText(st.action).length > 0) {
        topicReasons.push(`Health practical step defers care to a future month window: "${st.action}"`);
      }
      if (opts.resolvedTopic.isMemberTarget && opts.targetLanguage === 'en' && /\byour\b/i.test(`${st.action} ${st.chartReason}`)) {
        topicReasons.push('Member health practical step uses second-person "your" instead of member name/pronouns');
      }
    }
  }
  if (opts.resolvedTopic.bucket === 'family') {
    if (/(?:buying\s+property|real-estate\s+commitment)/i.test(allProse)) {
      topicReasons.push('Family harmony answer leaked property-purchase copy');
    }
  }
  // Short-form / day-of-week timing query must NEVER carry a 12-month road ahead or job-switch copy (Round 2 Item 3)
  if (opts.allowExactDays) {
    for (const p of phases) {
      if (extractMonthYearWindowsFromText(p.dateRange).length > 0) {
        topicReasons.push(`Day-of-week timing question includes multi-month roadAhead phase "${p.dateRange}"`);
      }
      if (/(?:active\s+switch\s+window|before\s+resigning|final\s+interviews|negotiate\s+role\s+scope)/i.test(`${p.phaseName} ${p.whatToDo} ${p.whatToWatch}`)) {
        topicReasons.push(`Day-of-week timing question leaked job-switch phase copy in "${p.phaseName}"`);
      }
    }
  }
  const topicMismatch: V3ValidationResult = {valid: topicReasons.length === 0, reasons: topicReasons};

  // 2) Internal contradictions (A3 + Round 2 Item 1: prep verbs after best window)
  const contraReasons: string[] = [];
  const goodRanges = new Set(phases.filter((p) => p.status === 'good').map((p) => p.dateRange.toLowerCase()));
  for (const p of phases) {
    if (p.status === 'careful' && goodRanges.has(p.dateRange.toLowerCase())) {
      contraReasons.push(`Contradiction: window "${p.dateRange}" is marked both supportive and careful`);
    }
  }
  const firstGoodIdx = phases.findIndex((p) => p.status === 'good');
  if (firstGoodIdx >= 0 && !opts.allowExactDays) {
    for (let i = firstGoodIdx + 1; i < phases.length; i++) {
      const p = phases[i];
      if (p.status === 'prepare' && /\b(?:prep|preparation|positioning|taiyaari)\b|तैयारी/i.test(p.phaseName)) {
        contraReasons.push(`Contradiction: prep phase "${p.phaseName}" (${p.dateRange}) placed after active window`);
      }
      const postBody = `${p.phaseName} ${p.whatToDo} ${p.whatToWatch}`;
      const prepHit = postBody.match(POST_GOOD_PREP_BODY_RE);
      if (prepHit) {
        contraReasons.push(`Contradiction: post-window phase "${p.phaseName}" (${p.dateRange}) contains pre-move prep verb "${prepHit[0]}"`);
      }
    }
  }
  if (opts.verdictChip) {
    const verdictCheck = validateVerdictTextConsistency({
      verdict: opts.verdictChip,
      openingText: v3.shortAnswer?.lines ?? '',
      language: opts.targetLanguage,
    });
    if (!verdictCheck.valid && verdictCheck.reason) {
      contraReasons.push(verdictCheck.reason);
    }
  }
  const contradictions: V3ValidationResult = {valid: contraReasons.length === 0, reasons: contraReasons};

  // 3) Invented user facts (A2 + Round 2 Item 2 + Round 3 Item 1: trap/realQuestions presupposition checks)
  const invRes = stripInventedPersonalFacts(allProse, opts.allowedContextText);
  const invReasons = invRes.strippedFacts.map((tag) => `Unsourced personal claim detected: ${tag}`);
  for (let i = 0; i < (v3.realQuestions ?? []).length; i++) {
    const rqCheck = stripInventedPersonalFacts(v3.realQuestions![i].answer, opts.allowedContextText);
    for (const tag of rqCheck.strippedFacts) {
      const msg = `Section 1 Q${i + 1} presupposes unsourced personal stage/fact: ${tag}`;
      if (!invReasons.includes(msg)) invReasons.push(msg);
    }
  }
  const inventedFacts: V3ValidationResult = {
    valid: invReasons.length === 0,
    reasons: invReasons,
  };

  // 4) Empty sections (A6) + Generic Short Answer check (Round 2 Item 7)
  const emptyReasons: string[] = [];
  if (!v3.shortAnswer?.lines?.trim()) emptyReasons.push('Section 0 (shortAnswer) is empty');
  if (GENERIC_SHORT_ANSWER_CHECK_RE.test(v3.shortAnswer?.lines ?? '')) {
    emptyReasons.push('Section 0 (shortAnswer) uses banned generic filler phrasing');
  }
  if (v3.form !== 'short' && (!v3.roadAhead || v3.roadAhead.length === 0)) {
    emptyReasons.push('Section 2 (roadAhead) is empty');
  }
  if (!v3.overallReading?.trim()) emptyReasons.push('Section 7 (overallReading) is empty');
  if (v3.form === 'full') {
    if (!v3.whatChartSays?.factors?.length) emptyReasons.push('Section 3 (whatChartSays.factors) is empty');
    if (!v3.practicalSteps?.length) emptyReasons.push('Section 4 (practicalSteps) is empty');
    if (!v3.milestones || v3.milestones.length < 2 || v3.milestones.some((m) => !m.monthLabel.trim() || !m.check.trim())) {
      emptyReasons.push('Section 5 (milestones) is empty or incomplete');
    }
    if (!v3.howSure?.whatIsApproximate?.trim() || !v3.howSure?.whatAstrologyCannotDecide?.trim()) {
      emptyReasons.push('Section 6 (howSure) is empty or incomplete');
    }
  }
  const emptySections: V3ValidationResult = {valid: emptyReasons.length === 0, reasons: emptyReasons};

  // 5) Duplicates, cross-section near-duplicates & unlisted suggestion windows (A7 + Round 2 Item 6)
  const dupReasons: string[] = [];
  const dupWinPattern = /\b((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)(?:\s+\d{4})?(?:\s*[–—-]\s*(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{4})?)\s*[–—-]\s*\1\b/i;
  if (dupWinPattern.test(allProse)) {
    dupReasons.push('Duplicated window string detected (e.g. "Dec 2026 – Feb 2027 – Dec 2026 – Feb 2027")');
  }
  // Check repeated identical slot/window twice in Section 0
  const shortLine = v3.shortAnswer?.lines ?? '';
  const bestRoadRange = phases.find((p) => p.status === 'good')?.dateRange ?? phases[0]?.dateRange ?? '';
  if (bestRoadRange && bestRoadRange.length >= 6) {
    const escaped = bestRoadRange.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const occurrences = (shortLine.match(new RegExp(escaped, 'gi')) ?? []).length;
    if (occurrences > 1) {
      dupReasons.push(`Section 0 repeats window/slot "${bestRoadRange}" ${occurrences} times`);
    }
  }
  // Cross-section >=80% similarity check (Section 0 vs Section 1 answers vs Section 7)
  const sectionSnippets: Array<{label: string; text: string}> = [
    {label: 'Section 0 (shortAnswer)', text: shortLine},
    ...(v3.realQuestions ?? []).map((rq, idx) => ({
      label: `Section 1 Q${idx + 1}`,
      text: rq.answer,
    })),
    {label: 'Section 7 (overallReading)', text: v3.overallReading ?? ''},
  ];
  for (let i = 0; i < sectionSnippets.length; i++) {
    for (let j = i + 1; j < sectionSnippets.length; j++) {
      const sim = computeTokenJaccard(sectionSnippets[i].text, sectionSnippets[j].text);
      if (sim >= 0.8) {
        dupReasons.push(
          `Near-duplicate prose (${Math.round(sim * 100)}% overlap) between ${sectionSnippets[i].label} and ${sectionSnippets[j].label}`
        );
      }
    }
  }
  const validatorNow = opts.now ?? new Date();
  const VALIDATOR_GENERIC_SUGGESTION_RE =
    /\b(?:fit\s+[\w'’]+\s+chart\s+best|next\s+supportive\s+window\s+for\s+relationships\s+and\s+harmony|is\s+the\s+outlook\s+the\s+same\s+for\s+next\s+year|is\s+the\s+wellness\s+rhythm\s+the\s+same\s+next\s+year|which\s+upcoming\s+phase\s+over\s+the\s+next\s+6\s+months\s+matters\s+most|which\s+career\s+or\s+business\s+sectors\s+fit)\b/i;
  const validatorMdLord = opts.chart.dasha.currentMahadasha.lord;
  const validatorAdLord = opts.chart.dasha.currentAntardasha.lord;
  const validatorMoonSign = opts.chart.planets.Moon.sign;
  const validatorRealQs = new Set((v3.realQuestions ?? []).map((rq) => rq.question.trim().toLowerCase()));

  for (const sq of v3.helpBeMorePrecise?.suggestedNextQuestions ?? []) {
    if (containsPastDateReference(sq, validatorNow)) {
      dupReasons.push(`Suggested next question cites a past date: "${sq}"`);
    }
    if (VALIDATOR_GENERIC_SUGGESTION_RE.test(sq)) {
      dupReasons.push(`Suggested next question is a generic template: "${sq}"`);
    }
    const hasWindowAnchor = phases.some(
      (p) =>
        sq.includes(p.dateRange) ||
        p.dateRange
          .split(/[–-]/)
          .some((part) => part.trim().length >= 6 && sq.toLowerCase().includes(part.trim().toLowerCase()))
    );
    const validatorMdLordHi = localizePlanetNameServer(validatorMdLord, 'hi');
    const validatorAdLordHi = localizePlanetNameServer(validatorAdLord, 'hi');
    const validatorMoonSignHi = localizeSignNameServer(validatorMoonSign, 'hi');
    const hasChartAnchor = new RegExp(
      `\\b(?:${validatorMdLord}|${validatorAdLord}|${validatorMoonSign}|Sade\\s+Sati)\\b|साढ़े\\s+साती|${validatorMdLord}|${validatorAdLord}|${validatorMdLordHi}|${validatorAdLordHi}|${validatorMoonSignHi}`,
      'i'
    ).test(sq);
    if (!hasWindowAnchor && !hasChartAnchor) {
      dupReasons.push(`Suggested next question lacks a specific window or chart factor from this answer: "${sq}"`);
    }
    if (validatorRealQs.has(sq.trim().toLowerCase())) {
      dupReasons.push(`Suggested next question repeats a section already answered: "${sq}"`);
    }
    if (!opts.allowExactDays && BARE_DAY_MONTH_DATE_RE.test(sq)) {
      dupReasons.push(`Suggested next question names unlisted single-day date: "${sq}"`);
    }
    const sqWins = extractMonthYearWindowsFromText(sq);
    for (const w of sqWins) {
      if (!isWindowCoveredByRoadAhead(w, phases, refYear)) {
        dupReasons.push(`Suggested next question names unlisted window "${w}"`);
      }
    }
    if (hasBeforeActiveWindowPhrase(sq, validatorNow, refYear)) {
      dupReasons.push(`Suggested next question says "before" an already active/open window: "${sq}"`);
    }
  }
  const roadCheck = validateV3RoadAheadQuality(v3, refYear);
  for (const r of roadCheck.reasons) {
    if (/Duplicate/i.test(r)) dupReasons.push(r);
  }
  const duplicates: V3ValidationResult = {valid: dupReasons.length === 0, reasons: dupReasons};

  // 6) Language purity (B + Phase 1b)
  const langBase = validateV3LanguagePurity(v3, opts.targetLanguage);
  const langReasons = [...langBase.reasons];
  if (opts.targetLanguage === 'en') {
    if (/\b(?:Achha\s+samay|Taiyaari|Sambhal\s+kar|AAPKA\s+AAGE\s+KA\s+RAASTA|AAPKE\s+KADAM|Kab\s+Kya\s+Karein|sawaal|90-din)\b/i.test(allProse)) {
      langReasons.push('English answer contains Hindi/Hinglish UI label');
    }
  }
  const languagePurity: V3ValidationResult = {valid: langReasons.length === 0, reasons: langReasons};

  // 7) Timeline consistency + Dasha date accuracy + Zero raw ISO dates (A3 + Round 2 Items 5 & 9)
  const timingCheck = validateV3TimingConsistency(v3, refYear);
  const noPinpointCheck = validateV3NoPinpointedDaysInLongForm(v3, opts.allowExactDays);
  const timelineReasons = [...timingCheck.reasons, ...noPinpointCheck.reasons];
  if (opts.sharedBestWindow && !opts.allowExactDays) {
    if (!isWindowCoveredByRoadAhead(opts.sharedBestWindow, phases, refYear)) {
      timelineReasons.push(`Shared timeline best window "${opts.sharedBestWindow}" missing from roadAhead`);
    }
  }
  // Raw ISO dates (YYYY-MM-DD) must never appear in user-facing v3 output
  if (RAW_ISO_DATE_RE.test(allProse)) {
    const isoMatch = allProse.match(RAW_ISO_DATE_RE);
    timelineReasons.push(`Raw ISO date "${isoMatch?.[0] ?? ''}" found in user-facing v3 answer`);
  }
  // Check active dasha parenthetical date against actual Antardasha endDate (Round 2 Item 5)
  const adEndIso = opts.chart.dasha.currentAntardasha.endDate;
  const adEndMonthLabel = formatMonthYearOnly(adEndIso);
  const dashaParenMatch = shortLine.match(
    /(?:period|dasha|sub-period|अंतर्दशा|दशा)\s*\(\s*([^)]{3,40})\)/i
  );
  if (dashaParenMatch) {
    const inside = dashaParenMatch[1];
    const winsInside = extractMonthYearWindowsFromText(inside);
    for (const w of winsInside) {
      if (w.toLowerCase() !== adEndMonthLabel.toLowerCase()) {
        timelineReasons.push(
          `Active dasha date mismatch: parenthetical cites "${w}" instead of actual sub-period end "${adEndMonthLabel}"`
        );
      }
    }
  }
  // If bestWindow starts after current Antardasha ends, Section 0 must clarify the next sub-period boundary
  if (
    !opts.allowExactDays &&
    bestRoadRange &&
    isWindowStartAfterIsoDate(bestRoadRange, adEndIso, refYear)
  ) {
    if (
      !/(?:next\s+sub-period|sub-period\s+begins|dasha\s+shift|agle\s+sub-period|agli\s+antardasha|अगली\s+अंतर्दशा|अंतर्दशा\s+शुरू)/i.test(
        shortLine
      )
    ) {
      timelineReasons.push(
        `Best window "${bestRoadRange}" starts after current sub-period ends (${adEndMonthLabel}), but Section 0 does not note the next sub-period transition`
      );
    }
  }
  const timelineConsistency: V3ValidationResult = {
    valid: timelineReasons.length === 0,
    reasons: timelineReasons,
  };

  // 8) Member accuracy, birth-time accuracy & awkward phrasing (A8 + Round 2 Item 8)
  const memberReasons: string[] = [];
  const specCheck = validateV3PersonSpecificity(v3, opts.chart, opts.timeUnknown);
  const sec3Check = validateV3Section3LaypersonReadability(v3);
  const confCheck = validateV3ConfidenceReflectsConflicts(v3, opts.hasConflict, opts.timeUnknown);
  memberReasons.push(...specCheck.reasons, ...sec3Check.reasons, ...confCheck.reasons);
  if (/\bcareer\s+and\s+work\s+house\b/i.test(allProse)) {
    memberReasons.push('Awkward phrase "career and work house" detected');
  }
  if (opts.resolvedTopic.isMemberTarget) {
    const pName = opts.resolvedTopic.profileName?.trim();
    if (/(?:needs|need|require[sd]?)\s+(?:your\s+)?(?:sibling|brother|sister|mother|father|parent|spouse|partner|wife|husband|child|son|daughter)['’]?s?\s+(?:own\s+)?birth\s+date/i.test(allProse)) {
      memberReasons.push('Member answer falsely claims birth details are missing when member chart is on file');
    }
    if (opts.targetLanguage === 'en' && /\byour\s+(?:chart|\d{1,2}(?:st|nd|rd|th)\s+house|active\s+\w+–\w+|cleanest\s+window|\w+\s+Moon|\w+\s+Mahadasha)\b/i.test(allProse)) {
      memberReasons.push(`Member answer uses "your" instead of "${opts.resolvedTopic.profileName}'s"`);
    }
    if (pName && pName.length >= 2) {
      const nameRe = new RegExp(`\\b${pName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:'s)?\\b`, 'gi');
      const shortNameCount = ((v3.shortAnswer?.lines ?? '').match(nameRe) ?? []).length;
      if (shortNameCount > 1) {
        memberReasons.push(
          `Section 0 (shortAnswer) repeats member name "${pName}" ${shortNameCount} times (use name once then pronouns)`
        );
      }
      for (let i = 0; i < (v3.whatChartSays?.factors ?? []).length; i++) {
        const f = v3.whatChartSays!.factors[i];
        const fText = `${f.technicalLine} ${f.plainTranslation} ${f.whyItMatters}`;
        const count = (fText.match(nameRe) ?? []).length;
        if (count > 2) {
          memberReasons.push(`Section 3 factor ${i + 1} repeats member name "${pName}" ${count} times (use pronouns after first mention)`);
        }
      }
    }
  }
  if (opts.timeUnknown) {
    if ((v3.helpBeMorePrecise?.contextQuestions ?? []).some((q) => q.id === 'birth_time_note')) {
      memberReasons.push('Asked "How exact is the birth time?" when birth time is already marked unknown');
    }
  }
  // Round 3 grammar & double-prefix checks
  if (LEADING_SECTION_PREFIX_RE.test((v3.overallReading ?? '').trim())) {
    memberReasons.push('Section 7 (overallReading) starts with a redundant label prefix (e.g. "Bottom line:" or "Overall,")');
  }
  const doubleVerbHit = allProse.match(
    /\bfocus\s+on\s+(?:start|build|set|keep|reach|explore|tighten|prioritize|review|schedule|share|track|trim|stick|compare|refresh|update|map|reconnect|lean|deliver|protect|move|take|speak|write|check|verify|document|run|avoid)\b/i
  );
  if (doubleVerbHit) {
    memberReasons.push(`Double-verb slot grammar bug detected: "${doubleVerbHit[0]}"`);
  }
  const gerundSlotHit = allProse.match(
    /\b(?:opening\s+up\s+for|rushing)\s+(?:timing|building|steadying|improving|choosing|planning|growing|balancing|starting|focusing|protecting)\b/i
  );
  if (gerundSlotHit) {
    memberReasons.push(`Awkward gerund topicPhrase slot join detected: "${gerundSlotHit[0]}"`);
  }
  const midCapRe = /(?:\bis\s+dauran|\bjahan)\s+([A-Z][a-z]{2,})/g;
  let midCapMatch: RegExpExecArray | null;
  const memberNameLower = (opts.resolvedTopic.profileName || '').trim().toLowerCase();
  while ((midCapMatch = midCapRe.exec(allProse)) !== null) {
    const word = midCapMatch[1];
    if (!PROPER_NOUN_SLOT_ALLOWLIST.has(word) && word.toLowerCase() !== memberNameLower) {
      memberReasons.push(`Mid-sentence capitalised non-proper word after slot join: "${midCapMatch[0]}"`);
      break;
    }
  }
  const memberAccuracy: V3ValidationResult = {valid: memberReasons.length === 0, reasons: memberReasons};

  const allReasons = [
    ...topicMismatch.reasons,
    ...contradictions.reasons,
    ...inventedFacts.reasons,
    ...emptySections.reasons,
    ...duplicates.reasons,
    ...languagePurity.reasons,
    ...timelineConsistency.reasons,
    ...memberAccuracy.reasons,
  ];

  return {
    valid: allReasons.length === 0,
    reasons: allReasons,
    categories: {
      topicMismatch,
      contradictions,
      inventedFacts,
      emptySections,
      duplicates,
      languagePurity,
      timelineConsistency,
      memberAccuracy,
    },
  };
}

// =========================================================================
// PART D: MULTI-TURN FOLLOW-UP RESOLUTION & 3-TURN CONTEXT SUMMARY
// =========================================================================

export interface ThreeTurnSummaryItem {
  question: string;
  verdict: string;
  keyDates: string[];
  area: string;
  forProfileId: string;
}

export function buildThreeTurnContextSummary(
  turns: AskRecord[],
  savedContextAnswers?: Record<string, string>
): {
  lastThreeTurns: ThreeTurnSummaryItem[];
  savedContextLines: string[];
} {
  const lastThreeTurns: ThreeTurnSummaryItem[] = turns
    .filter((t) => !t.offTopic && t.answer !== null)
    .slice(0, 3)
    .map((t) => {
      const verdict =
        t.answer?.v3?.shortAnswer?.lines ||
        t.answer?.elaborateSections?.directAnswer ||
        t.answer?.empathyLine ||
        t.answer?.whatIsHappening ||
        '';
      const keyDates: string[] = [];
      if (t.answer?.v3?.roadAhead?.length) {
        for (const phase of t.answer.v3.roadAhead.slice(0, 3)) {
          if (phase.dateRange) keyDates.push(phase.dateRange);
        }
      } else if (t.answer?.colorTimeline?.length) {
        for (const item of t.answer.colorTimeline.slice(0, 3)) {
          if (item.windowLabel) keyDates.push(item.windowLabel);
        }
      } else if (t.answer?.miniTimingStrip?.windowRange) {
        keyDates.push(t.answer.miniTimingStrip.windowRange);
      }
      return {
        question: t.question.slice(0, 140),
        verdict: verdict.replace(/\s+/g, ' ').trim().slice(0, 180),
        keyDates: Array.from(new Set(keyDates)).slice(0, 3),
        area: t.answer?.lifeArea || t.rulesArea || t.topic || 'general',
        forProfileId: t.forProfileId || 'self',
      };
    });

  const savedContextLines = Object.entries(savedContextAnswers ?? {})
    .filter(([, val]) => typeof val === 'string' && val.trim().length > 0)
    .slice(0, 8)
    .map(([k, val]) => `${k.replace(/_/g, ' ')}: ${val.trim()}`);

  return {lastThreeTurns, savedContextLines};
}

export interface MultiTurnResolutionResult {
  isFollowUp: boolean;
  followUpKind: 'none' | 'temporal_shift' | 'profile_switch' | 'continuation';
  resolvedForProfileId: string;
  switchedMember: FamilyMemberRecord | null;
  effectiveQuestion: string;
  inheritedArea: string | null;
  targetYear: number | null;
  priorQuestionRef: string | null;
}

const TEMPORAL_FOLLOWUP_RE =
  /^\s*(?:is\s+it\s+(?:the\s+)?same|same|what\s+about|how\s+about|and\s+(?:what\s+about\s+)?|aur|kya\s+yahi|kya\s+aisa\s+hi|क्या\s+यही)\b.*\b(next\s+year|agle\s+saal|अगले\s+साल|next\s+month|agle\s+mahine|अगले\s+महीने|202[6-9]|203\d|after\s+that|uske\s+baad|उसके\s+बाद)\b/i;

const PROFILE_SWITCH_PATTERNS: Array<{re: RegExp; relationHints: string[]}> = [
  {
    re: /\b(?:and\s+(?:for|about)\s+|what\s+about\s+|how\s+about\s+|aur\s+)?(?:my\s+|meri\s+|mere\s+)?(wife|spouse|partner|patni|biwi|पत्नी)\b/i,
    relationHints: ['partner', 'spouse', 'wife'],
  },
  {
    re: /\b(?:and\s+(?:for|about)\s+|what\s+about\s+|how\s+about\s+|aur\s+)?(?:my\s+|mere\s+)?(husband|pati|पति)\b/i,
    relationHints: ['partner', 'spouse', 'husband'],
  },
  {
    re: /\b(?:and\s+(?:for|about)\s+|what\s+about\s+|how\s+about\s+|aur\s+)?(?:my\s+|meri\s+)?(mother|mom|mummy|maa|माँ|माता)\b/i,
    relationHints: ['mother', 'parent'],
  },
  {
    re: /\b(?:and\s+(?:for|about)\s+|what\s+about\s+|how\s+about\s+|aur\s+)?(?:my\s+|mere\s+)?(father|dad|papa|पिता)\b/i,
    relationHints: ['father', 'parent'],
  },
  {
    re: /\b(?:and\s+(?:for|about)\s+|what\s+about\s+|how\s+about\s+|aur\s+)?(?:my\s+|mere\s+|meri\s+)?(son|daughter|child|kid|beta|beti|बेटा|बेटी)\b/i,
    relationHints: ['child', 'son', 'daughter'],
  },
  {
    re: /\b(?:and\s+(?:for|about)\s+|what\s+about\s+|how\s+about\s+|aur\s+)?(?:my\s+|mere\s+|meri\s+)?(brother|sister|sibling|bhai|behen)\b/i,
    relationHints: ['sibling', 'brother', 'sister'],
  },
];

/**
 * Resolves multi-turn follow-up queries:
 * - "Is it the same for next year?" -> carries the previous turn's topic & area with shifted year/horizon.
 * - "and for my wife?" / "what about Akanksha?" -> switches to that family member's profile and carries the previous turn's topic.
 */
export function resolveMultiTurnFollowUp(params: {
  question: string;
  currentProfileId: string;
  recentTurns: AskRecord[];
  familyMembers: FamilyMemberRecord[];
  now: Date;
}): MultiTurnResolutionResult {
  const {question, currentProfileId, recentTurns, familyMembers, now} = params;
  const cleaned = question.trim();
  const wordCount = cleaned.split(/\s+/).filter(Boolean).length;
  const priorTurn = recentTurns.find((t) => !t.offTopic && t.answer !== null) ?? null;

  // 1) Check short profile-switch follow-ups ("and for my wife?", "what about Akanksha?")
  const looksLikeProfileSwitchFollowUp =
    wordCount <= 10 &&
    /^\s*(?:and|what\s+about|how\s+about|aur|or|for|same\s+for|और|क्या)\b/i.test(cleaned);

  if (looksLikeProfileSwitchFollowUp && familyMembers.length > 0) {
    // Try direct member name match first
    const lowerQ = cleaned.toLowerCase();
    let matchedMember: FamilyMemberRecord | null =
      familyMembers.find((m) => {
        const first = (m.name || '').trim().split(/\s+/)[0]?.toLowerCase() ?? '';
        return first.length >= 3 && new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(lowerQ);
      }) ?? null;

    if (!matchedMember) {
      for (const pat of PROFILE_SWITCH_PATTERNS) {
        if (pat.re.test(cleaned)) {
          matchedMember =
            familyMembers.find((m) =>
              pat.relationHints.includes(String(m.relation || '').toLowerCase())
            ) ?? null;
          if (matchedMember) break;
        }
      }
    }

    if (matchedMember) {
      const priorQ = priorTurn?.question ?? '';
      const effectiveQuestion = priorQ
        ? `${priorQ} (specifically for ${matchedMember.name}: ${cleaned})`
        : cleaned;
      return {
        isFollowUp: true,
        followUpKind: 'profile_switch',
        resolvedForProfileId: matchedMember.id,
        switchedMember: matchedMember,
        effectiveQuestion,
        inheritedArea:
          priorTurn?.answer?.lifeArea ||
          priorTurn?.rulesArea ||
          priorTurn?.topic ||
          priorTurn?.pillar ||
          (priorTurn as {situation?: string} | undefined)?.situation ||
          null,
        targetYear: null,
        priorQuestionRef: priorQ || null,
      };
    }
  }

  // 2) Check temporal shift follow-ups ("Is it the same for next year?", "What about 2027?", "Agle saal bhi?")
  if (priorTurn && (TEMPORAL_FOLLOWUP_RE.test(cleaned) || (wordCount <= 8 && /\b(next\s+year|agle\s+saal|अगले\s+साल|202[7-9]|203\d)\b/i.test(cleaned)))) {
    const yearMatch = cleaned.match(/\b(202[6-9]|203\d)\b/);
    const targetYear = yearMatch
      ? Number(yearMatch[1])
      : /\b(next\s+year|agle\s+saal|अगले\s+साल)\b/i.test(cleaned)
        ? now.getFullYear() + 1
        : null;
    const effectiveQuestion = `${priorTurn.question} — follow-up for ${targetYear ? `year ${targetYear}` : cleaned}: ${cleaned}`;
    return {
      isFollowUp: true,
      followUpKind: 'temporal_shift',
      resolvedForProfileId: currentProfileId,
      switchedMember: null,
      effectiveQuestion,
      inheritedArea:
        priorTurn.answer?.lifeArea ||
        priorTurn.rulesArea ||
        priorTurn.topic ||
        priorTurn.pillar ||
        (priorTurn as {situation?: string}).situation ||
        null,
      targetYear,
      priorQuestionRef: priorTurn.question,
    };
  }

  // 3) General short continuation ("why?", "what should I do?", "tell me more", "and money?")
  if (
    priorTurn &&
    wordCount <= 6 &&
    /^\s*(?:why|how|when|and\s+|what\s+about|tell\s+me\s+more|is\s+it\s+the\s+same|kyun|kaise|kab|aur)\b/i.test(
      cleaned
    )
  ) {
    return {
      isFollowUp: true,
      followUpKind: 'continuation',
      resolvedForProfileId: currentProfileId,
      switchedMember: null,
      effectiveQuestion: `${priorTurn.question} — follow-up: ${cleaned}`,
      inheritedArea:
        priorTurn.answer?.lifeArea ||
        priorTurn.rulesArea ||
        priorTurn.topic ||
        priorTurn.pillar ||
        (priorTurn as {situation?: string}).situation ||
        null,
      targetYear: null,
      priorQuestionRef: priorTurn.question,
    };
  }

  return {
    isFollowUp: false,
    followUpKind: 'none',
    resolvedForProfileId: currentProfileId,
    switchedMember: null,
    effectiveQuestion: cleaned,
    inheritedArea: null,
    targetYear: null,
    priorQuestionRef: null,
  };
}
