import {beforeEach, describe, expect, it, vi} from 'vitest';
import {
  InternalAstroProvider,
  getAstroProvider,
  resolveConfiguredAyanamsa,
} from '../api/astro/provider.ts';
import {
  CANONICAL_PILLARS,
  TRUST_LINE,
  mapPillarToLegacySituation,
  mapSituationToPillar,
  pickDefaultPrimaryFocus,
  validatePillarRatings,
  validateUnsettledNote,
} from '../api/compass/pillars.ts';
import {
  evaluatePillarWindows,
  evaluateTodayWindow,
  selectSupportShelfCards,
} from '../api/compass/rulesEngine.ts';
import {getYourSeason, resetSeasonCacheForTest} from '../api/compass/seasonService.ts';
import {getContentBundle} from '../api/content/store.ts';
import {computeChart} from '../api/chart/engine.ts';
import {saveUserChartCache} from '../api/chart/cache.ts';
import {
  deletePersonalContextItem,
  editPersonalContextItem,
  exportAllUserDataJson,
  extractCitedUserData,
  getOrRebuildPersonalContext,
  listUserFocusChanges,
  recordFocusChange,
  redactPersonalContextForLlm,
  redactPiiText,
  resetCompassPersonalContextForTest,
  savePillarRating,
  saveWeeklyCheckIn,
  upsertUserOverlayMemory,
} from '../api/personalContext/service.ts';
import {
  generateClarityPack,
  listUserPacks,
  resetPacksMemoryForTest,
} from '../api/packs/service.ts';
import {
  getAskState,
  resetAsksMemoryForTest,
} from '../api/ask/service.ts';
import {validateProfileFields} from '../src/lib/validation.ts';
import type {ChartInput} from '../src/types/chart.ts';
import type {PackPlanContent} from '../src/types/pack.ts';

const SAMPLE_CHART_INPUT: ChartInput = {
  birthDate: '1993-08-14',
  birthTime: '09:30',
  timeConfidence: 'exact',
  lat: 12.9716,
  lng: 77.5946,
  asOfDate: '2026-06-15',
};

function makeStubPlan(headline: string): PackPlanContent {
  return {
    headline,
    whatIsHappening: [
      'You are balancing immediate work pressure with a larger decision.',
      'Separating fatigue from true misalignment brings faster calm.',
      'Concrete written facts give you leverage this season.',
    ],
    options: [
      {
        title: 'Prepare quietly',
        summary: 'Gather exact numbers and options before deciding.',
        upside: 'Keeps stability and calm intact.',
        tradeOff: 'Takes two deliberate weeks.',
      },
      {
        title: 'Have one direct talk',
        summary: 'Clarify expectations with the key person involved.',
        upside: 'Removes hidden assumptions quickly.',
        tradeOff: 'Requires clear boundaries.',
      },
      {
        title: 'Protect recovery first',
        summary: 'Stabilize sleep and routine before making big shifts.',
        upside: 'Improves judgment and reduces stress.',
        tradeOff: 'Pushes external moves by a fortnight.',
      },
    ],
    sevenDayPlan: [
      {id: 's1', dayLabel: 'Day 1', text: 'Write down your non-negotiables.', done: false},
      {id: 's2', dayLabel: 'Day 2', text: 'Verify the exact numbers on paper.', done: false},
      {id: 's3', dayLabel: 'Day 4', text: 'Schedule one focused conversation.', done: false},
      {id: 's4', dayLabel: 'Day 6', text: 'Protect an early wind-down night.', done: false},
      {id: 's5', dayLabel: 'Day 7', text: 'Review what felt lighter this week.', done: false},
    ],
    whatToAvoid: ['Avoid irreversible commitments on a low-energy evening.'],
    checkInQuestion: 'Which step brought the most practical calm this week?',
  };
}

describe('Divyantar Life Compass — Redesign Phase 1', () => {
  beforeEach(() => {
    resetCompassPersonalContextForTest();
    resetSeasonCacheForTest();
    resetPacksMemoryForTest();
    resetAsksMemoryForTest();
  });

  it('maps all legacy situations and aliases to the 5 canonical pillars and preselects the lowest-rated pillar', () => {
    expect(CANONICAL_PILLARS).toHaveLength(5);
    expect(mapSituationToPillar('career')).toBe('dharma');
    expect(mapSituationToPillar('study')).toBe('dharma');
    expect(mapSituationToPillar('move')).toBe('dharma');
    expect(mapSituationToPillar('decision')).toBe('dharma');
    expect(mapSituationToPillar('money')).toBe('artha');
    expect(mapSituationToPillar('love')).toBe('kama');
    expect(mapSituationToPillar('relationships')).toBe('kama');
    expect(mapSituationToPillar('marriage')).toBe('kama');
    expect(mapSituationToPillar('family')).toBe('kama');
    expect(mapSituationToPillar('stuck')).toBe('moksha');
    expect(mapSituationToPillar('feeling stuck')).toBe('moksha');
    expect(mapSituationToPillar('health')).toBe('swasthya');
    expect(mapSituationToPillar('health-general')).toBe('swasthya');

    expect(mapPillarToLegacySituation('dharma')).toBe('career');
    expect(mapPillarToLegacySituation('artha')).toBe('money');
    expect(mapPillarToLegacySituation('kama')).toBe('love');
    expect(mapPillarToLegacySituation('moksha')).toBe('stuck');
    expect(mapPillarToLegacySituation('swasthya')).toBe('stuck');

    expect(
      pickDefaultPrimaryFocus({dharma: 4, artha: 2, kama: 3, moksha: 5, swasthya: 4})
    ).toBe('artha');
    expect(
      pickDefaultPrimaryFocus({dharma: 4, artha: 4, kama: 4, moksha: 4, swasthya: 1})
    ).toBe('swasthya');
  });

  it('validates onboarding pillar ratings (1-5), unsettledNote (<=200 chars), and time-unknown confidence cleanly', () => {
    expect(validatePillarRatings({dharma: 1, artha: 5, kama: 3, moksha: 2, swasthya: 4}).valid).toBe(
      true
    );
    expect(validatePillarRatings({dharma: 0, artha: 5, kama: 3, moksha: 2, swasthya: 4}).valid).toBe(
      false
    );
    expect(validatePillarRatings({dharma: 6, artha: 5, kama: 3, moksha: 2, swasthya: 4}).valid).toBe(
      false
    );

    expect(validateUnsettledNote('Feeling stretched between work and rest.').valid).toBe(true);
    expect(validateUnsettledNote('x'.repeat(201)).valid).toBe(false);

    const unknownTimeResult = validateProfileFields({
      name: 'Kavya',
      birthDate: '1992-05-10',
      birthTime: null,
      timeConfidence: 'unknown',
      birthPlace: {
        city: 'Pune',
        state: 'Maharashtra',
        country: 'India',
        lat: 18.5204,
        lng: 73.8567,
        source: 'cities',
      },
      situation: 'career',
      primaryFocus: 'dharma',
      secondaryFocus: 'swasthya',
      pillarRatings: {dharma: 2, artha: 3, kama: 4, moksha: 3, swasthya: 2},
      unsettledNote: 'Unsure whether to change teams this quarter.',
      contextAnswers: [0, 1, 0],
      note: 'Looking for calmer pacing',
    });
    expect(unknownTimeResult.ok).toBe(true);
    if (unknownTimeResult.ok) {
      expect(unknownTimeResult.data.primaryFocus).toBe('dharma');
      expect(unknownTimeResult.data.secondaryFocus).toBe('swasthya');
      expect(unknownTimeResult.data.birthTime).toBeNull();
    }
  });

  it('preserves past focus plans when switching pillars, caches packs per pillar, logs focusChanges, and re-ranks Ask chips', async () => {
    const uid = 'compass_switcher_1';
    let writerCalls = 0;

    upsertUserOverlayMemory(uid, {
      name: 'Devika',
      birthDate: SAMPLE_CHART_INPUT.birthDate,
      primaryFocus: 'dharma',
      pillarRatings: {dharma: 2, artha: 3, kama: 4, moksha: 3, swasthya: 3},
      unsettledNote: 'Deciding between staying or switching jobs',
    });

    const opts = {
      testingOpenReport: true,
      astroNotesCaller: async () => ({
        model: 'mock',
        payload: {
          notes: [{theme: 'Timing', text: 'Steady window for calm planning.', factIds: ['MOON_SIGN']}],
        },
      }),
      planWriter: async (input: {situationLabel: string; pillar?: string}) => {
        writerCalls += 1;
        return {
          plan: makeStubPlan(`Grounded plan for ${input.pillar ?? input.situationLabel}`),
          writerProvider: 'claude-sonnet-4-5' as const,
          warning: null,
        };
      },
    };

    // 1. Generate Dharma pack
    const dharma1 = await generateClarityPack(
      {
        uid,
        userName: 'Devika',
        userPhone: '+919900112233',
        chartInput: SAMPLE_CHART_INPUT,
        situation: 'career',
        pillar: 'dharma',
        contextAnswers: [0, 1, 0],
        note: 'Role switch',
      },
      opts
    );
    expect(dharma1.pack.pillar).toBe('dharma');
    expect(dharma1.pack.status).toBe('released');
    expect(writerCalls).toBe(1);

    // 2. Switch primary focus to Artha and generate a new Artha pack
    const change = await recordFocusChange({
      uid,
      fromPillar: 'dharma',
      toPillar: 'artha',
      secondaryPillar: 'dharma',
      reason: 'Need to reorganize savings before job switch',
    });
    expect(change.record.fromPillar).toBe('dharma');
    expect(change.record.toPillar).toBe('artha');

    const artha1 = await generateClarityPack(
      {
        uid,
        userName: 'Devika',
        userPhone: '+919900112233',
        chartInput: SAMPLE_CHART_INPUT,
        situation: 'money',
        pillar: 'artha',
        contextAnswers: [0, 1, 0],
        note: 'Savings buffer',
      },
      opts
    );
    expect(artha1.pack.pillar).toBe('artha');
    expect(artha1.pack.id).not.toBe(dharma1.pack.id);
    expect(writerCalls).toBe(2);

    // 3. Switching back to Dharma with identical context reuses cached Dharma pack (no extra writer call)
    const dharmaCached = await generateClarityPack(
      {
        uid,
        userName: 'Devika',
        userPhone: '+919900112233',
        chartInput: SAMPLE_CHART_INPUT,
        situation: 'career',
        pillar: 'dharma',
        contextAnswers: [0, 1, 0],
        note: 'Role switch',
      },
      opts
    );
    expect(dharmaCached.pack.id).toBe(dharma1.pack.id);
    expect(writerCalls).toBe(2);

    // Both plans are preserved in user pack history
    const allUserPacks = await listUserPacks(uid);
    expect(allUserPacks.map((p) => p.pillar)).toEqual(expect.arrayContaining(['dharma', 'artha']));

    const changes = await listUserFocusChanges(uid);
    expect(changes).toHaveLength(1);
    expect(changes[0].toPillar).toBe('artha');

    // Ask chips immediately re-rank when pillar changes
    const dharmaState = await getAskState(uid, 'career', new Date(), {
      pillar: 'dharma',
      language: 'en',
      dob: '1993-08-14',
    });
    const kamaState = await getAskState(uid, 'love', new Date(), {
      pillar: 'kama',
      language: 'en',
      dob: '1993-08-14',
    });
    expect(dharmaState.suggestions.length).toBeGreaterThan(0);
    expect(kamaState.suggestions.length).toBeGreaterThan(0);
    expect(dharmaState.suggestions[0]).not.toBe(kamaState.suggestions[0]);
  });

  it('maintains personalContext with user edit/delete, redacts PII before LLM prompts, and emits citedUserData', async () => {
    const uid = 'compass_ctx_1';
    upsertUserOverlayMemory(uid, {
      name: 'Siddharth',
      phone: '+919876543210',
      primaryFocus: 'kama',
      secondaryFocus: 'swasthya',
      pillarRatings: {dharma: 4, artha: 3, kama: 2, moksha: 3, swasthya: 2},
      unsettledNote: 'Reach me at sid.mehta@example.com or +919876543210 about family talks.',
      intakeAnswers: {
        biggest_constraint: 'Time and family expectations',
        outcome_90_days: 'Calmer weekly communication with parents',
      },
    });

    await saveWeeklyCheckIn({
      uid,
      energy: 2,
      sleep: 2,
      stress: 4,
      mood: 3,
      pillarRatings: {dharma: 4, artha: 3, kama: 2, moksha: 3, swasthya: 2},
      note: 'Tired after long work week',
    });

    const ctx = await getOrRebuildPersonalContext(uid);
    expect(ctx.primaryFocus).toBe('kama');
    expect(ctx.items.length).toBeGreaterThanOrEqual(4);

    // PII redaction strips phone & email before LLM prompt injection
    expect(redactPiiText('Call +919876543210 or mail sid.mehta@example.com')).not.toContain(
      '9876543210'
    );
    expect(redactPiiText('Call +919876543210 or mail sid.mehta@example.com')).not.toContain(
      'sid.mehta@example.com'
    );
    const llmSafe = redactPersonalContextForLlm(ctx);
    const serializedSafe = JSON.stringify(llmSafe);
    expect(serializedSafe).not.toContain('9876543210');
    expect(serializedSafe).not.toContain('sid.mehta@example.com');
    expect(llmSafe.citedUserData.length).toBeGreaterThan(0);
    expect(extractCitedUserData(ctx).length).toBeGreaterThan(0);

    // User can edit and delete personalContext items
    const edited = await editPersonalContextItem(uid, 'unsettled_note', 'Focusing on calm family talks.');
    const editedItem = edited.items.find((i) => i.key === 'unsettled_note');
    expect(editedItem?.value).toBe('Focusing on calm family talks.');
    expect(editedItem?.userEdited).toBe(true);

    const afterDelete = await deletePersonalContextItem(uid, 'unsettled_note');
    expect(afterDelete.deletedKeys).toContain('unsettled_note');
    expect(afterDelete.items.find((i) => i.key === 'unsettled_note')).toBeUndefined();
  });

  it('uses InternalAstroProvider only (Lahiri default), makes zero external calls, and produces auditable 90-din ki Disha + subtle Support Shelf (<=1 card)', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    expect(resolveConfiguredAyanamsa()).toBe('Lahiri');
    const internal = getAstroProvider();
    expect(internal).toBeInstanceOf(InternalAstroProvider);
    expect(internal.ayanamsa).toBe('Lahiri');

    const natal = await internal.getNatalChart(SAMPLE_CHART_INPUT);
    expect(natal.provider).toBe('internal');
    expect(natal.ayanamsa).toBe('Lahiri');
    expect(Object.keys(natal.chart.chartFacts).length).toBeGreaterThan(5);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();

    // Deterministic rules engine trace + calm framing + subtle support shelf
    const uid = 'compass_season_1';
    const chart = computeChart(SAMPLE_CHART_INPUT);
    await saveUserChartCache(uid, chart);
    await savePillarRating({
      uid,
      ratings: {dharma: 3, artha: 2, kama: 4, moksha: 3, swasthya: 2},
      unsettledNote: 'Balancing expenses and sleep rhythm',
      primaryFocus: 'artha',
      secondaryFocus: 'swasthya',
      source: 'onboarding',
    });

    const ctx = await getOrRebuildPersonalContext(uid);
    const cacheState = await getContentBundle();
    const pillarWindows = evaluatePillarWindows({
      chart,
      personalContext: ctx,
      language: 'en',
      bundle: cacheState.bundle,
    });
    expect(pillarWindows).toHaveLength(5);
    for (const pw of pillarWindows) {
      expect(pw.ruleId).toMatch(/^RULE_/);
      expect(pw.reason.length).toBeGreaterThan(10);
      expect(pw.basisLine).toContain('Based on:');
      expect(['High', 'Medium', 'Low']).toContain(pw.confidence);
      expect(pw.deterministicFactors.length).toBeGreaterThanOrEqual(2);
      expect(pw.ifThenAction.length).toBeGreaterThan(10);
      // Zero fear framing
      expect(pw.headline.toLowerCase()).not.toContain('cursed');
      expect(pw.headline.toLowerCase()).not.toContain('doomed');
      expect(pw.guidance.toLowerCase()).not.toContain('disaster');
    }

    const todayWindow = evaluateTodayWindow({
      chart,
      personalContext: ctx,
      pillarWindows,
      dateIst: '2026-06-15',
      language: 'en',
    });
    expect(todayWindow.ruleId).toMatch(/^RULE_TODAY_/);
    expect(todayWindow.oneAction.length).toBeGreaterThan(5);
    expect(todayWindow.basisLine).toContain('Based on:');

    const shelf = selectSupportShelfCards({
      personalContext: ctx,
      pillarWindows,
      bundle: cacheState.bundle,
      language: 'en',
      count: 3,
    });
    // Phase 1c: at most 1 subtle "Helpful for this phase" card
    expect(shelf.length).toBeLessThanOrEqual(1);
    for (const card of shelf) {
      expect(card.whyShown.length).toBeGreaterThan(10);
      expect(card.url.startsWith('https://') || card.url.startsWith('/')).toBe(true);
    }

    // End-to-end Your Season response
    const season = await getYourSeason({
      uid,
      chartInput: SAMPLE_CHART_INPUT,
      birthPlaceLabel: 'Bengaluru, India',
      language: 'en',
      geminiCaller: async () => ({
        model: 'mock',
        parsed: {
          headline: 'A steady season to build clear financial footing',
          shortExplanation: 'Your current period supports deliberate planning and calmer pacing.',
          favours: ['Written budgets', 'Calm check-ins'],
          asksOfYou: ['Avoid rushed commitments on tired evenings'],
        },
      }),
    });
    expect(season.primaryFocus).toBe('artha');
    expect(season.pillarWindows).toHaveLength(5);
    expect(season.howCalculated.ayanamsa).toBe('Lahiri');
    expect(season.howCalculated.provider).toBe('internal');
    expect(season.howCalculated.trustLine).toBe(TRUST_LINE);
    expect(season.howCalculated.rulesTrace.length).toBeGreaterThanOrEqual(5);
    expect(season.citedUserData.length).toBeGreaterThan(0);

    // DPDP JSON export includes compass collections
    const exported = await exportAllUserDataJson(uid);
    expect(exported.uid).toBe(uid);
    expect(exported.personalContext).toBeTruthy();
    expect(Array.isArray(exported.pillarRatings)).toBe(true);
    expect((exported.pillarRatings as unknown[]).length).toBeGreaterThanOrEqual(1);
  });
});
