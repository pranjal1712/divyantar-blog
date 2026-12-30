import crypto from 'crypto';
import {DateTime} from 'luxon';
import type {ChartResult} from '../../src/types/chart.ts';
import type {
  ConfidenceLevel,
  PersonalContextRecord,
  PillarKey,
  SeasonWindowStrength,
} from '../../src/types/compass.ts';
import type {LanguageCode} from '../../src/types/divtara.ts';
import {recordLatency} from '../ai/latency.ts';
import {
  computeDailyGuidance,
  getAscendantBoundaryNote,
  isAscendantBoundarySensitive,
} from '../chart/factsLibrary.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {normalizeLanguage} from '../guidance/language.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';
import {formatConsistentWindowBadge, getWindows} from '../timing/getWindows.ts';
import {
  resolveBestDayThisWeekIst,
  resolveFutureSlotForFocus,
  type FutureSlotRecommendation,
} from '../timing/futureIst.ts';
import {getIstDateString} from './ist.ts';
import {
  buildUserAreaContextBundle,
  extractDailyEngineFacts,
  generatePersonalizedDailyCopy,
  normalizeLineForRepeatCheck,
  type DailyClaudeCaller,
  type DailyGeminiCaller,
} from './personalization.ts';
import type {OpenLoopRecord} from '../../src/types/rooms.ts';

export type EveningCheckInFeeling = 'lighter' | 'steady' | 'heavy';

export interface EveningCheckInRecord {
  id: string;
  uid: string;
  dateIst: string;
  feeling: EveningCheckInFeeling;
  note: string;
  createdAt: string;
}

export interface PersistedDailyPayload {
  id: string;
  uid: string;
  dateIst: string;
  dateDisplay: string;
  weekday: string;
  focus: PillarKey;
  language: LanguageCode;
  contextHash: string;
  birthSignature: string;
  window: {
    windowId: string;
    dateRange: string;
    rangeLabel: string;
    startDateIst: string;
    endDateIst: string;
    strength: SeasonWindowStrength;
    confidence: ConfidenceLevel;
    confidenceLabel: string;
    windowLabel: string;
    timeOfDay: string;
    approximate: boolean;
  };
  windowId: string;
  windowStrength: SeasonWindowStrength;
  confidence: ConfidenceLevel;
  windowLabel: string;
  windowDateRange: string;
  bestHour: string;
  bestHourIsToday: boolean;
  bestHourDayLabel: string;
  bestHourStartIst: string;
  bestHourEndIst: string;
  bestDayThisWeek: FutureSlotRecommendation;
  colour: string;
  luckyNumber: number;
  move: string;
  doItem: string;
  avoidItem: string;
  headline: string;
  calmStep: string;
  focusAdvice: string;
  whyLine: string;
  becauseTag: string;
  becauseDetail: string;
  needsContext: boolean;
  coldStartPrompt: string | null;
  coldStartChips: Array<{key: string; label: string}>;
  concreteTokensUsed: string[];
  personalContextSig: string;
  practicalModel: string;
  astroModel: string;
  moonSign: string;
  moonNakshatra: string;
  moonNakshatraAtRender: string;
  ascendantBoundarySensitive: boolean;
  ascendantBoundaryNote: string | null;
  noteTitle: string;
  noteBody: string[];
  note: {
    title: string;
    body: string[];
    action: string;
    reflectionQuestion: string;
    goodHour: string;
    goodHourLabel: string;
  };
  eveningCheckInUsed: boolean;
  eveningCheckInDate: string | null;
  generatedAt: string;
}

const dailyPayloadsMemory = new Map<string, PersistedDailyPayload>();
const eveningCheckInsMemory = new Map<string, EveningCheckInRecord>();

export function invalidateDailyPayloadsForUser(uid: string, focus?: PillarKey): void {
  for (const [key, val] of Array.from(dailyPayloadsMemory.entries())) {
    if (val.uid !== uid) continue;
    if (focus && val.focus !== focus) continue;
    dailyPayloadsMemory.delete(key);
  }
}

async function loadRecent7DayLines(
  uid: string,
  focus: PillarKey,
  currentDateIst: string
): Promise<Set<string>> {
  const seen = new Set<string>();
  const curDt = DateTime.fromISO(currentDateIst, {zone: 'Asia/Kolkata'});
  const minIso = curDt.isValid ? curDt.minus({days: 7}).toISODate() ?? '' : '';

  const collect = (p: PersistedDailyPayload) => {
    if (p.uid !== uid || p.focus !== focus) return;
    if (!p.dateIst || p.dateIst >= currentDateIst) return;
    if (minIso && p.dateIst < minIso) return;
    for (const line of [p.move, p.doItem, p.avoidItem]) {
      if (line && line.trim()) {
        seen.add(normalizeLineForRepeatCheck(line));
      }
    }
  };

  for (const mem of dailyPayloadsMemory.values()) {
    collect(mem);
  }

  try {
    const db = getAdminDb();
    const snap = await db.collection('dailyPayloads').where('uid', '==', uid).get();
    for (const docSnap of snap.docs) {
      collect(docSnap.data() as PersistedDailyPayload);
    }
  } catch {
    // memory mirror covers local/test runs
  }

  return seen;
}

const HI_WEEKDAYS: Record<string, string> = {
  Monday: 'सोमवार',
  Tuesday: 'मंगलवार',
  Wednesday: 'बुधवार',
  Thursday: 'गुरुवार',
  Friday: 'शुक्रवार',
  Saturday: 'शनिवार',
  Sunday: 'रविवार',
};

const HI_MONTHS_SHORT = [
  'जन',
  'फ़र',
  'मार्च',
  'अप्रै',
  'मई',
  'जून',
  'जुला',
  'अग',
  'सित',
  'अक्टू',
  'नव',
  'दिस',
];

/**
 * Formats an IST ISO date (YYYY-MM-DD) as clean human text ("6 Dec 2026" / "6 दिस 2026").
 * NEVER returns raw ISO strings in visible UI.
 */
export function formatHumanDateIst(dateIst: string, language: LanguageCode = 'en'): string {
  const dt = DateTime.fromISO(dateIst, {zone: 'Asia/Kolkata'});
  if (!dt.isValid) return dateIst;
  if (language === 'hi') {
    return `${dt.day} ${HI_MONTHS_SHORT[dt.month - 1] ?? dt.toFormat('MMM')} ${dt.year}`;
  }
  return `${dt.day} ${dt.toFormat('MMM')} ${dt.year}`;
}

export function buildBirthSignatureForDaily(chart: ChartResult | null | undefined): string {
  if (!chart?.input) return 'no_chart';
  const raw = [
    chart.input.birthDate ?? '',
    chart.input.birthTime ?? '',
    chart.input.timeConfidence ?? 'unknown',
    String(chart.input.lat ?? ''),
    String(chart.input.lng ?? ''),
  ].join('|');
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 12);
}

interface FocusTemplateSet {
  colour: Record<LanguageCode, string[]>;
  bestHour: string[];
  doItem: Record<LanguageCode, string[]>;
  avoidItem: Record<LanguageCode, string[]>;
  calmStep: Record<LanguageCode, string[]>;
  focusAdvice: Record<LanguageCode, string[]>;
  noteTitle: Record<LanguageCode, string>;
  goodHourLabel: Record<LanguageCode, string>;
  reflectionQuestion: Record<LanguageCode, string>;
}

/**
 * Strictly distinct, domain-pure daily guidance templates per focus area.
 * Guarantees:
 * - All 5 focuses have DISTINCT colour, bestHour, doItem, avoidItem, calmStep, and focusAdvice.
 * - Health (swasthya) NEVER mentions partner, spouse, or relationship scripts.
 */
const FOCUS_TEMPLATES: Record<PillarKey, FocusTemplateSet> = {
  dharma: {
    colour: {
      en: ['Indigo or slate blue', 'Deep cobalt or ivory', 'Warm steel blue'],
      hinglish: ['Indigo ya slate blue', 'Deep cobalt ya ivory', 'Warm steel blue'],
      hi: ['नीला या स्लेट ब्लू', 'गहरा कोबाल्ट या आइवरी', 'हल्का स्टील ब्लू'],
    },
    bestHour: ['09:30–11:00 AM', '10:00–11:30 AM', '03:00–04:30 PM'],
    doItem: {
      en: [
        'Finish one visible work task.',
        'Send one concise work update.',
        'List your top two priorities.',
      ],
      hinglish: [
        'Ek mukhya work task poora karein.',
        'Ek short, clear update bhejein.',
        'Top do priorities likh lein.',
      ],
      hi: [
        'एक मुख्य कार्य पूरा करें।',
        'एक संक्षिप्त कार्य अपडेट भेजें।',
        'दो मुख्य प्राथमिकताएँ लिख लें।',
      ],
    },
    avoidItem: {
      en: [
        'Juggling three unfinished tasks.',
        'Rushed yes to new deadlines.',
        'Sending irritated workplace replies.',
      ],
      hinglish: [
        'Teen adhure kaam saath karna.',
        'Bina soche nayi deadline lena.',
        'Jaldi mein work reply bhejna.',
      ],
      hi: [
        'अधूरे कामों में ध्यान बाँटना।',
        'बिना सोचे नई समय-सीमा लेना।',
        'जल्दबाज़ी में कार्य संदेश भेजना।',
      ],
    },
    calmStep: {
      en: [
        'Block 45 quiet minutes to close one high-value work task cleanly.',
        'Clarify one career question in writing before your next work call.',
        'Review one pending work thread and decide the next concrete milestone.',
      ],
      hinglish: [
        '45 shaant minutes block karein aur ek zaroori kaam poora karein.',
        'Agle work call se pehle apna ek mukhya sawal likh kar taiyar karein.',
        'Ek pending work thread review karein aur agla chhota milestone tay karein.',
      ],
      hi: [
        '45 शांत मिनट निकालकर अपने काम का एक ज़रूरी चरण पूरा करें।',
        'अगली बैठक से पहले अपने करियर से जुड़ा एक मुख्य प्रश्न लिख लें।',
        'एक लंबित कार्य की समीक्षा कर उसका अगला स्पष्ट कदम तय करें।',
      ],
    },
    focusAdvice: {
      en: [
        'Steady execution on one clear work milestone builds quiet momentum this week.',
        'Lead with clarity and written follow-ups rather than rushing big career announcements.',
        'Keep your work week focused on visible proof over noisy multitasking.',
      ],
      hinglish: [
        'Ek clear work milestone par steady execution is hafte momentum banata hai.',
        'Bade career announcements ki jagah written clarity aur calm follow-up par dhyan dein.',
        'Multitasking ke bajay ek dikhne wale result par focus rakhein.',
      ],
      hi: [
        'एक स्पष्ट कार्य लक्ष्य पर स्थिर प्रगति इस सप्ताह मज़बूत गति देगी।',
        'बड़ी घोषणाओं के बजाय स्पष्ट संवाद और लिखित तैयारी को प्राथमिकता दें।',
        'कई कामों में उलझने के बजाय एक ठोस परिणाम पूरा करें।',
      ],
    },
    noteTitle: {
      en: 'Steady focus moves your work forward',
      hinglish: 'Steady focus se aapka kaam aage badhega',
      hi: 'स्थिर एकाग्रता आपके काम को आगे बढ़ाएगी',
    },
    goodHourLabel: {
      en: 'clear-headed for focused work',
      hinglish: 'focused kaam ke liye best samay',
      hi: 'एकाग्र कार्य के लिए अनुकूल समय',
    },
    reflectionQuestion: {
      en: 'Which one work task, once finished today, would make tomorrow noticeably lighter?',
      hinglish: 'Kaunsa ek kaam aaj khatam karne se kal halka lagega?',
      hi: 'आज कौन-सा एक कार्य पूरा करने से कल का दिन हल्का लगेगा?',
    },
  },
  artha: {
    colour: {
      en: ['Warm ochre or mustard', 'Soft gold or sand', 'Muted olive or cream'],
      hinglish: ['Warm ochre ya mustard', 'Soft gold ya sand', 'Muted olive ya cream'],
      hi: ['हल्का गेरुआ या सरसों', 'सुनहरा या रेत रंग', 'हल्का ऑलिव या क्रीम'],
    },
    bestHour: ['11:00 AM–12:30 PM', '10:30 AM–12:00 PM', '02:00–03:30 PM'],
    doItem: {
      en: [
        'Review one bill or savings.',
        'Write your monthly cash buffer.',
        'Check one budget line first.',
      ],
      hinglish: [
        'Ek bill ya savings check karein.',
        'Monthly cash buffer likh lein.',
        'Kharch se pehle budget dekhein.',
      ],
      hi: [
        'एक बिल या बचत जाँचें।',
        'मासिक नकदी बफ़र लिख लें।',
        'खर्च से पहले बजट देखें।',
      ],
    },
    avoidItem: {
      en: [
        'Impulse buys or group tips.',
        'Signing without reading fine print.',
        'Money calls made under stress.',
      ],
      hinglish: [
        'Impulse kharidari ya unverified tips.',
        'Shartein padhe bina sign karna.',
        'Stress mein bada paisa faisla.',
      ],
      hi: [
        'आवेग में खरीदारी या अपुष्ट टिप्स।',
        'शर्तें पढ़े बिना सहमति देना।',
        'तनाव में बड़ा धन निर्णय।',
      ],
    },
    calmStep: {
      en: [
        'Spend 10 quiet minutes checking your cash flow and set one clear spending limit.',
        'List every fixed monthly obligation on one page so your numbers feel grounded.',
        'Pause any non-urgent purchase for 48 hours and verify your monthly cushion.',
      ],
      hinglish: [
        '10 minute shaanti se apna cash flow dekhein aur ek clear spending limit set karein.',
        'Saare fixed monthly kharche ek page par likhein taaki numbers clear rahein.',
        'Kisi bhi non-urgent kharidari ko 48 ghante rokein aur savings cushion check karein.',
      ],
      hi: [
        '10 मिनट शांत मन से अपनी आय-व्यय देखें और एक स्पष्ट खर्च सीमा तय करें।',
        'अपने सभी निश्चित मासिक खर्च एक कागज़ पर लिखें ताकि स्पष्टता रहे।',
        'किसी भी अनावश्यक खरीद को 48 घंटे टालें और अपनी बचत की स्थिति देखें।',
      ],
    },
    focusAdvice: {
      en: [
        'Grounded numbers and measured pacing protect your savings better than bold bets this week.',
        'Audit cash flow first and hold big commitments until every term is crystal clear.',
        'Small, disciplined money habits today quietly strengthen your 90-day stability.',
      ],
      hinglish: [
        'Grounded numbers aur steady pacing is hafte aapki savings ko behtar protect karenge.',
        'Pehle cash flow check karein aur bade commitments tabhi karein jab shartein clear hon.',
        'Aaj ki chhoti financial discipline agle 90 din ki stability majboot karegi.',
      ],
      hi: [
        'स्पष्ट हिसाब और संतुलित गति इस सप्ताह आपकी बचत की बेहतर रक्षा करेगी।',
        'बड़े आर्थिक निर्णय से पहले अपनी नकदी और शर्तों को पूरी तरह समझ लें।',
        'आज का छोटा आर्थिक अनुशासन अगले 90 दिनों की स्थिरता को मज़बूत करेगा।',
      ],
    },
    noteTitle: {
      en: 'Calm numbers bring steadier choices',
      hinglish: 'Saaf numbers se behtar financial decisions aate hain',
      hi: 'स्पष्ट हिसाब से शांत आर्थिक निर्णय मिलते हैं',
    },
    goodHourLabel: {
      en: 'clear-headed for numbers and planning',
      hinglish: 'numbers aur planning ke liye saaf samay',
      hi: 'हिसाब और योजना के लिए अनुकूल समय',
    },
    reflectionQuestion: {
      en: 'What is one financial detail that would give you immediate relief once written down?',
      hinglish: 'Kaunsi ek money detail likh lene se aapko turant rahat milegi?',
      hi: 'कौन-सा एक आर्थिक विवरण स्पष्ट लिख लेने से मन हल्का होगा?',
    },
  },
  kama: {
    colour: {
      en: ['Soft rose or warm blush', 'Terracotta or warm pearl', 'Muted peach or ivory'],
      hinglish: ['Soft rose ya warm blush', 'Terracotta ya warm pearl', 'Muted peach ya ivory'],
      hi: ['हल्का गुलाबी या ब्लश', 'टेराकोटा या मोती रंग', 'हल्का पीच या आइवरी'],
    },
    bestHour: ['06:00–07:30 PM', '05:30–07:00 PM', '07:00–08:15 PM'],
    doItem: {
      en: [
        'Share one warm, kind note.',
        'Listen fully before giving advice.',
        'Keep unhurried evening family time.',
      ],
      hinglish: [
        'Ek pyaari, appreciative baat kahein.',
        'Advice se pehle poora sunein.',
        'Shaam ka waqt apnon ko dein.',
      ],
      hi: [
        'एक स्नेहपूर्ण बात कहें।',
        'सलाह से पहले धैर्य से सुनें।',
        'शाम का समय अपनों को दें।',
      ],
    },
    avoidItem: {
      en: [
        'Late-night arguments over old issues.',
        'Expecting unspoken needs to land.',
        'Bringing work stress into home.',
      ],
      hinglish: [
        'Der raat purani behas chhedna.',
        'Bina bataye umeed lagana.',
        'Kaam ka stress ghar laana.',
      ],
      hi: [
        'देर रात पुराने विवाद उठाना।',
        'बिना बताए अपेक्षा रखना।',
        'काम का तनाव घर लाना।',
      ],
    },
    calmStep: {
      en: [
        'Have one short, honest, phone-free conversation with someone you care about tonight.',
        'Name one clear boundary kindly so closeness feels lighter for both sides.',
        'Check in warmly with a family member or partner and ask how their week feels.',
      ],
      hinglish: [
        'Aaj raat phone door rakhkar kisi kareebi se ek chhoti, imaandar baat karein.',
        'Ek clear boundary pyaar se batayein taaki rishte mein halkaapan rahe.',
        'Family ya partner ka haal-chaal poochhein aur dhyan se sunein.',
      ],
      hi: [
        'आज शाम फ़ोन अलग रखकर किसी प्रियजन से एक शांत और सच्ची बातचीत करें।',
        'एक स्पष्ट सीमा विनम्रता से रखें ताकि संबंधों में सहजता बनी रहे।',
        'परिवार के किसी सदस्य या साथी से स्नेहपूर्वक उनका हाल पूछें।',
      ],
    },
    focusAdvice: {
      en: [
        'Warm listening and gentle honesty soften tension far faster than proving a point.',
        'Keep relationship conversations unhurried and focused on one shared need at a time.',
        'Small consistent kindness at home builds steadier trust this week.',
      ],
      hinglish: [
        'Pyaar se sunna aur shaant imaandari kisi bhi behas se zyada jaldi rishte halka karti hai.',
        'Rishton ki baat bina jaldi ke karein aur ek waqt par ek hi mudda rakhein.',
        'Ghar par chhoti si warmth is hafte bharosa badhayegi.',
      ],
      hi: [
        'सहानुभूति से सुनना और सहज ईमानदारी किसी भी बहस से अधिक जल्दी तनाव कम करती है।',
        'रिश्तों की बातचीत बिना जल्दबाज़ी के करें और एक समय पर एक ही विषय रखें।',
        'घर में छोटा-सा अपनापन इस सप्ताह विश्वास को गहरा करेगा।',
      ],
    },
    noteTitle: {
      en: 'Warmth lands best when unhurried',
      hinglish: 'Shaanti se kahi gayi baat dil tak pahunchti hai',
      hi: 'सहज और शांत संवाद रिश्तों को गहरा करता है',
    },
    goodHourLabel: {
      en: 'warm and receptive for close conversations',
      hinglish: 'apnon se shaant baat ke liye achha samay',
      hi: 'अपनों से सहज बातचीत के लिए अनुकूल समय',
    },
    reflectionQuestion: {
      en: 'Who in your life would feel warmer from one honest two-minute check-in today?',
      hinglish: 'Aaj kiske saath 2 minute ki sacchi baat se rishte mein garmahat aayegi?',
      hi: 'आज किस प्रियजन से दो मिनट की सच्ची बातचीत रिश्तों में सुकून लाएगी?',
    },
  },
  moksha: {
    colour: {
      en: ['Soft sage or mist grey', 'Pale lavender or linen', 'Quiet silver-blue'],
      hinglish: ['Soft sage ya mist grey', 'Pale lavender ya linen', 'Quiet silver-blue'],
      hi: ['हल्का सेज या मिस्ट ग्रे', 'हल्का लैवेंडर या लिनन', 'शांत सिल्वर-ब्लू'],
    },
    bestHour: ['07:30–08:45 AM', '06:45–08:00 AM', '08:00–09:00 PM'],
    doItem: {
      en: [
        'Take 15 screen-free quiet minutes.',
        'Write facts separate from worry.',
        'Keep one silent, alert-free break.',
      ],
      hinglish: [
        '15 screen-free shaant minutes lein.',
        'Chinta mein facts alag likhein.',
        'Thoda shaant waqt khud ko dein.',
      ],
      hi: [
        '15 मिनट स्क्रीन से दूर रहें।',
        'तथ्यों को चिंता से अलग लिखें।',
        'कुछ शांत समय स्वयं को दें।',
      ],
    },
    avoidItem: {
      en: [
        'Late-night scrolling or overthinking.',
        'Solving every future worry tonight.',
        'Comparing your pace with others.',
      ],
      hinglish: [
        'Der raat scrolling ya overthinking.',
        'Aaj hi har sawal suljhana.',
        'Dusron ke pace se tulna.',
      ],
      hi: [
        'देर रात स्क्रॉल या ज़्यादा सोचना।',
        'आज ही हर प्रश्न सुलझाना।',
        'अपनी गति की तुलना करना।',
      ],
    },
    calmStep: {
      en: [
        'Take ten slow breaths, pick one small task to release today, and stop after that.',
        'Write three lines in a notebook naming what is in your hands today and what can wait.',
        'Step outside for ten quiet minutes without headphones so your mind can reset.',
      ],
      hinglish: [
        'Das gehri saansein lein, aaj ek chhoti chinta chhodein aur khud par narmi rakhein.',
        'Notebook mein teen lines likhein ki aaj kya aapke haath mein hai aur kya kal tak ruk sakta hai.',
        'Headphones ke bina 10 minute bahar tehel kar mann halka karein.',
      ],
      hi: [
        'दस गहरी साँसें लें और आज एक अनावश्यक चिंता को जानबूझकर छोड़ दें।',
        'तीन पंक्तियों में लिखें कि आज क्या आपके हाथ में है और क्या कल तक रुक सकता है।',
        'बिना फ़ोन या हेडफ़ोन के 10 मिनट बाहर टहलकर मन को विश्राम दें।',
      ],
    },
    focusAdvice: {
      en: [
        'Mental clarity returns when you shrink the day to one honest priority and release the rest.',
        'Let this week be slower on the inside — quiet reflection beats forced answers right now.',
        'Protect your stillness first; clearer choices follow a rested mind.',
      ],
      hinglish: [
        'Jab aap din ko ek hi asli priority tak seemit karte hain tab clarity khud laut aati hai.',
        'Is hafte andar se thoda dheema chalen — zabardasti ke jawab se behtar shaant chintan hai.',
        'Pehle apna sukoon bachayein; shaant mann se saaf faisle aate hain.',
      ],
      hi: [
        'जब आप दिन को एक स्पष्ट प्राथमिकता तक सीमित रखते हैं, तो मानसिक स्पष्टता लौट आती है।',
        'इस सप्ताह भीतर से सहज गति रखें — शांत चिंतन ज़बरदस्ती के उत्तरों से बेहतर है।',
        'पहले अपनी शांति की रक्षा करें; शांत मन से स्पष्ट निर्णय स्वतः आते हैं।',
      ],
    },
    noteTitle: {
      en: 'Quiet space brings back your clarity',
      hinglish: 'Thoda shaant waqt aapki clarity wapas laata hai',
      hi: 'थोड़ा शांत समय आपकी स्पष्टता लौटाता है',
    },
    goodHourLabel: {
      en: 'still and grounding for reflection',
      hinglish: 'shaant soch aur grounding ke liye best samay',
      hi: 'शांत चिंतन और सुकून के लिए अनुकूल समय',
    },
    reflectionQuestion: {
      en: 'What is one expectation you can gently put down before sleeping tonight?',
      hinglish: 'Kaunsi ek ummeed ya bojh aap aaj raat sone se pehle neeche rakh sakte hain?',
      hi: 'आज रात सोने से पहले आप कौन-सा एक मानसिक बोझ हल्के से उतार सकते हैं?',
    },
  },
  swasthya: {
    colour: {
      en: ['Fresh leaf green or cream', 'Warm eucalyptus or sand', 'Soft moss or warm white'],
      hinglish: ['Fresh leaf green ya cream', 'Warm eucalyptus ya sand', 'Soft moss ya warm white'],
      hi: ['ताज़ा हरा या क्रीम', 'हल्का यूकेलिप्टस या रेत रंग', 'मुलायम काई हरा या सफेद'],
    },
    bestHour: ['07:00–08:15 AM', '06:30–07:45 AM', '05:00–06:15 PM'],
    doItem: {
      en: [
        'Hydrate early and walk outside.',
        'Dim screens 30m before sleep.',
        'Take one unhurried afternoon stretch.',
      ],
      hinglish: [
        'Paani piyein aur 15m walk karein.',
        'Sone se 30m pehle screen band.',
        'Dopahar mein halka stretch karein.',
      ],
      hi: [
        'पानी पिएँ और 15 मिनट टहलें।',
        'सोने से पहले स्क्रीन बंद करें।',
        'दोपहर में हल्का स्ट्रेच करें।',
      ],
    },
    avoidItem: {
      en: [
        'Skipping meals or late caffeine.',
        'Ignoring clear physical fatigue.',
        'Staying up past midnight.',
      ],
      hinglish: [
        'Khana chhodna ya late caffeine.',
        'Thakan ko nazarandaz karna.',
        'Aadhi raat tak jaagte rehna.',
      ],
      hi: [
        'भोजन छोड़ना या देर कैफ़ीन।',
        'शारीरिक थकान को अनदेखा करना।',
        'देर रात तक जागते रहना।',
      ],
    },
    calmStep: {
      en: [
        'Set a firm lights-out time tonight and take a gentle 15-minute walk in fresh air.',
        'Eat a simple warm meal on schedule today and pause for five minutes of slow breathing.',
        'Hydrate steadily through the afternoon and protect 7+ hours of uninterrupted sleep.',
      ],
      hinglish: [
        'Aaj raat sone ka fixed time rakhein aur 15 minute taazi hawa mein walk karein.',
        'Samay par saada garam khana khayein aur 5 minute aaram se gehri saans lein.',
        'Dopahar mein paani pite rahein aur raat ko 7+ ghante ki poori neend lein.',
      ],
      hi: [
        'आज रात सोने का निश्चित समय तय करें और 15 मिनट खुली हवा में टहलें।',
        'समय पर सादा पौष्टिक भोजन लें और 5 मिनट धीमी गहरी साँस का अभ्यास करें।',
        'दोपहर में पर्याप्त पानी पिएँ और रात में 7 घंटे से अधिक की शांत नींद लें।',
      ],
    },
    focusAdvice: {
      en: [
        'Steady sleep, timely meals, and lighter pacing restore your energy faster than pushing harder.',
        'Listen to physical fatigue early this week — recovery is the foundation for every other goal.',
        'Keep your daily body rhythm simple: hydration, daylight movement, and an earlier bedtime.',
      ],
      hinglish: [
        'Achhi neend, samay par khana aur halka pace zor lagane se zyada jaldi energy lautata hai.',
        'Is hafte thakan ka sanket jaldi sunein — recovery har doosre goal ki neev hai.',
        'Body rhythm simple rakhein: paani, dhoop mein walk aur jaldi sona.',
      ],
      hi: [
        'नियमित नींद, समय पर भोजन और संतुलित गति आपकी ऊर्जा को सबसे तेज़ी से लौटाती है।',
        'इस सप्ताह शारीरिक थकान के संकेतों को समय पर सुनें — विश्राम हर लक्ष्य की नींव है।',
        'अपनी दैनिक लय सरल रखें: पर्याप्त पानी, धूप में टहलना और समय पर सोना।',
      ],
    },
    noteTitle: {
      en: 'Rest and rhythm rebuild your energy',
      hinglish: 'Aaram aur sahi routine se aapki energy wapas aati hai',
      hi: 'विश्राम और नियमित दिनचर्या आपकी ऊर्जा लौटाती है',
    },
    goodHourLabel: {
      en: 'gentle for movement and daily rhythm',
      hinglish: 'walk, stretch aur daily routine ke liye achha samay',
      hi: 'टहलने और दैनिक स्वास्थ्य लय के लिए अनुकूल समय',
    },
    reflectionQuestion: {
      en: 'What is one simple body-care habit (sleep, water, or a short walk) that will help you most today?',
      hinglish: 'Neend, paani ya chhoti walk — aaj aapke shareer ko sabse zyada kiski zaroorat hai?',
      hi: 'नींद, पानी या थोड़ी सैर — आज आपके शरीर को सबसे अधिक किसकी आवश्यकता है?',
    },
  },
};

function computeDeterministicIndex(seed: string, mod: number): number {
  const hash = crypto.createHash('sha256').update(seed).digest();
  return hash[0] % Math.max(1, mod);
}

export async function getTodayEveningCheckIn(
  uid: string,
  dateIst: string = getIstDateString()
): Promise<EveningCheckInRecord | null> {
  const docId = `${uid}_${dateIst}`;
  const mem = eveningCheckInsMemory.get(docId);
  if (mem) return mem;
  try {
    const db = getAdminDb();
    const snap = await db.collection('eveningCheckIns').doc(docId).get();
    if (snap.exists) {
      const rec = snap.data() as EveningCheckInRecord;
      eveningCheckInsMemory.set(docId, rec);
      return rec;
    }
  } catch {
    // memory mirror fallback
  }
  return null;
}

export async function getYesterdayEveningCheckIn(
  uid: string,
  todayIst: string
): Promise<EveningCheckInRecord | null> {
  const dt = DateTime.fromISO(todayIst, {zone: 'Asia/Kolkata'});
  if (!dt.isValid) return null;
  const yesterdayIst = dt.minus({days: 1}).toISODate();
  if (!yesterdayIst) return null;
  return getTodayEveningCheckIn(uid, yesterdayIst);
}

export async function saveEveningCheckIn(params: {
  uid: string;
  feeling: EveningCheckInFeeling;
  note?: string;
  now?: Date;
}): Promise<{record: EveningCheckInRecord; persistedToFirestore: boolean}> {
  const now = params.now ?? new Date();
  const dateIst = getIstDateString(now);
  const docId = `${params.uid}_${dateIst}`;
  const record: EveningCheckInRecord = {
    id: docId,
    uid: params.uid,
    dateIst,
    feeling: params.feeling,
    note: (params.note ?? '').trim().replace(/\s+/g, ' ').slice(0, 200),
    createdAt: now.toISOString(),
  };

  eveningCheckInsMemory.set(docId, record);
  invalidateDailyPayloadsForUser(params.uid);
  let persisted = false;
  try {
    const db = getAdminDb();
    await db.collection('eveningCheckIns').doc(docId).set(record, {merge: false});
    recordFirestoreWriteSuccess();
    persisted = true;
  } catch (err) {
    handleFirestoreWriteError('eveningCheckIns.set', err);
  }

  // Invalidate any cached payloads for tomorrow so tomorrow's note picks up tonight's check-in
  const tomorrowIst = DateTime.fromISO(dateIst, {zone: 'Asia/Kolkata'}).plus({days: 1}).toISODate();
  if (tomorrowIst) {
    for (const key of Array.from(dailyPayloadsMemory.keys())) {
      if (key.startsWith(`${params.uid}_${tomorrowIst}_`)) {
        dailyPayloadsMemory.delete(key);
      }
    }
  }

  return {record, persistedToFirestore: persisted};
}

function buildEveningCarryoverLine(
  prev: EveningCheckInRecord | null,
  language: LanguageCode
): string | null {
  if (!prev) return null;
  if (prev.feeling === 'heavy') {
    if (language === 'hi') {
      return 'कल शाम का दिन भारी रहा — आज गति हल्की रखें और एक छोटा, आसान कदम ही चुनें।';
    }
    if (language === 'hinglish') {
      return 'Kal shaam din bhaari laga tha — aaj pace halka rakhein aur sirf ek chhota step chunein.';
    }
    return 'Yesterday felt heavy — keep today lighter and focus on just one gentle step.';
  }
  if (prev.feeling === 'lighter') {
    if (language === 'hi') {
      return 'कल शाम आपका मन हल्का रहा — आज उसी शांत लय को बनाए रखें।';
    }
    if (language === 'hinglish') {
      return 'Kal shaam aapka mann halka tha — aaj usi shaant rhythm ko aage badhayein.';
    }
    return 'Yesterday ended on a lighter note — carry that calm rhythm into one clear priority today.';
  }
  if (language === 'hi') {
    return 'कल का दिन स्थिर रहा — आज एक शांत, स्पष्ट कदम से आगे बढ़ें।';
  }
  if (language === 'hinglish') {
    return 'Kal ka din steady raha — aaj ek shaant aur clear step ke saath aage badhein.';
  }
  return 'Yesterday felt steady — build quietly on that pace with one focused move today.';
}

/**
 * Generates or loads the ONE persisted daily payload for (uid, focus, dateIst, language).
 *
 * Guarantees:
 * - Persisted in Firestore (`dailyPayloads/{uid}_{dateIst}_{focus}_{lang}`) + memory mirror.
 * - NEVER regenerates on page reload; invalidates ONLY if contextHash, birthSignature, or yesterday's evening check-in changed.
 * - Live Moon nakshatra (`moonNakshatraAtRender`) is computed for the exact current IST timestamp on every read.
 * - All 5 focuses have distinct colour, bestHour, doItem, avoidItem, calmStep, and focusAdvice.
 */
export async function getOrCreateDailyPayload(params: {
  uid: string;
  focus: PillarKey;
  chart: ChartResult | null;
  personalContext?: PersonalContextRecord | null;
  language?: LanguageCode;
  now?: Date;
  forceRegenerate?: boolean;
  openLoopsOverride?: OpenLoopRecord[];
  claudeCallerOverride?: DailyClaudeCaller;
  geminiCallerOverride?: DailyGeminiCaller;
}): Promise<PersistedDailyPayload> {
  const startedAt = Date.now();
  const now = params.now ?? new Date();
  const dateIst = getIstDateString(now);
  const lang = normalizeLanguage(params.language ?? params.personalContext?.preferredLanguage ?? 'en');
  const contextHash = params.personalContext?.contextHash ?? 'default';
  const birthSignature = buildBirthSignatureForDaily(params.chart);
  const docId = `${params.uid}_${dateIst}_${params.focus}_${lang}`;

  // Compute live daily Moon nakshatra + strictly FUTURE IST hour slot & best day this week at render time `now`
  const liveDailyFact = computeDailyGuidance(params.chart, dateIst, now);
  const ascBoundarySensitive = isAscendantBoundarySensitive(params.chart);
  const ascBoundaryNote = getAscendantBoundaryNote(params.chart, lang);
  const tpl = FOCUS_TEMPLATES[params.focus] ?? FOCUS_TEMPLATES.dharma;
  const seed = `${params.uid}:${dateIst}:${params.focus}:${birthSignature}`;
  const slotIdx = computeDeterministicIndex(seed, 3);
  const futureSlot = resolveFutureSlotForFocus({
    focus: params.focus,
    candidateHours: tpl.bestHour,
    preferredIndex: slotIdx,
    seed: `${params.uid}:${birthSignature}`,
    chart: params.chart,
    language: lang,
    now,
  });
  const bestDayThisWeek = resolveBestDayThisWeekIst({
    focus: params.focus,
    chart: params.chart,
    seed: `${params.uid}:${birthSignature}`,
    language: lang,
    now,
  });

  // 0) Fast O(1) memory reuse for already-personalized payloads when contextHash & birthSignature match
  // (Loop mutations & evening check-ins explicitly call invalidateDailyPayloadsForUser;
  // cold-start payloads always fall through to check for new loops/asks/moments.)
  const fastMemHit = dailyPayloadsMemory.get(docId);
  if (
    fastMemHit &&
    !fastMemHit.needsContext &&
    !params.forceRegenerate &&
    !params.claudeCallerOverride &&
    !params.geminiCallerOverride &&
    !params.openLoopsOverride &&
    fastMemHit.contextHash === contextHash &&
    fastMemHit.birthSignature === birthSignature &&
    typeof fastMemHit.becauseTag === 'string' &&
    fastMemHit.becauseTag.length > 0
  ) {
    return {
      ...fastMemHit,
      bestHour: futureSlot.displaySlot,
      bestHourIsToday: futureSlot.isToday,
      bestHourDayLabel: futureSlot.weekday,
      bestHourStartIst: futureSlot.startIstIso,
      bestHourEndIst: futureSlot.endIstIso,
      bestDayThisWeek,
      note: {
        ...fastMemHit.note,
        goodHour: futureSlot.displaySlot,
      },
      moonSign: liveDailyFact.moonSign,
      moonNakshatraAtRender: liveDailyFact.moonNakshatra,
      ascendantBoundarySensitive: ascBoundarySensitive,
      ascendantBoundaryNote: ascBoundaryNote,
    };
  }

  // Load user's concrete context inputs in parallel (avoiding top-level circular imports)
  const [roomsMod, askMod, momentsMod, yesterdayCheckIn] = await Promise.all([
    import('../rooms/service.ts'),
    import('../ask/service.ts'),
    import('../moments/service.ts'),
    getYesterdayEveningCheckIn(params.uid, dateIst),
  ]);
  const [openLoops, recentAsks, recentMoments, recentMoves] = await Promise.all([
    params.openLoopsOverride
      ? Promise.resolve(params.openLoopsOverride)
      : roomsMod.listUserOpenLoops(params.uid).catch(() => []),
    askMod.listUserAsks(params.uid).catch(() => []),
    momentsMod.listRecentMoments(params.uid, 5).catch(() => []),
    roomsMod.listUserDailyMoves(params.uid).catch(() => []),
  ]);

  const userAreaCtx = buildUserAreaContextBundle({
    focus: params.focus,
    language: lang,
    personalContext: params.personalContext ?? null,
    openLoops,
    recentAsks,
    recentMoments,
    recentMoves,
  });
  const personalContextSig = userAreaCtx.contextFingerprint;
  const expectedEveningDate = yesterdayCheckIn?.dateIst ?? null;

  const canReuseStored = (stored: PersistedDailyPayload | undefined): stored is PersistedDailyPayload =>
    Boolean(
      stored &&
        !params.forceRegenerate &&
        !params.claudeCallerOverride &&
        !params.geminiCallerOverride &&
        stored.contextHash === contextHash &&
        stored.birthSignature === birthSignature &&
        (stored.eveningCheckInDate ?? null) === expectedEveningDate &&
        stored.personalContextSig === personalContextSig &&
        typeof stored.becauseTag === 'string' &&
        stored.becauseTag.length > 0
    );

  // 1) Check memory mirror (for cold-start payloads whose context didn't change)
  const memHit = dailyPayloadsMemory.get(docId);
  if (canReuseStored(memHit)) {
    const refreshed: PersistedDailyPayload = {
      ...memHit,
      bestHour: futureSlot.displaySlot,
      bestHourIsToday: futureSlot.isToday,
      bestHourDayLabel: futureSlot.weekday,
      bestHourStartIst: futureSlot.startIstIso,
      bestHourEndIst: futureSlot.endIstIso,
      bestDayThisWeek,
      note: {
        ...memHit.note,
        goodHour: futureSlot.displaySlot,
      },
      moonSign: liveDailyFact.moonSign,
      moonNakshatraAtRender: liveDailyFact.moonNakshatra,
      ascendantBoundarySensitive: ascBoundarySensitive,
      ascendantBoundaryNote: ascBoundaryNote,
    };
    return refreshed;
  }

  // 2) Check Firestore persistence
  if (!params.forceRegenerate && !params.claudeCallerOverride && !params.geminiCallerOverride) {
    try {
      const db = getAdminDb();
      const snap = await db.collection('dailyPayloads').doc(docId).get();
      if (snap.exists) {
        const stored = snap.data() as PersistedDailyPayload;
        if (canReuseStored(stored)) {
          const refreshed: PersistedDailyPayload = {
            ...stored,
            bestHour: futureSlot.displaySlot,
            bestHourIsToday: futureSlot.isToday,
            bestHourDayLabel: futureSlot.weekday,
            bestHourStartIst: futureSlot.startIstIso,
            bestHourEndIst: futureSlot.endIstIso,
            bestDayThisWeek,
            note: {
              ...stored.note,
              goodHour: futureSlot.displaySlot,
            },
            moonSign: liveDailyFact.moonSign,
            moonNakshatraAtRender: liveDailyFact.moonNakshatra,
            ascendantBoundarySensitive: ascBoundarySensitive,
            ascendantBoundaryNote: ascBoundaryNote,
          };
          dailyPayloadsMemory.set(docId, refreshed);
          return refreshed;
        }
      }
    } catch {
      // continue to build
    }
  }

  // 3) Generate once from unified timing engine + full user context + Generic Guard (up to 2 retries)
  const unifiedWindows = getWindows({
    uid: params.uid,
    area: params.focus,
    dateRange: {start: now, days: 30},
    chart: params.chart,
    personalContext: params.personalContext ?? null,
    language: lang,
    now,
  });
  const primaryWin = unifiedWindows[0];

  const engineFacts = extractDailyEngineFacts({
    chart: params.chart,
    dateIst,
    now,
    areaWindowRange: primaryWin.dateRange,
    areaWindowStrength: primaryWin.strength,
  });
  const recent7DayLines = await loadRecent7DayLines(params.uid, params.focus, dateIst);
  const dayOrdinal = Math.floor(
    DateTime.fromISO(dateIst, {zone: 'Asia/Kolkata'}).toMillis() / 86_400_000
  );
  const dateSeedOffset = computeDeterministicIndex(
    `${params.uid}:${params.focus}:${dayOrdinal}`,
    8
  );

  const personalized = await generatePersonalizedDailyCopy({
    userContext: userAreaCtx,
    engineFacts,
    recent7DayLines,
    dateSeedOffset,
    claudeCallerOverride: params.claudeCallerOverride,
    geminiCallerOverride: params.geminiCallerOverride,
  });

  const dateDisplay = formatHumanDateIst(dateIst, lang);
  const weekdayDisplay =
    lang === 'hi' ? (HI_WEEKDAYS[liveDailyFact.weekday] ?? liveDailyFact.weekday) : liveDailyFact.weekday;

  const colour = tpl.colour[lang][slotIdx % tpl.colour[lang].length];
  const bestHour = futureSlot.displaySlot;
  const move = personalized.move;
  const doItem = personalized.doItem;
  const avoidItem = personalized.avoidItem;
  const headline = personalized.headline;
  const calmStep = personalized.calmStep;
  const focusAdvice = personalized.needsContext
    ? personalized.coldStartPrompt ?? ''
    : personalized.headline || personalized.calmStep;

  const windowLabel = formatConsistentWindowBadge(primaryWin.strength, primaryWin.confidence, lang);

  // Concise plain-language summary line backed by verified engine facts; full chart detail lives in becauseDetail
  const whyLine =
    lang === 'hi'
      ? `${weekdayDisplay} · ${personalized.becauseTag} (${liveDailyFact.moonNakshatra})।`
      : `${weekdayDisplay} · ${personalized.becauseTag} (${liveDailyFact.moonNakshatra}).`;

  const eveningCarryover = buildEveningCarryoverLine(yesterdayCheckIn, lang);
  const noteBody: string[] = [
    ...(eveningCarryover ? [eveningCarryover] : []),
    ...(focusAdvice ? [focusAdvice] : []),
    lang === 'hi'
      ? `आज का समय संकेत (${primaryWin.dateRange}): ${windowLabel}।`
      : lang === 'hinglish'
        ? `Aaj ka timing window (${primaryWin.dateRange}): ${windowLabel}.`
        : `Your current timing window (${primaryWin.dateRange}): ${windowLabel}.`,
  ];

  const effectiveNoteTitle = headline || personalized.coldStartPrompt || tpl.noteTitle[lang];

  const payload: PersistedDailyPayload = {
    id: docId,
    uid: params.uid,
    dateIst,
    dateDisplay,
    weekday: weekdayDisplay,
    focus: params.focus,
    language: lang,
    contextHash,
    birthSignature,
    window: {
      windowId: primaryWin.windowId,
      dateRange: primaryWin.dateRange,
      rangeLabel: primaryWin.rangeLabel,
      startDateIst: primaryWin.startDateIst,
      endDateIst: primaryWin.endDateIst,
      strength: primaryWin.strength,
      confidence: primaryWin.confidence,
      confidenceLabel: primaryWin.confidenceDisplay,
      windowLabel,
      timeOfDay: primaryWin.timeOfDay,
      approximate: primaryWin.approximate,
    },
    windowId: primaryWin.windowId,
    windowStrength: primaryWin.strength,
    confidence: primaryWin.confidence,
    windowLabel,
    windowDateRange: primaryWin.dateRange,
    bestHour,
    bestHourIsToday: futureSlot.isToday,
    bestHourDayLabel: futureSlot.weekday,
    bestHourStartIst: futureSlot.startIstIso,
    bestHourEndIst: futureSlot.endIstIso,
    bestDayThisWeek,
    colour,
    luckyNumber: liveDailyFact.luckyNumber,
    move,
    doItem,
    avoidItem,
    headline,
    calmStep,
    focusAdvice,
    whyLine,
    becauseTag: personalized.becauseTag,
    becauseDetail: personalized.becauseDetail,
    needsContext: personalized.needsContext,
    coldStartPrompt: personalized.coldStartPrompt,
    coldStartChips: personalized.coldStartChips,
    concreteTokensUsed: personalized.concreteTokensUsed,
    personalContextSig,
    practicalModel: personalized.practicalModel,
    astroModel: personalized.astroModel,
    moonSign: liveDailyFact.moonSign,
    moonNakshatra: liveDailyFact.moonNakshatra,
    moonNakshatraAtRender: liveDailyFact.moonNakshatra,
    ascendantBoundarySensitive: ascBoundarySensitive,
    ascendantBoundaryNote: ascBoundaryNote,
    noteTitle: effectiveNoteTitle,
    noteBody,
    note: {
      title: effectiveNoteTitle,
      body: noteBody,
      action: calmStep,
      reflectionQuestion: tpl.reflectionQuestion[lang],
      goodHour: bestHour,
      goodHourLabel: tpl.goodHourLabel[lang],
    },
    eveningCheckInUsed: Boolean(yesterdayCheckIn),
    eveningCheckInDate: expectedEveningDate,
    generatedAt: now.toISOString(),
  };

  dailyPayloadsMemory.set(docId, payload);
  try {
    const db = getAdminDb();
    await db.collection('dailyPayloads').doc(docId).set(payload, {merge: false});
    recordFirestoreWriteSuccess();
  } catch (err) {
    handleFirestoreWriteError('dailyPayloads.set', err);
  }

  recordLatency('daily_payload', Date.now() - startedAt);
  return payload;
}

export async function getAllDailyPayloadsForUser(params: {
  uid: string;
  chart: ChartResult | null;
  personalContext?: PersonalContextRecord | null;
  language?: LanguageCode;
  now?: Date;
}): Promise<Record<PillarKey, PersistedDailyPayload>> {
  const pillars: PillarKey[] = ['dharma', 'artha', 'kama', 'moksha', 'swasthya'];
  const results = await Promise.all(
    pillars.map((focus) =>
      getOrCreateDailyPayload({
        uid: params.uid,
        focus,
        chart: params.chart,
        personalContext: params.personalContext,
        language: params.language,
        now: params.now,
      })
    )
  );
  return {
    dharma: results[0],
    artha: results[1],
    kama: results[2],
    moksha: results[3],
    swasthya: results[4],
  };
}

export async function deleteUserDailyPayloadData(uid: string): Promise<string[]> {
  for (const key of Array.from(dailyPayloadsMemory.keys())) {
    if (key.startsWith(`${uid}_`)) dailyPayloadsMemory.delete(key);
  }
  for (const key of Array.from(eveningCheckInsMemory.keys())) {
    if (key.startsWith(`${uid}_`)) eveningCheckInsMemory.delete(key);
  }
  try {
    const db = getAdminDb();
    const [pSnap, eSnap] = await Promise.all([
      db.collection('dailyPayloads').where('uid', '==', uid).get(),
      db.collection('eveningCheckIns').where('uid', '==', uid).get(),
    ]);
    for (const d of pSnap.docs) await d.ref.delete();
    for (const d of eSnap.docs) await d.ref.delete();
  } catch {
    // best-effort cleanup
  }
  return ['dailyPayloads', 'eveningCheckIns'];
}

export function resetDailyPayloadMemoryForTest(): void {
  dailyPayloadsMemory.clear();
  eveningCheckInsMemory.clear();
}
