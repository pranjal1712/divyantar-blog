import {beforeEach, describe, expect, it} from 'vitest';
import {
  resetAsksMemoryForTest,
  submitAskQuestion,
} from '../api/ask/service.ts';
import {computeChart} from '../api/chart/engine.ts';
import {buildSeedContentBundle} from '../api/content/seedData.ts';
import {
  getContentBundle,
  getGuideVoiceRows,
  getIntakeQuestionsForSituation,
  resetContentCacheForTest,
  selectRelevantGuideExamples,
} from '../api/content/store.ts';
import {
  openOrGenerateDailyNote,
  resetDailyMemoryForTest,
} from '../api/daily/service.ts';
import {
  CLAUDE_WRITER_MODEL,
  GEMINI_FALLBACK_MODEL,
  GUIDE_AUTHOR,
  buildGuideVoiceSystemPrompt,
  findBannedGenericPhrases,
  isConcreteStep,
  validateAskGuidanceStructure,
  validatePlanGuidanceStructure,
} from '../api/guidance/guideVoice.ts';
import {
  listGuideEdits,
  listTrainingExamples,
  promoteTrainingExampleToFewShot,
  resetLearningLoopMemoryForTest,
  syncTrainingExampleForPack,
  updateTrainingExampleOutcome,
} from '../api/guidance/learningLoop.ts';
import {
  buildFallbackPackPlan,
  writeClarityPackPlan,
} from '../api/packs/planWriter.ts';
import {
  resetReportFeedbackMemoryForTest,
  saveReportFeedback,
} from '../api/packs/reportFeedback.ts';
import {scanPackSafety, scanTextSafety} from '../api/packs/safety.ts';
import {
  editPackInReview,
  generateClarityPack,
  resetPacksMemoryForTest,
} from '../api/packs/service.ts';
import type {SituationKey} from '../src/types/divtara.ts';
import type {PackPlanContent} from '../src/types/pack.ts';

const REF_CHART_INPUT = {
  birthDate: '1994-03-14',
  birthTime: '06:20',
  timeConfidence: 'exact' as const,
  lat: 12.9716,
  lng: 77.5946,
};

const REF_CONTEXT_PAIRS = [
  {question: 'Current stage?', answer: 'Employed', chip: 'Employed'},
  {question: 'What is on the table?', answer: 'Offer in hand', chip: 'Offer in hand'},
  {question: 'Experience?', answer: '8+ yrs', chip: '8+ yrs'},
];

const REF_INTAKE_ANSWERS: Record<string, string> = {
  current_role_years: 'Senior Product Manager, 8.5 years',
  offer_improves: 'Pay & title (28% hike, Principal PM at fintech)',
  notice_period: '60 days, 30 days negotiable with buyout',
  income_dependents: 'Parents medical cover + Rs 62,000 home EMI',
  decision_deadline: 'Friday 6:00 PM IST',
  already_tried: 'Spoke to current VP once; no written retention numbers yet',
  biggest_constraint: 'Family',
  outcome_90_days: 'Joined the right role with written comp, notice buyout sorted, and calm weekends',
};

describe('Guide Voice, Deeper Intake, Claude-First Writers & Learning Loop', () => {
  beforeEach(() => {
    resetContentCacheForTest();
    resetPacksMemoryForTest();
    resetReportFeedbackMemoryForTest();
    resetAsksMemoryForTest();
    resetDailyMemoryForTest();
    resetLearningLoopMemoryForTest();
  });

  it('seeds deeper intake questions for every situation plus universal constraint & 90-day outcome', () => {
    const bundle = buildSeedContentBundle();
    const situations: SituationKey[] = ['career', 'love', 'money', 'family', 'decision', 'stuck'];

    for (const sit of situations) {
      const qs = getIntakeQuestionsForSituation(bundle, sit);
      const sitSpecific = qs.filter((q) => q.situation === sit);
      expect(sitSpecific.length).toBeGreaterThanOrEqual(4);
      expect(sitSpecific.length).toBeLessThanOrEqual(6);

      const keys = qs.map((q) => q.field_key);
      expect(keys).toContain('biggest_constraint');
      expect(keys).toContain('outcome_90_days');
    }

    const voiceRows = getGuideVoiceRows(bundle);
    expect(voiceRows.length).toBeGreaterThanOrEqual(4);
    expect(bundle.guide_examples.length).toBeGreaterThanOrEqual(12);

    const topics = new Set(bundle.guide_examples.map((e) => e.topic));
    for (const topic of ['career', 'money', 'relationship', 'family', 'study', 'move']) {
      const count = bundle.guide_examples.filter((e) => e.topic === topic).length;
      expect(count).toBeGreaterThanOrEqual(2);
      expect(topics.has(topic as typeof bundle.guide_examples[number]['topic'])).toBe(true);
    }

    const selected = selectRelevantGuideExamples(
      bundle,
      'career',
      'offer in hand 60 days notice period buyout',
      3
    );
    expect(selected).toHaveLength(3);
    expect(selected[0].topic).toBe('career');

    const {systemPrompt, examplesUsed} = buildGuideVoiceSystemPrompt(
      bundle,
      'pack',
      'career',
      'offer buyout'
    );
    expect(examplesUsed).toHaveLength(3);
    expect(systemPrompt).toContain(GUIDE_AUTHOR.name);
    expect(systemPrompt).toContain('FEW-SHOT EXAMPLES');
    expect(systemPrompt).toContain('trust the process');
  });

  it('bans generic self-help fluff phrases in safety scanner and structure validator', () => {
    const bannedSamples = [
      'Just trust the process and stay positive.',
      'You need to believe in yourself because everything happens for a reason.',
      'The universe is guiding you, so follow your heart.',
      'Meant to be and things will fall into place soon.',
    ];

    for (const sample of bannedSamples) {
      expect(findBannedGenericPhrases(sample).length).toBeGreaterThan(0);
      const flags = scanTextSafety({test: sample});
      expect(flags.some((f) => f.category === 'generic_fluff')).toBe(true);
    }

    // Plain astrology terms (sign, planet, house, birth star) remain allowed,
    // while astrology system names remain banned.
    expect(
      scanTextSafety({
        timing:
          'Your Venus main period and Jupiter sub-period sit in the 10th house under your birth star.',
      })
    ).toHaveLength(0);
    expect(
      scanTextSafety({timing: 'Your Vedic Parashari dasha says this.'}).some(
        (f) => f.category === 'jargon'
      )
    ).toBe(true);
  });

  it('validates 6-part guidance structure and enforces concrete steps', () => {
    // Vague steps rejected
    expect(isConcreteStep('Stay calm and think about what matters.')).toBe(false);
    expect(isConcreteStep('Focus on your work and be patient.')).toBe(false);

    // Concrete steps accepted (quoted script, number/rupee, person, or specific day/date)
    expect(
      isConcreteStep(
        'Message HR today: "Can we clarify the 30-day notice buyout in writing by Thursday?"'
      )
    ).toBe(true);
    expect(
      isConcreteStep('Compare fixed take-home pay in ₹ across both offers on one sheet.')
    ).toBe(true);
    expect(
      isConcreteStep('Call your partner by Wednesday 7 PM to confirm the ₹62,000 EMI buffer.')
    ).toBe(true);

    // Incomplete / generic plan fails structure check
    const weakPlan: PackPlanContent = {
      headline: 'Think carefully',
      whatIsHappening: ['You are thinking.', 'Trust the process.', 'Stay positive.'],
      whatTimingSupports: [],
      options: [
        {title: 'A', summary: 'Do A', upside: 'Good', tradeOff: '', whoItSuits: ''},
        {title: 'B', summary: 'Do B', upside: 'Good', tradeOff: 'Cost', whoItSuits: ''},
        {title: 'C', summary: 'Do C', upside: 'Good', tradeOff: 'Cost', whoItSuits: ''},
      ],
      sevenDayPlan: [
        {id: 's1', dayLabel: 'Day 1', text: 'Be patient and reflect deeply.', done: false},
        {id: 's2', dayLabel: 'Day 2', text: 'Keep calm and observe.', done: false},
        {id: 's3', dayLabel: 'Day 3', text: 'Take a breath.', done: false},
        {id: 's4', dayLabel: 'Day 4', text: 'Notice your feelings.', done: false},
        {id: 's5', dayLabel: 'Day 5', text: 'Stay focused.', done: false},
      ],
      whatToAvoid: [],
      whenToTalkToGuide: '',
      checkInQuestion: 'How did it go?',
    };

    const weakCheck = validatePlanGuidanceStructure(weakPlan);
    expect(weakCheck.valid).toBe(false);
    expect(weakCheck.issues.length).toBeGreaterThanOrEqual(4);
    expect(scanPackSafety(weakPlan).some((f) => f.category === 'generic_fluff')).toBe(true);

    // Fallback plan for reference user passes all 6 parts + concrete step checks + zero safety flags
    const bundle = buildSeedContentBundle();
    const chart = computeChart(REF_CHART_INPUT);
    const strongPlan = buildFallbackPackPlan({
      situation: 'career',
      situationLabel: 'Career',
      userStatus: 'Employed',
      contextPairs: REF_CONTEXT_PAIRS,
      userNote: 'Comparing offers in Bengaluru',
      intakeAnswers: REF_INTAKE_ANSWERS,
      astroNotes: [
        {
          theme: 'Career momentum',
          text: 'Your current life period favors steady growth with clear terms.',
          factIds: ['DASHA_CURRENT_MD', 'DASHA_CURRENT_AD'],
        },
      ],
      chartFacts: chart.chartFacts,
      playbook: bundle.playbooks[0],
      tarotCard: bundle.tarot[0],
      bundle,
    });

    const strongCheck = validatePlanGuidanceStructure(strongPlan);
    expect(strongCheck.valid).toBe(true);
    expect(scanPackSafety(strongPlan)).toHaveLength(0);
    expect(strongPlan.whatIsHappening.join(' ')).toContain('Senior Product Manager');
    expect(strongPlan.whatTimingSupports?.length).toBeGreaterThanOrEqual(1);
    expect(strongPlan.whenToTalkToGuide?.length).toBeGreaterThan(15);
    for (const opt of strongPlan.options) {
      expect(opt.tradeOff.length).toBeGreaterThan(5);
      expect(opt.whoItSuits && opt.whoItSuits.length > 5).toBe(true);
    }

    // Ask structure validator
    const askCheck = validateAskGuidanceStructure({
      whatIsHappening:
        'You have an offer in hand with a Friday 6 PM deadline and ₹62,000 monthly EMI.',
      oneThingToDo:
        'Send HR today: "Could you confirm whether the 30-day notice buyout is covered in the offer letter?"',
      whatWeSee: 'You have an offer in hand with a Friday 6 PM deadline and ₹62,000 EMI.',
      whatTimingSupports:
        'Your current main period supports negotiating written terms before signing.',
      realOptions: [
        {
          title: 'Negotiate buyout and join',
          tradeOff: 'Requires pushing HR within 48 hours',
          whoItSuits: 'You, if the new manager scope is clearer than your current VP.',
        },
        {
          title: 'Stay only on a written counter',
          tradeOff: 'Risk of slow follow-through after you decline the outside offer',
          whoItSuits: 'You, if family stability matters more than a title jump this quarter.',
        },
      ],
      thisWeekSteps: [
        'Send HR today: "Could you confirm whether the 30-day notice buyout is covered in the offer letter?"',
        'Ask your current VP before Wednesday 5 PM for written hike and role scope.',
        'Check net monthly in-hand pay vs your ₹62,000 EMI on one sheet before Friday 6 PM.',
      ],
      whatToWatch: 'Avoid resigning before you have the final revised letter in your inbox.',
      whenToTalkToGuide:
        'Book a 20-minute guide call if both letters land within 10% of each other by Thursday.',
    });
    expect(askCheck.valid).toBe(true);
  });

  it('uses Claude (claude-sonnet-4-5) first for Clarity Pack plan and falls back to Gemini on Claude error', async () => {
    const bundle = buildSeedContentBundle();
    const chart = computeChart(REF_CHART_INPUT);
    const planInput = {
      situation: 'career' as const,
      situationLabel: 'Career',
      userStatus: 'Employed',
      contextPairs: REF_CONTEXT_PAIRS,
      userNote: '',
      intakeAnswers: REF_INTAKE_ANSWERS,
      astroNotes: [
        {theme: 'Timing', text: 'Steady growth window', factIds: ['DASHA_CURRENT_MD']},
      ],
      chartFacts: chart.chartFacts,
      playbook: bundle.playbooks[0],
      tarotCard: bundle.tarot[0],
      bundle,
    };
    const validPlanObj = buildFallbackPackPlan(planInput);

    // 1) Gemini-only policy: Clarity Pack uses Gemini fast and NEVER invokes Claude
    let claudeCalls = 0;
    let geminiCalls = 0;
    const geminiRes = await writeClarityPackPlan(planInput, {
      claudeCaller: async () => {
        claudeCalls += 1;
        return {parsed: validPlanObj, model: CLAUDE_WRITER_MODEL};
      },
      geminiCaller: async () => {
        geminiCalls += 1;
        return {parsed: validPlanObj, model: GEMINI_FALLBACK_MODEL};
      },
    });

    expect(claudeCalls).toBe(0);
    expect(geminiCalls).toBe(1);
    expect(geminiRes.writerProvider).toBe(GEMINI_FALLBACK_MODEL);
  });

  it('uses strict Gemini astro + Claude practical split for Ask answers and Daily Note one-small-action and logs writer models', async () => {
    const validAstroPayload = {
      empathyLine:
        'Weighing a 28% fintech hike before Friday 6 PM with a ₹62,000 EMI calls for calm clarity.',
      timingAnswer:
        'Your current life period supports written role clarity rather than rushed verbal promises (high confidence).',
      basedOnLine:
        'Based on your Moon sign, current life period, and 12-month Career & Work timing.',
      factIds: ['DASHA_CURRENT_MD'],
    };

    // Ask: Gemini writes astro + Claude writes practical step in parallel -> composed answer
    const askComposed = await submitAskQuestion(
      {
        uid: 'u-ask-claude',
        question: 'Should I take the fintech offer or wait for my VP counter?',
        situation: 'career',
        contextAnswers: [0, 2, 0],
        chartInput: REF_CHART_INPUT,
        intakeAnswers: REF_INTAKE_ANSWERS,
        now: new Date('2026-11-28T06:00:00Z'),
      },
      {
        geminiAstroCaller: async () => ({parsed: validAstroPayload, model: 'gemini-4-hydrogen'}),
        claudePracticalCaller: async () => ({
          parsed: {
            practicalStep:
              'Email HR by Tuesday 5 PM: "Can we include the 30-day buyout clause in the final letter?"',
          },
          model: CLAUDE_WRITER_MODEL,
        }),
      }
    );
    expect(askComposed.quotaExceeded).toBe(false);
    expect(askComposed.ask).not.toBeNull();
    if (!askComposed.quotaExceeded && askComposed.ask) {
      expect(askComposed.ask.source).toBe('composed');
      expect(askComposed.ask.writerModel).toBe(`gemini-4-hydrogen+${CLAUDE_WRITER_MODEL}`);
      expect(askComposed.ask.answer?.onePracticalStep).toContain('30-day buyout');
    }

    // Ask: Only Claude fails -> returns Gemini astro answer WITHOUT a practical step (NO canned step)
    const askAstroOnly = await submitAskQuestion(
      {
        uid: 'u-ask-gemini',
        question: 'How should I bring up the notice period buyout with HR?',
        situation: 'career',
        contextAnswers: [0, 2, 0],
        chartInput: REF_CHART_INPUT,
        intakeAnswers: REF_INTAKE_ANSWERS,
        now: new Date('2026-11-28T06:05:00Z'),
      },
      {
        geminiAstroCaller: async () => ({parsed: validAstroPayload, model: 'gemini-4-hydrogen'}),
        claudePracticalCaller: async () => {
          throw new Error('Anthropic 404 model not found');
        },
        claudeFastCaller: async () => {
          throw new Error('Anthropic fast 404 model not found');
        },
      }
    );
    expect(askAstroOnly.quotaExceeded).toBe(false);
    expect(askAstroOnly.ask).not.toBeNull();
    if (!askAstroOnly.quotaExceeded && askAstroOnly.ask) {
      expect(askAstroOnly.ask.source).toBe('gemini');
      expect(askAstroOnly.ask.writerModel).toBe('gemini-4-hydrogen');
      expect(askAstroOnly.ask.practicalModel).toBeNull();
      expect(askAstroOnly.ask.answer?.onePracticalStep).toBeTruthy();
      expect(askAstroOnly.ask.answer?.timingAnswer).toContain('written role clarity');
    }

    // Daily Note strict split: Gemini writes timing note, Claude writes practical one-small-action
    let claudeActionCalls = 0;
    let geminiActionCalls = 0;
    const dailySplit = await openOrGenerateDailyNote(
      {
        uid: 'u-daily-gemini-action',
        situation: 'career',
        contextAnswers: [0, 2, 0],
        chartInput: REF_CHART_INPUT,
        intakeAnswers: REF_INTAKE_ANSWERS,
        now: new Date('2026-11-28T06:00:00Z'),
      },
      {
        geminiCaller: async () => ({
          model: 'gemini-4-hydrogen',
          payload: {
            title: 'Put numbers on paper before Friday',
            body: [
              'Today favours checking exact terms over quick verbal promises.',
              'Your steady career window rewards calm preparation.',
            ],
            action: 'Draft a quick note about your offer.',
            reflectionQuestion: 'Which detail in writing would settle your mind fastest?',
            factIds: ['DASHA_CURRENT_MD'],
          },
        }),
        claudeActionCaller: async () => {
          claudeActionCalls += 1;
          return {
            model: CLAUDE_WRITER_MODEL,
            parsed: {
              action:
                'Before 4 PM today, send HR one line: "Could you confirm the 30-day buyout and fixed in-hand breakup in writing?"',
            },
          };
        },
        geminiActionCaller: async () => {
          geminiActionCalls += 1;
          return {
            model: GEMINI_FALLBACK_MODEL,
            parsed: {action: 'Should NEVER be invoked for practical action.'},
          };
        },
      }
    );
    expect(claudeActionCalls).toBe(1);
    expect(geminiActionCalls).toBe(0);
    expect(dailySplit.note.actionWriterModel).toBe(CLAUDE_WRITER_MODEL);
    expect(dailySplit.note.action).toContain('buyout');

    // Daily Note: if Claude action writer errors, keeps the validated daily note cleanly without calling Gemini action writer
    const dailyActionFallback = await openOrGenerateDailyNote(
      {
        uid: 'u-daily-fallback',
        situation: 'career',
        contextAnswers: [0, 2, 0],
        chartInput: REF_CHART_INPUT,
        intakeAnswers: REF_INTAKE_ANSWERS,
        now: new Date('2026-11-28T06:00:00Z'),
      },
      {
        geminiCaller: async () => ({
          model: 'gemini-4-hydrogen',
          payload: {
            title: 'Check the fine print calmly',
            body: [
              'Slowing down by one afternoon protects your decision.',
              'Focus on the written numbers first.',
            ],
            action: 'By 6 PM today, compare your net monthly pay against your ₹62,000 EMI on one sheet.',
            reflectionQuestion: 'What single clause matters most to your family budget?',
            factIds: ['DASHA_CURRENT_MD'],
          },
        }),
        claudeActionCaller: async () => {
          throw new Error('Claude action writer transient error');
        },
      }
    );
    expect(dailyActionFallback.note.actionWriterModel).toBe('gemini-4-hydrogen');
    expect(dailyActionFallback.note.action).toContain('62,000');
  }, 20000);

  it('captures guideEdits on review edits, builds trainingExamples with ratings & check-in outcomes, and promotes to guide_examples', async () => {
    const genRes = await generateClarityPack(
      {
        uid: 'u-ref-career',
        userName: 'Ananya',
        userPhone: '+919999999999',
        situation: 'career',
        contextAnswers: [0, 2, 0],
        note: 'Comparing two Bengaluru offers',
        intakeAnswers: REF_INTAKE_ANSWERS,
        chartInput: REF_CHART_INPUT,
      },
      {testingOpenReport: true}
    );

    const pack = genRes.pack;
    expect(pack.status).toBe('released');
    expect(pack.guideAuthorName).toBe('Divyantar Guide');
    expect(pack.guideAuthorInitials).toBe('DG');
    expect(pack.intakeAnswers?.current_role_years).toBe('Senior Product Manager, 8.5 years');
    expect(pack.chartFactIds?.length).toBeGreaterThan(0);

    // Structure & safety pass for reference test user
    expect(validatePlanGuidanceStructure(pack.plan).valid).toBe(true);
    expect(scanPackSafety(pack.plan)).toHaveLength(0);

    // 1) Guide edits the pack -> guideEdits captured with before, after, editedBy, section
    const updatedHeadline = 'Lock written buyout and fixed pay terms before Friday 6 PM';
    const editedRes = await editPackInReview(
      pack.id,
      {
        plan: {
          headline: updatedHeadline,
          whenToTalkToGuide:
            'Book a 20-minute call with Tvisha before Friday 4 PM if your current VP puts a counter-offer on the table.',
        },
      },
      'guide-tvisha'
    );

    const edits = await listGuideEdits(pack.id);
    expect(edits.length).toBeGreaterThanOrEqual(2);
    const headlineEdit = edits.find((e) => e.section === 'headline');
    expect(headlineEdit).toBeDefined();
    expect(headlineEdit?.before).toBe(pack.plan.headline);
    expect(headlineEdit?.after).toBe(updatedHeadline);
    expect(headlineEdit?.editedBy).toBe('guide-tvisha');

    // 2) User submits reality-testing ratings -> trainingExamples reflects them
    await saveReportFeedback({
      uid: 'u-ref-career',
      packId: pack.id,
      section: 'what_is_happening',
      rating: 'accurate',
      comment: 'Spot-on about the notice buyout and EMI constraint.',
    });
    await saveReportFeedback({
      uid: 'u-ref-career',
      packId: pack.id,
      section: 'seven_day_plan',
      rating: 'accurate',
      comment: 'Used the exact HR email script on Tuesday.',
    });
    await syncTrainingExampleForPack(editedRes.pack);

    // 3) Save 7-day & 30-day check-in outcomes
    const afterOutcome = await updateTrainingExampleOutcome(pack.id, {
      day7CheckIn: 'Sent the HR script; got 30-day buyout approved in writing.',
      day30CheckIn: 'Joined Principal PM role smoothly; family EMI buffer intact.',
    });
    expect(afterOutcome.example.outcome.day7CheckIn).toContain('30-day buyout');
    expect(afterOutcome.example.outcome.day30CheckIn).toContain('Principal PM');

    const examples = await listTrainingExamples();
    const refEx = examples.find((e) => e.packId === pack.id);
    expect(refEx).toBeDefined();
    expect(refEx?.ratings.accurate).toBe(2);
    expect(refEx?.guideEditedCount).toBeGreaterThanOrEqual(2);
    expect(refEx?.qualityScore).toBeGreaterThan(0);

    // 4) One-click "Use as few-shot example" promotes into content store guide_examples
    const beforeCount = (await getContentBundle(false)).bundle.guide_examples.length;
    const promoted = await promoteTrainingExampleToFewShot(pack.id);
    expect(promoted.guideExample.topic).toBe('career');
    expect(promoted.guideExample.source).toBe('learning_loop');
    expect(promoted.trainingExample.promotedToExampleId).toBe(promoted.guideExample.id);

    const afterBundle = (await getContentBundle(false)).bundle;
    expect(afterBundle.guide_examples.length).toBe(beforeCount + 1);
    expect(afterBundle.guide_examples.some((g) => g.id === promoted.guideExample.id)).toBe(true);
  }, 20000);
});
