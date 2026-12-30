import React, {useEffect, useMemo, useRef, useState} from 'react';
import {api} from '../../lib/api';
import {formatAskCreditsLeft, getAskCreditStatus} from '../../lib/askProfileHelpers';
import {getActiveAuthUser} from '../../lib/betaSession';
import {
  filterAsksForProfile,
  formatBestTogetherDays,
  getFirstName,
  isHomeInitialHydrationPending,
  resolveSelectedProfileView,
} from '../../lib/homeProfileHelpers';
import {
  adaptDailyTextForMemberView,
  buildHomeAvoidLine,
  buildHomeDoAction,
  buildTodayTimingsDetails,
  readHomeTodayTimingsOpen,
  resolveSafeTodayTimings,
  rewriteDailyPromiseToGuidance,
  sanitizePlainLineNoClockTimes,
  stripDailyAstroFiller,
  writeHomeTodayTimingsOpen,
} from '../../lib/homeTodayHelpers';
import {extractChartLocation} from '../../lib/panchangTimings';
import {getDayVerdictLabel} from '../../lib/i18n';
import {useAppStore} from '../../store/useAppStore';
import {formatIstHumanDate} from '../../lib/istTime';
import {Icon} from '../SvgSprites';
import type {PillarKey} from '../../types/compass';
import type {
  DailyReportPayload,
  DishaProfileTimelineResponse,
  FamilyDayCell,
  WindowStatusKey,
} from '../../types/v2BuildB';

const HOME_AREA_ORDER: Array<{
  key: PillarKey;
  en: string;
  hinglish: string;
  hi: string;
}> = [
  {key: 'kama', en: 'Relationships', hinglish: 'Relationships', hi: 'रिश्ते'},
  {key: 'dharma', en: 'Career', hinglish: 'Career', hi: 'करियर'},
  {key: 'artha', en: 'Money', hinglish: 'Money', hi: 'पैसा'},
  {key: 'moksha', en: 'Family & home', hinglish: 'Family & home', hi: 'परिवार और घर'},
  {key: 'swasthya', en: 'Health', hinglish: 'Health', hi: 'सेहत'},
];

const STATUS_STYLE: Record<
  WindowStatusKey,
  {color: string; bg: string; border: string; y: number; label: string; labelEn: string; labelHi: string}
> = {
  good: {
    color: '#4FCB8A',
    bg: 'rgba(79, 203, 138, 0.16)',
    border: 'rgba(79, 203, 138, 0.45)',
    y: 26,
    label: 'Achha samay',
    labelEn: 'Supportive',
    labelHi: 'अच्छा समय',
  },
  prepare: {
    color: '#F0B44C',
    bg: 'rgba(240, 180, 76, 0.16)',
    border: 'rgba(240, 180, 76, 0.45)',
    y: 62,
    label: 'Taiyaari',
    labelEn: 'Prepare',
    labelHi: 'तैयारी',
  },
  careful: {
    color: '#E5484D',
    bg: 'rgba(229, 72, 77, 0.16)',
    border: 'rgba(229, 72, 77, 0.45)',
    y: 96,
    label: 'Sambhal kar',
    labelEn: 'Careful',
    labelHi: 'संभल कर',
  },
};

function mapRoomLevelToStatus(level?: string): WindowStatusKey {
  if (level === 'good') return 'good';
  if (level === 'careful') return 'careful';
  return 'prepare';
}

interface RoadPoint {
  dateShort: string;
  status: WindowStatusKey;
  x: number;
  y: number;
  isBest: boolean;
}

interface RoadSegment {
  d: string;
  color: string;
  status: WindowStatusKey;
}

function buildSmoothRoadSegments(points: RoadPoint[]): RoadSegment[] {
  const segments: RoadSegment[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const midX = (p0.x + p1.x) / 2;
    const d = `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} C ${midX.toFixed(1)} ${p0.y.toFixed(1)}, ${midX.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
    segments.push({
      d,
      color: STATUS_STYLE[p1.status].color,
      status: p1.status,
    });
  }
  return segments;
}

export const HomeTab: React.FC = () => {
  const {
    state,
    greeting,
    initials,
    setTab,
    openOverlay,
    askQuestion,
    switchHomeTab,
    setSelectedProfileId,
    toggleHomeStepAction,
    acceptTodayMoveAction,
    showToast,
  } = useAppStore();

  const isHi = state.language === 'hi';
  const isEn = state.language === 'en';
  const [askInput, setAskInput] = useState('');
  const [moveIndex, setMoveIndex] = useState(0);
  const [moveAccepted, setMoveAccepted] = useState(false);
  const [timingsOpen, setTimingsOpen] = useState<boolean>(() => readHomeTodayTimingsOpen());

  const handleToggleTimings = () => {
    setTimingsOpen((prev) => {
      const next = !prev;
      writeHomeTodayTimingsOpen(next);
      return next;
    });
  };

  const firstName = (state.name || '').trim().split(/\s+/)[0] || '';
  const headerDateLabel = useMemo(() => {
    const dt = new Date();
    if (isHi) return formatIstHumanDate(dt, 'hi');
    return dt
      .toLocaleDateString('en-IN', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        timeZone: 'Asia/Kolkata',
      })
      .toUpperCase();
  }, [isHi]);

  // 1) "Kiske liye?" picker items + selected profile resolution (couple ONLY for spouse/partner)
  const familyMembers = state.familyOverview?.members ?? [];
  const activeProfileId = state.selectedProfileId || 'self';
  const partnerMember = useMemo(
    () => familyMembers.find((m) => m.relation === 'partner' || (m.relation as string) === 'spouse') ?? null,
    [familyMembers]
  );
  const profilePickerItems = useMemo(() => {
    const list: Array<{id: string; label: string; isCouple?: boolean}> = [
      {id: 'self', label: isHi ? 'मैं' : isEn ? 'Me' : 'Me'},
      ...familyMembers.map((m) => ({id: m.id, label: m.name.trim().split(/\s+/)[0] || m.name})),
    ];
    if (partnerMember) {
      list.push({
        id: `couple:${partnerMember.id}`,
        label: isHi ? 'हम दोनों' : 'Us two',
        isCouple: true,
      });
    }
    return list;
  }, [familyMembers, partnerMember, isHi, isEn]);

  const baseProfileView = useMemo(
    () =>
      resolveSelectedProfileView({
        selectedProfileId: activeProfileId,
        language: state.language,
        ownerName: state.name,
        ownerChart: state.chart,
        ownerTimeConfidence: state.timeConfidence,
        ownerTob: state.tob,
        familyMembers,
      }),
    [
      activeProfileId,
      state.language,
      state.name,
      state.chart,
      state.timeConfidence,
      state.tob,
      familyMembers,
    ]
  );

  const queryProfileId = baseProfileView.queryProfileId;
  const focusArea = state.primaryFocus || 'dharma';
  const dailyCacheKey = `${state.uid || 'anon'}:${queryProfileId}:${state.language}`;
  const timelineCacheKey = `${state.uid || 'anon'}:${queryProfileId}:${focusArea}:${state.language}`;

  // Per-profile caches — strictly keyed by uid + profileId + language (+ area for timeline)
  const dailyCacheRef = useRef<Map<string, DailyReportPayload>>(new Map());
  const timelineCacheRef = useRef<Map<string, DishaProfileTimelineResponse>>(new Map());
  const lastUidRef = useRef<string | null>(state.uid);

  const [activeDailyReport, setActiveDailyReport] = useState<DailyReportPayload | null>(null);
  const [activeTimeline, setActiveTimeline] = useState<DishaProfileTimelineResponse | null>(null);
  const [loadingProfileData, setLoadingProfileData] = useState(false);
  const [hydrationTimedOut, setHydrationTimedOut] = useState(false);

  useEffect(() => {
    setHydrationTimedOut(false);
    const timer = window.setTimeout(() => setHydrationTimedOut(true), 4000);
    return () => window.clearTimeout(timer);
  }, [state.uid]);

  // Clear caches when account changes
  useEffect(() => {
    if (lastUidRef.current !== state.uid) {
      dailyCacheRef.current.clear();
      timelineCacheRef.current.clear();
      setActiveDailyReport(null);
      setActiveTimeline(null);
      lastUidRef.current = state.uid;
    }
  }, [state.uid]);

  // Fetch per-profile daily report + 90-day timeline whenever the selected profile changes
  useEffect(() => {
    if (baseProfileView.mode === 'member' && baseProfileView.missingBirthDetails) {
      setActiveDailyReport(null);
      setActiveTimeline(null);
      setLoadingProfileData(false);
      return;
    }

    const cachedDaily = dailyCacheRef.current.get(dailyCacheKey) ?? null;
    const cachedTimeline = timelineCacheRef.current.get(timelineCacheKey) ?? null;

    // Immediately swap state to this profile's cached values (or null — never keep previous profile's data!)
    setActiveDailyReport(cachedDaily);
    setActiveTimeline(cachedTimeline);

    if (cachedDaily && cachedTimeline) {
      setLoadingProfileData(false);
      return;
    }

    const user = getActiveAuthUser();
    if (!user) {
      setLoadingProfileData(false);
      return;
    }

    let active = true;
    setLoadingProfileData(true);

    void user
      .getIdToken()
      .then((idToken) =>
        Promise.all([
          cachedDaily
            ? Promise.resolve(cachedDaily)
            : api
                .getDailyReport({profileId: queryProfileId, language: state.language}, idToken)
                .catch(() => null),
          cachedTimeline
            ? Promise.resolve(cachedTimeline)
            : api
                .getDishaProfileTimeline(
                  {profileId: queryProfileId, area: focusArea, language: state.language},
                  idToken
                )
                .catch(() => null),
        ])
      )
      .then(([dailyRes, timelineRes]) => {
        if (!active) return;
        if (dailyRes && dailyRes.profileId === queryProfileId) {
          dailyCacheRef.current.set(dailyCacheKey, dailyRes);
          setActiveDailyReport(dailyRes);
        }
        if (timelineRes && timelineRes.profileId === queryProfileId) {
          timelineCacheRef.current.set(timelineCacheKey, timelineRes);
          setActiveTimeline(timelineRes);
        }
      })
      .finally(() => {
        if (active) setLoadingProfileData(false);
      });

    return () => {
      active = false;
    };
  }, [
    state.uid,
    queryProfileId,
    focusArea,
    state.language,
    dailyCacheKey,
    timelineCacheKey,
    baseProfileView.mode,
    baseProfileView.missingBirthDetails,
  ]);

  const profileView = useMemo(
    () =>
      resolveSelectedProfileView({
        selectedProfileId: activeProfileId,
        language: state.language,
        ownerName: state.name,
        ownerChart: state.chart,
        ownerTimeConfidence: state.timeConfidence,
        ownerTob: state.tob,
        familyMembers,
        fetchedChartSummary: activeDailyReport?.chartSummary ?? activeTimeline?.chartSummary ?? null,
        fetchedMissingBirthDetails: Boolean(
          activeDailyReport?.missingBirthDetails || activeTimeline?.missingBirthDetails
        ),
      }),
    [
      activeProfileId,
      state.language,
      state.name,
      state.chart,
      state.timeConfidence,
      state.tob,
      familyMembers,
      activeDailyReport?.chartSummary,
      activeDailyReport?.missingBirthDetails,
      activeTimeline?.chartSummary,
      activeTimeline?.missingBirthDetails,
    ]
  );

  const isViewingMember = profileView.mode === 'member';
  const ninetyDayCells: FamilyDayCell[] = activeTimeline?.ninetyDays ?? [];

  // 4) "Aapka aage ka raasta" smooth SVG curve over next ~3 months (5 key future dates)
  const roadData = useMemo(() => {
    const sample: Array<{dateShort: string; status: WindowStatusKey}> = [];

    if (ninetyDayCells.length >= 60) {
      // Pick 5 key future milestones spanning ~3 months (starting from tomorrow so first real good window aligns with Ask & Reports)
      const firstFutureGoodIdx = ninetyDayCells.findIndex((c, idx) => idx >= 1 && c.status === 'good');
      const buckets: Array<[number, number]> = [
        [1, 16],
        [17, 34],
        [35, 52],
        [53, 70],
        [71, Math.min(89, ninetyDayCells.length - 1)],
      ];
      buckets.forEach(([start, end], bIdx) => {
        const slice = ninetyDayCells.slice(start, end + 1);
        if (slice.length === 0) return;
        let chosen = slice[Math.floor(slice.length / 2)];
        const goodCell = slice.find((c) => c.status === 'good');
        const carefulCell = slice.find((c) => c.status === 'careful');
        const prepareCell = slice.find((c) => c.status === 'prepare');
        if (firstFutureGoodIdx >= start && firstFutureGoodIdx <= end) {
          chosen = ninetyDayCells[firstFutureGoodIdx];
        } else if (bIdx === 1 || bIdx === 4) {
          chosen = goodCell ?? chosen;
        } else if (bIdx === 2) {
          chosen = carefulCell ?? prepareCell ?? chosen;
        } else {
          chosen = prepareCell ?? goodCell ?? chosen;
        }
        sample.push({
          dateShort: chosen.dateShort,
          status: chosen.status,
        });
      });
    } else if (!isViewingMember) {
      // Only use owner chart fallback when viewing 'self' (never leak owner chart onto a member!)
      const moonIdx = state.chart?.planets?.Moon?.signIndex ?? 3;
      const now = new Date();
      const offsets = [7, 24, 43, 62, 82];
      const baseWaves: WindowStatusKey[][] = [
        ['prepare', 'good', 'prepare', 'careful', 'good'],
        ['prepare', 'good', 'careful', 'prepare', 'good'],
        ['careful', 'prepare', 'good', 'prepare', 'good'],
      ];
      const pattern = baseWaves[Math.abs(moonIdx) % baseWaves.length];
      offsets.forEach((daysAhead, idx) => {
        const d = new Date(now.getTime() + daysAhead * 86_400_000);
        const status = pattern[idx];
        sample.push({
          dateShort: d.toLocaleDateString('en-IN', {
            day: 'numeric',
            month: 'short',
            timeZone: 'Asia/Kolkata',
          }),
          status,
        });
      });
    }

    if (sample.length === 0) {
      return {
        points: [] as RoadPoint[],
        segments: [] as RoadSegment[],
        plainLine: isHi
          ? `${profileView.displayName} का आगे का रास्ता तैयार हो रहा है…`
          : isEn
            ? `Calculating ${profileView.displayName}'s upcoming windows…`
            : `${profileView.displayName} ka aage ka raasta load ho raha hai…`,
        bestPoint: undefined as RoadPoint | undefined,
      };
    }

    // Ensure visual contrast so the curve is never a flat line
    const uniqueStatuses = new Set(sample.map((s) => s.status));
    if (uniqueStatuses.size < 2 && sample.length >= 5) {
      sample[0].status = 'prepare';
      sample[1].status = 'good';
      sample[2].status = 'careful';
      sample[4].status = 'good';
    }

    // Pick the first real future good window (matches Ask & Reports next clearest window)
    let bestIdx = sample.findIndex((s) => s.status === 'good');
    if (bestIdx < 0) {
      bestIdx = 1;
      if (sample[bestIdx]) sample[bestIdx].status = 'good';
    }

    const width = 320;
    const padX = 28;
    const span = width - padX * 2;
    const points: RoadPoint[] = sample.map((item, idx) => ({
      dateShort: item.dateShort,
      status: item.status,
      x: padX + (idx * span) / Math.max(1, sample.length - 1),
      y: STATUS_STYLE[item.status].y,
      isBest: idx === bestIdx,
    }));

    const bestDate = points[bestIdx]?.dateShort ?? sample[1]?.dateShort ?? '';
    const plainLine = isViewingMember
      ? isHi
        ? `${profileView.displayName} की सबसे अच्छी खिड़की ${bestDate} से खुलती है`
        : isEn
          ? `${profileView.displayName}'s clearest window opens from ${bestDate}`
          : `${profileView.displayName} ki sabse achhi khidki ${bestDate} se khulti hai`
      : isHi
        ? `आपकी सबसे अच्छी खिड़की ${bestDate} से खुलती है`
        : isEn
          ? `Your clearest window opens from ${bestDate}`
          : `Aapki sabse achhi khidki ${bestDate} se khulti hai`;

    return {
      points,
      segments: buildSmoothRoadSegments(points),
      plainLine,
      bestPoint: points[bestIdx],
    };
  }, [
    ninetyDayCells,
    isViewingMember,
    profileView.displayName,
    state.chart?.planets?.Moon?.signIndex,
    isHi,
    isEn,
  ]);

  // 5) "Aapke kadam" 3 tappable steps from last Ask answer for THIS selected profile
  const lastAnsweredAsk = useMemo(() => {
    const scopedHistory = filterAsksForProfile(state.askState?.history, activeProfileId);
    return (
      scopedHistory.find(
        (h) =>
          !h.offTopic &&
          !h.safetyIntercepted &&
          Boolean(h.answer?.elaborateSections?.whatToDoSteps?.length || h.answer?.onePracticalStep)
      ) ?? null
    );
  }, [state.askState?.history, activeProfileId]);

  const kadamSteps = useMemo(() => {
    const serverSteps = state.homeStepProgress?.steps ?? [];
    const fromAsk =
      lastAnsweredAsk?.answer?.elaborateSections?.whatToDoSteps
        ?.slice(0, 3)
        .map((s) => s.step) ??
      (lastAnsweredAsk?.answer?.onePracticalStep ? [lastAnsweredAsk.answer.onePracticalStep] : []);

    const defaults = isHi
      ? [
          'इस सप्ताह एक प्रमुख प्राथमिकता स्पष्ट लिख लें',
          'अहम बातचीत अपने अच्छे समय में तय करें',
          'शाम को 5 मिनट दिन की समीक्षा करें',
        ]
      : isEn
        ? [
            'Write down your top priority clearly before acting',
            'Schedule one key conversation in your good window',
            'Take 5 quiet minutes in the evening to review progress',
          ]
        : [
            'Is hafte ka ek main priority clear likh lein',
            'Important baat apne achhe samay mein schedule karein',
            'Shaam ko 5 minute din ka quick review karein',
          ];

    const askId = lastAnsweredAsk?.id || (isViewingMember ? `default_steps_${queryProfileId}` : state.homeStepProgress?.askId || 'default_steps');
    const serverMatchesProfile = state.homeStepProgress?.askId === askId;
    const labels = [0, 1, 2].map(
      (i) => fromAsk[i] || (serverMatchesProfile ? serverSteps[i]?.text : undefined) || defaults[i]
    );
    const doneFlags = [0, 1, 2].map((i) =>
      serverMatchesProfile ? Boolean(serverSteps[i]?.done) : false
    );
    const completed = doneFlags.filter(Boolean).length;
    return {askId, labels, doneFlags, completed};
  }, [lastAnsweredAsk, state.homeStepProgress, isViewingMember, queryProfileId, isHi, isEn]);

  // 6) Today by area (Relationships, Career, Money, Family & home, Health) — strictly for selected profile
  const todayByArea = useMemo(() => {
    if (activeDailyReport?.byArea && activeDailyReport.byArea.length > 0) {
      return HOME_AREA_ORDER.map((area) => {
        const match = activeDailyReport.byArea.find((row) => row.area === area.key);
        const status: WindowStatusKey = match?.status ?? 'prepare';
        const st = STATUS_STYLE[status];
        return {
          key: area.key,
          label: match?.label || (isHi ? area.hi : isEn ? area.en : area.hinglish),
          status,
          statusLabel: match?.statusLabel || (isHi ? st.labelHi : isEn ? st.labelEn : st.label),
          color: st.color,
          line: adaptDailyTextForMemberView(
            sanitizePlainLineNoClockTimes(match?.note || '', state.language),
            {
              isMember: isViewingMember,
              memberName: getFirstName(profileView.member?.name, ''),
              relation: profileView.member?.relation,
              language: state.language,
            }
          ),
        };
      });
    }

    // Never fall back to owner's roomsBundle when viewing a family member
    if (isViewingMember) {
      return [];
    }

    const baseLevel = mapRoomLevelToStatus(state.roomsBundle?.weekStrip?.[0]?.level);
    const cycle: WindowStatusKey[] =
      baseLevel === 'good'
        ? ['good', 'good', 'prepare', 'good', 'prepare']
        : baseLevel === 'careful'
          ? ['prepare', 'careful', 'careful', 'prepare', 'good']
          : ['good', 'prepare', 'prepare', 'good', 'prepare'];

    const lines: Record<PillarKey, {en: string; hi: string; hinglish: string}> = {
      kama: {
        en: 'Warm tone lands well; listen first before deciding.',
        hinglish: 'Warm baat achhi rahegi; faisle se pehle poori baat sunein.',
        hi: 'सहज संवाद अच्छा रहेगा; निर्णय से पहले पूरी बात सुनें।',
      },
      dharma: {
        en: 'Focus on one concrete work deliverable over scattered tasks.',
        hinglish: 'Ek main kaam par focus rakhein, bikhre tasks chhodein.',
        hi: 'बिखरे काम छोड़कर एक मुख्य कार्य पर ध्यान दें।',
      },
      artha: {
        en: 'Check numbers twice and keep money terms written.',
        hinglish: 'Numbers dobara check karein aur shartein likh kar rakhein.',
        hi: 'आँकड़े दोबारा जाँचें और पैसों की शर्तें लिखकर रखें।',
      },
      moksha: {
        en: 'Calm family talk works best without rushing a conclusion.',
        hinglish: 'Ghar ki baat shaanti se karein, jaldi conclusion na nikaalein.',
        hi: 'परिवार की बात शांति से करें, निष्कर्ष की जल्दबाज़ी न करें।',
      },
      swasthya: {
        en: 'Protect meal and sleep timings to keep energy steady.',
        hinglish: 'Khaane aur neend ka time pakka rakhein, energy stable rahegi.',
        hi: 'भोजन और नींद का समय स्थिर रखें, ऊर्जा संतुलित रहेगी।',
      },
    };

    return HOME_AREA_ORDER.map((area, idx) => {
      const status = cycle[idx];
      const st = STATUS_STYLE[status];
      return {
        key: area.key,
        label: isHi ? area.hi : isEn ? area.en : area.hinglish,
        status,
        statusLabel: isHi ? st.labelHi : isEn ? st.labelEn : st.label,
        color: st.color,
        line: isHi ? lines[area.key].hi : isEn ? lines[area.key].en : lines[area.key].hinglish,
      };
    });
  }, [
    activeDailyReport?.byArea,
    isViewingMember,
    profileView.member?.name,
    profileView.member?.relation,
    state.roomsBundle?.weekStrip,
    state.language,
    isHi,
    isEn,
  ]);

  // 7) Parivaar Together strip preview
  const togetherRow = state.familyOverview?.togetherRow?.slice(0, 7) ?? [];
  const bestTogetherDays = state.familyOverview?.bestDaysTogether ?? [];
  const bestTogetherLabel = useMemo(
    () => formatBestTogetherDays(bestTogetherDays, state.language, 3),
    [bestTogetherDays, state.language]
  );

  const handleSubmitHomeAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = askInput.trim();
    if (!q) {
      setTab('ask');
      return;
    }
    setAskInput('');
    setTab('ask');
    await askQuestion(q, 0, 'typed', {forProfileId: activeProfileId});
  };

  const creditStatus = useMemo(
    () =>
      getAskCreditStatus({
        billingState: state.billingCatalog?.state ?? null,
        serverRemainingToday: state.askState?.remainingToday ?? null,
      }),
    [state.billingCatalog?.state, state.askState?.remainingToday]
  );

  // Plain-language current period subtitle under greeting
  const currentPeriodPlain = useMemo(() => {
    const dashaLabel =
      profileView.member?.chartSummary?.dashaLabel ||
      (state.chart?.dasha?.currentMahadasha?.lord && state.chart?.dasha?.currentAntardasha?.lord
        ? `${state.chart.dasha.currentMahadasha.lord}–${state.chart.dasha.currentAntardasha.lord}`
        : '');
    if (!dashaLabel) {
      return isHi
        ? 'स्थिर निर्माण का दौर'
        : isEn
          ? 'In a steady building period'
          : 'Steady building period chal raha hai';
    }
    return isHi
      ? `${dashaLabel} का दौर · शांत और स्थिर प्रगति`
      : isEn
        ? `${dashaLabel} period · steady progress`
        : `${dashaLabel} period · steady progress`;
  }, [profileView.member?.chartSummary?.dashaLabel, state.chart?.dasha, isHi, isEn]);

  // Today verdict word + explanation + everyday chart reasons + distinct Do (with reason) / plain Avoid + folded timings
  const todaySummary = useMemo(() => {
    const rawStatus: WindowStatusKey =
      activeDailyReport?.status ??
      mapRoomLevelToStatus(state.roomsBundle?.weekStrip?.[0]?.level);
    const verdictWord = getDayVerdictLabel(rawStatus, state.language);
    const rawExplanation =
      activeDailyReport?.headline ||
      (rawStatus === 'good'
        ? isHi
          ? 'आज बातचीत, स्पष्ट निर्णय और रुके हुए काम आगे बढ़ाने के लिए सहज ऊर्जा है। एक प्रमुख काम चुनें और उसी पर टिके रहें।'
          : isEn
            ? 'Clear conversations and calm progress come more easily today. Pick one meaningful decision and move it forward gently.'
            : 'Aaj saaf baat-cheet aur smooth progress aasaan rahegi. Ek zaroori kaam chunein aur shaanti se aage badhayein.'
        : rawStatus === 'careful'
          ? isHi
            ? 'आज गति थोड़ी धीमी रहेगी — बड़े वादे करने के बजाय विवरण जांचें और मन को शांत रखें।'
            : isEn
              ? 'Pace runs slightly slower today — double-check terms and avoid rushing big commitments until things feel clearer.'
              : 'Aaj speed thodi dheemi rahegi — jaldi commitment ke bajay details check karein aur shaant rahein.'
          : isHi
            ? 'आज का दिन तैयारी और शांत प्रगति का है। छोटे ठोस कदम आपको अगले अच्छे समय के लिए तैयार करेंगे।'
            : isEn
              ? 'A grounded day built for quiet preparation and follow-through. Calm steps today set up your cleaner window ahead.'
              : 'Aaj taiyaari aur shaant kaam ka din hai. Chhote pakke kadam aapko aage ke achhe samay ke liye ready karenge.');
    const moonSign = profileView.member?.chartSummary?.moonSign || state.chart?.planets?.Moon?.sign || '';
    const moonNakshatra = state.chart?.planets?.Moon?.nakshatra?.name || '';
    const dashaName =
      profileView.member?.chartSummary?.dashaLabel ||
      (state.chart?.dasha?.currentMahadasha?.lord && state.chart?.dasha?.currentAntardasha?.lord
        ? `${state.chart.dasha.currentMahadasha.lord}–${state.chart.dasha.currentAntardasha.lord}`
        : '');
    const memberViewOpts = {
      isMember: isViewingMember,
      memberName: getFirstName(profileView.member?.name, ''),
      relation: profileView.member?.relation,
      language: state.language,
    };
    const topAreaLabel = todayByArea.find((r) => r.status === 'good')?.label ?? todayByArea[0]?.label ?? '';
    const explanation = adaptDailyTextForMemberView(
      rewriteDailyPromiseToGuidance(
        sanitizePlainLineNoClockTimes(
          stripDailyAstroFiller(rawExplanation, {
            moonSign,
            moonNakshatra,
            dashaLabel: dashaName,
            language: state.language,
          }),
          state.language
        ),
        {
          status: rawStatus,
          topAreaLabel,
          language: state.language,
          isMember: isViewingMember,
          relation: profileView.member?.relation,
        }
      ),
      memberViewOpts
    );

    const whyReasons: string[] = [
      dashaName
        ? isHi
          ? `आपका ${dashaName} दौर आज धैर्य और व्यावहारिक निर्णयों का समर्थन करता है।`
          : isEn
            ? `Your ${dashaName} period favours calm, practical steps over hurried reactions.`
            : `Aapka ${dashaName} daur aaj jaldi reaction ke bajay practical steps ko support karta hai.`
        : isHi
          ? 'वर्तमान ग्रह-चाल आज शांत और व्यवस्थित प्रयास का समर्थन करती है।'
          : isEn
            ? 'Today’s planetary pace supports calm, structured follow-through.'
            : 'Aaj ka graha-tempo shaant aur structured kaam ko support karta hai.',
      moonSign
        ? isHi
          ? `आपकी ${moonSign} चंद्र राशि के साथ आज का गोचर स्पष्ट संवाद में मदद करता है।`
          : isEn
            ? `Today’s lunar flow sits gently with your ${moonSign} Moon, helping clear conversations.`
            : `Aaj ka Moon flow aapke ${moonSign} Moon ke saath saaf baat-cheet mein madad karta hai.`
        : isHi
          ? 'आज लिखित और स्पष्ट संवाद से गलतफहमी कम होगी।'
          : isEn
            ? 'Clear, written notes reduce friction and keep expectations aligned.'
            : 'Saaf aur likhi hui baat se confusion kam rahega.',
    ].map((r) => adaptDailyTextForMemberView(r, memberViewOpts));

    const safeTimings = resolveSafeTodayTimings({
      status: rawStatus,
      bestSlot: activeDailyReport?.bestSlot,
      rahuKaal: activeDailyReport?.rahuKaal,
      location: extractChartLocation(state.chart),
    });
    const rahuKaalRange = safeTimings.rahuKaal;
    const bestWindowRange = safeTimings.bestSlot;

    const doPriority = buildHomeDoAction({
      status: rawStatus,
      byAreaLines: todayByArea.map((r) => r.line),
      bestSlot: bestWindowRange,
      rahuKaal: rahuKaalRange,
      dashaName,
      language: state.language,
    });
    const avoidLine = buildHomeAvoidLine(rahuKaalRange, state.language);
    const rawTimings = buildTodayTimingsDetails({
      rahuKaal: rahuKaalRange,
      bestSlot: bestWindowRange,
      status: rawStatus,
      dashaName,
      language: state.language,
    });
    const timings = {
      ...rawTimings,
      bestExplanation: adaptDailyTextForMemberView(rawTimings.bestExplanation, memberViewOpts),
    };

    return {
      status: rawStatus,
      color: STATUS_STYLE[rawStatus].color,
      verdictWord,
      explanation,
      whyReasons,
      doLine: adaptDailyTextForMemberView(doPriority.action, memberViewOpts),
      doReason: adaptDailyTextForMemberView(doPriority.reason, memberViewOpts),
      avoidLine,
      timings,
    };
  }, [
    activeDailyReport,
    state.roomsBundle?.weekStrip,
    isViewingMember,
    profileView.member?.name,
    profileView.member?.relation,
    profileView.member?.chartSummary,
    state.chart,
    todayByArea,
    state.language,
    isHi,
    isEn,
  ]);

  // 7-day "Your week" cells from selected profile timeline (or weekStrip fallback for self)
  const yourWeekDays = useMemo(() => {
    if (ninetyDayCells.length >= 7) {
      return ninetyDayCells.slice(0, 7).map((c) => ({
        key: c.dateIst,
        weekday: c.weekdayShort,
        dayNum: c.dateShort.split(' ')[0] || '',
        status: c.status,
        color: STATUS_STYLE[c.status].color,
      }));
    }
    const strip = !isViewingMember ? state.roomsBundle?.weekStrip ?? [] : [];
    if (strip.length >= 7) {
      return strip.slice(0, 7).map((d) => {
        const st = mapRoomLevelToStatus(d.level);
        return {
          key: d.dateIst,
          weekday: d.weekdayShort,
          dayNum: d.dateShort.split(' ')[0] || '',
          status: st,
          color: STATUS_STYLE[st].color,
        };
      });
    }
    const now = new Date();
    const pattern: WindowStatusKey[] = ['prepare', 'good', 'good', 'prepare', 'careful', 'good', 'prepare'];
    return pattern.map((st, idx) => {
      const dt = new Date(now.getTime() + idx * 86_400_000);
      return {
        key: `wk-${idx}`,
        weekday: dt.toLocaleDateString('en-IN', {weekday: 'short', timeZone: 'Asia/Kolkata'}).slice(0, 3),
        dayNum: dt.toLocaleDateString('en-IN', {day: 'numeric', timeZone: 'Asia/Kolkata'}),
        status: st,
        color: STATUS_STYLE[st].color,
      };
    });
  }, [ninetyDayCells, isViewingMember, state.roomsBundle?.weekStrip]);

  // "One move for today" suggestions with plain chart reasons
  const todayMoveOptions = useMemo(() => {
    const fromDaily = state.roomsBundle?.todayMove?.text;
    const baseMoves: Array<{text: string; reason: string}> = [];
    if (fromDaily && !isViewingMember) {
      baseMoves.push({
        text: fromDaily,
        reason: todaySummary.whyReasons[0],
      });
    }
    baseMoves.push(
      {
        text: isHi
          ? 'आज एक रुके हुए फ़ैसले के दो विकल्प कागज़ पर साफ़ लिखें।'
          : isEn
            ? 'Write down the two real options for the decision on your mind — and what each needs.'
            : 'Jo faisla dimaag mein chal raha hai uske 2 options aur unki terms saaf likh lein.',
        reason: todaySummary.whyReasons[0],
      },
      {
        text: isHi
          ? 'किसी भरोसेमंद व्यक्ति को एक छोटा, स्पष्ट संदेश भेजकर अपनी बात आगे बढ़ाएँ।'
          : isEn
            ? 'Send one calm, clear message to move an important conversation forward.'
            : 'Kisi bharosemand insaan ko ek chhota, saaf message bhejkar baat aage badhayein.',
        reason: todaySummary.whyReasons[1] ?? todaySummary.whyReasons[0],
      },
      {
        text: isHi
          ? 'शाम को 10 मिनट फ़ोन दूर रखकर कल की एक प्राथमिकता तय करें।'
          : isEn
            ? 'Take 10 quiet minutes this evening to pick tomorrow’s single top priority.'
            : 'Shaam ko 10 minute shaanti se kal ki ek sabse zaroori priority fix kar lein.',
        reason: todaySummary.whyReasons[0],
      }
    );
    return baseMoves;
  }, [
    state.roomsBundle?.todayMove?.text,
    isViewingMember,
    todaySummary.whyReasons,
    isHi,
    isEn,
  ]);

  const activeMove = todayMoveOptions[moveIndex % todayMoveOptions.length];

  // "Waiting on you" — up to 2 open loops
  const waitingItems = useMemo(
    () => (state.roomsBundle?.openLoops ?? []).filter((l) => l.status === 'open').slice(0, 2),
    [state.roomsBundle?.openLoops]
  );

  // Progress ring math (r=22, circumference=138.23)
  const ringR = 22;
  const ringCirc = 2 * Math.PI * ringR;
  const ringDashOffset = ringCirc * (1 - kadamSteps.completed / 3);

  const showInitialSkeleton = isHomeInitialHydrationPending({
    uid: state.uid,
    authReady: state.authReady,
    hasOwnerChart: Boolean(state.chart),
    hasBillingCatalog: Boolean(state.billingCatalog),
    hasDailyPayload: Boolean(activeDailyReport || state.roomsBundle),
    loadingProfileData,
    isMemberMissingBirthDetails: profileView.missingBirthDetails,
    hydrationTimedOut,
  });

  if (showInitialSkeleton) {
    return (
      <div
        data-testid="home-loading-skeleton"
        className="dv-page-shell dv-page-shell--wide"
        role="status"
        aria-live="polite"
        aria-label={isHi ? 'आपका आज का मार्गदर्शन लोड हो रहा है' : 'Loading your daily timing'}
        style={{
          color: 'var(--ns-ivory)',
        }}
      >
        <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px'}}>
          <div style={{display: 'grid', gap: '8px', flex: 1}}>
            <div className="skel-line" style={{width: '92px', height: '11px'}} />
            <div className="skel-line" style={{width: '62%', height: '26px'}} />
            <div className="skel-line" style={{width: '78%', height: '13px'}} />
          </div>
          <div className="skel-line" style={{width: '44px', height: '44px', borderRadius: '999px'}} />
        </div>
        <div className="ns-glass" style={{padding: '18px', display: 'grid', gap: '12px'}}>
          <div className="skel-line" style={{width: '38%', height: '12px'}} />
          <div className="skel-line" style={{width: '88%', height: '20px'}} />
          <div className="skel-line" style={{width: '74%', height: '14px'}} />
          <div className="skel-line" style={{width: '54%', height: '14px'}} />
        </div>
        <div className="ns-glass" style={{padding: '18px', display: 'grid', gap: '12px'}}>
          <div className="skel-line" style={{width: '44%', height: '12px'}} />
          <div className="skel-line" style={{width: '100%', height: '92px', borderRadius: '14px'}} />
        </div>
        <div className="ns-glass" style={{padding: '16px', display: 'grid', gap: '10px'}}>
          <div className="skel-line" style={{width: '48%', height: '12px'}} />
          <div className="skel-line" style={{width: '82%', height: '15px'}} />
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="home-tab-simplified"
      className="ns-screen-enter dv-page-shell dv-page-shell--wide"
      style={{
        color: 'var(--ns-ivory)',
      }}
    >
      {/* 1. HEADER: Date, Time-aware greeting + first name, current period in plain words, round avatar chip */}
      <header
        data-testid="home-header"
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '12px',
        }}
      >
        <div style={{display: 'grid', gap: '4px', minWidth: 0}}>
          <span className="ns-label" data-testid="home-date-label">
            {headerDateLabel}
          </span>
          <h1
            style={{
              margin: 0,
              fontFamily: 'var(--serif)',
              fontSize: '28px',
              fontWeight: 500,
              lineHeight: 1.15,
              color: '#FBF5E6',
            }}
          >
            {isViewingMember ? (
              <>
                {profileView.displayName}
                <span
                  style={{
                    fontSize: '14px',
                    fontFamily: 'var(--sans)',
                    fontWeight: 500,
                    color: 'rgba(251,245,230,0.7)',
                    marginLeft: '8px',
                  }}
                >
                  {isHi ? 'का होम' : isEn ? '— Home' : 'ka Home'}
                </span>
              </>
            ) : (
              <>
                {greeting}
                {firstName ? (
                  <>
                    , <em style={{color: '#F2A93B', fontStyle: 'italic'}}>{firstName}</em>
                  </>
                ) : null}
              </>
            )}
          </h1>
          <div
            data-testid="home-current-period-line"
            style={{fontSize: '13px', color: '#B9BBDD', lineHeight: 1.4, marginTop: '2px'}}
          >
            {currentPeriodPlain}
          </div>
          {isViewingMember && (
            <div style={{display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px', flexWrap: 'wrap'}}>
              <span style={{fontSize: '12.5px', color: 'rgba(242,169,59,0.92)', fontWeight: 600}}>
                {isHi
                  ? `${profileView.displayName} की कुंडली`
                  : isEn
                    ? `Viewing ${profileView.displayName}'s chart`
                    : `${profileView.displayName} ki kundli`}
              </span>
              <button
                type="button"
                data-testid="home-switch-back-self"
                onClick={() => setSelectedProfileId('self')}
                style={{
                  minHeight: '44px',
                  background: 'rgba(255,255,255,0.08)',
                  border: '1px solid rgba(255,255,255,0.18)',
                  color: '#FBF5E6',
                  borderRadius: '999px',
                  padding: '6px 14px',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {isHi ? 'आप पर लौटें' : 'Back to Me'}
              </button>
            </div>
          )}
        </div>
        <button
          type="button"
          className="v3-avatar-chip"
          aria-label={isHi ? 'प्रोफ़ाइल खोलें' : 'Open profile'}
          data-testid="home-avatar-btn"
          onClick={() => setTab('more')}
        >
          {(initials || firstName.slice(0, 1) || 'D').slice(0, 2).toUpperCase()}
        </button>
      </header>

      {/* 2. KUNDLI STRIP (Lagna · Rashi · Nakshatra · dasha -> tap opens Kundli / Parivaar) */}
      {!(isViewingMember && profileView.missingBirthDetails) && (
        <button
          type="button"
          data-testid="home-kundli-strip"
          data-astro-reason="kundli-dasha-strip"
          onClick={() => openOverlay(isViewingMember ? 'family' : 'chart')}
          className="ns-glass"
          style={{
            padding: '12px 15px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            textAlign: 'left',
            cursor: 'pointer',
            width: '100%',
            borderColor: 'rgba(242,169,59,0.32)',
          }}
        >
          <div style={{display: 'grid', gap: '2px', minWidth: 0}}>
            <span className="ns-label" style={{fontSize: '10px'}} data-testid="home-kundli-title">
              {profileView.kundliTitle}
            </span>
            <span
              data-testid="home-kundli-summary"
              style={{
                fontSize: '13px',
                color: '#FBF5E6',
                fontWeight: 500,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {profileView.kundliStripText}
            </span>
          </div>
          <span style={{color: '#F2A93B', fontSize: '15px', fontWeight: 700, flexShrink: 0}}>›</span>
        </button>
      )}

      {/* 3. PROFILE SWITCH PILLS + ASK BAR WITH CONSISTENT QUESTIONS LEFT */}
      <div className="dv-home-grid">
        <div className="dv-home-col">
      <section
        className="ns-glass"
        data-testid="home-ask-section"
        style={{padding: '16px', display: 'grid', gap: '12px'}}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            flexWrap: 'wrap',
          }}
        >
          <span className="ns-label" data-testid="home-credits-left">
            {formatAskCreditsLeft(creditStatus.remainingCredits, state.language)}
          </span>
        </div>

        {/* Profile picker strip: Me / members / + Add */}
        <div
          data-testid="home-parivaar-card"
          style={{minWidth: 0}}
        >
        <div
          data-testid="home-kiske-liye-picker"
          className="dv-chip-rail"
        >
          {profilePickerItems.map((item) => {
            const active =
              activeProfileId === item.id ||
              (item.isCouple && (activeProfileId === 'us_two' || activeProfileId.startsWith('couple:')));
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`home-profile-chip-${item.id}`}
                aria-pressed={active}
                onClick={() => setSelectedProfileId(item.id)}
                style={{
                  minHeight: '44px',
                  padding: '8px 15px',
                  borderRadius: '999px',
                  border: active
                    ? '1px solid rgba(242,169,59,0.85)'
                    : '1px solid rgba(255,255,255,0.16)',
                  background: active ? 'rgba(242,169,59,0.22)' : 'rgba(255,255,255,0.05)',
                  color: active ? '#FBF5E6' : 'rgba(251,245,230,0.78)',
                  fontSize: '13.5px',
                  fontWeight: active ? 700 : 500,
                  whiteSpace: 'nowrap',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                {item.label}
              </button>
            );
          })}
          <button
            type="button"
            data-testid="home-profile-add-btn"
            onClick={() => openOverlay('family')}
            style={{
              minHeight: '44px',
              padding: '8px 14px',
              borderRadius: '999px',
              border: '1px dashed rgba(242,169,59,0.55)',
              background: 'transparent',
              color: '#F2A93B',
              fontSize: '13.5px',
              fontWeight: 600,
              whiteSpace: 'nowrap',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            + {isHi ? 'जोड़ें' : 'Add'}
          </button>
        </div>
        </div>

        <form
          onSubmit={handleSubmitHomeAsk}
          data-testid="home-ask-bar"
          style={{display: 'flex', gap: '8px', alignItems: 'center'}}
        >
          <input
            type="text"
            className="ns-input"
            value={askInput}
            onChange={(e) => setAskInput(e.target.value)}
            maxLength={280}
            data-testid="home-ask-input"
            aria-label={isHi ? 'अपना सवाल लिखें' : 'Ask a question'}
            placeholder={
              isHi
                ? 'करियर, शादी या पैसे का कोई सवाल पूछें…'
                : isEn
                  ? 'Ask about relationships, career, money, or timing…'
                  : 'Rishte, career, paisa ya timing ka sawaal poochein…'
            }
            style={{
              flex: 1,
              minWidth: 0,
              minHeight: '48px',
              padding: '10px 16px',
              borderRadius: '24px',
              fontSize: '16px',
            }}
          />
          <button
            type="submit"
            className="ns-gold-btn"
            data-testid="home-ask-send-btn"
            aria-label={isHi ? 'पूछें' : 'Ask'}
            style={{
              width: '48px',
              height: '48px',
              minWidth: '48px',
              minHeight: '48px',
              borderRadius: '50%',
              display: 'grid',
              placeItems: 'center',
              padding: 0,
              flexShrink: 0,
            }}
          >
            <Icon name="send" />
          </button>
        </form>

        {/* Optional compact 1-line last-question resume row */}
        {lastAnsweredAsk && (
          <button
            type="button"
            data-testid="home-last-question-card"
            onClick={() => setTab('ask')}
            style={{
              minHeight: '44px',
              padding: '8px 12px',
              borderRadius: '14px',
              border: '1px solid rgba(255,255,255,0.09)',
              background: 'rgba(255,255,255,0.03)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              width: '100%',
              cursor: 'pointer',
              textAlign: 'left',
            }}
          >
            <span
              style={{
                fontSize: '12.5px',
                color: '#CFD6EA',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                minWidth: 0,
              }}
            >
              <strong style={{color: '#F2A93B', fontWeight: 600}}>
                {isHi ? 'आखिरी सवाल: ' : isEn ? 'Last: ' : 'Aakhiri: '}
              </strong>
              {lastAnsweredAsk.question}
            </span>
            <span style={{fontSize: '12px', color: '#F2A93B', fontWeight: 600, flexShrink: 0}}>
              {isHi ? 'पढ़ें →' : 'Read →'}
            </span>
          </button>
        )}
      </section>

      {/* 3B. MISSING BIRTH DETAILS CARD (when a family member has incomplete birth data — never show owner data) */}
      {isViewingMember && profileView.missingBirthDetails ? (
        <section
          className="ns-glass"
          data-testid="home-missing-birth-details-card"
          style={{
            padding: '18px 16px',
            display: 'grid',
            gap: '10px',
            borderColor: 'rgba(242,169,59,0.45)',
          }}
        >
          <span className="ns-label">
            {isHi
              ? `${profileView.displayName} की जन्म जानकारी`
              : isEn
                ? `${profileView.displayName}'s BIRTH DETAILS`
                : `${profileView.displayName} KI BIRTH DETAILS`}
          </span>
          <h2
            style={{
              margin: 0,
              fontFamily: 'var(--serif)',
              fontSize: '20px',
              fontWeight: 500,
              color: '#FBF5E6',
            }}
          >
            {isHi
              ? `${profileView.displayName} की जन्म जानकारी जोड़ें`
              : isEn
                ? `Add ${profileView.displayName}'s birth details`
                : `Add ${profileView.displayName}'s birth details`}
          </h2>
          <p style={{margin: 0, fontSize: '13px', color: 'rgba(251,245,230,0.78)', lineHeight: 1.5}}>
            {isHi
              ? `${profileView.displayName} की कुंडली, आज के हर क्षेत्र का हाल और आगे का रास्ता देखने के लिए उनकी जन्म तिथि और स्थान जोड़ें।`
              : isEn
                ? `Add ${profileView.displayName}'s date and place of birth to view their kundli, daily areas, and road ahead.`
                : `${profileView.displayName} ki kundli, aaj ke areas aur aage ka raasta dekhne ke liye unki birth date aur place add karein.`}
          </p>
          <div style={{display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '4px'}}>
            <button
              type="button"
              data-testid="home-add-member-birth-details-btn"
              onClick={() => openOverlay('family')}
              className="ns-gold-btn"
              style={{
                width: 'auto',
                minHeight: '44px',
                padding: '10px 16px',
                fontSize: '13px',
                borderRadius: '999px',
              }}
            >
              {isHi
                ? `${profileView.displayName} की जानकारी जोड़ें`
                : `Add ${profileView.displayName}'s details`}
            </button>
            <button
              type="button"
              onClick={() => setSelectedProfileId('self')}
              style={{
                minHeight: '44px',
                padding: '10px 14px',
                borderRadius: '999px',
                border: '1px solid rgba(255,255,255,0.2)',
                background: 'rgba(255,255,255,0.06)',
                color: '#FBF5E6',
                fontSize: '12.5px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {isHi ? 'अपना होम देखें' : 'Switch to You'}
            </button>
          </div>
        </section>
      ) : (
        <section
          className="ns-glass"
          data-testid="home-today-for-you-card"
          style={{padding: '18px 16px', display: 'grid', gap: '14px'}}
        >
            <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px'}}>
              <span className="ns-label">
                {isViewingMember
                  ? isHi
                    ? `${profileView.displayName} के लिए आज`
                    : isEn
                      ? `TODAY FOR ${profileView.displayName.toUpperCase()}`
                      : `${profileView.displayName.toUpperCase()} KE LIYE AAJ`
                  : isHi
                    ? 'आपके लिए आज'
                    : isEn
                      ? 'TODAY FOR YOU'
                      : 'AAJ AAPKE LIYE'}
              </span>
              <span
                data-testid="home-today-verdict-word"
                style={{
                  fontSize: '12.5px',
                  fontWeight: 700,
                  color: todaySummary.color,
                  padding: '4px 11px',
                  borderRadius: '999px',
                  background: STATUS_STYLE[todaySummary.status].bg,
                  border: `1px solid ${STATUS_STYLE[todaySummary.status].border}`,
                }}
              >
                {todaySummary.verdictWord}
              </span>
            </div>

            <p
              data-testid="home-daily-note-card"
              style={{
                margin: 0,
                fontFamily: 'var(--serif)',
                fontSize: '17px',
                lineHeight: 1.48,
                color: '#FBF5E6',
              }}
            >
              {todaySummary.explanation}
            </p>

            {/* Why: 1-2 everyday-language chart reasons */}
            <div
              data-testid="home-today-why"
              data-astro-reason={todaySummary.whyReasons[0]}
              style={{
                paddingTop: '10px',
                borderTop: '1px solid rgba(255,255,255,0.1)',
                display: 'grid',
                gap: '6px',
              }}
            >
              <span style={{fontSize: '11px', fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#F2A93B'}}>
                {isHi ? 'क्यों' : isEn ? 'Why' : 'Kyon'}
              </span>
              {todaySummary.whyReasons.map((reason, idx) => (
                <div key={idx} style={{fontSize: '13px', lineHeight: 1.45, color: '#D4D5EE'}}>
                  {reason}
                </div>
              ))}
            </div>

            {/* By area: Career, Money, Relationships, Health (1 line each) */}
            {todayByArea.length > 0 && (
              <div
                data-testid="home-today-by-area-compact"
                style={{
                  paddingTop: '10px',
                  borderTop: '1px solid rgba(255,255,255,0.1)',
                  display: 'grid',
                  gap: '8px',
                }}
              >
                <span style={{fontSize: '11px', fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#F2A93B'}}>
                  {isHi ? 'क्षेत्र के अनुसार' : isEn ? 'By area' : 'Area ke hisaab se'}
                </span>
                {(['dharma', 'artha', 'kama', 'swasthya'] as PillarKey[]).map((areaKey) => {
                  const row = todayByArea.find((r) => r.key === areaKey);
                  if (!row) return null;
                  return (
                    <div
                      key={row.key}
                      data-testid={`home-today-area-${row.key}`}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '98px minmax(0, 1fr)',
                        gap: '8px',
                        alignItems: 'baseline',
                        fontSize: '13px',
                        lineHeight: 1.4,
                      }}
                    >
                      <span style={{fontWeight: 600, color: '#FBF5E6'}}>{row.label}</span>
                      <span style={{color: '#B9BBDD'}}>{row.line}</span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Do (single most important action across all areas + short reason) / Avoid (plain timing phrase) */}
            <div
              data-testid="home-today-do-avoid"
              style={{
                paddingTop: '10px',
                borderTop: '1px solid rgba(255,255,255,0.1)',
                display: 'grid',
                gap: '8px',
                fontSize: '13.5px',
                lineHeight: 1.45,
              }}
            >
              <div style={{display: 'grid', gap: '3px'}}>
                <div>
                  <strong style={{color: '#4FCB8A'}}>{isHi ? 'करें: ' : isEn ? 'Do: ' : 'Karein: '}</strong>
                  <span data-testid="home-today-do-text" style={{color: '#FBF5E6'}}>
                    {todaySummary.doLine}
                  </span>
                </div>
                <div
                  data-testid="home-today-do-reason"
                  style={{fontSize: '12.5px', color: '#B9BBDD', lineHeight: 1.4}}
                >
                  {todaySummary.doReason}
                </div>
              </div>
              <div>
                <strong style={{color: '#F0B44C'}}>{isHi ? 'बचें: ' : isEn ? 'Avoid: ' : 'Bachein: '}</strong>
                <span data-testid="home-today-avoid-text" style={{color: '#D4D5EE'}}>
                  {todaySummary.avoidLine}
                </span>
              </div>
            </div>

            {/* Folded row: Today's timings ⌄ (closed by default, remembers user choice; exact clock times ONLY here) */}
            <div
              style={{
                paddingTop: '6px',
                borderTop: '1px solid rgba(255,255,255,0.1)',
                display: 'grid',
                gap: '10px',
              }}
            >
              <button
                type="button"
                data-testid="home-today-timings-toggle"
                aria-expanded={timingsOpen}
                onClick={handleToggleTimings}
                style={{
                  minHeight: '44px',
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  background: 'transparent',
                  border: 0,
                  padding: '6px 0',
                  color: '#F2A93B',
                  fontSize: '13.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <span>{todaySummary.timings.toggleLabel}</span>
                <span
                  aria-hidden="true"
                  style={{
                    display: 'inline-block',
                    fontSize: '15px',
                    lineHeight: 1,
                    transform: timingsOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                    transition: 'transform 180ms ease',
                  }}
                >
                  ⌄
                </span>
              </button>

              {timingsOpen && (
                <div
                  data-testid="home-today-timings-panel"
                  style={{
                    display: 'grid',
                    gap: '10px',
                    padding: '12px',
                    borderRadius: '14px',
                    background: 'rgba(255,255,255,0.04)',
                    border: '1px solid rgba(255,255,255,0.1)',
                  }}
                >
                  <div style={{display: 'grid', gap: '2px'}}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'baseline',
                        justifyContent: 'space-between',
                        gap: '8px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <span style={{fontSize: '12.5px', fontWeight: 700, color: '#F0B44C'}}>
                        {todaySummary.timings.rahuLabel}
                      </span>
                      <span
                        className="tnum"
                        data-testid="home-timings-rahu-range"
                        style={{fontSize: '13px', fontWeight: 600, color: '#FBF5E6'}}
                      >
                        {todaySummary.timings.rahuRange}
                      </span>
                    </div>
                    <div
                      data-testid="home-timings-rahu-why"
                      style={{fontSize: '12.5px', color: '#B9BBDD', lineHeight: 1.4}}
                    >
                      {todaySummary.timings.rahuExplanation}
                    </div>
                  </div>

                  <div
                    style={{
                      display: 'grid',
                      gap: '2px',
                      paddingTop: '10px',
                      borderTop: '1px solid rgba(255,255,255,0.08)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'baseline',
                        justifyContent: 'space-between',
                        gap: '8px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <span style={{fontSize: '12.5px', fontWeight: 700, color: '#4FCB8A'}}>
                        {todaySummary.timings.bestLabel}
                      </span>
                      <span
                        className="tnum"
                        data-testid="home-timings-best-range"
                        style={{fontSize: '13px', fontWeight: 600, color: '#FBF5E6'}}
                      >
                        {todaySummary.timings.bestRange}
                      </span>
                    </div>
                    <div
                      data-testid="home-timings-best-why"
                      style={{fontSize: '12.5px', color: '#B9BBDD', lineHeight: 1.4}}
                    >
                      {todaySummary.timings.bestExplanation}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </section>
      )}
        </div>

      {!(isViewingMember && profileView.missingBirthDetails) && (
        <div className="dv-home-col">
          {/* 3D. YOUR WEEK: 7 day cells with colour bars + See 90 days link to Disha */}
          <div data-testid="home-road-ahead-card">
          <section
            className="ns-glass"
            data-testid="home-your-week-card"
            style={{padding: '16px', display: 'grid', gap: '12px'}}
          >
            <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px'}}>
              <span className="ns-label">
                {isHi ? 'आपका सप्ताह' : isEn ? 'YOUR WEEK' : 'AAPKA HAFTA'}
              </span>
              <button
                type="button"
                data-testid="home-see-90-days-btn"
                onClick={() => setTab('plan')}
                style={{
                  minHeight: '44px',
                  padding: '6px 4px',
                  background: 'none',
                  border: 0,
                  color: '#F2A93B',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                {isHi ? '90 दिन देखें →' : isEn ? 'See 90 days →' : '90 din dekhein →'}
              </button>
            </div>
            <div style={{display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: '6px'}}>
              {yourWeekDays.map((day) => (
                <div
                  key={day.key}
                  style={{
                    padding: '9px 4px',
                    borderRadius: '14px',
                    background: 'rgba(255,255,255,0.04)',
                    border: '1px solid rgba(255,255,255,0.09)',
                    display: 'grid',
                    justifyItems: 'center',
                    gap: '6px',
                  }}
                >
                  <span style={{fontSize: '11px', color: '#B9BBDD'}}>{day.weekday}</span>
                  <span className="tnum" style={{fontSize: '13px', fontWeight: 700, color: '#FBF5E6'}}>
                    {day.dayNum}
                  </span>
                  <span
                    style={{
                      width: '22px',
                      height: '4px',
                      borderRadius: '999px',
                      background: day.color,
                      display: 'block',
                    }}
                  />
                </div>
              ))}
            </div>
          </section>
          </div>

          {/* 3E. ONE MOVE FOR TODAY */}
          <div data-testid="home-aapke-kadam-card">
          <section
            className="ns-glass"
            data-testid="home-one-move-card"
            data-astro-reason={activeMove.reason}
            style={{padding: '18px 16px', display: 'grid', gap: '12px'}}
          >
            <span className="ns-label">
              {isHi ? 'आज का एक कदम' : isEn ? 'ONE MOVE FOR TODAY' : 'AAJ KA EK KADAM'}
            </span>
            <div style={{fontFamily: 'var(--serif)', fontSize: '18px', lineHeight: 1.4, color: '#FBF5E6'}}>
              {activeMove.text}
            </div>
            <div style={{fontSize: '12.5px', lineHeight: 1.45, color: '#B9BBDD'}}>
              {activeMove.reason}
            </div>
            <div style={{display: 'flex', gap: '10px', flexWrap: 'wrap'}}>
              <button
                type="button"
                data-testid="home-move-accept-btn"
                onClick={() => {
                  setMoveAccepted(true);
                  void acceptTodayMoveAction?.(activeMove.text);
                  showToast(
                    isHi ? 'तय हो गया — आज इसी कदम पर टिकें।' : 'Committed — one calm step today.'
                  );
                }}
                style={{
                  minHeight: '44px',
                  padding: '9px 16px',
                  borderRadius: '999px',
                  border: moveAccepted ? '1px solid rgba(79,203,138,0.55)' : 0,
                  background: moveAccepted
                    ? 'rgba(79,203,138,0.18)'
                    : 'linear-gradient(135deg, #F7B84F 0%, #E8923A 100%)',
                  color: moveAccepted ? '#6FE3A5' : '#0E1030',
                  fontSize: '13.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {moveAccepted
                  ? isHi
                    ? '✓ तय किया'
                    : "✓ I'm on it"
                  : isHi
                    ? 'मैं यह करूँगा/करूँगी'
                    : isEn
                      ? "I'll do this"
                      : 'Main yeh karunga'}
              </button>
              <button
                type="button"
                data-testid="home-move-another-btn"
                onClick={() => {
                  setMoveAccepted(false);
                  setMoveIndex((i) => i + 1);
                }}
                style={{
                  minHeight: '44px',
                  padding: '9px 16px',
                  borderRadius: '999px',
                  border: '1px solid rgba(255,255,255,0.2)',
                  background: 'rgba(255,255,255,0.06)',
                  color: '#FBF5E6',
                  fontSize: '13.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {isHi ? 'दूसरा सुझाव' : isEn ? 'Another' : 'Doosra'}
              </button>
            </div>
          </section>
          </div>

          {/* 3F. WAITING ON YOU (up to 2 items) */}
          <section
            className="ns-glass"
            data-testid="home-waiting-on-you-card"
            style={{padding: '16px', display: 'grid', gap: '10px'}}
          >
            <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px'}}>
              <span className="ns-label">
                {isHi ? 'आपका इंतज़ार' : isEn ? 'WAITING ON YOU' : 'AAPKA INTEZAAR'}
              </span>
              <button
                type="button"
                data-testid="home-sort-thoughts-link"
                onClick={() => openOverlay('brain_dump')}
                style={{
                  minHeight: '44px',
                  padding: '6px 4px',
                  background: 'none',
                  border: 0,
                  color: '#F2A93B',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {isHi ? 'विचार व्यवस्थित करें →' : 'Sort my thoughts →'}
              </button>
            </div>
            {waitingItems.length > 0 ? (
              <div style={{display: 'grid', gap: '8px'}}>
                {waitingItems.map((loop) => (
                  <button
                    key={loop.id}
                    type="button"
                    onClick={() => openOverlay('brain_dump')}
                    style={{
                      minHeight: '44px',
                      padding: '10px 12px',
                      borderRadius: '14px',
                      background: 'rgba(255,255,255,0.04)',
                      border: '1px solid rgba(255,255,255,0.1)',
                      color: '#FBF5E6',
                      fontSize: '13.5px',
                      textAlign: 'left',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '10px',
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{minWidth: 0}}>{loop.text}</span>
                    <span style={{color: '#F2A93B', flexShrink: 0}}>›</span>
                  </button>
                ))}
              </div>
            ) : (
              <div style={{fontSize: '13.5px', color: '#B9BBDD', lineHeight: 1.45}}>
                {isHi
                  ? 'अभी कोई अधूरा काम नहीं है। मन में कुछ चल रहा हो तो यहाँ व्यवस्थित करें।'
                  : isEn
                    ? 'Nothing waiting right now. Drop what is on your mind into Sort my thoughts anytime.'
                    : 'Abhi kuch pending nahi hai. Mann mein kuch chal raha ho toh Sort my thoughts kholein.'}
              </div>
            )}
          </section>
        </div>
      )}
      </div>
    </div>
  );
};
