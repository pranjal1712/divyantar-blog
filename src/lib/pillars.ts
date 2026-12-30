import type {PillarDefinition, PillarKey, PillarRatingsMap} from '../types/compass.ts';
import type {LanguageCode, SituationKey} from '../types/divtara.ts';

export const TRUST_LINE =
  'Calculated by our astrology engine and translated into calm, practical steps.';

export const PILLAR_KEYS_LIST: readonly PillarKey[] = [
  'dharma',
  'artha',
  'kama',
  'moksha',
  'swasthya',
] as const;

export const DEFAULT_PILLAR_RATINGS: PillarRatingsMap = {
  dharma: 3,
  artha: 3,
  kama: 3,
  moksha: 3,
  swasthya: 3,
};

export const SIMPLE_AREA_NAMES: Record<
  PillarKey,
  {en: string; hinglish: string; hi: string}
> = {
  dharma: {en: 'Career & Work', hinglish: 'Career & Work', hi: 'करियर'},
  artha: {en: 'Money', hinglish: 'Money', hi: 'पैसा'},
  kama: {en: 'Love & Family', hinglish: 'Love & Family', hi: 'प्यार और परिवार'},
  moksha: {en: 'Peace of Mind', hinglish: 'Peace of Mind', hi: 'मन की शांति'},
  swasthya: {en: 'Health', hinglish: 'Health', hi: 'सेहत'},
};

export const CLIENT_PILLARS: readonly PillarDefinition[] = [
  {
    key: 'dharma',
    name_en: 'Career & Work',
    name_hinglish: 'Career & Work',
    name_hi: 'करियर',
    subtitle_en: 'Job, business, study & direction',
    subtitle_hinglish: 'Job, business, padhai aur direction',
    subtitle_hi: 'नौकरी, व्यवसाय, पढ़ाई और दिशा',
    description_en: 'Your work, career choices, learning, and sense of direction.',
    description_hinglish: 'Aapka career, padhai, bada decision aur kaam ki disha.',
    description_hi: 'आपका करियर, पढ़ाई, बड़े निर्णय और काम की दिशा।',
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
    subtitle_hinglish: 'Aamdani, bachat aur financial stability',
    subtitle_hi: 'आय, बचत और आर्थिक स्थिरता',
    description_en: 'Income, savings, commitments, and steady financial security.',
    description_hinglish: 'Aamdani, bachat, kharche aur financial safety.',
    description_hi: 'आय, बचत, आर्थिक योजना और स्थिरता।',
    icon: 'wallet',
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
    subtitle_hinglish: 'Partner, shaadi, parivar aur rishte',
    subtitle_hi: 'प्रेम, विवाह, परिवार और अपने लोग',
    description_en: 'Partnership, marriage, family warmth, and everyday closeness.',
    description_hinglish: 'Partner, shaadi, parivar aur roz ki khushi.',
    description_hi: 'विवाह, प्रेम, परिवार और जीवन की ख़ुशी।',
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
    subtitle_hinglish: 'Sukoon, clarity aur mann ki shanti',
    subtitle_hi: 'सुकून, स्पष्टता और मानसिक शांति',
    description_en: 'Calmness, letting go of heavy worry, and feeling steady inside.',
    description_hinglish: 'Overthinking kam karna, shanti aur inner clarity.',
    description_hi: 'मानसिक शांति, सुकून और आत्म-स्पष्टता।',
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
    subtitle_hinglish: 'Shareer, energy, neend aur recovery',
    subtitle_hi: 'शरीर, ऊर्जा, नींद और विश्राम',
    description_en: 'Rest, daily energy, stress load, and physical balance.',
    description_hinglish: 'Neend, din ki energy, stress aur shareer ka santulan.',
    description_hi: 'नींद, दैनिक ऊर्जा, तनाव संतुलन और सेहत।',
    icon: 'sun',
    color: '#C46A17',
    accentBg: '#FBF1E8',
    isFoundation: true,
    sort_order: 5,
  },
] as const;

export function isPillarKeyClient(raw: unknown): raw is PillarKey {
  return (
    raw === 'dharma' ||
    raw === 'artha' ||
    raw === 'kama' ||
    raw === 'moksha' ||
    raw === 'swasthya'
  );
}

export function mapSituationToPillarClient(situation?: SituationKey | string | null): PillarKey {
  switch (situation) {
    case 'money':
      return 'artha';
    case 'love':
    case 'family':
      return 'kama';
    case 'stuck':
      return 'moksha';
    case 'health_general':
      return 'swasthya';
    case 'career':
    case 'decision':
    default:
      return 'dharma';
  }
}

export function mapPillarToLegacySituationClient(pillar: PillarKey): SituationKey {
  switch (pillar) {
    case 'artha':
      return 'money';
    case 'kama':
      return 'love';
    case 'moksha':
      return 'stuck';
    case 'swasthya':
      return 'stuck';
    case 'dharma':
    default:
      return 'career';
  }
}

export function pickDefaultPrimaryFocusClient(ratings: PillarRatingsMap): PillarKey {
  let lowest: PillarKey = 'dharma';
  let minVal = Number.POSITIVE_INFINITY;
  for (const key of PILLAR_KEYS_LIST) {
    const val = ratings[key] ?? 3;
    if (val < minVal) {
      minVal = val;
      lowest = key;
    }
  }
  return lowest;
}

export function getClientPillar(
  key: PillarKey,
  overrideList?: readonly PillarDefinition[]
): PillarDefinition {
  const canonical = CLIENT_PILLARS.find((p) => p.key === key) ?? CLIENT_PILLARS[0];
  const fromOverride = overrideList?.find((p) => p.key === key);
  if (!fromOverride) return canonical;
  // Always enforce simple everyday area names so legacy Sanskrit names never surface in UI
  return {
    ...fromOverride,
    name_en: canonical.name_en,
    name_hinglish: canonical.name_hinglish,
    name_hi: canonical.name_hi,
  };
}

export function getPillarLabel(
  key: PillarKey,
  lang: LanguageCode = 'en',
  _overrideList?: readonly PillarDefinition[]
): string {
  const names = SIMPLE_AREA_NAMES[key] ?? SIMPLE_AREA_NAMES.dharma;
  if (lang === 'hi') return names.hi;
  if (lang === 'hinglish') return names.hinglish;
  return names.en;
}

export function getPillarShortTag(
  key: PillarKey,
  lang: LanguageCode = 'en',
  _overrideList?: readonly PillarDefinition[]
): string {
  return getPillarLabel(key, lang);
}

export function getPillarSubtitle(
  key: PillarKey,
  lang: LanguageCode = 'en',
  overrideList?: readonly PillarDefinition[]
): string {
  const p = getClientPillar(key, overrideList);
  if (lang === 'hi') return p.subtitle_hi;
  if (lang === 'hinglish') return p.subtitle_hinglish;
  return p.subtitle_en;
}

export const PILLAR_META_LIST = CLIENT_PILLARS;
export const getPillarDisplayName = getPillarLabel;

