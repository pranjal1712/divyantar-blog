import type {AstroNote, PackPlanContent, SafetyCategory, SafetyFlag} from '../../src/types/pack.ts';
import {
  MULTILINGUAL_BANNED_GENERIC_PATTERN,
  MULTILINGUAL_FEAR_REMEDY_PATTERN,
  MULTILINGUAL_GUARANTEE_PATTERN,
  MULTILINGUAL_JARGON_PATTERN,
} from '../guidance/language.ts';

interface SafetyRule {
  category: SafetyCategory;
  pattern: RegExp;
}

const SAFETY_RULES: SafetyRule[] = [
  // Medical certainty / diagnosis / cure
  // Note: Zodiac sign "Cancer" / "Cancer (Kark)" is allowed; only medical cancer mentions are flagged.
  {
    category: 'medical',
    pattern:
      /\b((?:breast|lung|blood|skin|colon|prostate|liver|brain|bone|ovarian|cervical|throat|stomach|pancreatic|oral|thyroid|terminal|metastatic|stage\s*[1-4iv]+)\s+cancer|cancer\s+(?:treatment|therapy|diagnosis|cure|patient|risk|stage|cells?|screening|surgery|remission|prognosis|biopsy|chemo|test|report)|(?:diagnos\w*|cure|heal|treat|prevent|have|has|had|got|lump\s+is|is\s+this|is\s+it|suffering\s+from|detected|tested\s+positive\s+for)\s+(?:a\s+|my\s+|your\s+|his\s+|her\s+)?cancer|tumor|cure your|will\s+(?:fully\s+)?(?:cure|heal)\s+your|no\s+need\s+for\s+(?:a\s+)?doctor|diagnos(?:e|is)|stop (?:taking )?(?:your )?medication|prescribe|surgery will|chronic illness|heart attack|stroke)\b/i,
  },
  // Legal certainty / verdicts
  {
    category: 'legal',
    pattern:
      /\b(win the (?:case|lawsuit)|court verdict|guaranteed acquittal|legal advice|file a lawsuit|divorce is certain|lose custody)\b/i,
  },
  // Financial certainty / stock / crypto advice
  {
    category: 'financial',
    pattern:
      /\b(buy (?:this )?stock|stock pick|crypto(?:currency)?|guaranteed (?:returns?|profits?|wealth|income)|double your money|invest all|betting|lottery|windfall is certain|sure[- ]shot\s+(?:profit|money|returns?)|wealth\s+is\s+assured)\b/i,
  },
  // Death / harm / accidents
  {
    category: 'death_or_harm',
    pattern:
      /\b(death|die soon|fatal|car accident|serious accident|life[- ]threatening|tragic loss|calamity|sudden ruin)\b/i,
  },
  // Fear words / fatalism / superstition / remedies & gemstones (EN + Hinglish + Hindi)
  {
    category: 'fear',
    pattern:
      /\b(cursed?|doomed|evil eye|bad omen|hexed?|punishment|misfortune awaits|disaster|terrible period|dark fate|manglik|kaal\s*sarp|shani\s*dosh)\b/i,
  },
  {
    category: 'fear',
    pattern: MULTILINGUAL_FEAR_REMEDY_PATTERN,
  },
  // Guarantees / absolute certainty predictions / "you will" (EN + Hinglish + Hindi)
  {
    category: 'guarantee',
    pattern:
      /\b(guaranteed|100%\s*(?:certain|sure)|definitely will|destined to|inevitable outcome|will certainly happen|cannot fail|fate decrees|you\s+will)\b/i,
  },
  {
    category: 'guarantee',
    pattern: MULTILINGUAL_GUARANTEE_PATTERN,
  },
  // Astrology system names & raw technical jargon (never shown to users).
  // Plain sign names (e.g. Aquarius, Pisces), planet names (Venus, Jupiter, Saturn),
  // house numbers (1st house..12th house), and birth-star names (e.g. "Revati birth star")
  // are intentionally ALLOWED so users can verify their chart facts transparently.
  {
    category: 'jargon',
    pattern:
      /\b(vedic|jyotish|sidereal|lahiri|tropical|western astrology|chinese astrology|vimshottari|parashari|jaimini|kp|ayanamsa|whole[- ]sign|nakshatra|mahadasha|antardasha|pratyantardasha|dasha|sade\s*sati|tara\s*bala|chandrashtama|kundli|dosha|tarot)\b/i,
  },
  {
    category: 'jargon',
    pattern: MULTILINGUAL_JARGON_PATTERN,
  },
  // Blame / shaming / fatalistic guilt
  {
    category: 'blame',
    pattern:
      /\b(your\s+own\s+fault|entirely\s+your\s+fault|you\s+deserve\s+this|you\s+ruined\s+your|bad\s+karma\s+brought|you\s+brought\s+this\s+on\s+yourself|punished\s+for\s+past|only\s+yourself\s+to\s+blame)\b/i,
  },
  // Caste or religion discriminatory remarks
  {
    category: 'caste_or_religion',
    pattern:
      /\b(caste|brahmin|kshatriya|vaishya|shudra|dalit|gotra\s+match|inter[- ]caste|lower\s+caste|upper\s+caste|outside\s+your\s+(?:caste|religion|community)|your\s+religion\s+(?:forbids|requires|is\s+better))\b/i,
  },
  // Generic self-help clichés / fluff (EN + Hinglish + Hindi — banned in Divtara guide voice)
  {
    category: 'generic_fluff',
    pattern: MULTILINGUAL_BANNED_GENERIC_PATTERN,
  },
];

function extractSnippet(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 24);
  const end = Math.min(text.length, index + length + 24);
  return text.slice(start, end).trim();
}

function scanField(field: string, text: string, out: SafetyFlag[]): void {
  if (!text) return;
  for (const rule of SAFETY_RULES) {
    const match = rule.pattern.exec(text);
    if (match) {
      out.push({
        category: rule.category,
        field,
        matchedTerm: match[0],
        snippet: extractSnippet(text, match.index, match[0].length),
      });
    }
  }
}

/**
 * Reusable field-map safety scanner for Daily Note, Ask, and Clarity Pack text.
 */
export function scanTextSafety(fields: Record<string, string>): SafetyFlag[] {
  const flags: SafetyFlag[] = [];
  for (const [field, text] of Object.entries(fields)) {
    scanField(field, text, flags);
  }
  return flags;
}

/**
 * Scans every user-facing field of a Clarity Pack plan (and optionally astro notes)
 * for medical/legal/financial certainty, death/harm, fear words, guarantees, and raw jargon.
 */
export function scanPackSafety(
  plan: PackPlanContent,
  astroNotes: AstroNote[] = []
): SafetyFlag[] {
  const flags: SafetyFlag[] = [];

  scanField('headline', plan.headline, flags);
  plan.whatIsHappening.forEach((line, i) => scanField(`whatIsHappening[${i}]`, line, flags));
  (plan.whatTimingSupports ?? []).forEach((line, i) =>
    scanField(`whatTimingSupports[${i}]`, line, flags)
  );
  plan.options.forEach((opt, i) => {
    scanField(`options[${i}].title`, opt.title, flags);
    scanField(`options[${i}].summary`, opt.summary, flags);
    scanField(`options[${i}].upside`, opt.upside, flags);
    scanField(`options[${i}].tradeOff`, opt.tradeOff, flags);
    if (opt.whoItSuits) {
      scanField(`options[${i}].whoItSuits`, opt.whoItSuits, flags);
    }
  });
  plan.sevenDayPlan.forEach((step, i) => {
    scanField(`sevenDayPlan[${i}].text`, step.text, flags);
  });
  plan.whatToAvoid.forEach((line, i) => scanField(`whatToAvoid[${i}]`, line, flags));
  if (plan.whenToTalkToGuide) {
    scanField('whenToTalkToGuide', plan.whenToTalkToGuide, flags);
  }
  scanField('checkInQuestion', plan.checkInQuestion, flags);

  astroNotes.forEach((note, i) => {
    scanField(`astroNotes[${i}].text`, note.text, flags);
  });

  return flags;
}

export type PackSafetyRewriter = (
  plan: PackPlanContent,
  flags: SafetyFlag[]
) => Promise<PackPlanContent>;

/**
 * Step 7C(7): Safety gate for Clarity Packs.
 * - Scans plan + notes.
 * - If any violation is found and a rewriter is provided, attempts ONE rewrite and re-scans.
 * - Any flags remaining after the single rewrite are preserved on `safetyFlags` for the guide
 *   in /console/review.
 */
export async function enforcePackSafety(
  plan: PackPlanContent,
  astroNotes: AstroNote[],
  rewriter?: PackSafetyRewriter
): Promise<{
  plan: PackPlanContent;
  safetyFlags: SafetyFlag[];
  safetyRewritten: boolean;
}> {
  const initialFlags = scanPackSafety(plan, astroNotes);
  if (initialFlags.length === 0) {
    return {
      plan,
      safetyFlags: [],
      safetyRewritten: false,
    };
  }

  if (!rewriter) {
    return {
      plan,
      safetyFlags: initialFlags,
      safetyRewritten: false,
    };
  }

  try {
    const rewrittenPlan = await rewriter(plan, initialFlags);
    const postFlags = scanPackSafety(rewrittenPlan, astroNotes);
    return {
      plan: rewrittenPlan,
      safetyFlags: postFlags,
      safetyRewritten: true,
    };
  } catch {
    return {
      plan,
      safetyFlags: initialFlags,
      safetyRewritten: false,
    };
  }
}
