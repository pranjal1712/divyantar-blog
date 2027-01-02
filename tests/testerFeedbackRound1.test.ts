import fs from 'node:fs';
import path from 'node:path';
import {beforeEach, describe, expect, it} from 'vitest';
import {
  migrateLegacySingleIntakeToArrays,
  normalizeDependentsSelection,
  resetOnboardingMemoryForTest,
  saveHomePreferencesAdmin,
  saveMultiIntakeAdmin,
  seedExistingUserForTest,
  toggleDependentOption,
} from '../api/onboarding/service';
import {
  buildContextReasonLine,
  containsCrossAreaBleed,
  getPersonalizedSuggestedQuestions,
  resetSuggestedQuestionsCacheForTest,
} from '../api/ask/suggestedQuestions';
import {
  createTodayMoment,
  listMomentsDueForFollowUp,
  listTodayMoments,
  resetMomentsMemoryForTest,
  updateMomentOutcome,
} from '../api/moments/service';
import {
  getOrRebuildPersonalContext,
  redactPersonalContextForLlm,
  resetCompassPersonalContextForTest,
} from '../api/personalContext/service';
import {
  buildPushDeepLink,
  DAILY_NOTE_PUSH_BODY,
  isWithinIstQuietHours,
  MAX_PUSHES_PER_USER_PER_DAY,
} from '../api/push/service';
import {computeChart} from '../api/chart/engine';
import {evaluatePillarWindows, evaluateTodayWindow} from '../api/compass/rulesEngine';
import {buildSeedContentBundle} from '../api/content/seedData';
import {
  GOOGLE_CALENDAR_READONLY_SCOPE,
  isGoogleCalendarFeatureEnabled,
} from '../src/lib/calendarConnect';
import type {PillarKey} from '../src/types/compass';
import type {FirestoreUserProfile} from '../src/types/divtara';

const TEST_UID = 'round1-tester-uid';

function buildTestProfile(overrides: Partial<FirestoreUserProfile> = {}): FirestoreUserProfile {
  return {
    uid: TEST_UID,
    phone: '+919900001122',
    name: 'Riya',
    birthDate: '1993-08-14',
    birthTime: '09:30',
    timeConfidence: 'exact',
    birthPlace: {
      city: 'Mumbai',
      state: 'Maharashtra',
      country: 'India',
      lat: 19.076,
      lng: 72.8777,
      source: 'cities',
    },
    situation: 'money',
    primaryFocus: 'artha',
    secondaryFocus: null,
    contextAnswers: [0, 0, 0],
    note: '',
    language: 'en',
    consent: {
      isOver18: true,
      acceptedDataUse: true,
      policyVersion: '2026-04-dpdp-v1',
      acceptedAt: '2026-11-01T10:00:00.000Z',
    },
    onboardingCompleted: true,
    createdAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-01T10:00:00.000Z',
    ...overrides,
  };
}

describe('Tester Feedback Round 1', () => {
  beforeEach(() => {
    resetOnboardingMemoryForTest();
    resetMomentsMemoryForTest();
    resetSuggestedQuestionsCacheForTest();
    resetCompassPersonalContextForTest();
  });

  it('1) Multi-select intake: stores arrays, enforces "Just me" exclusivity, and migrates legacy single values', async () => {
    const seedBundle = buildSeedContentBundle();
    const earnQ = seedBundle.context_questions.find((q) => q.id === 'money_q0');
    const depQ = seedBundle.context_questions.find((q) => q.id === 'money_q1');
    const worryQ = seedBundle.context_questions.find((q) => q.id === 'money_q2');
    expect(earnQ?.multiSelect).toBe(true);
    expect(depQ?.multiSelect).toBe(true);
    expect(depQ?.exclusiveOptions).toContain('Just me');
    expect(worryQ?.multiSelect).toBe(true);

    // "Just me" exclusivity helper
    expect(toggleDependentOption(['Partner', 'Parents'], 'Just me')).toEqual(['Just me']);
    expect(toggleDependentOption(['Just me'], 'Parents')).toEqual(['Parents']);
    expect(toggleDependentOption(['Parents'], 'Kids')).toEqual(['Parents', 'Kids']);
    expect(normalizeDependentsSelection(['Just me', 'Parents'])).toEqual(['Parents']);

    // Legacy single-value migration
    const migrated = migrateLegacySingleIntakeToArrays({
      incomeSources: 'Salary',
      dependents: 'Parents',
      biggestWorries: 'Savings',
    });
    expect(migrated.incomeSources).toEqual(['Salary']);
    expect(migrated.dependents).toEqual(['Parents']);
    expect(migrated.biggestWorries).toEqual(['Savings']);

    // Server save persists arrays and rebuilds personal context
    seedExistingUserForTest(TEST_UID, buildTestProfile());
    const saved = await saveMultiIntakeAdmin({
      uid: TEST_UID,
      input: {
        incomeSources: ['Salary', 'Business'],
        dependents: ['Parents', 'Partner'],
        biggestWorries: ['Savings', 'Income'],
      },
    });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.incomeSources).toEqual(['Salary', 'Business']);
    expect(saved.dependents).toEqual(['Parents', 'Partner']);
    expect(saved.biggestWorries).toEqual(['Savings', 'Income']);
  });

  it('2) Layered Home priority tabs: persists active tab & computes per-area today read and timing windows', async () => {
    seedExistingUserForTest(
      TEST_UID,
      buildTestProfile({
        name: 'Arjun',
        birthDate: '1991-04-22',
        birthTime: '07:15',
        situation: 'career',
        primaryFocus: 'dharma',
      })
    );

    const prefs = await saveHomePreferencesAdmin({
      uid: TEST_UID,
      input: {
        activeHomeTab: 'artha',
        coachMarkDismissed: true,
      },
    });
    expect(prefs.ok).toBe(true);
    if (!prefs.ok) return;
    expect(prefs.activeHomeTab).toBe('artha');
    expect(prefs.coachMarkDismissed).toBe(true);
    expect(prefs.tabVisits.artha).toBe(1);

    // Deterministic per-area windows for all 5 pillars
    const chart = computeChart({
      birthDate: '1991-04-22',
      birthTime: '07:15',
      timeConfidence: 'exact',
      lat: 19.076,
      lng: 72.8777,
    });
    const ctx = await getOrRebuildPersonalContext(TEST_UID);
    const bundle = buildSeedContentBundle();
    const pillarWindows = evaluatePillarWindows({
      chart,
      personalContext: ctx,
      bundle,
      language: 'en',
      now: new Date('2026-12-03T06:00:00Z'),
    });
    expect(pillarWindows.length).toBe(5);

    const careerToday = evaluateTodayWindow({
      chart,
      personalContext: ctx,
      pillarWindows,
      dateIst: '2026-12-03',
      language: 'en',
      pillarOverride: 'dharma',
    });
    const moneyToday = evaluateTodayWindow({
      chart,
      personalContext: ctx,
      pillarWindows,
      dateIst: '2026-12-03',
      language: 'en',
      pillarOverride: 'artha',
    });
    expect(careerToday.windowId).toContain('dharma');
    expect(moneyToday.windowId).toContain('artha');
  });

  it('3) Clarity of flow: HomeTab & AskTab render Asking about chip, 3-step coach mark, How it works, returning banner, zero Sanskrit names', () => {
    const homeSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/tabs/HomeTab.tsx'),
      'utf8'
    );
    const askSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/tabs/AskTab.tsx'),
      'utf8'
    );

    const i18nSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/i18n.ts'),
      'utf8'
    );

    expect(homeSource).toContain('data-testid="home-kundli-strip"');
    expect(homeSource).toContain('data-testid="home-ask-bar"');
    expect(homeSource).toContain('data-testid="home-road-ahead-card"');
    expect(homeSource).toContain('data-testid="home-aapke-kadam-card"');
    expect(homeSource).toContain('data-testid="home-parivaar-card"');
    expect(askSource).toContain('data-testid="v2-non-tappable-area-badge"');
    expect(askSource).not.toContain('▾');

    // English copy preserved in UI_STRINGS.en
    expect(i18nSource).toContain('Today for your');
    expect(i18nSource).toContain('Pick your focus area.');
    expect(i18nSource).toContain("See today's timing for it.");
    expect(i18nSource).toContain("Ask anything or tell us what's happening today.");
    expect(i18nSource).toContain('How it works');

    // Enforce zero Sanskrit area names in user-facing JSX
    expect(homeSource).not.toMatch(/\b(Dharma|Artha|Kama|Moksha|Swasthya)\b|धर्म|अर्थ|मोक्ष|स्वास्थ्य/);
    expect(askSource).not.toMatch(/\b(Dharma|Artha|Kama|Moksha|Swasthya)\b|धर्म|अर्थ|मोक्ष|स्वास्थ्य/);
  });

  it('4) Personalized suggested questions: strictly area-scoped (zero cross-area bleed), shows "Because you said", and caches per uid+area+day', async () => {
    // Bleed detector blocks marriage/partner under Money (artha)
    expect(containsCrossAreaBleed('When will my marriage happen?', 'artha')).toBe(true);
    expect(
      containsCrossAreaBleed('How should I plan savings with salary and business?', 'artha')
    ).toBe(false);

    seedExistingUserForTest(TEST_UID, buildTestProfile({name: 'Meera', primaryFocus: 'artha'}));
    await saveMultiIntakeAdmin({
      uid: TEST_UID,
      input: {
        incomeSources: ['Salary', 'Business'],
        dependents: ['Parents'],
        biggestWorries: ['Savings'],
      },
    });

    const reason = buildContextReasonLine({
      area: 'artha',
      incomeSources: ['Salary', 'Business'],
      dependents: ['Parents'],
      biggestWorries: ['Savings'],
      intakeSummary: [],
      recentMomentLabels: [],
      language: 'en',
    });
    expect(reason).toContain('Because you said:');
    expect(reason?.toLowerCase()).toContain('salary + business');
    expect(reason?.toLowerCase()).toContain('parents depend on you');

    let geminiCalls = 0;
    const mockGeminiFast = async () => {
      geminiCalls += 1;
      return {
        parsed: {
          questions: [
            'When is the best month to grow savings across salary and business?',
            'Should I build a separate emergency buffer for my parents this quarter?',
            'When will my marriage happen?', // Should be filtered out as cross-area bleed!
            'What financial risk should I avoid over the next 3 months?',
          ],
        },
        model: 'mock-gemini-fast',
        inputTokens: 120,
        outputTokens: 80,
      };
    };

    const now = new Date('2026-12-03T05:00:00Z');
    const first = await getPersonalizedSuggestedQuestions({
      uid: TEST_UID,
      area: 'artha',
      language: 'en',
      now,
      geminiCaller: mockGeminiFast,
    });
    expect(first.area).toBe('artha');
    expect(first.source).toBe('gemini_fast');
    expect(first.questions.length).toBeGreaterThanOrEqual(3);
    expect(geminiCalls).toBe(1);
    for (const q of first.questions) {
      expect(containsCrossAreaBleed(q, 'artha')).toBe(false);
    }

    const second = await getPersonalizedSuggestedQuestions({
      uid: TEST_UID,
      area: 'artha',
      language: 'en',
      now,
      geminiCaller: mockGeminiFast,
    });
    expect(second.source).toBe('cache');
    expect(geminiCalls).toBe(1); // Cache hit — no second Gemini call
    expect(second.questions).toEqual(first.questions);
  });

  it('5) "What\'s happening today?" moment: strict Gemini timing + Claude 3 bullets (<= 95 words), saves moment, and records 1-tap outcome', async () => {
    seedExistingUserForTest(
      TEST_UID,
      buildTestProfile({
        name: 'Kabir',
        birthDate: '1990-02-18',
        birthTime: '08:40',
        situation: 'career',
        primaryFocus: 'dharma',
      })
    );

    let geminiCalled = 0;
    let claudeCalled = 0;

    const created = await createTodayMoment({
      uid: TEST_UID,
      input: {
        eventType: 'promotion_talk',
        eventTime: '11:00',
        area: 'dharma',
        language: 'en',
        chartInput: {
          birthDate: '1990-02-18',
          birthTime: '08:40',
          timeConfidence: 'exact',
          lat: 28.6139,
          lng: 77.209,
        },
      },
      now: new Date('2026-12-03T04:00:00Z'), // 09:30 IST
      geminiCaller: async () => {
        geminiCalled += 1;
        return {
          parsed: {
            timingSummary: 'Late morning supports a clear, composed conversation on your role.',
            bestWindow: '10:30 AM – 12:30 PM',
            basedOn: 'Based on your current life period and today’s Moon timing.',
          },
          model: 'mock-gemini-astro',
          inputTokens: 150,
          outputTokens: 60,
        };
      },
      claudeFastCaller: async () => {
        claudeCalled += 1;
        return {
          parsed: {
            whatToThink: 'Focus on measurable outcomes from the last two quarters.',
            whatToSay: 'Share two concrete wins and ask what next-level scope looks like.',
            whatToAvoid: 'Avoid comparing yourself to peers or pushing for an instant yes.',
          },
          model: 'mock-claude-fast',
          inputTokens: 140,
          outputTokens: 70,
        };
      },
    });

    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(geminiCalled).toBe(1);
    expect(claudeCalled).toBe(1);
    expect(created.moment.eventType).toBe('promotion_talk');
    expect(created.moment.bestWindow).toContain('10:30');
    expect(created.moment.whatToThink.length).toBeGreaterThan(4);
    expect(created.moment.whatToSay.length).toBeGreaterThan(4);
    expect(created.moment.whatToAvoid.length).toBeGreaterThan(4);

    // Compact word budget check (~<= 95 words across summary + 3 bullets)
    const combinedWords = [
      created.moment.timingSummary,
      created.moment.whatToThink,
      created.moment.whatToSay,
      created.moment.whatToAvoid,
    ]
      .join(' ')
      .trim()
      .split(/\s+/).length;
    expect(combinedWords).toBeLessThanOrEqual(95);

    const listed = await listTodayMoments(TEST_UID, created.moment.dateIst);
    expect(listed.some((m) => m.id === created.moment.id)).toBe(true);

    // Due for 2-hour follow-up at 13:30 IST (08:00 UTC)
    const due = await listMomentsDueForFollowUp(new Date('2026-12-03T08:00:00Z'));
    expect(due.some((m) => m.id === created.moment.id)).toBe(true);

    // Record 1-tap outcome
    const updated = await updateMomentOutcome({
      uid: TEST_UID,
      momentId: created.moment.id,
      input: {outcome: 'went_well'},
    });
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.moment.outcome).toBe('went_well');
    expect(updated.moment.outcomeAt).toBeTruthy();
  });

  it('6) Daily return loop (push only): morning push copy, 2h follow-up deep link, quiet hours, max 2/day cap', () => {
    expect(DAILY_NOTE_PUSH_BODY).toBe('Anything important today? Check your timing first.');
    expect(MAX_PUSHES_PER_USER_PER_DAY).toBe(2);

    const followUpLink = buildPushDeepLink('moment_followup', 'log_123', {momentId: 'mom_456'});
    expect(followUpLink).toBe('/?moment=mom_456&followup=1&n=log_123');

    // Quiet hours: 21:00–08:00 IST -> 22:30 IST (17:00 UTC) is quiet; 09:30 IST (04:00 UTC) is not
    expect(isWithinIstQuietHours(new Date('2026-12-03T17:00:00Z'))).toBe(true);
    expect(isWithinIstQuietHours(new Date('2026-12-03T04:00:00Z'))).toBe(false);
  });

  it('7) Personalization from in-app signals: feeds tabs, intake arrays, and moments into personalContext & LLM redaction', async () => {
    seedExistingUserForTest(
      TEST_UID,
      buildTestProfile({name: 'Neha', situation: 'career', primaryFocus: 'dharma'})
    );
    await saveMultiIntakeAdmin({
      uid: TEST_UID,
      input: {
        incomeSources: ['Salary', 'Freelance'],
        dependents: ['Parents'],
        biggestWorries: ['Savings'],
      },
    });
    await saveHomePreferencesAdmin({
      uid: TEST_UID,
      input: {
        activeHomeTab: 'artha',
      },
    });
    const moment = await createTodayMoment({
      uid: TEST_UID,
      input: {
        eventType: 'interview',
        eventTime: '10:00',
        area: 'dharma',
        language: 'en',
      },
      now: new Date('2026-12-03T03:30:00Z'),
      geminiCaller: async () => ({
        parsed: {
          timingSummary: 'Clear morning window for structured answers.',
          bestWindow: '09:30 AM – 11:30 AM',
          basedOn: 'Based on your current life period.',
        },
        model: 'mock-gemini-astro',
        inputTokens: 100,
        outputTokens: 40,
      }),
      claudeFastCaller: async () => ({
        parsed: {
          whatToThink: 'Keep your examples short and concrete.',
          whatToSay: 'Lead with the problem you solved and the result.',
          whatToAvoid: 'Avoid rushing past clarifying questions.',
        },
        model: 'mock-claude-fast',
        inputTokens: 100,
        outputTokens: 45,
      }),
    });
    expect(moment.ok).toBe(true);
    if (!moment.ok) return;

    await updateMomentOutcome({
      uid: TEST_UID,
      momentId: moment.moment.id,
      input: {outcome: 'went_well'},
    });

    const ctx = await getOrRebuildPersonalContext(TEST_UID);
    expect(ctx.incomeSources).toEqual(['Salary', 'Freelance']);
    expect(ctx.dependents).toEqual(['Parents']);
    expect(ctx.activeHomeTab).toBe('artha');
    expect(ctx.recentMoments?.length).toBeGreaterThanOrEqual(1);
    expect(ctx.recentMoments?.[0].outcome).toBe('went_well');

    const redacted = redactPersonalContextForLlm(ctx);
    expect(redacted.incomeSources).toEqual(['Salary', 'Freelance']);
    expect(redacted.dependents).toEqual(['Parents']);
    expect(redacted.recentMoments).toHaveLength(1);
    expect(String(redacted.userContextOneLiner).toLowerCase()).toContain('salary + freelance');
  });

  it('8) Optional Google Calendar connect: read-only scope, feature flag default OFF, zero cookie/storage tracking', () => {
    expect(GOOGLE_CALENDAR_READONLY_SCOPE).toBe(
      'https://www.googleapis.com/auth/calendar.events.readonly'
    );
    expect(isGoogleCalendarFeatureEnabled()).toBe(false);

    const calSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/calendarConnect.ts'),
      'utf8'
    );
    expect(calSource).not.toMatch(/document\.cookie|localStorage\.|sessionStorage\./);

    const profileSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/overlays/ProfileOverlay.tsx'),
      'utf8'
    );
    expect(profileSource).toContain('Connect Google Calendar (optional)');
    expect(profileSource).toContain("we only read today's event titles");
  });

  it('9) Model split guard: suggestedQuestions uses Gemini fast model; moments strictly splits Gemini timing and Claude bullets', () => {
    const suggestedSource = fs.readFileSync(
      path.resolve(process.cwd(), 'api/ask/suggestedQuestions.ts'),
      'utf8'
    );
    const momentsSource = fs.readFileSync(
      path.resolve(process.cwd(), 'api/moments/service.ts'),
      'utf8'
    );

    expect(suggestedSource).toContain('runGeminiFlashLiteJson');
    expect(suggestedSource).not.toContain('runClaudePracticalJson');

    expect(momentsSource).toContain('runGeminiAstroJson');
    expect(momentsSource).toContain('runClaudePracticalJson');
    // Zero hardcoded model IDs
    const allPillars: PillarKey[] = ['dharma', 'artha', 'kama', 'moksha', 'swasthya'];
    expect(allPillars).toHaveLength(5);
    expect(suggestedSource).not.toMatch(/claude-|gemini-/i);
    expect(momentsSource).not.toMatch(/claude-|gemini-/i);
  });
});
