import {beforeEach, describe, expect, it} from 'vitest';
import {
  getAvgCostPerQuestionINR,
  recordAskQuestionCost,
  resetAskCostRollingMemoryForTests,
} from '../api/ai/costControl.ts';
import {
  resetAsksMemoryForTest,
  submitAskQuestion,
  submitFreeFollowUp,
} from '../api/ask/service.ts';
import {
  resetLaunchFlagOverridesForTest,
  setLaunchFlagOverridesForTest,
} from '../api/config/launchDefaults.ts';
import {
  changeUserPhoneAdmin,
  MAX_BIRTH_CORRECTIONS_PER_MONTH,
  resetOnboardingMemoryForTest,
  saveLanguageAdmin,
  saveOnboardingIntakeAdmin,
} from '../api/onboarding/service.ts';
import {
  COUNTRY_DIAL_CODES,
  computeProfileCompleteness,
  formatDdmmyyyyAutoSlash,
  isoToDdmmyyyy,
  normalizePhoneNumber,
  parseDdmmyyyyToIso,
  validateProfileFields,
} from '../src/lib/validation.ts';

const SAMPLE_PLACE = {
  city: 'Bengaluru',
  state: 'Karnataka',
  country: 'India',
  lat: 12.9716,
  lng: 77.5946,
  source: 'cities' as const,
};

const SAMPLE_CHART_INPUT = {
  birthDate: '1993-08-14',
  birthTime: '09:30',
  timeConfidence: 'exact' as const,
  lat: 12.9716,
  lng: 77.5946,
};

describe('Divyantar v2 Build A — Onboarding, Edit Profile, Elaborate Answers, Follow-Ups & Cost', () => {
  beforeEach(() => {
    resetAsksMemoryForTest();
    resetOnboardingMemoryForTest();
    resetAskCostRollingMemoryForTests();
  });

  it('supports 10 country dial codes, DD/MM/YYYY auto-slash, and removes the 18+ minimum age gate', async () => {
    expect(COUNTRY_DIAL_CODES.length).toBeGreaterThanOrEqual(10);
    expect(COUNTRY_DIAL_CODES[0].code).toBe('+91');
    expect(normalizePhoneNumber('9876543210', '+91')).toBe('+919876543210');
    expect(normalizePhoneNumber('501234567', '+971')).toBe('+971501234567');

    expect(formatDdmmyyyyAutoSlash('14081993')).toBe('14/08/1993');
    expect(parseDdmmyyyyToIso('14/08/1993')).toBe('1993-08-14');
    expect(isoToDdmmyyyy('1993-08-14')).toBe('14/08/1993');

    // A 14-year-old birth date must now pass client + server validation (no 18+ age gate)
    const youngDob = '2012-05-10';
    const clientCheck = validateProfileFields({
      name: 'Aarav',
      birthDate: youngDob,
      birthTime: null,
      timeConfidence: 'unknown',
      birthPlace: SAMPLE_PLACE,
      situation: 'career',
      contextAnswers: [0, 0, 0],
      note: '',
      language: 'hinglish',
    });
    expect(clientCheck.ok).toBe(true);

    const serverRes = await saveOnboardingIntakeAdmin({
      uid: 'qa_v2_young_user',
      phoneFromToken: '+919876500001',
      markOnboardingCompleted: true,
      input: {
        name: 'Aarav',
        birthDate: youngDob,
        birthTime: null,
        timeConfidence: 'unknown',
        birthPlace: SAMPLE_PLACE,
        language: 'hinglish',
      },
    });
    expect(serverRes.ok).toBe(true);

    // Future date is still rejected
    const futureCheck = validateProfileFields({
      name: 'Aarav',
      birthDate: '2099-01-01',
      birthTime: null,
      timeConfidence: 'unknown',
      birthPlace: SAMPLE_PLACE,
      situation: 'career',
      contextAnswers: [0, 0, 0],
      note: '',
    });
    expect(futureCheck.ok).toBe(false);
  });

  it('persists optional Edit Profile fields, computes completeness %, enforces max 2 birth edits/month, and supports OTP phone change', async () => {
    const uid = 'qa_v2_edit_profile_user';
    const fixedNow = new Date('2026-08-10T06:00:00.000Z');

    // Initial onboarding save
    const init = await saveOnboardingIntakeAdmin({
      uid,
      phoneFromToken: '+919811122233',
      markOnboardingCompleted: true,
      now: fixedNow,
      input: {
        name: 'Meera',
        birthDate: '1994-04-12',
        birthTime: '08:15',
        timeConfidence: 'exact',
        birthPlace: SAMPLE_PLACE,
        language: 'en',
      },
    });
    expect(init.ok).toBe(true);
    if (!init.ok) return;
    const baseCompleteness = init.profile.profileCompletenessPct ?? 0;
    expect(baseCompleteness).toBeGreaterThanOrEqual(45);
    expect(baseCompleteness).toBeLessThan(80);

    // Optional fields save (does NOT consume birth-edit quota)
    const optSave = await saveOnboardingIntakeAdmin({
      uid,
      markOnboardingCompleted: false,
      now: fixedNow,
      input: {
        name: 'Meera Sharma',
        birthDate: '1994-04-12',
        birthTime: '08:15',
        timeConfidence: 'exact',
        birthPlace: SAMPLE_PLACE,
        gender: 'female',
        relationshipStatus: 'married',
        occupation: 'Product Manager',
        currentCity: 'Pune',
        email: 'meera@example.com',
        language: 'hi',
        dailyReportTime: '07:30',
      },
    });
    expect(optSave.ok).toBe(true);
    if (!optSave.ok) return;
    expect(optSave.profile.gender).toBe('female');
    expect(optSave.profile.relationshipStatus).toBe('married');
    expect(optSave.profile.occupation).toBe('Product Manager');
    expect(optSave.profile.currentCity).toBe('Pune');
    expect(optSave.profile.email).toBe('meera@example.com');
    expect(optSave.profile.dailyReportTime).toBe('07:30');
    expect(optSave.profile.birthCorrectionsThisMonth).toBe(0);
    expect(optSave.profile.profileCompletenessPct).toBe(100);
    expect(
      computeProfileCompleteness({
        name: optSave.profile.name,
        phone: optSave.profile.phone,
        birthDate: optSave.profile.birthDate,
        birthTime: optSave.profile.birthTime,
        timeConfidence: optSave.profile.timeConfidence,
        birthPlace: optSave.profile.birthPlace,
        gender: optSave.profile.gender,
        relationshipStatus: optSave.profile.relationshipStatus,
        occupation: optSave.profile.occupation,
        currentCity: optSave.profile.currentCity,
        email: optSave.profile.email,
        language: optSave.profile.language,
        dailyReportTime: optSave.profile.dailyReportTime,
      })
    ).toBe(100);

    // Birth edit #1 in August 2026 -> succeeds
    const edit1 = await saveOnboardingIntakeAdmin({
      uid,
      markOnboardingCompleted: false,
      now: fixedNow,
      input: {
        name: 'Meera Sharma',
        birthDate: '1994-04-13',
        birthTime: '08:15',
        timeConfidence: 'exact',
        birthPlace: SAMPLE_PLACE,
        language: 'hi',
      },
    });
    expect(edit1.ok).toBe(true);
    if (edit1.ok) expect(edit1.profile.birthCorrectionsThisMonth).toBe(1);

    // Birth edit #2 in August 2026 -> succeeds
    const edit2 = await saveOnboardingIntakeAdmin({
      uid,
      markOnboardingCompleted: false,
      now: fixedNow,
      input: {
        name: 'Meera Sharma',
        birthDate: '1994-04-14',
        birthTime: '09:00',
        timeConfidence: 'exact',
        birthPlace: SAMPLE_PLACE,
        language: 'hi',
      },
    });
    expect(edit2.ok).toBe(true);
    if (edit2.ok) expect(edit2.profile.birthCorrectionsThisMonth).toBe(MAX_BIRTH_CORRECTIONS_PER_MONTH);

    // Birth edit #3 in SAME month -> rejected (max 2/month)
    const edit3 = await saveOnboardingIntakeAdmin({
      uid,
      markOnboardingCompleted: false,
      now: fixedNow,
      input: {
        name: 'Meera Sharma',
        birthDate: '1994-04-15',
        birthTime: '09:00',
        timeConfidence: 'exact',
        birthPlace: SAMPLE_PLACE,
        language: 'hi',
      },
    });
    expect(edit3.ok).toBe(false);
    if (!edit3.ok) {
      expect(edit3.statusCode).toBe(400);
      expect(edit3.error).toMatch(/2 times per calendar month/i);
    }

    // Non-birth edit (e.g. occupation change) STILL succeeds even at 2/2 birth edits
    const nonBirthEdit = await saveOnboardingIntakeAdmin({
      uid,
      markOnboardingCompleted: false,
      now: fixedNow,
      input: {
        name: 'Meera Sharma',
        birthDate: '1994-04-14',
        birthTime: '09:00',
        timeConfidence: 'exact',
        birthPlace: SAMPLE_PLACE,
        occupation: 'Founder',
        language: 'hi',
      },
    });
    expect(nonBirthEdit.ok).toBe(true);

    // In live SMS mode, static 123456 phone change is blocked for real users
    const blockedInLiveSms = await changeUserPhoneAdmin({
      uid,
      phone: '9899988877',
      code: '123456',
      defaultDialCode: '+91',
      now: fixedNow,
    });
    expect(blockedInLiveSms.ok).toBe(false);

    // Phone change via OTP 123456 works only when AUTH_MODE is fixed_code
    setLaunchFlagOverridesForTest({AUTH_MODE: 'fixed_code'});
    try {
      const badOtp = await changeUserPhoneAdmin({
        uid,
        phone: '9899988877',
        code: '000000',
        defaultDialCode: '+91',
        now: fixedNow,
      });
      expect(badOtp.ok).toBe(false);

      const goodOtp = await changeUserPhoneAdmin({
        uid,
        phone: '9899988877',
        code: '123456',
        defaultDialCode: '+91',
        now: fixedNow,
      });
      expect(goodOtp.ok).toBe(true);
      if (goodOtp.ok) {
        expect(goodOtp.phone).toBe('+919899988877');
      }
    } finally {
      resetLaunchFlagOverridesForTest();
    }

    // Language persistence save
    const langRes = await saveLanguageAdmin({uid, language: 'hinglish', now: fixedNow});
    expect(langRes.ok).toBe(true);
    expect(langRes.language).toBe('hinglish');
  });

  it('produces an elaborate 6-section answer with balanceScale on choice_between and supports 0-quota free follow-up', async () => {
    const uid = 'qa_v2_ask_elaborate';
    const res = await submitAskQuestion(
      {
        uid,
        question: 'Should I keep my job or start a business right now?',
        situation: 'career',
        pillar: 'dharma',
        chartInput: SAMPLE_CHART_INPUT,
        language: 'hinglish',
      },
      {
        enforceFreePaywall: true,
        geminiAstroCaller: async () => ({
          model: 'gemini-4-hydrogen',
          inputTokens: 900,
          outputTokens: 320,
          parsed: {
            empathyLine: 'Abhi job keep karna zyada strong option hai; business side-pilot se test karein.',
            timingAnswer: 'Agle 90 din preparation aur runway build karne ke liye better hain, bada shift agle achhe window mein plan karein.',
            basedOnLine: 'Based on your Moon sign, 10th house strength, and current life period timing.',
            factIds: ['MOON_SIGN', 'DASHA_CURRENT_MD'],
          },
        }),
        claudePracticalCaller: async () => ({
          model: 'claude-haiku-5-5',
          inputTokens: 210,
          outputTokens: 60,
          parsed: {
            practicalStep: 'Is hafte apna 6-month savings runway aur 3 potential business clients list karke weekend pilot test karein.',
            evidenceId: null,
          },
        }),
      }
    );

    expect(res.quotaExceeded).toBe(false);
    expect(res.ask).not.toBeNull();
    const ans = res.ask!.answer!;
    expect(ans.chartStripSummary).toBeTruthy();
    expect(ans.elaborateSections).toBeDefined();
    expect(ans.elaborateSections!.directAnswer.length).toBeGreaterThan(25);
    expect(ans.elaborateSections!.chartReading.length).toBeGreaterThan(40);
    expect(ans.elaborateSections!.whyTiming.length).toBeGreaterThan(40);
    expect(ans.elaborateSections!.whatItMeansForYou.length).toBeGreaterThan(30);
    expect(ans.elaborateSections!.whatToDoSteps.length).toBeGreaterThanOrEqual(2);
    expect(ans.elaborateSections!.watchOutFor.length).toBeGreaterThan(20);

    // Combined elaborate answer should be rich (around 200-500 words)
    const combinedText = [
      ans.elaborateSections!.directAnswer,
      ans.elaborateSections!.chartReading,
      ans.elaborateSections!.whyTiming,
      ans.elaborateSections!.whatItMeansForYou,
      ...ans.elaborateSections!.whatToDoSteps.map((s) => `${s.step} ${s.why}`),
      ans.elaborateSections!.watchOutFor,
    ].join(' ');
    const wordCount = combinedText.trim().split(/\s+/).length;
    expect(wordCount).toBeGreaterThanOrEqual(180);
    expect(wordCount).toBeLessThanOrEqual(520);

    // Compact kundliAadhar + colorTimeline + balanceScale + followUpItems + lockedTeaser
    expect(ans.kundliAadhar?.summaryLine).toBeTruthy();
    expect(ans.kundliAadhar?.rows.length).toBeGreaterThanOrEqual(3);
    expect(ans.colorTimeline && ans.colorTimeline.length).toBeGreaterThanOrEqual(1);
    expect(ans.balanceScale).toBeTruthy();
    expect(ans.balanceScale?.lines.suraksha).toBeTruthy();
    expect(ans.balanceScale?.lines.balanced).toBeTruthy();
    expect(ans.balanceScale?.lines.growth).toBeTruthy();
    expect(ans.followUpItems && ans.followUpItems.length).toBeGreaterThanOrEqual(3);
    expect(ans.followUpItems?.[0]?.isFree).toBe(true);
    expect(ans.followUpItems?.[1]?.isFree).toBe(false);
    expect(ans.lockedTeaser?.ctaLabel).toContain('₹199');

    const usedBeforeFollowUp = res.state.usedToday;
    let fastCallerCalled = false;
    const fuRes = await submitFreeFollowUp(
      {
        uid,
        askId: res.ask!.id,
        followUpQuestion: ans.followUpItems![0].question,
        language: 'hinglish',
      },
      {
        geminiFastCaller: async () => {
          fastCallerCalled = true;
          return {
            parsed: {
              reply:
                'Is hafte apna 6-month runway aur top 3 side-business skills likh kar test karein; job chhodne ka bada kadam agle achhe window mein lein.',
            },
            model: 'gemini-3.1-flash-lite',
            inputTokens: 140,
            outputTokens: 38,
          };
        },
      }
    );
    expect(fuRes.ok).toBe(true);
    expect(fuRes.quotaUsed).toBe(false);
    expect(fastCallerCalled).toBe(true);
    expect(fuRes.reply?.model).toContain('flash-lite');
    expect(fuRes.reply?.reply).toContain('runway');

    // Verify safety interception works on free follow-up too
    const safetyFu = await submitFreeFollowUp({
      uid,
      askId: res.ask!.id,
      followUpQuestion: 'I feel hopeless and want to end my life',
      language: 'en',
    });
    expect(safetyFu.safetyIntercepted).toBe(true);
    expect(safetyFu.quotaUsed).toBe(false);
    expect(usedBeforeFollowUp).toBe(1);
  });

  it('tracks avgCostPerQuestionINR excluding qa_ UIDs and stays under ₹3 per question', async () => {
    // QA UID must be excluded
    recordAskQuestionCost({
      uid: 'qa_test_user_99',
      dateIst: '2026-08-10',
      calls: [{model: 'gemini-4-hydrogen', inputTokens: 1000, outputTokens: 800}],
    });
    expect(await getAvgCostPerQuestionINR(100)).toBe(0);

    // Real UID is included and stays far below ₹3
    const realCost = recordAskQuestionCost({
      uid: 'real_user_beta_1',
      dateIst: '2026-08-10',
      calls: [
        {model: 'gemini-3.1-flash-lite', inputTokens: 250, outputTokens: 60},
        {model: 'gemini-4-hydrogen', inputTokens: 1100, outputTokens: 650},
        {model: 'claude-haiku-5-5', inputTokens: 240, outputTokens: 120},
      ],
    });
    expect(realCost.totalCostInr).toBeLessThan(3);
    const avg = await getAvgCostPerQuestionINR(100);
    expect(avg).toBeGreaterThan(0);
    expect(avg).toBeLessThan(3);
  });
});
