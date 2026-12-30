import crypto from 'crypto';
import type {PillarKey} from '../../src/types/compass.ts';
import type {LanguageCode, SuggestedQuestionsResponse} from '../../src/types/divtara.ts';
import {getGeminiFastModel} from '../ai/config.ts';
import {recordAiUsage} from '../ai/costControl.ts';
import {getPillarLocalizedName} from '../compass/pillars.ts';
import {getIstDateString} from '../daily/ist.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {buildLanguageInstructionBlock, normalizeLanguage} from '../guidance/language.ts';
import {runGeminiFlashLiteJson, type JsonModelCaller} from '../guidance/guideVoice.ts';
import {getUserProfileAdmin} from '../onboarding/service.ts';
import {getOrRebuildPersonalContext} from '../personalContext/service.ts';
import {computeContextHash} from '../personalContext/contextHash.ts';
import {scanTextSafety} from '../packs/safety.ts';
import {listUserOpenLoops} from '../rooms/service.ts';
import {buildLoopDerivedPrompts} from '../../src/lib/loopPrompts.ts';
import {containsPastDateReference} from '../../src/lib/askProfileHelpers.ts';

interface CachedSuggestedDoc {
  id: string;
  uid: string;
  area: PillarKey;
  dateIst: string;
  language: LanguageCode;
  contextHash: string;
  contextLine: string | null;
  questions: string[];
  model: string;
  createdAt: string;
}

const suggestedCacheMemory = new Map<string, CachedSuggestedDoc>();

/**
 * Strict cross-area bleed patterns so questions under one area NEVER drift into another area
 * (e.g. no marriage/partner/relationship questions under Money, no job-switch under Health).
 */
const CROSS_AREA_FORBIDDEN_RE: Record<PillarKey, RegExp> = {
  dharma:
    /\b(marriage|wedding|shaadi|spouse|husband|wife|boyfriend|girlfriend|dating|divorce|romance|in-laws|doctor|surgery|blood pressure)\b/i,
  artha:
    /\b(marriage|wedding|shaadi|spouse|husband|wife|boyfriend|girlfriend|dating|divorce|romance|love life|soulmate|in-laws|doctor|sleep routine)\b/i,
  kama:
    /\b(promotion|appraisal|salary hike|job switch|resign|startup funding|mutual fund|stock market|tax saving|portfolio|emi)\b/i,
  moksha:
    /\b(salary hike|appraisal|stock market|mutual fund|tax saving|wedding date|shaadi)\b/i,
  swasthya:
    /\b(marriage|wedding|shaadi|boyfriend|girlfriend|divorce|salary hike|promotion|job switch|stock market|mutual fund)\b/i,
};

export function containsCrossAreaBleed(question: string, area: PillarKey): boolean {
  const re = CROSS_AREA_FORBIDDEN_RE[area];
  return re ? re.test(question) : false;
}

export function buildContextReasonLine(params: {
  area: PillarKey;
  incomeSources: string[];
  dependents: string[];
  biggestWorries: string[];
  intakeSummary: string[];
  recentMomentLabels: string[];
  language: LanguageCode;
}): string | null {
  const parts: string[] = [];

  if (params.area === 'artha' || params.area === 'dharma') {
    if (params.incomeSources.length > 0) {
      parts.push(params.incomeSources.map((s) => s.toLowerCase()).join(' + '));
    }
    if (params.dependents.length > 0) {
      const depLower = params.dependents.map((d) => d.toLowerCase());
      if (depLower.length === 1 && depLower[0] === 'just me') {
        parts.push('supporting yourself');
      } else {
        parts.push(`${depLower.join(' & ')} depend on you`);
      }
    }
    if (params.area === 'artha' && params.biggestWorries.length > 0) {
      parts.push(`focus on ${params.biggestWorries.slice(0, 2).map((w) => w.toLowerCase()).join(' & ')}`);
    }
  } else {
    if (params.dependents.length > 0 && params.area === 'kama') {
      const depLower = params.dependents.map((d) => d.toLowerCase());
      if (!(depLower.length === 1 && depLower[0] === 'just me')) {
        parts.push(`family responsibilities (${depLower.join(' & ')})`);
      }
    }
    if (params.biggestWorries.length > 0) {
      parts.push(`weighing ${params.biggestWorries.slice(0, 2).map((w) => w.toLowerCase()).join(' & ')}`);
    }
  }

  if (parts.length < 2 && params.intakeSummary.length > 0) {
    parts.push(params.intakeSummary[0]);
  }
  if (parts.length === 0 && params.recentMomentLabels.length > 0) {
    parts.push(`recent ${params.recentMomentLabels[0].toLowerCase()}`);
  }

  if (parts.length === 0) return null;
  const joined = parts.slice(0, 2).join(', ');
  if (params.language === 'hi') {
    return `आपके बताए संदर्भ के अनुसार: ${joined}`;
  }
  if (params.language === 'hinglish') {
    return `Aapne bataya tha: ${joined}`;
  }
  return `Because you said: ${joined}`;
}

const HINGLISH_CHIP_MARKER_RE =
  /\b(kya|kab|kaise|kaun|kaunsa|kaunsi|mera|meri|mere|mujhe|aap|abhi|sahi|samay|mahine|mahina|hafte|hafta|din|karna|karein|chahiye|rahega|rahegi|hoga|hogi|mein|par|ya|aur|shaadi|paise|paisa|rishte|rishta|naukri|kaam|ghar|parivaar|mann|sehat|behtar|zyada|kam|kyun|achha|bura|agle|is|pehle|baad|sambhal|taiyaari)\b/i;

export function matchesSuggestedChipLanguage(question: string, lang: LanguageCode): boolean {
  const q = (question || '').trim();
  if (!q) return false;
  const hasDevanagari = /[\u0900-\u097F]/.test(q);
  if (lang === 'hi') return hasDevanagari;
  if (lang === 'hinglish') return !hasDevanagari && HINGLISH_CHIP_MARKER_RE.test(q);
  return !hasDevanagari;
}

function buildPersonalizedFallbackQuestions(params: {
  area: PillarKey;
  incomeSources: string[];
  dependents: string[];
  biggestWorries: string[];
  language: LanguageCode;
}): string[] {
  const hasBusiness = params.incomeSources.some((s) => /business|freelance/i.test(s));
  const hasSalary = params.incomeSources.some((s) => /salary/i.test(s));
  const hasParentsOrKids = params.dependents.some((d) => /parents|kids/i.test(d));
  const hasDebt = params.biggestWorries.some((w) => /debt/i.test(w));
  const hasSavings = params.biggestWorries.some((w) => /savings/i.test(w));
  const hasBigPurchase = params.biggestWorries.some((w) => /purchase/i.test(w));
  const lang = params.language;

  if (lang === 'hi') {
    if (params.area === 'artha') {
      const out: string[] = [];
      if (hasBusiness) {
        out.push('अगले 3 महीनों में व्यापार बढ़ाने या कीमत तय करने का सबसे अच्छा समय कब है?');
      } else {
        out.push('आने वाले हफ्तों में आय और बचत बेहतर करने का सबसे मजबूत समय कौन सा है?');
      }
      if (hasDebt) out.push('कर्ज़ हल्का करने या रीस्ट्रक्चर करने के लिए कौन सा समय सहयोगी है?');
      if (hasBigPurchase) out.push('क्या इस तिमाही में बड़ी खरीदारी करना ठीक है या थोड़ा रुकना बेहतर रहेगा?');
      const defaults = [
        'अहम निवेश का फैसला लेने के लिए अगला स्थिर समय कब है?',
        'आने वाले किन हफ्तों में बड़े खर्च और कैश फ्लो में सावधानी रखनी चाहिए?',
        'इस महीने कौन सा आर्थिक फैसला आगे बढ़ाऊँ और किसे थोड़ा रोकूँ?',
      ];
      for (const d of defaults) {
        if (out.length >= 4) break;
        if (!out.includes(d)) out.push(d);
      }
      return out.slice(0, 4);
    }
    if (params.area === 'dharma') {
      return [
        hasBusiness
          ? 'आने वाले किन महीनों में नए क्लाइंट या बड़ा काम मिलना सबसे आसान रहेगा?'
          : 'अगले 6 महीनों में नौकरी बदलने या रोल अपग्रेड का सबसे अच्छा समय कब है?',
        'क्या इस महीने प्रमोशन या सैलरी पर बात करना सहयोगी रहेगा?',
        'अगले 90 दिनों में मेरे करियर की गति कैसी रहेगी?',
        'इस हफ्ते काम की किस अहम बातचीत को प्राथमिकता देनी चाहिए?',
      ];
    }
    if (params.area === 'kama') {
      return [
        'इस महीने परिवार के साथ अहम बातचीत के लिए सबसे शांत समय कब है?',
        'आने वाले किन हफ्तों में रिश्तों में अपनापन और स्पष्टता बढ़ेगी?',
        'घर की संवेदनशील बातचीत बिना तनाव के कैसे संभालूँ?',
        'शादी या रिश्ते में अगले कदम के लिए सही समय कब खुल रहा है?',
      ];
    }
    if (params.area === 'moksha') {
      return [
        'अभी मन दो दिशाओं में क्यों खिंचा लग रहा है, और स्पष्टता कब आएगी?',
        'इस हफ्ते एक शांत और पक्का फैसला लेने के लिए कौन सा दिन सबसे अच्छा है?',
        'यह भारी मानसिक दौर मेरे लिए कब हल्का होने लगेगा?',
        'अगले 30 दिनों में मुझे किस एक प्राथमिकता पर पूरा ध्यान देना चाहिए?',
      ];
    }
    return [
      'इस महीने किन दिनों में ऊर्जा थोड़ी कम रह सकती है ताकि मैं आराम तय कर सकूँ?',
      'रूटीन हेल्थ चेकअप या नींद सुधारने के लिए अच्छा समय कब है?',
      'अगले 4 हफ्तों में मेरी ऊर्जा और लय कैसी दिख रही है?',
      'इस हफ्ते अपनी ऊर्जा बचाने के लिए दिनचर्या में क्या छोटा बदलाव करूँ?',
    ];
  }

  if (lang === 'hinglish') {
    if (params.area === 'artha') {
      const out: string[] = [];
      if (hasSalary && hasBusiness) {
        out.push('Kaunse mahine side business badhane ke liye steady rahenge bina salary cashflow par pressure aaye?');
      } else if (hasBusiness) {
        out.push('Agle 3 mahine mein business expand karne ya rates badhane ka best samay kab hai?');
      } else {
        out.push('Aane wale kaunse hafte meri monthly income aur savings badhane ke liye strong hain?');
      }
      if (hasParentsOrKids) {
        out.push('Parivaar ki zimmedariyon ke saath is quarter bade paise ke faisle kaise pace karun?');
      }
      if (hasDebt) {
        out.push('Karz ya EMI jaldi clear karne ke liye mera achha samay kab aa raha hai?');
      }
      if (hasSavings) {
        out.push('Is mahine long-term savings plan shuru karne ke liye kaunse din best hain?');
      }
      if (hasBigPurchase) {
        out.push('Kya is quarter mein badi kharidari karna sahi rahega ya thoda rukna better hai?');
      }
      const defaults = [
        'Important investment decision ke liye mera agla steady samay kab hai?',
        'Aane wale kin hafton mein bade kharch aur cashflow par sambhal kar chalna chahiye?',
        'Is mahine kaunsa paise ka faisla final karun aur kaunsa thoda pause karun?',
      ];
      for (const d of defaults) {
        if (out.length >= 4) break;
        if (!out.includes(d)) out.push(d);
      }
      return out.slice(0, 4);
    }

    if (params.area === 'dharma') {
      const out: string[] = [];
      if (hasBusiness && hasSalary) {
        out.push('Job ke saath apne business par zyada time dene ka sahi samay kab hai?');
      } else if (hasBusiness) {
        out.push('Aane wale kaunse mahine naye clients ya bade projects ke liye sabse strong hain?');
      } else {
        out.push('Agle 6 mahine mein job switch ya role upgrade ka sabse achha samay kab hai?');
      }
      out.push('Kya is mahine promotion ya salary growth par baat karna sahi rahega?');
      out.push('Agle 90 din mein mera career aur kaam ka flow kaisa rahega?');
      out.push('Is hafte ke achhe samay mein kaunsi work baat pehle karni chahiye?');
      return out.slice(0, 4);
    }

    if (params.area === 'kama') {
      const out: string[] = [];
      if (hasParentsOrKids) {
        out.push('Is mahine parivaar ke saath zaroori baat karne ke liye sabse shaant samay kab hai?');
      }
      out.push('Aane wale kaunse hafte mere rishte mein warmth aur clarity badhayenge?');
      out.push('Is hafte ghar ki sensitive baat bina tension ke kaise handle karun?');
      out.push('Shaadi ya rishte ke agle step ke liye achha samay kab khul raha hai?');
      return out.slice(0, 4);
    }

    if (params.area === 'moksha') {
      return [
        'Abhi mera mann do taraf kyun khincha lag raha hai, aur clarity kab aayegi?',
        'Is hafte shaant hokar ek clear faisla lene ke liye kaunsa din best hai?',
        'Yeh bhari mental daur mere liye kab halka hona shuru hoga?',
        'Agle 30 din mein mujhe kis ek cheez par sabse zyada focus karna chahiye?',
      ];
    }

    return [
      'Is mahine kin dinon mein energy kam reh sakti hai jahan mujhe aaram lena chahiye?',
      'Routine health check ya sleep schedule reset karne ka achha samay kab hai?',
      'Agle 4 hafton mein meri energy aur stamina kaisi rahegi?',
      'Is hafte thakan bachane ke liye daily routine mein kya chhota badlaav karun?',
    ];
  }

  if (params.area === 'artha') {
    const out: string[] = [];
    if (hasSalary && hasBusiness) {
      out.push('Which months look steadier to grow my side business without straining my salary cash flow?');
    } else if (hasBusiness) {
      out.push('When is the best window in the next 3 months to expand my business or raise prices?');
    } else {
      out.push('Which upcoming weeks look strongest for improving my monthly income or savings rate?');
    }
    if (hasParentsOrKids) {
      out.push('How should I pace big financial commitments this quarter while supporting my family?');
    }
    if (hasDebt) {
      out.push('When does my timing support restructuring or clearing debt faster?');
    }
    if (hasSavings) {
      out.push('Which days this month are best for setting up a steadier long-term savings plan?');
    }
    if (hasBigPurchase) {
      out.push('Is this quarter a calm window for a big purchase, or should I wait a few months?');
    }
    const defaults = [
      'When is my next steady window for an important investment decision?',
      'Which weeks ahead call for extra caution on cash flow and large expenses?',
      'What financial decision should I lock in this month versus pause until later?',
    ];
    for (const d of defaults) {
      if (out.length >= 4) break;
      if (!out.includes(d)) out.push(d);
    }
    return out.slice(0, 4);
  }

  if (params.area === 'dharma') {
    const out: string[] = [];
    if (hasBusiness && hasSalary) {
      out.push('When is the right timing to put more hours into my business alongside my job?');
    } else if (hasBusiness) {
      out.push('Which months ahead look strongest for signing new clients or pitching bigger work?');
    } else {
      out.push('When are my strongest windows for a job switch or role upgrade over the next 6 months?');
    }
    out.push('Is this month supportive for asking for a promotion or clearer scope at work?');
    out.push('How steady does my work path look over the next 90 days?');
    out.push('What work conversation should I prioritize during this week’s better window?');
    return out.slice(0, 4);
  }

  if (params.area === 'kama') {
    const out: string[] = [];
    if (hasParentsOrKids) {
      out.push('When is the calmest window this month for an important family conversation?');
    }
    out.push('Which upcoming weeks feel most supportive for warming up my closest relationship?');
    out.push('How can I handle a sensitive conversation at home without tension this week?');
    out.push('What timing ahead supports real clarity and ease with the people closest to me?');
    return out.slice(0, 4);
  }

  if (params.area === 'moksha') {
    return [
      'Why does my mind feel pulled in two directions right now, and when does clarity settle?',
      'Which days this week are best for stepping back and making one calm decision?',
      'When does this heavier mental stretch begin to lighten for me?',
      'What single priority deserves my quiet focus over the next 30 days?',
    ];
  }

  // swasthya (Health)
  return [
    'Which days this month look lower-energy so I can pace my workload and rest?',
    'When is a supportive window to schedule a routine health check or reset my sleep rhythm?',
    'How does my energy pattern look over the next 4 weeks?',
    'What small pacing adjustment will protect my stamina most this week?',
  ];
}

export async function getPersonalizedSuggestedQuestions(params: {
  uid: string;
  area: PillarKey;
  language?: LanguageCode;
  now?: Date;
  geminiCaller?: JsonModelCaller;
}): Promise<SuggestedQuestionsResponse> {
  const now = params.now ?? new Date();
  const dateIst = getIstDateString(now);

  const [profile, personalCtx, userLoops] = await Promise.all([
    getUserProfileAdmin(params.uid),
    getOrRebuildPersonalContext(params.uid),
    listUserOpenLoops(params.uid).catch(() => []),
  ]);

  const lang = normalizeLanguage(params.language ?? profile?.language ?? personalCtx.preferredLanguage);
  const area = params.area;
  const areaLabel = getPillarLocalizedName(area, lang);

  // Open-loop-derived prompts ALWAYS come FIRST when active loops exist
  const loopPrompts = buildLoopDerivedPrompts({
    openLoops: userLoops,
    area,
    language: lang,
    maxCount: 2,
  });

  const mergeWithLoopPrompts = (base: string[]): string[] => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const q of [...loopPrompts, ...base]) {
      const k = q.trim().toLowerCase();
      if (!k || seen.has(k)) continue;
      seen.add(k);
      out.push(q.trim());
      if (out.length >= 4) break;
    }
    return out;
  };

  const incomeSources = profile?.incomeSources ?? personalCtx.incomeSources ?? [];
  const dependents = profile?.dependents ?? personalCtx.dependents ?? [];
  const biggestWorries = profile?.biggestWorries ?? personalCtx.biggestWorries ?? [];
  const areaIntakeObj = personalCtx.intakeByPillar?.[area] ?? {};
  const intakeSummary = Object.values(areaIntakeObj)
    .filter((v) => typeof v === 'string' && v.trim().length > 2)
    .slice(0, 3);
  const recentMomentsForArea = (personalCtx.recentMoments ?? [])
    .filter((m) => m.area === area)
    .slice(0, 3);
  const recentMomentLabels = recentMomentsForArea.map((m) => m.eventLabel);
  const recentQuestions = (personalCtx.recentQuestions ?? []).slice(0, 4);

  const contextLine = buildContextReasonLine({
    area,
    incomeSources,
    dependents,
    biggestWorries,
    intakeSummary,
    recentMomentLabels,
    language: lang,
  });

  const contextHash = computeContextHash({
    incomeSources,
    dependents,
    biggestWorries,
    primaryFocus: personalCtx.primaryFocus,
    secondaryFocus: personalCtx.secondaryFocus,
    intakeAnswers: areaIntakeObj,
    unsettledNote: personalCtx.unsettledNote,
    birthDate: profile?.birthDate ?? '',
    birthTime: profile?.birthTime ?? '',
    timeConfidence: profile?.timeConfidence ?? '',
  });
  const cacheId = `${params.uid}_${area}_${dateIst}_${lang}_${contextHash}`;

  // 1) Check in-memory cache (verify language match & zero past dates)
  const memHit = suggestedCacheMemory.get(cacheId);
  if (
    memHit &&
    memHit.questions.length >= 3 &&
    memHit.questions.every((q) => matchesSuggestedChipLanguage(q, lang) && !containsPastDateReference(q, now))
  ) {
    return {
      area,
      areaLabel,
      dateIst,
      language: lang,
      contextLine: memHit.contextLine,
      questions: mergeWithLoopPrompts(memHit.questions),
      source: 'cache',
      model: memHit.model,
    };
  }

  // 2) Check Firestore cache
  try {
    const db = getAdminDb();
    const snap = await db.collection('suggestedQuestionsCache').doc(cacheId).get();
    if (snap.exists) {
      const doc = snap.data() as CachedSuggestedDoc;
      if (
        doc &&
        Array.isArray(doc.questions) &&
        doc.questions.length >= 3 &&
        doc.questions.every((q) => matchesSuggestedChipLanguage(q, lang) && !containsPastDateReference(q, now))
      ) {
        suggestedCacheMemory.set(cacheId, doc);
        return {
          area,
          areaLabel,
          dateIst,
          language: lang,
          contextLine: doc.contextLine ?? contextLine,
          questions: mergeWithLoopPrompts(doc.questions),
          source: 'cache',
          model: doc.model || getGeminiFastModel(),
        };
      }
    }
  } catch {
    // proceed to generation
  }

  // 3) Generate with Gemini Fast model ONLY (never Claude)
  const systemPrompt = [
    `You generate 4 short, natural questions a normal person would ask about ONE specific life area: "${areaLabel}" (${area}).`,
    'STRICT AREA RULE: Every single question MUST belong ONLY to this area.',
    'NEVER mix other areas (for example, NEVER ask about marriage/partner/love when the area is Money or Career; NEVER ask about salary/job switch when the area is Love & Family or Health).',
    'Personalize gently using ONLY the user’s real intake signals provided below (do not invent details they did not give).',
    'Keep each question natural, warm, practical/timing-focused, 7 to 18 words, zero Sanskrit jargon, zero fear language.',
    `TODAY IS ${dateIst}. NEVER mention any past month or past year (such as 2024 or 2025).`,
    buildLanguageInstructionBlock(lang),
    'Return ONLY JSON: {"questions": ["...", "...", "...", "..."]}',
  ].join('\n');

  const userPrompt = JSON.stringify({
    todayDateIst: dateIst,
    area: areaLabel,
    areaKey: area,
    userSignals: {
      incomeSources,
      dependents,
      biggestWorries,
      areaIntake: intakeSummary,
      recentMomentsInThisArea: recentMomentsForArea.map((m) => ({
        event: m.eventLabel,
        outcome: m.outcome,
      })),
      recentQuestionsAsked: recentQuestions,
    },
  });

  const fastModel = getGeminiFastModel();
  const gemRes = await runGeminiFlashLiteJson({
    systemPrompt,
    userPrompt,
    maxOutputTokens: 320,
    geminiSchema: {
      type: 'object',
      properties: {
        questions: {
          type: 'array',
          items: {type: 'string'},
        },
      },
      required: ['questions'],
    },
    geminiCaller: params.geminiCaller,
  });

  if (gemRes.provider === 'gemini' && gemRes.model) {
    recordAiUsage({
      feature: 'suggested_questions',
      provider: 'gemini',
      model: gemRes.model,
      inputTokens: gemRes.inputTokens,
      outputTokens: gemRes.outputTokens,
      uid: params.uid,
    }).catch(() => {});
  }

  const parsedObj =
    gemRes.parsed && typeof gemRes.parsed === 'object'
      ? (gemRes.parsed as Record<string, unknown>)
      : null;
  const rawQuestions = Array.isArray(parsedObj?.questions)
    ? parsedObj.questions.filter((q): q is string => typeof q === 'string')
    : [];

  const validQuestions: string[] = [];
  const seen = new Set<string>();
  for (const q of rawQuestions) {
    const clean = q.replace(/\s+/g, ' ').trim().slice(0, 140);
    if (clean.length < 12) continue;
    if (containsPastDateReference(clean, now)) continue;
    if (!matchesSuggestedChipLanguage(clean, lang)) continue;
    if (containsCrossAreaBleed(clean, area)) continue;
    if (scanTextSafety({question: clean}).length > 0) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    validQuestions.push(clean);
    if (validQuestions.length >= 4) break;
  }

  const usedGemini = validQuestions.length >= 3 && gemRes.provider === 'gemini';
  const fallbacks = buildPersonalizedFallbackQuestions({
    area,
    incomeSources,
    dependents,
    biggestWorries,
    language: lang,
  });
  for (const fb of fallbacks) {
    if (validQuestions.length >= 4) break;
    const key = fb.toLowerCase();
    if (!seen.has(key) && !containsCrossAreaBleed(fb, area)) {
      seen.add(key);
      validQuestions.push(fb);
    }
  }

  const finalQuestions = validQuestions.slice(0, 4);
  const modelUsed = gemRes.model || fastModel;

  const cacheDoc: CachedSuggestedDoc = {
    id: cacheId,
    uid: params.uid,
    area,
    dateIst,
    language: lang,
    contextHash,
    contextLine,
    questions: finalQuestions,
    model: modelUsed,
    createdAt: now.toISOString(),
  };

  suggestedCacheMemory.set(cacheId, cacheDoc);
  try {
    const db = getAdminDb();
    await db.collection('suggestedQuestionsCache').doc(cacheId).set(cacheDoc, {merge: true});
  } catch {
    // memory cache still serves
  }

  return {
    area,
    areaLabel,
    dateIst,
    language: lang,
    contextLine,
    questions: mergeWithLoopPrompts(finalQuestions),
    source: usedGemini ? 'gemini_fast' : 'fallback',
    model: modelUsed,
  };
}

export async function deleteUserSuggestedCache(uid: string): Promise<void> {
  for (const [key, doc] of suggestedCacheMemory.entries()) {
    if (doc.uid === uid) suggestedCacheMemory.delete(key);
  }
  try {
    const db = getAdminDb();
    const snap = await db
      .collection('suggestedQuestionsCache')
      .where('uid', '==', uid)
      .get();
    for (const doc of snap.docs) {
      await doc.ref.delete();
    }
  } catch {
    // ignore
  }
}

export function resetSuggestedQuestionsCacheForTest(): void {
  suggestedCacheMemory.clear();
}
