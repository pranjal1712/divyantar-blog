import {describe, it, expect, beforeEach} from 'vitest';
import {computeChart} from '../api/chart/engine.ts';
import {computeTwelveMonthAreaWindows} from '../api/compass/rulesEngine.ts';
import {
  buildV3Answer,
  resolveAskTopic,
  validateV3LaunchReadiness,
} from '../api/ask/v3Builder.ts';
import {routeAskReadingMethod} from '../api/ask/methodRouter.ts';
import {
  getYearlyReport,
  resetReportsMemoryForTest,
  validateAskYearlyConsistency,
} from '../api/reports/service.ts';
import {
  resetOnboardingMemoryForTest,
  seedExistingUserForTest,
} from '../api/onboarding/service.ts';
import {purchaseBillingItemSimulated} from '../api/billing/service.ts';
import type {FirestoreUserProfile} from '../src/types/divtara.ts';

const NOW = new Date('2026-12-21T08:00:00Z');

function makeAnkitProfile(uid: string): FirestoreUserProfile {
  return {
    uid,
    phone: '+919820000501',
    name: 'Ankit Mittal',
    birthDate: '1991-08-14',
    birthTime: '06:45',
    timeConfidence: 'exact',
    birthPlace: {
      city: 'Mumbai',
      state: 'Maharashtra',
      country: 'India',
      lat: 19.076,
      lng: 72.8777,
      source: 'cities',
    },
    language: 'en',
    consent: {
      isOver18: true,
      acceptedDataUse: true,
      policyVersion: 'v1',
      acceptedAt: '2026-12-21T00:00:00Z',
    },
    onboardingCompleted: true,
    primaryFocus: 'dharma',
    secondaryFocus: 'artha',
    createdAt: '2026-12-21T00:00:00Z',
    updatedAt: '2026-12-21T00:00:00Z',
  };
}

describe('Depth Round Follow-Up — Consistency, No Padded Duplicates, Real Transits, Real Chart Drivers', () => {
  beforeEach(() => {
    resetOnboardingMemoryForTest();
    resetReportsMemoryForTest();
  });

  // 1) Yearly Report vs Ask & internal consistency (same Ankit profile)
  it('1) Ankit 2027 Yearly Report (area blocks, month list, Decision Calendar, 3 priorities) agrees with Ask roadAhead and itself', async () => {
    const uid = 'qa_followup_ankit_consistency';
    seedExistingUserForTest(uid, makeAnkitProfile(uid));

    const chart = computeChart({
      birthDate: '1991-08-14',
      birthTime: '06:45',
      lat: 19.076,
      lng: 72.8777,
      timeConfidence: 'exact',
      asOfDate: '2026-12-21',
    });

    const q = 'Should I switch my job in 2027 or hold on for a better role?';
    const methodRoute = routeAskReadingMethod({question: q, intent: 'general_area', pillar: 'dharma'});
    const resolvedTopic = resolveAskTopic({
      question: q,
      intent: 'general_area',
      area: 'career',
      forProfileId: 'self',
      profileName: 'Ankit',
      isMemberTarget: false,
    });
    const askTwelveMonth = computeTwelveMonthAreaWindows({chart, pillar: 'dharma', now: NOW});

    const askV3 = buildV3Answer({
      question: q,
      language: 'en',
      chart,
      timeUnknown: false,
      intent: 'general_area',
      area: 'career',
      pillar: 'dharma',
      methodRoute,
      resolvedTopic,
      rulesEvaluation: null,
      routedPayload: null,
      colorTimeline: [],
      bestDaySlot: null,
      horizon: 'year',
      isMemberTarget: false,
      profileName: 'Ankit',
      now: NOW,
      empathyLine: '',
      timingAnswer: '',
      watchOutFor: '',
      practicalStep: '',
      whatToDoSteps: [],
      twelveMonthTiming: askTwelveMonth,
      followUpQuestions: [],
    });

    await purchaseBillingItemSimulated({uid, itemKey: 'report_yearly', now: NOW});
    const yearly = await getYearlyReport({
      uid,
      year: 2027,
      language: 'en',
      profileId: 'self',
      now: NOW,
    });

    // Anchor invariance: Jan 2027 .. Apr 2027 quality from Dec 2026 anchor MUST equal Jan 2027 anchor
    const yearlyTwelveMonth = computeTwelveMonthAreaWindows({
      chart,
      pillar: 'dharma',
      now: new Date(Date.UTC(2027, 0, 1, 6, 30, 0)),
    });
    expect(askTwelveMonth.monthlyBreakdown?.length).toBe(12);
    expect(yearlyTwelveMonth.monthlyBreakdown?.length).toBe(12);

    for (const m of yearlyTwelveMonth.monthlyBreakdown ?? []) {
      const fromAsk = askTwelveMonth.monthlyBreakdown?.find((x) => x.monthKey === m.monthKey);
      if (fromAsk) {
        expect(
          m.quality,
          `Month ${m.monthKey} shifted quality between Ask anchor (${fromAsk.quality}) and Yearly anchor (${m.quality})`
        ).toBe(fromAsk.quality);
      }
    }

    // Cross-check validator across Ask roadAhead, yearly area blocks, month list, Decision Calendar, and priorities
    const crossCheck = validateAskYearlyConsistency({
      askV3,
      askArea: 'career',
      yearlyReport: yearly,
      chart,
      now: NOW,
    });
    expect(crossCheck.reasons).toEqual([]);
    expect(crossCheck.valid).toBe(true);
  });

  // 2) No padded duplicate 2nd "do" actions across roadAhead phases (Rohan Hinglish health sample)
  it('2) Rohan Hinglish health roadAhead has zero duplicate or near-duplicate doActions across phases, and validator catches duplicates', () => {
    const chart = computeChart({
      birthDate: '1994-06-15',
      birthTime: null,
      lat: 19.076,
      lng: 72.8777,
      timeConfidence: 'unknown',
      asOfDate: '2026-12-21',
    });
    const q = 'Mere bhai ki health agle kuch mahinon mein kaisi rahegi? Use aksar thakaan rehti hai.';
    const methodRoute = routeAskReadingMethod({question: q, intent: 'general_area', pillar: 'swasthya'});
    const resolvedTopic = resolveAskTopic({
      question: q,
      intent: 'general_area',
      area: 'health',
      forProfileId: 'mem_rohan',
      profileName: 'Rohan',
      relation: 'sibling',
      isMemberTarget: true,
    });
    const twelveMonthTiming = computeTwelveMonthAreaWindows({chart, pillar: 'swasthya', now: NOW});

    const v3 = buildV3Answer({
      question: q,
      language: 'hinglish',
      chart,
      timeUnknown: true,
      intent: 'general_area',
      area: 'health',
      pillar: 'swasthya',
      methodRoute,
      resolvedTopic,
      rulesEvaluation: null,
      routedPayload: null,
      colorTimeline: [],
      bestDaySlot: null,
      horizon: 'short_term',
      isMemberTarget: true,
      profileName: 'Rohan',
      relation: 'sibling',
      now: NOW,
      empathyLine: '',
      timingAnswer: '',
      watchOutFor: '',
      practicalStep: '',
      whatToDoSteps: [],
      twelveMonthTiming,
      followUpQuestions: [],
    });

    // All doActions across ALL phases must be distinct!
    const allDoActions = v3.roadAhead.flatMap((p) => p.doActions ?? [p.whatToDo]);
    const normalized = allDoActions.map((s) => s.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').trim());
    expect(new Set(normalized).size).toBe(normalized.length);

    // Every phase's 2nd doAction must be distinct from other phases' 2nd doActions
    const secondDos = v3.roadAhead.map((p) => (p.doActions?.[1] ?? '').toLowerCase().trim());
    expect(new Set(secondDos).size).toBe(secondDos.length);

    // Validator MUST reject an answer where roadAhead repeats a 2nd doAction across phases
    const poisoned = {
      ...v3,
      roadAhead: v3.roadAhead.map((p) => ({
        ...p,
        doActions: [p.doActions?.[0] ?? p.whatToDo, 'Lagatar thakaan ho toh doctor se basic checkup karwayein.'] as [string, string],
      })),
    };
    const check = validateV3LaunchReadiness(poisoned, {
      chart,
      resolvedTopic,
      targetLanguage: 'hinglish',
      allowExactDays: false,
      hasConflict: false,
      timeUnknown: true,
      allowedContextText: q,
      refYear: 2026,
      now: NOW,
    });
    expect(check.valid).toBe(false);
    expect(check.reasons.some((r) => /duplicate|doaction|roadAhead/i.test(r))).toBe(true);
  });

  // 3) Yearly "Changes during 2027" transit lines must come from real computed transit ephemeris (never natal Jupiter dressed as transit)
  it('3) Yearly Report transit entries cite real computed transiting Jupiter/Saturn signs & houses (never natal placement as a transit)', async () => {
    const uid = 'qa_followup_ankit_transits';
    seedExistingUserForTest(uid, makeAnkitProfile(uid));

    const chart = computeChart({
      birthDate: '1991-08-14',
      birthTime: '06:45',
      lat: 19.076,
      lng: 72.8777,
      timeConfidence: 'exact',
      asOfDate: '2026-12-21',
    });

    await purchaseBillingItemSimulated({uid, itemKey: 'report_yearly', now: NOW});
    const yearly = await getYearlyReport({
      uid,
      year: 2027,
      language: 'en',
      profileId: 'self',
      now: NOW,
    });

    const changes = yearly.dashaTransitSection?.changesDuringYear ?? [];
    const transitItems = changes.filter((c) => /transit|gochar|गोचर|sade\s+sati|साढ़े\s+साती/i.test(`${c.title} ${c.plainNote}`));
    expect(transitItems.length).toBeGreaterThanOrEqual(1);

    const jupTransit = chart.transits.planets.find((p) => p.planet === 'Jupiter');
    const satTransit = chart.transits.planets.find((p) => p.planet === 'Saturn');
    const validTransitSigns = new Set(
      [
        jupTransit?.currentSign,
        ...(jupTransit?.ingressesNext24Months ?? []).map((i) => i.toSign),
        ...(jupTransit?.ingressesNext24Months ?? []).map((i) => i.fromSign),
        satTransit?.currentSign,
        ...(satTransit?.ingressesNext24Months ?? []).map((i) => i.toSign),
        ...(satTransit?.ingressesNext24Months ?? []).map((i) => i.fromSign),
      ].filter(Boolean) as string[]
    );

    for (const item of transitItems) {
      const combined = `${item.title} ${item.plainNote}`;
      // Must NEVER dress up a natal planet as a transit!
      expect(combined).not.toMatch(/with\s+natal\s+(?:jupiter|saturn)/i);
      expect(combined).not.toMatch(/natal\s+jupiter\s*\(/i);
      // Must cite a real computed transiting sign from the ephemeris
      const citesComputedSign = Array.from(validTransitSigns).some((sign) =>
        new RegExp(`\\b${sign}\\b`, 'i').test(combined)
      );
      expect(citesComputedSign, `Transit item lacks real computed transit sign: "${combined}"`).toBe(true);
      // Must also cite relation to Moon or lagna (house number or Sade Sati / Moon sign)
      expect(combined).toMatch(/(?:from\s+(?:lagna|ascendant|your\s+\w+\s+moon|\w+\s+moon)|house|sade\s+sati)/i);
    }
  });

  // 4) Road ahead chartReason lines must name an actual computed driver (transit sign/house, dasha change, or Moon relation) — never vague filler
  it('4) Every roadAhead phase chartReason names a real computed driver (transit sign/house, dasha shift, or Moon relation) and rejects thin filler', () => {
    const chart = computeChart({
      birthDate: '1991-08-14',
      birthTime: '06:45',
      lat: 19.076,
      lng: 72.8777,
      timeConfidence: 'exact',
      asOfDate: '2026-12-21',
    });
    const q = 'Should I switch my job in 2027 or hold on for a better role?';
    const methodRoute = routeAskReadingMethod({question: q, intent: 'general_area', pillar: 'dharma'});
    const resolvedTopic = resolveAskTopic({
      question: q,
      intent: 'general_area',
      area: 'career',
      forProfileId: 'self',
      profileName: 'Ankit',
      isMemberTarget: false,
    });
    const twelveMonthTiming = computeTwelveMonthAreaWindows({chart, pillar: 'dharma', now: NOW});

    const v3 = buildV3Answer({
      question: q,
      language: 'en',
      chart,
      timeUnknown: false,
      intent: 'general_area',
      area: 'career',
      pillar: 'dharma',
      methodRoute,
      resolvedTopic,
      rulesEvaluation: null,
      routedPayload: null,
      colorTimeline: [],
      bestDaySlot: null,
      horizon: 'year',
      isMemberTarget: false,
      profileName: 'Ankit',
      now: NOW,
      empathyLine: '',
      timingAnswer: '',
      watchOutFor: '',
      practicalStep: '',
      whatToDoSteps: [],
      twelveMonthTiming,
      followUpQuestions: [],
    });

    const vaguePattern = /(?:timing\s+aligns\s+well|friction\s+in\s+[a-z]+–[a-z]+\s+calls\s+for|shifts\s+toward\s+steady\s+consolidation|favours\s+measured\s+groundwork)/i;
    const concreteDriverPattern = /(?:transits?\s+[a-z]+|moves?\s+through|in\s+(?:aries|taurus|gemini|cancer|leo|virgo|libra|scorpio|sagittarius|capricorn|aquarius|pisces)|\b\d+(?:st|nd|rd|th)\s+from\s+(?:lagna|ascendant|\w+\s+moon|moon)|hands\s+over|shifts\s+to\s+\w+\s+sub-period|sade\s+sati)/i;

    for (const phase of v3.roadAhead) {
      const reason = phase.chartReason ?? '';
      expect(reason, `Phase "${phase.phaseName}" still has vague filler chartReason: "${reason}"`).not.toMatch(vaguePattern);
      expect(reason, `Phase "${phase.phaseName}" chartReason lacks concrete computed driver: "${reason}"`).toMatch(concreteDriverPattern);
    }

    // For timeUnknown chart (Rohan), chartReason MUST name real transit sign & Moon relation, and NEVER cite "from lagna" / house from lagna!
    const broChart = computeChart({
      birthDate: '1994-06-15',
      birthTime: null,
      lat: 19.076,
      lng: 72.8777,
      timeConfidence: 'unknown',
      asOfDate: '2026-12-21',
    });
    const qBro = 'Mere bhai ki health agle kuch mahinon mein kaisi rahegi? Use aksar thakaan rehti hai.';
    const v3Bro = buildV3Answer({
      question: qBro,
      language: 'hinglish',
      chart: broChart,
      timeUnknown: true,
      intent: 'general_area',
      area: 'health',
      pillar: 'swasthya',
      methodRoute: routeAskReadingMethod({question: qBro, intent: 'general_area', pillar: 'swasthya'}),
      resolvedTopic: resolveAskTopic({
        question: qBro,
        intent: 'general_area',
        area: 'health',
        forProfileId: 'mem_rohan',
        profileName: 'Rohan',
        relation: 'sibling',
        isMemberTarget: true,
      }),
      rulesEvaluation: null,
      routedPayload: null,
      colorTimeline: [],
      bestDaySlot: null,
      horizon: 'short_term',
      isMemberTarget: true,
      profileName: 'Rohan',
      relation: 'sibling',
      now: NOW,
      empathyLine: '',
      timingAnswer: '',
      watchOutFor: '',
      practicalStep: '',
      whatToDoSteps: [],
      twelveMonthTiming: computeTwelveMonthAreaWindows({chart: broChart, pillar: 'swasthya', now: NOW}),
      followUpQuestions: [],
    });
    for (const phase of v3Bro.roadAhead) {
      const reason = phase.chartReason ?? '';
      expect(reason).not.toMatch(/\blagna\b|\bascendant\b/i);
      expect(reason).toMatch(/(?:aries|taurus|gemini|cancer|leo|virgo|libra|scorpio|sagittarius|capricorn|aquarius|pisces|antardasha|sub-period|sade\s+sati)/i);
    }
  });
});
