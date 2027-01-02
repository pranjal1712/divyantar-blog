import React, {useEffect, useRef, useState} from 'react';
import './index.css';
import {BottomTabs} from './components/BottomTabs';
import {NightSkyBackdrop} from './components/NightSkyBackdrop';
import {OfflineIndicator} from './components/PWAInstallButton';
import {Sidebar} from './components/Sidebar';
import {SvgSprites} from './components/SvgSprites';
import {Toast} from './components/Toast';
import {BirthChartOverlay} from './components/overlays/BirthChartOverlay';
import {CallOverlay} from './components/overlays/CallOverlay';
import {DecisionSessionOverlay} from './components/overlays/DecisionSessionOverlay';
import {ExitSurveyModal} from './components/overlays/ExitSurveyModal';
import {FamilyOverlay} from './components/overlays/FamilyOverlay';
import {HowAdviceMadeOverlay} from './components/overlays/HowAdviceMadeOverlay';
import {MyFocusOverlay} from './components/overlays/MyFocusOverlay';
import {MyProgressOverlay} from './components/overlays/MyProgressOverlay';
import {PersonalContextOverlay} from './components/overlays/PersonalContextOverlay';
import {PlansOverlay} from './components/overlays/PlansOverlay';
import {ProfileOverlay} from './components/overlays/ProfileOverlay';
import {ReportOverlay} from './components/overlays/ReportOverlay';
import {RetreatOverlay} from './components/overlays/RetreatOverlay';
import {TellUsMoreOverlay} from './components/overlays/TellUsMoreOverlay';
import {TodayNoteOverlay} from './components/overlays/TodayNoteOverlay';
import {WeeklyCheckInOverlay} from './components/overlays/WeeklyCheckInOverlay';
import {YourSeasonOverlay} from './components/overlays/YourSeasonOverlay';
import {BrainDumpOverlay} from './components/v2/BrainDumpOverlay';
import {SundayReviewOverlay} from './components/v2/SundayReviewOverlay';
import {MoneyRoomOverlay} from './components/v2/MoneyRoomOverlay';
import {CareerRoomOverlay} from './components/v2/CareerRoomOverlay';
import {ReportPreviewOverlay} from './components/v2/ReportPreviewOverlay';
import {AboutScreen} from './components/screens/AboutScreen';
import {ConsentScreen} from './components/screens/ConsentScreen';
import {ContextScreen} from './components/screens/ContextScreen';
import {FirstReadingScreen} from './components/screens/FirstReadingScreen';
import {IntakeScreen} from './components/screens/IntakeScreen';
import {LanguageScreen} from './components/screens/LanguageScreen';
import {PhoneLoginScreen} from './components/screens/PhoneLoginScreen';
import {PreparingScreen} from './components/screens/PreparingScreen';
import {PublicLandingPage} from './components/screens/PublicLandingPage';
import {SituationScreen} from './components/screens/SituationScreen';
import {WelcomeScreen} from './components/screens/WelcomeScreen';
import {AskTab} from './components/tabs/AskTab';
import {GuideTab} from './components/tabs/GuideTab';
import {HomeTab} from './components/tabs/HomeTab';
import {PlanTab} from './components/tabs/PlanTab';
import {ReportsTab} from './components/tabs/ReportsTab';
import {ServicesTab} from './components/tabs/ServicesTab';
import {trackPageView} from './lib/analytics';
import {api, STORAGE_ERROR_EVENT} from './lib/api';
import {auth} from './lib/firebase';
import {
  readFunnelDraft,
  readLanguageFromUrlSearch,
  readQuestionFromUrlSearch,
  resolveFunnelResumeStep,
  saveFunnelDraft,
} from './lib/funnelDraft';
import {AppStoreProvider, useAppStore} from './store/useAppStore';
import type {OverlayId, ReportKey, TabId} from './types/divtara';

export interface AppClientShellProps {
  pathname?: string;
  startInAppFlow?: boolean;
  initialMode?: 'start' | 'login';
  initialQuestion?: string;
  shouldShowLanding?: (opts: {
    pathname: string;
    authReady: boolean;
    uid: string | null;
    screen: string;
    enteredAppFlow: boolean;
  }) => boolean;
}

const InnerAppShell: React.FC<AppClientShellProps> = ({
  pathname = '',
  startInAppFlow = false,
  initialMode,
  initialQuestion,
  shouldShowLanding,
}) => {
  const {
    state,
    setTab,
    goScreen,
    setLanguage,
    setPendingAskQuestion,
    openOverlay,
    openPlansOverlay,
    openTodayNote,
    setSelectedPlanWeekNumber,
  } = useAppStore();
  const viewRef = useRef<HTMLDivElement>(null);
  const handledDeepLinkRef = useRef<boolean>(false);
  const handledFunnelResumeRef = useRef<boolean>(false);
  const [enteredAppFlow, setEnteredAppFlow] = useState(startInAppFlow);
  const [previewMemoryMode, setPreviewMemoryMode] = useState(false);
  const [storageIssueMessage, setStorageIssueMessage] = useState<string | null>(null);
  const [retryingStorage, setRetryingStorage] = useState(false);

  const checkStorageHealth = React.useCallback(async (fresh = false) => {
    try {
      const health = await api.getHealth(fresh);
      if (health?.storageMode === 'memory') {
        if (health.isPreview) {
          setPreviewMemoryMode(true);
          setStorageIssueMessage(null);
        } else {
          setPreviewMemoryMode(false);
          setStorageIssueMessage(
            "Having trouble saving right now — please try again in a moment."
          );
        }
      } else {
        setPreviewMemoryMode(false);
        setStorageIssueMessage(null);
      }
    } catch {
      // non-blocking health check
    }
  }, []);

  useEffect(() => {
    void checkStorageHealth(false);
  }, [checkStorageHealth]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onStorageError = (ev: Event) => {
      const detail = (ev as CustomEvent<{message?: string}>).detail;
      setStorageIssueMessage(
        detail?.message || "Couldn't save right now — please try again."
      );
    };
    window.addEventListener(STORAGE_ERROR_EVENT, onStorageError);
    return () => {
      window.removeEventListener(STORAGE_ERROR_EVENT, onStorageError);
    };
  }, []);

  const initialAppPageViewSyncedRef = useRef(false);

  useEffect(() => {
    if (viewRef.current) {
      viewRef.current.scrollTop = 0;
    }
    if (state.authReady) {
      const virtualPath =
        state.screen === 'app'
          ? `/app/${state.tab}`
          : enteredAppFlow || pathname !== ''
            ? `${pathname || '/app'}/${state.screen}`
            : '/';
      const isInitialHydration = !initialAppPageViewSyncedRef.current;
      initialAppPageViewSyncedRef.current = true;
      trackPageView(virtualPath, undefined, {skipInitialMetaDuplicate: isInitialHydration});
    }
  }, [state.authReady, state.screen, state.tab, enteredAppFlow, pathname]);

  // Resume funnel draft or carry URL ?q= and ?lang= into Step 2 (Birth details) or Login
  useEffect(() => {
    if (handledFunnelResumeRef.current) return;
    if (!state.authReady || state.uid || !enteredAppFlow) return;
    handledFunnelResumeRef.current = true;

    const urlLang = readLanguageFromUrlSearch();
    if (urlLang) {
      setLanguage(urlLang);
      saveFunnelDraft({lang: urlLang});
    }

    const cleanedInitialQ = initialQuestion?.trim().slice(0, 280) || '';
    const urlQ = cleanedInitialQ || readQuestionFromUrlSearch();
    if (urlQ) {
      saveFunnelDraft({question: urlQ, step: 'about'});
      setPendingAskQuestion(urlQ);
    }

    if (pathname === '/login' || initialMode === 'login') {
      goScreen('phone');
      return;
    }

    const draft = readFunnelDraft();
    const resumeStep = resolveFunnelResumeStep(draft, urlQ);
    if (resumeStep === 'phone') {
      goScreen('phone');
    } else if (resumeStep === 'about') {
      goScreen('about');
    }
  }, [
    enteredAppFlow,
    state.authReady,
    state.uid,
    pathname,
    initialMode,
    initialQuestion,
    goScreen,
    setLanguage,
    setPendingAskQuestion,
  ]);

  // Handle push notification deep links (?n=<logId>&overlay=checkin|today|season&tab=guide&week=3)
  useEffect(() => {
    if (handledDeepLinkRef.current) return;
    if (!state.authReady || !state.uid || state.screen !== 'app') return;
    if (typeof window === 'undefined') return;

    const params = new URLSearchParams(window.location.search);
    const notifId = params.get('n')?.trim();
    const overlayParam = params.get('overlay')?.trim();
    const tabParam = params.get('tab')?.trim();
    const weekParam = params.get('week')?.trim();
    const planParam = params.get('plan')?.trim().toLowerCase();

    if (!notifId && !overlayParam && !tabParam && !weekParam && !planParam) {
      handledDeepLinkRef.current = true;
      return;
    }

    handledDeepLinkRef.current = true;

    if (notifId && auth.currentUser) {
      auth.currentUser
        .getIdToken()
        .then((idToken) => api.trackPushOpen(notifId, idToken))
        .catch(() => {});
    }

    if (tabParam && ['home', 'ask', 'plan', 'reports', 'guide', 'more'].includes(tabParam)) {
      setTab(tabParam as TabId);
    } else if (weekParam) {
      setTab('plan');
    }

    if (weekParam) {
      const parsedWeek = Number(weekParam);
      if (Number.isInteger(parsedWeek) && parsedWeek >= 1 && parsedWeek <= 12) {
        setSelectedPlanWeekNumber(parsedWeek);
      }
    }

    if (planParam === 'plus' || planParam === 'family') {
      openPlansOverlay('parivaar');
    } else if (overlayParam === 'today') {
      openTodayNote();
    } else if (
      overlayParam &&
      ['checkin', 'season', 'focus', 'progress', 'personal_context', 'chart', 'call', 'profile', 'family', 'plans'].includes(
        overlayParam
      )
    ) {
      openOverlay(overlayParam as OverlayId);
    }

    try {
      window.history.replaceState({}, '', window.location.pathname);
    } catch {
      // ignore history errors in sandboxed iframes
    }
  }, [
    state.authReady,
    state.uid,
    state.screen,
    setTab,
    openOverlay,
    openPlansOverlay,
    openTodayNote,
    setSelectedPlanWeekNumber,
  ]);

  const renderMainContent = () => {
    if (!state.authReady) {
      return (
        <div
          className="flow flow-step"
          data-testid="app-auth-loading-skeleton"
          role="status"
          aria-live="polite"
          aria-label="Loading your space"
        >
          <div
            className="flow-inner"
            style={{
              padding: '24px 18px',
              display: 'grid',
              gap: '14px',
              maxWidth: '520px',
              margin: '0 auto',
              width: '100%',
            }}
          >
            <div style={{display: 'flex', gap: '8px', overflow: 'hidden'}}>
              <div className="skel-line" style={{width: '96px', height: '34px', borderRadius: '10px'}} />
              <div className="skel-line" style={{width: '74px', height: '34px', borderRadius: '10px'}} />
              <div className="skel-line" style={{width: '90px', height: '34px', borderRadius: '10px'}} />
            </div>
            <div className="card" style={{padding: '16px', display: 'grid', gap: '10px'}}>
              <div className="skel-line" style={{width: '42%', height: '12px'}} />
              <div className="skel-line" style={{width: '86%', height: '18px'}} />
              <div className="skel-line" style={{width: '68%', height: '14px'}} />
            </div>
            <div className="card" style={{padding: '16px', display: 'grid', gap: '10px'}}>
              <div className="skel-line" style={{width: '36%', height: '12px'}} />
              <div className="skel-line" style={{width: '92%', height: '16px'}} />
              <div className="skel-line" style={{width: '78%', height: '14px'}} />
            </div>
          </div>
        </div>
      );
    }

    switch (state.screen) {
      case 'welcome':
        return <WelcomeScreen />;
      case 'phone':
        return <PhoneLoginScreen />;
      case 'language':
        return <LanguageScreen />;
      case 'consent':
        return <ConsentScreen />;
      case 'about':
        return <AboutScreen />;
      case 'first_reading':
        return <FirstReadingScreen />;
      case 'situation':
        return <SituationScreen />;
      case 'context':
        return <ContextScreen />;
      case 'intake':
        return <IntakeScreen />;
      case 'prep':
        return <PreparingScreen />;
      case 'app':
        switch (state.tab) {
          case 'home':
            return <HomeTab />;
          case 'ask':
            return <AskTab />;
          case 'plan':
            return <PlanTab />;
          case 'reports':
            return <ReportsTab />;
          case 'guide':
            return <GuideTab />;
          case 'more':
            return <ServicesTab />;
        }
    }
  };

  const renderOverlayContent = () => {
    if (!state.overlay) return null;
    if (state.overlay.startsWith('report:')) {
      const key = state.overlay.split(':')[1] as ReportKey;
      return <ReportOverlay reportKey={key} />;
    }
    switch (state.overlay) {
      case 'chart':
        return <BirthChartOverlay />;
      case 'today':
        return <TodayNoteOverlay />;
      case 'profile':
        return <ProfileOverlay />;
      case 'focus':
        return <MyFocusOverlay />;
      case 'progress':
        return <MyProgressOverlay />;
      case 'season':
        return <YourSeasonOverlay />;
      case 'personal_context':
        return <PersonalContextOverlay />;
      case 'checkin':
        return <WeeklyCheckInOverlay />;
      case 'engine':
        return <HowAdviceMadeOverlay />;
      case 'session':
        return <DecisionSessionOverlay />;
      case 'retreat':
        return <RetreatOverlay />;
      case 'call':
        return <CallOverlay />;
      case 'tell_us_more':
        return <TellUsMoreOverlay />;
      case 'brain_dump':
        return <BrainDumpOverlay />;
      case 'sunday_review':
        return <SundayReviewOverlay />;
      case 'money_room':
        return <MoneyRoomOverlay />;
      case 'career_room':
        return <CareerRoomOverlay />;
      case 'report_preview':
        return <ReportPreviewOverlay />;
      case 'family':
        return <FamilyOverlay />;
      case 'plans':
        return <PlansOverlay />;
      default:
        return null;
    }
  };

  if (
    shouldShowLanding &&
    shouldShowLanding({
      pathname,
      authReady: state.authReady,
      uid: state.uid,
      screen: state.screen,
      enteredAppFlow,
    })
  ) {
    return (
      <PublicLandingPage
        onStartApp={(mode, question) => {
          const cleanedQ = question?.trim().slice(0, 280) || '';
          if (cleanedQ) {
            saveFunnelDraft({question: cleanedQ, step: 'about'});
            setPendingAskQuestion(cleanedQ);
            handledFunnelResumeRef.current = true;
            setEnteredAppFlow(true);
            goScreen('about');
            return;
          }
          if (mode === 'login') {
            handledFunnelResumeRef.current = true;
            setEnteredAppFlow(true);
            goScreen('phone');
            return;
          }
          const draft = readFunnelDraft();
          const resume = resolveFunnelResumeStep(draft, null);
          handledFunnelResumeRef.current = true;
          setEnteredAppFlow(true);
          if (resume === 'phone') {
            goScreen('phone');
          } else if (resume === 'about') {
            goScreen('about');
          }
        }}
      />
    );
  }

  return (
    <>
      <NightSkyBackdrop />
      <SvgSprites />
      <div
        className="app"
        data-mode={state.screen === 'app' ? 'app' : 'flow'}
        data-area={state.activeHomeTab || state.primaryFocus || 'dharma'}
        style={{position: 'relative', zIndex: 1, background: 'transparent'}}
      >
        <Sidebar />
        <main className="main" style={{background: 'transparent'}}>
          <div className="screen" style={{background: 'transparent'}}>
            <Toast />
            {storageIssueMessage && (
              <div
                data-testid="storage-retry-banner"
                role="alert"
                style={{
                  position: 'sticky',
                  top: 0,
                  zIndex: 45,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '10px',
                  padding: '8px 12px',
                  background: 'rgba(217, 119, 87, 0.2)',
                  borderBottom: '1px solid rgba(217, 119, 87, 0.45)',
                  color: '#FDE8DF',
                  fontSize: '12.5px',
                  fontWeight: 500,
                }}
              >
                <span>{storageIssueMessage}</span>
                <button
                  type="button"
                  disabled={retryingStorage}
                  onClick={() => {
                    setRetryingStorage(true);
                    void checkStorageHealth(true).finally(() => setRetryingStorage(false));
                  }}
                  style={{
                    padding: '3px 10px',
                    borderRadius: '6px',
                    border: '1px solid rgba(253, 232, 223, 0.5)',
                    background: 'rgba(255, 255, 255, 0.12)',
                    color: '#FFF',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: retryingStorage ? 'wait' : 'pointer',
                  }}
                >
                  {retryingStorage ? 'Checking…' : 'Retry'}
                </button>
              </div>
            )}
            {previewMemoryMode && !storageIssueMessage && (
              <div
                data-testid="preview-memory-badge"
                role="status"
                style={{
                  position: 'sticky',
                  top: 0,
                  zIndex: 40,
                  display: 'flex',
                  justifyContent: 'center',
                  padding: '5px 10px',
                  background: 'rgba(242, 169, 59, 0.18)',
                  borderBottom: '1px solid rgba(242, 169, 59, 0.35)',
                  color: '#F7B84F',
                  fontSize: '11.5px',
                  fontWeight: 600,
                  letterSpacing: '0.01em',
                }}
              >
                Preview: data not saved
              </div>
            )}
            <div
              ref={viewRef}
              key={`${state.screen}-${state.tab}`}
              className={`view fade ns-screen-enter${state.screen === 'app' ? '' : ' notab'}`}
            >
              {renderMainContent()}
            </div>
            <BottomTabs />
            <div className={`overlay${state.overlay ? ' on' : ''}`}>
              {renderOverlayContent()}
            </div>
            <ExitSurveyModal />
            <OfflineIndicator />
          </div>
        </main>
      </div>
    </>
  );
};

export default function AppClientShell(props: AppClientShellProps) {
  return (
    <AppStoreProvider initialTab={props.pathname === '/disha' ? 'plan' : 'home'}>
      <InnerAppShell {...props} />
    </AppStoreProvider>
  );
}
