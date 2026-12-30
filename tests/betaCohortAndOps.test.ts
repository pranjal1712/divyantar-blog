import fs from 'fs';
import path from 'path';
import type {DecodedIdToken} from 'firebase-admin/auth';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {recordAskChipClick, resetAskChipClicksMemoryForTest} from '../api/ask/chipClicks.ts';
import {resetAsksMemoryForTest, submitAskQuestion} from '../api/ask/service.ts';
import {
  CSV_EXPORT_HEADERS,
  buildConsoleCsvExport,
  escapeCsvCell,
  getDashboardMetrics,
  listBetaTesters,
  maskPhoneForGuide,
  resetConsoleMemoryForTest,
  seedConsoleUserForTest,
} from '../api/console/service.ts';
import {resetDailyMemoryForTest} from '../api/daily/service.ts';
import {
  getAdminPhones,
  grantAdminRoleIfAllowed,
  isAdminToken,
  isGuideOrAdminToken,
  isPhoneInAdminPhones,
} from '../api/firebaseAdmin.ts';
import {resetOrdersMemoryForTest} from '../api/orders/service.ts';
import {resetReportFeedbackMemoryForTest, saveReportFeedback} from '../api/packs/reportFeedback.ts';
import {resetPacksMemoryForTest} from '../api/packs/service.ts';
import {
  FirestorePersistenceError,
  SHARED_TEST_PHONE,
  checkPhoneLoginEligibility,
  getStorageHealthSnapshot,
  handleFirestoreWriteError,
  isPublishedHost,
  resetStorageHealthCacheForTest,
} from '../api/storageHealth.ts';

function fakeToken(overrides: Partial<DecodedIdToken>): DecodedIdToken {
  return {
    aud: 'gen-lang-client-0045890588',
    auth_time: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 3600,
    firebase: {identities: {}, sign_in_provider: 'phone'},
    iat: Math.floor(Date.now() / 1000),
    iss: 'https://securetoken.google.com/gen-lang-client-0045890588',
    sub: overrides.uid ?? 'user_test_1',
    uid: overrides.uid ?? 'user_test_1',
    ...overrides,
  };
}

describe('ADMIN_PHONES automatic admin + guide role grant', () => {
  it('parses comma-separated E.164 and 10-digit Indian numbers into normalized E.164 set', () => {
    const phones = getAdminPhones('+919876543210, 9811112222, +91 98222 33333');
    expect(phones.has('+919876543210')).toBe(true);
    expect(phones.has('+919811112222')).toBe(true);
    expect(phones.has('+919822233333')).toBe(true);
    expect(isPhoneInAdminPhones('+919876543210', '+919876543210')).toBe(true);
    expect(isPhoneInAdminPhones('+919000000000', '+919876543210')).toBe(false);
  });

  it('recognizes ADMIN_PHONES inside isAdminToken and isGuideOrAdminToken immediately', () => {
    const adminToken = fakeToken({uid: 'admin_phone_1', phone_number: '+919876543210'});
    const normalToken = fakeToken({uid: 'tester_1', phone_number: '+919800000001'});

    expect(isAdminToken(adminToken, '+919876543210,+919811112222')).toBe(true);
    expect(isGuideOrAdminToken(adminToken, '+919876543210,+919811112222')).toBe(true);
    expect(isAdminToken(normalToken, '+919876543210,+919811112222')).toBe(false);
    expect(isGuideOrAdminToken(normalToken, '+919876543210,+919811112222')).toBe(false);
  });

  it('grants admin + guide custom claims and writes role docs for ADMIN_PHONES user, and skips non-listed users', async () => {
    const claimsWritten: Array<{uid: string; claims: Record<string, unknown>}> = [];
    const roleDocsWritten: Array<{uid: string; phone: string}> = [];

    const granted = await grantAdminRoleIfAllowed(
      fakeToken({uid: 'founder_uid', phone_number: '+919876543210'}),
      {
        adminPhonesRaw: '+919876543210',
        setClaimsFn: async (uid, claims) => {
          claimsWritten.push({uid, claims});
        },
        writeRoleDocsFn: async (uid, phone) => {
          roleDocsWritten.push({uid, phone});
        },
      }
    );

    expect(granted.matchedAdminPhone).toBe(true);
    expect(granted.role).toBe('admin');
    expect(granted.isAdmin).toBe(true);
    expect(granted.isGuide).toBe(true);
    expect(granted.claimsUpdated).toBe(true);
    expect(granted.firestoreUpdated).toBe(true);
    expect(granted.refreshTokenRequired).toBe(true);
    expect(claimsWritten).toEqual([
      {uid: 'founder_uid', claims: {role: 'admin', admin: true, guide: true}},
    ]);
    expect(roleDocsWritten).toEqual([{uid: 'founder_uid', phone: '+919876543210'}]);

    const denied = await grantAdminRoleIfAllowed(
      fakeToken({uid: 'regular_tester', phone_number: '+919800001111'}),
      {
        adminPhonesRaw: '+919876543210',
        setClaimsFn: async (uid, claims) => {
          claimsWritten.push({uid, claims});
        },
        writeRoleDocsFn: async (uid, phone) => {
          roleDocsWritten.push({uid, phone});
        },
      }
    );

    expect(denied.matchedAdminPhone).toBe(false);
    expect(denied.role).toBe('user');
    expect(denied.isAdmin).toBe(false);
    expect(denied.isGuide).toBe(false);
    expect(denied.claimsUpdated).toBe(false);
    expect(claimsWritten).toHaveLength(1);
  });
});

describe('Shared test phone (+919999999999) gating on published hosts', () => {
  it('blocks +919999999999 on published hosts when not in ADMIN_PHONES', () => {
    const onCustomDomain = checkPhoneLoginEligibility({
      phone: SHARED_TEST_PHONE,
      hostHeader: 'divtara.ai.studio',
      adminPhonesRaw: '+919876543210',
    });
    expect(onCustomDomain.allowed).toBe(false);
    expect(onCustomDomain.code).toBe('shared_test_number_blocked');

    const onRunApp = checkPhoneLoginEligibility({
      phone: '9999999999',
      hostHeader: 'divtara-live-12345.asia-south1.run.app',
      adminPhonesRaw: '',
    });
    expect(onRunApp.allowed).toBe(false);
    expect(onRunApp.code).toBe('shared_test_number_blocked');
  });

  it('allows +919999999999 on published hosts ONLY when explicitly in ADMIN_PHONES', () => {
    const allowedAdmin = checkPhoneLoginEligibility({
      phone: SHARED_TEST_PHONE,
      hostHeader: 'divtara.ai.studio',
      adminPhonesRaw: '+919876543210,+919999999999',
    });
    expect(allowedAdmin.allowed).toBe(true);
    expect(allowedAdmin.isAdminPhone).toBe(true);
  });

  it('allows +919999999999 on preview/dev hosts and allows real Indian mobile numbers on published hosts', () => {
    expect(
      checkPhoneLoginEligibility({
        phone: SHARED_TEST_PHONE,
        hostHeader: 'ais-dev-abc123.asia-southeast1.run.app',
        adminPhonesRaw: '',
      }).allowed
    ).toBe(true);

    expect(
      checkPhoneLoginEligibility({
        phone: SHARED_TEST_PHONE,
        hostHeader: 'localhost:3000',
        adminPhonesRaw: '',
      }).allowed
    ).toBe(true);

    const realTester = checkPhoneLoginEligibility({
      phone: '9876543210',
      hostHeader: 'divtara.ai.studio',
      adminPhonesRaw: '',
    });
    expect(realTester.allowed).toBe(true);
    expect(realTester.normalizedPhone).toBe('+919876543210');
  });
});

describe('GET /api/health & published-host persistence enforcement', () => {
  beforeEach(() => {
    resetStorageHealthCacheForTest();
  });

  it('returns exact health fields without personal data or instance metadata', async () => {
    const firestoreHealth = await getStorageHealthSnapshot({
      hostHeader: 'divtara.ai.studio',
      probeFn: async () => true,
    });
    expect(Object.keys(firestoreHealth).sort()).toEqual([
      'askLimit',
      'database',
      'databaseId',
      'isPreview',
      'migration',
      'project',
      'storageAlert',
      'storageMode',
      'testingOpenReport',
    ]);
    expect(firestoreHealth.storageMode).toBe('firestore');
    expect(firestoreHealth.storageAlert).toBeNull();
    expect(firestoreHealth.isPreview).toBe(false);
    expect(firestoreHealth.database).toBe('divyantar-prod');
    expect(firestoreHealth.databaseId).toBe('divyantar-prod');
    expect(firestoreHealth.migration.targetDatabaseId).toBe('divyantar-prod');
    expect(firestoreHealth.project).toBe('gen-lang-client-0045890588');
    expect(typeof firestoreHealth.testingOpenReport).toBe('boolean');
    expect(firestoreHealth.askLimit).toBeGreaterThanOrEqual(1);

    const memoryHealth = await getStorageHealthSnapshot({
      hostHeader: 'localhost:3000',
      probeFn: async () => false,
    });
    expect(memoryHealth.storageMode).toBe('memory');
    expect(memoryHealth.isPreview).toBe(true);
    expect(memoryHealth.storageAlert).toMatch(/storageMode="memory"/);

    const prodMemoryHealth = await getStorageHealthSnapshot({
      hostHeader: 'divtara.ai.studio',
      probeFn: async () => false,
    });
    expect(prodMemoryHealth.storageMode).toBe('memory');
    expect(prodMemoryHealth.isPreview).toBe(false);
    expect(prodMemoryHealth.storageAlert).toMatch(/ALERT:.*storageMode.*"memory"/);
  });

  it('throws FirestorePersistenceError (503) on published hosts instead of silent memory fallback', () => {
    expect(isPublishedHost('divtara.ai.studio')).toBe(true);
    expect(isPublishedHost('divtara-prod-xyz.a.run.app')).toBe(true);
    expect(isPublishedHost('ais-dev-xyz.a.run.app')).toBe(false);
    expect(isPublishedHost('ais-pre-xyz.a.run.app')).toBe(false);
    expect(isPublishedHost('localhost:3000')).toBe(false);

    let thrown: unknown = null;
    try {
      handleFirestoreWriteError('packs.set', new Error('PERMISSION_DENIED'), 'divtara.ai.studio');
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(FirestorePersistenceError);
    expect((thrown as FirestorePersistenceError).statusCode).toBe(503);
    expect((thrown as FirestorePersistenceError).message).toBe("Couldn't save, try again");

    expect(() =>
      handleFirestoreWriteError(
        'packs.set',
        new Error('PERMISSION_DENIED'),
        'ais-dev-abc123.a.run.app'
      )
    ).not.toThrow();
  });
});

describe('Beta testers view, phone masking, cohort summary & CSV exports', () => {
  beforeEach(() => {
    resetConsoleMemoryForTest();
    resetReportFeedbackMemoryForTest();
    resetAsksMemoryForTest();
    resetAskChipClicksMemoryForTest();
    resetDailyMemoryForTest();
    resetPacksMemoryForTest();
    resetOrdersMemoryForTest();
  });

  afterEach(() => {
    resetConsoleMemoryForTest();
    resetReportFeedbackMemoryForTest();
    resetAsksMemoryForTest();
    resetAskChipClicksMemoryForTest();
  });

  it('masks tester phones except last 4 digits for guides and keeps full phones for admins', async () => {
    expect(maskPhoneForGuide('+919876543210')).toBe('••••••3210');

    seedConsoleUserForTest({
      uid: 'beta_u1',
      name: 'Meera Nair',
      phone: '+919876543210',
      birthPlace: {city: 'Bengaluru', state: 'Karnataka', country: 'India'},
      situation: 'career',
      language: 'en',
      cohort: 'beta-1',
      testerSince: '2026-11-28T06:00:00.000Z',
      onboardingCompleted: true,
      intakeAnswers: {current_role: 'PM · 4 yrs'},
      createdAt: '2026-11-28T06:00:00.000Z',
      updatedAt: '2026-11-28T06:30:00.000Z',
    });

    seedConsoleUserForTest({
      uid: 'beta_u2',
      name: 'Rohan Sharma',
      phone: '+919811114455',
      birthPlace: {city: 'Pune', state: 'Maharashtra', country: 'India'},
      situation: 'love',
      language: 'hinglish',
      cohort: 'beta-1',
      testerSince: '2026-11-28T07:00:00.000Z',
      onboardingCompleted: false,
      createdAt: '2026-11-28T07:00:00.000Z',
      updatedAt: '2026-11-28T07:10:00.000Z',
    });

    await saveReportFeedback({
      uid: 'beta_u1',
      packId: 'pack_beta_1',
      section: 'what_is_happening',
      rating: 'accurate',
      comment: '=Spot on about my notice period',
    });
    await saveReportFeedback({
      uid: 'beta_u1',
      packId: 'pack_beta_1',
      section: 'seven_day_plan',
      rating: 'partly',
      comment: 'Day 3 felt rushed',
    });

    await submitAskQuestion(
      {
        uid: 'beta_u1',
        question: 'Should I switch jobs this quarter?',
        situation: 'career',
        contextAnswers: [0, 1, 0],
        language: 'en',
      },
      {
        geminiAstroCaller: async () => ({
          parsed: {
            empathyLine:
              'You are weighing a move after four years in your current product role and want steadier terms.',
            timingAnswer:
              'Your current timing favours steady preparation and written comparisons over rushing into a switch (medium confidence).',
            basedOnLine: 'Based on your birth chart and 12-month Career & Work timing.',
            factIds: [],
          },
          model: 'gemini-4-hydrogen',
        }),
        claudePracticalCaller: async () => ({
          parsed: {
            practicalStep: 'Write down your 3 non-negotiable role terms before comparing options.',
          },
          model: 'claude-sonnet-5-5',
        }),
      }
    );

    await recordAskChipClick({
      uid: 'beta_u1',
      chipId: 'ask_career_1',
      chipText: 'Should I switch jobs this quarter?',
      topic: 'career',
      situation: 'career',
      ageBand: '25-34',
      language: 'en',
    });

    const guideView = await listBetaTesters({isAdmin: false});
    expect(guideView.phoneMasked).toBe(true);
    expect(guideView.total).toBe(2);
    const meeraGuide = guideView.testers.find((t) => t.uid === 'beta_u1');
    expect(meeraGuide?.phone).toBe('••••••3210');
    expect(meeraGuide?.intakeFilled).toBe(true);
    expect(meeraGuide?.reportOpened).toBe(true);
    expect(meeraGuide?.ratingsSummary.accurate).toBe(1);
    expect(meeraGuide?.ratingsSummary.partly).toBe(1);
    expect(meeraGuide?.asksCount).toBe(1);

    const adminView = await listBetaTesters({isAdmin: true, situation: 'career', rating: 'accurate'});
    expect(adminView.phoneMasked).toBe(false);
    expect(adminView.total).toBe(1);
    expect(adminView.testers[0].phone).toBe('+919876543210');

    const hinglishOnly = await listBetaTesters({isAdmin: true, language: 'hinglish'});
    expect(hinglishOnly.total).toBe(1);
    expect(hinglishOnly.testers[0].uid).toBe('beta_u2');

    // Cohort summary on dashboard
    const dashboard = await getDashboardMetrics(new Date('2026-11-28T10:00:00.000Z'));
    expect(dashboard.cohortSummary?.testersSignedUp).toBe(2);
    expect(dashboard.cohortSummary?.onboardingCompletedPct).toBe(50);
    expect(dashboard.cohortSummary?.intakeFilledPct).toBe(50);
    const happeningAccuracy = dashboard.cohortSummary?.sectionAccuracy.find(
      (s) => s.section === 'what_is_happening'
    );
    expect(happeningAccuracy?.accuratePct).toBe(100);
    expect(dashboard.cohortSummary?.topQuestions[0]?.question).toBe(
      'Should I switch jobs this quarter?'
    );
    const enSplit = dashboard.cohortSummary?.languageSplit.find((l) => l.language === 'en');
    const hinglishSplit = dashboard.cohortSummary?.languageSplit.find(
      (l) => l.language === 'hinglish'
    );
    expect(enSplit?.pct).toBe(50);
    expect(hinglishSplit?.pct).toBe(50);

    // CSV exports: verify headers, row counts, masking, and formula-injection neutralization
    const testersCsvGuide = await buildConsoleCsvExport('testers', {isAdmin: false});
    const testersHeader = testersCsvGuide.csv.split('\n')[0].split(',');
    expect(testersHeader).toEqual([...CSV_EXPORT_HEADERS.testers]);
    expect(testersCsvGuide.csv).toContain('••••••3210');
    expect(testersCsvGuide.csv).not.toContain('+919876543210');

    const feedbackCsv = await buildConsoleCsvExport('reportFeedback', {isAdmin: true});
    expect(feedbackCsv.csv.split('\n')[0].split(',')).toEqual([...CSV_EXPORT_HEADERS.reportFeedback]);
    expect(feedbackCsv.rowCount).toBe(2);
    // Formula starter '=' in comment neutralized with leading apostrophe
    expect(feedbackCsv.csv).toContain("'=Spot on about my notice period");

    const asksCsv = await buildConsoleCsvExport('asks', {isAdmin: true});
    expect(asksCsv.csv.split('\n')[0].split(',')).toEqual([...CSV_EXPORT_HEADERS.asks]);
    expect(asksCsv.rowCount).toBe(1);
    expect(asksCsv.csv).toContain('Should I switch jobs this quarter?');

    const chipClicksCsv = await buildConsoleCsvExport('askChipClicks', {isAdmin: true});
    expect(chipClicksCsv.csv.split('\n')[0].split(',')).toEqual([
      ...CSV_EXPORT_HEADERS.askChipClicks,
    ]);
    expect(chipClicksCsv.rowCount).toBe(1);
    expect(chipClicksCsv.csv).toContain('ask_career_1');

    // Direct escapeCsvCell formula neutralization checks
    expect(escapeCsvCell('=1+1')).toBe("'=1+1");
    expect(escapeCsvCell('+919876543210')).toBe("'+919876543210");
    expect(escapeCsvCell('@SUM(A1)')).toBe("'@SUM(A1)");
  });

  it('firestore.rules allows optional cohort and testerSince on users/{uid} create and blocks owner tampering on update', () => {
    const rules = fs.readFileSync(path.resolve(__dirname, '../firestore.rules'), 'utf8');
    expect(rules).toContain("'cohort', 'testerSince'");
    expect(rules).toContain("(!('testerSince' in incoming()) || incoming().testerSince == request.time)");
    // Owner affectedKeys whitelist must NOT contain cohort or testerSince
    const ownerUpdateBlock = rules.slice(
      rules.indexOf("isOwner(uid)\n            && incoming().phone == existing().phone"),
      rules.indexOf('|| isAdmin()')
    );
    expect(ownerUpdateBlock).not.toContain("'cohort'");
    expect(ownerUpdateBlock).not.toContain("'testerSince'");
  });
});
