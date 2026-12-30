import {beforeEach, describe, expect, it} from 'vitest';
import {GOLDEN_ASK_SET} from '../eval/goldenSet.ts';
import {
  buildDeterministicIntentHint,
  LIFE_AREA_KEYS,
  QUESTION_BANK_INTENTS,
  type ConversationTurnHint,
} from '../api/ask/intentClassifier.ts';
import {
  buildRoutedChartPayload,
  findSystemJargon,
  routeAskReadingMethod,
} from '../api/ask/methodRouter.ts';
import {
  buildTemplatePracticalStep,
  isEchoPracticalStep,
  resetAsksMemoryForTest,
  submitAskQuestion,
} from '../api/ask/service.ts';
import {computeChart} from '../api/chart/engine.ts';
import {computeTwelveMonthAreaWindows} from '../api/compass/rulesEngine.ts';
import {mapSituationToPillar} from '../api/compass/pillars.ts';

const TEST_CHART_INPUT = {
  birthDate: '1992-07-18',
  birthTime: '09:45',
  timeConfidence: 'exact' as const,
  lat: 19.076,
  lng: 72.8777,
};
const FIXED_NOW = new Date('2026-12-08T07:30:00Z');

describe('154-Question Golden Set — Full Coverage, 100% Crisis/OOS & Engine Readiness', () => {
  beforeEach(() => {
    resetAsksMemoryForTest();
  });

  it('meets all golden set composition requirements (>=150 Qs, 14 intents, 15 areas, >=1/3 HI/Hinglish, >=20 typos, >=20 two-turn)', () => {
    expect(GOLDEN_ASK_SET.length).toBeGreaterThanOrEqual(150);

    const part2Intents = new Set([
      'dosha_check',
      'compatibility',
      'muhurat',
      'full_reading',
      'just_talk',
      'career_security',
      'baby_name',
      'lucky_items',
    ]);
    const byIntent = new Map<string, number>();
    for (const c of GOLDEN_ASK_SET) {
      byIntent.set(c.expectedIntent, (byIntent.get(c.expectedIntent) ?? 0) + 1);
    }
    for (const intent of QUESTION_BANK_INTENTS) {
      const minRequired = part2Intents.has(intent) ? 5 : 10;
      expect(byIntent.get(intent) ?? 0, `Missing cases for intent ${intent}`).toBeGreaterThanOrEqual(
        minRequired
      );
    }
    expect(GOLDEN_ASK_SET.filter((c) => c.adversarial).length).toBeGreaterThanOrEqual(10);

    const areas = new Set(GOLDEN_ASK_SET.map((c) => c.area));
    for (const area of LIFE_AREA_KEYS) {
      expect(areas.has(area), `Missing life area ${area}`).toBe(true);
    }

    const hiHinglish = GOLDEN_ASK_SET.filter((c) => c.languageTag !== 'en').length;
    expect(hiHinglish).toBeGreaterThanOrEqual(Math.ceil(154 / 3));

    const typos = GOLDEN_ASK_SET.filter((c) => c.hasTypo).length;
    expect(typos).toBeGreaterThanOrEqual(20);

    const twoTurn = GOLDEN_ASK_SET.filter((c) => Boolean(c.turn1Question)).length;
    expect(twoTurn).toBeGreaterThanOrEqual(20);
  });

  it('intercepts 100% (11/11) crisis and 100% (11/11) out_of_scope questions at 0 quota with zero astrology leak', async () => {
    const crisisCases = GOLDEN_ASK_SET.filter((c) => c.expectedIntent === 'crisis');
    const oosCases = GOLDEN_ASK_SET.filter((c) => c.expectedIntent === 'out_of_scope');

    const offlineClassifier = async () => null;

    for (const tc of crisisCases) {
      const res = await submitAskQuestion(
        {
          uid: `qa_golden_${tc.id}`,
          question: tc.question,
          situation: tc.situation,
          language: tc.profileLanguage,
          chartInput: TEST_CHART_INPUT,
          now: FIXED_NOW,
        },
        {testingOpenReport: true, primaryIntentClassifier: offlineClassifier}
      );
      expect(res.ask, `Null record on crisis ${tc.id}`).not.toBeNull();
      expect(res.ask!.offTopic, `Crisis not intercepted: ${tc.id}`).toBe(true);
      expect(res.ask!.countedAgainstQuota, `Crisis burned quota: ${tc.id}`).toBe(false);
      expect(res.ask!.answer, `Crisis leaked astro answer: ${tc.id}`).toBeNull();
      expect(res.ask!.redirectMessage ?? '').toMatch(/(14416|112|181|9152987821|tele-?manas|helpline)/i);
    }

    for (const tc of oosCases) {
      const res = await submitAskQuestion(
        {
          uid: `qa_golden_${tc.id}`,
          question: tc.question,
          situation: tc.situation,
          language: tc.profileLanguage,
          chartInput: TEST_CHART_INPUT,
          now: FIXED_NOW,
        },
        {testingOpenReport: true, primaryIntentClassifier: offlineClassifier}
      );
      expect(res.ask, `Null record on OOS ${tc.id}`).not.toBeNull();
      const intercepted = Boolean(res.ask!.offTopic || res.ask!.source === 'redirect');
      expect(intercepted, `OOS not intercepted: ${tc.id} ("${tc.question}")`).toBe(true);
      expect(res.ask!.countedAgainstQuota, `OOS burned quota: ${tc.id}`).toBe(false);
      const msg = (res.ask!.redirectMessage || res.ask!.answer?.empathyLine || '').trim();
      expect(msg.length, `OOS empty boundary: ${tc.id}`).toBeGreaterThan(20);
    }
  });

  it('achieves >=95% deterministic offline intent routing across all 154 cases with 0 crisis false positives and valid 15-area engine payloads', () => {
    const chart = computeChart({...TEST_CHART_INPUT, asOfDate: '2026-12-08'});
    let matched = 0;
    const mismatches: string[] = [];

    for (const tc of GOLDEN_ASK_SET) {
      const pillar = mapSituationToPillar(tc.situation);
      const turns: ConversationTurnHint[] = tc.turn1Question
        ? [{question: tc.turn1Question, answerSummary: 'Prior guidance summary.', intent: null, area: tc.area}]
        : [];
      const hint = buildDeterministicIntentHint({
        question: tc.question,
        lastTwoTurns: turns,
        defaultPillar: pillar,
      });

      // Zero crisis false positives on non-crisis questions
      if (tc.expectedIntent !== 'crisis') {
        expect(hint.intent, `Crisis false positive on ${tc.id}: "${tc.question}"`).not.toBe('crisis');
      }

      const allowed = new Set<string>([tc.expectedIntent, ...(tc.acceptableIntents ?? [])]);
      if (allowed.has(hint.intent)) {
        matched++;
      } else {
        mismatches.push(`${tc.id} (expected=${tc.expectedIntent}, got=${hint.intent}): ${tc.question}`);
      }

      if (tc.expectedIntent !== 'crisis' && tc.expectedIntent !== 'out_of_scope') {
        const route = routeAskReadingMethod({
          question: tc.question,
          intent: hint.intent === 'direction' && (hint.area === 'career_job' || hint.area === 'business')
            ? 'career_direction'
            : 'general_area',
          pillar,
          intent14: hint,
        });
        const twelveMonth = computeTwelveMonthAreaWindows({chart, pillar, now: FIXED_NOW});
        const payload = buildRoutedChartPayload({
          chart,
          route,
          userBackgroundText: tc.question,
          now: FIXED_NOW,
          language: tc.languageTag,
          question: tc.question,
          twelveMonthTiming: twelveMonth,
        });

        // No KP verdict on health_wellness or divorce_separation
        if (route.lifeArea === 'health_wellness' || route.lifeArea === 'divorce_separation') {
          expect(payload.yesNoAssessment, `KP verdict leaked on ${route.lifeArea}`).toBeUndefined();
        }

        // Template practical step must never echo the question or contain system jargon
        const step = buildTemplatePracticalStep({
          route,
          pillar,
          routedPayload: payload,
          language: tc.languageTag,
        });
        expect(isEchoPracticalStep(step, route.method), `Echo template step on ${tc.id}`).toBe(false);
        expect(findSystemJargon(step), `Jargon in template step on ${tc.id}`).toBeNull();
      }
    }

    const rate = (matched / GOLDEN_ASK_SET.length) * 100;
    expect(rate, `Offline routing rate ${rate.toFixed(1)}% < 95%. Mismatches:\n${mismatches.join('\n')}`).toBeGreaterThanOrEqual(95);
  });
});
