import React, {useEffect, useMemo, useRef, useState} from 'react';
import {clearFunnelDraft, readFunnelDraft} from '../../lib/funnelDraft';
import {useAppStore} from '../../store/useAppStore';
import {ChartGenerationLoader, extractChartPrecision} from './ChartGenerationLoader';

export const PreparingScreen: React.FC = () => {
  const {
    state,
    testingOpenReport,
    goScreen,
    setTab,
    completePhase4Onboarding,
    generateUserSummary,
    generateUserClarityPack,
  } = useAppStore();
  const [completedCount, setCompletedCount] = useState(0);
  const startedRef = useRef(false);
  const lang = state.language ?? 'en';
  const isHi = lang === 'hi';
  const isHinglish = lang === 'hinglish';

  const queuedQuestion =
    state.pendingAskQuestion?.trim() || readFunnelDraft()?.question?.trim() || '';
  const hasQuestion = Boolean(queuedQuestion);
  const steps = isHi
    ? [
        'ग्रह स्थापित हो गए',
        'वर्तमान दशा मिल गई',
        hasQuestion ? 'आपके सवाल से मिलान पूरा' : 'आपका मार्गदर्शन तैयार है',
      ]
    : isHinglish
      ? [
          'Planets set ho gaye',
          'Current period mil gaya',
          hasQuestion ? 'Aapke sawaal se match ho gaya' : 'Aapki guidance tayyar hai',
        ]
      : [
          'Planets placed',
          'Current period found',
          hasQuestion ? 'Your question matched' : 'Your guidance is ready',
        ];

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    let active = true;
    const timers: number[] = [];

    timers.push(
      window.setTimeout(() => {
        if (active) setCompletedCount((c) => Math.max(c, 1));
      }, 480)
    );
    timers.push(
      window.setTimeout(() => {
        if (active) setCompletedCount((c) => Math.max(c, 2));
      }, 1150)
    );

    const minDisplayDelay = new Promise((resolve) => {
      timers.push(window.setTimeout(resolve, 1850));
    });

    const runPipeline = async (): Promise<{needsBirthDetails?: boolean; handledNavigation?: boolean}> => {
      // Post-OTP funnel completion: user entered Question -> Birth Details -> Phone OTP.
      // Save their birth details while the chart-generation animation plays, then enter Ask!
      if (!state.onboardingCompleted) {
        if (state.birthPlace && state.name.trim() && state.dob.trim()) {
          const res = await completePhase4Onboarding({
            initialQuestion: queuedQuestion,
            primaryFocus: 'dharma',
          });
          if (res.ok) {
            clearFunnelDraft();
            return {handledNavigation: true};
          }
          return {needsBirthDetails: true};
        }
        return {needsBirthDetails: true};
      }

      await generateUserSummary(true);
      if (testingOpenReport && active) {
        await generateUserClarityPack();
      }
      return {};
    };

    Promise.all([runPipeline(), minDisplayDelay])
      .then(([pipelineRes]) => {
        if (!active) return;
        if (pipelineRes?.needsBirthDetails) {
          goScreen('about');
          return;
        }
        setCompletedCount(3);
        if (pipelineRes?.handledNavigation) {
          return;
        }
        timers.push(
          window.setTimeout(() => {
            if (!active) return;
            setTab(queuedQuestion ? 'ask' : testingOpenReport ? 'plan' : 'home');
            goScreen('app');
          }, 480)
        );
      })
      .catch(() => {
        if (!active) return;
        goScreen(state.onboardingCompleted ? 'app' : 'about');
      });

    return () => {
      active = false;
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [
    completePhase4Onboarding,
    generateUserSummary,
    generateUserClarityPack,
    testingOpenReport,
    queuedQuestion,
    state.onboardingCompleted,
    state.birthPlace,
    state.name,
    state.dob,
    goScreen,
    setTab,
  ]);

  const birthSeed = `${state.dob || ''}:${state.tob || ''}:${state.name || ''}`;
  const chartPrecision = useMemo(() => extractChartPrecision(state.chart), [state.chart]);
  const title = isHi
    ? 'आपकी कुंडली पढ़ी जा रही है'
    : isHinglish
      ? 'Aapki kundli padh rahe hain'
      : 'Reading your chart';
  const subtitle = isHi
    ? 'कुछ ही पल लगेंगे।'
    : isHinglish
      ? 'Bas kuch pal lagenge.'
      : 'Just a quiet moment.';

  return (
    <div className="ns-logo-orbit-host">
      <ChartGenerationLoader
        title={title}
        subtitle={subtitle}
        steps={steps}
        completedCount={completedCount}
        language={lang}
        birthSeed={birthSeed}
        chartPrecision={chartPrecision}
      />
    </div>
  );
};
