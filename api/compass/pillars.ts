import {
  PILLAR_KEYS,
  type PillarDefinition,
  type PillarKey,
  type PillarRatingsMap,
} from '../../src/types/compass.ts';
import type {LanguageCode, SituationKey} from '../../src/types/divtara.ts';

export const TRUST_LINE = 'Calculated by our astrology engine and translated into calm, practical steps.';

export const CANONICAL_PILLARS: readonly PillarDefinition[] = [
  {
    key: 'dharma',
    name_en: 'Career & Work',
    name_hinglish: 'Career & Work',
    name_hi: 'करियर',
    subtitle_en: 'Job, business, study & direction',
    subtitle_hinglish: 'Job, business, padhai aur direction',
    subtitle_hi: 'नौकरी, व्यवसाय, पढ़ाई और दिशा',
    description_en:
      'Your craft, career path, studies, moves, and the work that gives your days direction.',
    description_hinglish:
      'Aapka kaam, career decisions, padhai, relocation aur woh direction jo din ko meaning de.',
    description_hi:
      'आपका कार्य, करियर, पढ़ाई, स्थान परिवर्तन और वह दिशा जो आपके जीवन को उद्देश्य देती है।',
    icon: 'compass',
    color: '#2E4A7D',
    accentBg: '#EAEFF6',
    sort_order: 1,
  },
  {
    key: 'artha',
    name_en: 'Money',
    name_hinglish: 'Money',
    name_hi: 'पैसा',
    subtitle_en: 'Income, savings & financial stability',
    subtitle_hinglish: 'Aamdani, savings, security aur goals',
    subtitle_hi: 'आय, बचत और आर्थिक स्थिरता',
    description_en:
      'Income, savings buffers, EMIs, property choices, and material steadiness for you and your family.',
    description_hinglish:
      'Monthly cash flow, savings buffer, EMIs, business stability aur family ki financial safety.',
    description_hi:
      'आय, बचत, आर्थिक सुरक्षा, संपत्ति निर्णय और परिवार की व्यावहारिक स्थिरता।',
    icon: 'coin',
    color: '#C9962B',
    accentBg: '#FBF4E4',
    sort_order: 2,
  },
  {
    key: 'kama',
    name_en: 'Love & Family',
    name_hinglish: 'Love & Family',
    name_hi: 'प्यार और परिवार',
    subtitle_en: 'Partner, marriage, home & loved ones',
    subtitle_hinglish: 'Partner, shaadi, parivaar aur rishte',
    subtitle_hi: 'प्रेम, विवाह, परिवार और अपने लोग',
    description_en:
      'Partnership, marriage timing, family bonds, honest boundaries, and everyday warmth.',
    description_hinglish:
      'Love, marriage, spouse ya partner ke saath alignment, parivaar ke rishte aur everyday warmth.',
    description_hi:
      'प्रेम, विवाह, जीवनसाथी के साथ तालमेल, पारिवारिक संबंध और दैनिक जीवन का आनंद।',
    icon: 'heart',
    color: '#B4535A',
    accentBg: '#F9ECEE',
    sort_order: 3,
  },
  {
    key: 'moksha',
    name_en: 'Peace of Mind',
    name_hinglish: 'Peace of Mind',
    name_hi: 'मन की शांति',
    subtitle_en: 'Calm, clarity & feeling grounded',
    subtitle_hinglish: 'Sukoon, inner calm aur clarity',
    subtitle_hi: 'सुकून, स्पष्टता और मानसिक शांति',
    description_en:
      'Unsticking heavy seasons, mental quiet, daily reflection, and letting go of old loops.',
    description_hinglish:
      'Atke hue phase se bahar nikalna, mental peace, quiet reflection aur steady inner grounding.',
    description_hi:
      'अटकेपन से बाहर निकलना, मानसिक शांति, आत्म-चिंतन और सुकून।',
    icon: 'lotus',
    color: '#7C93A6',
    accentBg: '#EEF2F5',
    sort_order: 4,
  },
  {
    key: 'swasthya',
    name_en: 'Health',
    name_hinglish: 'Health',
    name_hi: 'सेहत',
    subtitle_en: 'Body, energy, rest & recovery',
    subtitle_hinglish: 'Neend, energy, stress aur body rhythm',
    subtitle_hi: 'शरीर, ऊर्जा, नींद और विश्राम',
    description_en:
      'The foundation beneath every decision: energy levels, sleep quality, stress pacing, and recovery.',
    description_hinglish:
      'Har decision ka base: daily energy, sleep quality, stress pacing aur body ki recovery.',
    description_hi:
      'हर निर्णय की नींव: दैनिक ऊर्जा, नींद की गुणवत्ता, तनाव संतुलन और विश्राम।',
    icon: 'leaf',
    color: '#C46A17',
    accentBg: '#FBF1E8',
    isFoundation: true,
    sort_order: 5,
  },
] as const;

export const PILLAR_BY_KEY: Record<PillarKey, PillarDefinition> = {
  dharma: CANONICAL_PILLARS[0],
  artha: CANONICAL_PILLARS[1],
  kama: CANONICAL_PILLARS[2],
  moksha: CANONICAL_PILLARS[3],
  swasthya: CANONICAL_PILLARS[4],
};

export const DEFAULT_PILLAR_RATINGS: PillarRatingsMap = {
  dharma: 3,
  artha: 3,
  kama: 3,
  moksha: 3,
  swasthya: 3,
};

export function isPillarKey(value: unknown): value is PillarKey {
  return typeof value === 'string' && (PILLAR_KEYS as readonly string[]).includes(value);
}

export function normalizePillarKey(value: unknown, fallback: PillarKey = 'dharma'): PillarKey {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.trim().toLowerCase();
  if (isPillarKey(cleaned)) return cleaned;
  return mapSituationToPillar(cleaned, fallback);
}

/**
 * Maps legacy Divtara/Divyantar situation keys and Ask topics cleanly onto the 5 Life Compass pillars:
 * career -> dharma
 * money -> artha
 * relationships / love / marriage -> kama
 * family -> kama
 * study -> dharma
 * move -> dharma
 * decision -> dharma
 * health-general / health_general -> swasthya
 * stuck / feeling stuck -> moksha
 */
export function mapSituationToPillar(
  situationOrTopic: string | null | undefined,
  fallback: PillarKey = 'dharma'
): PillarKey {
  const key = (situationOrTopic ?? '').trim().toLowerCase();
  if (!key) return fallback;
  if (isPillarKey(key)) return key;

  switch (key) {
    case 'career':
    case 'work':
    case 'study':
    case 'studies':
    case 'move':
    case 'relocation':
    case 'decision':
    case 'big_decision':
      return 'dharma';
    case 'money':
    case 'finance':
    case 'wealth':
      return 'artha';
    case 'love':
    case 'marriage':
    case 'marriage_love':
    case 'relationships':
    case 'relationship':
    case 'family':
    case 'family_children':
      return 'kama';
    case 'health-general':
    case 'health_general':
    case 'health':
    case 'wellness':
    case 'sleep':
    case 'energy':
      return 'swasthya';
    case 'stuck':
    case 'feeling_stuck':
    case 'feeling stuck':
    case 'blocks':
    case 'peace':
    case 'meaning':
      return 'moksha';
    default:
      return fallback;
  }
}

/**
 * Reverse maps a PillarKey back to a legacy SituationKey so all existing playbooks,
 * context questions, intake questions, Ask bank selectors, and Clarity Pack pipelines
 * stay 100% compatible.
 */
export function mapPillarToLegacySituation(pillar: PillarKey): SituationKey {
  switch (pillar) {
    case 'dharma':
      return 'career';
    case 'artha':
      return 'money';
    case 'kama':
      return 'love';
    case 'moksha':
      return 'stuck';
    case 'swasthya':
      return 'stuck';
  }
}

export function getPillarLocalizedName(
  pillar: PillarKey,
  language: LanguageCode = 'en',
  _customPillars?: PillarDefinition[]
): string {
  const def = PILLAR_BY_KEY[pillar] ?? PILLAR_BY_KEY.dharma;
  if (language === 'hi') return def.name_hi;
  if (language === 'hinglish') return def.name_hinglish;
  return def.name_en;
}

export function getPillarLocalizedSubtitle(
  pillar: PillarKey,
  language: LanguageCode = 'en',
  customPillars?: PillarDefinition[]
): string {
  const def = customPillars?.find((p) => p.key === pillar) ?? PILLAR_BY_KEY[pillar];
  if (language === 'hi') return def.subtitle_hi;
  if (language === 'hinglish') return def.subtitle_hinglish;
  return def.subtitle_en;
}

export function getPillarShortTopicLabel(
  pillar: PillarKey,
  language: LanguageCode = 'en'
): string {
  return getPillarLocalizedName(pillar, language);
}

/**
 * Picks the lowest-rated pillar as the preselected Primary Focus.
 * Tie-break order follows canonical pillar order (dharma -> artha -> kama -> moksha -> swasthya).
 */
export function pickDefaultPrimaryFocus(ratings: Partial<PillarRatingsMap>): PillarKey {
  let lowestKey: PillarKey = 'dharma';
  let lowestScore = 6;
  for (const key of PILLAR_KEYS) {
    const raw = ratings[key];
    const score = typeof raw === 'number' && Number.isFinite(raw) ? raw : 3;
    if (score < lowestScore) {
      lowestScore = score;
      lowestKey = key;
    }
  }
  return lowestKey;
}

export function validatePillarRatings(raw: unknown): {
  valid: boolean;
  ratings: PillarRatingsMap;
  error: string | null;
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      valid: false,
      ratings: {...DEFAULT_PILLAR_RATINGS},
      error: 'Please rate all five life areas from 1 to 5.',
    };
  }
  const obj = raw as Record<string, unknown>;
  const out = {...DEFAULT_PILLAR_RATINGS};
  for (const key of PILLAR_KEYS) {
    const num = Number(obj[key]);
    if (!Number.isInteger(num) || num < 1 || num > 5) {
      return {
        valid: false,
        ratings: out,
        error: `Rating for ${key} must be a whole number from 1 to 5.`,
      };
    }
    out[key] = num;
  }
  return {valid: true, ratings: out, error: null};
}

export const MAX_UNSETTLED_NOTE_LENGTH = 200;

export function validateUnsettledNote(raw: unknown): {
  valid: boolean;
  value: string;
  error: string | null;
} {
  if (raw === undefined || raw === null) {
    return {valid: true, value: '', error: null};
  }
  if (typeof raw !== 'string') {
    return {valid: false, value: '', error: 'Note must be plain text.'};
  }
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (trimmed.length > MAX_UNSETTLED_NOTE_LENGTH) {
    return {
      valid: false,
      value: trimmed.slice(0, MAX_UNSETTLED_NOTE_LENGTH),
      error: `Please keep this within ${MAX_UNSETTLED_NOTE_LENGTH} characters.`,
    };
  }
  return {valid: true, value: trimmed, error: null};
}

export {PILLAR_KEYS};
