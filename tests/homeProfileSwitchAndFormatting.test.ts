import {beforeEach, describe, expect, it} from 'vitest';
import {
  SELECTED_PROFILE_STORAGE_KEY,
  filterAsksForProfile,
  formatBestTogetherDays,
  formatSingleBestTogetherDay,
  hasMemberBirthDetails,
  normalizeSingleProfileId,
  readStoredSelectedProfileId,
  resolveSelectedProfileView,
  safeRenderText,
  writeStoredSelectedProfileId,
} from '../src/lib/homeProfileHelpers.ts';
import type {AskRecord} from '../src/types/dailyAsk.ts';
import type {ChartResult} from '../src/types/divtara.ts';
import type {FamilyMemberRecord} from '../src/types/v2BuildB.ts';
import {addFamilyMember, resetFamilyMemoryForTest} from '../api/family/service.ts';
import {
  resetOnboardingMemoryForTest,
  seedExistingUserForTest,
} from '../api/onboarding/service.ts';
import {
  getDailyReport,
  getDishaForProfile,
  resetReportsMemoryForTest,
} from '../api/reports/service.ts';
import {purchaseBillingItemSimulated} from '../api/billing/service.ts';
import type {FirestoreUserProfile} from '../src/types/divtara.ts';

const OWNER_CHART: ChartResult = {
  ascendant: {sign: 'Taurus', signIndex: 1, degree: 12.4, house: 1},
  planets: {
    Moon: {
      sign: 'Leo',
      signIndex: 4,
      degree: 18.2,
      house: 4,
      nakshatra: {name: 'Purva Phalguni', pada: 2, lord: 'Venus'},
    },
  },
  moonNakshatra: {name: 'Purva Phalguni', pada: 2, lord: 'Venus'},
  dasha: {
    currentMahadasha: {lord: 'Saturn', startDate: '2020-01-01', endDate: '2039-01-01'},
    currentAntardasha: {lord: 'Mercury', startDate: '2025-06-01', endDate: '2028-02-01'},
  },
} as unknown as ChartResult;

const MEMBER_AKANKSHA: FamilyMemberRecord = {
  id: 'mem_akanksha',
  uid: 'qa_home_prof_user',
  relation: 'partner',
  name: 'Akanksha',
  birthDate: '1994-11-12',
  birthTime: '08:15',
  timeConfidence: 'exact',
  birthPlace: {
    city: 'Jaipur',
    state: 'Rajasthan',
    country: 'India',
    lat: 26.9124,
    lng: 75.7873,
    source: 'cities',
  },
  consent: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  lockedAt: '2026-01-02T00:00:00.000Z',
  removedAt: null,
  slotCooldownUntil: null,
  chartSummary: {
    ascendantSign: 'Scorpio',
    moonSign: 'Aquarius',
    moonNakshatra: 'Shatabhisha',
    dashaLabel: 'Jupiter–Venus',
  },
};

const MEMBER_UNKNOWN_TIME: FamilyMemberRecord = {
  ...MEMBER_AKANKSHA,
  id: 'mem_rohan',
  name: 'Rohan',
  birthTime: null,
  timeConfidence: 'unknown',
  chartSummary: {
    ascendantSign: 'Aries', // even if stale ascendant existed, must be hidden when timeConfidence === 'unknown'
    moonSign: 'Capricorn',
    moonNakshatra: 'Shravana',
    dashaLabel: 'Moon–Mars',
  },
};

const MEMBER_NO_BIRTH_DETAILS: FamilyMemberRecord = {
  ...MEMBER_AKANKSHA,
  id: 'mem_incomplete',
  name: 'Meera',
  birthDate: '',
  birthPlace: {
    city: '',
    state: '',
    country: 'India',
    lat: Number.NaN,
    lng: Number.NaN,
    source: 'cities',
  },
  chartSummary: undefined,
};

describe('Parivaar Best Days Together formatting & [object Object] guard', () => {
  const sampleBestDays = [
    {dateIst: '2026-12-20', dateShort: '20 Dec', weekdayShort: 'Sat', note: 'Clear alignment'},
    {dateIst: '2026-12-22', dateShort: '22 Dec', weekdayShort: 'Mon', note: 'Warm conversations'},
    {dateIst: '2026-12-25', dateShort: '25 Dec', weekdayShort: 'Thu', note: 'Family harmony'},
    {dateIst: '2026-12-28', dateShort: '28 Dec', weekdayShort: 'Sun', note: 'Extra'},
  ];

  it('formats bestDaysTogether objects cleanly in English and Hinglish (never [object Object])', () => {
    const en = formatBestTogetherDays(sampleBestDays, 'en', 3);
    const hinglish = formatBestTogetherDays(sampleBestDays, 'hinglish', 3);
    expect(en).toBe('Sat 20 Dec, Mon 22 Dec, Thu 25 Dec');
    expect(hinglish).toBe('Sat 20 Dec, Mon 22 Dec, Thu 25 Dec');
    expect(en).not.toContain('[object Object]');
  });

  it('localizes bestDaysTogether cleanly in Hindi', () => {
    const hi = formatBestTogetherDays(sampleBestDays, 'hi', 3);
    expect(hi).toBe('शनि 20 दिस, सोम 22 दिस, गुरु 25 दिस');
    expect(hi).not.toContain('[object Object]');
  });

  it('handles single object or string items safely', () => {
    expect(formatSingleBestTogetherDay('16 Jan', 'hinglish')).toBe('16 Jan');
    expect(formatSingleBestTogetherDay({dateIst: '2026-12-20'}, 'en')).toContain('20 Dec');
    expect(safeRenderText({name: 'Rohini', pada: 1})).toBe('Rohini');
    expect(safeRenderText({weekdayShort: 'Sat', dateShort: '20 Dec'})).toBe('Sat 20 Dec');
  });
});

describe('Home selected profile resolution & zero cross-profile leakage', () => {
  it('shows owner kundli for self and switches cleanly to Akanksha with zero owner chart data', () => {
    const selfView = resolveSelectedProfileView({
      selectedProfileId: 'self',
      language: 'hinglish',
      ownerName: 'Ankit Sharma',
      ownerChart: OWNER_CHART,
      ownerTimeConfidence: 'exact',
      ownerTob: '09:30',
      familyMembers: [MEMBER_AKANKSHA],
    });
    expect(selfView.mode).toBe('self');
    expect(selfView.kundliTitle).toBe('Aapki kundli');
    expect(selfView.kundliStripText).toContain('Taurus Lagna');
    expect(selfView.kundliStripText).toContain('Leo Rashi');
    expect(selfView.kundliStripText).toContain('Purva Phalguni');

    const akankshaView = resolveSelectedProfileView({
      selectedProfileId: 'mem_akanksha',
      language: 'hinglish',
      ownerName: 'Ankit Sharma',
      ownerChart: OWNER_CHART,
      ownerTimeConfidence: 'exact',
      ownerTob: '09:30',
      familyMembers: [MEMBER_AKANKSHA],
    });
    expect(akankshaView.mode).toBe('member');
    expect(akankshaView.queryProfileId).toBe('mem_akanksha');
    expect(akankshaView.kundliTitle).toBe('Akanksha ki kundli');
    expect(akankshaView.kundliStripText).toBe('Scorpio Lagna · Aquarius Rashi · Shatabhisha · Jupiter–Venus dasha');
    expect(akankshaView.kundliStripText).not.toContain('Taurus');
    expect(akankshaView.kundliStripText).not.toContain('Leo');
    expect(akankshaView.kundliStripText).not.toContain('Saturn');
  });

  it('hides Lagna when a member has unknown birth time', () => {
    const rohanView = resolveSelectedProfileView({
      selectedProfileId: 'mem_rohan',
      language: 'en',
      ownerName: 'Ankit',
      ownerChart: OWNER_CHART,
      ownerTimeConfidence: 'exact',
      ownerTob: '09:30',
      familyMembers: [MEMBER_UNKNOWN_TIME],
    });
    expect(rohanView.kundliTitle).toBe("Rohan's kundli");
    expect(rohanView.kundliStripText).not.toContain('Lagna');
    expect(rohanView.kundliStripText).toContain('Capricorn Rashi');
    expect(rohanView.kundliStripText).toContain('Shravana');
  });

  it('flags missingBirthDetails for incomplete members instead of falling back to owner data', () => {
    expect(hasMemberBirthDetails(MEMBER_AKANKSHA)).toBe(true);
    expect(hasMemberBirthDetails(MEMBER_NO_BIRTH_DETAILS)).toBe(false);

    const meeraView = resolveSelectedProfileView({
      selectedProfileId: 'mem_incomplete',
      language: 'en',
      ownerName: 'Ankit',
      ownerChart: OWNER_CHART,
      ownerTimeConfidence: 'exact',
      ownerTob: '09:30',
      familyMembers: [MEMBER_NO_BIRTH_DETAILS],
    });
    expect(meeraView.mode).toBe('member');
    expect(meeraView.missingBirthDetails).toBe(true);
    expect(meeraView.kundliStripText).toBe('');
    expect(meeraView.kundliStripText).not.toContain('Taurus');
  });

  it('filters Ask history strictly by selected profile so owner questions never show on Akanksha view', () => {
    const history = [
      {id: 'ask_owner_1', question: 'Ankit career?', forProfileId: 'self'},
      {id: 'ask_owner_legacy', question: 'Ankit legacy?'},
      {id: 'ask_akanksha_1', question: 'Akanksha job?', forProfileId: 'mem_akanksha'},
      {id: 'ask_couple_1', question: 'Us two timing?', forProfileId: 'couple:mem_akanksha'},
    ] as unknown as AskRecord[];

    expect(filterAsksForProfile(history, 'self').map((a) => a.id)).toEqual([
      'ask_owner_1',
      'ask_owner_legacy',
    ]);
    expect(filterAsksForProfile(history, 'mem_akanksha').map((a) => a.id)).toEqual([
      'ask_akanksha_1',
    ]);
    expect(filterAsksForProfile(history, 'mem_rohan')).toEqual([]);
    expect(filterAsksForProfile(history, 'couple:mem_akanksha').map((a) => a.id)).toEqual([
      'ask_couple_1',
    ]);
  });

  it('normalizes single profile ids and persists selection across reloads via localStorage', () => {
    const store = new Map<string, string>();
    const prevWindow = globalThis.window;
    (globalThis as unknown as {window: unknown}).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
      },
    };
    try {
      expect(readStoredSelectedProfileId()).toBe('self');
      writeStoredSelectedProfileId('mem_akanksha');
      expect(store.get(SELECTED_PROFILE_STORAGE_KEY)).toBe('mem_akanksha');
      expect(readStoredSelectedProfileId()).toBe('mem_akanksha');

      expect(normalizeSingleProfileId('mem_akanksha', [MEMBER_AKANKSHA])).toBe('mem_akanksha');
      expect(normalizeSingleProfileId('couple:mem_akanksha', [MEMBER_AKANKSHA])).toBe('self');
      expect(normalizeSingleProfileId('mem_deleted', [MEMBER_AKANKSHA])).toBe('self');
    } finally {
      (globalThis as unknown as {window: unknown}).window = prevWindow;
    }
  });
});

describe('Backend per-profile caching isolation for Home (Daily + Disha timeline)', () => {
  const uid = 'qa_home_profile_switch_u1';

  beforeEach(() => {
    resetOnboardingMemoryForTest();
    resetFamilyMemoryForTest();
    resetReportsMemoryForTest();
  });

  it('computes and caches distinct Daily reports and 90-day timelines for owner vs Akanksha', async () => {
    seedExistingUserForTest(uid, {
      uid,
      phone: '+919999000123',
      name: 'Ankit',
      birthDate: '1991-04-18',
      birthTime: '06:30',
      timeConfidence: 'exact',
      birthPlace: {
        city: 'Delhi',
        state: 'Delhi',
        country: 'India',
        lat: 28.6139,
        lng: 77.209,
        source: 'cities',
      },
      situation: 'career',
      primaryFocus: 'dharma',
      secondaryFocus: null,
      language: 'hinglish',
      consentGiven: true,
      consentAt: '2026-01-01T00:00:00.000Z',
      onboardingCompleted: true,
      intakeAnswers: {},
      note: '',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    } as unknown as FirestoreUserProfile);

    const added = await addFamilyMember({
      uid,
      relation: 'partner',
      name: 'Akanksha',
      birthDate: '1994-11-12',
      birthTime: '21:45',
      timeConfidence: 'exact',
      birthPlace: {
        city: 'Jaipur',
        state: 'Rajasthan',
        country: 'India',
        lat: 26.9124,
        lng: 75.7873,
        source: 'cities',
      },
      consent: true,
    });

    const fixedNow = new Date('2026-12-15T05:00:00.000Z');
    const [ownerDaily, memberDaily] = await Promise.all([
      getDailyReport({uid, profileId: 'self', language: 'hinglish', now: fixedNow}),
      getDailyReport({uid, profileId: added.member.id, language: 'hinglish', now: fixedNow}),
    ]);

    expect(ownerDaily.profileId).toBe('self');
    expect(ownerDaily.profileName).toBe('Ankit');
    expect(memberDaily.profileId).toBe(added.member.id);
    expect(memberDaily.profileName).toBe('Akanksha');
    expect(ownerDaily.chartSummary?.moonSign).toBeTruthy();
    expect(memberDaily.chartSummary?.moonSign).toBeTruthy();
    expect(memberDaily.chartSummary?.moonSign).not.toBe(ownerDaily.chartSummary?.moonSign);
    expect(memberDaily.byArea).toHaveLength(5);

    // Re-fetching self after member must still return self (no cache mixing)
    const ownerDailyCached = await getDailyReport({
      uid,
      profileId: 'self',
      language: 'hinglish',
      now: fixedNow,
    });
    expect(ownerDailyCached.profileId).toBe('self');
    expect(ownerDailyCached.profileName).toBe('Ankit');
    expect(ownerDailyCached.fromCache).toBe(true);
    expect(ownerDailyCached.chartSummary?.moonSign).toBe(ownerDaily.chartSummary?.moonSign);

    await purchaseBillingItemSimulated({uid, itemKey: 'sub_plus', now: fixedNow});
    const [ownerTimeline, memberTimeline] = await Promise.all([
      getDishaForProfile({uid, profileId: 'self', area: 'dharma', language: 'hinglish', now: fixedNow}),
      getDishaForProfile({
        uid,
        profileId: added.member.id,
        area: 'dharma',
        language: 'hinglish',
        now: fixedNow,
      }),
    ]);
    expect(ownerTimeline.profileId).toBe('self');
    expect(memberTimeline.profileId).toBe(added.member.id);
    expect(memberTimeline.profileName).toBe('Akanksha');
    expect(memberTimeline.dashaSummary.plainNote).toContain('Akanksha');
    expect(memberTimeline.ninetyDays).toHaveLength(90);
    expect(memberTimeline.chartSummary?.moonSign).toBe(memberDaily.chartSummary?.moonSign);
  });
});
