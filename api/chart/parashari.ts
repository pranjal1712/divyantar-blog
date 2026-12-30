import type {
  AscendantInfo,
  HouseInfo,
  PlanetKey,
  PlanetPosition,
  SignName,
} from '../../src/types/chart.ts';
import {PLANET_ORDER, SIGNS, SIGN_LORDS, roundTo} from './constants.ts';

export type PlanetDignity =
  | 'exalted'
  | 'moolatrikona'
  | 'own_sign'
  | 'friendly'
  | 'neutral'
  | 'enemy'
  | 'debilitated';

export interface DivisionalPlacement {
  planet: PlanetKey;
  signIndex: number;
  sign: SignName;
  lord: PlanetKey;
  houseFromDivisionalAsc: number; // 1..12
}

export interface DivisionalChartSummary {
  division: 'D4' | 'D7' | 'D9' | 'D10' | 'D24';
  ascendantSignIndex: number;
  ascendantSign: SignName;
  ascendantLord: PlanetKey;
  tenthHouseSign: SignName;
  tenthHouseLord: PlanetKey;
  tenthLordSign: SignName;
  tenthLordHouse: number;
  planetsInTenth: PlanetKey[];
  planets: Record<PlanetKey, DivisionalPlacement>;
}

export interface CharaKarakaEntry {
  role: 'Atmakaraka' | 'Amatyakaraka' | 'Bhratrukaraka' | 'Matrukaraka' | 'Putrakaraka' | 'Gnatikaraka' | 'Darakaraka';
  planet: PlanetKey;
  degreeInSign: number;
  sign: SignName;
  house: number;
}

export interface ParashariTenthSummary {
  tenthHouseSign: SignName;
  tenthHouseLord: PlanetKey;
  tenthLordSign: SignName;
  tenthLordHouse: number;
  tenthLordDignity: PlanetDignity;
  planetsInTenth: Array<{planet: PlanetKey; sign: SignName; dignity: PlanetDignity}>;
  tenthFromMoonSign: SignName;
  tenthFromMoonLord: PlanetKey;
  planetsInTenthFromMoon: PlanetKey[];
  planetsAspectingTenth: PlanetKey[];
  strongestPlanetAspectingTenth: PlanetKey | null;
}

export interface ParashariExtendedData {
  dignities: Record<PlanetKey, PlanetDignity>;
  /** For each whole-sign house 1..12, planets casting Vedic Drishti onto that house */
  aspectsOnHouse: Record<number, PlanetKey[]>;
  d4: DivisionalChartSummary;
  d7: DivisionalChartSummary;
  d9: DivisionalChartSummary;
  d10: DivisionalChartSummary;
  d24: DivisionalChartSummary;
  atmakaraka: CharaKarakaEntry;
  amatyakaraka: CharaKarakaEntry;
  charaKarakas: CharaKarakaEntry[];
  tenthHouseSummary: ParashariTenthSummary;
  yogas: string[];
}

// Exaltation sign index (0=Aries .. 11=Pisces)
const EXALTATION_SIGN: Record<PlanetKey, number> = {
  Sun: 0, // Aries
  Moon: 1, // Taurus
  Mars: 9, // Capricorn
  Mercury: 5, // Virgo
  Jupiter: 3, // Cancer
  Venus: 11, // Pisces
  Saturn: 6, // Libra
  Rahu: 1, // Taurus (traditional Parashari)
  Ketu: 7, // Scorpio
};

// Debilitation sign index (exact opposite of exaltation)
const DEBILITATION_SIGN: Record<PlanetKey, number> = {
  Sun: 6, // Libra
  Moon: 7, // Scorpio
  Mars: 3, // Cancer
  Mercury: 11, // Pisces
  Jupiter: 9, // Capricorn
  Venus: 5, // Virgo
  Saturn: 0, // Aries
  Rahu: 7, // Scorpio
  Ketu: 1, // Taurus
};

// Moolatrikona sign + degree bounds [start, end)
const MOOLATRIKONA: Partial<Record<PlanetKey, {signIndex: number; minDeg: number; maxDeg: number}>> = {
  Sun: {signIndex: 4, minDeg: 0, maxDeg: 20}, // Leo 0..20
  Moon: {signIndex: 1, minDeg: 3, maxDeg: 30}, // Taurus 3..30
  Mars: {signIndex: 0, minDeg: 0, maxDeg: 12}, // Aries 0..12
  Mercury: {signIndex: 5, minDeg: 15, maxDeg: 20}, // Virgo 15..20
  Jupiter: {signIndex: 8, minDeg: 0, maxDeg: 10}, // Sagittarius 0..10
  Venus: {signIndex: 6, minDeg: 0, maxDeg: 15}, // Libra 0..15
  Saturn: {signIndex: 10, minDeg: 0, maxDeg: 20}, // Aquarius 0..20
};

const NATURAL_FRIENDS: Record<PlanetKey, PlanetKey[]> = {
  Sun: ['Moon', 'Mars', 'Jupiter'],
  Moon: ['Sun', 'Mercury'],
  Mars: ['Sun', 'Moon', 'Jupiter'],
  Mercury: ['Sun', 'Venus'],
  Jupiter: ['Sun', 'Moon', 'Mars'],
  Venus: ['Mercury', 'Saturn'],
  Saturn: ['Mercury', 'Venus'],
  Rahu: ['Mercury', 'Venus', 'Saturn'],
  Ketu: ['Mars', 'Jupiter', 'Venus'],
};

const NATURAL_ENEMIES: Record<PlanetKey, PlanetKey[]> = {
  Sun: ['Venus', 'Saturn'],
  Moon: [],
  Mars: ['Mercury'],
  Mercury: ['Moon'],
  Jupiter: ['Mercury', 'Venus'],
  Venus: ['Sun', 'Moon'],
  Saturn: ['Sun', 'Moon', 'Mars'],
  Rahu: ['Sun', 'Moon', 'Mars'],
  Ketu: ['Sun', 'Moon', 'Saturn'],
};

export const DIGNITY_RANK: Record<PlanetDignity, number> = {
  exalted: 7,
  moolatrikona: 6,
  own_sign: 5,
  friendly: 4,
  neutral: 3,
  enemy: 2,
  debilitated: 1,
};

export function computePlanetDignity(
  planet: PlanetKey,
  signIndex: number,
  degreeInSign: number
): PlanetDignity {
  if (EXALTATION_SIGN[planet] === signIndex) {
    // Moon in Taurus 0..3 is exalted, 3..30 is Moolatrikona (still top dignity)
    if (planet === 'Moon' && degreeInSign > 3) return 'moolatrikona';
    // Mercury in Virgo 0..15 exalted, 15..20 moolatrikona, 20..30 own
    if (planet === 'Mercury' && degreeInSign >= 15 && degreeInSign < 20) return 'moolatrikona';
    if (planet === 'Mercury' && degreeInSign >= 20) return 'own_sign';
    return 'exalted';
  }
  if (DEBILITATION_SIGN[planet] === signIndex) {
    return 'debilitated';
  }
  const mt = MOOLATRIKONA[planet];
  if (mt && mt.signIndex === signIndex && degreeInSign >= mt.minDeg && degreeInSign < mt.maxDeg) {
    return 'moolatrikona';
  }
  const signLord = SIGN_LORDS[signIndex];
  if (signLord === planet) {
    return 'own_sign';
  }
  if (NATURAL_FRIENDS[planet].includes(signLord)) {
    return 'friendly';
  }
  if (NATURAL_ENEMIES[planet].includes(signLord)) {
    return 'enemy';
  }
  return 'neutral';
}

/**
 * Standard Parashari Navamsha (D9) sign index from sidereal longitude:
 * 9 divisions of 3°20' per sign:
 *  Fire (0,4,8) start Aries (0)
 *  Earth (1,5,9) start Capricorn (9)
 *  Air (2,6,10) start Libra (6)
 *  Water (3,7,11) start Cancer (3)
 */
export function computeD9SignIndex(signIndex: number, degreeInSign: number): number {
  const part = Math.min(8, Math.max(0, Math.floor(degreeInSign / (30 / 9))));
  const mod = signIndex % 4;
  const startSign = mod === 0 ? 0 : mod === 1 ? 9 : mod === 2 ? 6 : 3;
  return (startSign + part) % 12;
}

/**
 * Standard Parashari Dashamsha (D10) sign index from sidereal longitude:
 * 10 divisions of 3°00' per sign:
 *  Odd signs (Aries=0, Gemini=2, Leo=4, Libra=6, Sag=8, Aqu=10) start from the same sign.
 *  Even signs (Taurus=1, Cancer=3, Virgo=5, Sco=7, Cap=9, Pis=11) start from the 9th sign from it (+8).
 */
export function computeD10SignIndex(signIndex: number, degreeInSign: number): number {
  const part = Math.min(9, Math.max(0, Math.floor(degreeInSign / 3)));
  const isOddSign = signIndex % 2 === 0; // 0-indexed: Aries=0 (1st, odd), Taurus=1 (2nd, even)
  const startSign = isOddSign ? signIndex : (signIndex + 8) % 12;
  return (startSign + part) % 12;
}

/**
 * Standard Parashari Chaturthamsha (D4 — property, home, fixed assets):
 * 4 divisions of 7°30' per sign -> signIndex + part * 3 (1st, 4th, 7th, 10th from sign).
 */
export function computeD4SignIndex(signIndex: number, degreeInSign: number): number {
  const part = Math.min(3, Math.max(0, Math.floor(degreeInSign / 7.5)));
  return (signIndex + part * 3) % 12;
}

/**
 * Standard Parashari Saptamsha (D7 — children, progeny):
 * 7 divisions of 30/7° per sign:
 *  Odd signs start from same sign; Even signs start from 7th sign (+6).
 */
export function computeD7SignIndex(signIndex: number, degreeInSign: number): number {
  const part = Math.min(6, Math.max(0, Math.floor(degreeInSign / (30 / 7))));
  const isOddSign = signIndex % 2 === 0;
  const startSign = isOddSign ? signIndex : (signIndex + 6) % 12;
  return (startSign + part) % 12;
}

/**
 * Standard Parashari Chaturvimshamsha / Siddhamsha (D24 — education, learning, exams):
 * 24 divisions of 1°15' (1.25°) per sign:
 *  Odd signs start from Leo (4); Even signs start from Cancer (3).
 */
export function computeD24SignIndex(signIndex: number, degreeInSign: number): number {
  const part = Math.min(23, Math.max(0, Math.floor(degreeInSign / 1.25)));
  const isOddSign = signIndex % 2 === 0;
  const startSign = isOddSign ? 4 : 3;
  return (startSign + part) % 12;
}

function buildDivisionalChart(
  division: 'D4' | 'D7' | 'D9' | 'D10' | 'D24',
  ascendant: AscendantInfo,
  planetList: PlanetPosition[]
): DivisionalChartSummary {
  const mapper =
    division === 'D4'
      ? computeD4SignIndex
      : division === 'D7'
        ? computeD7SignIndex
        : division === 'D9'
          ? computeD9SignIndex
          : division === 'D10'
            ? computeD10SignIndex
            : computeD24SignIndex;
  const ascSignIdx = mapper(ascendant.signIndex, ascendant.degreeInSign);
  const tenthSignIdx = (ascSignIdx + 9) % 12;
  const tenthLord = SIGN_LORDS[tenthSignIdx];

  const planets = {} as Record<PlanetKey, DivisionalPlacement>;
  const planetsInTenth: PlanetKey[] = [];

  for (const p of planetList) {
    const sIdx = mapper(p.signIndex, p.degreeInSign);
    const houseFromDivisionalAsc = ((sIdx - ascSignIdx + 12) % 12) + 1;
    planets[p.key] = {
      planet: p.key,
      signIndex: sIdx,
      sign: SIGNS[sIdx],
      lord: SIGN_LORDS[sIdx],
      houseFromDivisionalAsc,
    };
    if (houseFromDivisionalAsc === 10) {
      planetsInTenth.push(p.key);
    }
  }

  return {
    division,
    ascendantSignIndex: ascSignIdx,
    ascendantSign: SIGNS[ascSignIdx],
    ascendantLord: SIGN_LORDS[ascSignIdx],
    tenthHouseSign: SIGNS[tenthSignIdx],
    tenthHouseLord: tenthLord,
    tenthLordSign: planets[tenthLord].sign,
    tenthLordHouse: planets[tenthLord].houseFromDivisionalAsc,
    planetsInTenth,
    planets,
  };
}

/**
 * Computes Vedic Drishti (planetary aspects) onto every whole-sign house 1..12:
 * - All 7 planets + Rahu/Ketu aspect the 7th house from themselves.
 * - Mars also aspects 4th & 8th.
 * - Jupiter also aspects 5th & 9th.
 * - Saturn also aspects 3rd & 10th.
 */
export function computeVedicHouseAspects(planetList: PlanetPosition[]): Record<number, PlanetKey[]> {
  const aspects: Record<number, PlanetKey[]> = {};
  for (let h = 1; h <= 12; h++) aspects[h] = [];

  for (const p of planetList) {
    const offsets: number[] = [7];
    if (p.key === 'Mars') offsets.push(4, 8);
    if (p.key === 'Jupiter') offsets.push(5, 9);
    if (p.key === 'Saturn') offsets.push(3, 10);

    for (const off of offsets) {
      const targetHouse = ((p.house - 1 + off - 1) % 12) + 1;
      if (!aspects[targetHouse].includes(p.key)) {
        aspects[targetHouse].push(p.key);
      }
    }
  }

  return aspects;
}

const SEVEN_KARAKA_PLANETS: readonly PlanetKey[] = [
  'Sun',
  'Moon',
  'Mars',
  'Mercury',
  'Jupiter',
  'Venus',
  'Saturn',
] as const;

const KARAKA_ROLES: readonly CharaKarakaEntry['role'][] = [
  'Atmakaraka',
  'Amatyakaraka',
  'Bhratrukaraka',
  'Matrukaraka',
  'Putrakaraka',
  'Gnatikaraka',
  'Darakaraka',
] as const;

/**
 * Computes 7 Chara Karakas (Atmakaraka = highest degree in sign, Amatyakaraka = 2nd highest).
 */
export function computeCharaKarakas(planets: Record<PlanetKey, PlanetPosition>): CharaKarakaEntry[] {
  const sorted = SEVEN_KARAKA_PLANETS.map((k) => planets[k]).sort(
    (a, b) => b.degreeInSign - a.degreeInSign
  );
  return sorted.map((p, idx) => ({
    role: KARAKA_ROLES[idx],
    planet: p.key,
    degreeInSign: roundTo(p.degreeInSign, 4),
    sign: p.sign,
    house: p.house,
  }));
}

function detectKeyParashariYogas(
  planets: Record<PlanetKey, PlanetPosition>,
  houses: HouseInfo[],
  dignities: Record<PlanetKey, PlanetDignity>
): string[] {
  const yogas: string[] = [];

  // 1. Gaja Kesari Yoga: Jupiter in a kendra (1, 4, 7, 10) from Moon
  const jupFromMoon = ((planets.Jupiter.signIndex - planets.Moon.signIndex + 12) % 12) + 1;
  if ([1, 4, 7, 10].includes(jupFromMoon)) {
    yogas.push('Gaja Kesari Yoga (Jupiter in angle from Moon)');
  }

  // 2. Budhaditya Yoga: Sun and Mercury in the same sign
  if (planets.Sun.signIndex === planets.Mercury.signIndex) {
    yogas.push(`Budhaditya Yoga (Sun and Mercury together in ${planets.Sun.sign})`);
  }

  // 3. Dharma-Karmadhipati Yoga: 9th lord and 10th lord conjunct or in mutual exchange
  const ninthLord = houses[8].lord;
  const tenthLord = houses[9].lord;
  if (ninthLord !== tenthLord) {
    const nPos = planets[ninthLord];
    const tPos = planets[tenthLord];
    if (nPos.house === tPos.house || (nPos.house === 10 && tPos.house === 9)) {
      yogas.push(`Dharma-Karmadhipati Yoga (${ninthLord} and ${tenthLord} linking fortune and career)`);
    }
  }

  // 4. Pancha Mahapurusha check (Mars, Mercury, Jupiter, Venus, Saturn in own/exalted sign in a kendra 1,4,7,10)
  const mahapurushaMap: Partial<Record<PlanetKey, string>> = {
    Mars: 'Ruchaka Yoga',
    Mercury: 'Bhadra Yoga',
    Jupiter: 'Hamsa Yoga',
    Venus: 'Malavya Yoga',
    Saturn: 'Shasha Yoga',
  };
  for (const [k, label] of Object.entries(mahapurushaMap) as Array<[PlanetKey, string]>) {
    const p = planets[k];
    const dig = dignities[k];
    if ([1, 4, 7, 10].includes(p.house) && (dig === 'exalted' || dig === 'moolatrikona' || dig === 'own_sign')) {
      yogas.push(`${label} (${k} strong in house ${p.house})`);
    }
  }

  // 5. Dhana Yoga: 2nd and 11th lords connected
  const secondLord = houses[1].lord;
  const eleventhLord = houses[10].lord;
  if (
    secondLord !== eleventhLord &&
    (planets[secondLord].house === planets[eleventhLord].house ||
      planets[secondLord].house === 11 ||
      planets[eleventhLord].house === 2)
  ) {
    yogas.push(`Dhana Yoga (${secondLord} and ${eleventhLord} connecting income and gains)`);
  }

  return yogas;
}

export function computeParashariExtended(params: {
  ascendant: AscendantInfo;
  planets: Record<PlanetKey, PlanetPosition>;
  planetList: PlanetPosition[];
  houses: HouseInfo[];
}): ParashariExtendedData {
  const dignities = {} as Record<PlanetKey, PlanetDignity>;
  for (const k of PLANET_ORDER) {
    const p = params.planets[k];
    dignities[k] = computePlanetDignity(k, p.signIndex, p.degreeInSign);
  }

  const aspectsOnHouse = computeVedicHouseAspects(params.planetList);
  const d4 = buildDivisionalChart('D4', params.ascendant, params.planetList);
  const d7 = buildDivisionalChart('D7', params.ascendant, params.planetList);
  const d9 = buildDivisionalChart('D9', params.ascendant, params.planetList);
  const d10 = buildDivisionalChart('D10', params.ascendant, params.planetList);
  const d24 = buildDivisionalChart('D24', params.ascendant, params.planetList);
  const charaKarakas = computeCharaKarakas(params.planets);
  const atmakaraka = charaKarakas[0];
  const amatyakaraka = charaKarakas[1];

  const tenthHouse = params.houses[9];
  const tenthLordPos = params.planets[tenthHouse.lord];
  const planetsInTenth = tenthHouse.planets.map((k) => ({
    planet: k,
    sign: params.planets[k].sign,
    dignity: dignities[k],
  }));

  const tenthFromMoonSignIndex = (params.planets.Moon.signIndex + 9) % 12;
  const tenthFromMoonSign = SIGNS[tenthFromMoonSignIndex];
  const tenthFromMoonLord = SIGN_LORDS[tenthFromMoonSignIndex];
  const planetsInTenthFromMoon = params.planetList
    .filter((p) => p.signIndex === tenthFromMoonSignIndex)
    .map((p) => p.key);

  const planetsAspectingTenth = aspectsOnHouse[10] ?? [];
  const strongestPlanetAspectingTenth =
    planetsAspectingTenth.length > 0
      ? [...planetsAspectingTenth].sort((a, b) => {
          const rankDiff = DIGNITY_RANK[dignities[b]] - DIGNITY_RANK[dignities[a]];
          if (rankDiff !== 0) return rankDiff;
          // Tie-breaker: natural benefics/career lords first
          const pref: PlanetKey[] = ['Jupiter', 'Sun', 'Saturn', 'Mercury', 'Venus', 'Mars', 'Moon', 'Rahu', 'Ketu'];
          return pref.indexOf(a) - pref.indexOf(b);
        })[0]
      : null;

  const tenthHouseSummary: ParashariTenthSummary = {
    tenthHouseSign: tenthHouse.sign,
    tenthHouseLord: tenthHouse.lord,
    tenthLordSign: tenthLordPos.sign,
    tenthLordHouse: tenthLordPos.house,
    tenthLordDignity: dignities[tenthHouse.lord],
    planetsInTenth,
    tenthFromMoonSign,
    tenthFromMoonLord,
    planetsInTenthFromMoon,
    planetsAspectingTenth,
    strongestPlanetAspectingTenth,
  };

  const yogas = detectKeyParashariYogas(params.planets, params.houses, dignities);

  return {
    dignities,
    aspectsOnHouse,
    d4,
    d7,
    d9,
    d10,
    d24,
    atmakaraka,
    amatyakaraka,
    charaKarakas,
    tenthHouseSummary,
    yogas,
  };
}
