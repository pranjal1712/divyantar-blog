import type {LanguageCode} from '../../src/types/divtara.ts';

export type VerdictBucket = 'go' | 'wait' | 'mixed';

export interface OpeningAdviceExtraction {
  bucket: VerdictBucket | null;
  matchedPhrase: string | null;
  openingSnippet: string;
}

export interface VerdictConsistencyResult {
  valid: boolean;
  expectedBucket: VerdictBucket | null;
  actualBucket: VerdictBucket | null;
  matchedPhrase: string | null;
  reason: string | null;
}

export class VerdictConsistencyBlockedError extends Error {
  readonly code = 'VERDICT_CONSISTENCY_BLOCKED';
  readonly expectedBucket: VerdictBucket | null;
  readonly actualBucket: VerdictBucket | null;

  constructor(message: string, expectedBucket: VerdictBucket | null, actualBucket: VerdictBucket | null) {
    super(message);
    this.name = 'VerdictConsistencyBlockedError';
    this.expectedBucket = expectedBucket;
    this.actualBucket = actualBucket;
  }
}

/**
 * Maps stored verdict chips or labels into one of the three directional buckets
 * ('go' | 'wait' | 'mixed'). Non-directional chips ('Timing', 'Info') return null.
 */
export function normalizeVerdictBucket(verdict: string | null | undefined): VerdictBucket | null {
  if (!verdict || typeof verdict !== 'string') return null;
  const clean = verdict
    .trim()
    .toLowerCase()
    .replace(/^[•·\-—:\s]+|[•·\-—:\s.!?]+$/g, '');
  if (!clean) return null;

  if (
    clean === 'timing' ||
    clean === 'info' ||
    clean === 'information' ||
    clean === 'overview'
  ) {
    return null;
  }

  if (
    /^(?:wait|no|careful|caution|pause|hold|hold off|avoid|not yet|unfavourable|unfavorable|delay|defer|sambhal\s*kar|rukein|रुकें|इंतज़ार|नहीं)$/.test(
      clean
    )
  ) {
    return 'wait';
  }

  if (
    /^(?:mixed|partial|partly|prepare|steady|conditional|depends|cautious|balanced|wait\s*&\s*prepare|wait\s+and\s+prepare|go\s+slow|mila[\s-]jula|मिश्रित|मिला-जुला)$/.test(
      clean
    )
  ) {
    return 'mixed';
  }

  if (
    /^(?:go|yes|strong|supportive|favourable|favorable|good|proceed|green|go ahead|haan|हाँ|आगे बढ़ें)$/.test(
      clean
    )
  ) {
    return 'go';
  }

  return null;
}

function getOpeningSentence(rawText: string): string {
  const normalized = rawText
    .replace(/\r\n/g, '\n')
    .replace(/^[\s"'“”‘’•·\-—:*#]+/, '')
    .trim();
  if (!normalized) return '';
  // Take up to the first sentence break or 200 chars (whichever is shorter, min 60 chars if short prefix like "Go — ...")
  const firstLine = normalized.split('\n')[0]?.trim() ?? normalized;
  const sentenceEnd = firstLine.search(/[.!?।](?:\s|$)/);
  if (sentenceEnd >= 0 && sentenceEnd < 200) {
    return firstLine.slice(0, sentenceEnd + 1).trim();
  }
  return firstLine.slice(0, 200).trim();
}

// Leading opening-word/phrase patterns (highest precision — start of answer)
const LEADING_WAIT_PATTERNS: RegExp[] = [
  // English
  /^(?:wait\b|hold\s+off\b|hold\s+back\b|pause\b|not\s+yet\b|no\b(?:\s*[,—–:-]|\s+don['’]?t|\s+do\s+not|\s+it\b|\s+this\b|\s+now\b)|don['’]?t\s+(?:go|rush|act|switch|move|sign|commit|jump|resign|invest)\b|do\s+not\s+(?:go|rush|act|switch|move|sign|commit|jump|resign|invest)\b|avoid\s+(?:acting|rushing|jumping|switching|committing|signing)\b|better\s+to\s+wait\b|stay\s+put\b|be\s+careful\b|caution\b|hold\s+your\s+move\b|not\s+the\s+right\s+time\b)/i,
  // Hindi (Devanagari)
  /^(?:रुकें|रुकिए|इंतज़ार\s+करें|इंतजार\s+करें|प्रतीक्षा\s+करें|थोड़ा\s+(?:रुकें|इंतज़ार|इंतजार|ठहरें)|अभी\s+(?:रुकें|रुकिए|ठहरें|नहीं|न\s+करें|जल्दबाज़ी\s+न\s+करें|जल्दी\s+न\s+करें|कदम\s+न\s+उठाएं|आगे\s+न\s+बढ़ें)|संभलकर|सावधान\s+रहें|नहीं(?:\s*[—–:,।-]|$))/,
  // Hinglish
  /^(?:rukein\b|ruko\b|rukiye\b|thoda\s+(?:rukein|ruko|wait\s+kar(?:ein|o))|abhi\s+(?:rukein|ruko|nahi|mat\s+(?:karein|karo|jao|switch|badlein|move)|wait\s+(?:karein|karo)|jaldbazi\s+mat|aage\s+mat\s+badh(?:ein|o)|sahi\s+(?:samay|time)\s+nahi)|wait\s+(?:karein|karo|kijiye)|jaldbazi\s+(?:mat|na)\b|sambhal\s*kar\b|nahi(?:\s*[,—–:-]|\s+abhi\b))/i,
];

const LEADING_MIXED_PATTERNS: RegExp[] = [
  // English
  /^(?:mixed\b|partly\b|partially\b|conditional\b|it\s+depends\b|depends\b|balanced\b|two-sided\b|prepare\s+first\b|prepare\s+now\b|go\s+slow\b|proceed\s+with\s+caution\b|yes,\s*(?:but|with\s+caution)\b|cautious\s+(?:yes|go)\b|steady\b(?:\s*[,—–:-]|\s+pacing|\s+phase))/i,
  // Hindi (Devanagari)
  /^(?:मिश्रित|मिला-जुला|मिला\s+जुला|आंशिक|संतुलित|सावधानी\s+के\s+साथ|सावधानी\s+से\s+आगे|पहले\s+तैयारी\s+करें|तैयारी\s+करें|हाँ,\s*(?:पर|लेकिन|सावधानी))/,
  // Hinglish
  /^(?:mixed\b|mila[\s-]jula\b|thoda\s+mixed\b|pehle\s+taiya?ri\s+kar(?:ein|o)|taiya?ri\s+kar(?:ein|o)|savdhani\s+(?:ke\s+saath|se\s+aage)|soch[\s-]samajh\s+kar\b|haan,\s*(?:par|lekin|thoda\s+savdhani))/i,
];

const LEADING_GO_PATTERNS: RegExp[] = [
  // English
  /^(?:go\b(?!\s+slow\b)(?!\s+carefully\b)|go\s+ahead\b|yes\b(?!\s*,?\s*(?:but\s+wait|with\s+caution))|proceed\b(?!\s+with\s+caution)|green\s+light\b|strong\s+yes\b|supportive\b|move\s+ahead\b|move\s+forward\b|take\s+the\s+step\b|clear\s+to\s+go\b|good\s+time\s+to\s+(?:go|act|move|switch|start)\b)/i,
  // Hindi (Devanagari)
  /^(?:आगे\s+बढ़ें|आगे\s+बढ़िए|हाँ(?:\s*[—–:,।-]|$)(?!\s*,?\s*(?:पर|लेकिन|सावधानी))|हां(?:\s*[—–:,।-]|$)(?!\s*,?\s*(?:पर|लेकिन|सावधानी))|बिल्कुल|कदम\s+बढ़ाएं|शुरू\s+करें|अनुकूल\s+समय\s+है|सही\s+समय\s+है\s+आगे|सकारात्मक\s+संकेत)/,
  // Hinglish
  /^(?:aage\s+badh(?:ein|o|iye)\b|haan(?:\s*[,—–:-]|$)(?!\s*,?\s*(?:par|lekin|savdhani))|han(?:\s*[,—–:-]|$)(?!\s*,?\s*(?:par|lekin|savdhani))|bilkul\b|kadam\s+badha(?:yein|o)\b|shuru\s+kar(?:ein|o)\b|accha\s+(?:samay|time)\s+hai\b|sahi\s+(?:samay|time)\s+hai\b)/i,
];

// Secondary first-sentence directional cues (when opening word is context like "For career, ...")
const SENTENCE_WAIT_PATTERNS: RegExp[] = [
  /\b(?:wait\s+(?:until|till|before|for\s+now)|hold\s+off\s+(?:for\s+now|until|before)|better\s+to\s+wait|not\s+the\s+right\s+time\s+to\s+(?:act|move|switch|start)|avoid\s+rushing\s+right\s+now|pause\s+before\s+(?:acting|committing|signing|switching))\b/i,
  /(?:अभी\s+रुकना\s+बेहतर|अभी\s+इंतज़ार\s+करना\s+बेहतर|अभी\s+जल्दबाज़ी\s+न\s+करें|अभी\s+सही\s+समय\s+नहीं\s+है)/,
  /\b(?:abhi\s+rukna\s+behtar|thoda\s+wait\s+kar(?:ein|na|o)|abhi\s+sahi\s+(?:time|samay)\s+nahi|abhi\s+jaldbazi\s+mat)\b/i,
];

const SENTENCE_MIXED_PATTERNS: RegExp[] = [
  /\b(?:mixed\s+(?:picture|signals?|outlook|timing|window)|both\s+support\s+and\s+caution|proceed\s+with\s+caution|prepare\s+first\s+before\s+(?:acting|switching|committing)|go\s+slow\s+and\s+steady)\b/i,
  /(?:मिला-जुला\s+(?:समय|संकेत|दौर)|मिश्रित\s+(?:संकेत|समय|परिणाम)|सावधानी\s+से\s+आगे\s+बढ़ें|पहले\s+तैयारी\s+करें)/,
  /\b(?:mila[\s-]jula\s+(?:samay|time|signal|phase)|mixed\s+(?:signals?|phase|time|window)|pehle\s+taiya?ri\s+kar(?:ein|o)|savdhani\s+se\s+aage\s+badh(?:ein|o))\b/i,
];

const SENTENCE_GO_PATTERNS: RegExp[] = [
  /\b(?:go\s+ahead\b|clear\s+green\s+light|strong\s+go\b|good\s+window\s+to\s+act\s+now|ready\s+to\s+move\s+ahead|supportive\s+to\s+move\s+forward\s+now)\b/i,
  /(?:आगे\s+बढ़ने\s+का\s+(?:अच्छा|सही|अनुकूल)\s+समय\s+है|अभी\s+आगे\s+बढ़\s+सकते\s+हैं)/,
  /\b(?:aage\s+badh(?:ne|ein)\s+ka\s+(?:accha|sahi)\s+(?:samay|time)\s+hai|abhi\s+aage\s+badh\s+sakte\s+hain)\b/i,
];

function matchFirst(text: string, patterns: RegExp[]): string | null {
  for (const re of patterns) {
    const m = text.match(re);
    if (m && m[0]) return m[0].trim();
  }
  return null;
}

/**
 * Extracts the opening directional advice ('go' | 'wait' | 'mixed') from the first
 * sentence of an answer across English, Hindi (Devanagari), and Hinglish.
 */
export function extractOpeningAdviceFromText(rawText: string | null | undefined): OpeningAdviceExtraction {
  const openingSnippet = typeof rawText === 'string' ? getOpeningSentence(rawText) : '';
  if (!openingSnippet) {
    return {bucket: null, matchedPhrase: null, openingSnippet: ''};
  }

  // 1. Check explicit leading words/phrases first (Wait -> Mixed -> Go order prevents "Don't go" matching Go)
  const leadWait = matchFirst(openingSnippet, LEADING_WAIT_PATTERNS);
  if (leadWait) return {bucket: 'wait', matchedPhrase: leadWait, openingSnippet};

  const leadMixed = matchFirst(openingSnippet, LEADING_MIXED_PATTERNS);
  if (leadMixed) return {bucket: 'mixed', matchedPhrase: leadMixed, openingSnippet};

  const leadGo = matchFirst(openingSnippet, LEADING_GO_PATTERNS);
  if (leadGo) return {bucket: 'go', matchedPhrase: leadGo, openingSnippet};

  // 2. Check explicit directional clauses inside the opening sentence
  const sentWait = matchFirst(openingSnippet, SENTENCE_WAIT_PATTERNS);
  if (sentWait) return {bucket: 'wait', matchedPhrase: sentWait, openingSnippet};

  const sentMixed = matchFirst(openingSnippet, SENTENCE_MIXED_PATTERNS);
  if (sentMixed) return {bucket: 'mixed', matchedPhrase: sentMixed, openingSnippet};

  const sentGo = matchFirst(openingSnippet, SENTENCE_GO_PATTERNS);
  if (sentGo) return {bucket: 'go', matchedPhrase: sentGo, openingSnippet};

  return {bucket: null, matchedPhrase: null, openingSnippet};
}

/**
 * Validates that an answer's opening advice matches its stored verdict chip/label.
 * Catches contradictions such as verdict='Wait' while opening text says 'Go' (or
 * Hindi/Hinglish equivalents) so validation cannot falsely report Pass.
 */
export function validateVerdictTextConsistency(input: {
  verdict?: string | null;
  openingText?: string | null;
  secondaryText?: string | null;
  language?: LanguageCode;
}): VerdictConsistencyResult {
  const expectedBucket = normalizeVerdictBucket(input.verdict);
  if (!expectedBucket) {
    return {
      valid: true,
      expectedBucket: null,
      actualBucket: null,
      matchedPhrase: null,
      reason: null,
    };
  }

  const primary = extractOpeningAdviceFromText(input.openingText);
  const extracted =
    primary.bucket !== null
      ? primary
      : extractOpeningAdviceFromText(input.secondaryText);

  if (!extracted.bucket) {
    return {
      valid: true,
      expectedBucket,
      actualBucket: null,
      matchedPhrase: null,
      reason: null,
    };
  }

  if (extracted.bucket !== expectedBucket) {
    return {
      valid: false,
      expectedBucket,
      actualBucket: extracted.bucket,
      matchedPhrase: extracted.matchedPhrase,
      reason: `Verdict/text mismatch: stored verdict "${input.verdict}" (${expectedBucket}) conflicts with opening advice "${extracted.matchedPhrase}" (${extracted.bucket})`,
    };
  }

  return {
    valid: true,
    expectedBucket,
    actualBucket: extracted.bucket,
    matchedPhrase: extracted.matchedPhrase,
    reason: null,
  };
}

export function buildVerdictAlignedOpeningCue(
  verdict: string | null | undefined,
  language: LanguageCode
): string {
  const bucket = normalizeVerdictBucket(verdict);
  if (bucket === 'wait') {
    if (language === 'hi') return 'अभी रुकें —';
    if (language === 'hinglish') return 'Abhi rukein —';
    return 'Wait —';
  }
  if (bucket === 'mixed') {
    if (language === 'hi') return 'मिला-जुला समय —';
    if (language === 'hinglish') return 'Mixed signals —';
    return 'Mixed —';
  }
  if (bucket === 'go') {
    if (language === 'hi') return 'आगे बढ़ें —';
    if (language === 'hinglish') return 'Aage badhein —';
    return 'Go ahead —';
  }
  return '';
}

/**
 * Enforces the runtime policy: validate verdict vs opening advice -> if mismatched,
 * regenerate once -> if still mismatched, block delivery with VerdictConsistencyBlockedError.
 */
export async function enforceVerdictConsistencyGuard<T>(params: {
  verdict: string | null | undefined;
  initialValue: T;
  getOpeningText: (value: T) => {openingText?: string | null; secondaryText?: string | null};
  regenerateOnce: () => Promise<T> | T;
  language?: LanguageCode;
}): Promise<{
  value: T;
  regenerated: boolean;
  initialCheck: VerdictConsistencyResult;
  finalCheck: VerdictConsistencyResult;
}> {
  const initialTexts = params.getOpeningText(params.initialValue);
  const initialCheck = validateVerdictTextConsistency({
    verdict: params.verdict,
    openingText: initialTexts.openingText,
    secondaryText: initialTexts.secondaryText,
    language: params.language,
  });

  if (initialCheck.valid) {
    return {
      value: params.initialValue,
      regenerated: false,
      initialCheck,
      finalCheck: initialCheck,
    };
  }

  const regeneratedValue = await params.regenerateOnce();
  const finalTexts = params.getOpeningText(regeneratedValue);
  const finalCheck = validateVerdictTextConsistency({
    verdict: params.verdict,
    openingText: finalTexts.openingText,
    secondaryText: finalTexts.secondaryText,
    language: params.language,
  });

  if (!finalCheck.valid) {
    throw new VerdictConsistencyBlockedError(
      finalCheck.reason || 'Answer blocked: opening advice still contradicts verdict after regeneration.',
      finalCheck.expectedBucket,
      finalCheck.actualBucket
    );
  }

  return {
    value: regeneratedValue,
    regenerated: true,
    initialCheck,
    finalCheck,
  };
}
