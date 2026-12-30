import type {PillarKey} from '../types/compass.ts';
import type {AskRecord, LanguageCode} from '../types/divtara.ts';
import type {UserBillingState} from '../types/v2BuildB.ts';
import {filterAsksForProfile} from './homeProfileHelpers.ts';
import type {AskChatMessage} from './plainLanguage.ts';

export interface AskProfileMemberLite {
  id: string;
  name: string;
  relation?: string;
}

const VALID_PILLARS: readonly PillarKey[] = ['dharma', 'artha', 'kama', 'moksha', 'swasthya'];

function mapAreaStringToPillar(raw?: string | null): PillarKey | null {
  const s = (raw || '').trim().toLowerCase();
  if (!s) return null;
  if ((VALID_PILLARS as readonly string[]).includes(s)) return s as PillarKey;
  if (/(?:health|wellness|swasthya|medical|energy|sleep|fatigue|tired|sehat|bimari|illness|stamina|body)/i.test(s)) {
    return 'swasthya';
  }
  if (/(?:career|work|job|business|dharma|promotion|startup|interview|role|naukri|profession)/i.test(s)) {
    return 'dharma';
  }
  if (/(?:money|finance|wealth|artha|property|house|flat|home\s*buy|loan|invest|salary|income|paisa)/i.test(s)) {
    return 'artha';
  }
  if (/(?:relation|marriage|love|partner|spouse|kama|shaadi|rishta|dating|breakup|wedding)/i.test(s)) {
    return 'kama';
  }
  if (/(?:family|home|parent|child|education|study|exam|moksha|parivaar|ghar|peace|spiritual|travel)/i.test(s)) {
    return 'moksha';
  }
  return null;
}

function inferPillarFromQuestionText(text?: string | null): PillarKey | null {
  const q = (text || '').trim();
  if (!q) return null;
  if (/\b(?:health|wellbeing|well-being|tired|fatigue|energy|sleep|headache|wellness|stamina|recovery|sick|ill|fever|pain|doctor|hospital|surgery|symptom|weak|stress|anxiety|checkup|body|stomach|bp|sugar|sehat|tabiyat|thakaan|neend|kamzori|bimari)\b|सेहत|स्वास्थ्य|तबीयत|थकान|नींद|बीमारी/i.test(q)) {
    return 'swasthya';
  }
  if (/\b(?:job|career|work|switch|promotion|salary|boss|company|business|startup|interview|naukri|kaam)\b|करियर|नौकरी|व्यापार/i.test(q)) {
    return 'dharma';
  }
  if (/\b(?:money|finance|financial|invest|loan|debt|property|flat|house\s+buy|wealth|savings|paisa|paise)\b|पैसा|धन|संपत्ति|निवेश/i.test(q)) {
    return 'artha';
  }
  if (/\b(?:marriage|marry|relationship|partner|husband|wife|boyfriend|girlfriend|love|shaadi|rishta|rishte)\b|शादी|विवाह|रिश्ते|प्यार/i.test(q)) {
    return 'kama';
  }
  if (/\b(?:family|parents|mother|father|child|children|study|exam|education|college|home|parivaar|padhai)\b|परिवार|पढ़ाई|परीक्षा|माता|पिता/i.test(q)) {
    return 'moksha';
  }
  return null;
}

/**
 * Resolves the Ask header topic chip from the latest turn in the active conversation.
 * Returns null (hide chip) for safety intercepts, off-topic replies, or unclear latest turns.
 * Falls back to activeHomeTab / primaryFocus only when the thread has no messages yet.
 */
export function resolveAskHeaderArea(params: {
  messages: readonly AskChatMessage[];
  activeHomeTab?: PillarKey | string | null;
  primaryFocus?: PillarKey | string | null;
}): PillarKey | null {
  const {messages, activeHomeTab, primaryFocus} = params;
  if (!messages || messages.length === 0) {
    return (
      mapAreaStringToPillar(activeHomeTab) ??
      mapAreaStringToPillar(primaryFocus) ??
      'dharma'
    );
  }

  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg.role === 'assistant' && msg.record) {
      const rec = msg.record;
      if (
        rec.safetyKind ||
        rec.safetyResponse ||
        rec.answer?.safetyKind ||
        rec.answer?.safetyResponse ||
        rec.offTopic
      ) {
        return null;
      }
      const traceArea =
        (rec.answerTrace as {resolvedTopic?: {area?: string}; area?: string} | null | undefined)
          ?.resolvedTopic?.area ??
        (rec.answerTrace as {area?: string} | null | undefined)?.area ??
        null;
      const fromQuestion = inferPillarFromQuestionText(rec.question);
      const fromAuthoritativeMeta =
        mapAreaStringToPillar(traceArea) ??
        mapAreaStringToPillar(rec.answer?.lifeArea) ??
        mapAreaStringToPillar(rec.rulesArea) ??
        mapAreaStringToPillar(rec.topic);
      if (fromAuthoritativeMeta) {
        if (fromQuestion && fromAuthoritativeMeta === 'dharma' && fromQuestion !== 'dharma') {
          return fromQuestion;
        }
        return fromAuthoritativeMeta;
      }
      if (fromQuestion) {
        return fromQuestion;
      }
      return mapAreaStringToPillar(rec.pillar) ?? null;
    }
    if (msg.role === 'user' && msg.text) {
      return inferPillarFromQuestionText(msg.text);
    }
  }

  return null;
}

export function isCoupleProfileId(profileId?: string | null): boolean {
  const pid = (profileId || '').trim();
  return pid === 'us_two' || pid.startsWith('couple:');
}

export function isMemberProfileId(profileId?: string | null): boolean {
  const pid = (profileId || '').trim();
  return Boolean(pid && pid !== 'self' && !isCoupleProfileId(pid));
}

export function filterAskRecordForProfile(
  record: AskRecord | null | undefined,
  selectedProfileId: string
): AskRecord | null {
  if (!record) return null;
  const matched = filterAsksForProfile([record], selectedProfileId);
  return matched[0] ?? null;
}

function firstWord(name?: string | null): string {
  const clean = (name || '').trim();
  if (!clean) return '';
  return clean.split(/\s+/)[0] || clean;
}

export function getAskChartStripPrefix(params: {
  language: LanguageCode;
  forProfileId?: string | null;
  forProfileName?: string | null;
  ownerName?: string | null;
  familyMembers?: AskProfileMemberLite[];
}): string {
  const {language, forProfileId, forProfileName, ownerName, familyMembers = []} = params;
  const pid = (forProfileId || 'self').trim() || 'self';

  if (isCoupleProfileId(pid)) {
    const partnerId = pid.startsWith('couple:') ? pid.slice('couple:'.length).trim() : '';
    const matchedPartner =
      (partnerId ? familyMembers.find((m) => m.id === partnerId) : null) ??
      familyMembers.find((m) => m.relation === 'partner' || m.relation === 'spouse') ??
      familyMembers[0] ??
      null;
    const ownerLabel =
      firstWord(ownerName) || (language === 'hi' ? 'आप' : 'You');
    const rawPartnerName =
      matchedPartner?.name ||
      (forProfileName && !/^(us two|you|hum dono|हम दोनों)$/i.test(forProfileName.trim())
        ? forProfileName.replace(/^you\s*(?:&|and|\+)\s*/i, '').trim()
        : '');
    const partnerLabel =
      firstWord(rawPartnerName) || (language === 'hi' ? 'पार्टनर' : 'Partner');

    if (language === 'hi') {
      return `${ownerLabel} और ${partnerLabel} की कुंडली से पढ़ा`;
    }
    if (language === 'en') {
      return `Read from ${ownerLabel} & ${partnerLabel}'s charts`;
    }
    return `${ownerLabel} aur ${partnerLabel} ki kundli se padha`;
  }

  if (isMemberProfileId(pid)) {
    const matchedMember = familyMembers.find((m) => m.id === pid);
    const rawName = (matchedMember?.name || forProfileName || '').trim();
    const displayName = firstWord(rawName) || (language === 'hi' ? 'परिवार सदस्य' : 'Family member');
    if (language === 'hi') {
      return `${displayName} की कुंडली से पढ़ा`;
    }
    if (language === 'en') {
      return `Read from ${displayName}'s chart`;
    }
    return `${displayName} ki kundli se padha`;
  }

  if (language === 'hi') return 'आपकी कुंडली से पढ़ा';
  if (language === 'en') return 'Read from your chart';
  return 'Aapki kundli se padha';
}

export function formatAskCreditsLeft(
  remainingCredits: number,
  language: LanguageCode
): string {
  const count = Math.max(0, Math.floor(remainingCredits));
  if (language === 'hi') {
    return `${count} सवाल बाकी`;
  }
  if (language === 'en') {
    return count === 1 ? '1 question left' : `${count} questions left`;
  }
  return `${count} sawaal left`;
}

export function getAskCreditStatus(params: {
  billingState?: UserBillingState | null;
  serverRemainingToday?: number | null;
}): {
  remainingCredits: number;
  isSubscribed: boolean;
  shouldShowLowCreditNudge: boolean;
  isOutOfCredits: boolean;
  betaDailyCapHit: boolean;
} {
  const {billingState, serverRemainingToday} = params;
  const isSubscribed =
    billingState?.activeSubscription === 'plus' ||
    billingState?.activeSubscription === 'family';

  let remainingCredits: number;
  if (billingState) {
    const totalPaidCredits =
      Math.max(0, billingState.subscriptionCredits ?? 0) +
      Math.max(0, billingState.questionCredits ?? 0);
    if (isSubscribed) {
      remainingCredits = totalPaidCredits;
    } else {
      remainingCredits = totalPaidCredits + (billingState.freeFirstQuestionUsed ? 0 : 1);
    }
  } else {
    // Before billing catalog loads, default cleanly to 1 free question rather than leaking beta cap 25
    remainingCredits =
      typeof serverRemainingToday === 'number' && serverRemainingToday <= 0 ? 0 : 1;
  }

  const betaDailyCapHit =
    typeof serverRemainingToday === 'number' && serverRemainingToday <= 0;

  return {
    remainingCredits,
    isSubscribed,
    shouldShowLowCreditNudge: remainingCredits <= 1,
    isOutOfCredits: remainingCredits <= 0,
    betaDailyCapHit,
  };
}

const MONTH_NAME_TO_NUM: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

/**
 * Returns true if `text` references a calendar year or Month+Year strictly in the past relative to `now`
 * (e.g. "October 2025" or "2024" when `now` is Dec 2026). Ignores birth-year patterns like "born 1991".
 */
export function containsPastDateReference(text: string, now: Date = new Date()): boolean {
  const s = (text || '').trim();
  if (!s) return false;
  const curYear = now.getUTCFullYear();
  const curMonth = now.getUTCMonth() + 1;

  // Check explicit Month + Year mentions (e.g. "October 2025", "Mar 2026")
  const monthYearRe =
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(20\d{2})\b/gi;
  let m: RegExpExecArray | null;
  while ((m = monthYearRe.exec(s)) !== null) {
    const mon = MONTH_NAME_TO_NUM[m[1].toLowerCase()];
    const yr = Number.parseInt(m[2], 10);
    if (yr < curYear || (yr === curYear && mon < curMonth)) {
      return true;
    }
  }

  // Check standalone recent past years (2020..curYear-1)
  const yearRe = /\b(20\d{2})\b/g;
  while ((m = yearRe.exec(s)) !== null) {
    const yr = Number.parseInt(m[1], 10);
    if (yr >= 2020 && yr < curYear) {
      return true;
    }
  }

  return false;
}

const EVERGREEN_COMPOSER_STARTERS: Record<PillarKey, Record<LanguageCode, string[]>> = {
  dharma: {
    en: [
      'When is my cleanest window for a career move or role upgrade?',
      'What should I focus on at work over the next few months?',
      'Which upcoming stretch calls for extra care before big work commitments?',
    ],
    hinglish: [
      'Agle kuch mahinon mein career growth ya role upgrade ka sabse clear samay kab hai?',
      'Kaam mein abhi kis priority par sabse zyada focus karna chahiye?',
      'Work decisions mein kin mahinon mein thoda sambhal kar chalna behtar hoga?',
    ],
    hi: [
      'अगले कुछ महीनों में करियर बदलाव या प्रगति का सबसे स्पष्ट समय कब है?',
      'काम में अभी किस एक प्राथमिकता पर सबसे ज़्यादा ध्यान देना चाहिए?',
      'करियर से जुड़े बड़े फ़ैसलों में किन महीनों में सावधानी रखनी चाहिए?',
    ],
  },
  artha: {
    en: [
      'When is my steadiest upcoming window for a big financial decision?',
      'Where should I be most careful with spending and commitments ahead?',
      'How does my income and savings rhythm look over the next few months?',
    ],
    hinglish: [
      'Bade paise ke faisle ya savings plan ke liye sabse steady samay kab hai?',
      'Aane wale mahinon mein kharch aur commitments mein kahan dhyan rakhna chahiye?',
      'Agle kuch mahinon mein income aur cashflow ki speed kaisi rahegi?',
    ],
    hi: [
      'बड़े आर्थिक फ़ैसले या बचत की योजना के लिए सबसे स्थिर समय कब है?',
      'आने वाले महीनों में खर्च और निवेश में किन बातों का ध्यान रखना चाहिए?',
      'अगले कुछ महीनों में आय और आर्थिक लय कैसी रहेगी?',
    ],
  },
  kama: {
    en: [
      'When is the calmest window ahead for an important relationship talk?',
      'What helps build steadier warmth and clarity in my closest relationship?',
      'Which upcoming weeks call for extra patience in personal conversations?',
    ],
    hinglish: [
      'Rishte mein zaroori aur khuli baat karne ka sabse shaant samay kab hai?',
      'Apne kareebi rishte mein clarity aur warmth kaise aur strong karun?',
      'Aane wale kin hafton mein personal conversations mein zyada patience rakhna chahiye?',
    ],
    hi: [
      'रिश्ते में ज़रूरी और खुली बातचीत के लिए सबसे शांत समय कब है?',
      'करीबी रिश्ते में समझ और अपनापन कैसे और मज़बूत करूँ?',
      'आने वाले किन हफ्तों में पारिवारिक या निजी बातचीत में धैर्य रखना चाहिए?',
    ],
  },
  swasthya: {
    en: [
      'How does my energy and recovery rhythm look over the next few months?',
      'Which upcoming stretch calls for extra rest and a lighter schedule?',
      'What daily routine adjustment protects my stamina best right now?',
    ],
    hinglish: [
      'Agle kuch mahinon mein meri energy aur recovery ka rhythm kaisa rahega?',
      'Aane wale kin mahinon mein extra rest aur light schedule rakhna zaroori hai?',
      'Abhi stamina aur neend behtar rakhne ke liye kaunsi daily habit sabse zyada help karegi?',
    ],
    hi: [
      'अगले कुछ महीनों में मेरी ऊर्जा और सेहत की लय कैसी रहेगी?',
      'आने वाले किन महीनों में ज़्यादा आराम और हल्की दिनचर्या ज़रूरी है?',
      'अभी नींद और ऊर्जा बचाने के लिए कौन सी दैनिक आदत सबसे ज़्यादा मदद करेगी?',
    ],
  },
  moksha: {
    en: [
      'When does mental clarity feel steadier over the next few months?',
      'How can I keep family and home priorities calm right now?',
      'What single habit will lower day-to-day stress most in this phase?',
    ],
    hinglish: [
      'Agle kuch mahinon mein mental clarity aur shaanti kab zyada steady lagegi?',
      'Ghar aur parivaar ki priorities ko abhi bina stress ke kaise balance karun?',
      'Is phase mein roz ka mental load kam karne ke liye kaunsa chhota badlaav best rahega?',
    ],
    hi: [
      'अगले कुछ महीनों में मानसिक स्पष्टता और शांति कब अधिक स्थिर रहेगी?',
      'घर और परिवार की प्राथमिकताओं को अभी शांत भाव से कैसे संतुलित करूँ?',
      'इस दौर में रोज़ का तनाव कम करने के लिए कौन सा छोटा बदलाव सबसे सहायक रहेगा?',
    ],
  },
};

export interface ComposerSuggestionChip {
  key: string;
  text: string;
  source: 'followup' | 'starter' | 'bank';
  chipId?: string;
}

/**
 * Resolves the Ask composer suggestion rail chips cleanly:
 * 1) When the active thread has a latest non-safety assistant answer, derive chips directly from its
 *    answer-specific suggestedNextQuestions / followUps (never showing career chips on a health thread).
 * 2) Strip any past-date chips (e.g. "October 2025") across all sources.
 * 3) On an empty thread, fall back to safe evergreen starters for the user's top area or member.
 */
export function resolveComposerSuggestionChips(params: {
  messages: readonly AskChatMessage[];
  activeArea: PillarKey | string;
  headerArea?: PillarKey | string | null;
  isViewingMember: boolean;
  isViewingCouple: boolean;
  activeMemberFirstName: string | null;
  language: LanguageCode;
  prioritizedEmptyPrompts: readonly string[];
  askBankChips: ReadonlyArray<{id: string; text: string}>;
  now?: Date;
}): ComposerSuggestionChip[] {
  const now = params.now ?? new Date();
  const lang = params.language;
  const resolvedArea: PillarKey =
    mapAreaStringToPillar(params.headerArea) ??
    mapAreaStringToPillar(params.activeArea) ??
    'dharma';

  const isCleanChip = (txt: string): boolean => {
    const clean = (txt || '').trim();
    if (clean.length < 10) return false;
    if (containsPastDateReference(clean, now)) return false;
    return true;
  };

  // 1) Active conversation: prefer latest non-safety assistant answer's contextual suggestions
  if (params.messages && params.messages.length > 0) {
    for (let i = params.messages.length - 1; i >= 0; i -= 1) {
      const msg = params.messages[i];
      if (msg.role !== 'assistant' || !msg.record) continue;
      const rec = msg.record;
      if (
        rec.safetyKind ||
        rec.safetyResponse ||
        rec.answer?.safetyKind ||
        rec.answer?.safetyResponse
      ) {
        return [];
      }
      const fromV3 = rec.answer?.v3?.helpBeMorePrecise?.suggestedNextQuestions ?? [];
      const fromItems = (rec.answer?.followUpItems ?? []).map((it) => it.question);
      const fromLegacy = rec.answer?.followUpQuestions ?? [];
      const rawCandidates = fromV3.length > 0 ? fromV3 : fromItems.length > 0 ? fromItems : fromLegacy;

      const out: ComposerSuggestionChip[] = [];
      const seen = new Set<string>();
      for (const raw of rawCandidates) {
        const clean = (raw || '').trim();
        if (!isCleanChip(clean)) continue;
        const k = clean.toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k);
        out.push({key: `followup-${out.length}`, text: clean, source: 'followup'});
        if (out.length >= 3) break;
      }
      if (out.length > 0) {
        return out;
      }
      break;
    }
  }

  // 2) Empty thread (or latest turn had no follow-ups): filter out past dates & off-topic career bleed
  const out: ComposerSuggestionChip[] = [];
  const seen = new Set<string>();
  const matchesThreadArea = (txt: string): boolean => {
    const inferred = inferPillarFromQuestionText(txt);
    if (!inferred) return true;
    // Allow same area or neutral; block obvious career chips when thread/area is health
    if (resolvedArea === 'swasthya' && (inferred === 'dharma' || inferred === 'kama')) return false;
    if (resolvedArea === 'kama' && inferred === 'dharma') return false;
    return true;
  };

  for (const p of params.prioritizedEmptyPrompts ?? []) {
    const clean = (p || '').trim();
    if (!isCleanChip(clean) || !matchesThreadArea(clean)) continue;
    const k = clean.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({key: `starter-${out.length}`, text: clean, source: 'starter'});
    if (out.length >= 3) return out;
  }

  for (const chip of params.askBankChips ?? []) {
    const clean = (chip.text || '').trim();
    if (!isCleanChip(clean) || !matchesThreadArea(clean)) continue;
    const k = clean.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({key: chip.id, text: clean, source: 'bank', chipId: chip.id});
    if (out.length >= 3) return out;
  }

  // 3) Safe evergreen starters for the resolved area (member-aware when viewing a member)
  const memberFirst = params.activeMemberFirstName?.trim().split(/\s+/)[0] || '';
  const evergreen =
    params.isViewingMember && memberFirst
      ? lang === 'hi'
        ? [
            `${memberFirst} के लिए अगले कुछ महीनों में सबसे सहायक समय कब है?`,
            `${memberFirst} को इस दौर में किन बातों का ध्यान रखना चाहिए?`,
            `${memberFirst} की दिनचर्या और प्राथमिकताओं के लिए अभी क्या सबसे बेहतर रहेगा?`,
          ]
        : lang === 'hinglish'
          ? [
              `${memberFirst} ke liye agle kuch mahinon mein sabse supportive samay kab hai?`,
              `${memberFirst} ko is daur mein kin baaton ka dhyan rakhna chahiye?`,
              `${memberFirst} ke liye is mahine kaunsa step sabse helpful rahega?`,
            ]
          : [
              `When is ${memberFirst}'s cleanest supportive window over the next few months?`,
              `What should ${memberFirst} watch carefully during this active phase?`,
              `What practical priority helps ${memberFirst} most right now?`,
            ]
      : EVERGREEN_COMPOSER_STARTERS[resolvedArea]?.[lang] ?? EVERGREEN_COMPOSER_STARTERS.dharma[lang];

  for (const eg of evergreen) {
    if (out.length >= 3) break;
    const k = eg.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({key: `evergreen-${out.length}`, text: eg, source: 'starter'});
  }

  return out;
}
