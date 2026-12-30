import type {LanguageCode} from '../types/divtara.ts';
import type {WindowStatusKey} from '../types/v2BuildB.ts';
import {
  DEFAULT_BEST_WINDOW_CANDIDATES_BY_STATUS,
  computeDailyPanchangWindows,
  parseIntervalString,
  resolveNonOverlappingBestWindow,
  type CityLocation,
} from './panchangTimings.ts';

export const HOME_TODAY_TIMINGS_STORAGE_KEY = 'divyantar_home_today_timings_open_v1';

/**
 * Matches standard 12-hour or 24-hour clock times (e.g. "10:30 AM", "4:30 PM", "15:00", "9 AM").
 */
export const CLOCK_TIME_REGEX =
  /\b(?:[01]?\d|2[0-3]):[0-5]\d(?:\s*(?:am|pm|a\.m\.|p\.m\.))?\b|\b(?:1[0-2]|[1-9])\s*(?:am|pm|a\.m\.|p\.m\.)\b/i;

const CLOCK_RANGE_OR_SINGLE_GLOBAL_REGEX =
  /\(?\s*(?:(?:[01]?\d|2[0-3]):[0-5]\d(?:\s*(?:am|pm|a\.m\.|p\.m\.))?|(?:1[0-2]|[1-9])\s*(?:am|pm|a\.m\.|p\.m\.))(?:\s*(?:–|—|-|to)\s*(?:(?:[01]?\d|2[0-3]):[0-5]\d(?:\s*(?:am|pm|a\.m\.|p\.m\.))?|(?:1[0-2]|[1-9])\s*(?:am|pm|a\.m\.|p\.m\.)))?\s*\)?/gi;

export function containsClockTime(text: string): boolean {
  return CLOCK_TIME_REGEX.test(text);
}

export function readHomeTodayTimingsOpen(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    return window.localStorage.getItem(HOME_TODAY_TIMINGS_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function writeHomeTodayTimingsOpen(isOpen: boolean): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(HOME_TODAY_TIMINGS_STORAGE_KEY, isOpen ? 'true' : 'false');
  } catch {
    // ignore storage errors in restricted environments
  }
}

export function getDefaultRahuKaalForDate(
  now: Date = new Date(),
  location?: CityLocation | null
): string {
  return computeDailyPanchangWindows(now, location).rahuKaalLabel;
}

export function getDefaultBestWindowForStatus(
  status: WindowStatusKey,
  now: Date = new Date(),
  location?: CityLocation | null
): string {
  const resolved = resolveNonOverlappingBestWindow({
    status,
    date: now,
    location,
    formatStyle: 'spaced',
  });
  return resolved?.label ?? DEFAULT_BEST_WINDOW_CANDIDATES_BY_STATUS[status][0];
}

/**
 * Resolves Today's Rahu kaal and Best window together, guaranteeing that Best window NEVER
 * overlaps Rahu kaal, Yamaganda, or Gulika (even if a cached report passed an older slot).
 */
export function resolveSafeTodayTimings(params: {
  status: WindowStatusKey;
  bestSlot?: string | null;
  rahuKaal?: string | null;
  now?: Date;
  location?: CityLocation | null;
}): {rahuKaal: string; bestSlot: string} {
  const now = params.now ?? new Date();
  const panchang = computeDailyPanchangWindows(now, params.location);
  const rahuKaal = (params.rahuKaal || '').trim() || panchang.rahuKaalLabel;

  const baseCandidates = DEFAULT_BEST_WINDOW_CANDIDATES_BY_STATUS[params.status] ??
    DEFAULT_BEST_WINDOW_CANDIDATES_BY_STATUS.prepare;
  const preferredSlots = params.bestSlot?.trim()
    ? [params.bestSlot.trim(), ...baseCandidates]
    : baseCandidates;

  const resolved = resolveNonOverlappingBestWindow({
    preferredSlots,
    preferredIndex: 0,
    status: params.status,
    date: now,
    location: params.location,
    panchang,
    rahuKaalOverride: rahuKaal,
    formatStyle: 'spaced',
  });

  return {
    rahuKaal,
    bestSlot: resolved?.label ?? baseCandidates[0],
  };
}

function parseStartMinutes(timeRange: string): number | null {
  return parseIntervalString(timeRange)?.start ?? null;
}

/**
 * Parses a clock window (e.g. "09:00 AM – 10:30 AM" or "03:00–04:30 PM") into start and end minutes since midnight.
 */
export function parseTimeRangeMinutes(timeRange: string): {start: number; end: number} | null {
  return parseIntervalString(timeRange);
}

/**
 * Converts a clock time range (e.g. "10:30 AM – 12:00 PM") into a plain part-of-day phrase
 * in the user's selected language.
 */
export function timeRangeToPlainPartOfDay(
  timeRange: string,
  language: LanguageCode
): string {
  const startMin = parseStartMinutes(timeRange);
  const isHi = language === 'hi';
  const isEn = language === 'en';

  if (startMin === null) {
    return isHi ? 'दिन के मध्य' : isEn ? 'midday' : 'dopahar ke beech';
  }
  if (startMin < 540) {
    return isHi ? 'सुबह जल्दी' : isEn ? 'early morning' : 'subah jaldi';
  }
  if (startMin < 630) {
    return isHi ? 'सुबह के मध्य' : isEn ? 'mid-morning' : 'mid-morning';
  }
  if (startMin < 720) {
    return isHi ? 'दोपहर से पहले' : isEn ? 'late morning' : 'late morning';
  }
  if (startMin < 810) {
    return isHi ? 'दोपहर के मध्य' : isEn ? 'midday' : 'dopahar ke beech';
  }
  if (startMin < 900) {
    return isHi ? 'दोपहर के शुरुआती समय' : isEn ? 'early afternoon' : 'early afternoon';
  }
  if (startMin < 990) {
    return isHi ? 'दोपहर के बाद' : isEn ? 'late afternoon' : 'late afternoon';
  }
  if (startMin < 1080) {
    return isHi ? 'शाम की शुरुआत' : isEn ? 'early evening' : 'early evening';
  }
  return isHi ? 'शाम' : isEn ? 'evening' : 'shaam';
}

/**
 * Returns true if the Best window and Rahu kaal overlap in clock time OR map to the same
 * plain part-of-day label (in which case Do must drop its time phrase to avoid contradicting Avoid).
 */
export function doWindowsOverlapOrMatchPartOfDay(
  bestSlot: string,
  rahuKaal: string | undefined,
  language: LanguageCode
): boolean {
  if (!rahuKaal || !rahuKaal.trim() || !bestSlot || !bestSlot.trim()) return false;
  const bestPart = timeRangeToPlainPartOfDay(bestSlot, language);
  const rahuPart = timeRangeToPlainPartOfDay(rahuKaal, language);
  if (bestPart.toLowerCase() === rahuPart.toLowerCase()) return true;
  const a = parseTimeRangeMinutes(bestSlot);
  const b = parseTimeRangeMinutes(rahuKaal);
  if (a && b && a.start < b.end && b.start < a.end) return true;
  return false;
}

/**
 * Strips any accidental clock time or time range from a plain guidance line, replacing it
 * with a natural part-of-day phrase.
 */
export function sanitizePlainLineNoClockTimes(
  text: string,
  language: LanguageCode
): string {
  if (!text) return '';
  if (!containsClockTime(text)) return text.trim();
  const replaced = text.replace(CLOCK_RANGE_OR_SINGLE_GLOBAL_REGEX, (match) => {
    const phrase = timeRangeToPlainPartOfDay(match, language);
    return ` ${phrase} `;
  });
  return replaced
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,;!?।])/g, '$1')
    .replace(/\(\s*\)/g, '')
    .trim();
}

const DAILY_ASTRO_FILLER_RE =
  /,?\s*(?:\b(?:as\s+the\s+(?:planets|stars|cosmos)\s+align(?:s|ing)?|while\s+the\s+(?:planets|stars)\s+align|with\s+the\s+(?:planets|stars)\s+aligning|with\s+(?:planetary|cosmic)\s+alignment|under\s+(?:cosmic|planetary)\s+(?:alignment|energies)|as\s+cosmic\s+energies\s+align|guided\s+by\s+cosmic\s+energy|grahon\s+ke\s+sanjog\s+se|sitaron\s+ke\s+sanjog\s+se)\b|ग्रहों\s+के\s+संयोग\s+से|सितारों\s+के\s+संयोग\s+से)/gi;

/**
 * Strips vague horoscope filler ("as the planets align", "stars align", "cosmic energy")
 * from daily headlines/notes and optionally grounds the sentence in the user's real Moon/dasha chart data.
 */
export function stripDailyAstroFiller(
  text: string,
  opts?: {
    moonSign?: string;
    moonNakshatra?: string;
    dashaLabel?: string;
    language?: LanguageCode;
  }
): string {
  if (!text || !text.trim()) return '';
  DAILY_ASTRO_FILLER_RE.lastIndex = 0;
  if (!DAILY_ASTRO_FILLER_RE.test(text)) {
    DAILY_ASTRO_FILLER_RE.lastIndex = 0;
    return text.trim();
  }
  DAILY_ASTRO_FILLER_RE.lastIndex = 0;
  let cleaned = text
    .replace(DAILY_ASTRO_FILLER_RE, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,;!?।])/g, '$1')
    .replace(/[,;:\s-]+([.!?।]?)$/, '$1')
    .trim();

  const lang: LanguageCode = opts?.language ?? 'en';
  const moonSign = (opts?.moonSign || '').trim();
  const moonNak = (opts?.moonNakshatra || '').trim();
  const dasha = (opts?.dashaLabel || '').trim();

  const alreadyGrounded =
    (moonSign && cleaned.toLowerCase().includes(moonSign.toLowerCase())) ||
    (dasha && cleaned.toLowerCase().includes(dasha.toLowerCase()));

  if (!alreadyGrounded && (moonSign || dasha)) {
    const base = cleaned.replace(/[.!?।]+$/, '').trim();
    const reason =
      lang === 'hi'
        ? moonSign
          ? `${moonSign} चंद्र राशि आज शांत गति का संकेत देती है।`
          : `${dasha} दशा आज धैर्य का संकेत देती है।`
        : lang === 'hinglish'
          ? moonSign
            ? `aapka ${moonSign} Moon aaj shaant pace maangta hai.`
            : `aapka ${dasha} daur aaj calm focus maangta hai.`
          : moonSign
            ? moonNak
              ? `your ${moonSign} Moon (${moonNak}) asks for calm pacing.`
              : `your ${moonSign} Moon asks for calm pacing.`
            : `your ${dasha} period asks for calm pacing.`;
    if (base) {
      cleaned = `${base} — ${reason}`;
    } else {
      cleaned = reason.charAt(0).toUpperCase() + reason.slice(1);
    }
  } else if (cleaned && !/[.!?।]$/.test(cleaned)) {
    cleaned = `${cleaned}${lang === 'hi' ? '।' : '.'}`;
  }

  return cleaned;
}

function getDailyMemberPronouns(relation?: string | null): {
  pos: string;
  posCap: string;
  obj: string;
  refl: string;
} {
  const rel = (relation || '').trim().toLowerCase();
  if (/(?:brother|father|son|husband|dad|papa|bhai|beta|pati)/i.test(rel)) {
    return {pos: 'his', posCap: 'His', obj: 'him', refl: 'himself'};
  }
  if (/(?:sister|mother|daughter|wife|mom|mummy|behen|beti|patni)/i.test(rel)) {
    return {pos: 'her', posCap: 'Her', obj: 'her', refl: 'herself'};
  }
  return {pos: 'their', posCap: 'Their', obj: 'them', refl: 'themselves'};
}

/**
 * Rewrites second-person ("your" / "aapka" / "आपका") copy into third-person pronouns
 * ("his/her/their", "unka/unki/unke", "उनका/उनकी/उनके") when viewing a family member's chart on Home.
 */
export function adaptDailyTextForMemberView(
  text: string,
  opts: {
    isMember: boolean;
    memberName?: string | null;
    relation?: string | null;
    language: LanguageCode;
  }
): string {
  if (!text || !opts.isMember) return text;
  if (opts.language === 'hi') {
    return text
      .replace(/आपका/g, 'उनका')
      .replace(/आपकी/g, 'उनकी')
      .replace(/आपके/g, 'उनके')
      .replace(/आपको/g, 'उनको')
      .replace(/अपना/g, 'उनका')
      .replace(/अपनी/g, 'उनकी')
      .replace(/अपने/g, 'उनके');
  }
  if (opts.language === 'hinglish') {
    return text
      .replace(/\bAapka\b/g, 'Unka')
      .replace(/\baapka\b/g, 'unka')
      .replace(/\bAapki\b/g, 'Unki')
      .replace(/\baapki\b/g, 'unki')
      .replace(/\bAapke\b/g, 'Unke')
      .replace(/\baapke\b/g, 'unke')
      .replace(/\bAapko\b/g, 'Unko')
      .replace(/\baapko\b/g, 'unko')
      .replace(/\bYour\b/g, getDailyMemberPronouns(opts.relation).posCap)
      .replace(/\byour\b/g, getDailyMemberPronouns(opts.relation).pos);
  }
  const p = getDailyMemberPronouns(opts.relation);
  return text
    .replace(/\bYour\b/g, p.posCap)
    .replace(/\byour\b/g, p.pos)
    .replace(/\byourself\b/gi, p.refl)
    .replace(/\bfor you\b/gi, `for ${p.obj}`)
    .replace(/\bprotects you\b/gi, `protects ${p.obj}`)
    .replace(/\bsets you up\b/gi, `sets ${p.obj} up`);
}

const DAILY_OUTCOME_PROMISE_RE =
  /\b(?:brings?\s+(?:(?:good|great|strong|positive|big|steady|real|solid|clear|financial|career|money)\s+){1,3}(?:results?|outcomes?|gains?|profits?|success|rewards?)|will\s+(?:bring|deliver|give|guarantee|ensure)\s+(?:(?:good|great|strong|financial|career|positive)\s+){1,3}(?:results?|success|gains?|outcomes?)|guarantees?\s+(?:success|results?|gains?|profits?|financial)|assured\s+(?:success|gains?|results?)|ensures?\s+(?:(?:good|great|financial|positive)\s+){1,3}(?:results?|outcomes?)|pakka\s+(?:fayda|labh|success|result))\b|पक्का\s+(?:लाभ|फ़ायदा|परिणाम)|निश्चित\s+(?:सफलता|लाभ)/i;

/**
 * Rewrites promise-like daily headlines ("Your focus today brings good financial results...")
 * into calm, actionable, non-promissory guidance.
 */
export function rewriteDailyPromiseToGuidance(
  text: string,
  opts?: {
    status?: WindowStatusKey;
    topAreaLabel?: string;
    language?: LanguageCode;
    isMember?: boolean;
    relation?: string | null;
  }
): string {
  if (!text || !text.trim()) return '';
  if (!DAILY_OUTCOME_PROMISE_RE.test(text)) return text.trim();

  const lang: LanguageCode = opts?.language ?? 'en';
  const status: WindowStatusKey = opts?.status ?? 'good';
  const area = (opts?.topAreaLabel || '').trim();
  const mentionsFinance = /\b(?:financ\w*|money|paisa|paise|wealth|income)\b|पैसा|वित्तीय/i.test(text);
  const mentionsWork = /\b(?:work|career|job|kaam|office)\b|काम|करियर/i.test(text);

  let rewritten: string;
  if (lang === 'hi') {
    if (mentionsFinance && mentionsWork) {
      rewritten = 'पैसों के विवरण की समीक्षा करने और मुख्य काम को शांत गति से आगे बढ़ाने के लिए आज अच्छा दिन है।';
    } else if (status === 'careful') {
      rewritten = `आज गति धीमी रखें और ${area || 'मुख्य काम'} के विवरण ध्यान से जाँचें।`;
    } else {
      rewritten = `${area || 'मुख्य प्राथमिकता'} की समीक्षा करने और एक ठोस कदम आगे बढ़ाने के लिए आज अनुकूल दिन है।`;
    }
  } else if (lang === 'hinglish') {
    if (mentionsFinance && mentionsWork) {
      rewritten = 'Paise ke matters review karne aur key work ko aage badhane ke liye aaj achha din hai.';
    } else if (status === 'careful') {
      rewritten = `Aaj pace shaant rakhein aur ${area || 'important kaam'} ke details dhyan se check karein.`;
    } else {
      rewritten = `${area || 'Main priority'} par dhyan dene aur ek solid step aage badhane ke liye aaj supportive din hai.`;
    }
  } else {
    if (mentionsFinance && mentionsWork) {
      rewritten = 'A good day to review money matters and push key work forward.';
    } else if (status === 'careful') {
      rewritten = `A quieter day to review details calmly in ${(area || 'your main priority').toLowerCase()} before committing.`;
    } else {
      rewritten = `A good day to focus on ${(area || 'your top priority').toLowerCase()} and move one concrete step forward.`;
    }
  }

  return opts?.isMember
    ? adaptDailyTextForMemberView(rewritten, {
        isMember: true,
        relation: opts.relation,
        language: lang,
      })
    : rewritten;
}

/**
 * Plain-language Avoid line derived from today's Rahu kaal — never includes clock digits.
 */
export function buildHomeAvoidLine(rahuKaal: string, language: LanguageCode): string {
  const part = timeRangeToPlainPartOfDay(rahuKaal, language);
  if (language === 'hi') {
    return `${part} में बड़े नए वादे या नई शुरुआत करने से बचें।`;
  }
  if (language === 'en') {
    return `Avoid starting big commitments in the ${part}.`;
  }
  return `${part.charAt(0).toUpperCase()}${part.slice(1)} mein bade naye promises ya nayi shuruaat karne se bachein.`;
}

function normalizeForComparison(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchesAnyByAreaLine(candidate: string, byAreaLines: readonly string[]): boolean {
  const normCandidate = normalizeForComparison(candidate);
  if (!normCandidate) return false;
  return byAreaLines.some((line) => {
    const normLine = normalizeForComparison(line);
    if (!normLine) return false;
    return (
      normCandidate === normLine ||
      normCandidate.includes(normLine) ||
      normLine.includes(normCandidate)
    );
  });
}

/**
 * Builds the single most important cross-area Do action for today, worded distinctly from
 * every By-area line, paired with a short plain reason and zero clock times.
 * If bestSlot overlaps rahuKaal or maps to the same part-of-day label, Do omits any
 * time-of-day phrase so Do and Avoid never contradict each other.
 */
export function buildHomeDoAction(params: {
  status: WindowStatusKey;
  byAreaLines: readonly string[];
  bestSlot: string;
  rahuKaal?: string;
  dashaName?: string;
  language: LanguageCode;
}): {action: string; reason: string} {
  const {status, byAreaLines, bestSlot, rahuKaal, dashaName, language} = params;
  const omitTimePhrase = doWindowsOverlapOrMatchPartOfDay(bestSlot, rahuKaal, language);
  const bestPart = timeRangeToPlainPartOfDay(bestSlot, language);
  const bestPartCap = `${bestPart.charAt(0).toUpperCase()}${bestPart.slice(1)}`;
  const cleanDasha = (dashaName || '').trim();

  const candidates: Array<{action: string; reason: string}> =
    status === 'good'
      ? language === 'hi'
        ? omitTimePhrase
          ? [
              {
                action: 'आज का एक सबसे अहम फ़ैसला या कदम तय करें।',
                reason: cleanDasha
                  ? `आपका ${cleanDasha} दौर स्पष्टता और सहज गति देता है।`
                  : 'सभी क्षेत्रों की ऊर्जा आज एक ठोस कदम का साथ देती है।',
              },
              {
                action: 'अपनी सबसे बड़ी प्राथमिकता को आज एक ठोस कदम आगे बढ़ाएँ।',
                reason: 'आज का शांत और स्पष्ट वेग महत्वपूर्ण निर्णय का समर्थन करता है।',
              },
            ]
          : [
              {
                action: `${bestPart} के दौरान आज का एक सबसे अहम फ़ैसला या कदम तय करें।`,
                reason: cleanDasha
                  ? `आपके ${cleanDasha} दौर में ${bestPart} स्पष्टता और सहज गति देता है।`
                  : `${bestPart} में सभी क्षेत्रों की ऊर्जा सबसे साफ़ साथ देती है।`,
              },
              {
                action: `अपनी सबसे बड़ी प्राथमिकता को आज ${bestPart} में आगे बढ़ाएँ।`,
                reason: `दिन का सबसे शांत और स्पष्ट वेग ${bestPart} में बनता है।`,
              },
            ]
        : language === 'en'
          ? omitTimePhrase
            ? [
                {
                  action: 'Move your single highest-priority decision forward today.',
                  reason: cleanDasha
                    ? `Your ${cleanDasha} period lines up best for clear follow-through.`
                    : 'Clarity and momentum across your areas support one decisive step.',
                },
                {
                  action: 'Lock in the one concrete step that matters most today.',
                  reason: 'Focused follow-through pays off more than spreading effort wide.',
                },
              ]
            : [
                {
                  action: `Move your single highest-priority decision forward in the ${bestPart}.`,
                  reason: cleanDasha
                    ? `Your ${cleanDasha} period lines up best for clear follow-through in the ${bestPart}.`
                    : `Clarity and momentum across your areas peak in the ${bestPart}.`,
                },
                {
                  action: `Lock in one concrete step that matters most during the ${bestPart}.`,
                  reason: `Momentum is cleanest in the ${bestPart} before the pace shifts.`,
                },
              ]
          : omitTimePhrase
            ? [
                {
                  action: 'Aaj ka apna ek sabse bada decision ya kaam aage badhayein.',
                  reason: cleanDasha
                    ? `Aapka ${cleanDasha} daur clear focus aur follow-through deta hai.`
                    : 'Saare areas ka flow aaj ek solid step ko support karta hai.',
                },
                {
                  action: 'Aaj ki sabse zaroori priority ko ek pakka step aage badhayein.',
                  reason: 'Clear focus aur calm momentum aaj sabse zyada fayda deta hai.',
                },
              ]
            : [
                {
                  action: `${bestPartCap} mein apna aaj ka ek sabse bada decision ya kaam aage badhayein.`,
                  reason: cleanDasha
                    ? `Aapke ${cleanDasha} daur mein ${bestPart} sabse clear focus deta hai.`
                    : `Saare areas ka flow ${bestPart} mein sabse smooth rehta hai.`,
                },
                {
                  action: `Aaj ki sabse zaroori priority ko ${bestPart} mein final touch dein.`,
                  reason: `${bestPartCap} mein clarity aur momentum sabse strong hota hai.`,
                },
              ]
      : status === 'careful'
        ? language === 'hi'
          ? omitTimePhrase
            ? [
                {
                  action: 'मुख्य विवरण शांति से जाँचें और अंतिम हामी अगले साफ़ दिन पर रखें।',
                  reason: cleanDasha
                    ? `आपके ${cleanDasha} दौर में आज की धीमी गति जल्दबाज़ी से ज़्यादा सावधानी को लाभ देती है।`
                    : 'आज की धीमी रफ़्तार में सोच-समझकर तैयारी करना आगे के झंझट बचाता है।',
                },
                {
                  action: 'बड़े बदलाव टालकर केवल ज़रूरी जाँच-पड़ताल पूरी करें।',
                  reason: 'धीमे दिन पर शांत समीक्षा आपकी स्थिति मज़बूत रखती है।',
                },
              ]
            : [
                {
                  action: `${bestPart} में मुख्य विवरण शांति से जाँचें और अंतिम हामी अगले साफ़ दिन पर रखें।`,
                  reason: cleanDasha
                    ? `आपके ${cleanDasha} दौर में आज की धीमी गति जल्दबाज़ी से ज़्यादा सावधानी को लाभ देती है।`
                    : 'आज की धीमी रफ़्तार में सोच-समझकर तैयारी करना आगे के झंझट बचाता है।',
                },
                {
                  action: `बड़े बदलाव टालकर ${bestPart} में केवल ज़रूरी जाँच-पड़ताल पूरी करें।`,
                  reason: 'धीमे दिन पर शांत समीक्षा आपकी स्थिति मज़बूत रखती है।',
                },
              ]
          : language === 'en'
            ? omitTimePhrase
              ? [
                  {
                    action: 'Review key details quietly and hold final sign-offs for a clearer day.',
                    reason: cleanDasha
                      ? `Today’s slower pace in your ${cleanDasha} period rewards careful checks over rushing.`
                      : 'Slower momentum today rewards double-checking rather than forcing big calls.',
                  },
                  {
                    action: 'Verify open terms calmly instead of locking in new commitments.',
                    reason: 'A calm check today protects you from avoidable friction later.',
                  },
                ]
              : [
                  {
                    action: `Review key details quietly in the ${bestPart} and hold final sign-offs for a clearer day.`,
                    reason: cleanDasha
                      ? `Today’s slower pace in your ${cleanDasha} period rewards careful checks over rushing.`
                      : 'Slower momentum today rewards double-checking rather than forcing big calls.',
                  },
                  {
                    action: `Use the ${bestPart} to verify open terms instead of locking in new commitments.`,
                    reason: 'A calm check today protects you from avoidable friction later.',
                  },
                ]
            : omitTimePhrase
              ? [
                  {
                    action: 'Zaroori details shaanti se check karein aur final haan ek clearer din par rakhein.',
                    reason: cleanDasha
                      ? `Aapke ${cleanDasha} daur mein aaj ki dheemi pace jaldbaazi ke bajay double-check ko reward karti hai.`
                      : 'Aaj ki dheemi speed mein calm review aage ki pareshani bachata hai.',
                  },
                  {
                    action: 'Naye commitments rok kar purane points verify karein.',
                    reason: 'Shaant preparation aapko galat jaldi se bachati hai.',
                  },
                ]
              : [
                  {
                    action: `${bestPartCap} mein zaroori details shaanti se check karein aur final haan clearer din par rakhein.`,
                    reason: cleanDasha
                      ? `Aapke ${cleanDasha} daur mein aaj ki dheemi pace jaldbaazi ke bajay double-check ko reward karti hai.`
                      : 'Aaj ki dheemi speed mein calm review aage ki pareshani bachata hai.',
                  },
                  {
                    action: `Naye commitments rok kar ${bestPart} mein purane points verify karein.`,
                    reason: 'Shaant preparation aapko galat jaldi se bachati hai.',
                  },
                ]
        : language === 'hi'
          ? omitTimePhrase
            ? [
                {
                  action: 'कुछ नया जोड़ने से पहले एक अटका हुआ मुख्य काम समेटें।',
                  reason: cleanDasha
                    ? `आपका ${cleanDasha} दौर शांत और ठोस प्रगति के लिए सबसे उपयोगी है।`
                    : 'एक अधूरा काम पूरा करने से पूरे दिन की लय सँभलती है।',
                },
                {
                  action: 'आज की मुख्य प्राथमिकता चुनकर उसका पहला ठोस हिस्सा पूरा करें।',
                  reason: 'संतुलित दिन पर शांत निरंतरता सबसे अच्छा परिणाम देती है।',
                },
              ]
            : [
                {
                  action: `${bestPart} में कुछ नया जोड़ने से पहले एक अटका हुआ मुख्य काम समेटें।`,
                  reason: cleanDasha
                    ? `आपके ${cleanDasha} दौर में ${bestPart} शांत और ठोस प्रगति के लिए सबसे उपयोगी है।`
                    : `${bestPart} में एक अधूरा काम पूरा करने से पूरे दिन की लय सँभलती है।`,
                },
                {
                  action: `आज की मुख्य प्राथमिकता चुनकर ${bestPart} में उसका पहला ठोस हिस्सा पूरा करें।`,
                  reason: 'संतुलित दिन पर शांत निरंतरता सबसे अच्छा परिणाम देती है।',
                },
              ]
          : language === 'en'
            ? omitTimePhrase
              ? [
                  {
                    action: 'Close one pending priority before taking on anything new.',
                    reason: cleanDasha
                      ? `Calm follow-through fits your ${cleanDasha} period better than juggling extras.`
                      : 'Finishing one open thread sets up a cleaner window ahead.',
                  },
                  {
                    action: 'Give your top unfinished task focused attention today.',
                    reason: 'Today’s grounded pace favours completion over starting from scratch.',
                  },
                ]
              : [
                  {
                    action: `Close one pending priority in the ${bestPart} before taking on anything new.`,
                    reason: cleanDasha
                      ? `Calm follow-through in the ${bestPart} fits your ${cleanDasha} period better than juggling extras.`
                      : `Finishing one open thread in the ${bestPart} sets up a cleaner window ahead.`,
                  },
                  {
                    action: `Give your top unfinished task focused attention during the ${bestPart}.`,
                    reason: 'Today’s grounded pace favours completion over starting from scratch.',
                  },
                ]
            : omitTimePhrase
              ? [
                  {
                    action: 'Kuch naya shuru karne se pehle ek atka hua zaroori kaam poora karein.',
                    reason: cleanDasha
                      ? `Aapka ${cleanDasha} daur bikhre kaam ke bajay steady follow-through ko support karta hai.`
                      : 'Ek pending kaam close karne se poora din smooth rehta hai.',
                  },
                  {
                    action: 'Aaj ki main pending cheez ko shaanti se complete karein.',
                    reason: 'Balanced din par completion naye kaam se zyada fayda deta hai.',
                  },
                ]
              : [
                  {
                    action: `${bestPartCap} mein kuch naya shuru karne se pehle ek atka hua zaroori kaam poora karein.`,
                    reason: cleanDasha
                      ? `Aapke ${cleanDasha} daur mein ${bestPart} bikhre kaam ke bajay steady follow-through ko support karta hai.`
                      : `${bestPartCap} mein ek pending kaam close karne se poora din smooth rehta hai.`,
                  },
                  {
                    action: `Aaj ki main pending cheez ko ${bestPart} mein complete karein.`,
                    reason: 'Balanced din par completion naye kaam se zyada fayda deta hai.',
                  },
                ];

  const chosen =
    candidates.find((c) => !matchesAnyByAreaLine(c.action, byAreaLines)) ?? candidates[0];

  return {
    action: sanitizePlainLineNoClockTimes(chosen.action, language),
    reason: sanitizePlainLineNoClockTimes(chosen.reason, language),
  };
}

export interface TodayTimingsDetails {
  toggleLabel: string;
  rahuLabel: string;
  rahuRange: string;
  rahuExplanation: string;
  bestLabel: string;
  bestRange: string;
  bestExplanation: string;
}

export function buildTodayTimingsDetails(params: {
  rahuKaal: string;
  bestSlot: string;
  status: WindowStatusKey;
  dashaName?: string;
  language: LanguageCode;
}): TodayTimingsDetails {
  const {rahuKaal, bestSlot, status, dashaName, language} = params;
  const cleanDasha = (dashaName || '').trim();

  if (language === 'hi') {
    return {
      toggleLabel: 'आज के समय',
      rahuLabel: 'राहु काल',
      rahuRange: rahuKaal,
      rahuExplanation: 'नई शुरुआत करने के लिए पारंपरिक रूप से अशुभ माना जाने वाला समय।',
      bestLabel: 'सबसे अच्छा समय',
      bestRange: bestSlot,
      bestExplanation:
        status === 'good'
          ? cleanDasha
            ? `आपके ${cleanDasha} दौर के साथ यह समय स्पष्ट निर्णयों और बातचीत के लिए सबसे अनुकूल है।`
            : 'स्पष्ट निर्णयों और महत्वपूर्ण बातचीत के लिए आज की सबसे अनुकूल अवधि।'
          : status === 'careful'
            ? 'आज के धीमे दिन में शांत समीक्षा और ज़रूरी तैयारी के लिए सबसे साफ़ समय।'
            : cleanDasha
              ? `आपके ${cleanDasha} दौर में स्थिर एकाग्रता और रुके काम आगे बढ़ाने के लिए सबसे बेहतर समय।`
              : 'स्थिर एकाग्रता और प्राथमिकता वाले काम आगे बढ़ाने के लिए सबसे बेहतर समय।',
    };
  }

  if (language === 'hinglish') {
    return {
      toggleLabel: 'Aaj ke timings',
      rahuLabel: 'Rahu kaal',
      rahuRange: rahuKaal,
      rahuExplanation: 'Nayi shuruaat karne ke liye traditionally inauspicious maana jaane wala time.',
      bestLabel: 'Best window',
      bestRange: bestSlot,
      bestExplanation:
        status === 'good'
          ? cleanDasha
            ? `Aapke ${cleanDasha} daur ke saath clear decisions aur zaroori baat ke liye sabse supportive time.`
            : 'Clear decisions aur important conversations ke liye aaj ka sabse supportive window.'
          : status === 'careful'
            ? 'Aaj ke dheeme din mein shaant review aur planning ke liye sabse saaf window.'
            : cleanDasha
              ? `Aapke ${cleanDasha} daur mein steady focus aur pending kaam poora karne ke liye best stretch.`
              : 'Steady focus aur priority kaam aage badhane ke liye aaj ka sabse clear window.',
    };
  }

  return {
    toggleLabel: "Today's timings",
    rahuLabel: 'Rahu kaal',
    rahuRange: rahuKaal,
    rahuExplanation: 'A traditionally inauspicious window for starting new things.',
    bestLabel: 'Best window',
    bestRange: bestSlot,
    bestExplanation:
      status === 'good'
        ? cleanDasha
          ? `Supports clear conversations and decisive action alongside your ${cleanDasha} period.`
          : 'Your cleanest stretch today for decisive action and clear conversations.'
        : status === 'careful'
          ? 'The calmest stretch today for quiet review and careful preparation.'
          : cleanDasha
            ? `Pairs steady focus with your ${cleanDasha} period for closing priority work.`
            : 'Offers the clearest focus today for moving priority work forward calmly.',
  };
}
