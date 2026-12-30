import {readFileSync} from 'fs';
import path from 'path';
import {beforeEach, describe, expect, it} from 'vitest';
import {
  SELF_TEST_CACHE_TTL_MS,
  ensureAiSelfTestLazy,
  isAiSelfTestFresh,
  resetAiSelfTestSnapshotForTest,
} from '../api/ai/selfTest.ts';
import {
  ASTRO_RULE_AREAS,
  ASTRO_RULE_SYSTEMS,
  type AstroRule,
} from '../src/types/astroRules.ts';
import {
  computeEffectiveRuleWeight,
  evaluateCondition,
  evaluateRulesForChart,
} from '../api/rules/evaluator.ts';
import {
  attributeAskFeedbackToRules,
  buildHybridRulesPromptBlock,
  buildWeeklyRandomSpotCheckSample,
  evaluateAreaGateThresholds,
  mapAskContextToRuleArea,
  resolveEffectiveRulesMode,
  runNightlyAreaEval,
} from '../api/rules/qualityGate.ts';
import {getInitialSeedRules} from '../api/rules/seedData.ts';
import {
  getAreaGateState,
  getAstroRuleById,
  getRuleVersionHistory,
  getRulesCacheVersion,
  listAstroRules,
  listExceptionQueueRules,
  recordShadowAskMetric,
  resetRulesMemoryForTest,
  saveAstroRule,
  setAreaGateMode,
} from '../api/rules/store.ts';
import {
  backtestRuleOnQaCharts,
  detectRuleDedupeAndConflicts,
  getQaBenchmarkCharts,
  runAdminRuleSeedingJob,
  validateAndClassifyRule,
  validateRuleSchema,
} from '../api/rules/validator.ts';

describe('Item 0 — Lazy cached AI self-test', () => {
  beforeEach(() => {
    resetAiSelfTestSnapshotForTest();
  });

  it('caches self-test results for 10 minutes and avoids redundant probes', async () => {
    let probeCalls = 0;
    const probe = async () => {
      probeCalls += 1;
      return {text: '{"ok":true}'};
    };

    expect(isAiSelfTestFresh()).toBe(false);
    const first = await ensureAiSelfTestLazy({probe});
    expect(first.allOk).toBe(true);
    const callsAfterFirst = probeCalls;
    expect(callsAfterFirst).toBeGreaterThanOrEqual(1);
    expect(isAiSelfTestFresh()).toBe(true);

    // Within 10-minute TTL: returns cached snapshot without re-probing
    const second = await ensureAiSelfTestLazy({probe, nowMs: Date.now() + 60_000});
    expect(second.ranAt).toBe(first.ranAt);
    expect(probeCalls).toBe(callsAfterFirst);

    // After 10-minute TTL: re-runs probe
    const third = await ensureAiSelfTestLazy({
      probe,
      nowMs: Date.now() + SELF_TEST_CACHE_TTL_MS + 5_000,
    });
    expect(probeCalls).toBeGreaterThan(callsAfterFirst);
    expect(third.allOk).toBe(true);

    // Force probe bypasses cache
    const callsBeforeForce = probeCalls;
    await ensureAiSelfTestLazy({probe, force: true});
    expect(probeCalls).toBeGreaterThan(callsBeforeForce);
  });

  it('does not invoke runAiStartupSelfTest at cold boot in server.ts', () => {
    const serverSrc = readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
    expect(serverSrc).not.toContain('runAiStartupSelfTest');
  });
});

describe('Item 1 & 2 — Seed pack (30 rules × 2 systems × 9 areas) & Auto-validation', () => {
  beforeEach(() => {
    resetRulesMemoryForTest();
  });

  it('seeds 30 Vedic + 30 KP schema-valid, non-conflicting rules per area (540 total)', () => {
    const seeds = getInitialSeedRules();
    expect(seeds.length).toBe(540);

    for (const system of ASTRO_RULE_SYSTEMS) {
      for (const area of ASTRO_RULE_AREAS) {
        const subset = seeds.filter((r) => r.system === system && r.area === area);
        expect(subset.length).toBe(30);
        for (const rule of subset) {
          const schema = validateRuleSchema(rule);
          expect(schema.valid, `${rule.id}: ${schema.errors.join(', ')}`).toBe(true);
          const dedupe = detectRuleDedupeAndConflicts(rule, subset);
          expect(dedupe.duplicateIds).toEqual([]);
          expect(dedupe.conflictIds).toEqual([]);
        }
      }
    }
  });

  it('rejects free-form text conditions and flags conflicts, dead/always-on rules, and second-model disagreement as needs_review', async () => {
    const existing = await listAstroRules({system: 'vedic', area: 'career'});
    const qaCharts = getQaBenchmarkCharts();

    // (a) Free-form text condition fails schema -> needs_review
    const proseRule = {
      ...existing[0],
      id: 'vedic_career_bad_prose',
      condition: {description: 'If Saturn looks strong in career'} as unknown as AstroRule['condition'],
    };
    const proseOutcome = await validateAndClassifyRule(proseRule, existing, {qaCharts});
    expect(proseOutcome.schemaValid).toBe(false);
    expect(proseOutcome.rule.status).toBe('needs_review');

    // (b) Opposite-polarity conflict -> needs_review with conflictWithIds
    const conflictRule: AstroRule = {
      ...existing[0],
      id: 'vedic_career_conflict_test',
      polarity: existing[0].polarity === 'positive' ? 'caution' : 'positive',
    };
    const conflictOutcome = await validateAndClassifyRule(conflictRule, existing, {qaCharts});
    expect(conflictOutcome.dedupe.conflictIds).toContain(existing[0].id);
    expect(conflictOutcome.rule.status).toBe('needs_review');

    // (c) Always-firing condition (>85% of qa_ charts) fails back-test -> needs_review
    const alwaysOnRule: AstroRule = {
      ...existing[0],
      id: 'vedic_career_always_on',
      condition: {planet: 'Sun', houses: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]},
    };
    const btAlways = backtestRuleOnQaCharts(alwaysOnRule.condition, qaCharts);
    expect(btAlways.sensible).toBe(false);
    const alwaysOutcome = await validateAndClassifyRule(alwaysOnRule, existing, {qaCharts});
    expect(alwaysOutcome.rule.status).toBe('needs_review');

    // (d) Second fast Gemini disagrees -> needs_review
    const novelRule: AstroRule = {
      ...existing[0],
      id: 'vedic_career_novel_disagree',
      condition: {planet: 'Sun', houses: [1, 5, 9, 10], dignity: ['exalted', 'moolatrikona', 'own_sign', 'friendly']},
    };
    const disagreeOutcome = await validateAndClassifyRule(novelRule, existing, {
      qaCharts,
      verifyHook: async () => ({
        agreed: false,
        confidence: 0.3,
        reason: 'Not standard for this area',
        modelUsed: 'test-fast',
      }),
    });
    expect(disagreeOutcome.rule.status).toBe('needs_review');

    // (e) Passes all 4 stages -> active with confidence
    const passOutcome = await validateAndClassifyRule(novelRule, existing, {
      qaCharts,
      verifyHook: async () => ({
        agreed: true,
        confidence: 0.92,
        reason: 'Standard BPHS placement',
        modelUsed: 'test-fast',
      }),
    });
    expect(passOutcome.rule.status).toBe('active');
    expect(passOutcome.rule.confidence).toBeGreaterThanOrEqual(0.8);
  });

  it('runs background admin seeding job and persists active + needs_review rules', async () => {
    const summary = await runAdminRuleSeedingJob({
      system: 'kp',
      area: 'money',
      count: 2,
      triggeredBy: 'qa_admin',
      generatorHook: async () => [
        {
          id: 'kp_money_gen_valid_1',
          system: 'kp',
          area: 'money',
          condition: {kpCusp: 2, kpSubLord: ['Jupiter', 'Venus', 'Moon']},
          effect: {
            hinglish: 'KP 2nd cusp sub-lord Guru/Shukra/Chandra hai — cashflow aur savings mazboot hote hain.',
            en: 'KP 2nd cusp sub-lord Jupiter, Venus, or Moon strengthens steady cashflow and savings.',
          },
          polarity: 'positive',
          weight: 4,
          timingHint: 'Delivers during 2/6/11 KP Bhukti.',
          classicalBasis: 'KP Reader IV (Wealth Promise)',
          source: 'gemini-seed',
          confidence: 0.88,
          status: 'candidate',
          version: 1,
          updatedBy: 'qa_admin',
          updatedAt: new Date().toISOString(),
        },
        {
          id: 'kp_money_gen_invalid_2',
          system: 'kp',
          area: 'money',
          condition: {freeText: 'wealth looks good'} as unknown as AstroRule['condition'],
          effect: {
            hinglish: 'Free text rule test.',
            en: 'Free text rule test.',
          },
          polarity: 'positive',
          weight: 3,
          timingHint: 'Anytime',
          classicalBasis: 'None',
          source: 'gemini-seed',
          confidence: 0.8,
          status: 'candidate',
          version: 1,
          updatedBy: 'qa_admin',
          updatedAt: new Date().toISOString(),
        },
      ],
      verifyHook: async () => ({
        agreed: true,
        confidence: 0.9,
        reason: 'Valid KP wealth combination',
        modelUsed: 'test-fast',
      }),
    });

    expect(summary.generated).toBe(2);
    expect(summary.activated).toBe(1);
    expect(summary.needsReview).toBe(1);
    const savedActive = await getAstroRuleById('kp_money_gen_valid_1');
    const savedReview = await getAstroRuleById('kp_money_gen_invalid_2');
    expect(savedActive?.status).toBe('active');
    expect(savedReview?.status).toBe('needs_review');
  });
});

describe('Item 3 — Pure-TS Vedic & KP Evaluator, Astrologer Priority & Cache Invalidation', () => {
  beforeEach(() => {
    resetRulesMemoryForTest();
  });

  it('evaluates both Vedic and KP rules cleanly across qa_ charts with >=3 active coverage', () => {
    const qaCharts = getQaBenchmarkCharts();
    const chart = qaCharts[0].chart;

    // Direct Vedic predicates
    const moonPos = chart.planets.Moon;
    expect(evaluateCondition({planet: 'Moon', house: moonPos.house, sign: moonPos.sign}, chart).matched).toBe(true);
    expect(evaluateCondition({nakshatraLord: moonPos.nakshatra.lord}, chart).matched).toBe(true);
    expect(evaluateCondition({dashaLord: chart.dasha.currentMahadasha.lord}, chart).matched).toBe(true);

    // Direct KP predicates
    const cusp7 = chart.kp!.cusps.find((c) => c.house === 7)!;
    expect(
      evaluateCondition({kpCusp: 7, kpSubLord: cusp7.subLord, kpStarLord: cusp7.starLord}, chart).matched
    ).toBe(true);

    // Full area evaluation across all 9 areas
    for (const area of ASTRO_RULE_AREAS) {
      const res = evaluateRulesForChart(chart, area);
      expect(res.totalActiveEvaluated).toBe(60); // 30 vedic + 30 kp
      expect(res.activeMatchCount).toBeGreaterThanOrEqual(3);
      expect(res.coverageOk).toBe(true);
      expect(res.matchedRules.some((m) => m.rule.system === 'vedic')).toBe(true);
      expect(res.matchedRules.some((m) => m.rule.system === 'kp')).toBe(true);
      expect(res.topKundliAadharRules.length).toBeGreaterThan(0);
    }
  });

  it('ranks astrologer-edited rules above auto rules and invalidates cache immediately on edit', async () => {
    const chart = getQaBenchmarkCharts()[0].chart;
    const moonHouse = chart.planets.Moon.house;

    const autoRule: AstroRule = {
      id: 'vedic_career_auto_rank',
      system: 'vedic',
      area: 'career',
      condition: {planet: 'Moon', house: moonHouse},
      effect: {hinglish: 'Auto rule effect text here.', en: 'Auto rule effect text here.'},
      polarity: 'positive',
      weight: 4,
      timingHint: 'During Moon Antardasha.',
      classicalBasis: 'BPHS Auto',
      source: 'gemini-seed',
      confidence: 0.9,
      status: 'active',
      version: 1,
      updatedBy: 'seed',
      updatedAt: new Date().toISOString(),
    };
    const astroRule: AstroRule = {
      ...autoRule,
      id: 'vedic_career_astro_rank',
      source: 'astrologer',
    };

    expect(computeEffectiveRuleWeight(astroRule)).toBeGreaterThan(
      computeEffectiveRuleWeight(autoRule)
    );

    const v0 = getRulesCacheVersion();
    await saveAstroRule(autoRule, {changedBy: 'seed'});
    await saveAstroRule(astroRule, {changedBy: 'senior_astrologer'});
    expect(getRulesCacheVersion()).toBeGreaterThan(v0);

    const evalRes = evaluateRulesForChart(chart, 'career');
    expect(evalRes.matchedRules[0].rule.id).toBe('vedic_career_astro_rank');

    // Turning rule off invalidates cache immediately
    await saveAstroRule({...astroRule, status: 'off'}, {changedBy: 'senior_astrologer'});
    const evalAfterOff = evaluateRulesForChart(chart, 'career');
    expect(evalAfterOff.matchedRuleIds).not.toContain('vedic_career_astro_rank');

    const history = await getRuleVersionHistory('vedic_career_astro_rank');
    expect(history.length).toBeGreaterThanOrEqual(2);
  });
});

describe('Item 4 & 5 — Quality Gate (shadow default, >=3 floor, nightly auto-switch/revert) & Self-Tuning', () => {
  beforeEach(() => {
    resetRulesMemoryForTest();
  });

  it('defaults every area to shadow and enforces <3 active rules safety floor even in hybrid mode', async () => {
    const gate = await getAreaGateState('career');
    expect(gate.mode).toBe('shadow');

    const chart = getQaBenchmarkCharts()[0].chart;
    const thinEval = evaluateRulesForChart(chart, 'career', {rules: []});
    expect(thinEval.activeMatchCount).toBe(0);
    expect(thinEval.coverageOk).toBe(false);

    // Even if area is manually switched to hybrid, <3 matched rules MUST fall back to shadow
    const hybridGate = await setAreaGateMode({
      area: 'career',
      mode: 'hybrid',
      manualOverride: false,
      updatedBy: 'qa_admin',
    });
    expect(resolveEffectiveRulesMode({gateState: hybridGate, evaluation: thinEval})).toBe('shadow');

    // With >=3 matched rules and hybrid gate, hybrid activates and builds prompt block
    const fullEval = evaluateRulesForChart(chart, 'career');
    expect(resolveEffectiveRulesMode({gateState: hybridGate, evaluation: fullEval})).toBe('hybrid');
    const promptBlock = buildHybridRulesPromptBlock(fullEval, 'hinglish');
    expect(promptBlock).toContain('VERIFIED ASTRO RULES ENGINE SIGNALS');
  });

  it('auto-promotes to hybrid at >=80% coverage & >=70% win+tie, and auto-reverts if quality drops', async () => {
    expect(evaluateAreaGateThresholds({coverageRate: 0.8, hybridWinOrTieRate: 0.7})).toBe('hybrid');
    expect(evaluateAreaGateThresholds({coverageRate: 0.79, hybridWinOrTieRate: 0.9})).toBe('shadow');
    expect(evaluateAreaGateThresholds({coverageRate: 1.0, hybridWinOrTieRate: 0.69})).toBe('shadow');

    // Good nightly eval -> auto-switch marriage to hybrid
    const passRun = await runNightlyAreaEval({
      area: 'marriage',
      generatePairHook: async () => ({baselineAnswer: 'base', hybridAnswer: 'hybrid better'}),
      judgeHook: async () => ({
        winner: 'hybrid',
        rationale: 'More grounded',
        scores: {accuracyToChart: 5, depth: 5, clarity: 4, consistency: 5},
      }),
    });
    expect(passRun.report.coverageRate).toBeGreaterThanOrEqual(0.8);
    expect(passRun.report.hybridWinOrTieRate).toBe(1);
    expect(passRun.gateState.mode).toBe('hybrid');

    // Subsequent degraded eval -> auto-revert marriage to shadow
    const failRun = await runNightlyAreaEval({
      area: 'marriage',
      generatePairHook: async () => ({baselineAnswer: 'base better', hybridAnswer: 'hybrid weak'}),
      judgeHook: async () => ({
        winner: 'baseline',
        rationale: 'Baseline clearer',
        scores: {accuracyToChart: 3, depth: 3, clarity: 3, consistency: 3},
      }),
    });
    expect(failRun.report.hybridWinOrTieRate).toBe(0);
    expect(failRun.gateState.mode).toBe('shadow');
  });

  it('self-tunes consistently low-rated rules (lowers weight, flags needs_review, never deletes, sorts Exception Queue by affected users)', async () => {
    const careerRules = await listAstroRules({area: 'career', system: 'vedic'});
    const targetRuleA = careerRules[0];
    const targetRuleB = careerRules[1];
    const initialWeightA = targetRuleA.weight;

    // Simulate more users affected by rule B than rule A
    for (let i = 0; i < 10; i++) {
      await recordShadowAskMetric({
        area: 'career',
        matchedCount: 4,
        coverageOk: true,
        matchedRuleIds: [targetRuleB.id],
      });
    }
    await recordShadowAskMetric({
      area: 'career',
      matchedCount: 4,
      coverageOk: true,
      matchedRuleIds: [targetRuleA.id],
    });

    // 5 consecutive negative ratings on both rules
    for (let i = 0; i < 5; i++) {
      await attributeAskFeedbackToRules({
        matchedRuleIds: [targetRuleA.id, targetRuleB.id],
        rating: 'not_really',
        confusedFollowUp: i === 4,
      });
    }

    const updatedA = await getAstroRuleById(targetRuleA.id);
    const updatedB = await getAstroRuleById(targetRuleB.id);
    expect(updatedA).not.toBeNull(); // never silently deleted
    expect(updatedA!.weight).toBeLessThan(initialWeightA);
    expect(updatedA!.source).toBe('auto-tuned');
    expect(updatedA!.status).toBe('needs_review');
    expect(updatedB!.status).toBe('needs_review');

    // Exception Queue sorts by affectedUsersCount desc (B has 10 > A has 1)
    const queue = await listExceptionQueueRules();
    const idxA = queue.findIndex((r) => r.id === targetRuleA.id);
    const idxB = queue.findIndex((r) => r.id === targetRuleB.id);
    expect(idxB).toBeGreaterThanOrEqual(0);
    expect(idxA).toBeGreaterThan(idxB);
  });

  it('maps ask topics/questions cleanly and samples up to 10 random recent answers for weekly spot check', () => {
    expect(mapAskContextToRuleArea({question: 'Meri shaadi kab hogi?'})).toBe('marriage');
    expect(mapAskContextToRuleArea({question: 'Should I buy a flat this year?'})).toBe('property');
    expect(mapAskContextToRuleArea({question: 'Abroad visa relocation timing'})).toBe('travel');
    expect(mapAskContextToRuleArea({question: 'UPSC exam preparation focus'})).toBe('education');

    const fakeAsks = Array.from({length: 15}, (_, i) => ({
      id: `qa_ask_${i}`,
      uid: 'qa_user_1',
      dateIst: '2026-06-15',
      question: `QA question ${i}`,
      normalizedQuestion: `qa question ${i}`,
      topic: 'career' as const,
      offTopic: false,
      offTopicReason: null,
      countedAgainstQuota: true,
      redirectMessage: null,
      answer: {whatIsHappening: 'Sample answer', oneThingToDo: 'Step', whatToWatch: 'Watch'},
      factIds: [],
      source: 'gemini' as const,
      rulesArea: 'career' as const,
      rulesModeUsed: 'shadow' as const,
      matchedRuleIds: ['vedic_career_v01_primary_lord_kendra_trikona'],
      createdAt: new Date().toISOString(),
    }));
    const sample = buildWeeklyRandomSpotCheckSample(fakeAsks, 10);
    expect(sample.length).toBe(10);
  });
});
