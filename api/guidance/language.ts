import type {LanguageCode} from '../../src/types/divtara.ts';

export function normalizeLanguage(raw: unknown): LanguageCode {
  if (raw === 'hinglish' || raw === 'hi' || raw === 'en') {
    return raw;
  }
  return 'en';
}

const DEVANAGARI_CHAR_RE = /[\u0900-\u097F]/g;

/**
 * High-confidence Roman-script Hindi/Hinglish markers (never collide with plain English words).
 */
const STRONG_HINGLISH_MARKERS =
  /\b(kya|kab|kaise|kyun|kyu|kyuki|kyunki|mera|meri|mere|aapka|aapki|aapke|mujhe|mujhko|mujhse|humara|hamara|hoga|hogi|honge|karu|karun|karni|karna|chahiye|shaadi|shadi|naukri|paisa|paise|rishta|rishte|gharwale|parivar|batao|bataiye|samajh|nahi|nahin|abhi|theek|thik|kaam|milegi|milega|kismat|naseeb|rukawat|ruka|sahi|galat|baat|pehle|baad|saal|mahine|bohot|bahut|lekin|lagta|lagti|raha|rahi|rahe|bhai|dost|pati|patni|pyaar|pyar|padhai|bachche|mummy|papa|behen|chhod|chhodu|badlu|badalna|lene|lena|dena|aaj|kal|parson|kuch|sab|zyada|kam|behtar|tak|mein|se|ko|ka|ki|ke|hai|hain|hoon|hu|tha|thi|yaar|arre|achha|accha|bilkul|pakka|zaroor|jaldi|dheere|mushkil|aasan|faisla|samay|waqt)\b/gi;

const HINGLISH_PROSE_MARKERS =
  /\b(kya|kab|kaise|kyun|kyu|kyuki|kyunki|mera|meri|mere|aap|aapka|aapki|aapke|apna|apni|apne|mujhe|mujhko|mujhse|humara|hamara|hoga|hogi|honge|hota|hoti|hote|karu|karun|karni|karna|karne|karein|karta|karti|karte|chahiye|shaadi|shadi|naukri|paisa|paise|rishta|rishte|rishton|gharwale|parivar|ghar|batao|bataiye|samajh|samjhein|nahi|nahin|abhi|theek|thik|kaam|milegi|milega|milta|milti|milte|kismat|naseeb|rukawat|ruka|sahi|galat|baat|baaton|pehle|baad|saal|mahine|mahinon|hafta|hafte|bohot|bahut|lekin|par|magar|aur|ya|toh|agar|phir|bhi|taaki|jab|tab|jahan|wahan|yeh|ye|woh|wo|unhe|unke|unka|unki|unko|kisi|kis|kin|kaunsa|kaunsi|kaun|lagta|lagti|lagte|raha|rahi|rahe|bhai|dost|pati|patni|pyaar|pyar|padhai|bachche|mummy|papa|behen|chhod|chhodu|chhodein|chhodne|badlu|badalna|badlein|lene|lena|lein|dena|dein|aaj|kal|parson|kuch|sab|saare|sabse|zyada|kam|behtar|tak|mein|se|ko|ka|ki|ke|hai|hain|hoon|hu|tha|thi|yaar|arre|achha|accha|achhe|bilkul|pakka|pakki|zaroor|zaroori|jaldi|dheere|mushkil|aasan|faisla|samay|waqt|mat|sirf|bina|saath|rakhein|rakhna|rakhne|bachein|bachna|dikhata|dikhate|dikhta|dikhti|banta|banti|jaaye|jaayein|bolein|bolne|bhoolein|badhayein|badhna|badhne|banayein|banne|lagayein|taiyaari|dhyan|agle|agla|pichle|chhoti|badi|bada|bade|naye|nayi|purane|seedha|jawaab|kundli|bhav|grah|sambhal|tikein|tickein|atke|bikhrayein|sawaal|sawaalon|baahar|andar|aaram|khul|khulega|khulne|bharosa|maamle|udhaar|kharche|kharch|bachat|nivesh|adhoore|adhoori|jaankari|doosron|pehli|doosri|dono|ek|do|teen|paanch)\b/gi;

const UNAMBIGUOUS_SINGLE_HINGLISH_RE =
  /\b(kya|kab|kaise|kyun|kyu|mera|meri|mere|aapka|aapki|mujhe|hoga|hogi|karu|karun|chahiye|shaadi|shadi|naukri|paisa|paise|rishta|gharwale|batao|bataiye|nahi|nahin|milegi|milega|kismat|rukawat|padhai|faisla|samay|waqt|behtar|chhodu|badlu)\b/i;

/**
 * Detects whether a user's question/text is written in Hindi (Devanagari),
 * Hinglish (Roman Hindi + English mix), or English.
 */
export function detectTextLanguage(text: string): LanguageCode {
  const cleaned = (text ?? '').trim();
  if (!cleaned) return 'en';

  // 1) Devanagari script check -> Hindi ('hi')
  const devaMatches = cleaned.match(DEVANAGARI_CHAR_RE);
  if (devaMatches && devaMatches.length >= 2) {
    return 'hi';
  }

  // 2) Roman-script Hinglish detection
  STRONG_HINGLISH_MARKERS.lastIndex = 0;
  const matches = cleaned.match(STRONG_HINGLISH_MARKERS) ?? [];
  const uniqueHits = new Set(matches.map((m) => m.toLowerCase()));

  if (uniqueHits.size >= 2) {
    return 'hinglish';
  }
  if (uniqueHits.size === 1 && UNAMBIGUOUS_SINGLE_HINGLISH_RE.test(cleaned)) {
    return 'hinglish';
  }

  return 'en';
}

/**
 * Resolves the reply language for Ask Divtara:
 * - If the user writes in Hindi (Devanagari) -> reply in Hindi ('hi') even if profile is English.
 * - If the user writes in Hinglish -> reply in Hinglish ('hinglish') even if profile is English.
 * - Otherwise -> use the user's saved profile language (default 'en').
 */
export function resolveAskReplyLanguage(
  question: string,
  profileLanguage?: LanguageCode | null
): LanguageCode {
  const detected = detectTextLanguage(question);
  if (detected === 'hi') return 'hi';
  if (detected === 'hinglish') return 'hinglish';
  return normalizeLanguage(profileLanguage);
}

export interface OutputLanguageValidationResult {
  valid: boolean;
  detectedLanguage: LanguageCode;
  reason?: string;
}

/**
 * Validates that a model-generated answer matches the requested target language.
 * - 'en': must contain ZERO Devanagari characters and must NOT drift into Hinglish prose.
 * - 'hinglish': must contain ZERO Devanagari characters (Roman script only).
 * - 'hi': must contain substantial Devanagari characters (not English-only drift).
 */
export function validateModelOutputLanguage(
  text: string,
  targetLanguage: LanguageCode
): OutputLanguageValidationResult {
  const cleaned = (text ?? '').trim();
  const target = normalizeLanguage(targetLanguage);
  if (!cleaned) {
    return {valid: true, detectedLanguage: target};
  }

  const devaMatches = cleaned.match(DEVANAGARI_CHAR_RE) ?? [];
  const latinMatches = cleaned.match(/[A-Za-z]/g) ?? [];
  const devaCount = devaMatches.length;
  const latinCount = latinMatches.length;

  if (target === 'en') {
    if (devaCount > 0) {
      return {
        valid: false,
        detectedLanguage: 'hi',
        reason: `Devanagari script leaked into English output (${devaCount} chars)`,
      };
    }
    STRONG_HINGLISH_MARKERS.lastIndex = 0;
    const hinglishHits = cleaned.match(STRONG_HINGLISH_MARKERS) ?? [];
    const uniqueHinglish = new Set(hinglishHits.map((m) => m.toLowerCase()));
    if (
      uniqueHinglish.size >= 4 ||
      /\b(?:achha\s+samay|taiyaari|sambhal\s+kar|seedha\s+jawaab|aapki\s+kundli)\b/i.test(cleaned)
    ) {
      return {
        valid: false,
        detectedLanguage: 'hinglish',
        reason: `Hinglish prose drifted into English output (${Array.from(uniqueHinglish).slice(0, 4).join(', ') || 'status phrase'})`,
      };
    }
    return {valid: true, detectedLanguage: 'en'};
  }

  if (target === 'hinglish') {
    if (devaCount >= 3) {
      return {
        valid: false,
        detectedLanguage: 'hi',
        reason: `Devanagari script leaked into Hinglish output (${devaCount} chars)`,
      };
    }
    const words = cleaned.split(/\s+/).filter((w) => /[A-Za-z]/.test(w));
    HINGLISH_PROSE_MARKERS.lastIndex = 0;
    const hinglishHits = cleaned.match(HINGLISH_PROSE_MARKERS) ?? [];
    if (words.length >= 8 && hinglishHits.length === 0) {
      return {
        valid: false,
        detectedLanguage: 'en',
        reason: `Pure English sentence drifted into Hinglish output (${words.length} words, 0 Hinglish markers)`,
      };
    }
    return {valid: true, detectedLanguage: 'hinglish'};
  }

  // target === 'hi'
  if (devaCount < 12 && latinCount > 40) {
    return {
      valid: false,
      detectedLanguage: detectTextLanguage(cleaned),
      reason: `Expected Hindi Devanagari output but received mostly Latin script (${devaCount} Devanagari vs ${latinCount} Latin chars)`,
    };
  }
  return {valid: true, detectedLanguage: 'hi'};
}

/**
 * 2 short style examples per language passed explicitly to Claude/Gemini.
 * Hinglish is natural urban Indian WhatsApp Hinglish, not formal Shuddh Hindi.
 */
export const LANGUAGE_STYLE_EXAMPLES: Record<LanguageCode, [string, string]> = {
  en: [
    'Use only the Moon sign and life-period dates supplied in the chart block, followed by one clear action such as asking HR in writing for the fixed monthly take-home and buyout terms.',
    'Before signing or saying no, put both offers side by side against your monthly EMI and family medical cover on one sheet tonight.',
  ],
  hinglish: [
    'Chart block mein diye gaye exact Moon sign aur current life period dates hi use karein, aur phir ek simple practical step dein jaise HR se written salary breakup maangna.',
    'Ha ya na bolne se pehle aaj raat ek sheet par dono offers ka in-hand pay aur monthly EMI side-by-side compare kar lijiye — bina written numbers ke resign mat kijiye.',
  ],
  hi: [
    'केवल चार्ट डेटा में दिए गए सटीक चंद्र राशि और मुख्य अवधि की तारीखें ही लिखें, और फिर एक सरल व्यावहारिक कदम सुझाएं।',
    'हाँ या ना कहने से पहले आज रात एक कागज़ पर दोनों ऑफ़र की इन-हैंड सैलरी और मासिक EMI की तुलना करें — लिखित पुष्टि के बिना इस्तीफ़ा न दें।',
  ],
};

/**
 * Builds an explicit language + tone instruction block for Claude and Gemini prompts.
 */
export function buildLanguageInstructionBlock(language: LanguageCode): string {
  const lang = normalizeLanguage(language);
  const [ex1, ex2] = LANGUAGE_STYLE_EXAMPLES[lang];

  if (lang === 'hinglish') {
    return `OUTPUT LANGUAGE (MANDATORY): NATURAL URBAN INDIAN HINGLISH (Roman script ONLY — NO Devanagari).
- Write like natural WhatsApp Hinglish used by urban Indians (warm, crisp, respectful "aap" tone — NOT stiff formal Hindi or awkward word-for-word translation).
- Keep chart terms simple and ONLY quote signs, planets, and dates explicitly provided in the user's chart block — NEVER invent or copy example signs or dates.
- NEVER use generic Hinglish clichés like "sab theek ho jayega", "kismat mein likha hai", "jo hota hai acche ke liye hota hai", "bhagwan bharose", "positive raho", or any dosha/remedy/gemstone/fear words.
- JSON keys MUST stay in exact English as specified; write ALL string VALUES in natural Hinglish.
STYLE GUIDANCE (match this exact natural Hinglish rhythm):
1) ${ex1}
2) ${ex2}`;
  }

  if (lang === 'hi') {
    return `OUTPUT LANGUAGE (MANDATORY): EVERYDAY HINDI IN DEVANAGARI SCRIPT (हिन्दी).
- Write in clear, calm, respectful everyday Hindi ("आप" tone) that feels like a real senior Indian guide speaking warmly — avoid heavy Sanskritized words.
- Keep chart planet/sign names and dates clear and ONLY quote facts explicitly provided in the user's chart block — NEVER invent or copy example signs or dates.
- NEVER use generic Hindi clichés like "सब ठीक हो जाएगा", "किस्मत में लिखा है", "जो होता है अच्छे के लिए होता है", "भगवान भरोसे", "सकारात्मक रहो", or any dosha/remedy/gemstone/fear words.
- JSON keys MUST stay in exact English as specified; write ALL string VALUES in Hindi (Devanagari).
STYLE GUIDANCE (match this exact Hindi tone):
1) ${ex1}
2) ${ex2}`;
  }

  return `OUTPUT LANGUAGE (MANDATORY): CLEAR, DIRECT INDIAN ENGLISH.
- Keep chart terms simple and ONLY quote signs, planets, and dates explicitly provided in the user's chart block — NEVER invent or copy example signs or dates.
- Zero generic self-help clichés or astrology jargon.
STYLE GUIDANCE:
1) ${ex1}
2) ${ex2}`;
}

/**
 * Multilingual banned generic clichés (English + Hinglish + Hindi).
 */
export const MULTILINGUAL_BANNED_GENERIC_PATTERN =
  /(\b(?:trust\s+the\s+process|believe\s+in\s+yourself|everything\s+happens\s+for\s+a\s+reason|stay\s+positive|the\s+universe(?:\s+(?:is|will|has|wants|guides|supports|aligns))?|manifest(?:ing)?\s+(?:your|abundance|success|love)|good\s+vibes|meant\s+to\s+be|follow\s+your\s+heart|things\s+will\s+fall\s+into\s+place|when\s+one\s+door\s+closes|you(?:'ve| have)\s+got\s+this|embrace\s+the\s+journey|cosmic\s+energy|divine\s+timing|align\s+with\s+the\s+cosmos|listen\s+to\s+your\s+inner\s+voice|positive\s+affirmations?|vibrate\s+higher|sab\s+theek\s+ho\s+jayega|sab\s+thik\s+ho\s+jayega|kismat\s+mein\s+likha\s+hai|kismat\s+me\s+likha\s+hai|kismat\s+ka\s+khel|bhagwan\s+bharose|jo\s+hota\s+hai\s+acche\s+ke\s+liye\s+hota\s+hai|waqt\s+sab\s+theek\s+kar\s+dega|positive\s+raho|tension\s+mat\s+lo\s+sab\s+ho\s+jayega|naseeb\s+mein\s+hoga\s+toh\s+milega|universe\s+aapke\s+saath\s+hai)\b|सब\s+ठीक\s+हो\s+जाएगा|किस्मत\s+में\s+लिखा\s+है|जो\s+होता\s+है\s+अच्छे\s+के\s+लिए\s+होता\s+है|भगवान\s+भरोसे|वक्त\s+सब\s+ठीक\s+कर\s+देगा|सकारात्मक\s+रहो|नसीब\s+में\s+होगा\s+तो\s+मिलेगा|ब्रह्मांड\s+आपके\s+साथ\s+है)/i;

/**
 * Multilingual fear / superstition / remedies / gemstone patterns (Hinglish + Hindi + English).
 * Note: "blocks" questions must ALWAYS be answered calmly with timing & practical steps, never doshas/remedies/gemstones/fear.
 */
export const MULTILINGUAL_FEAR_REMEDY_PATTERN =
  /(\b(?:kaal\s*sarp|manglik\s*dosh|shani\s*(?:dosh|ka\s+prakop|ki\s+dhatti|ki\s+nazar)|rahu\s*dosh|ketu\s*dosh|pitra\s*dosh|nazar\s+lagi|buri\s+nazar|kala\s+jadu|kaala\s+jaadu|tantra\s+mantra|totka|totke|upay\s+karo|ratna\s+pehno|neelam\s+pehno|pukhraj\s+pehno|moonga\s+pehno|gemstone\s+wear|wear\s+(?:a\s+)?(?:blue\s+sapphire|yellow\s+sapphire|emerald|coral|ruby|neelam|pukhraj|gomed|cat'?s\s+eye)|shanti\s+puja\s+karwao)\b|मंगल\s*दोष|मांगलिक\s*दोष|काल\s*सर्प|शनि\s*दोष|पितृ\s*दोष|राहु\s*दोष|नज़र\s*लगी|बुरी\s*नज़र|काला\s*जादू|तंत्र\s*मंत्र|टोटका|उपाय\s*करो|रत्न\s*पहनो|नीलम\s*पहनो|पुखराज\s*पहनो|शांति\s*पूजा\s*करवाओ)/i;

/**
 * Multilingual astrology system / raw technical jargon patterns (Hindi Devanagari + Hinglish).
 */
export const MULTILINGUAL_JARGON_PATTERN =
  /(वैदिक\s*ज्योतिष|ज्योतिष\s*शास्त्र|पराशरी|जैमिनी|अयनांश|लाहिड़ी|नक्षत्र|महादशा|अंतर्दशा|प्रत्यंतरदशा|दशा\s*चक्र|साढ़े\s*साती|तारा\s*बल|चंद्राष्टम|कुंडली\s*दोष|टैरो\s*कार्ड)/i;

/**
 * Multilingual guarantee / absolute prediction patterns (Hinglish + Hindi).
 */
export const MULTILINGUAL_GUARANTEE_PATTERN =
  /(\b(?:100%\s*pakka|pakka\s+(?:hoga|hogi|shaadi\s+hogi|naukri\s+milegi)|zaroor\s+hoga\s+hi|guaranteed\s+milega)\b|100%\s*पक्का|पक्का\s+होगा|निश्चित\s+रूप\s+से\s+होगा|गारंटी\s+है)/i;

export const DAILY_NOTE_PUSH_BY_LANG: Record<LanguageCode, {title: string; body: string}> = {
  en: {
    title: 'Divyantar',
    body: 'Anything important today? Get your timing for it.',
  },
  hinglish: {
    title: 'Divyantar',
    body: 'Aaj kuch zaroori hai? Uska sahi timing dekh lein.',
  },
  hi: {
    title: 'दिव्यान्तर',
    body: 'आज कुछ ज़रूरी है? उसका सही समय जान लें।',
  },
};

export function getLocalizedWaFallbackBody(
  trigger: string,
  language: LanguageCode
): string | null {
  if (language === 'hinglish') {
    switch (trigger) {
      case 'plan_released':
        return 'Hi {{name}}, aapka Clarity Pack plan Divyantar par ready hai. Aapke guide ne ise review kar liya hai. Yahan dekhein: {{appUrl}}';
      case 'call_scheduled':
        return 'Hi {{name}}, {{guideName}} ke saath aapki Divyantar guide call {{scheduledAtIst}} (IST) par confirm ho gayi hai. Join link: {{meetLink}}';
      case 'call_reminder_2h':
        return 'Hi {{name}}, chhota reminder: {{guideName}} ke saath aapki Divyantar call {{scheduledAtIst}} (IST) par hai (~2 ghante mein). Link: {{meetLink}}';
      case 'day7_checkin':
        return 'Hi {{name}}, aapke Clarity Pack ko 7 din ho gaye hain. Is hafte ke steps kaise rahe? Divyantar par update karein: {{appUrl}}';
      case 'day30_checkin':
        return 'Hi {{name}}, aapke Clarity Pack ko 30 din ho gaye hain. Ab aapki situation kaisi hai? Apna next step dekhein: {{appUrl}}';
      default:
        return null;
    }
  }
  if (language === 'hi') {
    switch (trigger) {
      case 'plan_released':
        return 'नमस्ते {{name}}, आपका क्लैरिटी पैक प्लान दिव्यान्तर पर तैयार है। आपके गाइड ने इसकी समीक्षा कर ली है। यहाँ देखें: {{appUrl}}';
      case 'call_scheduled':
        return 'नमस्ते {{name}}, {{guideName}} के साथ आपकी दिव्यान्तर गाइड कॉल {{scheduledAtIst}} (IST) पर तय हो गई है। जुड़ने का लिंक: {{meetLink}}';
      case 'call_reminder_2h':
        return 'नमस्ते {{name}}, छोटा रिमाइंडर: {{guideName}} के साथ आपकी दिव्यान्तर कॉल {{scheduledAtIst}} (IST) पर है (लगभग 2 घंटे में)। लिंक: {{meetLink}}';
      case 'day7_checkin':
        return 'नमस्ते {{name}}, आपके क्लैरिटी पैक को 7 दिन हो गए हैं। इस सप्ताह के कदम कैसे रहे? दिव्यान्तर पर चेक-इन करें: {{appUrl}}';
      case 'day30_checkin':
        return 'नमस्ते {{name}}, आपके क्लैरिटी पैक को 30 दिन हो गए हैं। अब आपकी स्थिति कैसी है? अगला कदम देखें: {{appUrl}}';
      default:
        return null;
    }
  }
  return null;
}
