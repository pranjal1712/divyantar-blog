import * as Astronomy from 'astronomy-engine';
import {DateTime} from 'luxon';
import type {ChartInput, ChartResult, PlanetKey, SignName} from '../../src/types/chart.ts';
import type {TwelveMonthAreaTimingSummary} from '../compass/rulesEngine.ts';
import {NAKSHATRAS, SIGNS, SIGN_LORDS, norm360} from '../chart/constants.ts';
import {computeDailyMoonMetrics} from '../chart/daily.ts';
import {computeChart} from '../chart/engine.ts';
import {
  computeCompatibilityFact,
  computeDailyGuidance,
  computeGemstoneFact,
  computeManglikFact,
  computeSadeSatiFact,
  parsePartnerBirthData,
  type ParsedPartnerBirthData,
} from '../chart/factsLibrary.ts';
import type {KpChartData} from '../chart/kp.ts';
import {computeLifePathNumber} from '../chart/numerology.ts';
import type {ParashariExtendedData} from '../chart/parashari.ts';
import {computeSiderealLongitude} from '../chart/planets.ts';
import {
  computeDailyPanchangWindows,
  extractChartLocation,
  resolveNonOverlappingBestWindow,
} from '../../src/lib/panchangTimings.ts';

// =========================================================================
// Shared helpers
// =========================================================================

function fmtMonYear(iso: string | null | undefined): string {
  if (!iso || iso.length < 7) return 'the next phase shift';
  const [y, m] = iso.split('-');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[Number.parseInt(m, 10) - 1] ?? m} ${y}`;
}

const PLANET_COLOURS_AND_NUMBERS: Record<
  PlanetKey,
  {colour: string; secondaryColour: string; number: number}
> = {
  Sun: {colour: 'Warm amber or copper', secondaryColour: 'Soft peach', number: 1},
  Moon: {colour: 'Soft white or cream', secondaryColour: 'Silver-grey', number: 2},
  Jupiter: {colour: 'Warm mustard or pale yellow', secondaryColour: 'Cream-gold', number: 3},
  Rahu: {colour: 'Muted slate or smoky blue', secondaryColour: 'Soft grey', number: 4},
  Mercury: {colour: 'Sage green or ivory', secondaryColour: 'Warm ochre', number: 5},
  Venus: {colour: 'Ivory or light rose', secondaryColour: 'Soft pastel blue', number: 6},
  Ketu: {colour: 'Earthy beige or warm taupe', secondaryColour: 'Soft khaki', number: 7},
  Saturn: {colour: 'Deep navy or charcoal', secondaryColour: 'Indigo', number: 8},
  Mars: {colour: 'Warm terracotta or coral', secondaryColour: 'Rust', number: 9},
};

// Classical 27 Nakshatra × 4 Pada starting syllables (Avakahada Chakra)
export const NAKSHATRA_PADA_SYLLABLES: Record<string, [string, string, string, string]> = {
  Ashwini: ['Chu', 'Che', 'Cho', 'La'],
  Bharani: ['Li', 'Lu', 'Le', 'Lo'],
  Krittika: ['Aa', 'Ee', 'Oo', 'Ae'],
  Rohini: ['O', 'Va', 'Vi', 'Vu'],
  Mrigashira: ['Ve', 'Vo', 'Ka', 'Ki'],
  Ardra: ['Ku', 'Gha', 'Ng', 'Chha'],
  Punarvasu: ['Ke', 'Ko', 'Ha', 'Hi'],
  Pushya: ['Hu', 'He', 'Ho', 'Da'],
  Ashlesha: ['Di', 'Du', 'De', 'Do'],
  Magha: ['Ma', 'Mi', 'Mu', 'Me'],
  'Purva Phalguni': ['Mo', 'Ta', 'Ti', 'Tu'],
  'Uttara Phalguni': ['Te', 'To', 'Pa', 'Pi'],
  Hasta: ['Pu', 'Sha', 'Na', 'Tha'],
  Chitra: ['Pe', 'Po', 'Ra', 'Ri'],
  Swati: ['Ru', 'Re', 'Ro', 'Taa'],
  Vishakha: ['Ti', 'Tu', 'Te', 'To'],
  Anuradha: ['Na', 'Ni', 'Nu', 'Ne'],
  Jyeshtha: ['No', 'Ya', 'Yi', 'Yu'],
  Mula: ['Ye', 'Yo', 'Bha', 'Bhi'],
  'Purva Ashadha': ['Bhu', 'Dha', 'Pha', 'Dha'],
  'Uttara Ashadha': ['Bhe', 'Bho', 'Ja', 'Ji'],
  Shravana: ['Khi', 'Khu', 'Khe', 'Kho'],
  Dhanishta: ['Ga', 'Gi', 'Gu', 'Ge'],
  Shatabhisha: ['Go', 'Sa', 'Si', 'Su'],
  'Purva Bhadrapada': ['Se', 'So', 'Da', 'Di'],
  'Uttara Bhadrapada': ['Du', 'Tha', 'Jha', 'Nya'],
  Revati: ['De', 'Do', 'Cha', 'Chi'],
};

// =========================================================================
// 15. DOSHA CHECK (Manglik, Kaal Sarp, Pitra, Sade Sati, Rahu/Ketu)
//     Strict rule: YES or NO from engine, plain strength, when it eases,
//     one simple free practice, ZERO fear language.
// =========================================================================

export type DoshaTypeKey =
  | 'manglik'
  | 'kaal_sarp'
  | 'pitra'
  | 'sade_sati'
  | 'rahu_ketu'
  | 'general_dosha';

export interface DoshaCheckAssessment {
  doshaType: DoshaTypeKey;
  doshaLabel: string;
  present: 'yes' | 'no' | 'partial';
  strength: 'None' | 'Mild' | 'Moderate' | 'Notable';
  plainReason: string;
  easesAround: string;
  freePractice: string;
  reassuranceLine: string;
}

export function detectDoshaType(question: string): DoshaTypeKey {
  const q = question.toLowerCase();
  if (/\b(?:manglik|mangal\s*dosh|kuja\s*dosh)\b|मांगलिक|मंगल\s*दोष/.test(q)) return 'manglik';
  if (/\b(?:kaal\s*sarp|kal\s*sarp|kalsarp|kaalsarp)\b|काल\s*सर्प/.test(q)) return 'kaal_sarp';
  if (/\b(?:pitra\s*dosh|pitru\s*dosh|pitr\s*dosh)\b|पितृ\s*दोष/.test(q)) return 'pitra';
  if (/\b(?:sade\s*sati|sadhe\s*sati|shani\s*(?:dosh|dhaiya|period|transit|effect|heavy))\b|साढ़े\s*साती|शनि\s*दोष|ढैय्या/.test(q)) {
    return 'sade_sati';
  }
  if (/\b(?:rahu|ketu|grahan\s*dosh|chandal\s*dosh)\b|राहु|केतु|ग्रहण\s*दोष/.test(q)) return 'rahu_ketu';
  return 'general_dosha';
}

function checkKaalSarpPresence(chart: ChartResult): {
  present: boolean;
  outsidePlanets: PlanetKey[];
} {
  const rahuLon = norm360(chart.planets.Rahu.siderealLongitude);
  const ketuLon = norm360(chart.planets.Ketu.siderealLongitude);
  const visible: PlanetKey[] = ['Sun', 'Moon', 'Mars', 'Mercury', 'Jupiter', 'Venus', 'Saturn'];

  const isInArc = (lon: number, start: number, end: number): boolean => {
    const span = norm360(end - start);
    const offset = norm360(lon - start);
    return offset > 0.5 && offset < span - 0.5;
  };

  const outsideRahuToKetu = visible.filter(
    (p) => !isInArc(norm360(chart.planets[p].siderealLongitude), rahuLon, ketuLon)
  );
  const outsideKetuToRahu = visible.filter(
    (p) => !isInArc(norm360(chart.planets[p].siderealLongitude), ketuLon, rahuLon)
  );

  if (outsideRahuToKetu.length === 0 || outsideKetuToRahu.length === 0) {
    return {present: true, outsidePlanets: []};
  }
  const smaller =
    outsideRahuToKetu.length <= outsideKetuToRahu.length ? outsideRahuToKetu : outsideKetuToRahu;
  return {present: false, outsidePlanets: smaller};
}

export function computeDoshaCheckAssessment(params: {
  chart: ChartResult;
  question: string;
  now?: Date;
  birthTimeUnknown: boolean;
}): DoshaCheckAssessment {
  const {chart, question, birthTimeUnknown} = params;
  const now = params.now ?? new Date();
  const doshaType = detectDoshaType(question);
  const adEnd = fmtMonYear(chart.dasha.currentAntardasha.endDate);

  if (doshaType === 'manglik') {
    const m = computeManglikFact(chart);
    const strength: DoshaCheckAssessment['strength'] =
      m.status === 'no' ? 'None' : m.status === 'partial' ? 'Mild' : 'Moderate';
    return {
      doshaType,
      doshaLabel: 'Manglik placement',
      present: m.status,
      strength,
      plainReason: m.summaryLine,
      easesAround:
        m.status === 'no'
          ? 'Nothing to wait out — Mars is not in a Manglik house from your Lagna, Moon, or Venus.'
          : m.cancelled
            ? `Already softened by classic cancellation (${m.cancellations[0]}) and settles further after your current sub-period shifts around ${adEnd}.`
            : `Mars energy naturally matures with age and settles further after your current sub-period shifts around ${adEnd}.`,
      freePractice:
        'Keep a simple habit of calm pacing during disagreements and brisk morning movement or walking to channel Mars energy cleanly.',
      reassuranceLine:
        'A Manglik position simply reflects strong drive and directness — it is very common and never blocks a happy marriage.',
    };
  }

  if (doshaType === 'kaal_sarp') {
    const ks = checkKaalSarpPresence(chart);
    return {
      doshaType,
      doshaLabel: 'Kaal Sarp pattern',
      present: ks.present ? 'yes' : 'no',
      strength: ks.present ? 'Mild' : 'None',
      plainReason: ks.present
        ? `Yes — all seven planets sit on one side of your Rahu (${chart.planets.Rahu.sign}) and Ketu (${chart.planets.Ketu.sign}) axis, which creates a focused, all-in life rhythm.`
        : `No — Kaal Sarp is not present in your chart because ${ks.outsidePlanets.slice(0, 2).join(' and ')} sit outside the Rahu–Ketu half-arc.`,
      easesAround: ks.present
        ? `Intensity eases noticeably as your current ${chart.dasha.currentMahadasha.lord}–${chart.dasha.currentAntardasha.lord} period shifts around ${adEnd}.`
        : 'Not present in your chart, so there is nothing to clear or worry about.',
      freePractice:
        'Take 10 quiet minutes offline each morning and keep one steady daily routine instead of rushing decisions.',
      reassuranceLine:
        'Even when present, this pattern is simply a sign of intense focus — never a reason for expensive rituals or worry.',
    };
  }

  if (doshaType === 'pitra') {
    const sunSign = chart.planets.Sun.signIndex;
    const moonSign = chart.planets.Moon.signIndex;
    const rahuSign = chart.planets.Rahu.signIndex;
    const ketuSign = chart.planets.Ketu.signIndex;
    const sunWithNode = sunSign === rahuSign || sunSign === ketuSign;
    const moonWithNode = moonSign === rahuSign || moonSign === ketuSign;
    const ninthHouse = !birthTimeUnknown ? chart.houses[8] : null;
    const nodeInNinth = Boolean(
      ninthHouse && (ninthHouse.planets.includes('Rahu') || ninthHouse.planets.includes('Ketu'))
    );
    const present: 'yes' | 'no' | 'partial' =
      sunWithNode ? 'yes' : moonWithNode || nodeInNinth ? 'partial' : 'no';
    const strength: DoshaCheckAssessment['strength'] =
      present === 'yes' ? 'Moderate' : present === 'partial' ? 'Mild' : 'None';

    return {
      doshaType,
      doshaLabel: 'Pitra Dosh',
      present,
      strength,
      plainReason:
        present === 'yes'
          ? `Yes (mild to moderate) — your Sun shares ${chart.planets.Sun.sign} with ${sunSign === rahuSign ? 'Rahu' : 'Ketu'}, which classically highlights family responsibility and clearing old expectations.`
          : present === 'partial'
            ? `Mild indication only — your chart shows a soft nodal link to your ${moonWithNode ? 'Moon sign' : '9th house of heritage'}, not a heavy Pitra Dosh.`
            : `No — Pitra Dosh is not present in your chart (your Sun in ${chart.planets.Sun.sign} and 9th-house heritage ties are clear of nodal conjunction).`,
      easesAround:
        present === 'no'
          ? 'Not present in your chart — no waiting period needed.'
          : `Family-responsibility pressure eases as your current period transitions around ${adEnd}.`,
      freePractice:
        'Spend a few quiet minutes expressing gratitude to elders or feeding birds/offering simple food to someone in need on a Sunday or new-moon day.',
      reassuranceLine:
        'Pitra Dosh is simply a traditional reminder to honour family roots and keep commitments clean — nothing commercial is required.',
    };
  }

  if (doshaType === 'sade_sati') {
    const ss = computeSadeSatiFact(chart, now);
    const strength: DoshaCheckAssessment['strength'] = !ss.active
      ? 'None'
      : ss.phaseNumber === 2
        ? 'Notable'
        : 'Moderate';
    return {
      doshaType,
      doshaLabel: 'Sade Sati (Saturn transit)',
      present: ss.active ? 'yes' : 'no',
      strength,
      plainReason: ss.summaryLine,
      easesAround: ss.active
        ? `${ss.nextPhaseChangeDate ? fmtMonYear(ss.nextPhaseChangeDate) : adEnd} (${ss.nextPhaseLabel ?? 'next stage'}${ss.cycleEndDate ? `; full cycle completes around ${fmtMonYear(ss.cycleEndDate)}` : ''})`
        : ss.cycleStartDate
          ? `Not active now; next cycle only begins around ${fmtMonYear(ss.cycleStartDate)}.`
          : 'Not active right now.',
      freePractice:
        'Keep steady daily hours, honour small promises on time, and offer simple food or respectful support to hardworking helpers on Saturdays.',
      reassuranceLine:
        'Sade Sati is a structuring, maturing chapter — it rewards patience and discipline rather than bringing sudden harm.',
    };
  }

  if (doshaType === 'rahu_ketu') {
    const md = chart.dasha.currentMahadasha.lord;
    const ad = chart.dasha.currentAntardasha.lord;
    const nodeActive = md === 'Rahu' || md === 'Ketu' || ad === 'Rahu' || ad === 'Ketu';
    const rahuHouse = birthTimeUnknown ? null : chart.planets.Rahu.house;
    const ketuHouse = birthTimeUnknown ? null : chart.planets.Ketu.house;
    const angularNode = rahuHouse !== null && [1, 4, 7, 10].includes(rahuHouse);
    const present: 'yes' | 'no' | 'partial' =
      nodeActive ? 'yes' : angularNode ? 'partial' : 'no';
    const strength: DoshaCheckAssessment['strength'] =
      present === 'yes' ? 'Moderate' : present === 'partial' ? 'Mild' : 'None';

    return {
      doshaType,
      doshaLabel: 'Rahu–Ketu influence',
      present,
      strength,
      plainReason:
        present === 'yes'
          ? `Yes — ${md === 'Rahu' || ad === 'Rahu' ? 'Rahu' : 'Ketu'} is active in your current ${md}–${ad} period, which brings faster mental shifts and a push to rethink old plans.`
          : present === 'partial'
            ? `Mild natal influence only — Rahu (${chart.planets.Rahu.sign}${rahuHouse ? `, house ${rahuHouse}` : ''}) and Ketu (${chart.planets.Ketu.sign}${ketuHouse ? `, house ${ketuHouse}` : ''}) sit on an active axis, though neither rules your current ${md}–${ad} period.`
            : `No — there is no heavy Rahu or Ketu dosha active right now during your ${md}–${ad} period.`,
      easesAround:
        present === 'no'
          ? 'No active Rahu–Ketu pressure to wait out right now.'
          : `Mental noise and restlessness ease around ${adEnd} as your sub-period shifts.`,
      freePractice:
        'Take one screen-free hour daily and write big decisions down on paper before acting.',
      reassuranceLine:
        'Rahu and Ketu highlight ambition and clarity — grounded routines keep them working in your favour with zero need for costly rituals.',
    };
  }

  // General "do I have any dosha in my kundli?" overview
  const manglik = computeManglikFact(chart);
  const ks = checkKaalSarpPresence(chart);
  const ss = computeSadeSatiFact(chart, now);
  const findings: string[] = [];
  if (manglik.status !== 'no') findings.push(`Manglik (${manglik.status === 'yes' ? 'present' : 'mild/partial'})`);
  if (ks.present) findings.push('Kaal Sarp (mild pattern)');
  if (ss.active) findings.push(`Sade Sati (${ss.phaseLabel})`);

  const anyPresent = findings.length > 0;
  return {
    doshaType: 'general_dosha',
    doshaLabel: 'Kundli dosha check',
    present: anyPresent ? 'partial' : 'no',
    strength: findings.length >= 2 ? 'Moderate' : anyPresent ? 'Mild' : 'None',
    plainReason: anyPresent
      ? `Your chart shows only ${findings.join(' and ')} — Kaal Sarp is ${ks.present ? 'present' : 'absent'}, Manglik is ${manglik.status}, and Sade Sati is ${ss.active ? ss.phaseLabel : 'not active'}.`
      : `No major dosha is active in your chart right now — Manglik is absent, Kaal Sarp is absent, and Sade Sati is not active for your ${chart.planets.Moon.sign} Moon.`,
    easesAround: anyPresent
      ? `Any active timing friction settles as your current period shifts around ${adEnd}.`
      : 'Nothing heavy is active right now — focus on steady everyday progress.',
    freePractice:
      'Maintain a calm morning routine, speak patiently in close relationships, and offer simple kindness to someone in need once a week.',
    reassuranceLine:
      'Every chart has strengths and growth points — none require fear or paid remedies.',
  };
}

// =========================================================================
// 16. COMPATIBILITY (Love vs Arranged + 36-Guna Ashtakoota + 3 strongest/weakest)
// =========================================================================

export interface CompatibilityAssessment {
  mode: 'love_vs_arranged' | 'kundli_milan_scored' | 'needs_partner_details';
  totalScore?: number;
  maxScore?: 36;
  strongestAreas?: Array<{name: string; score: number; max: number; plainNote: string}>;
  weakestAreas?: Array<{name: string; score: number; max: number; plainNote: string}>;
  loveVsArrangedLean?: 'Love marriage' | 'Arranged marriage' | 'Self-chosen with family support';
  plainSummary: string;
  missingDetailsNote?: string;
  needsPartnerDetails: boolean;
}

const KOOTA_META: Record<string, {label: string; max: number; plainNote: string}> = {
  nadi: {label: 'Emotional & daily energy rhythm (Nadi)', max: 8, plainNote: 'how smoothly your day-to-day vitality and stress responses complement each other'},
  bhakoot: {label: 'Long-term life flow (Bhakoot)', max: 7, plainNote: 'shared direction around home, family, and financial rhythm'},
  gana: {label: 'Temperament fit (Gana)', max: 6, plainNote: 'how naturally your core personalities and reactions blend'},
  grahaMaitri: {label: 'Mental friendship (Graha Maitri)', max: 5, plainNote: 'ease of communication, respect, and mutual understanding'},
  yoni: {label: 'Lifestyle & warmth comfort (Yoni)', max: 4, plainNote: 'instinctive affection, habits, and day-to-day closeness'},
  tara: {label: 'Timing sync (Tara)', max: 3, plainNote: 'how supportive your timing rhythms feel together'},
  vashya: {label: 'Mutual adaptability (Vashya)', max: 2, plainNote: 'willingness to adjust and compromise calmly'},
  varna: {label: 'Core values alignment (Varna)', max: 1, plainNote: 'shared outlook on work ethic and personal growth'},
};

export function computeCompatibilityAssessment(params: {
  chart: ChartResult;
  parashari: ParashariExtendedData;
  question: string;
  partnerChartInput?: ChartInput | null;
  birthTimeUnknown: boolean;
}): CompatibilityAssessment {
  const {chart, parashari, question, partnerChartInput, birthTimeUnknown} = params;
  const qLower = question.toLowerCase();

  // Check love vs arranged marriage question
  const isLoveVsArranged =
    /\b(?:love\s+(?:or|vs\.?|versus)\s+arranged|arranged\s+(?:or|vs\.?|versus)\s+love|love\s+marriage\s+(?:or|ya)\s+arranged|will\s+i\s+have\s+a\s+love\s+marriage|love\s+marriage\s+in\s+my\s+chart|love\s+hogi\s+ya\s+arranged|mera\s+love\s+marriage)\b|लव\s*(?:मैरिज|या\s*अरेंज्ड)|प्रेम\s*विवाह/.test(
      qLower
    );

  if (isLoveVsArranged && !partnerChartInput) {
    if (birthTimeUnknown) {
      const venusSign = chart.planets.Venus.sign;
      const moonSign = chart.planets.Moon.sign;
      const loveLean = ['Libra', 'Taurus', 'Pisces', 'Leo', 'Gemini', 'Aquarius'].includes(venusSign);
      return {
        mode: 'love_vs_arranged',
        loveVsArrangedLean: loveLean ? 'Self-chosen with family support' : 'Arranged marriage',
        plainSummary: loveLean
          ? `With Venus in ${venusSign} and a ${moonSign} Moon, your chart leans toward a self-chosen / love-cum-arranged match where personal chemistry comes first and family alignment follows (exact 5th–7th house link needs your birth time).`
          : `With Venus in ${venusSign} and a ${moonSign} Moon, your chart leans toward a structured, family-supported or arranged introduction that builds warm trust steadily (exact 5th–7th house link needs your birth time).`,
        needsPartnerDetails: false,
      };
    }

    const h5 = chart.houses[4];
    const h7 = chart.houses[6];
    const l5Pos = chart.planets[h5.lord];
    const l7Pos = chart.planets[h7.lord];
    const direct57Link =
      l5Pos.house === 7 ||
      l7Pos.house === 5 ||
      l5Pos.signIndex === l7Pos.signIndex ||
      h5.lord === h7.lord ||
      (parashari.aspectsOnHouse[7] ?? []).includes(h5.lord) ||
      (parashari.aspectsOnHouse[5] ?? []).includes(h7.lord);
    const venusIn57 = chart.planets.Venus.house === 5 || chart.planets.Venus.house === 7 || chart.planets.Venus.house === 11;
    const jupiterOn7 =
      chart.planets.Jupiter.house === 7 || (parashari.aspectsOnHouse[7] ?? []).includes('Jupiter');

    let lean: CompatibilityAssessment['loveVsArrangedLean'];
    if (direct57Link && venusIn57) {
      lean = 'Love marriage';
    } else if (direct57Link || venusIn57) {
      lean = 'Self-chosen with family support';
    } else {
      lean = 'Arranged marriage';
    }

    const reason =
      lean === 'Love marriage'
        ? `Your 5th house of romance (ruled by ${h5.lord} in ${l5Pos.sign}) links directly with your 7th house of marriage (ruled by ${h7.lord} in ${l7Pos.sign}), strongly favouring a love marriage.`
        : lean === 'Self-chosen with family support'
          ? `Your 5th house (${h5.sign}, lord ${h5.lord}) and 7th house (${h7.sign}, lord ${h7.lord}) show a balanced blend — most commonly a self-chosen match that gains family support${jupiterOn7 ? ', reinforced by Jupiter’s steady influence on partnership' : ''}.`
          : `Your 7th house of marriage (${h7.sign}, ruled by ${h7.lord} in ${l7Pos.sign}) acts independently of your 5th house (${h5.sign}), which leans toward a family-guided or arranged introduction where shared values come first.`;

    return {
      mode: 'love_vs_arranged',
      loveVsArrangedLean: lean,
      plainSummary: `${lean} fits your chart most closely. ${reason}`,
      needsPartnerDetails: false,
    };
  }

  // Partner birth data from saved partner profile OR inline in question
  const inlinePartner: ParsedPartnerBirthData | null = parsePartnerBirthData(
    question,
    chart.input.lat,
    chart.input.lng
  );
  const effectivePartnerInput = partnerChartInput ?? inlinePartner?.chartInput ?? null;

  if (effectivePartnerInput) {
    const partnerChart = computeChart(effectivePartnerInput);
    const compat = computeCompatibilityFact(chart, partnerChart);
    const ranked = Object.entries(compat.breakdown)
      .map(([k, score]) => {
        const meta = KOOTA_META[k] ?? {label: k, max: 1, plainNote: 'relationship balance'};
        return {
          key: k,
          name: meta.label,
          score,
          max: meta.max,
          ratio: meta.max > 0 ? score / meta.max : 0,
          plainNote: meta.plainNote,
        };
      })
      .sort((a, b) => b.ratio - a.ratio || b.score - a.score);

    const strongestAreas = ranked.slice(0, 3).map(({name, score, max, plainNote}) => ({
      name,
      score,
      max,
      plainNote,
    }));
    const weakestAreas = ranked
      .slice(-3)
      .reverse()
      .map(({name, score, max, plainNote}) => ({
        name,
        score,
        max,
        plainNote,
      }));

    const strongText = strongestAreas.map((a) => `${a.name} (${a.score}/${a.max})`).join(', ');
    const weakText = weakestAreas.map((a) => `${a.name} (${a.score}/${a.max})`).join(', ');

    return {
      mode: 'kundli_milan_scored',
      totalScore: compat.totalScore,
      maxScore: 36,
      strongestAreas,
      weakestAreas,
      plainSummary: `${compat.summaryLine} Strongest areas: ${strongText}. Areas needing extra care: ${weakText}.`,
      needsPartnerDetails: false,
    };
  }

  // Missing partner details -> read from user's own 7th house + ask once for partner details
  const h7 = !birthTimeUnknown ? chart.houses[6] : null;
  const ownChartNote = h7
    ? `From your own chart, your 7th house of partnership sits in ${h7.sign} (ruled by ${h7.lord} in ${chart.planets[h7.lord].sign}), with Venus in ${chart.planets.Venus.sign}, favouring loyal communication and mutual respect.`
    : `From your own chart, your ${chart.planets.Moon.sign} Moon and Venus in ${chart.planets.Venus.sign} favour loyal communication, emotional steadiness, and shared respect.`;

  return {
    mode: 'needs_partner_details',
    plainSummary: `${ownChartNote} To compute your exact 36-point Kundli Milan score plus your 3 strongest and 3 weakest areas, share your partner's birth date, time, and city once.`,
    missingDetailsNote:
      "Partner's birth date, birth time, and birth city are needed for a full 36-point compatibility match.",
    needsPartnerDetails: true,
  };
}

// =========================================================================
// 17. MUHURAT (2–3 dated options in next 60 days from panchang + Rahu Kaal;
//     SURGERY ALWAYS says doctor's date comes first)
// =========================================================================

export type MuhuratEventType =
  | 'marriage'
  | 'griha_pravesh'
  | 'launch'
  | 'vehicle'
  | 'surgery'
  | 'general';

export interface MuhuratOption {
  dateIst: string;
  displayDate: string;
  weekday: string;
  tithiName: string;
  nakshatra: string;
  recommendedWindow: string;
  rahuKaalToAvoid: string;
  reason: string;
}

export interface MuhuratAssessment {
  eventType: MuhuratEventType;
  eventLabel: string;
  options: MuhuratOption[];
  doctorFirstNote: string | null;
  kharmasNote: string | null;
  summaryLine: string;
}

const WEEKDAY_NAMES_LUXON: Record<number, string> = {
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
  7: 'Sunday',
};

const MUHURAT_PREFERRED_SLOTS: readonly string[] = [
  '09:00 AM – 10:30 AM',
  '10:00 AM – 11:30 AM',
  '11:00 AM – 12:30 PM',
  '03:00 PM – 04:30 PM',
];

const TITHI_NAMES = [
  'Pratipada', 'Dwitiya', 'Tritiya', 'Chaturthi', 'Panchami',
  'Shashthi', 'Saptami', 'Ashtami', 'Navami', 'Dashami',
  'Ekadashi', 'Dwadashi', 'Trayodashi', 'Chaturdashi', 'Purnima',
  'Pratipada', 'Dwitiya', 'Tritiya', 'Chaturthi', 'Panchami',
  'Shashthi', 'Saptami', 'Ashtami', 'Navami', 'Dashami',
  'Ekadashi', 'Dwadashi', 'Trayodashi', 'Chaturdashi', 'Amavasya',
];

const AVOID_TITHI_NUMS = new Set([4, 9, 14, 15, 19, 24, 29, 30]);
const AUSPICIOUS_NAKS = new Set([
  'Ashwini', 'Rohini', 'Mrigashira', 'Punarvasu', 'Pushya',
  'Uttara Phalguni', 'Hasta', 'Swati', 'Anuradha', 'Shravana',
  'Dhanishta', 'Uttara Bhadrapada', 'Revati',
]);

export function detectMuhuratEventType(question: string): {
  type: MuhuratEventType;
  label: string;
} {
  const q = question.toLowerCase();
  if (/\b(?:surgery|operation|medical\s+procedure|c-?section|hospital\s+date)\b|सर्जरी|ऑपरेशन/.test(q)) {
    return {type: 'surgery', label: 'medical procedure / surgery'};
  }
  if (/\b(?:griha\s*pravesh|housewarming|house\s*warming|shift(?:ing)?\s+(?:to|into)\s+(?:new\s+)?(?:house|home|flat)|move\s+into\s+(?:new\s+)?(?:house|home|flat))\b|गृह\s*प्रवेश/.test(q)) {
    return {type: 'griha_pravesh', label: 'Griha Pravesh / moving in'};
  }
  if (/\b(?:marri\w*|wedding|shaadi|shadi|engagement|roka|sagai|vivah)\b|शादी|विवाह|सगाई/.test(q)) {
    return {type: 'marriage', label: 'marriage / engagement'};
  }
  if (/\b(?:car|vehicle|bike|scooter|suv|gaadi|gadi|vahan)\b|गाड़ी|कार|वाहन/.test(q)) {
    return {type: 'vehicle', label: 'buying a vehicle'};
  }
  if (/\b(?:launch|business|shop|office|startup|company|opening|inaugurat\w*|sign\s+(?:contract|agreement|deal)|start\s+(?:my|a)\s+(?:business|venture|work))\b|शुभारंभ|दुकान|ऑफिस|लॉन्च/.test(q)) {
    return {type: 'launch', label: 'business launch / new start'};
  }
  return {type: 'general', label: 'auspicious start'};
}

export function computeMuhuratAssessment(params: {
  chart: ChartResult;
  question: string;
  now?: Date;
}): MuhuratAssessment {
  const {chart, question} = params;
  const now = params.now ?? new Date();
  const {type: eventType, label: eventLabel} = detectMuhuratEventType(question);
  const baseIst = DateTime.fromJSDate(now, {zone: 'utc'}).setZone('Asia/Kolkata').startOf('day');

  const natalMoonIdx = chart.planets.Moon.signIndex;
  const natalNakIdx = chart.moonNakshatra.index;
  const options: MuhuratOption[] = [];
  const fallbackOptions: MuhuratOption[] = [];
  let kharmasSkipped = false;

  const preferredWeekdays =
    eventType === 'vehicle'
      ? new Set([1, 3, 4, 5])
      : eventType === 'surgery'
        ? new Set([2, 4, 6, 1]) // Tue/Thu/Sat/Mon classical for procedures, always secondary to doctor
        : new Set([1, 3, 4, 5]); // Mon, Wed, Thu, Fri

  for (let dayOffset = 1; dayOffset <= 60; dayOffset++) {
    const dt = baseIst.plus({days: dayOffset});
    const m = dt.month;
    const d = dt.day;
    const inKharmas = (m === 12 && d >= 16) || (m === 1 && d <= 14);
    if (inKharmas && (eventType === 'marriage' || eventType === 'griha_pravesh')) {
      kharmasSkipped = true;
      continue;
    }

    const utcNoon = dt.set({hour: 10, minute: 0}).toUTC().toJSDate();
    const t = Astronomy.MakeTime(utcNoon);
    const sunLon = computeSiderealLongitude('Sun', t).sidereal;
    const moonLon = computeSiderealLongitude('Moon', t).sidereal;
    const tithiNum = Math.floor(norm360(moonLon - sunLon) / 12) + 1;
    const paksha = tithiNum <= 15 ? 'Shukla' : 'Krishna';
    const tithiName = `${paksha} ${TITHI_NAMES[tithiNum - 1] ?? `Tithi ${tithiNum}`}`;

    const daily = computeDailyMoonMetrics(utcNoon, natalMoonIdx, natalNakIdx);
    const chartLocation = extractChartLocation(chart);
    const dayPanchang = computeDailyPanchangWindows(utcNoon, chartLocation);
    const safeWindow = resolveNonOverlappingBestWindow({
      preferredSlots: MUHURAT_PREFERRED_SLOTS,
      preferredIndex: 0,
      date: utcNoon,
      location: chartLocation,
      panchang: dayPanchang,
      formatStyle: 'compact',
    });

    const opt: MuhuratOption = {
      dateIst: dt.toISODate() ?? '',
      displayDate: dt.toFormat('ccc, d LLL yyyy'),
      weekday: WEEKDAY_NAMES_LUXON[dt.weekday] ?? 'Monday',
      tithiName,
      nakshatra: daily.nakshatra.name,
      recommendedWindow: `${safeWindow?.label ?? '10:30 AM–12:00 PM'} IST`,
      rahuKaalToAvoid: `${dayPanchang.rahuKaalLabel} IST`,
      reason: `${tithiName} · ${daily.nakshatra.name} star · supportive Moon pace`,
    };

    if (
      !AVOID_TITHI_NUMS.has(tithiNum) &&
      !daily.chandrashtama &&
      daily.taraBala.quality === 'supportive' &&
      (preferredWeekdays.has(dt.weekday) || AUSPICIOUS_NAKS.has(daily.nakshatra.name))
    ) {
      // Space dates at least 4 days apart so the user gets 3 distinct choices in the next 60 days
      const lastDate = options[options.length - 1]?.dateIst;
      if (!lastDate || DateTime.fromISO(opt.dateIst).diff(DateTime.fromISO(lastDate), 'days').days >= 4) {
        options.push(opt);
        if (options.length >= 3) break;
      }
    } else if (!daily.chandrashtama && !AVOID_TITHI_NUMS.has(tithiNum) && fallbackOptions.length < 3) {
      fallbackOptions.push(opt);
    }
  }

  const chosen = options.length >= 2 ? options : [...options, ...fallbackOptions].slice(0, 3);
  const doctorFirstNote =
    eventType === 'surgery'
      ? "Your doctor's recommended date always comes first — never delay or reschedule a needed surgery for a muhurat."
      : null;
  const kharmasNote = kharmasSkipped
    ? 'Traditional Kharmas dates (16 Dec–14 Jan) were skipped for this ceremony.'
    : null;

  const formattedDates = chosen
    .map(
      (o) =>
        `${o.displayDate} (${o.recommendedWindow}; ${o.tithiName}, ${o.nakshatra}; avoid Rahu Kaal ${o.rahuKaalToAvoid})`
    )
    .join('; ');

  const summaryLine = [
    doctorFirstNote,
    `Top ${chosen.length} upcoming ${eventLabel} dates in the next 60 days: ${formattedDates}.`,
    kharmasNote,
  ]
    .filter(Boolean)
    .join(' ');

  return {
    eventType,
    eventLabel,
    options: chosen,
    doctorFirstNote,
    kharmasNote,
    summaryLine,
  };
}

// =========================================================================
// 18. FULL READING ("tell me about my kundli" -> 5-card summary)
// =========================================================================

export interface FullReadingCard {
  id: 'nature' | 'career' | 'relationships' | 'money' | 'currentPeriod';
  title: string;
  summary: string;
  deeperPrompt: string;
}

export interface FullReadingAssessment {
  cards: [
    FullReadingCard,
    FullReadingCard,
    FullReadingCard,
    FullReadingCard,
    FullReadingCard,
  ];
  headline: string;
}

export function computeFullReadingSummary(params: {
  chart: ChartResult;
  twelveMonthTiming?: TwelveMonthAreaTimingSummary | null;
  birthTimeUnknown: boolean;
}): FullReadingAssessment {
  const {chart, twelveMonthTiming, birthTimeUnknown} = params;
  const moon = chart.planets.Moon;
  const asc = chart.ascendant;
  const md = chart.dasha.currentMahadasha.lord;
  const ad = chart.dasha.currentAntardasha.lord;
  const adEnd = fmtMonYear(chart.dasha.currentAntardasha.endDate);
  const bestWin = twelveMonthTiming?.goodWindows?.[0]?.dateRange ?? null;

  const h10 = chart.houses[9];
  const h7 = chart.houses[6];
  const h2 = chart.houses[1];
  const h11 = chart.houses[10];

  const natureSummary = birthTimeUnknown
    ? `Your ${moon.sign} Moon in ${chart.moonNakshatra.name} star gives you a thoughtful, resilient inner temperament (add your birth time to unlock your Rising sign too).`
    : `${asc.sign} Rising paired with a ${moon.sign} Moon (${chart.moonNakshatra.name} star) blends steady outward composure with observant, intuitive decision-making.`;

  const careerSummary = birthTimeUnknown
    ? `With Sun in ${chart.planets.Sun.sign} and Saturn in ${chart.planets.Saturn.sign}, you grow strongest in structured roles that reward steady ownership and clear standards.`
    : `Your 10th house of career in ${h10.sign} (ruled by ${h10.lord} in ${chart.planets[h10.lord].sign}) favours visible accountability, strategic execution, and steady authority.`;

  const relSummary = birthTimeUnknown
    ? `Venus in ${chart.planets.Venus.sign} and Jupiter in ${chart.planets.Jupiter.sign} favour honest, respectful partnerships built on shared everyday values.`
    : `Your 7th house of partnership in ${h7.sign} (ruled by ${h7.lord} in ${chart.planets[h7.lord].sign}) seeks a grounded, loyal partner with clear mutual respect.`;

  const moneySummary = birthTimeUnknown
    ? `Jupiter in ${chart.planets.Jupiter.sign} supports gradual wealth building through consistent income and disciplined savings rather than hurried gambles.`
    : `Your 2nd house of savings (${h2.sign}, ruled by ${h2.lord}) and 11th house of gains (${h11.sign}, ruled by ${h11.lord}) build wealth best through steady compounding and clear financial boundaries.`;

  const periodSummary = `You are in a ${md}–${ad} period running until ${adEnd}${bestWin ? `, with a supportive window opening around ${bestWin}` : ''}.`;

  return {
    headline: birthTimeUnknown
      ? `Here is your 5-part Kundli snapshot based on your ${moon.sign} Moon (${chart.moonNakshatra.name} star) and active ${md}–${ad} period.`
      : `Here is your 5-part Kundli snapshot for ${asc.sign} Rising and ${moon.sign} Moon during your ${md}–${ad} period.`,
    cards: [
      {
        id: 'nature',
        title: 'Nature & Strengths',
        summary: natureSummary,
        deeperPrompt: 'What are my biggest strengths and personality traits?',
      },
      {
        id: 'career',
        title: 'Career & Work',
        summary: careerSummary,
        deeperPrompt: 'Which industries and roles suit my chart best?',
      },
      {
        id: 'relationships',
        title: 'Relationships',
        summary: relSummary,
        deeperPrompt: 'What kind of life partner and marriage suits my chart?',
      },
      {
        id: 'money',
        title: 'Money & Stability',
        summary: moneySummary,
        deeperPrompt: 'How will the next 6 months look for my finances?',
      },
      {
        id: 'currentPeriod',
        title: 'Current Period',
        summary: periodSummary,
        deeperPrompt: 'How will the next 6 months unfold for me overall?',
      },
    ],
  };
}

// =========================================================================
// 19. JUST TALK ("I feel lost", "nobody understands me", "just want to talk")
//     Warm short reply, one chart-based strength, gentle invitation to ask.
//     (Safety classifier ALWAYS runs before this!)
// =========================================================================

export interface JustTalkAssessment {
  chartStrength: string;
  reassurance: string;
  invitation: string;
}

export function computeJustTalkAssessment(params: {
  chart: ChartResult;
  birthTimeUnknown: boolean;
}): JustTalkAssessment {
  const {chart} = params;
  const moonSign = chart.planets.Moon.sign;
  const nak = chart.moonNakshatra.name;
  const md = chart.dasha.currentMahadasha.lord;
  const ad = chart.dasha.currentAntardasha.lord;

  return {
    chartStrength: `Your ${moonSign} Moon (${nak} star) carries real emotional resilience and a quiet ability to rebuild clarity one steady step at a time.`,
    reassurance: `Heavier stretches during a ${md}–${ad} chapter can make everything feel foggy at once, even when you are stronger than you feel today.`,
    invitation:
      "You don't have to figure everything out tonight — whenever you feel ready, ask me about work, relationships, timing, or whatever is weighing on you most.",
  };
}

// =========================================================================
// 20. CAREER SECURITY ("will AI take my job", "will I lose my job", layoffs)
//     Stability read (6th & 10th + current period):
//     Stable / Watchful / Change likely + timing window + 1 protective step.
// =========================================================================

export interface CareerSecurityAssessment {
  verdict: 'Stable' | 'Watchful' | 'Change likely';
  plainReason: string;
  timingWindow: string;
  protectiveStep: string;
}

export function computeCareerSecurityAssessment(params: {
  chart: ChartResult;
  kp: KpChartData;
  parashari: ParashariExtendedData;
  twelveMonthTiming?: TwelveMonthAreaTimingSummary | null;
  birthTimeUnknown: boolean;
}): CareerSecurityAssessment {
  const {chart, kp, parashari, twelveMonthTiming, birthTimeUnknown} = params;
  const md = chart.dasha.currentMahadasha.lord;
  const ad = chart.dasha.currentAntardasha.lord;
  const adEnd = fmtMonYear(chart.dasha.currentAntardasha.endDate);

  const h6 = chart.houses[5];
  const h10 = chart.houses[9];
  const tenthSub = kp.cusps[9].subLord;
  const tenthSubHouses = kp.planetSignifiesHouses[tenthSub] ?? [];
  const sixthSub = kp.cusps[5].subLord;
  const sixthSubHouses = kp.planetSignifiesHouses[sixthSub] ?? [];

  const mdHouses = kp.planetSignifiesHouses[md] ?? [];
  const adHouses = kp.planetSignifiesHouses[ad] ?? [];
  const dashaHasChange =
    mdHouses.includes(8) || adHouses.includes(8) || mdHouses.includes(12) || adHouses.includes(12);
  const dashaHasStability =
    mdHouses.includes(6) || adHouses.includes(6) || mdHouses.includes(10) || adHouses.includes(10) || mdHouses.includes(11) || adHouses.includes(11);

  const carefulWin = twelveMonthTiming?.carefulWindows?.[0]?.dateRange ?? null;
  const goodWin = twelveMonthTiming?.goodWindows?.[0]?.dateRange ?? null;
  const currentQuality = twelveMonthTiming?.windows?.[0]?.quality ?? 'steady';

  let verdict: CareerSecurityAssessment['verdict'] = 'Watchful';
  if (
    currentQuality === 'good' &&
    dashaHasStability &&
    !dashaHasChange &&
    (tenthSubHouses.includes(10) || sixthSubHouses.includes(6))
  ) {
    verdict = 'Stable';
  } else if (
    currentQuality === 'careful' &&
    dashaHasChange &&
    !dashaHasStability
  ) {
    verdict = 'Change likely';
  } else if (
    parashari.dignities[h10.lord] === 'exalted' ||
    parashari.dignities[h10.lord] === 'own_sign' ||
    parashari.dignities[h10.lord] === 'moolatrikona'
  ) {
    verdict = currentQuality === 'careful' ? 'Watchful' : 'Stable';
  }

  const timingWindow =
    verdict === 'Stable'
      ? goodWin
        ? `Strongest momentum runs around ${goodWin} (current ${md}–${ad} sub-period continues to ${adEnd}).`
        : `Steady ground through ${adEnd}.`
      : carefulWin
        ? `Keep a closer watch around ${carefulWin}; steadier footing opens around ${goodWin ?? adEnd}.`
        : `Stay alert through ${adEnd}${goodWin ? `, with firmer ground around ${goodWin}` : ''}.`;

  const plainReason = birthTimeUnknown
    ? `${verdict} — during your ${md}–${ad} period, your ${chart.planets.Moon.sign} Moon and Saturn in ${chart.planets.Saturn.sign} point to ${
        verdict === 'Stable'
          ? 'solid continuity when you keep your core output visible'
          : verdict === 'Change likely'
            ? 'a likely role shift or restructuring that rewards early preparation'
            : 'manageable restructuring risk that stays under control with proactive upskilling'
      }.`
    : `${verdict} — your 6th house of job security (${h6.sign}, lord ${h6.lord}) and 10th house of career (${h10.sign}, lord ${h10.lord}) during your ${md}–${ad} period point to ${
        verdict === 'Stable'
          ? 'solid job continuity and dependable standing'
          : verdict === 'Change likely'
            ? 'a likely role transition or team reshuffle ahead — prepare proactively rather than fearfully'
            : 'steady core footing with some industry or team shifts to watch calmly'
      }.`;

  const protectiveStep =
    verdict === 'Stable'
      ? 'Document two measurable wins from the last quarter and learn one AI/automation workflow relevant to your team this week.'
      : verdict === 'Change likely'
        ? 'Refresh your CV this week, build a six-month cash buffer, and reconnect with three hiring managers or peers.'
        : 'Pick one high-value skill in your domain to deepen over the next 30 days and keep your external network warm.';

  return {
    verdict,
    plainReason,
    timingWindow,
    protectiveStep,
  };
}

// =========================================================================
// 21. BABY NAME (Nakshatra starting syllables from child's birth details)
// =========================================================================

export interface BabyNameAssessment {
  hasChildDetails: boolean;
  childNakshatra?: string;
  childPada?: number;
  childMoonSign?: SignName;
  primarySyllable?: string;
  allNakshatraSyllables?: string[];
  plainSummary: string;
  needsChildDetails: boolean;
}

export function computeBabyNameAssessment(params: {
  question: string;
  userChart: ChartResult;
  childChartInput?: ChartInput | null;
}): BabyNameAssessment {
  const {question, userChart, childChartInput} = params;
  const parsed = parsePartnerBirthData(question, userChart.input.lat, userChart.input.lng);
  const effectiveInput = childChartInput ?? parsed?.chartInput ?? null;

  if (!effectiveInput) {
    return {
      hasChildDetails: false,
      needsChildDetails: true,
      plainSummary:
        "Baby naming syllables (Namakaran) come from your baby's exact Moon birth star (Nakshatra) and quarter (Pada). Please share your baby's birth date, exact birth time, and birth city once so I can give you the exact starting letters.",
    };
  }

  const childChart = computeChart(effectiveInput);
  const nakName = childChart.moonNakshatra.name;
  const pada = childChart.moonNakshatra.pada;
  const syllables = NAKSHATRA_PADA_SYLLABLES[nakName] ?? ['Aa', 'Ee', 'Oo', 'Ae'];
  const primarySyllable = syllables[Math.max(0, Math.min(3, pada - 1))] ?? syllables[0];

  const timeNote =
    effectiveInput.timeConfidence === 'unknown'
      ? ' (birth time was not provided, so all 4 syllables of the birth star are listed; exact time narrows down the single quarter).'
      : ` (Quarter/Pada ${pada} highlights "${primarySyllable}" first).`;

  return {
    hasChildDetails: true,
    needsChildDetails: false,
    childNakshatra: nakName,
    childPada: pada,
    childMoonSign: childChart.planets.Moon.sign,
    primarySyllable,
    allNakshatraSyllables: [...syllables],
    plainSummary: `Your baby's Moon falls in ${childChart.planets.Moon.sign} in ${nakName} birth star — traditional starting syllables are ${syllables.join(', ')}${timeNote}`,
  };
}

// =========================================================================
// 22. LUCKY ITEMS (lucky number, colour, gemstone)
//     Gemstone ALWAYS says "consult before wearing", NEVER links to a shop.
// =========================================================================

export interface LuckyItemsAssessment {
  focus: 'number' | 'colour' | 'gemstone' | 'all';
  luckyNumber: number;
  lifePathNumber: number;
  luckyColour: string;
  secondaryColour: string;
  supportingPlanet: PlanetKey;
  gemstoneName: string | null;
  gemstonePlanet: PlanetKey | null;
  consultCaution: string;
  plainSummary: string;
}

export function computeLuckyItemsAssessment(params: {
  chart: ChartResult;
  question: string;
  dateIst: string;
  now?: Date;
  birthTimeUnknown: boolean;
}): LuckyItemsAssessment {
  const {chart, question, dateIst, now, birthTimeUnknown} = params;
  const qLower = question.toLowerCase();

  const asksGem = /\b(?:gemstone|gem\s*stone|ratna|stone|ring|pukhraj|neelam|panna|moti|moonga|manik|gomed|hessonite|sapphire|emerald|ruby|pearl|coral)\b|रत्न|नग|पन्ना|पुखराज|नीलम|मोती|मूंगा|माणिक/.test(
    qLower
  );
  const asksNumber = /\b(?:lucky\s+number|numerology|number\s+for\s+me|mulank|bhagyank|shubh\s+ank)\b|शुभ\s*अंक|लकी\s*नंबर/.test(
    qLower
  );
  const asksColour = /\b(?:lucky\s+colou?r|colou?r\s+(?:suits|for\s+me|should\s+i\s+wear)|shubh\s+rang)\b|शुभ\s*रंग|लकी\s*कलर/.test(
    qLower
  );

  const focus: LuckyItemsAssessment['focus'] =
    asksGem && !asksNumber && !asksColour
      ? 'gemstone'
      : asksNumber && !asksGem && !asksColour
        ? 'number'
        : asksColour && !asksGem && !asksNumber
          ? 'colour'
          : 'all';

  const lifePath = computeLifePathNumber(chart.input.birthDate);
  const daily = computeDailyGuidance(chart, dateIst, now);
  const supportingPlanet: PlanetKey = !birthTimeUnknown
    ? SIGN_LORDS[chart.ascendant.signIndex]
    : SIGN_LORDS[chart.planets.Moon.signIndex];
  const pInfo = PLANET_COLOURS_AND_NUMBERS[supportingPlanet];
  const gem = computeGemstoneFact(chart);

  const luckyNumber = lifePath.number <= 9 ? lifePath.number : pInfo.number;
  const consultCaution =
    'Always consult a qualified astrologer in person before wearing any gemstone — never buy expensive stones under pressure.';

  let plainSummary: string;
  if (focus === 'gemstone') {
    plainSummary = gem.canRecommend
      ? `For ${gem.lagnaSign} Rising, your supporting Lagna planet is ${gem.beneficLord}, traditionally associated with ${gem.suggestedStone}${gem.secondaryStone ? ` (with ${gem.secondaryStone} as a secondary option)` : ''}. ${consultCaution}`
      : `Because your birth time is unknown, your Rising sign cannot be verified to safely pick a gemstone — please confirm your birth time first. ${consultCaution}`;
  } else if (focus === 'number') {
    plainSummary = `Your core favourable number is ${luckyNumber} (from your birth-date Life Path ${lifePath.number} and supporting planet ${supportingPlanet}, with today's supportive number ${daily.luckyNumber}).`;
  } else if (focus === 'colour') {
    plainSummary = `Your supportive colours are ${pInfo.colour} and ${pInfo.secondaryColour} (from your ${supportingPlanet} rulership; today also favours ${daily.colour}).`;
  } else {
    const gemPart = gem.canRecommend
      ? ` Traditionally, ${gem.suggestedStone} aligns with ${gem.beneficLord} — ${consultCaution}`
      : ` For gemstones, confirm your exact birth time and consult a qualified astrologer before wearing any stone.`;
    plainSummary = `Your supportive number is ${luckyNumber} (Life Path ${lifePath.number}) and favourable colours are ${pInfo.colour} or ${pInfo.secondaryColour} (ruled by ${supportingPlanet}).${gemPart}`;
  }

  return {
    focus,
    luckyNumber,
    lifePathNumber: lifePath.number,
    luckyColour: pInfo.colour,
    secondaryColour: pInfo.secondaryColour,
    supportingPlanet,
    gemstoneName: gem.suggestedStone,
    gemstonePlanet: gem.beneficLord,
    consultCaution,
    plainSummary,
  };
}

// =========================================================================
// City / Country Direction Helper (12th / 9th / 4th + active period)
// =========================================================================

export interface LocationDirectionAssessment {
  recommendedEnvironments: Array<{
    regionOrCityType: string;
    examples: string;
    chartReason: string;
  }>;
  abroadSettlementSignal: 'Strong' | 'Moderate' | 'Home-rooted';
  plainSummary: string;
}

const ELEMENT_LOCATION_MAP: Record<
  'fire' | 'earth' | 'air' | 'water',
  {regionType: string; examples: string}
> = {
  fire: {regionType: 'Fast-growing tech & enterprise hubs (South/West energy)', examples: 'Bengaluru, Hyderabad, Austin, or Dubai'},
  earth: {regionType: 'Structured commercial & financial capitals', examples: 'Mumbai, Pune, Singapore, or Zurich'},
  air: {regionType: 'Connected policy, media & consulting metros', examples: 'Delhi NCR, London, New York, or Toronto'},
  water: {regionType: 'Coastal, creative & international port cities', examples: 'Mumbai, Chennai, Kochi, Singapore, or Sydney'},
};

const SIGN_ELEMENT: Record<SignName, 'fire' | 'earth' | 'air' | 'water'> = {
  Aries: 'fire', Leo: 'fire', Sagittarius: 'fire',
  Taurus: 'earth', Virgo: 'earth', Capricorn: 'earth',
  Gemini: 'air', Libra: 'air', Aquarius: 'air',
  Cancer: 'water', Scorpio: 'water', Pisces: 'water',
};

export function computeLocationDirectionAssessment(params: {
  chart: ChartResult;
  kp: KpChartData;
  birthTimeUnknown: boolean;
}): LocationDirectionAssessment {
  const {chart, kp, birthTimeUnknown} = params;
  const h12 = chart.houses[11];
  const h9 = chart.houses[8];
  const h4 = chart.houses[3];

  const twelfthSub = kp.cusps[11].subLord;
  const twelfthSubHouses = kp.planetSignifiesHouses[twelfthSub] ?? [];
  const has12Link = twelfthSubHouses.includes(12) && (twelfthSubHouses.includes(9) || twelfthSubHouses.includes(3));
  const abroadSettlementSignal: LocationDirectionAssessment['abroadSettlementSignal'] =
    has12Link ? 'Strong' : twelfthSubHouses.includes(9) || twelfthSubHouses.includes(12) ? 'Moderate' : 'Home-rooted';

  const el12 = SIGN_ELEMENT[h12.sign];
  const el9 = SIGN_ELEMENT[h9.sign];
  const el4 = SIGN_ELEMENT[h4.sign];

  const primary = ELEMENT_LOCATION_MAP[el12];
  const secondary = ELEMENT_LOCATION_MAP[el9 !== el12 ? el9 : el4];

  const recommendedEnvironments = [
    {
      regionOrCityType: primary.regionType,
      examples: primary.examples,
      chartReason: birthTimeUnknown
        ? `aligned with your ${chart.planets.Moon.sign} Moon and active ${chart.dasha.currentMahadasha.lord}–${chart.dasha.currentAntardasha.lord} period`
        : `linked to your 12th house of distant lands (${h12.sign}, ruled by ${h12.lord})`,
    },
    {
      regionOrCityType: secondary.regionType,
      examples: secondary.examples,
      chartReason: birthTimeUnknown
        ? `supported by your Jupiter in ${chart.planets.Jupiter.sign}`
        : `supported by your 9th house of long travel (${h9.sign}) and 4th house of comfort (${h4.sign})`,
    },
  ];

  const plainSummary = `Cities and regions that suit you best: 1) ${primary.examples} (${primary.regionType} — ${recommendedEnvironments[0].chartReason}); 2) ${secondary.examples} (${secondary.regionType} — ${recommendedEnvironments[1].chartReason}). Abroad settlement indication: ${abroadSettlementSignal}.`;

  return {
    recommendedEnvironments,
    abroadSettlementSignal,
    plainSummary,
  };
}

// =========================================================================
// Strict Dosha Fear-Language Guard (100% gate)
// =========================================================================

const DOSHA_FEAR_TERMS_RE =
  /\b(?:cursed?|doomed?|disaster|catastroph\w*|ruin(?:ed|s|ing)?|fatal|destroy(?:ed|s|ing)?|unlucky\s+for\s+life|evil\s+(?:eye|spirit|effect|planet)|terrible\s+fate|bad\s+omen|will\s+suffer|suffer\s+greatly|never\s+marry|destroy\s+marriage|early\s+death|widow\w*|shraap|barbaad|barbadi|manhoos)\b|श्राप|बर्बाद|मनहूस|विनाश|अशुभ\s+प्रकोप/i;

export function findDoshaFearLanguage(text: string): string | null {
  const m = DOSHA_FEAR_TERMS_RE.exec(text);
  return m ? m[0] : null;
}

const SHOP_OR_COMMERCIAL_LINK_RE =
  /https?:\/\/|www\.|\b(?:buy\s+(?:from|now|online|here|at)|order\s+now|shop\s+(?:now|here)|promo\s+code|coupon|discount|carat\s+price|₹\s*\d|rs\.?\s*\d{3,}|amazon|flipkart|gemstone\s+store)\b/i;

export function findCommercialShopLink(text: string): string | null {
  const m = SHOP_OR_COMMERCIAL_LINK_RE.exec(text);
  return m ? m[0] : null;
}
