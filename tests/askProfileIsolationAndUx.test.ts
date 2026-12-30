import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {
  resetLaunchFlagOverridesForTest,
  setLaunchFlagOverridesForTest,
} from '../api/config/launchDefaults.ts';
import {buildRoutedChartPayload, routeAskReadingMethod} from '../api/ask/methodRouter.ts';
import {buildAskCacheKey, submitAskQuestion} from '../api/ask/service.ts';
import {computeChart} from '../api/chart/engine.ts';
import {computeTwelveMonthAreaWindows} from '../api/compass/rulesEngine.ts';
import {addFamilyMember} from '../api/family/service.ts';
import {
  filterAskRecordForProfile,
  getAskChartStripPrefix,
  getAskCreditStatus,
} from '../src/lib/askProfileHelpers.ts';
import {filterAsksForProfile} from '../src/lib/homeProfileHelpers.ts';
import {buildAskChatMessages} from '../src/lib/plainLanguage.ts';
import type {ChartInput} from '../src/types/chart.ts';
import type {AskRecord} from '../src/types/divtara.ts';
import type {UserBillingState} from '../src/types/v2BuildB.ts';

function makeAskRecord(overrides: Partial<AskRecord> & {id: string; question: string}): AskRecord {
  return {
    uid: 'qa_test_user',
    dateIst: '2026-12-15',
    normalizedQuestion: overrides.question.toLowerCase(),
    topic: 'career',
    offTopic: false,
    offTopicReason: null,
    countedAgainstQuota: true,
    redirectMessage: null,
    answer: {
      whatIsHappening: `Answer for ${overrides.question}`,
      oneThingToDo: 'Take one small step.',
      whatToWatch: 'Avoid rushing.',
      empathyLine: `Lead for ${overrides.question}`,
      timingAnswer: 'Good timing ahead.',
      basedOnLine: 'Based on chart.',
    },
    factIds: [],
    language: 'hinglish',
    source: 'gemini',
    createdAt: '2026-12-15T06:00:00.000Z',
    ...overrides,
  };
}

describe('Ask screen profile isolation, chart-driven sectors, labels, and credit nudge', () => {
  beforeEach(() => {
    setLaunchFlagOverridesForTest({PAYWALL_MODE: 'beta', TESTING_OPEN_REPORT: 'true'});
  });
  afterEach(() => {
    resetLaunchFlagOverridesForTest();
  });
  it('1) filters Ask threads strictly per profile (You, each member, Us two)', () => {
    const ownerAsk = makeAskRecord({
      id: 'ask_owner_1',
      question: 'Which sector should I work in?',
      forProfileId: 'self',
      forProfileName: 'You',
      createdAt: '2026-12-15T05:00:00.000Z',
    });
    const akankshaAsk = makeAskRecord({
      id: 'ask_akanksha_1',
      question: 'Which sector should Akanksha start a business in?',
      forProfileId: 'mem_akanksha',
      forProfileName: 'Akanksha Sharma',
      createdAt: '2026-12-15T05:10:00.000Z',
    });
    const coupleAsk = makeAskRecord({
      id: 'ask_couple_1',
      question: 'When is a good time for us to buy a house?',
      forProfileId: 'couple:mem_akanksha',
      forProfileName: 'Us two',
      createdAt: '2026-12-15T05:20:00.000Z',
    });
    const allHistory = [coupleAsk, akankshaAsk, ownerAsk];

    const selfMsgs = buildAskChatMessages({
      history: filterAsksForProfile(allHistory, 'self'),
      activeRecord: filterAskRecordForProfile(akankshaAsk, 'self'),
      pendingQuestion: null,
      asking: false,
    });
    expect(selfMsgs.filter((m) => m.role === 'user').map((m) => m.text)).toEqual([
      'Which sector should I work in?',
    ]);
    expect(selfMsgs.find((m) => m.role === 'assistant')?.record?.id).toBe('ask_owner_1');

    const akankshaMsgs = buildAskChatMessages({
      history: filterAsksForProfile(allHistory, 'mem_akanksha'),
      activeRecord: filterAskRecordForProfile(ownerAsk, 'mem_akanksha'),
      pendingQuestion: null,
      asking: false,
    });
    expect(akankshaMsgs.filter((m) => m.role === 'user').map((m) => m.text)).toEqual([
      'Which sector should Akanksha start a business in?',
    ]);
    expect(akankshaMsgs.find((m) => m.role === 'assistant')?.record?.id).toBe('ask_akanksha_1');

    const coupleMsgs = buildAskChatMessages({
      history: filterAsksForProfile(allHistory, 'couple:mem_akanksha'),
      activeRecord: filterAskRecordForProfile(ownerAsk, 'couple:mem_akanksha'),
      pendingQuestion: null,
      asking: false,
    });
    expect(coupleMsgs.filter((m) => m.role === 'user').map((m) => m.text)).toEqual([
      'When is a good time for us to buy a house?',
    ]);
    expect(coupleMsgs.find((m) => m.role === 'assistant')?.record?.id).toBe('ask_couple_1');

    // Empty member has clean empty thread (zero owner bleed!)
    const newMemberMsgs = buildAskChatMessages({
      history: filterAsksForProfile(allHistory, 'mem_rohan'),
      activeRecord: filterAskRecordForProfile(ownerAsk, 'mem_rohan'),
      pendingQuestion: null,
      asking: false,
    });
    expect(newMemberMsgs).toEqual([]);
  });

  it('2) keys buildAskCacheKey by profileId + chartHash + normalizedQuestion', () => {
    const kOwner = buildAskCacheKey({
      uid: 'qa_u1',
      dateIst: '2026-12-15',
      language: 'hinglish',
      normalizedQuestion: 'which sector should i work in',
      profileId: 'self',
      chartHash: 'chart_owner_aaa',
    });
    const kMember = buildAskCacheKey({
      uid: 'qa_u1',
      dateIst: '2026-12-15',
      language: 'hinglish',
      normalizedQuestion: 'which sector should i work in',
      profileId: 'mem_akanksha',
      chartHash: 'chart_member_bbb',
    });
    const kMemberDifferentChart = buildAskCacheKey({
      uid: 'qa_u1',
      dateIst: '2026-12-15',
      language: 'hinglish',
      normalizedQuestion: 'which sector should i work in',
      profileId: 'mem_akanksha',
      chartHash: 'chart_member_ccc',
    });

    expect(kOwner).toContain('profile=self');
    expect(kOwner).toContain('chart=chart_owner_aaa');
    expect(kMember).toContain('profile=mem_akanksha');
    expect(kMember).toContain('chart=chart_member_bbb');
    expect(kOwner).not.toBe(kMember);
    expect(kMember).not.toBe(kMemberDifferentChart);
  });

  it('3) derives genuinely different top career sectors for two different charts on the same question', () => {
    // Chart A: Libra Lagna (10th house Cancer ruled by Moon), Aries Moon in Bharani (Venus star)
    const chartAInput: ChartInput = {
      birthDate: '1991-04-16',
      birthTime: '19:15',
      timeConfidence: 'exact',
      lat: 28.6139,
      lng: 77.209,
      asOfDate: '2026-12-15',
    };
    // Chart B: Taurus/Aquarius/Capricorn career signature (Saturn/Mars/Mercury driven)
    const chartBInput: ChartInput = {
      birthDate: '1988-08-22',
      birthTime: '06:30',
      timeConfidence: 'exact',
      lat: 19.076,
      lng: 72.8777,
      asOfDate: '2026-12-15',
    };

    const chartA = computeChart(chartAInput, {includeTransits: false});
    const chartB = computeChart(chartBInput, {includeTransits: false});
    const now = new Date('2026-12-15T06:00:00.000Z');
    const question = 'Which sector should I work in?';
    const route = routeAskReadingMethod({
      question,
      intent: 'career_direction',
      pillar: 'dharma',
    });

    const payloadA = buildRoutedChartPayload({
      chart: chartA,
      route,
      userBackgroundText: question,
      now,
      language: 'en',
      question,
      twelveMonthTiming: computeTwelveMonthAreaWindows({chart: chartA, pillar: 'dharma', now}),
    });
    const payloadB = buildRoutedChartPayload({
      chart: chartB,
      route,
      userBackgroundText: question,
      now,
      language: 'en',
      question,
      twelveMonthTiming: computeTwelveMonthAreaWindows({chart: chartB, pillar: 'dharma', now}),
    });

    const topA = (payloadA.industrySignificationHints?.candidateIndustries ?? [])
      .slice(0, 3)
      .map((c) => c.industry);
    const topB = (payloadB.industrySignificationHints?.candidateIndustries ?? [])
      .slice(0, 3)
      .map((c) => c.industry);

    expect(topA.length).toBe(3);
    expect(topB.length).toBe(3);
    // Top sector lists must NOT be identical!
    expect(topA).not.toEqual(topB);
    expect(topA[0]).not.toBe(topB[0]);
  });

  it('4) strips ALL owner context (note, intakeAnswers, prior turns, personalContext) from member Ask prompt & never collides in cache', async () => {
    const uid = `qa_iso_${Date.now()}`;
    const ownerChartInput: ChartInput = {
      birthDate: '1988-08-22',
      birthTime: '06:30',
      timeConfidence: 'exact',
      lat: 19.076,
      lng: 72.8777,
    };

    const added = await addFamilyMember({
      uid,
      name: 'Akanksha Sharma',
      relation: 'partner',
      consent: true,
      birthDate: '1991-04-16',
      birthTime: '19:15',
      timeConfidence: 'exact',
      birthPlace: {
        city: 'Delhi',
        state: 'Delhi',
        country: 'India',
        lat: 28.6139,
        lng: 77.209,
        source: 'cities',
      },
    });
    const member = added.member;

    const capturedPrompts: Array<{forWho: string; astroPrompt: string; practicalPrompt: string}> = [];
    const ownerSecretMarker = 'OWNER_SECRET_BAIN_CONSULTING_HISTORY_991';
    const ownerIntakeMarker = 'OWNER_INTAKE_FINTECH_DIRECTOR_882';

    const makeMockAstroCaller = (forWho: string) => async (sys: string, usr: string) => {
      const fullPrompt = `${sys}\n${usr}`;
      capturedPrompts.push({forWho, astroPrompt: fullPrompt, practicalPrompt: ''});
      // Extract the first two candidate industries from the user prompt so the mock reflects real routed sectors
      const match = usr.match(/"candidateIndustries":\s*\[([\s\S]*?)\]/);
      const industries = match
        ? Array.from(match[1].matchAll(/"industry":\s*"([^"]+)"/g))
            .map((m) => m[1])
            .slice(0, 2)
        : ['Hospitality, wellness & lifestyle consumer brands', 'Food, nutrition, home & family-care businesses'];
      const ind1 = industries[0] ?? 'Hospitality, wellness & lifestyle consumer brands';
      const ind2 = industries[1] ?? 'Food, nutrition, home & family-care businesses';
      return {
        parsed: {
          empathyLine: `${ind1} aur ${ind2} is chart ke liye sabse strong sectors dikhte hain.`,
          timingAnswer: `In sectors mein independent founder ya brand-building role natural fit banata hai.`,
          basedOnLine: `10th house aur active period ke aadhar par.`,
          chartReading: `Chart ke 10th house aur Moon placement se ${ind1} aur ${ind2} clear trend dikhate hain.`,
          whyTiming: `Agle 6 mahine mein momentum steady dikhta hai.`,
          whatItMeansForYou: `${ind1} mein chhote pilot se shuruat karna practical rahega.`,
          whatToDoSteps: [
            {step: `${ind1} mein 3 real customer conversations is hafte karein.`, why: 'Direct market signal milega.'},
          ],
          watchOutFor: `Ek saath bade capital commitment se bachein.`,
          factIds: ['MOON_SIGN', 'DASHA_CURRENT_MD'],
        },
        model: 'gemini-test-mock',
        inputTokens: 100,
        outputTokens: 120,
      };
    };

    const makeMockPracticalCaller = (forWho: string) => async (sys: string, usr: string) => {
      const last = capturedPrompts.find((p) => p.forWho === forWho);
      if (last) last.practicalPrompt = `${sys}\n${usr}`;
      return {
        parsed: {
          practicalStep: 'Is hafte 3 potential customers se seedhi baat karke apna idea validate karein.',
        },
        model: 'gemini-test-mock',
        inputTokens: 50,
        outputTokens: 40,
      };
    };

    // Step A: Owner asks career sector question with rich owner note + intakeAnswers
    const ownerRes = await submitAskQuestion(
      {
        uid,
        question: 'Which sector should I work in?',
        situation: 'career',
        pillar: 'dharma',
        chartInput: ownerChartInput,
        forProfileId: 'self',
        note: ownerSecretMarker,
        intakeAnswers: {career_role: ownerIntakeMarker},
        language: 'hinglish',
      },
      {
        geminiAstroCaller: makeMockAstroCaller('owner'),
        claudePracticalCaller: makeMockPracticalCaller('owner'),
      }
    );
    expect(ownerRes.ask).toBeTruthy();
    expect(ownerRes.ask?.forProfileId).toBe('self');

    // Step B: Same question asked for Akanksha (even if stale owner note/intake were sent in payload!)
    const memberRes = await submitAskQuestion(
      {
        uid,
        question: 'Which sector should I work in?',
        situation: 'career',
        pillar: 'dharma',
        chartInput: ownerChartInput, // backend must ignore owner's chartInput and use Akanksha's chart
        forProfileId: member.id,
        note: ownerSecretMarker,
        intakeAnswers: {career_role: ownerIntakeMarker},
        language: 'hinglish',
      },
      {
        geminiAstroCaller: makeMockAstroCaller('member'),
        claudePracticalCaller: makeMockPracticalCaller('member'),
      }
    );

    expect(memberRes.cached).toBe(false);
    expect(memberRes.ask).toBeTruthy();
    expect(memberRes.ask?.forProfileId).toBe(member.id);
    expect(memberRes.ask?.forProfileName).toBe('Akanksha Sharma');

    const memberPrompt = capturedPrompts.find((p) => p.forWho === 'member');
    expect(memberPrompt).toBeTruthy();
    // ZERO owner note, ZERO owner intake, ZERO owner personalContext, ZERO owner prior turns in member prompt!
    expect(memberPrompt!.astroPrompt).not.toContain(ownerSecretMarker);
    expect(memberPrompt!.astroPrompt).not.toContain(ownerIntakeMarker);
    expect(memberPrompt!.astroPrompt).not.toContain('"previousConversationTurns"');
    expect(memberPrompt!.astroPrompt).not.toContain('"personalContext"');
    expect(memberPrompt!.astroPrompt).toContain('Akanksha Sharma');
    expect(memberPrompt!.practicalPrompt).not.toContain(ownerSecretMarker);

    // Cache keys must be strictly different
    expect(ownerRes.ask?.cacheKey).not.toBe(memberRes.ask?.cacheKey);
    // Answers must reflect different sectors!
    expect(ownerRes.ask?.answer?.empathyLine).not.toBe(memberRes.ask?.answer?.empathyLine);
    // Follow-ups for member should reference Akanksha, not generic owner
    const followUpsJoined = (memberRes.ask?.answer?.followUpItems ?? []).map((f) => f.question).join(' ');
    expect(followUpsJoined).toContain('Akanksha');
  });

  it('5) formats chart strip prefix cleanly for self, member, and couple across languages', () => {
    const members = [{id: 'mem_akanksha', name: 'Akanksha Sharma', relation: 'partner'}];

    // Self
    expect(getAskChartStripPrefix({language: 'en', forProfileId: 'self'})).toBe('Read from your chart');
    expect(getAskChartStripPrefix({language: 'hinglish', forProfileId: 'self'})).toBe('Aapki kundli se padha');
    expect(getAskChartStripPrefix({language: 'hi', forProfileId: 'self'})).toBe('आपकी कुंडली से पढ़ा');

    // Family member
    expect(
      getAskChartStripPrefix({
        language: 'en',
        forProfileId: 'mem_akanksha',
        forProfileName: 'Akanksha Sharma',
        familyMembers: members,
      })
    ).toBe("Read from Akanksha's chart");
    expect(
      getAskChartStripPrefix({
        language: 'hinglish',
        forProfileId: 'mem_akanksha',
        forProfileName: 'Akanksha Sharma',
        familyMembers: members,
      })
    ).toBe('Akanksha ki kundli se padha');
    expect(
      getAskChartStripPrefix({
        language: 'hi',
        forProfileId: 'mem_akanksha',
        forProfileName: 'Akanksha Sharma',
        familyMembers: members,
      })
    ).toBe('Akanksha की कुंडली से पढ़ा');

    // Couple ("Us two")
    expect(
      getAskChartStripPrefix({
        language: 'en',
        forProfileId: 'couple:mem_akanksha',
        ownerName: 'Ankit Sharma',
        familyMembers: members,
      })
    ).toBe("Read from Ankit & Akanksha's charts");
    expect(
      getAskChartStripPrefix({
        language: 'hinglish',
        forProfileId: 'couple:mem_akanksha',
        ownerName: 'Ankit Sharma',
        familyMembers: members,
      })
    ).toBe('Ankit aur Akanksha ki kundli se padha');
    expect(
      getAskChartStripPrefix({
        language: 'hi',
        forProfileId: 'couple:mem_akanksha',
        ownerName: 'Ankit Sharma',
        familyMembers: members,
      })
    ).toBe('Ankit और Akanksha की कुंडली से पढ़ा');
  });

  it('6) shows soft pricing nudge ONLY when credits <= 1 and gates zero-credit follow-up taps', () => {
    const baseBilling: UserBillingState = {
      uid: 'qa_u1',
      activeSubscription: 'free',
      subscriptionRenewsAt: null,
      questionCredits: 0,
      freeFirstQuestionUsed: false,
      creditsValidUntil: null,
      extraMemberSlots: 0,
      hasPaidAny: false,
      unlockedReports: {yearly: false, couple: false, nextMonth: false},
      unlocked90DayMap: false,
      bookings: [],
      purchases: [],
      updatedAt: '2026-12-15T06:00:00.000Z',
    };

    // 1 free question left -> low (<=1), show soft nudge, not out of credits yet
    expect(getAskCreditStatus({billingState: baseBilling})).toEqual({
      remainingCredits: 1,
      isSubscribed: false,
      shouldShowLowCreditNudge: true,
      isOutOfCredits: false,
      betaDailyCapHit: false,
    });

    // 0 credits left -> show soft nudge AND tapping paid follow-up opens pricing
    expect(
      getAskCreditStatus({
        billingState: {...baseBilling, freeFirstQuestionUsed: true, questionCredits: 0},
      })
    ).toEqual({
      remainingCredits: 0,
      isSubscribed: false,
      shouldShowLowCreditNudge: true,
      isOutOfCredits: true,
      betaDailyCapHit: false,
    });

    // 3 credits bought -> hide pricing nudge
    expect(
      getAskCreditStatus({
        billingState: {...baseBilling, freeFirstQuestionUsed: true, questionCredits: 3, hasPaidAny: true},
      })
    ).toEqual({
      remainingCredits: 3,
      isSubscribed: false,
      shouldShowLowCreditNudge: false,
      isOutOfCredits: false,
      betaDailyCapHit: false,
    });

    // Plus subscriber with 25 credits -> hide pricing nudge
    expect(
      getAskCreditStatus({
        billingState: {...baseBilling, activeSubscription: 'plus', questionCredits: 25, hasPaidAny: true},
      })
    ).toEqual({
      remainingCredits: 25,
      isSubscribed: true,
      shouldShowLowCreditNudge: false,
      isOutOfCredits: false,
      betaDailyCapHit: false,
    });
  });
});
