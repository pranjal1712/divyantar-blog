import * as Astronomy from 'astronomy-engine';
import type {DashaSummary, PlanetKey, SignName} from '../../src/types/chart.ts';
import {LAHIRI_J2000_DEG} from './ayanamsa.ts';
import {
  NAKSHATRAS,
  PLANET_ORDER,
  SIGNS,
  SIGN_LORDS,
  VIMSHOTTARI_ORDER,
  VIMSHOTTARI_TOTAL_YEARS,
  VIMSHOTTARI_YEARS,
  degreeInSignFromLongitude,
  formatDegMin,
  formatDegMinSec,
  norm360,
  roundTo,
  signIndexFromLongitude,
  signedAngleDiff,
} from './constants.ts';
import {computeVimshottariDasha} from './dasha.ts';
import {computeNakshatra, computeTropicalLongitude} from './planets.ts';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const NAKSHATRA_SPAN_DEG = 360 / 27; // 13°20' = 13.333333...°

/**
 * Krishnamurti (New KP / Swiss Ephemeris SE_SIDM_KRISHNAMURTI) Ayanamsa.
 * Anchored 0°06'00" (0.1000°) behind True Lahiri at J2000.0 (23°45'25.5324"),
 * matching Swiss Ephemeris SE_SIDM_KRISHNAMURTI within ~2 arcseconds across 1900–2050.
 */
export const KP_J2000_DEG = LAHIRI_J2000_DEG - 6 / 60; // 23.757092333333335°

export interface KpAyanamsaInfo {
  system: 'KP';
  meanDegrees: number;
  trueDegrees: number;
  nutationArcsec: number;
  formatted: string;
}

export interface KpLordChain {
  sign: SignName;
  signIndex: number;
  degreeInSign: number;
  degreeFormatted: string;
  nakshatra: string;
  nakshatraIndex: number; // 1..27
  signLord: PlanetKey;
  starLord: PlanetKey;
  subLord: PlanetKey;
  subSubLord: PlanetKey;
  subNumber249: number; // 1..249
}

export interface Kp249SubRow {
  number: number; // 1..249
  startLongitude: number;
  endLongitude: number;
  sign: SignName;
  signIndex: number;
  signLord: PlanetKey;
  nakshatra: string;
  starLord: PlanetKey;
  subLord: PlanetKey;
}

export interface KpCuspInfo extends KpLordChain {
  house: number; // 1..12
  tropicalLongitude: number;
  kpSiderealLongitude: number;
}

export interface KpPlanetInfo extends KpLordChain {
  planet: PlanetKey;
  tropicalLongitude: number;
  kpSiderealLongitude: number;
  kpHouse: number; // 1..12 (Placidus Bhava)
  retrograde: boolean;
}

export interface KpHouseSignificators {
  house: number; // 1..12
  /** Level 1 (strongest): planets in the star of occupants of this house */
  level1StarOfOccupants: PlanetKey[];
  /** Level 2: planets occupying this Placidus house */
  level2Occupants: PlanetKey[];
  /** Level 3: planets in the star of the owner (sign lord) of this cusp */
  level3StarOfOwner: PlanetKey[];
  /** Level 4: owner (sign lord) of this cusp */
  level4Owner: PlanetKey;
  /** Deduplicated ordered list (Level 1 -> Level 2 -> Level 3 -> Level 4 + Rahu/Ketu agents) */
  allSignificators: PlanetKey[];
}

export interface KpRulingPlanets {
  queryUtcIso: string;
  dayLord: PlanetKey;
  moonSignLord: PlanetKey;
  moonStarLord: PlanetKey;
  moonSubLord: PlanetKey;
  lagnaSignLord: PlanetKey;
  lagnaStarLord: PlanetKey;
  lagnaSubLord: PlanetKey;
  /** Deduplicated ruling planets in traditional strength order */
  rulingPlanets: PlanetKey[];
}

export interface KpChartData {
  ayanamsa: KpAyanamsaInfo;
  cusps: KpCuspInfo[]; // 1..12 Placidus cusps
  planets: Record<PlanetKey, KpPlanetInfo>;
  planetList: KpPlanetInfo[];
  houseSignificators: KpHouseSignificators[]; // 1..12
  /** For each planet, the houses it signifies (ordered by KP level strength) */
  planetSignifiesHouses: Record<PlanetKey, number[]>;
  /** KP Vimshottari dasha-bhukti-antara computed from KP Moon longitude */
  kpDasha: DashaSummary;
  /** Ruling planets at the chart's query/asOf moment (computed on demand or at query time) */
  rulingPlanets?: KpRulingPlanets;
}

export function computeKpAyanamsa(time: Astronomy.AstroTime): KpAyanamsaInfo {
  const T = time.tt / 36525.0;
  const precessionArcsec = 5029.0966 * T + 1.11113 * T * T - 0.000006 * T * T * T;
  const meanDegrees = KP_J2000_DEG + precessionArcsec / 3600.0;
  const tilt = Astronomy.e_tilt(time);
  const nutationArcsec = tilt.dpsi;
  const trueDegrees = meanDegrees + nutationArcsec / 3600.0;

  return {
    system: 'KP',
    meanDegrees: roundTo(meanDegrees, 6),
    trueDegrees: roundTo(trueDegrees, 6),
    nutationArcsec: roundTo(nutationArcsec, 4),
    formatted: formatDegMinSec(trueDegrees),
  };
}

function vimshottariSequenceFrom(startLord: PlanetKey): PlanetKey[] {
  const idx = VIMSHOTTARI_ORDER.indexOf(startLord);
  const out: PlanetKey[] = [];
  for (let i = 0; i < VIMSHOTTARI_ORDER.length; i++) {
    out.push(VIMSHOTTARI_ORDER[(idx + i) % VIMSHOTTARI_ORDER.length]);
  }
  return out;
}

let cached249Table: Kp249SubRow[] | null = null;

/**
 * Generates the exact classical 249-division KP Vimshottari sub-lord table:
 * 27 nakshatras × 9 Vimshottari sub-divisions = 243 raw subs, with the 6 subs
 * that straddle 30° sign boundaries split cleanly into two rows (243 + 6 = 249).
 */
export function buildKp249SubTable(): Kp249SubRow[] {
  if (cached249Table) return cached249Table;

  const rows: Kp249SubRow[] = [];
  let rowNum = 1;
  const EPS = 1e-9;

  for (let nakIdx = 0; nakIdx < 27; nakIdx++) {
    const nak = NAKSHATRAS[nakIdx];
    const nakStart = nakIdx * NAKSHATRA_SPAN_DEG;
    const subOrder = vimshottariSequenceFrom(nak.lord);
    let cursor = nakStart;

    for (const subLord of subOrder) {
      const subSpan = (NAKSHATRA_SPAN_DEG * VIMSHOTTARI_YEARS[subLord]) / VIMSHOTTARI_TOTAL_YEARS;
      const subEnd = cursor + subSpan;

      const startSign = Math.floor((cursor + EPS) / 30) % 12;
      const endSign = Math.floor((subEnd - EPS) / 30) % 12;

      if (startSign !== endSign) {
        // Sub straddles a 30° sign boundary -> split into two rows at the boundary
        const boundary = (startSign + 1) * 30;
        rows.push({
          number: rowNum++,
          startLongitude: cursor,
          endLongitude: boundary,
          sign: SIGNS[startSign],
          signIndex: startSign,
          signLord: SIGN_LORDS[startSign],
          nakshatra: nak.name,
          starLord: nak.lord,
          subLord,
        });
        rows.push({
          number: rowNum++,
          startLongitude: boundary,
          endLongitude: subEnd,
          sign: SIGNS[endSign],
          signIndex: endSign,
          signLord: SIGN_LORDS[endSign],
          nakshatra: nak.name,
          starLord: nak.lord,
          subLord,
        });
      } else {
        rows.push({
          number: rowNum++,
          startLongitude: cursor,
          endLongitude: subEnd,
          sign: SIGNS[startSign],
          signIndex: startSign,
          signLord: SIGN_LORDS[startSign],
          nakshatra: nak.name,
          starLord: nak.lord,
          subLord,
        });
      }

      cursor = subEnd;
    }
  }

  cached249Table = rows;
  return rows;
}

/**
 * Resolves Sign Lord, Star (Nakshatra) Lord, Sub Lord, Sub-Sub Lord, and 249-table index
 * for ANY KP sidereal longitude in [0, 360).
 */
export function computeKpLords(kpSiderealLongitude: number): KpLordChain {
  const lon = norm360(kpSiderealLongitude);
  const signIndex = signIndexFromLongitude(lon);
  const degreeInSign = degreeInSignFromLongitude(lon);
  const sign = SIGNS[signIndex];
  const signLord = SIGN_LORDS[signIndex];

  const nakIdx = Math.min(26, Math.max(0, Math.floor(lon / NAKSHATRA_SPAN_DEG)));
  const nak = NAKSHATRAS[nakIdx];
  const starLord = nak.lord;
  const offsetInNak = lon - nakIdx * NAKSHATRA_SPAN_DEG;

  // Locate Sub Lord within the nakshatra
  const subOrder = vimshottariSequenceFrom(starLord);
  let subCursor = 0;
  let subLord: PlanetKey = subOrder[subOrder.length - 1];
  let subStartOffset = 0;
  let subSpan = (NAKSHATRA_SPAN_DEG * VIMSHOTTARI_YEARS[subLord]) / VIMSHOTTARI_TOTAL_YEARS;

  for (const cand of subOrder) {
    const span = (NAKSHATRA_SPAN_DEG * VIMSHOTTARI_YEARS[cand]) / VIMSHOTTARI_TOTAL_YEARS;
    if (offsetInNak < subCursor + span - 1e-11 || cand === subOrder[subOrder.length - 1]) {
      subLord = cand;
      subStartOffset = subCursor;
      subSpan = span;
      break;
    }
    subCursor += span;
  }

  // Locate Sub-Sub Lord within the chosen Sub division
  const offsetInSub = Math.max(0, offsetInNak - subStartOffset);
  const subSubOrder = vimshottariSequenceFrom(subLord);
  let ssCursor = 0;
  let subSubLord: PlanetKey = subSubOrder[subSubOrder.length - 1];
  for (const cand of subSubOrder) {
    const span = (subSpan * VIMSHOTTARI_YEARS[cand]) / VIMSHOTTARI_TOTAL_YEARS;
    if (offsetInSub < ssCursor + span - 1e-12 || cand === subSubOrder[subSubOrder.length - 1]) {
      subSubLord = cand;
      break;
    }
    ssCursor += span;
  }

  // Locate 1..249 row index
  const table = buildKp249SubTable();
  let subNumber249 = 249;
  for (const row of table) {
    if (lon >= row.startLongitude - 1e-10 && lon < row.endLongitude - 1e-10) {
      subNumber249 = row.number;
      break;
    }
  }

  return {
    sign,
    signIndex,
    degreeInSign: roundTo(degreeInSign, 4),
    degreeFormatted: formatDegMin(degreeInSign),
    nakshatra: nak.name,
    nakshatraIndex: nak.index,
    signLord,
    starLord,
    subLord,
    subSubLord,
    subNumber249,
  };
}

/**
 * Iterative Placidus cusp solver for diurnal (houses 11, 12) and nocturnal (houses 2, 3) cusps.
 */
function solvePlacidusIntermediateCusp(params: {
  ramcRad: number;
  latRad: number;
  epsRad: number;
  mode: 'diurnal' | 'nocturnal';
  fraction: number; // 1/3 or 2/3
}): number {
  const {ramcRad, latRad, epsRad, mode, fraction} = params;
  // Initial right ascension estimate (equatorial limit, AD = 0)
  let ra =
    mode === 'diurnal'
      ? ramcRad + fraction * (Math.PI / 2)
      : ramcRad + Math.PI - fraction * (Math.PI / 2);

  let lon = Math.atan2(Math.sin(ra), Math.cos(ra) * Math.cos(epsRad));

  for (let i = 0; i < 32; i++) {
    const decl = Math.asin(Math.max(-1, Math.min(1, Math.sin(epsRad) * Math.sin(lon))));
    const tanArg = Math.tan(latRad) * Math.tan(decl);
    const clampedArg = Math.max(-0.999999, Math.min(0.999999, tanArg));
    const ad = Math.asin(clampedArg);

    const nextRa =
      mode === 'diurnal'
        ? ramcRad + fraction * (Math.PI / 2 + ad)
        : ramcRad + Math.PI - fraction * (Math.PI / 2 - ad);
    const nextLon = Math.atan2(Math.sin(nextRa), Math.cos(nextRa) * Math.cos(epsRad));

    const diff = Math.abs(signedAngleDiff(norm360(nextLon * RAD_TO_DEG), norm360(lon * RAD_TO_DEG)));
    ra = nextRa;
    lon = nextLon;
    if (diff < 1e-7) break;
  }

  return norm360(lon * RAD_TO_DEG);
}

/**
 * Computes all 12 Placidus house cusps in KP sidereal coordinates (with tropical longitudes preserved).
 * Falls back gracefully to Porphyry trisection for extreme polar latitudes (|lat| >= 66°).
 */
export function computePlacidusCusps(
  time: Astronomy.AstroTime,
  lat: number,
  lng: number,
  kpAyanamsaDeg: number
): KpCuspInfo[] {
  const gastHours = Astronomy.SiderealTime(time);
  const ramcDeg = norm360(gastHours * 15 + lng);
  const ramcRad = ramcDeg * DEG_TO_RAD;
  const epsDeg = Astronomy.e_tilt(time).tobl;
  const epsRad = epsDeg * DEG_TO_RAD;

  const clampedLat = Math.max(-89.5, Math.min(89.5, lat));
  const latRad = clampedLat * DEG_TO_RAD;

  // Cusp 10 (MC) and Cusp 1 (ASC)
  const c10Trop = norm360(Math.atan2(Math.sin(ramcRad), Math.cos(ramcRad) * Math.cos(epsRad)) * RAD_TO_DEG);
  const c1Trop = norm360(
    Math.atan2(
      Math.cos(ramcRad),
      -(Math.sin(ramcRad) * Math.cos(epsRad) + Math.tan(latRad) * Math.sin(epsRad))
    ) * RAD_TO_DEG
  );

  let c11Trop: number;
  let c12Trop: number;
  let c2Trop: number;
  let c3Trop: number;

  if (Math.abs(clampedLat) < 66.0) {
    c11Trop = solvePlacidusIntermediateCusp({
      ramcRad,
      latRad,
      epsRad,
      mode: 'diurnal',
      fraction: 1 / 3,
    });
    c12Trop = solvePlacidusIntermediateCusp({
      ramcRad,
      latRad,
      epsRad,
      mode: 'diurnal',
      fraction: 2 / 3,
    });
    // House 2 is 2/3 from IC toward ASC; House 3 is 1/3 from IC toward ASC
    c2Trop = solvePlacidusIntermediateCusp({
      ramcRad,
      latRad,
      epsRad,
      mode: 'nocturnal',
      fraction: 2 / 3,
    });
    c3Trop = solvePlacidusIntermediateCusp({
      ramcRad,
      latRad,
      epsRad,
      mode: 'nocturnal',
      fraction: 1 / 3,
    });
  } else {
    // Polar fallback: Porphyry trisection of MC->ASC and ASC->IC
    const arcMcToAsc = norm360(c1Trop - c10Trop);
    const arcAscToIc = norm360(norm360(c10Trop + 180) - c1Trop);
    c11Trop = norm360(c10Trop + arcMcToAsc / 3);
    c12Trop = norm360(c10Trop + (2 * arcMcToAsc) / 3);
    c2Trop = norm360(c1Trop + arcAscToIc / 3);
    c3Trop = norm360(c1Trop + (2 * arcAscToIc) / 3);
  }

  const tropicalByHouse: Record<number, number> = {
    1: c1Trop,
    2: c2Trop,
    3: c3Trop,
    4: norm360(c10Trop + 180),
    5: norm360(c11Trop + 180),
    6: norm360(c12Trop + 180),
    7: norm360(c1Trop + 180),
    8: norm360(c2Trop + 180),
    9: norm360(c3Trop + 180),
    10: c10Trop,
    11: c11Trop,
    12: c12Trop,
  };

  const cusps: KpCuspInfo[] = [];
  for (let h = 1; h <= 12; h++) {
    const trop = tropicalByHouse[h];
    const sid = norm360(trop - kpAyanamsaDeg);
    const chain = computeKpLords(sid);
    cusps.push({
      house: h,
      tropicalLongitude: roundTo(trop, 4),
      kpSiderealLongitude: roundTo(sid, 4),
      ...chain,
    });
  }

  return cusps;
}

/**
 * Determines which Placidus house (1..12) a KP sidereal longitude falls inside:
 * House H spans from cusp[H] forward (counter-clockwise) to cusp[H+1].
 */
export function resolveKpHouseForLongitude(kpLon: number, cusps: KpCuspInfo[]): number {
  const lon = norm360(kpLon);
  for (let i = 0; i < 12; i++) {
    const start = cusps[i].kpSiderealLongitude;
    const end = cusps[(i + 1) % 12].kpSiderealLongitude;
    const span = norm360(end - start);
    const offset = norm360(lon - start);
    if (offset < span - 1e-9 || (offset === 0 && span > 0)) {
      return cusps[i].house;
    }
  }
  return 1;
}

/**
 * Checks whether planet A aspects planet B under standard Vedic whole-sign/longitude aspects
 * (used for Rahu/Ketu agent significations in KP).
 */
function doesPlanetAspectNode(planet: KpPlanetInfo, node: KpPlanetInfo): boolean {
  if (planet.planet === node.planet) return false;
  if (planet.planet === 'Rahu' || planet.planet === 'Ketu') return false;
  const diff = Math.abs(signedAngleDiff(planet.kpSiderealLongitude, node.kpSiderealLongitude));
  // Conjunction within 10° orb
  if (diff <= 10) return true;
  // Sign-based Vedic Drishti (7th for all; 4th/8th for Mars; 5th/9th for Jupiter; 3rd/10th for Saturn)
  const houseOffset = ((node.signIndex - planet.signIndex + 12) % 12) + 1;
  if (houseOffset === 7) return true;
  if (planet.planet === 'Mars' && (houseOffset === 4 || houseOffset === 8)) return true;
  if (planet.planet === 'Jupiter' && (houseOffset === 5 || houseOffset === 9)) return true;
  if (planet.planet === 'Saturn' && (houseOffset === 3 || houseOffset === 10)) return true;
  return false;
}

/**
 * Computes exact 4-level KP house significators (1..12) and reverse planet -> signified houses map.
 * Order of strength per K.S. Krishnamurti:
 *  Level 1: Planets in the star of occupants of house H
 *  Level 2: Planets occupying house H
 *  Level 3: Planets in the star of the owner (sign lord) of cusp H
 *  Level 4: Owner (sign lord) of cusp H
 * Rahu and Ketu act as agents of: (a) conjunct/aspecting planets, (b) their star lord, (c) their sign lord.
 */
export function computeKpSignificators(
  kpPlanets: Record<PlanetKey, KpPlanetInfo>,
  cusps: KpCuspInfo[]
): {
  houseSignificators: KpHouseSignificators[];
  planetSignifiesHouses: Record<PlanetKey, number[]>;
} {
  const planetList = PLANET_ORDER.map((k) => kpPlanets[k]);
  const houseSignificators: KpHouseSignificators[] = [];
  const planetHouseSets: Record<PlanetKey, Set<number>> = {
    Sun: new Set(),
    Moon: new Set(),
    Mars: new Set(),
    Mercury: new Set(),
    Jupiter: new Set(),
    Venus: new Set(),
    Saturn: new Set(),
    Rahu: new Set(),
    Ketu: new Set(),
  };

  for (const cusp of cusps) {
    const h = cusp.house;
    const occupants = planetList.filter((p) => p.kpHouse === h).map((p) => p.planet);
    const occSet = new Set(occupants);
    const starOfOccupants = planetList
      .filter((p) => occSet.has(p.starLord))
      .map((p) => p.planet);
    const owner = cusp.signLord;
    const starOfOwner = planetList
      .filter((p) => p.starLord === owner)
      .map((p) => p.planet);

    const orderedUnique: PlanetKey[] = [];
    const pushUnique = (p: PlanetKey) => {
      if (!orderedUnique.includes(p)) orderedUnique.push(p);
    };
    starOfOccupants.forEach(pushUnique);
    occupants.forEach(pushUnique);
    starOfOwner.forEach(pushUnique);
    pushUnique(owner);

    houseSignificators.push({
      house: h,
      level1StarOfOccupants: starOfOccupants,
      level2Occupants: occupants,
      level3StarOfOwner: starOfOwner,
      level4Owner: owner,
      allSignificators: orderedUnique,
    });
  }

  // First pass: base planet -> houses signified (strict KP order: star lord's occupied/owned houses + own occupied/owned houses)
  for (const p of planetList) {
    const starLordObj = kpPlanets[p.starLord];
    // Level 1: house occupied by planet's star lord
    planetHouseSets[p.planet].add(starLordObj.kpHouse);
    // Level 2: house occupied by planet itself
    planetHouseSets[p.planet].add(p.kpHouse);
    // Level 3: houses owned by planet's star lord
    for (const c of cusps) {
      if (c.signLord === p.starLord) planetHouseSets[p.planet].add(c.house);
    }
    // Level 4: houses owned by planet itself
    for (const c of cusps) {
      if (c.signLord === p.planet) planetHouseSets[p.planet].add(c.house);
    }
  }

  // Second pass: Rahu / Ketu agent rule (conjunct/aspecting planets -> star lord -> sign lord)
  for (const nodeKey of ['Rahu', 'Ketu'] as const) {
    const node = kpPlanets[nodeKey];
    const agents: PlanetKey[] = [];
    for (const other of planetList) {
      if (doesPlanetAspectNode(other, node)) {
        agents.push(other.planet);
      }
    }
    agents.push(node.starLord, node.signLord);

    for (const agent of agents) {
      if (agent === nodeKey) continue;
      for (const h of planetHouseSets[agent]) {
        planetHouseSets[nodeKey].add(h);
        const hs = houseSignificators[h - 1];
        if (hs && !hs.allSignificators.includes(nodeKey)) {
          hs.allSignificators.push(nodeKey);
        }
      }
    }
  }

  const planetSignifiesHouses = {} as Record<PlanetKey, number[]>;
  for (const k of PLANET_ORDER) {
    planetSignifiesHouses[k] = Array.from(planetHouseSets[k]).sort((a, b) => a - b);
  }

  return {houseSignificators, planetSignifiesHouses};
}

const WEEKDAY_LORDS: readonly PlanetKey[] = [
  'Sun', // 0 Sunday
  'Moon', // 1 Monday
  'Mars', // 2 Tuesday
  'Mercury', // 3 Wednesday
  'Jupiter', // 4 Thursday
  'Venus', // 5 Friday
  'Saturn', // 6 Saturday
] as const;

/**
 * Computes KP Ruling Planets at the query moment and user location:
 * Day Lord, Moon Sign/Star/Sub Lord, and Lagna Sign/Star/Sub Lord.
 */
export function computeKpRulingPlanets(
  queryUtc: Date,
  lat: number,
  lng: number
): KpRulingPlanets {
  const astroTime = Astronomy.MakeTime(queryUtc);
  const kpAyan = computeKpAyanamsa(astroTime);

  // Approximate local solar offset from longitude (exact IST +5:30 for India lng 68..98)
  const localOffsetMin = lng >= 68 && lng <= 98 ? 330 : Math.round((lng / 15) * 60);
  const localDate = new Date(queryUtc.getTime() + localOffsetMin * 60_000);
  // Traditional Vedic/KP day starts around local sunrise (~06:00 local)
  const adjustedForSunrise = new Date(localDate.getTime() - 6 * 3_600_000);
  const dayLord = WEEKDAY_LORDS[adjustedForSunrise.getUTCDay()];

  // Query-time Moon in KP sidereal
  const moonTrop = computeTropicalLongitude('Moon', astroTime);
  const moonKp = computeKpLords(norm360(moonTrop - kpAyan.trueDegrees));

  // Query-time Lagna in KP sidereal
  const cusps = computePlacidusCusps(astroTime, lat, lng, kpAyan.trueDegrees);
  const lagnaKp = cusps[0];

  // Traditional KP Ruling Planet strength order: Lagna Star, Lagna Sign, Moon Star, Moon Sign, Day Lord, Lagna Sub, Moon Sub
  const ordered: PlanetKey[] = [];
  for (const p of [
    lagnaKp.starLord,
    lagnaKp.signLord,
    moonKp.starLord,
    moonKp.signLord,
    dayLord,
    lagnaKp.subLord,
    moonKp.subLord,
  ]) {
    if (!ordered.includes(p)) ordered.push(p);
  }

  return {
    queryUtcIso: queryUtc.toISOString(),
    dayLord,
    moonSignLord: moonKp.signLord,
    moonStarLord: moonKp.starLord,
    moonSubLord: moonKp.subLord,
    lagnaSignLord: lagnaKp.signLord,
    lagnaStarLord: lagnaKp.starLord,
    lagnaSubLord: lagnaKp.subLord,
    rulingPlanets: ordered,
  };
}

/**
 * Full deterministic KP chart computation for a birth moment + asOf moment.
 */
export function computeKpChart(params: {
  birthUtc: Date;
  lat: number;
  lng: number;
  asOfUtc: Date;
  tropicalPlanets?: Record<PlanetKey, {tropicalLongitude: number; retrograde: boolean}>;
}): KpChartData {
  const birthTime = Astronomy.MakeTime(params.birthUtc);
  const kpAyan = computeKpAyanamsa(birthTime);
  const cusps = computePlacidusCusps(birthTime, params.lat, params.lng, kpAyan.trueDegrees);

  const planets = {} as Record<PlanetKey, KpPlanetInfo>;
  const planetList: KpPlanetInfo[] = [];

  for (const key of PLANET_ORDER) {
    let trop: number;
    let retrograde: boolean;
    if (params.tropicalPlanets?.[key]) {
      trop = params.tropicalPlanets[key].tropicalLongitude;
      retrograde = params.tropicalPlanets[key].retrograde;
    } else {
      trop = computeTropicalLongitude(key, birthTime);
      retrograde = key === 'Rahu' || key === 'Ketu';
    }
    const kpSid = norm360(trop - kpAyan.trueDegrees);
    const chain = computeKpLords(kpSid);
    const kpHouse = resolveKpHouseForLongitude(kpSid, cusps);

    const info: KpPlanetInfo = {
      planet: key,
      tropicalLongitude: roundTo(trop, 4),
      kpSiderealLongitude: roundTo(kpSid, 4),
      kpHouse,
      retrograde,
      ...chain,
    };
    planets[key] = info;
    planetList.push(info);
  }

  const {houseSignificators, planetSignifiesHouses} = computeKpSignificators(planets, cusps);

  // KP Vimshottari dasha-bhukti-antara using KP Moon longitude
  const kpMoonNakshatra = computeNakshatra(planets.Moon.kpSiderealLongitude);
  const kpDasha = computeVimshottariDasha(params.birthUtc, kpMoonNakshatra, params.asOfUtc);

  return {
    ayanamsa: kpAyan,
    cusps,
    planets,
    planetList,
    houseSignificators,
    planetSignifiesHouses,
    kpDasha,
  };
}
