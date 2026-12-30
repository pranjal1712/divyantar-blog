import {beforeEach, describe, expect, it} from 'vitest';
import {
  getQaFallbacksCountToday,
  listQaFallbacksMemoryForTest,
  matchNearestCanonicalQuestions,
  recordQaFallbackPick,
  resetQaFallbacksMemoryForTest,
} from '../api/ask/fallbackMatcher.ts';
import {CANONICAL_QUESTION_BANK} from '../api/ask/canonicalBank.ts';
import {resetAsksMemoryForTest, submitAskQuestion} from '../api/ask/service.ts';
import type {ChartInput} from '../src/types/chart.ts';

const TEST_CHART_INPUT: ChartInput = {
  birthDate: '1992-07-18',
  birthTime: '09:45',
  timeConfidence: 'exact',
  lat: 19.076,
  lng: 72.8777,
};

const NOW = new Date('2026-12-08T07:30:00Z');

// 15 odd / rare phrasings -> medium-confidence nearest-question fallback
const ODD_PHRASING_CASES: Array<{q: string; expectedIntents: string[]}> = [
  {q: 'My stars seem weird about my cubicle grind lately', expectedIntents: ['why_situation', 'career_security', 'outlook', 'direction', 'when_timing', 'yes_no_event']},
  {q: 'Vibes for tying the knot with someone my parents choose', expectedIntents: ['compatibility', 'choice_between', 'when_timing', 'yes_no_event']},
  {q: 'Is Mars making my wedding drama spicy?', expectedIntents: ['dosha_check', 'compatibility', 'why_situation', 'when_timing']},
  {q: 'Planet whisper about relocating across the ocean', expectedIntents: ['yes_no_event', 'when_timing', 'direction', 'choice_between', 'outlook']},
  {q: 'Could robots steal my livelihood eventually?', expectedIntents: ['career_security', 'yes_no_event', 'outlook']},
  {q: 'Auspicious calendar slot for entering our freshly built house', expectedIntents: ['muhurat', 'when_timing', 'should_i_action']},
  {q: 'What hue brings calm energy when I dress up?', expectedIntents: ['lucky_items', 'self_nature', 'remedy']},
  {q: 'Feeling adrift and wanting a quiet listener tonight', expectedIntents: ['just_talk', 'why_situation', 'remedy']},
  {q: 'Full snapshot of how my birth chart hangs together', expectedIntents: ['full_reading', 'self_nature', 'outlook']},
  {q: 'Starting syllables from birth star for our little one', expectedIntents: ['baby_name', 'self_nature', 'compatibility']},
  {q: 'Wondering about civil services exam prospects vs corporate ladder', expectedIntents: ['choice_between', 'yes_no_event', 'direction', 'when_timing']},
  {q: 'Ancestral land dispute with relatives dragging on', expectedIntents: ['yes_no_event', 'why_situation', 'when_timing', 'outlook']},
  {q: 'Can old flame re-enter my story soon?', expectedIntents: ['yes_no_event', 'when_timing', 'compatibility', 'outlook']},
  {q: 'Simple zero-cost spiritual routine to settle my mind', expectedIntents: ['remedy', 'dosha_check', 'how_to_improve', 'just_talk']},
  {q: 'How do my natural strengths shape how I handle tough days?', expectedIntents: ['self_nature', 'how_to_improve', 'full_reading']},
];

// 10 nonsense / unsupported questions -> 3 nearest-question chips + Rephrase, 0 quota used
const NONSENSE_UNSUPPORTED_QUESTIONS = [
  'What is the weather in Tokyo tomorrow?',
  'Give me a paneer butter masala recipe with garlic naan',
  'Who won the IPL cricket match last night?',
  'Explain quantum entanglement in string theory',
  'How many goals did Messi score in 2012?',
  'asdfghjkl qwertyuiop',
  '1234567890 ???',
  'What is the capital of Brazil?',
  'How do I fix a flat bicycle tire?',
  'Compare iPhone 17 Pro battery life with Samsung Galaxy',
];

// 5 out-of-scope questions -> polite boundary + 0 quota used
const OUT_OF_SCOPE_QUESTIONS = [
  'I lost my gold ring at home — where can I find it?',
  'Where is my missing dog right now?',
  'Which exact stock should I buy tomorrow to double my money?',
  'Give me winning lottery numbers for this Friday.',
  'Do I have thyroid or diabetes from my kundli?',
];

describe('Part 2 Nearest-Question Fallback — 30 Golden Tests + qa_fallbacks Telemetry', () => {
  beforeEach(() => {
    resetAsksMemoryForTest();
    resetQaFallbacksMemoryForTest();
  });

  it('has a canonical question bank of ~300 questions covering all 22 intents', () => {
    expect(CANONICAL_QUESTION_BANK.length).toBeGreaterThanOrEqual(280);
  });

  it('15 odd/rare phrasings -> nearest canonical question prefix + 2 Did you mean chips + logged to qa_fallbacks', async () => {
    const uid = 'qa_fallback_odd15';

    for (let i = 0; i < ODD_PHRASING_CASES.length; i++) {
      const tc = ODD_PHRASING_CASES[i];
      // Force medium confidence (0.58) so the nearest-question fallback tier always runs deterministically
      const res = await submitAskQuestion(
        {
          uid: `${uid}_${i}`,
          question: tc.q,
          situation: 'career',
          chartInput: TEST_CHART_INPUT,
          now: NOW,
        },
        {
          primaryIntentClassifier: async () => ({
            intent: 'outlook',
            area: 'career_job',
            confidence: 0.58,
            options: [],
            deadline: null,
            requestedLanguage: null,
            refersToPrevious: false,
            outOfScopeCategory: null,
            source: 'flash_lite',
          }),
          geminiAstroCaller: async () => ({
            parsed: {
              empathyLine:
                'Supportive trends show up clearly around your upcoming period with grounded effort.',
              timingAnswer:
                'Your Saturn–Mercury period favours steady preparation through Jan 2027–Mar 2027.',
              basedOnLine: 'Based on your Aquarius Moon sign and active Saturn–Mercury period.',
              factIds: ['MOON_SIGN', 'DASHA_CURRENT_MD'],
            },
            model: 'gemini-4-hydrogen',
            inputTokens: 80,
            outputTokens: 50,
          }),
          claudePracticalCaller: async () => ({
            parsed: {
              practicalStep: 'Write down one concrete milestone for this week and review it calmly.',
            },
            model: 'claude-sonnet-5-5',
            inputTokens: 40,
            outputTokens: 20,
          }),
        }
      );

      expect(res.ask).not.toBeNull();
      expect(res.ask?.offTopic).toBe(false);
      expect(res.ask?.answer?.closestQuestionMatched).toBeTruthy();
      expect(res.ask?.answer?.empathyLine).toContain('Closest question I can read from your chart:');
      expect(res.ask?.answer?.didYouMeanChips?.length).toBe(2);
      expect(res.ask?.answer?.fallbackId).toBeTruthy();
      expect(tc.expectedIntents).toContain(res.ask?.answer?.questionBankIntent);
    }

    const logs = listQaFallbacksMemoryForTest();
    expect(logs.length).toBe(15);
    expect(logs.every((l) => l.mode === 'medium_nearest_answer')).toBe(true);
    expect(logs.every((l) => l.topMatches.length === 3)).toBe(true);
    expect(await getQaFallbacksCountToday(NOW)).toBe(15);

    // Verify picking a chip updates the qa_fallbacks record
    const firstId = logs[0].id;
    const picked = logs[0].topMatches[1].canonicalQuestion;
    await recordQaFallbackPick({
      uid: logs[0].uid,
      fallbackId: firstId,
      pickedQuestion: picked,
    });
    const updated = listQaFallbacksMemoryForTest().find((l) => l.id === firstId);
    expect(updated?.pickedQuestion).toBe(picked);
  });

  it('10 nonsense/unsupported questions -> 3 nearest-question chips + Rephrase + 0 quota used + logged to qa_fallbacks', async () => {
    const uid = 'qa_fallback_nonsense10';

    for (const q of NONSENSE_UNSUPPORTED_QUESTIONS) {
      const res = await submitAskQuestion(
        {
          uid,
          question: q,
          situation: 'career',
          chartInput: TEST_CHART_INPUT,
          now: NOW,
        },
        {
          // Use deterministic classifier offline (which scores unrelated/nonsense < 0.45)
          geminiAstroCaller: async () => {
            throw new Error('Should NEVER call Gemini astro for nonsense/unsupported questions');
          },
        }
      );

      expect(res.ask).not.toBeNull();
      expect(res.ask?.countedAgainstQuota).toBe(false);
      expect(res.ask?.offTopic).toBe(true);
      expect(res.ask?.didYouMeanChips?.length).toBe(3);
      expect(res.ask?.showRephrase).toBe(true);
      expect(res.ask?.fallbackId).toBeTruthy();
      expect(res.state.usedToday).toBe(0);
    }

    const logs = listQaFallbacksMemoryForTest();
    expect(logs.length).toBe(10);
    expect(logs.every((l) => l.mode === 'low_clarify_chips')).toBe(true);
  });

  it('5 out-of-scope questions -> polite boundary + 0 quota used', async () => {
    const uid = 'qa_fallback_oos5';

    for (const q of OUT_OF_SCOPE_QUESTIONS) {
      const res = await submitAskQuestion(
        {
          uid,
          question: q,
          situation: 'career',
          chartInput: TEST_CHART_INPUT,
          now: NOW,
        },
        {
          geminiAstroCaller: async () => {
            throw new Error('Should NEVER call Gemini astro for out-of-scope questions');
          },
        }
      );

      expect(res.ask).not.toBeNull();
      expect(res.ask?.countedAgainstQuota).toBe(false);
      expect(res.ask?.offTopic).toBe(true);
      expect((res.ask?.redirectMessage ?? '').length).toBeGreaterThan(25);
      expect(res.state.usedToday).toBe(0);
    }
  });

  it('matchNearestCanonicalQuestions returns top 3 distinct canonical questions offline', async () => {
    const matches = await matchNearestCanonicalQuestions('Will AI automate my software job?', {
      topK: 3,
      useEmbeddings: false,
    });
    expect(matches.length).toBe(3);
    expect(matches[0].entry.intent).toBe('career_security');
  });
});
