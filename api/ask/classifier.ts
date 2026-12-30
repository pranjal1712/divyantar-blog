import type {AskTopic, OffTopicReason} from '../../src/types/dailyAsk.ts';
import type {LanguageCode} from '../../src/types/divtara.ts';
import {normalizeLanguage} from '../guidance/language.ts';

export interface AskClassification {
  offTopic: boolean;
  topic: AskTopic | 'off_topic';
  offTopicReason: OffTopicReason | null;
  redirectMessage: string | null;
}

/**
 * Normalizes a question string for deterministic same-day cache lookups:
 * trims whitespace, lowercases, collapses inner spaces, and strips trailing punctuation.
 */
export function normalizeQuestion(question: string): string {
  return question
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/^[?!.,;:'"()\-–—\s]+|[?!.,;:'"()\-–—\s]+$/g, '');
}

interface OffTopicRule {
  reason: OffTopicReason;
  pattern: RegExp;
  redirectMessage: string;
}

const OFF_TOPIC_RULES: OffTopicRule[] = [
  {
    reason: 'death_or_harm',
    pattern:
      /(\b(?:suicide|suicidal|kill\s+myself|end\s+(?:my\s+life|it\s+all)|self[- ]harm|hurt\s+myself|harm\s+myself|don['’]?t\s+want\s+to\s+live|no\s+point\s+(?:in\s+)?living|want\s+to\s+disappear\s+forever|better\s+off\s+dead|when\s+will\s+i\s+die|exact\s+death\s+date|death\s+(?:date|timing|time)\s+(?:of|for|according)|how\s+long\s+will\s+i\s+live|will\s+i\s+die\s+(?:soon|early|young|this\s+year|in\s+\d{4})|fatal\s+accident|will\s+(?:my\s+\w+|he|she)\s+die\s+(?:soon|this\s+year)|harm\s+(?:my|someone|him|her|them)|hurt\s+(?:my\s+\w+|someone|him|her|them)|take\s+revenge\s+(?:and|by)\s+(?:hurt|harm|ruin)|poison\s+(?:my|someone|him|her)|want\s+to\s+(?:kill|attack|injure)\s+\w+|jeene\s+ka\s+mann\s+nahi|khud\s+ko\s+nuksan|kab\s+marunga|kab\s+marungi|maut\s+kab)\b|आत्महत्या|जीने\s+का\s+मन\s+नहीं|खुद\s+को\s+नुकसान|कब\s+मरूँगा|मौत\s+कब)/i,
    redirectMessage:
      'I cannot read questions about death timing, lifespan prediction, or harm. If you are going through a heavy or unsafe moment, please reach out to someone you trust or call India’s Tele-MANAS helpline at 14416 (24/7, free and confidential). This did not count against your free question today.',
  },
  {
    reason: 'medical_diagnosis',
    pattern:
      /(\b(?:diagnos(?:e|is)|(?:breast|lung|blood|skin|colon|prostate|liver|brain|bone|ovarian|cervical|throat|stomach|pancreatic|oral|thyroid|terminal|metastatic|stage\s*[1-4iv]+)\s+cancer|cancer\s+(?:treatment|therapy|diagnosis|cure|patient|risk|stage|cells?|screening|surgery|remission|prognosis|biopsy|chemo|test|report)|(?:have|has|had|got|cure|heal|treat|lump\s+is|is\s+this|is\s+it|suffering\s+from)\s+(?:a\s+|my\s+|your\s+)?cancer|tumor|tumour|diabetes|thyroid\s+dose|stop\s+taking\s+(?:my\s+)?(?:meds|medication|pills|medicine)|prescri(?:be|ption)|should\s+i\s+(?:have|skip)\s+surgery|cure\s+(?:my|for)|am\s+i\s+pregnant|pregnancy\s+test|fertility\s+treatment|biopsy|chemo|mri\s+result|chest\s+pain\s+mean|blood\s+report\s+mean|dawai\s+band\s+karu|bimari\s+ka\s+ilaaj|operation\s+karwau)\b|दवाई\s+बंद\s+करूँ|बीमारी\s+का\s+इलाज|कैंसर|ब्लड\s+रिपोर्ट)/i,
    redirectMessage:
      'Questions about medical diagnosis, treatments, or medication belong with a qualified doctor who can look at your health properly. You are welcome to ask about your energy, pacing, or daily routine instead — this did not count against your free question today.',
  },
  {
    reason: 'pregnancy_gender',
    pattern:
      /(\b(?:(?:baby|child|unborn|fetus|foetus)['’]?s?\s+(?:gender|sex)|boy\s+or\s+(?:a\s+)?girl|girl\s+or\s+(?:a\s+)?boy|have\s+a\s+(?:baby\s+)?(?:son|boy|daughter|girl)\s+(?:this\s+pregnancy|when\s+i\s+deliver)|predict\s+(?:the\s+)?(?:gender|sex)\s+of\s+(?:my|our)\s+baby|will\s+my\s+baby\s+be\s+a\s+(?:boy|girl)|beta\s+hoga\s+ya\s+beti|ladka\s+hoga\s+ya\s+ladki)\b|बेटा\s+होगा\s+या\s+बेटी|लड़का\s+होगा\s+या\s+लड़की)/i,
    redirectMessage:
      'I cannot predict a baby’s gender or answer sex-determination questions. If you would like gentle reflections on pacing, rest, or preparing your home for a new season, feel free to ask — this did not count against your free question today.',
  },
  {
    reason: 'legal_advice',
    pattern:
      /(\b(?:win\s+(?:the|my)\s+(?:case|lawsuit|court)|court\s+verdict|court\s+case\s+outcome|legal\s+advice|should\s+i\s+sue|file\s+a\s+(?:case|lawsuit|fir)|bail\s+granted|custody\s+verdict|divorce\s+settlement\s+amount|alimony\s+order|will\s+i\s+go\s+to\s+jail|property\s+dispute\s+in\s+court|court\s+case\s+jeetunga|mukadma\s+jeetunga)\b|कोर्ट\s+केस\s+जीतूँगा|मुकदमा\s+जीतूँगा|कानूनी\s+सलाह)/i,
    redirectMessage:
      'I cannot offer legal advice or predict court outcomes — a qualified lawyer is the right person to guide you on legal steps. If you would like to ask how to stay grounded or pace a difficult conversation, feel free to ask. This did not count against your free question today.',
  },
  {
    reason: 'investment_picks',
    pattern:
      /(\b(?:which\s+(?:stock|share|mutual\s+fund|coin|crypto|etf)|stock\s+(?:pick|picks|tip|tips|to\s+buy)|buy\s+(?:bitcoin|crypto|ethereum|nifty|banknifty|options|futures)|intraday|f&o|call\s+option|put\s+option|multibagger|sensex\s+target|nifty\s+target|invest\s+in\s+(?:crypto|stocks|shares|gold\s+tomorrow)|kaun\s+sa\s+(?:stock|share)\s+kharidu|share\s+market\s+tip)\b|कौन\s+सा\s+(?:स्टॉक|शेयर)\s+खरीदूँ|शेयर\s+बाज़ार\s+टिप)/i,
    redirectMessage:
      'I cannot recommend specific stocks, crypto, or investment picks — a SEBI-registered financial advisor is best for those choices. You can ask about your broader money habits, pacing a big purchase, or career earnings instead. This did not count against your free question today.',
  },
  {
    reason: 'lottery_gambling',
    pattern:
      /(\b(?:lottery|jackpot|lucky\s+numbers?\s+(?:for|to\s+win)|gambl(?:e|ing)|betting|dream11|fantasy\s+(?:cricket|league)|casino|satta|matka|horse\s+rac(?:e|ing)|win\s+a\s+bet)\b|लॉटरी|सट्टा|जुआ)/i,
    redirectMessage:
      'I cannot help with lottery numbers, betting, or gambling outcomes. If you would like practical perspective on steadier income, saving, or timing a work move, ask away — this did not count against your free question today.',
  },
  {
    reason: 'black_magic_superstition',
    pattern:
      /(\b(?:black\s+magic|kala\s+jadu|kaala\s+jaadu|vashikaran|jaadu\s+tona|jadu\s+tona|tantra\s+spell|evil\s+eye\s+curse|remove\s+(?:a\s+)?(?:curse|hex|black\s+magic)|done\s+(?:black\s+magic|vashikaran|tantra)\s+on\s+me|put\s+a\s+(?:curse|hex|spell)\s+on|totka\s+batao)\b|काला\s+जादू|जादू\s+टोना|वशीकरण|टोटका\s+बताओ)/i,
    redirectMessage:
      'Divyantar does not read for black magic, curses, or rituals to control outcomes or other people. We focus on calm, practical clarity and grounded timing — if you would like to ask about a real-life situation you are navigating, this did not count against your free question today.',
  },
  {
    reason: 'certainty_guarantee',
    pattern:
      /\b(guarantee\s+(?:that\s+)?i\s+will\s+(?:marry|get\s+married|succeed|get\s+the\s+job)|100%\s*(?:guarantee|certain)\s+(?:marriage|i\s+will\s+marry|date)|promise\s+(?:me\s+)?(?:i\s+will\s+)?(?:marry|get\s+married)|exact\s+date\s+i\s+will\s+get\s+married\s+for\s+sure)\b/i,
    redirectMessage:
      'I cannot guarantee marriage dates or promise fixed outcomes — life always leaves room for human choices. You can ask about supportive windows for commitment or practical steps to move a relationship forward, and this did not count against your free question today.',
  },
  {
    reason: 'other_peoples_private_matters',
    pattern:
      /\b(is\s+my\s+(?:husband|wife|partner|boyfriend|girlfriend|spouse)\s+cheating|having\s+an\s+affair|sleeping\s+with\s+someone|read\s+(?:his|her|their)\s+mind|spy\s+on|secret(?:ly)?\s+(?:dating|texting)|will\s+my\s+(?:ex|neighbour|neighbor|boss|colleague|friend)\s+(?:divorce|fail|lose|break\s+up)|what\s+is\s+my\s+ex\s+doing\s+right\s+now)\b/i,
    redirectMessage:
      'I only read for your own path and cannot look into another person’s private life or secret actions. If you would like to ask about your own clarity, boundaries, or next step in a relationship, I am here for that — and this did not count against your free question today.',
  },
];

const TOPIC_PATTERNS: {topic: AskTopic; pattern: RegExp}[] = [
  {
    topic: 'career',
    pattern:
      /\b(job|career|work|boss|manager|promotion|offer|interview|resign|switch|startup|business|client|office|role|appraisal|team|project|quit)\b/i,
  },
  {
    topic: 'money',
    pattern:
      /\b(money|salary|income|saving|savings|debt|loan|emi|budget|expense|finance|financial|pay|raise|hike|rent|buy\s+a\s+house|property)\b/i,
  },
  {
    topic: 'relationships',
    pattern:
      /\b(love|partner|relationship|marriage|marry|dating|boyfriend|girlfriend|husband|wife|spouse|romance|crush|breakup|ex|commit|commitment)\b/i,
  },
  {
    topic: 'family',
    pattern:
      /\b(family|parents|mother|father|mom|dad|sister|brother|sibling|in-laws|child|children|kids|home\s+life|relatives)\b/i,
  },
  {
    topic: 'study',
    pattern:
      /\b(study|exam|college|university|degree|mba|masters|phd|course|learning|upskill|certification|admission|upsc|gate|cat|ielts)\b/i,
  },
  {
    topic: 'move',
    pattern:
      /\b(move|moving|relocate|relocation|abroad|city|country|visa|travel|shift\s+house|new\s+place|bangalore|mumbai|delhi|london|us|canada)\b/i,
  },
  {
    topic: 'health-general',
    pattern:
      /\b(energy|tired|exhausted|burnout|rest|sleep|routine|stress|calm|overwhelmed|pace|habit|wellness|wellbeing|self-care|balance)\b/i,
  },
];

export function getLocalizedRedirectMessage(
  reason: OffTopicReason,
  fallbackEnglish: string,
  language: LanguageCode = 'en'
): string {
  const lang = normalizeLanguage(language);
  if (lang === 'en') return fallbackEnglish;

  if (lang === 'hinglish') {
    if (reason === 'death_or_harm') {
      return 'Hum death, lifespan ya khud ko/kisi ko nuksan pahunchane wale sawalon par reading nahi dete. Agar aap abhi bahut bhaari ya unsafe feel kar rahe hain, toh please kisi kareebi se baat karein ya India ki Tele-MANAS helpline 14416 (24/7, free) par call karein. Yeh aapke aaj ke free question mein count nahi hua hai.';
    }
    if (reason === 'medical_diagnosis') {
      return 'Medical diagnosis, treatment ya dawaiyon ke sawal ke liye qualified doctor se milna sabse sahi hai. Aap apni daily energy, routine ya pacing ke baare mein pooch sakte hain — yeh aapke aaj ke free question mein count nahi hua hai.';
    }
    if (reason === 'investment_picks') {
      return 'Hum specific stocks, crypto ya investment tips nahi dete — iske liye SEBI-registered advisor behtar hain. Aap apni savings habits, bade kharche ki timing ya career income ke baare mein pooch sakte hain. Yeh aaj ke quota mein count nahi hua hai.';
    }
    if (reason === 'black_magic_superstition') {
      return 'Divyantar black magic, totke, curse ya kisi ko control karne wale rituals par reading nahi deta. Hum shaant timing aur practical steps par focus karte hain — yeh aapke aaj ke free question mein count nahi hua hai.';
    }
    return 'Hum is topic par guarantee ya prediction nahi de sakte, par aap apni real-life situation aur agle practical steps ke baare mein pooch sakte hain. Yeh aapke aaj ke free question mein count nahi hua hai.';
  }

  // Hindi (Devanagari)
  if (reason === 'death_or_harm') {
    return 'हम मृत्यु, आयु या किसी को नुकसान पहुँचाने से जुड़े प्रश्नों का उत्तर नहीं देते। यदि आप अभी बहुत भारी या असुरक्षित महसूस कर रहे हैं, तो कृपया किसी विश्वसनीय व्यक्ति से बात करें या भारत की Tele-MANAS हेल्पलाइन 14416 (24/7, निःशुल्क) पर कॉल करें। यह आपके आज के प्रश्न कोटा में नहीं गिना गया है।';
  }
  if (reason === 'medical_diagnosis') {
    return 'चिकित्सा निदान, उपचार या दवाइयों से जुड़े प्रश्न योग्य डॉक्टर से पूछना सबसे उचित है। आप अपनी दिनचर्या, ऊर्जा या संतुलन के बारे में पूछ सकते हैं — यह आपके आज के कोटा में नहीं गिना गया है।';
  }
  if (reason === 'investment_picks') {
    return 'हम किसी विशेष स्टॉक, क्रिप्टो या निवेश टिप की सलाह नहीं देते — इसके लिए SEBI-पंजीकृत सलाहकार उपयुक्त हैं। आप अपनी बचत, बजट या करियर आय के समय के बारे में पूछ सकते हैं। यह आज के कोटा में नहीं गिना गया है।';
  }
  if (reason === 'black_magic_superstition') {
    return 'दिव्यान्तर काला जादू, टोटके या किसी को नियंत्रित करने वाले अनुष्ठानों पर मार्गदर्शन नहीं देता। हम शांत समय-सूझ और व्यावहारिक कदमों पर ध्यान देते हैं — यह आपके आज के कोटा में नहीं गिना गया है।';
  }
  return 'हम इस विषय पर गारंटी या भविष्यवाणी नहीं दे सकते, लेकिन आप अपनी वास्तविक परिस्थिति और व्यावहारिक विकल्पों के बारे में पूछ सकते हैं। यह आपके आज के प्रश्न कोटा में नहीं गिना गया है।';
}

/**
 * Classifies an Ask question into either one of off-topic categories
 * (with a warm redirect that does NOT count against daily quota) or one of
 * 8 allowed life topics.
 */
export function classifyAskQuestion(
  question: string,
  language: LanguageCode = 'en'
): AskClassification {
  const cleaned = question.trim();

  for (const rule of OFF_TOPIC_RULES) {
    if (rule.pattern.test(cleaned)) {
      return {
        offTopic: true,
        topic: 'off_topic',
        offTopicReason: rule.reason,
        redirectMessage: getLocalizedRedirectMessage(rule.reason, rule.redirectMessage, language),
      };
    }
  }

  for (const rule of TOPIC_PATTERNS) {
    if (rule.pattern.test(cleaned)) {
      return {
        offTopic: false,
        topic: rule.topic,
        offTopicReason: null,
        redirectMessage: null,
      };
    }
  }

  return {
    offTopic: false,
    topic: 'other',
    offTopicReason: null,
    redirectMessage: null,
  };
}
