import type {ChartResult, PlanetKey} from '../../src/types/chart.ts';
import type {
  AstroRule,
  AstroRuleArea,
  AstroRuleCondition,
  KundliAadharRuleCitation,
  RuleEvaluationMatch,
  RulesEvaluationResult,
  RulesEvaluationTimingWindow,
} from '../../src/types/astroRules.ts';
import {getActiveRulesForAreaCached} from './store.ts';

function toArray<T>(val: T | T[] | undefined): T[] {
  if (val === undefined) return [];
  return Array.isArray(val) ? val : [val];
}

function normalizeHouseNum(h: number): number {
  const n = ((h - 1) % 12 + 12) % 12;
  return n + 1;
}

/**
 * Pure-TS Vedic Drishti fallback if chart.parashari.aspectsOnHouse is not populated.
 */
function getPlanetsAspectingHouse(chart: ChartResult, targetHouse: number): PlanetKey[] {
  const precomputed = chart.parashari?.aspectsOnHouse?.[targetHouse];
  if (Array.isArray(precomputed)) {
    return precomputed;
  }
  const aspects: PlanetKey[] = [];
  for (const [planetKey, pos] of Object.entries(chart.planets) as [PlanetKey, ChartResult['planets'][PlanetKey]][]) {
    if (!pos) continue;
    const h = pos.house;
    const offsets =
      planetKey === 'Jupiter' || planetKey === 'Rahu' || planetKey === 'Ketu'
        ? [5, 7, 9]
        : planetKey === 'Saturn'
          ? [3, 7, 10]
          : planetKey === 'Mars'
            ? [4, 7, 8]
            : [7];
    for (const off of offsets) {
      if (normalizeHouseNum(h + off - 1) === targetHouse) {
        aspects.push(planetKey);
        break;
      }
    }
  }
  return aspects;
}

function getHousesOwnedByPlanet(chart: ChartResult, planet: PlanetKey): number[] {
  const owned: number[] = [];
  for (const h of chart.houses) {
    if (h.lord === planet) owned.push(h.house);
  }
  return owned;
}

export interface ConditionEvalOutput {
  matched: boolean;
  evidence: string[];
}

/**
 * Pure TypeScript structured rule condition evaluator (zero AI calls).
 */
export function evaluateCondition(
  condition: AstroRuleCondition,
  chart: ChartResult
): ConditionEvalOutput {
  if (!condition || typeof condition !== 'object') {
    return {matched: false, evidence: []};
  }

  const evidence: string[] = [];
  let checkedAtLeastOne = false;

  // Logical combinators
  if (Array.isArray(condition.allOf) && condition.allOf.length > 0) {
    checkedAtLeastOne = true;
    for (const sub of condition.allOf) {
      const res = evaluateCondition(sub, chart);
      if (!res.matched) return {matched: false, evidence: []};
      evidence.push(...res.evidence);
    }
  }

  if (Array.isArray(condition.anyOf) && condition.anyOf.length > 0) {
    checkedAtLeastOne = true;
    let anyHit = false;
    for (const sub of condition.anyOf) {
      const res = evaluateCondition(sub, chart);
      if (res.matched) {
        anyHit = true;
        evidence.push(...res.evidence);
        break;
      }
    }
    if (!anyHit) return {matched: false, evidence: []};
  }

  // Vedic planet placement / dignity / retrograde / KP planet signification
  const planets = toArray(condition.planet);
  if (planets.length > 0) {
    checkedAtLeastOne = true;
    let planetMatched = false;
    for (const p of planets) {
      const pos = chart.planets[p];
      if (!pos) continue;

      let ok = true;
      const parts: string[] = [p];

      if (typeof condition.house === 'number') {
        if (pos.house !== condition.house) ok = false;
        else parts.push(`H${pos.house}`);
      }
      if (Array.isArray(condition.houses) && condition.houses.length > 0) {
        if (!condition.houses.includes(pos.house)) ok = false;
        else parts.push(`H${pos.house}`);
      }
      if (condition.sign) {
        if (pos.sign !== condition.sign) ok = false;
        else parts.push(pos.sign);
      }
      if (Array.isArray(condition.signs) && condition.signs.length > 0) {
        if (!condition.signs.includes(pos.sign)) ok = false;
        else parts.push(pos.sign);
      }
      if (condition.dignity !== undefined) {
        const expectedDignities = toArray(condition.dignity);
        const actualDignity = chart.parashari?.dignities?.[p];
        if (!actualDignity || !expectedDignities.includes(actualDignity)) ok = false;
        else parts.push(actualDignity);
      }
      if (typeof condition.retrograde === 'boolean') {
        if (Boolean(pos.retrograde) !== condition.retrograde) ok = false;
        else parts.push(pos.retrograde ? 'retrograde' : 'direct');
      }
      if (Array.isArray(condition.kpPlanetSignifiesAny) && condition.kpPlanetSignifiesAny.length > 0) {
        const kpHouses = chart.kp?.planetSignifiesHouses?.[p] ?? [];
        const overlap = kpHouses.filter((h) => condition.kpPlanetSignifiesAny!.includes(h));
        if (overlap.length === 0) ok = false;
        else parts.push(`KP signifies H${overlap.join('/')}`);
      }
      if (condition.kpCusp === undefined && condition.kpStarLord !== undefined) {
        const kpPlanet = chart.kp?.planets?.[p];
        const expected = toArray(condition.kpStarLord);
        if (!kpPlanet || !expected.includes(kpPlanet.starLord)) ok = false;
        else parts.push(`KP star-lord ${kpPlanet.starLord}`);
      }
      if (condition.kpCusp === undefined && condition.kpSubLord !== undefined) {
        const kpPlanet = chart.kp?.planets?.[p];
        const expected = toArray(condition.kpSubLord);
        if (!kpPlanet || !expected.includes(kpPlanet.subLord)) ok = false;
        else parts.push(`KP sub-lord ${kpPlanet.subLord}`);
      }

      if (ok) {
        planetMatched = true;
        evidence.push(parts.join(' '));
        break;
      }
    }
    if (!planetMatched) return {matched: false, evidence: []};
  }

  // Vedic house lordship
  if (typeof condition.lordOf === 'number') {
    checkedAtLeastOne = true;
    const houseObj = chart.houses.find((h) => h.house === condition.lordOf);
    if (!houseObj) return {matched: false, evidence: []};
    const lordPos = chart.planets[houseObj.lord];
    if (!lordPos) return {matched: false, evidence: []};

    if (typeof condition.lordInHouse === 'number' && lordPos.house !== condition.lordInHouse) {
      return {matched: false, evidence: []};
    }
    if (
      Array.isArray(condition.lordInHouses) &&
      condition.lordInHouses.length > 0 &&
      !condition.lordInHouses.includes(lordPos.house)
    ) {
      return {matched: false, evidence: []};
    }
    if (condition.lordInSign && lordPos.sign !== condition.lordInSign) {
      return {matched: false, evidence: []};
    }
    evidence.push(`H${condition.lordOf} lord ${houseObj.lord} in H${lordPos.house} (${lordPos.sign})`);
  }

  // Nakshatra / Nakshatra lord (Moon by default, or specified planet)
  if (condition.nakshatra !== undefined || condition.nakshatraLord !== undefined) {
    checkedAtLeastOne = true;
    const targetPlanetKey = planets[0] ?? 'Moon';
    const pos = chart.planets[targetPlanetKey];
    if (!pos) return {matched: false, evidence: []};

    if (condition.nakshatra !== undefined) {
      const expectedNames = toArray(condition.nakshatra).map((s) => s.toLowerCase());
      if (!expectedNames.includes(pos.nakshatra.name.toLowerCase())) {
        return {matched: false, evidence: []};
      }
    }
    if (condition.nakshatraLord !== undefined) {
      const expectedLords = toArray(condition.nakshatraLord);
      if (!expectedLords.includes(pos.nakshatra.lord)) {
        return {matched: false, evidence: []};
      }
    }
    evidence.push(`${targetPlanetKey} in ${pos.nakshatra.name} (lord ${pos.nakshatra.lord})`);
  }

  // Vimshottari Dasha / Antardasha
  if (condition.dashaLord !== undefined) {
    checkedAtLeastOne = true;
    const expected = toArray(condition.dashaLord);
    const actual = chart.dasha?.currentMahadasha?.lord;
    if (!actual || !expected.includes(actual)) return {matched: false, evidence: []};
    evidence.push(`Mahadasha ${actual}`);
  }

  if (condition.antardashaLord !== undefined) {
    checkedAtLeastOne = true;
    const expected = toArray(condition.antardashaLord);
    const actual = chart.dasha?.currentAntardasha?.lord;
    if (!actual || !expected.includes(actual)) return {matched: false, evidence: []};
    evidence.push(`Antardasha ${actual}`);
  }

  if (Array.isArray(condition.dashaHousesOwned) && condition.dashaHousesOwned.length > 0) {
    checkedAtLeastOne = true;
    const md = chart.dasha?.currentMahadasha?.lord;
    const ad = chart.dasha?.currentAntardasha?.lord;
    const owned = new Set<number>();
    if (md) for (const h of getHousesOwnedByPlanet(chart, md)) owned.add(h);
    if (ad) for (const h of getHousesOwnedByPlanet(chart, ad)) owned.add(h);
    const overlap = condition.dashaHousesOwned.filter((h) => owned.has(h));
    if (overlap.length === 0) return {matched: false, evidence: []};
    evidence.push(`Dasha ${md}/${ad} owns H${overlap.join('/')}`);
  }

  // Vedic Gochar (Transits) & Sade Sati
  if (condition.transitPlanet !== undefined) {
    checkedAtLeastOne = true;
    const tInfo = chart.transits?.planets?.find((t) => t.planet === condition.transitPlanet);
    if (!tInfo) return {matched: false, evidence: []};
    if (typeof condition.transitHouse === 'number' && tInfo.currentNatalHouse !== condition.transitHouse) {
      return {matched: false, evidence: []};
    }
    if (
      Array.isArray(condition.transitHouses) &&
      condition.transitHouses.length > 0 &&
      !condition.transitHouses.includes(tInfo.currentNatalHouse)
    ) {
      return {matched: false, evidence: []};
    }
    if (condition.transitSign && tInfo.currentSign !== condition.transitSign) {
      return {matched: false, evidence: []};
    }
    evidence.push(
      `Transit ${condition.transitPlanet} in H${tInfo.currentNatalHouse} (${tInfo.currentSign})`
    );
  }

  if (typeof condition.sadeSatiActive === 'boolean') {
    checkedAtLeastOne = true;
    const active = Boolean(chart.transits?.sadeSati?.active);
    if (active !== condition.sadeSatiActive) return {matched: false, evidence: []};
    evidence.push(active ? 'Sade Sati active' : 'Sade Sati inactive');
  }

  // Vedic Drishti (Aspect)
  if (condition.aspectFrom !== undefined && typeof condition.aspectToHouse === 'number') {
    checkedAtLeastOne = true;
    const aspecting = getPlanetsAspectingHouse(chart, condition.aspectToHouse);
    const expected = toArray(condition.aspectFrom);
    const hits = expected.filter((p) => aspecting.includes(p));
    if (hits.length === 0) return {matched: false, evidence: []};
    evidence.push(`${hits.join('/')} Drishti on H${condition.aspectToHouse}`);
  }

  // Vedic Conjunction (two planets in same whole-sign house)
  if (Array.isArray(condition.conjunction) && condition.conjunction.length === 2) {
    checkedAtLeastOne = true;
    const [p1, p2] = condition.conjunction;
    const pos1 = chart.planets[p1];
    const pos2 = chart.planets[p2];
    if (!pos1 || !pos2 || pos1.house !== pos2.house) {
      return {matched: false, evidence: []};
    }
    evidence.push(`${p1}-${p2} conjunction in H${pos1.house}`);
  }

  // KP Cusp evaluations
  if (typeof condition.kpCusp === 'number') {
    checkedAtLeastOne = true;
    const kp = chart.kp;
    if (!kp) return {matched: false, evidence: []};
    const cusp = kp.cusps.find((c) => c.house === condition.kpCusp);
    if (!cusp) return {matched: false, evidence: []};

    if (condition.kpStarLord !== undefined) {
      const expected = toArray(condition.kpStarLord);
      if (!expected.includes(cusp.starLord)) return {matched: false, evidence: []};
      evidence.push(`KP Cusp ${cusp.house} star-lord ${cusp.starLord}`);
    }
    if (condition.kpSubLord !== undefined) {
      const expected = toArray(condition.kpSubLord);
      if (!expected.includes(cusp.subLord)) return {matched: false, evidence: []};
      evidence.push(`KP Cusp ${cusp.house} sub-lord ${cusp.subLord}`);
    }
    if (Array.isArray(condition.kpSubLordSignifiesAny) && condition.kpSubLordSignifiesAny.length > 0) {
      const sigHouses = kp.planetSignifiesHouses?.[cusp.subLord] ?? [];
      const overlap = sigHouses.filter((h) => condition.kpSubLordSignifiesAny!.includes(h));
      if (overlap.length === 0) return {matched: false, evidence: []};
      evidence.push(`KP Cusp ${cusp.house} sub-lord ${cusp.subLord} signifies H${overlap.join('/')}`);
    }
    if (Array.isArray(condition.kpSubLordSignifiesAll) && condition.kpSubLordSignifiesAll.length > 0) {
      const sigHouses = kp.planetSignifiesHouses?.[cusp.subLord] ?? [];
      const allPresent = condition.kpSubLordSignifiesAll.every((h) => sigHouses.includes(h));
      if (!allPresent) return {matched: false, evidence: []};
      evidence.push(
        `KP Cusp ${cusp.house} sub-lord ${cusp.subLord} signifies all H${condition.kpSubLordSignifiesAll.join('/')}`
      );
    }
  }

  // KP Dasha/Bhukti signification
  if (Array.isArray(condition.kpDashaSignifiesAny) && condition.kpDashaSignifiesAny.length > 0) {
    checkedAtLeastOne = true;
    const kp = chart.kp;
    if (!kp) return {matched: false, evidence: []};
    const md = kp.kpDasha?.currentMahadasha?.lord;
    const ad = kp.kpDasha?.currentAntardasha?.lord;
    const sigSet = new Set<number>();
    if (md) for (const h of kp.planetSignifiesHouses?.[md] ?? []) sigSet.add(h);
    if (ad) for (const h of kp.planetSignifiesHouses?.[ad] ?? []) sigSet.add(h);
    const overlap = condition.kpDashaSignifiesAny.filter((h) => sigSet.has(h));
    if (overlap.length === 0) return {matched: false, evidence: []};
    evidence.push(`KP Dasha ${md}/${ad} signifies H${overlap.join('/')}`);
  }

  // KP Significator density
  if (condition.kpSignificatorCountMin) {
    checkedAtLeastOne = true;
    const kp = chart.kp;
    if (!kp) return {matched: false, evidence: []};
    const uniquePlanets = new Set<PlanetKey>();
    for (const h of condition.kpSignificatorCountMin.houses) {
      const row = kp.houseSignificators.find((s) => s.house === h);
      if (row) {
        for (const pl of row.allSignificators) uniquePlanets.add(pl);
      }
    }
    if (uniquePlanets.size < condition.kpSignificatorCountMin.minCount) {
      return {matched: false, evidence: []};
    }
    evidence.push(
      `KP H${condition.kpSignificatorCountMin.houses.join('/')} has ${uniquePlanets.size} significators`
    );
  }

  // KP Ruling Planets
  if (condition.rulingPlanet !== undefined) {
    checkedAtLeastOne = true;
    const rp = chart.kp?.rulingPlanets?.rulingPlanets ?? [];
    if (rp.length === 0) return {matched: false, evidence: []};
    const expected = toArray(condition.rulingPlanet);
    const overlap = expected.filter((p) => rp.includes(p));
    if (overlap.length === 0) return {matched: false, evidence: []};
    evidence.push(`KP Ruling Planets include ${overlap.join('/')}`);
  }

  if (typeof condition.rulingPlanetsOverlapHouse === 'number') {
    checkedAtLeastOne = true;
    const kp = chart.kp;
    const rp = kp?.rulingPlanets?.rulingPlanets ?? [];
    if (!kp || rp.length === 0) return {matched: false, evidence: []};
    const row = kp.houseSignificators.find((s) => s.house === condition.rulingPlanetsOverlapHouse);
    if (!row) return {matched: false, evidence: []};
    const overlap = rp.filter((p) => row.allSignificators.includes(p));
    if (overlap.length === 0) return {matched: false, evidence: []};
    evidence.push(
      `KP Ruling Planets (${overlap.slice(0, 3).join('/')}) overlap H${condition.rulingPlanetsOverlapHouse}`
    );
  }

  if (!checkedAtLeastOne) {
    return {matched: false, evidence: []};
  }
  return {matched: true, evidence};
}

/**
 * Astrologer-edited rules strictly outrank auto/seeded rules with equal base weight.
 */
export function computeEffectiveRuleWeight(rule: AstroRule): number {
  const sourceMultiplier =
    rule.source === 'astrologer' ? 1.35 : rule.source === 'auto-tuned' ? 0.9 : 1.0;
  const conf = Math.max(0.2, Math.min(1, rule.confidence));
  return Math.round(rule.weight * conf * sourceMultiplier * 100) / 100;
}

function polaritySign(polarity: AstroRule['polarity']): number {
  if (polarity === 'positive') return 1;
  if (polarity === 'caution') return -1;
  return 0;
}

export const MIN_ACTIVE_RULES_FOR_HYBRID = 3;

/**
 * Evaluates all active Vedic & KP rules for a given life area on an already-computed ChartResult.
 * Pure TypeScript, zero AI calls.
 *
 * Uses pool-normalized hit rates per polarity so asymmetric rule catalog sizes
 * (e.g. more positive than caution rules in the seed catalog) do not bias every
 * chart toward "supportive".
 */
export function evaluateRulesForChart(
  chart: ChartResult,
  area: AstroRuleArea,
  options?: {
    rules?: AstroRule[];
    maxCitations?: number;
  }
): RulesEvaluationResult {
  const t0 = Date.now();
  const activeRules = (options?.rules ?? getActiveRulesForAreaCached(area)).filter(
    (r) => r.status === 'active' && r.area === area
  );

  const matchedRules: RuleEvaluationMatch[] = [];
  let positivePoolWeight = 0;
  let cautionPoolWeight = 0;
  let mixedPoolWeight = 0;
  let positiveHitWeight = 0;
  let cautionHitWeight = 0;
  let mixedHitWeight = 0;

  for (const rule of activeRules) {
    const effectiveWeight = computeEffectiveRuleWeight(rule);
    if (rule.polarity === 'positive') {
      positivePoolWeight += effectiveWeight;
    } else if (rule.polarity === 'caution') {
      cautionPoolWeight += effectiveWeight;
    } else {
      mixedPoolWeight += effectiveWeight;
    }

    const evalOut = evaluateCondition(rule.condition, chart);
    if (!evalOut.matched) continue;
    const signedScore = Math.round(effectiveWeight * polaritySign(rule.polarity) * 100) / 100;
    if (rule.polarity === 'positive') {
      positiveHitWeight += effectiveWeight;
    } else if (rule.polarity === 'caution') {
      cautionHitWeight += effectiveWeight;
    } else {
      mixedHitWeight += effectiveWeight;
    }
    matchedRules.push({
      rule,
      effectiveWeight,
      signedScore,
      matchedEvidence: evalOut.evidence.join('; '),
    });
  }

  // Sort: astrologer source priority via effectiveWeight desc, then base weight desc
  matchedRules.sort((a, b) => {
    if (a.rule.source === 'astrologer' && b.rule.source !== 'astrologer') return -1;
    if (b.rule.source === 'astrologer' && a.rule.source !== 'astrologer') return 1;
    if (b.effectiveWeight !== a.effectiveWeight) return b.effectiveWeight - a.effectiveWeight;
    return b.rule.weight - a.rule.weight;
  });

  const posRate = positivePoolWeight > 0 ? positiveHitWeight / positivePoolWeight : 0;
  const cautRate = cautionPoolWeight > 0 ? cautionHitWeight / cautionPoolWeight : 0;
  const mixRate = mixedPoolWeight > 0 ? mixedHitWeight / mixedPoolWeight : 0;
  const denom = posRate + cautRate + mixRate * 0.35;

  const score =
    denom > 0
      ? Math.max(-1, Math.min(1, Math.round(((posRate - cautRate) / denom) * 1000) / 1000))
      : 0;
  const direction: RulesEvaluationResult['direction'] =
    score >= 0.15 ? 'supportive' : score <= -0.15 ? 'caution' : 'mixed';

  // Pick a balanced top set (Vedic + KP) for "Kundli aadhar" citations
  const maxCitations = options?.maxCitations ?? 5;
  const topVedic = matchedRules.filter((m) => m.rule.system === 'vedic').slice(0, 3);
  const topKp = matchedRules.filter((m) => m.rule.system === 'kp').slice(0, 3);
  const blendedTop: RuleEvaluationMatch[] = [];
  for (let i = 0; i < Math.max(topVedic.length, topKp.length); i++) {
    if (topVedic[i]) blendedTop.push(topVedic[i]);
    if (topKp[i]) blendedTop.push(topKp[i]);
  }
  const topSelected = blendedTop.slice(0, maxCitations);

  const topKundliAadharRules: KundliAadharRuleCitation[] = topSelected.map((m) => ({
    id: m.rule.id,
    system: m.rule.system,
    classicalBasis: m.rule.classicalBasis,
    summary: m.rule.effect.hinglish,
    summaryEn: m.rule.effect.en,
    polarity: m.rule.polarity,
    timingHint: m.rule.timingHint,
  }));

  const timingWindows: RulesEvaluationTimingWindow[] = topSelected
    .filter((m) => m.rule.timingHint.trim().length > 0)
    .slice(0, 4)
    .map((m) => ({
      label: m.matchedEvidence || m.rule.classicalBasis,
      sourceRuleId: m.rule.id,
      system: m.rule.system,
      polarity: m.rule.polarity,
      timingHint: m.rule.timingHint,
    }));

  return {
    area,
    evaluatedAt: new Date().toISOString(),
    totalActiveEvaluated: activeRules.length,
    activeMatchCount: matchedRules.length,
    coverageOk: matchedRules.length >= MIN_ACTIVE_RULES_FOR_HYBRID,
    score,
    direction,
    matchedRules,
    matchedRuleIds: matchedRules.map((m) => m.rule.id),
    timingWindows,
    topKundliAadharRules,
    durationMs: Date.now() - t0,
  };
}
