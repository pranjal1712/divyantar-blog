import http from 'node:http';
import express from 'express';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it} from 'vitest';
import {
  resetLaunchFlagOverridesForTest,
  setLaunchFlagOverridesForTest,
} from '../api/config/launchDefaults.ts';
import {createApiRouter} from '../api/index.ts';
import {getAdminDb, resetIsolatedTestDbForTest} from '../api/firebaseAdmin.ts';
import {setConsoleTokenVerifierForTest} from '../api/console/dataAuth.ts';
import {submitAskQuestion} from '../api/ask/service.ts';
import {computeChart} from '../api/chart/engine.ts';
import {
  MAX_ANSWER_TRACE_BYTES,
  buildCompactAnswerTrace,
} from '../api/ask/traceBuilder.ts';
import {listExceptionQueueRules, resetRulesMemoryForTest} from '../api/rules/store.ts';
import {QuestionDetailModal} from '../src/components/console/QuestionDetailModal.tsx';
import type {ChartInput} from '../src/types/chart.ts';
import type {
  ConsoleAskThreadItem,
  ConsoleQuestionsResponse,
} from '../src/types/consoleData.ts';
import type {AstroRule, RulesEvaluationResult} from '../src/types/astroRules.ts';

process.env.DIVTARA_TEST_DB = 'memory';

const KNOWN_TIME_CHART: ChartInput = {
  birthDate: '1991-07-15',
  birthTime: '08:30',
  timeConfidence: 'exact',
  lat: 28.6139,
  lng: 77.209,
};

const UNKNOWN_TIME_CHART: ChartInput = {
  birthDate: '1993-11-02',
  birthTime: null,
  timeConfidence: 'unknown',
  lat: 9.9312,
  lng: 76.2673,
};

let server: http.Server;
let baseUrl = '';

async function req(
  urlPath: string,
  options: {token?: string; method?: string; body?: unknown} = {}
): Promise<{status: number; text: string; json: unknown}> {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return {status: res.status, text, json};
}

async function seedAdminsAndUsers(): Promise<void> {
  const db = getAdminDb();
  await db.collection('admins').doc('owner_doc').set({
    uid: 'owner_uid',
    email: 'owner@divyantar.app',
    role: 'owner',
  });
  await db.collection('admins').doc('astro_doc').set({
    uid: 'astro_uid',
    email: 'astro@divyantar.app',
    role: 'astrologer',
  });
  await db.collection('admins').doc('analyst_doc').set({
    uid: 'analyst_uid',
    email: 'analyst@divyantar.app',
    role: 'analyst',
  });

  await db.collection('users').doc('u_trace_01').set({
    uid: 'u_trace_01',
    name: 'Ankit Sharma',
    phone: '+919876543210',
    email: 'ankit.private@example.com',
    birthDate: '1991-07-15',
    birthTime: '08:30',
    birthTimeKnown: true,
    birthPlace: 'New Delhi, India',
    gender: 'male',
    language: 'hinglish',
    createdAt: '2026-12-16T09:00:00.000Z',
  });
}

describe('Divyantar Console Answer Trace ("Why") Upgrade', () => {
  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api', createApiRouter());
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });

    setConsoleTokenVerifierForTest(async (authHeader) => {
      if (!authHeader?.startsWith('Bearer ')) return null;
      const token = authHeader.slice('Bearer '.length).trim();
      if (token === 'tok_owner') {
        return {uid: 'owner_uid', email: 'owner@divyantar.app', emailVerified: true};
      }
      if (token === 'tok_astro') {
        return {uid: 'astro_uid', email: 'astro@divyantar.app', emailVerified: true};
      }
      if (token === 'tok_analyst') {
        return {uid: 'analyst_uid', email: 'analyst@divyantar.app', emailVerified: true};
      }
      return null;
    });
  });

  afterAll(async () => {
    setConsoleTokenVerifierForTest(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(async () => {
    setLaunchFlagOverridesForTest({PAYWALL_MODE: 'beta', TESTING_OPEN_REPORT: 'true'});
    resetIsolatedTestDbForTest();
    resetRulesMemoryForTest();
    await seedAdminsAndUsers();
  });

  afterEach(() => {
    resetLaunchFlagOverridesForTest();
  });

  it('writes a compact < 4 KB answerTrace with zero extra PII on every new ask', async () => {
    const knownFactIds = Object.keys(computeChart(KNOWN_TIME_CHART).chartFacts).slice(0, 2);
    const res = await submitAskQuestion(
      {
        uid: 'u_trace_01',
        question: 'Should I switch my job in the next 3 months?',
        situation: 'career',
        pillar: 'dharma',
        language: 'en',
        chartInput: KNOWN_TIME_CHART,
        phone: '+919876543210',
        forProfileId: 'self',
      },
      {
        geminiAstroCaller: async () => ({
          parsed: {
            empathyLine: 'Your current career phase supports structured planning before switching.',
            timingAnswer:
              'Your current period favors preparing applications and networking steadily over the next two months.',
            basedOnLine: 'Based on your current planetary period and career timing.',
            factIds: knownFactIds,
            directAnswer:
              'Wait briefly while lining up stronger roles; a steadier switch window opens soon.',
            whatWeSee: 'This phase supports steady career moves after careful groundwork.',
            whatToDoNow: 'Update your resume and shortlist three target roles this week.',
            watchOutFor: 'Avoid resigning impulsively before a written offer is signed.',
          },
          inputTokens: 820,
          outputTokens: 310,
          model: 'gemini-3.5-flash',
        }),
        claudePracticalCaller: async () => ({
          parsed: {
            practicalStep: 'Shortlist three target roles and speak with two mentors this week.',
            evidenceId: null,
          },
          inputTokens: 180,
          outputTokens: 45,
          model: 'gemini-3.1-flash-lite',
        }),
      }
    );

    const trace = res.ask?.answerTrace;
    expect(trace).toBeTruthy();
    if (!trace) return;

    const traceJson = JSON.stringify(trace);
    const traceBytes = Buffer.byteLength(traceJson, 'utf8');
    expect(traceBytes).toBeGreaterThan(200);
    expect(traceBytes).toBeLessThan(MAX_ANSWER_TRACE_BYTES);

    // Chart facts, route, rules, 4 validation stages, generation, safety
    expect(trace.chartFacts.chartUsed).toBe('Lagna');
    expect(trace.chartFacts.birthTimeUnknown).toBe(false);
    expect(trace.chartFacts.dasha?.mahadasha).toBeTruthy();
    expect(trace.chartFacts.relevantHouses.length).toBeGreaterThan(0);
    expect(trace.route.forProfileId).toBe('self');
    expect(trace.route.relation).toBe('self');
    expect(['Vedic', 'KP', 'Vedic+KP']).toContain(trace.route.method);
    expect(trace.validation.stages).toHaveLength(4);
    expect(trace.generation.tokensIn).toBeGreaterThan(0);
    expect(trace.generation.tokensOut).toBeGreaterThan(0);
    expect(trace.generation.costInr).toBeGreaterThanOrEqual(0);
    expect(trace.safety.safetyRedirect).toBe(false);

    // Zero extra PII in answerTrace
    expect(traceJson).not.toContain('9876543210');
    expect(traceJson).not.toContain('Ankit Sharma');
    expect(traceJson).not.toContain('ankit.private@example.com');
    expect(traceJson).not.toContain('1991-07-15');
    expect(traceJson).not.toContain('08:30');
    expect(traceJson).not.toContain('New Delhi');
  });

  it('records Moon chart + empty houses + autoFix when birth time is unknown', async () => {
    const unknownFactIds = Object.keys(computeChart(UNKNOWN_TIME_CHART).chartFacts).slice(0, 2);
    const res = await submitAskQuestion(
      {
        uid: 'u_trace_01',
        question: 'How does the next month look for my work?',
        situation: 'career',
        pillar: 'dharma',
        language: 'en',
        chartInput: UNKNOWN_TIME_CHART,
        forProfileId: 'self',
      },
      {
        geminiAstroCaller: async () => ({
          parsed: {
            empathyLine: 'Your Moon sign and current cycle suggest a steady pace at work.',
            timingAnswer:
              'Over the next four weeks, focus on steady execution and clear communication.',
            basedOnLine: 'Based on your Moon sign and approximate timing cycle.',
            factIds: unknownFactIds,
            directAnswer: 'The next month looks steady if you focus on consistent follow-through.',
            whatWeSee: 'Current Moon movement supports measured progress without rushing big commitments.',
            whatToDoNow: 'Prioritise your top two deliverables before taking on extra work.',
            watchOutFor: 'Avoid overcommitting deadlines in the second week.',
          },
          inputTokens: 600,
          outputTokens: 250,
          model: 'gemini-3.5-flash',
        }),
        claudePracticalCaller: async () => ({
          parsed: {
            practicalStep: 'Write down your top two work priorities every Monday morning.',
            evidenceId: null,
          },
          inputTokens: 150,
          outputTokens: 35,
          model: 'gemini-3.1-flash-lite',
        }),
      }
    );

    const trace = res.ask?.answerTrace;
    expect(trace).toBeTruthy();
    expect(trace?.chartFacts.chartUsed).toBe('Moon');
    expect(trace?.chartFacts.birthTimeUnknown).toBe(true);
    expect(trace?.chartFacts.relevantHouses).toEqual([]);
    expect(trace?.validation.autoFixes).toContain('no-houses-when-time-unknown');
    expect(Buffer.byteLength(JSON.stringify(trace), 'utf8')).toBeLessThan(MAX_ANSWER_TRACE_BYTES);
  });

  it('enforces the hard < 4 KB cap even when 35 verbose rules match', () => {
    const fakeRules = Array.from({length: 35}, (_, i) => {
      const rule: AstroRule = {
        id: `vedic_career_stress_rule_${i}`,
        system: i % 2 === 0 ? 'vedic' : 'kp',
        area: 'career',
        condition: {dashaLord: 'Jupiter'},
        effect: {
          en: `Very detailed astrological effect description number ${i} covering career expansion and leadership opportunities`,
          hinglish: `Bahut detailed effect ${i}`,
        },
        polarity: i % 3 === 0 ? 'caution' : 'positive',
        weight: 4,
        timingHint: 'Next 3-6 months',
        classicalBasis: `Brihat Parashara Hora Shastra Chapter ${i} Verse ${i * 3} Long Classical Principle Name`,
        source: 'astrologer',
        confidence: 0.9,
        status: 'active',
        version: 1,
        updatedBy: 'owner',
        updatedAt: '2026-12-17T00:00:00.000Z',
      };
      return {
        rule,
        matchedEvidence: `dashaLord=Jupiter AND planet=Saturn in house=10 AND transit=Jupiter in house=11 (verbose evidence ${i})`,
        effectiveWeight: 3.6,
        signedScore: i % 3 === 0 ? -3.6 : 3.6,
      };
    });

    const evalRes: RulesEvaluationResult = {
      area: 'career',
      evaluatedAt: '2026-12-17T00:00:00.000Z',
      totalActiveEvaluated: 50,
      activeMatchCount: 35,
      matchedRuleIds: fakeRules.map((r) => r.rule.id),
      matchedRules: fakeRules,
      direction: 'supportive',
      score: 42.5,
      coverageOk: true,
      timingWindows: [],
      topKundliAadharRules: [],
      durationMs: 2,
    };

    const trace = buildCompactAnswerTrace({
      chart: null,
      timeUnknown: false,
      intent: 'should_i_action',
      area: 'career',
      pillar: 'dharma',
      readingMethod: 'should_i_action',
      questionBankId: 'qb_career_switch_01',
      forProfileId: 'self',
      relation: 'self',
      rulesEvaluation: evalRes,
      rulesMode: 'hybrid',
      llmVerdict: 'Wait',
      validationStages: [
        {stage: 'safety_scope', label: 'Safety & scope', passed: true, reason: 'Passed cleanly'},
        {stage: 'chart_grounding', label: 'Chart grounding', passed: true, reason: 'Grounded'},
        {stage: 'relevance_verdict', label: 'Relevance & verdict', passed: true, reason: 'Consistent'},
        {stage: 'format_practical', label: 'Format & practical', passed: true, reason: 'Valid'},
      ],
      autoFixes: ['date-clamp-to-horizon'],
      model: 'gemini-3.5-flash+gemini-3.1-flash-lite',
      fallbackUsed: false,
      tokensIn: 1200,
      tokensOut: 400,
      costUsd: 0.0012,
      firstChunkMs: 620,
      totalLatencyMs: 1450,
      offTopic: false,
      offTopicReason: null,
      safetyIntercepted: false,
      safetyRedirect: false,
      safetyKind: null,
      redirectReason: null,
    });

    const bytes = Buffer.byteLength(JSON.stringify(trace), 'utf8');
    expect(bytes).toBeLessThan(MAX_ANSWER_TRACE_BYTES);
    expect(trace.rules.agreement).toBe(false); // Supportive engine vs Wait LLM
  });

  it('renders old asks without answerTrace cleanly and shows "Trace not recorded (before 18 Dec)"', async () => {
    const db = getAdminDb();
    await db.collection('asks').doc('ask_legacy_pre18').set({
      id: 'ask_legacy_pre18',
      uid: 'u_trace_01',
      dateIst: '2026-12-10',
      question: 'When will my promotion come through?',
      rulesArea: 'career',
      pillar: 'dharma',
      language: 'en',
      writerModel: 'gemini-3.5-flash',
      answer: {
        verdictChip: 'Prepare',
        whatIsHappening: 'Steady career preparation period.',
        oneThingToDo: 'Document key achievements.',
        whatToWatch: 'Mid-quarter review.',
      },
      latencyMs: 920,
      costUsd: 0.0005,
      createdAt: '2026-12-10T08:00:00.000Z',
    });

    const res = await req('/api/console/data/questions', {token: 'tok_owner'});
    expect(res.status).toBe(200);
    const data = res.json as ConsoleQuestionsResponse;
    const oldItem = data.items.find((i) => i.id === 'ask_legacy_pre18');
    expect(oldItem).toBeTruthy();
    expect(oldItem?.answerTrace).toBeNull();
    expect(oldItem?.rulesMatchedCount).toBeNull();
    expect(oldItem?.verdictAgreement).toBeNull();
    expect(oldItem?.validationPassed).toBeNull();

    // Render Why tab for old ask with zero runtime errors
    const html = renderToStaticMarkup(
      React.createElement(QuestionDetailModal, {
        item: oldItem as ConsoleAskThreadItem,
        role: 'owner',
        canSubmitFeedback: true,
        initialTab: 'why',
        onClose: () => {},
        onSubmitFeedback: async () => ({
          askId: 'ask_legacy_pre18',
          consoleFeedback: {
            rules: {},
            answerNote: null,
            updatedBy: 'owner@divyantar.app',
            updatedAt: '2026-12-17T00:00:00.000Z',
          },
          exceptionRuleId: null,
        }),
      })
    );
    expect(html).toContain('Trace not recorded (before 18 Dec)');
  });

  it('routes Wrong & Missing-rule feedback straight to Rules Studio exception queue + adminAudit, blocks analyst with 403, filters disagreements, and includes trace columns in masked CSV', async () => {
    const db = getAdminDb();

    const disagreeTrace = buildCompactAnswerTrace({
      chart: null,
      timeUnknown: false,
      intent: 'should_i_action',
      area: 'career',
      pillar: 'dharma',
      readingMethod: 'should_i_action',
      questionBankId: 'qb_job_switch',
      forProfileId: 'self',
      relation: 'self',
      rulesEvaluation: {
        area: 'career',
        evaluatedAt: '2026-12-17T00:00:00.000Z',
        totalActiveEvaluated: 14,
        activeMatchCount: 2,
        matchedRuleIds: ['vedic_career_10th_lord_strong', 'kp_career_10_sublord_6_10'],
        matchedRules: [
          {
            rule: {
              id: 'vedic_career_10th_lord_strong',
              system: 'vedic',
              area: 'career',
              condition: {lordOf: 10, lordInHouses: [1, 10, 11]},
              effect: {en: '10th lord well placed for career rise', hinglish: 'Career rise'},
              polarity: 'positive',
              weight: 4,
              timingHint: 'Active in Mahadasha',
              classicalBasis: '10th Lord in Kendra/Upachaya',
              source: 'astrologer',
              confidence: 0.9,
              status: 'active',
              version: 1,
              updatedBy: 'owner',
              updatedAt: '2026-12-16T00:00:00.000Z',
            },
            matchedEvidence: '10th lord Mars in H10',
            effectiveWeight: 3.6,
            signedScore: 3.6,
          },
          {
            rule: {
              id: 'kp_career_10_sublord_6_10',
              system: 'kp',
              area: 'career',
              condition: {kpSubLord: 'Jupiter'},
              effect: {en: 'KP 10th sub-lord signifies 6 & 10', hinglish: 'KP job rise'},
              polarity: 'positive',
              weight: 5,
              timingHint: 'Favorable DBA',
              classicalBasis: 'KP 10th Cusp Sub-Lord (6,10)',
              source: 'astrologer',
              confidence: 0.95,
              status: 'active',
              version: 1,
              updatedBy: 'owner',
              updatedAt: '2026-12-16T00:00:00.000Z',
            },
            matchedEvidence: 'KP 10th sub-lord Jupiter signifies 6, 10',
            effectiveWeight: 4.75,
            signedScore: 4.75,
          },
        ],
        direction: 'supportive',
        score: 8.35,
        coverageOk: true,
        timingWindows: [],
        topKundliAadharRules: [],
        durationMs: 1,
      },
      rulesMode: 'shadow',
      llmVerdict: 'Avoid',
      validationStages: [
        {stage: 'safety_scope', label: 'Safety & scope', passed: true, reason: 'Clean'},
        {stage: 'chart_grounding', label: 'Chart grounding', passed: true, reason: 'Grounded'},
        {stage: 'relevance_verdict', label: 'Relevance & verdict', passed: true, reason: 'Consistent'},
        {stage: 'format_practical', label: 'Format & practical', passed: true, reason: 'Valid'},
      ],
      autoFixes: [],
      model: 'gemini-3.5-flash+gemini-3.1-flash-lite',
      fallbackUsed: false,
      tokensIn: 950,
      tokensOut: 320,
      costUsd: 0.0008,
      firstChunkMs: 540,
      totalLatencyMs: 1290,
      offTopic: false,
      offTopicReason: null,
      safetyIntercepted: false,
      safetyRedirect: false,
      safetyKind: null,
      redirectReason: null,
    });

    const agreeTrace = buildCompactAnswerTrace({
      chart: null,
      timeUnknown: false,
      intent: 'should_i_action',
      area: 'career',
      pillar: 'dharma',
      readingMethod: 'should_i_action',
      questionBankId: 'qb_job_agree',
      forProfileId: 'self',
      relation: 'self',
      rulesEvaluation: {
        area: 'career',
        evaluatedAt: '2026-12-17T00:00:00.000Z',
        totalActiveEvaluated: 14,
        activeMatchCount: 1,
        matchedRuleIds: ['vedic_career_10th_lord_strong'],
        matchedRules: [
          {
            rule: {
              id: 'vedic_career_10th_lord_strong',
              system: 'vedic',
              area: 'career',
              condition: {lordOf: 10, lordInHouses: [1, 10, 11]},
              effect: {en: '10th lord well placed for career rise', hinglish: 'Career rise'},
              polarity: 'positive',
              weight: 4,
              timingHint: 'Active in Mahadasha',
              classicalBasis: '10th Lord in Kendra/Upachaya',
              source: 'astrologer',
              confidence: 0.9,
              status: 'active',
              version: 1,
              updatedBy: 'owner',
              updatedAt: '2026-12-16T00:00:00.000Z',
            },
            matchedEvidence: '10th lord Mars in H10',
            effectiveWeight: 3.6,
            signedScore: 3.6,
          },
        ],
        direction: 'supportive',
        score: 3.6,
        coverageOk: true,
        timingWindows: [],
        topKundliAadharRules: [],
        durationMs: 1,
      },
      rulesMode: 'hybrid',
      llmVerdict: 'Go',
      validationStages: [
        {stage: 'safety_scope', label: 'Safety & scope', passed: true, reason: 'Clean'},
        {stage: 'chart_grounding', label: 'Chart grounding', passed: true, reason: 'Grounded'},
        {stage: 'relevance_verdict', label: 'Relevance & verdict', passed: true, reason: 'Consistent'},
        {stage: 'format_practical', label: 'Format & practical', passed: true, reason: 'Valid'},
      ],
      autoFixes: [],
      model: 'gemini-3.5-flash+gemini-3.1-flash-lite',
      fallbackUsed: false,
      tokensIn: 900,
      tokensOut: 290,
      costUsd: 0.0007,
      firstChunkMs: 490,
      totalLatencyMs: 1120,
      offTopic: false,
      offTopicReason: null,
      safetyIntercepted: false,
      safetyRedirect: false,
      safetyKind: null,
      redirectReason: null,
    });

    await db.collection('asks').doc('ask_disagree_1').set({
      id: 'ask_disagree_1',
      uid: 'u_trace_01',
      question: 'Should I resign this month without an offer?',
      rulesArea: 'career',
      pillar: 'dharma',
      language: 'en',
      writerModel: 'gemini-3.5-flash+gemini-3.1-flash-lite',
      answer: {verdictChip: 'Avoid', whatIsHappening: 'Hold off for now.'},
      costUsd: 0.0008,
      latencyMs: 1290,
      answerTrace: disagreeTrace,
      createdAt: '2026-12-17T10:00:00.000Z',
    });

    await db.collection('asks').doc('ask_agree_1').set({
      id: 'ask_agree_1',
      uid: 'u_trace_01',
      question: 'Is this a good window to apply for leadership roles?',
      rulesArea: 'career',
      pillar: 'dharma',
      language: 'en',
      writerModel: 'gemini-3.5-flash+gemini-3.1-flash-lite',
      answer: {verdictChip: 'Go', whatIsHappening: 'Strong leadership window.'},
      costUsd: 0.0007,
      latencyMs: 1120,
      answerTrace: agreeTrace,
      createdAt: '2026-12-17T09:00:00.000Z',
    });

    // 1) Disagreements filter returns ONLY ask_disagree_1
    const disagreeList = await req('/api/console/data/questions?disagreementsOnly=1', {
      token: 'tok_astro',
    });
    expect(disagreeList.status).toBe(200);
    const dData = disagreeList.json as ConsoleQuestionsResponse;
    expect(dData.items).toHaveLength(1);
    expect(dData.items[0].id).toBe('ask_disagree_1');
    expect(dData.items[0].verdictAgreement).toBe(false);
    expect(dData.items[0].rulesMatchedCount).toBe(2);
    expect(dData.items[0].validationPassed).toBe(true);
    // Astrologer masking still intact
    expect(dData.items[0].userName).toBe('Ankit Sharma');
    expect(dData.items[0].userPhone).toBe('98•••••210');

    // 2) Analyst masking & feedback 403
    const analystList = await req('/api/console/data/questions?disagreementsOnly=1', {
      token: 'tok_analyst',
    });
    expect(analystList.status).toBe(200);
    const aData = analystList.json as ConsoleQuestionsResponse;
    expect(aData.items[0].userName).toBe('A.S.');
    expect(aData.items[0].userPhone).toBe('98•••••210');

    const analystFb = await req('/api/console/data/questions/ask_disagree_1/feedback', {
      token: 'tok_analyst',
      method: 'POST',
      body: {ruleId: 'vedic_career_10th_lord_strong', verdict: 'wrong'},
    });
    expect(analystFb.status).toBe(403);

    // 3) Astrologer marks rule Wrong -> lands in Rules Studio exception queue + adminAudit
    const wrongRes = await req('/api/console/data/questions/ask_disagree_1/feedback', {
      token: 'tok_astro',
      method: 'POST',
      body: {
        ruleId: 'vedic_career_10th_lord_strong',
        ruleName: '10th Lord in Kendra/Upachaya',
        ruleSchool: 'Vedic',
        verdict: 'wrong',
        note: 'Over-weighted when 10th lord is combust',
      },
    });
    expect(wrongRes.status).toBe(200);

    // 4) Owner flags Missing-rule + answer note -> also lands in Rules Studio exception queue
    const missingRes = await req('/api/console/data/questions/ask_disagree_1/feedback', {
      token: 'tok_owner',
      method: 'POST',
      body: {
        verdict: 'missing_rule',
        ruleSchool: 'KP',
        note: 'Need KP 8th cusp sub-lord check for abrupt job exits',
        answerNote: 'LLM gave the safer advice; engine missed Saturn 8th aspect.',
      },
    });
    expect(missingRes.status).toBe(200);

    const queue = await listExceptionQueueRules();
    const wrongEntry = queue.find((r) => r.id === 'vedic_career_10th_lord_strong');
    expect(wrongEntry).toBeTruthy();
    expect(wrongEntry?.status).toBe('needs_review');
    expect(wrongEntry?.reviewReason).toContain('ask_disagree_1');

    const missingEntry = queue.find(
      (r) => r.id.startsWith('missing_ask_disagree_1') && r.status === 'needs_review'
    );
    expect(missingEntry).toBeTruthy();
    expect(missingEntry?.reviewReason).toContain('ask_disagree_1');

    // Verify adminAudit logged rule_feedback
    const auditSnap = await db.collection('adminAudit').get();
    const feedbackAudits = auditSnap.docs
      .map((d) => d.data() as Record<string, unknown>)
      .filter((d) => d.action === 'rule_feedback' && d.target === 'ask_disagree_1');
    expect(feedbackAudits.length).toBeGreaterThanOrEqual(2);

    // 5) Questions CSV export includes trace fields + respects role masking
    const astroCsv = await req('/api/console/data/export/questions?disagreementsOnly=1', {
      token: 'tok_astro',
    });
    expect(astroCsv.status).toBe(200);
    expect(astroCsv.text).toContain('Rules Matched');
    expect(astroCsv.text).toContain('Engine Verdict');
    expect(astroCsv.text).toContain('LLM Verdict');
    expect(astroCsv.text).toContain('Agreement');
    expect(astroCsv.text).toContain('Validation Pass');
    expect(astroCsv.text).toContain('Cost (INR)');
    expect(astroCsv.text).toContain('10th Lord in Kendra/Upachaya (4); KP 10th Cusp Sub-Lord (6,10) (5)');
    expect(astroCsv.text).toContain('98•••••210');
    expect(astroCsv.text).not.toContain('9876543210');

    const ownerCsv = await req('/api/console/data/export/questions?disagreementsOnly=1', {
      token: 'tok_owner',
    });
    expect(ownerCsv.status).toBe(200);
    expect(ownerCsv.text).toContain('+919876543210');

    const analystCsv = await req('/api/console/data/export/questions', {
      token: 'tok_analyst',
    });
    expect(analystCsv.status).toBe(403);
  });
});
