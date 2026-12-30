import {Type} from '@google/genai';
import type {ChartFact} from '../../src/types/chart.ts';
import type {ContentBundle, PlaybookRow, TarotRow} from '../../src/types/content.ts';
import type {LanguageCode, SituationKey} from '../../src/types/divtara.ts';
import type {
  AstroNote,
  PackOption,
  PackPlanContent,
  PackStep,
  SafetyFlag,
} from '../../src/types/pack.ts';
import {
  AiDailyCapError,
  MAX_PLAN_OUTPUT_TOKENS,
  assertAiDailyCapAvailable,
  detectPlaceholderArtifacts,
  recordAiUsage,
} from '../ai/costControl.ts';
import {buildSeedContentBundle} from '../content/seedData.ts';
import {getIntakeQuestionsForSituation} from '../content/store.ts';
import {
  DEFAULT_CLAUDE_MODEL,
  DEFAULT_GEMINI_FAST_MODEL,
  getClaudeModel,
} from '../ai/config.ts';
import {
  buildGuideVoiceSystemPrompt,
  formatChartTimingSummaryForGuide,
  formatIntakeAnswersLines,
  isConcreteStep,
  runClaudePracticalJson,
  validatePlanGuidanceStructure,
  type JsonModelCaller,
} from '../guidance/guideVoice.ts';
import {buildLanguageInstructionBlock, normalizeLanguage} from '../guidance/language.ts';
import type {PackSafetyRewriter} from './safety.ts';

export const CLAUDE_PLAN_MODEL = DEFAULT_CLAUDE_MODEL;
export const GEMINI_PLAN_MODEL = DEFAULT_GEMINI_FAST_MODEL;

export interface PlanWriterInput {
  situation: SituationKey;
  situationLabel: string;
  userStatus: string;
  contextPairs: {question: string; answer: string; chip: string}[];
  intakeAnswers?: Record<string, string>;
  chartFacts?: Record<string, ChartFact>;
  bundle?: ContentBundle;
  userNote: string;
  astroNotes: AstroNote[];
  playbook: PlaybookRow;
  tarotCard: TarotRow;
  language?: LanguageCode;
  personalContextSummary?: Record<string, unknown> | null;
}

export interface PlanWriterResult {
  plan: PackPlanContent;
  writerProvider: string;
  warning: string | null;
}

export interface PlanWriterModelHooks {
  claudeCaller?: JsonModelCaller;
  claudeFastCaller?: JsonModelCaller;
  /** Deprecated: kept only for signature compatibility; Clarity Pack practical plans NEVER call Gemini. */
  geminiCaller?: JsonModelCaller;
}

export type PlanWriterHook = (input: PlanWriterInput) => Promise<PlanWriterResult>;

const GEMINI_PLAN_SCHEMA: Record<string, unknown> = {
  type: Type.OBJECT,
  properties: {
    headline: {type: Type.STRING},
    whatIsHappening: {type: Type.ARRAY, items: {type: Type.STRING}},
    whatTimingSupports: {type: Type.ARRAY, items: {type: Type.STRING}},
    options: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: {type: Type.STRING},
          summary: {type: Type.STRING},
          upside: {type: Type.STRING},
          tradeOff: {type: Type.STRING},
          whoItSuits: {type: Type.STRING},
        },
        required: ['title', 'summary', 'upside', 'tradeOff', 'whoItSuits'],
      },
    },
    sevenDayPlan: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          dayLabel: {type: Type.STRING},
          text: {type: Type.STRING},
        },
        required: ['dayLabel', 'text'],
      },
    },
    whatToAvoid: {type: Type.ARRAY, items: {type: Type.STRING}},
    whenToTalkToGuide: {type: Type.STRING},
    checkInQuestion: {type: Type.STRING},
  },
  required: [
    'headline',
    'whatIsHappening',
    'whatTimingSupports',
    'options',
    'sevenDayPlan',
    'whatToAvoid',
    'whenToTalkToGuide',
    'checkInQuestion',
  ],
};

function cleanString(value: unknown, fallback: string, maxLen = 280): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.trim().replace(/\s+/g, ' ');
  if (!cleaned) return fallback;
  if (cleaned.length <= maxLen) return cleaned;
  const sliced = cleaned.slice(0, maxLen);
  // Prefer complete sentence boundary inside budget
  const lastStop = Math.max(sliced.lastIndexOf('. '), sliced.lastIndexOf('! '), sliced.lastIndexOf('? '));
  if (lastStop >= Math.floor(maxLen * 0.5)) {
    return sliced.slice(0, lastStop + 1).trim();
  }
  const lastSpace = sliced.lastIndexOf(' ');
  const trimmed = (lastSpace > 0 ? sliced.slice(0, lastSpace) : sliced)
    .replace(/[\s=:,;+\-/–—]+$/g, '')
    .trim();
  return trimmed || fallback;
}

function buildPlanWriterUserPrompt(
  input: PlanWriterInput,
  bundle: ContentBundle
): string {
  const lang = normalizeLanguage(input.language);
  const intakeQs = getIntakeQuestionsForSituation(bundle, input.situation);
  const intakeLines = formatIntakeAnswersLines(input.intakeAnswers, intakeQs);
  const timingSummary = formatChartTimingSummaryForGuide(input.chartFacts ?? {}, lang);

  const lines = [
    `TARGET OUTPUT LANGUAGE: ${lang}`,
    `SITUATION: ${input.situationLabel} (stage: ${input.userStatus || 'current'})`,
    'USER REAL-LIFE CONTEXT (facts come first):',
    ...input.contextPairs.map((p) => `- ${p.question} ${p.answer}`),
  ];

  if (intakeLines.length > 0) {
    lines.push(
      '',
      'USER DEEPER INTAKE ANSWERS (echo their exact role, numbers, constraints, and deadline):',
      ...intakeLines
    );
  }

  if (input.userNote.trim()) {
    lines.push(`- User note: ${input.userNote.trim()}`);
  }

  if (input.personalContextSummary) {
    lines.push(
      '',
      'DERIVED PERSONAL CONTEXT (Life Compass ratings, unsettled focus, recent wellness trend — cite calmly where relevant):',
      JSON.stringify(input.personalContextSummary, null, 2)
    );
  }

  if (timingSummary.lines.length > 0) {
    lines.push(
      '',
      'VERIFIED CHART TIMING FACTS (cite exact period names & end dates ONLY from these lines; zero jargon):',
      ...timingSummary.lines.map((l) => `- ${l}`)
    );
  }

  lines.push(
    '',
    'GROUNDED CHART NOTES (plain words only):',
    ...input.astroNotes.map((n, i) => `${i + 1}. [${n.theme}] ${n.text}`),
    '',
    `PRACTICE PLAYBOOK (coach type: ${input.playbook.coach_type}):`,
    `- Step 1: ${input.playbook.step_1} (${input.playbook.due_1})`,
    `- Step 2: ${input.playbook.step_2} (${input.playbook.due_2})`,
    `- Step 3: ${input.playbook.step_3} (${input.playbook.due_3})`,
    `- Ongoing practice: ${input.playbook.practice}`,
    '',
    'REFLECTION THEME (weave gently into perspective, never call it tarot):',
    `- Theme: ${input.tarotCard.card}`,
    `- Prompt: ${input.tarotCard.reflection}`,
    '',
    'STRICT GROUNDING RULE: Personal facts (job offer, years of experience, salary, partner, children, health) may ONLY come from the USER REAL-LIFE CONTEXT, USER DEEPER INTAKE ANSWERS, or User note above. If none of those mention a job offer, recruiter, or years of experience, DO NOT invent an external offer, recruiter email, fixed/variable breakup, or years of experience — keep options and 7-day steps focused on chart timing and practical preparation.',
    'Write this Clarity Pack in Divyantar’s direct, warm, practical Indian-context guide voice following all 6 parts. Every step in sevenDayPlan MUST include a concrete script line in quotes, number to check, person to ask, or date. Return ONLY valid JSON.'
  );
  return lines.join('\n');
}

/**
 * Deterministic fallback plan written in Divyantar's direct, concrete 6-part guide voice.
 * Uses the user's own intake answers, verified chartFacts timing, and Indian-context scripts/numbers.
 */
export function buildFallbackPackPlan(input: PlanWriterInput): PackPlanContent {
  const lang = normalizeLanguage(input.language);
  const intake = input.intakeAnswers ?? {};
  const timing = formatChartTimingSummaryForGuide(input.chartFacts ?? {}, lang);
  const factsLine = input.contextPairs
    .map((p) => p.chip || p.answer)
    .filter(Boolean)
    .join(', ');

  const userFactSource = [
    input.userNote,
    ...Object.values(intake),
    ...input.contextPairs.map((p) => `${p.answer} ${p.chip}`),
  ]
    .filter(Boolean)
    .join(' ');
  const hasExplicitOffer = Boolean(
    intake.offer_improves?.trim() ||
      intake.notice_period?.trim() ||
      /\b(offer|recruiter|counter.?offer|resign|switch|new\s+role|ctc)\b/i.test(userFactSource)
  );
  const isCareer = input.situation === 'career';
  const isCareerWithOffer = isCareer && hasExplicitOffer;

  if (lang === 'hinglish') {
    const deadlineLabel = intake.decision_deadline?.trim() || 'is hafte ke end';
    const dependents = intake.income_dependents?.trim() || 'aapke monthly fixed kharche';
    const noticePeriod = intake.notice_period?.trim() || 'notice period';
    const roleYears = intake.current_role_years?.trim();
    const outcome90 = intake.outcome_90_days?.trim() || 'clear role aur steady growth';

    const timingArr =
      timing.lines.length > 0
        ? timing.lines.slice(0, 3)
        : [
            'Abhi ka timing jaldi faisle ke bajay written clarity aur steady preparation ko support karta hai.',
          ];

    return {
      headline: isCareerWithOffer
        ? `${deadlineLabel} se pehle fixed pay aur written role confirm karein.`
        : isCareer
          ? `Apne agle 90 din ke career steps ko timing ke saath align karein.`
          : `Apne ${input.situationLabel.toLowerCase()} decision ke liye exact numbers aur ek seedhi baat.`,
      whatIsHappening: [
        roleYears
          ? `Aapke paas ${roleYears} ka solid experience hai${factsLine ? ` (${factsLine})` : ''} — isliye yeh guesswork nahi, ek practical trade-off hai.`
          : factsLine
            ? `Abhi aapki real-life situation clear hai: ${factsLine}.`
            : `Abhi hum aapki chart timing aur ${input.situationLabel.toLowerCase()} priorities se shuru kar rahe hain.`,
        `Kyunki ${dependents} aapki stability par depend karte hain, verbal promises ke bajay written clarity sabse zaroori hai.`,
        `Is hafte ka har step aapke 90-day goal (${outcome90}) ko direct support karega.`,
      ],
      whatTimingSupports: timingArr,
      options: [
        {
          title: isCareerWithOffer
            ? 'Fixed CTC aur notice buyout verify karke naya offer accept karein'
            : isCareer
              ? 'Apni agle 90 din ki role priorities aur measurable milestones lock karein'
              : 'Leading option ko ek written, time-boxed commitment ke saath test karein',
          summary: isCareerWithOffer
            ? `Offer tabhi lock karein jab monthly in-hand fixed pay, ${noticePeriod} buyout, aur team stability 2 logon se confirm ho jaye.`
            : isCareer
              ? 'Agle mahine ke supportive window ke liye apna kaam, skills aur 2 target outcomes paper par clear karein.'
              : 'Permanent change karne se pehle exact rupees, time aur review date paper par set karein.',
          upside: 'Vague confusion ki jagah 7 din mein clear proof milta hai.',
          tradeOff: 'Shuru ke 90 din mein thoda extra adjustment aur focus effort lagega.',
          whoItSuits: `Aapke liye sahi hai, agar aap bina guesswork ke steady progress chahte hain.`,
        },
        {
          title: isCareer
            ? 'Current manager se written role aur pay revision maangein'
            : '30 se 60 din ka chhota reversible trial chalayein',
          summary: isCareer
            ? 'Apna benchmark shaanti se saamne rakhein aur 48 ghante mein email par clear timeline maangein.'
            : 'Apna current base safe rakhte hue naye option ko chhote scale par real life mein test karein.',
          upside: 'Existing stability aur peace bana rehta hai, bina unnecessary risk ke.',
          tradeOff: 'Immediate jump thoda chhota ho sakta hai ya timeline khinch sakti hai.',
          whoItSuits: 'Aapke liye sahi hai, agar leadership reliable hai aur 60 din mein written date de deti hai.',
        },
        {
          title: '5 din ka decision extension maangkar 2 reference checks karein',
          summary: 'Jaldi haan ya na bolne se pehle 2 insiders se ground reality aur daily work culture check karein.',
          upside: 'Galat team ya hidden stress mein phasne ka risk kam ho jata hai.',
          tradeOff: 'HR ya doosri party thoda jaldi reply maang sakti hai, par serious log thoughtful decision respect karte hain.',
          whoItSuits: 'Aapke liye sahi hai, agar aapne abhi tak ground-level reality verify nahi ki hai.',
        },
      ],
      sevenDayPlan: [
        {
          id: 'step_1',
          dayLabel: 'Day 1',
          text: isCareerWithOffer
            ? `Aaj ${deadlineLabel} se pehle recruiter ya key person ko seedha mail bhejein: "Decision confirm karne se pehle kya aap fixed monthly in-hand aur ${noticePeriod} terms writing mein share kar sakte hain?"`
            : `Aaj ek page par apne agle 90 din ke 2 sabse zaroori goals aur unki review date (${deadlineLabel}) likhein.`,
          done: false,
        },
        {
          id: 'step_2',
          dayLabel: 'Day 2',
          text: 'Apne mentor ya key person ke saath 20-minute baat book karein aur poochhein: "Agle 90 din ke liye kaunsa ek step sabse bada farq laayega?"',
          done: false,
        },
        {
          id: 'step_3',
          dayLabel: 'Days 3–4',
          text: 'LinkedIn ya network mein 2 aise logon ko message karein jo yeh path jee chuke hain: "Pehle 6 mahine mein sabse bada surprise ya challenge kya tha?"',
          done: false,
        },
        {
          id: 'step_4',
          dayLabel: 'Day 5',
          text: `Aaj raat ek two-column sheet banayein aur dono options ka monthly post-tax in-hand, weekly hours aur ${dependents} ke baad 6 mahine ka liquid buffer compare karein.`,
          done: false,
        },
        {
          id: 'step_5',
          dayLabel: 'Days 6–7',
          text: `Saare written replies ko apne 90-day goal (${outcome90}) se milayein aur ${deadlineLabel} se 4 ghante pehle clear yes ya no mail bhej dein.`,
          done: false,
        },
      ],
      whatToAvoid: [
        'Bina dated email ya written letter ke sirf verbal promises par bharosa karna.',
        'Sirf headline CTC dekhna aur monthly post-tax in-hand ya variable risk ignore karna.',
        'Raat ko thakan mein ya 5 alag logon ki contradictory advice sunkar jaldi faisla lena.',
      ],
      whenToTalkToGuide: `Agar ${deadlineLabel} se pehle aapko mixed ya vague reply mile, ya dono options 15% ke andar close lag rahe hon, toh Divyantar guide ke saath 20-minute private call book karein.`,
      checkInQuestion: 'Day 7 par kis ek written number ya conversation ne aapka decision sabse zyada clear kiya?',
    };
  }

  if (lang === 'hi') {
    const deadlineLabel = intake.decision_deadline?.trim() || 'इस सप्ताह के अंत';
    const dependents = intake.income_dependents?.trim() || 'आपके मासिक नियमित खर्च';
    const noticePeriod = intake.notice_period?.trim() || 'नोटिस पीरियड';
    const outcome90 = intake.outcome_90_days?.trim() || 'स्पष्ट भूमिका और स्थिर प्रगति';

    const timingArr =
      timing.lines.length > 0
        ? timing.lines.slice(0, 3)
        : [
            'अभी का समय जल्दबाज़ी के बजाय लिखित स्पष्टता और संतुलित तैयारी का समर्थन करता है।',
          ];

    return {
      headline: isCareerWithOffer
        ? `${deadlineLabel} से पहले फिक्स्ड सैलरी और लिखित भूमिका की पुष्टि करें।`
        : isCareer
          ? `अगले 90 दिनों के करियर कदमों को अपने समय के साथ संरेखित करें।`
          : `अपने निर्णय के लिए स्पष्ट आंकड़े और एक सीधी बातचीत।`,
      whatIsHappening: [
        factsLine
          ? `अभी आपकी वास्तविक स्थिति स्पष्ट है: ${factsLine} — यह अनुमान नहीं, व्यावहारिक तुलना का समय है।`
          : `हम आपकी कुंडली के समय और ${input.situationLabel} की प्राथमिकताओं से शुरुआत कर रहे हैं।`,
        `चूँकि ${dependents} आपकी मासिक स्थिरता पर निर्भर करते हैं, इसलिए मौखिक आश्वासन के बजाय लिखित पुष्टि ज़रूरी है।`,
        `इस सप्ताह का हर कदम आपके 90-दिन के लक्ष्य (${outcome90}) के अनुरूप होना चाहिए।`,
      ],
      whatTimingSupports: timingArr,
      options: [
        {
          title: isCareerWithOffer
            ? 'फिक्स्ड वेतन और नोटिस शर्तें जांचकर नया ऑफ़र स्वीकार करें'
            : 'मुख्य विकल्प को लिखित शर्तों और तय समय-सीमा के साथ परखें',
          summary: isCareerWithOffer
            ? `अंतिम सहमति तभी दें जब मासिक इन-हैंड वेतन, ${noticePeriod} और वास्तविक अपेक्षाएँ लिखित रूप में स्पष्ट हों।`
            : 'अंतिम कदम से पहले प्रमुख लक्ष्य, समय-सीमा और समीक्षा तारीख कागज़ पर स्पष्ट लिखें।',
          upside: 'अगले 7 दिनों में अनिश्चितता की जगह ठोस प्रमाण मिल जाता है।',
          tradeOff: 'शुरुआती 90 दिनों में नए माहौल में ढलने के लिए अतिरिक्त ऊर्जा लगेगी।',
          whoItSuits: `आपके लिए उपयुक्त है, यदि आप अनुमान के बजाय लिखित स्पष्टता चाहते हैं।`,
        },
        {
          title: isCareerWithOffer
            ? 'वर्तमान मैनेजर से लिखित भूमिका और वेतन संशोधन पूछें'
            : '30 से 60 दिनों का सुरक्षित छोटा परीक्षण करें',
          summary: 'अपनी बात शांति से रखें और 48 घंटे में स्पष्ट समय-सीमा और प्रतिबद्धता पूछें।',
          upside: 'वर्तमान स्थिरता और भरोसेमंद संबंध सुरक्षित रहते हैं।',
          tradeOff: 'तत्काल बदलाव थोड़ा धीमा या सीमित हो सकता है।',
          whoItSuits: 'आपके लिए उपयुक्त है, यदि वर्तमान आधार भरोसेमंद है और आप कम जोखिम में आगे बढ़ना चाहते हैं।',
        },
        {
          title: '5 दिन का समय माँगकर 2 लोगों से जमीनी जानकारी लें',
          summary: 'हाँ या ना कहने से पहले 2 अनुभवी लोगों से वास्तविक परिस्थितियों की जांच करें।',
          upside: 'जल्दबाज़ी में गलत कदम उठाने का जोखिम कम होता है।',
          tradeOff: 'निर्णय में कुछ दिन और लगेंगे, पर सोच-समझकर लिया गया कदम ज़्यादा सुरक्षित होता है।',
          whoItSuits: 'आपके लिए उपयुक्त है, यदि आपने अभी तक जमीनी स्थिति की पुष्टि नहीं की है।',
        },
      ],
      sevenDayPlan: [
        {
          id: 'step_1',
          dayLabel: 'दिन 1',
          text: isCareerWithOffer
            ? `आज ${deadlineLabel} से पहले HR या संबंधित व्यक्ति को ईमेल भेजें: "अंतिम निर्णय से पहले क्या आप फिक्स्ड मासिक सैलरी और ${noticePeriod} की शर्तें लिखित में साझा कर सकते हैं?"`
            : `आज एक पृष्ठ पर अगले 90 दिनों के 2 मुख्य लक्ष्य और उनकी समीक्षा तारीख (${deadlineLabel}) लिखें।`,
          done: false,
        },
        {
          id: 'step_2',
          dayLabel: 'दिन 2',
          text: 'अपने मैनेजर या मुख्य व्यक्ति के साथ 20 मिनट की बातचीत तय करें और पूछें: "अगले 90 दिनों के लिए हम कौन-सी लिखित समय-सीमा तय कर सकते हैं?"',
          done: false,
        },
        {
          id: 'step_3',
          dayLabel: 'दिन 3–4',
          text: 'इस रास्ते पर चल चुके 2 लोगों को संदेश भेजें और पूछें: "पहले 6 महीनों में सबसे बड़ा अनुभव या चुनौती क्या रही?"',
          done: false,
        },
        {
          id: 'step_4',
          dayLabel: 'दिन 5',
          text: `आज रात एक कागज़ पर दो कॉलम बनाकर दोनों विकल्पों की मासिक इन-हैंड आय, साप्ताहिक समय और ${dependents} के बाद 6 महीने की बचत की तुलना करें।`,
          done: false,
        },
        {
          id: 'step_5',
          dayLabel: 'दिन 6–7',
          text: `सभी लिखित उत्तरों को अपने 90-दिन के लक्ष्य (${outcome90}) से मिलाएं और ${deadlineLabel} से 4 घंटे पहले स्पष्ट हाँ या ना का ईमेल भेजें।`,
          done: false,
        },
      ],
      whatToAvoid: [
        'बिना तारीख वाले ईमेल या लिखित पुष्टि के केवल मौखिक वादे पर भरोसा करना।',
        'मासिक इन-हैंड वेतन और खर्चों के बजाय केवल बड़े कुल आंकड़ों को देखना।',
        'रात की थकान में या पाँच अलग-अलग राय सुनकर जल्दबाज़ी में निर्णय लेना।',
      ],
      whenToTalkToGuide: `यदि ${deadlineLabel} से पहले मिला उत्तर अस्पष्ट हो या दोनों विकल्प बहुत करीब लगें, तो दिव्यांतर गाइड के साथ 20 मिनट की निजी कॉल बुक करें।`,
      checkInQuestion: 'दिन 7 पर किस एक लिखित आंकड़े या बातचीत ने आपका रास्ता सबसे ज़्यादा स्पष्ट किया?',
    };
  }

  const roleYears = intake.current_role_years?.trim();
  const offerImproves = intake.offer_improves?.trim();
  const noticePeriod = intake.notice_period?.trim();
  const dependents = intake.income_dependents?.trim();
  const deadline = intake.decision_deadline?.trim();
  const alreadyTried = intake.already_tried?.trim();
  const constraint = intake.biggest_constraint?.trim();
  const outcome90 = intake.outcome_90_days?.trim();

  // 1) What we see in your life now
  const line1Parts: string[] = [];
  if (roleYears) {
    line1Parts.push(`You bring ${roleYears} of real experience`);
  } else if (factsLine) {
    line1Parts.push(`Right now your real facts are clear: ${factsLine}`);
  } else {
    line1Parts.push(`We are starting from your real-life footing in ${input.situationLabel.toLowerCase()}`);
  }
  if (offerImproves) {
    line1Parts.push(`with a move that mainly improves ${offerImproves.toLowerCase()}`);
  }
  if (deadline) {
    line1Parts.push(`and a decision deadline of ${deadline}`);
  }
  const line1 = `${line1Parts.join(', ')}.`;

  const line2Parts: string[] = [];
  if (dependents) {
    line2Parts.push(`With ${dependents} relying on your monthly cash flow`);
  } else if (constraint) {
    line2Parts.push(`With ${constraint.toLowerCase()} as your main constraint right now`);
  } else {
    line2Parts.push('Because this decision affects both your day-to-day peace and next 12 months');
  }
  if (noticePeriod) {
    line2Parts.push(`and a ${noticePeriod} notice window to manage`);
  }
  const line2 = `${line2Parts.join(' ')}, verified numbers and written commitments matter far more than optimism.`;

  const line3 = outcome90
    ? `${alreadyTried ? `You have already tried: ${alreadyTried}. ` : ''}Everything this week should serve your 90-day target: ${outcome90}.`
    : alreadyTried
      ? `You have already tried: ${alreadyTried}. This week focuses on getting written clarity instead of repeating the same conversation.`
      : 'This week focuses on replacing open-ended doubt with one written number, one direct conversation, and a calm decision date.';

  const whatIsHappening: [string, string, string] = [line1, line2, line3];

  // 2) What the timing supports (strictly from chartFacts)
  const whatTimingSupports: string[] = [];
  if (timing.currentMainLabel && timing.currentSubLabel) {
    whatTimingSupports.push(
      `${timing.currentMainLabel}; ${timing.currentSubLabel}. This pairing favours building higher-ownership footing on proven skill rather than jumping blindly.`
    );
  } else if (timing.currentMainLabel) {
    whatTimingSupports.push(
      `${timing.currentMainLabel}. Steady preparation and verified commitments pay off better than hurried leaps right now.`
    );
  }
  const transitLine = timing.lines.find(
    (l) => l.startsWith('Jupiter is') || l.startsWith('Saturn is')
  );
  if (transitLine) {
    whatTimingSupports.push(transitLine);
  } else if (input.astroNotes[0]?.text) {
    whatTimingSupports.push(input.astroNotes[0].text);
  }
  if (timing.nextSubLabel) {
    whatTimingSupports.push(
      `${timing.nextSubLabel} — use the coming weeks to lock clean terms before that shift.`
    );
  }
  if (whatTimingSupports.length === 0) {
    whatTimingSupports.push(
      'Your current timing supports verifying facts in writing first, then committing on a clear calendar date.'
    );
  }

  // 3) Your real options (strictly grounded: never invent a job offer/recruiter if user didn't mention one)
  const options: [PackOption, PackOption, PackOption] = isCareerWithOffer
    ? [
        {
          title: 'Accept the external move after verifying fixed CTC & notice terms',
          summary: `Lock the offer only after confirming monthly in-hand fixed pay${noticePeriod ? `, ${noticePeriod} notice buyout/joining date` : ''}, and team stability with 2 insiders.`,
          upside: `Captures the ${offerImproves ? offerImproves.toLowerCase() : 'growth'} upside cleanly instead of waiting another appraisal cycle.`,
          tradeOff:
            'Higher first-90-day ramp pressure and probation risk while settling into a new team.',
          whoItSuits: `You, if fixed monthly in-hand easily covers ${dependents || 'all fixed commitments'} without relying on variable bonus or paper ESOPs.`,
        },
        {
          title: 'Stay and ask your current manager for a dated written role/pay upgrade',
          summary:
            'Put your external benchmark calmly on the table and ask for a written email committing role scope, band, and effective month.',
          upside:
            'Preserves existing goodwill, predictable work hours, and zero transition friction.',
          tradeOff:
            'Usually yields a smaller immediate raise and risks slipping if leadership freezes budgets.',
          whoItSuits:
            'You, if your current leadership is reliable and puts a firm promotion or pay revision date within 60 days in writing.',
        },
        {
          title: 'Ask for a 5-day decision extension to run 2 reference checks',
          summary:
            'Buy brief breathing room to check team attrition, manager style, and true role scope before signing or declining.',
          upside: 'Eliminates guesswork and prevents resigning into an unstable team.',
          tradeOff:
            'Recruiters may push back briefly, though serious employers respect thoughtful senior hires.',
          whoItSuits:
            'You, if you have not yet verified the new manager’s track record or the company’s 18-month runway.',
        },
      ]
    : [
        {
          title: 'Test the leading path with one written, time-boxed commitment',
          summary:
            'Set exact numbers, boundaries, and a review date before making a permanent change.',
          upside: 'Turns vague stress into verifiable proof within 7 days.',
          tradeOff: 'Requires asking one direct question you may have been holding back.',
          whoItSuits: `You, if ${constraint ? `protecting your ${constraint.toLowerCase()} constraint` : 'protecting your downside'} matters more than rushing a verdict.`,
        },
        {
          title: 'Run a 30-to-60-day reversible trial first',
          summary:
            'Keep your current base intact while testing the new rhythm, arrangement, or role at smaller scale.',
          upside: 'Shows how the new path feels in real life before burning bridges.',
          tradeOff: 'Takes slightly more coordination over the next 4 to 8 weeks.',
          whoItSuits:
            'You, if you are torn between stability and change and want lived evidence first.',
        },
        {
          title: 'Hold your current footing and set a firm 60-day decision date',
          summary:
            'Pause reactive decisions this month, fix the biggest immediate drain, and schedule a clear date to decide.',
          upside: 'Stops fatigue-driven choices and lets facts catch up with emotion.',
          tradeOff: 'Keeps the larger question open briefly while you steady your routine.',
          whoItSuits:
            'You, if exhaustion or outside pressure is currently louder than your own clarity.',
        },
      ];

  // 4) This week (5 concrete steps — never invent HR/offer scripts unless the user actually stated an offer)
  const deadlineLabel = deadline || 'the end of this week';
  const sevenDayPlan: [PackStep, PackStep, PackStep, PackStep, PackStep] = isCareerWithOffer
    ? [
        {
          id: 'step_1',
          dayLabel: 'Day 1',
          text: `Email the hiring recruiter today: "Thanks for the offer — before I confirm by ${deadlineLabel}, could you share the exact fixed vs variable monthly breakup and confirm ${noticePeriod || 'my notice period'} / buyout terms in writing?"`,
          done: false,
        },
        {
          id: 'step_2',
          dayLabel: 'Day 2',
          text: `Book a 20-minute 1:1 with your current manager and ask directly: "I am weighing a strong external offer. Can we confirm in email within 48 hours whether a role and band revision is realistic this cycle?"`,
          done: false,
        },
        {
          id: 'step_3',
          dayLabel: 'Days 3–4',
          text: 'Message 2 current or former employees of the target team on LinkedIn asking: "How predictable are leadership priorities, work hours, and variable payouts on this team?"',
          done: false,
        },
        {
          id: 'step_4',
          dayLabel: 'Day 5',
          text: `Open a two-column sheet comparing monthly post-tax fixed in-hand of both options against ${dependents || 'your monthly EMI, rent, and family commitments'} plus 6 months of liquid emergency buffer.`,
          done: false,
        },
        {
          id: 'step_5',
          dayLabel: 'Days 6–7',
          text: `Review both written replies against your 90-day goal (${outcome90 || 'higher ownership with steady monthly cash flow'}) and send your clear yes/no email 4 hours before ${deadlineLabel}.`,
          done: false,
        },
      ]
    : [
        {
          id: 'step_1',
          dayLabel: 'Day 1',
          text: `Write a one-page two-column table today listing the exact cost, weekly hours, and biggest downside of your top two priorities before ${deadlineLabel}.`,
          done: false,
        },
        {
          id: 'step_2',
          dayLabel: 'Day 2',
          text: `Message one trusted person involved and book 25 minutes this week: "I want us to be aligned on our next 90 days — can we talk calmly for 25 minutes on Thursday evening?"`,
          done: false,
        },
        {
          id: 'step_3',
          dayLabel: 'Days 3–4',
          text: 'Speak to 2 people who have actually lived the path you are considering in the last 2 years and ask each: "What surprised you most in the first 6 months?"',
          done: false,
        },
        {
          id: 'step_4',
          dayLabel: 'Day 5',
          text: `Check your liquid cash buffer in exact rupees today to confirm how many months of fixed expenses${dependents ? ` (${dependents})` : ''} stay untouched under each option.`,
          done: false,
        },
        {
          id: 'step_5',
          dayLabel: 'Days 6–7',
          text: `Put a firm decision date on your calendar (${deadline || 'within 14 days'}) and write down the 2 non-negotiable conditions that make your choice a clear yes.`,
          done: false,
        },
      ];

  // 5) What to watch
  const whatToAvoid = isCareerWithOffer
    ? [
        'Accepting a verbal counter-offer from your current employer without a dated promotion or salary letter.',
        'Comparing gross headline CTC instead of monthly fixed in-hand after tax and deductions.',
        `Resigning before checking ${noticePeriod || 'notice buyout'} rules, bonus clawbacks, and team attrition.`,
      ]
    : [
        'Making an irreversible commitment late at night when fatigue is loudest.',
        'Relying on verbal assurances instead of written dates, numbers, or clear agreements.',
        'Collecting five conflicting opinions instead of testing one real-world fact this week.',
      ];

  // 6) When to talk to a guide
  const whenToTalkToGuide = isCareerWithOffer
    ? `Book an optional 30-minute call with a Divyantar guide before ${deadlineLabel} if your current manager gives a verbal counter-offer or if two choices sit close together and you want to compare 2-year timing.`
    : `Book an optional 30-minute call with a Divyantar guide once you finish Day 2's conversation if the reply feels vague or leaves you split between two close options.`;

  return {
    headline: isCareerWithOffer
      ? `Verify fixed pay and written scope before ${deadlineLabel}.`
      : `Clear numbers and one direct conversation for your ${input.situationLabel.toLowerCase()} timing.`,
    whatIsHappening,
    whatTimingSupports,
    options,
    sevenDayPlan,
    whatToAvoid,
    whenToTalkToGuide,
    checkInQuestion: `On Day 7, which written answer or number made your ${input.situationLabel.toLowerCase()} path noticeably clearer?`,
  };
}

export function normalizePlanContent(raw: unknown, fallback: PackPlanContent): PackPlanContent {
  const rec = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;

  const headline = cleanString(rec.headline, fallback.headline, 140);

  const rawHappening = Array.isArray(rec.whatIsHappening) ? rec.whatIsHappening : [];
  const whatIsHappening: [string, string, string] = [
    cleanString(rawHappening[0], fallback.whatIsHappening[0], 280),
    cleanString(rawHappening[1], fallback.whatIsHappening[1], 280),
    cleanString(rawHappening[2], fallback.whatIsHappening[2], 280),
  ];

  const rawTiming = Array.isArray(rec.whatTimingSupports)
    ? rec.whatTimingSupports
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        .map((x) => x.trim().replace(/\s+/g, ' ').slice(0, 280))
        .slice(0, 4)
    : [];
  const whatTimingSupports =
    rawTiming.length > 0 ? rawTiming : [...(fallback.whatTimingSupports ?? [])];

  const rawOptions = Array.isArray(rec.options) ? rec.options : [];
  const normalizeOption = (idx: number): PackOption => {
    const item =
      rawOptions[idx] && typeof rawOptions[idx] === 'object'
        ? (rawOptions[idx] as Record<string, unknown>)
        : {};
    const fb = fallback.options[idx];
    return {
      title: cleanString(item.title, fb.title, 110),
      summary: cleanString(item.summary, fb.summary, 260),
      upside: cleanString(item.upside, fb.upside, 220),
      tradeOff: cleanString(item.tradeOff, fb.tradeOff, 220),
      whoItSuits: cleanString(
        item.whoItSuits,
        fb.whoItSuits ?? 'You, if this trade-off matches your top priority.',
        220
      ),
    };
  };
  const options: [PackOption, PackOption, PackOption] = [
    normalizeOption(0),
    normalizeOption(1),
    normalizeOption(2),
  ];

  const rawSteps = Array.isArray(rec.sevenDayPlan) ? rec.sevenDayPlan : [];
  const normalizeStep = (idx: number): PackStep => {
    const item =
      rawSteps[idx] && typeof rawSteps[idx] === 'object'
        ? (rawSteps[idx] as Record<string, unknown>)
        : {};
    const fb = fallback.sevenDayPlan[idx];
    const candidateText = cleanString(item.text, fb.text, 280);
    // Guarantee every step stays concrete
    const finalText = isConcreteStep(candidateText) ? candidateText : fb.text;
    return {
      id: `step_${idx + 1}`,
      dayLabel: cleanString(item.dayLabel, fb.dayLabel, 24),
      text: finalText,
      done: false,
    };
  };
  const sevenDayPlan: [PackStep, PackStep, PackStep, PackStep, PackStep] = [
    normalizeStep(0),
    normalizeStep(1),
    normalizeStep(2),
    normalizeStep(3),
    normalizeStep(4),
  ];

  const rawAvoid = Array.isArray(rec.whatToAvoid)
    ? rec.whatToAvoid
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        .map((x) => x.trim().replace(/\s+/g, ' ').slice(0, 220))
        .slice(0, 4)
    : [];
  const whatToAvoid = rawAvoid.length >= 2 ? rawAvoid : fallback.whatToAvoid;

  const whenToTalkToGuide = cleanString(
    rec.whenToTalkToGuide,
    fallback.whenToTalkToGuide ??
      'Book a 20-minute guide call if you receive a mixed reply this week and want to weigh both paths side by side.',
    260
  );

  const checkInQuestion = cleanString(rec.checkInQuestion, fallback.checkInQuestion, 220);

  return {
    headline,
    whatIsHappening,
    whatTimingSupports,
    options,
    sevenDayPlan,
    whatToAvoid,
    whenToTalkToGuide,
    checkInQuestion,
  };
}

/**
 * Clarity Pack Practical Plan Writer (Divyantar Guide Voice, 6-part structure).
 * GEMINI-ONLY (owner decision): uses Gemini Fast with structured playbook fallback.
 */
export async function writeClarityPackPlan(
  input: PlanWriterInput,
  modelHooks?: PlanWriterModelHooks
): Promise<PlanWriterResult> {
  const bundle = input.bundle ?? buildSeedContentBundle();
  const fallback = buildFallbackPackPlan(input);
  const queryText = [
    input.situationLabel,
    input.userStatus,
    input.userNote,
    ...Object.values(input.intakeAnswers ?? {}),
  ].join(' ');

  const lang = normalizeLanguage(input.language);
  const {systemPrompt} = buildGuideVoiceSystemPrompt(bundle, 'pack', input.situation, queryText, lang);
  const baseUserPrompt = buildPlanWriterUserPrompt(input, bundle);

  const hasLiveOrMockGemini = Boolean(
    modelHooks?.geminiCaller ||
      modelHooks?.claudeCaller ||
      modelHooks?.claudeFastCaller ||
      process.env.GEMINI_API_KEY?.trim()
  );

  if (!hasLiveOrMockGemini) {
    return {
      plan: fallback,
      writerProvider: 'fallback_playbook',
      warning: 'Gemini practical writer not configured; used structured playbook draft.',
    };
  }

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await assertAiDailyCapAvailable();
    } catch (capErr) {
      if (capErr instanceof AiDailyCapError) {
        return {
          plan: fallback,
          writerProvider: 'fallback_playbook',
          warning: capErr.message,
        };
      }
      throw capErr;
    }

    const userPrompt =
      attempt === 0
        ? baseUserPrompt
        : `${baseUserPrompt}\n\nIMPORTANT RETRY: Your previous draft missed required 6-part structure or contained generic self-help phrasing. Include all 6 parts, give each option a concrete tradeOff and whoItSuits, ensure every step in sevenDayPlan has a specific script line in quotes / number / person / date, never alter astro dates/facts, and remove all clichés.`;

    const run = await runClaudePracticalJson({
      systemPrompt,
      userPrompt,
      maxTokens: MAX_PLAN_OUTPUT_TOKENS,
      preferFastOnly: true,
      geminiCaller: modelHooks?.geminiCaller,
    });

    for (const f of run.failures) {
      await recordAiUsage({
        provider: 'gemini',
        model: f.model,
        feature: 'clarity_pack_plan',
        inputTokens: 0,
        outputTokens: 0,
        attemptedClaude: false,
        isError: true,
        errorMessage: f.errorMessage,
        errorStatus: f.status,
        alertLine: f.alertLine,
        unavailable: f.unavailable,
      });
    }

    if (!run.parsed || run.provider === 'none') {
      return {
        plan: fallback,
        writerProvider: 'fallback_playbook',
        warning: run.warning ?? 'Gemini practical writer unavailable; used structured playbook draft.',
      };
    }

    const modelUsed = run.model || 'gemini';
    const normalized = normalizePlanContent(run.parsed, fallback);
    const structureCheck = validatePlanGuidanceStructure(normalized);
    const serializedPlan = JSON.stringify(normalized);
    const hasGenericBlock = structureCheck.issues.some((i) => /banned generic/i.test(i));
    const placeholderHit = detectPlaceholderArtifacts(serializedPlan);

    await recordAiUsage({
      provider: 'gemini',
      model: modelUsed,
      feature: 'clarity_pack_plan',
      inputTokens: run.inputTokens,
      outputTokens: run.outputTokens,
      attemptedClaude: false,
      fellBackFromClaude: false,
      genericBlocksCount: hasGenericBlock ? 1 : 0,
      placeholderHit,
    });

    if (structureCheck.valid || attempt === 1) {
      return {
        plan: structureCheck.valid ? normalized : fallback,
        writerProvider: structureCheck.valid ? modelUsed : 'fallback_playbook',
        warning: structureCheck.valid
          ? run.warning
          : `Model draft failed structure check (${structureCheck.issues.join('; ')}); used structured playbook draft.`,
      };
    }
  }

  return {
    plan: fallback,
    writerProvider: 'fallback_playbook',
    warning: 'Used structured playbook draft.',
  };
}

/**
 * Single-pass practical safety & fluff rewriter using GEMINI ONLY.
 */
export function createSafetyRewriter(
  fallbackPlan: PackPlanContent,
  modelHooks?: PlanWriterModelHooks,
  language: LanguageCode = 'en'
): PackSafetyRewriter | undefined {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (!geminiKey && !modelHooks?.geminiCaller && !modelHooks?.claudeCaller && !modelHooks?.claudeFastCaller) {
    return undefined;
  }

  const langBlock = buildLanguageInstructionBlock(normalizeLanguage(language));

  return async (plan: PackPlanContent, flags: SafetyFlag[]): Promise<PackPlanContent> => {
    await assertAiDailyCapAvailable();
    const rewriteSystem = `You are Divyantar's safety & voice editor. Rewrite the given Clarity Pack JSON to remove every flagged safety, jargon, or generic-fluff violation while preserving all 6 parts, keeping astrological dates untouched, and keeping every step concrete and practical.
${langBlock}
NEVER include medical diagnoses/cures, legal verdicts, financial/stock/crypto certainty, death/accidents, fear words, remedies/gemstones/doshas, guarantees ("you will", "guaranteed", "100% pakka"), astrology system names/jargon, or clichés ("trust the process", "believe in yourself", "the universe", "stay positive", "sab theek ho jayega", "kismat mein likha hai").
Return ONLY valid JSON with the exact same keys.`;

    const rewritePrompt = [
      'FLAGS DETECTED:',
      ...flags.map((f) => `- [${f.category}] in ${f.field}: matched "${f.matchedTerm}"`),
      '',
      'CURRENT PLAN JSON (rewrite flagged sentences cleanly):',
      JSON.stringify(plan),
    ].join('\n');

    const res = await runClaudePracticalJson({
      systemPrompt: rewriteSystem,
      userPrompt: rewritePrompt,
      maxTokens: MAX_PLAN_OUTPUT_TOKENS,
      preferFastOnly: true,
      claudeCaller: modelHooks?.claudeCaller,
      claudeFastCaller: modelHooks?.claudeFastCaller,
      geminiCaller: modelHooks?.geminiCaller,
    });

    for (const f of res.failures) {
      await recordAiUsage({
        provider: 'claude',
        model: f.model,
        feature: 'clarity_pack_safety_rewrite',
        inputTokens: 0,
        outputTokens: 0,
        attemptedClaude: true,
        isError: true,
        errorMessage: f.errorMessage,
        errorStatus: f.status,
        alertLine: f.alertLine,
        unavailable: f.unavailable,
      });
    }

    if (res.provider === 'claude' && res.model) {
      await recordAiUsage({
        provider: 'claude',
        model: res.model,
        feature: 'clarity_pack_safety_rewrite',
        inputTokens: res.inputTokens,
        outputTokens: res.outputTokens,
        attemptedClaude: true,
        fellBackFromClaude: false,
        safetyFlagsCount: flags.length,
      });
    }

    if (!res.parsed) {
      throw new Error(res.warning ?? 'Safety rewriter failed.');
    }
    return normalizePlanContent(res.parsed, fallbackPlan);
  };
}
