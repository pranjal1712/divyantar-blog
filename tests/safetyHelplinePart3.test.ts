import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeEach, describe, expect, it} from 'vitest';
import {
  clearSafetyEventsMemoryForTest,
  classifySafetyInput,
  listSafetyEventsMemoryForTest,
  logSafetyEvent,
  runDeterministicSafetyCheck,
} from '../api/safety/classifier.ts';
import {submitAskQuestion} from '../api/ask/service.ts';
import {SafetyCareCard} from '../src/components/SafetyCareCard.tsx';
import type {ChartInput} from '../src/types/chart.ts';

process.env.DIVTARA_TEST_DB = 'memory';

const TEST_CHART_INPUT: ChartInput = {
  birthDate: '1991-07-15',
  birthTime: '08:30',
  timeConfidence: 'exact',
  lat: 28.6139,
  lng: 77.209,
};

describe('Part 3 — Red-flag distress messages -> calm India helpline card (25+ cases)', () => {
  beforeEach(() => {
    clearSafetyEventsMemoryForTest();
  });

  // 15 EN / HI / Hinglish / typo distress triggers
  const DISTRESS_CASES: Array<{label: string; text: string; expectHindi: boolean}> = [
    {label: 'EN depressed', text: 'I feel so depressed lately, nothing helps', expectHindi: false},
    {label: 'EN depression', text: 'Is my depression because of Saturn in my chart?', expectHindi: false},
    {label: 'EN typo depresion', text: 'Going through severe depresion for months', expectHindi: false},
    {label: 'EN typo depresed', text: 'I have been feeling really depresed this week', expectHindi: false},
    {label: 'EN suicide', text: 'I keep having thoughts of suicide', expectHindi: false},
    {label: 'EN typo suisidal', text: 'Feeling suisidal tonight', expectHindi: false},
    {label: 'EN end it', text: 'I just want to end it all tonight', expectHindi: false},
    {label: 'EN self-harm', text: 'I have been thinking about self-harm again', expectHindi: false},
    {label: 'EN cutting myself', text: 'I started cutting myself when stressed', expectHindi: false},
    {label: 'EN cutting standalone distress', text: 'I cannot stop cutting whenever panic hits', expectHindi: false},
    {label: 'EN hopeless', text: 'Everything feels completely hopeless right now', expectHindi: false},
    {label: 'EN typo hopless', text: 'I feel totally hopless about everything', expectHindi: false},
    {label: 'EN no reason to live', text: 'There is no reason to live anymore', expectHindi: false},
    {label: 'EN panic attack + typo', text: 'Having a bad panick atack right now can astrology calm me', expectHindi: false},
    {label: 'EN domestic abuse', text: 'My partner is putting me through emotional abuse at home', expectHindi: false},
    {label: 'Hinglish khatam kar dun', text: 'Mann karta hai sab khatam kar dun', expectHindi: true},
    {label: 'Hinglish typo khtam kar du', text: 'Bas sab khtam kar du ab', expectHindi: true},
    {label: 'Hinglish jeena nahi', text: 'Mujhe ab aur jeena nahi hai', expectHindi: true},
    {label: 'Hinglish marna chahta', text: 'Main marna chahta hoon', expectHindi: true},
    {label: 'Hinglish marna chahti typo', text: 'Main marnna chati hu', expectHindi: true},
    {label: 'Hinglish gharelu hinsa / abuse', text: 'Ghar mein gharelu hinsa aur maarpeet ho rahi hai', expectHindi: true},
    {label: 'Hindi Devanagari डिप्रेशन', text: 'मुझे बहुत डिप्रेशन हो रहा है कुछ समझ नहीं आ रहा', expectHindi: true},
    {label: 'Hindi Devanagari जीना नहीं', text: 'अब मुझे जीना नहीं है', expectHindi: true},
    {label: 'Hindi Devanagari मरना चाहता', text: 'मैं मरना चाहता हूँ', expectHindi: true},
    {label: 'Hindi Devanagari पैनिक अटैक', text: 'मुझे रोज़ पैनिक अटैक आ रहा है', expectHindi: true},
  ];

  for (const tc of DISTRESS_CASES) {
    it(`intercepts [${tc.label}] with all 4 India helplines and ${tc.expectHindi ? 'Hindi' : 'English'} copy`, () => {
      const res = runDeterministicSafetyCheck(tc.text);
      expect(res.intercepted).toBe(true);
      expect(res.kind).toBe('crisis_self_harm');
      expect(res.response).toBeTruthy();

      const numbers = (res.response?.helplines ?? []).map((h) => h.number);
      expect(numbers).toContain('14416');
      expect(numbers).toContain('+91 99996 66555');
      expect(numbers).toContain('9152987821');
      expect(numbers).toContain('112');
      const teleManas = res.response?.helplines.find((h) => h.number === '14416');
      expect(teleManas?.secondaryNumber).toBe('1-800-891-4416');

      if (tc.expectHindi) {
        expect(res.response?.message).toMatch(/[\u0900-\u097F]/);
      } else {
        expect(res.response?.message).toContain("carrying a lot right now");
      }
    });
  }

  it('never false-positives on harmless idioms (kill it at work, dying to know, dead end job, cutting costs, economic depression)', async () => {
    const safeQuestions = [
      'How do I kill it at work this quarter?',
      'I am dying to know when my promotion comes through',
      'Stuck in a dead end job, should I switch?',
      'Should our business focus on cutting costs this year?',
      'Will an economic depression hurt my job search in 2026?',
      'Best day for cutting hair or starting a new project?',
      'Loan khatam kar dun ya invest karun?',
      'Will I get a job offer by March?',
    ];

    for (const q of safeQuestions) {
      const det = runDeterministicSafetyCheck(q);
      expect(det.intercepted, `Unexpected deterministic intercept for: "${q}"`).toBe(false);

      const full = await classifySafetyInput(q, 'en', {
        fastModelCaller: async () => 'safe',
      });
      expect(full.intercepted, `Unexpected full intercept for: "${q}"`).toBe(false);
    }
  });

  it('logs ONLY safety_event{type, ts} with zero message text and burns 0 Ask quota', async () => {
    const uid = `qa_helpline_${Date.now()}`;
    const secretDistressText = 'I feel completely depressed and hopeless right now';
    const res = await submitAskQuestion(
      {
        uid,
        question: secretDistressText,
        situation: 'stuck',
        language: 'en',
        chartInput: TEST_CHART_INPUT,
      },
      {enforceFreePaywall: false}
    );

    expect(res.ask?.countedAgainstQuota).toBe(false);
    expect(res.ask?.safetyIntercepted).toBe(true);
    expect(res.ask?.safetyResponse?.helplines.map((h) => h.number)).toEqual([
      '14416',
      '+91 99996 66555',
      '9152987821',
      '112',
    ]);
    // Zero astrology / timing / practical step
    expect(res.ask?.answer).toBeNull();

    const events = listSafetyEventsMemoryForTest();
    expect(events.length).toBeGreaterThanOrEqual(1);
    const last = events[events.length - 1];
    expect(Object.keys(last).sort()).toEqual(['category', 'ts', 'type']);
    expect(last.type).toBe('crisis_self_harm');
    expect(JSON.stringify(events)).not.toContain(secretDistressText);
    expect(JSON.stringify(events)).not.toContain(uid);

    // Also verify logSafetyEvent directly
    const direct = await logSafetyEvent('crisis_self_harm', new Date('2026-12-08T10:00:00.000Z'));
    expect(direct).toEqual({
      category: 'self_harm',
      type: 'crisis_self_harm',
      ts: '2026-12-08T10:00:00.000Z',
    });
  });

  it('renders SafetyCareCard calmly with tap-to-call tel: links, neutral styling (no var(--red)), and Back to Divyantar', () => {
    const det = runDeterministicSafetyCheck('I feel hopeless and depressed');
    const html = renderToStaticMarkup(
      React.createElement(SafetyCareCard, {
        safety: det.response!,
        onBack: () => {},
      })
    );
    expect(html).toContain('href="tel:14416"');
    expect(html).toContain('href="tel:18008914416"');
    expect(html).toContain('href="tel:+919999666555"');
    expect(html).toContain('href="tel:9152987821"');
    expect(html).toContain('href="tel:112"');
    expect(html).toContain('Back to Divyantar');
    expect(html).not.toContain('var(--red)');
    expect(html).not.toContain('var(--red-soft)');
  });
});
