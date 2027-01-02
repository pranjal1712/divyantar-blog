import React, {Suspense, lazy, useState} from 'react';
import {ErrorBoundary} from './components/ErrorBoundary';
import {LegalPages} from './components/screens/LegalPages';
import {PublicAboutPage} from './components/screens/PublicAboutPage';
import {PublicGuidesHubPage} from './components/screens/PublicGuidesHubPage';
import {PublicHindiLandingPage} from './components/screens/PublicHindiLandingPage';
import {PublicLandingPage} from './components/screens/PublicLandingPage';
import {PublicNotFoundPage} from './components/screens/PublicNotFoundPage';
import {PublicPricingPage} from './components/screens/PublicPricingPage';
import {PublicRashiHubPage} from './components/screens/PublicRashiHubPage';
import {PublicRashiPage} from './components/screens/PublicRashiPage';
import {PublicQuestionGuidePage} from './components/screens/PublicQuestionGuidePage';
import {PublicSamplePage} from './components/screens/PublicSamplePage';
import {PublicTopicPage} from './components/screens/PublicTopicPage';
import {RASHI_BY_SLUG, TOPIC_PAGE_BY_PATH, type ZodiacSlug} from '../config/contentPages';
import {QUESTION_GUIDE_BY_PATH} from '../config/questionPages';

// Code-split heavy app shell (Firebase Auth, AppStore, astronomy-engine, tabs, overlays)
// and admin/console routes so public marketing pages ship minimal JS and never load Firebase at startup.
const LazyAppClientShell = lazy(() => import('./AppClientShell'));
const LazyConsoleRouter = lazy(() => import('./ConsoleRouter'));

export function shouldShowPublicLanding(opts: {
  pathname: string;
  authReady: boolean;
  uid: string | null;
  screen: string;
  enteredAppFlow: boolean;
}): boolean {
  const isRootPath = opts.pathname === '' || opts.pathname === '/';
  return (
    isRootPath &&
    opts.authReady &&
    !opts.uid &&
    opts.screen === 'welcome' &&
    !opts.enteredAppFlow
  );
}

function isConsoleOrAdminRoute(pathname: string): boolean {
  return (
    pathname === '/admin' ||
    pathname === '/admin/chart' ||
    pathname === '/admin/content' ||
    pathname === '/design-system' ||
    pathname === '/console' ||
    pathname.startsWith('/console/')
  );
}

const LazyRouteFallback: React.FC = () => (
  <div
    data-testid="lazy-route-fallback"
    role="status"
    aria-live="polite"
    aria-label="Loading Divyantar"
    className="flex min-h-dvh w-full items-center justify-center bg-[#0E1030] px-4 text-[#FBF5E6]"
  >
    <div className="flex flex-col items-center gap-3 text-center">
      <div className="h-8 w-8 rounded-full border-2 border-[#F7B84F]/30 border-t-[#F7B84F] animate-spin" />
      <p className="text-sm text-[#B9BBDD]">Opening your chart space…</p>
    </div>
  </div>
);

export interface AppProps {
  initialPathname?: string;
}

export default function App(props: AppProps) {
  const {initialPathname} = props ?? {};
  const [rootAppLaunch, setRootAppLaunch] = useState<{
    mode: 'start' | 'login';
    question?: string;
  } | null>(null);

  const rawPathname =
    typeof initialPathname === 'string'
      ? initialPathname.replace(/\/+$/, '')
      : typeof window !== 'undefined'
        ? window.location.pathname.replace(/\/+$/, '')
        : '';

  if (typeof window !== 'undefined' && !initialPathname && rawPathname === '/compass') {
    try {
      window.history.replaceState({}, '', '/disha');
    } catch {
      // ignore history restrictions in sandboxed preview iframes
    }
  }
  const pathname = rawPathname === '/compass' ? '/disha' : rawPathname;

  if (pathname === '/about') {
    return (
      <ErrorBoundary>
        <PublicAboutPage />
      </ErrorBoundary>
    );
  }

  if (pathname === '/pricing') {
    return (
      <ErrorBoundary>
        <PublicPricingPage />
      </ErrorBoundary>
    );
  }

  if (pathname === '/sample') {
    return (
      <ErrorBoundary>
        <PublicSamplePage />
      </ErrorBoundary>
    );
  }

  if (pathname === '/terms') {
    return (
      <ErrorBoundary>
        <LegalPages page="terms" />
      </ErrorBoundary>
    );
  }

  if (pathname === '/privacy') {
    return (
      <ErrorBoundary>
        <LegalPages page="privacy" />
      </ErrorBoundary>
    );
  }

  if (pathname === '/refund-policy') {
    return (
      <ErrorBoundary>
        <LegalPages page="refund-policy" />
      </ErrorBoundary>
    );
  }

  if (pathname === '/contact') {
    return (
      <ErrorBoundary>
        <LegalPages page="contact" />
      </ErrorBoundary>
    );
  }

  if (pathname === '/rashi') {
    return (
      <ErrorBoundary>
        <PublicRashiHubPage />
      </ErrorBoundary>
    );
  }

  if (pathname === '/guides') {
    return (
      <ErrorBoundary>
        <PublicGuidesHubPage />
      </ErrorBoundary>
    );
  }

  if (pathname === '/hi') {
    return (
      <ErrorBoundary>
        <PublicHindiLandingPage />
      </ErrorBoundary>
    );
  }

  if (pathname.startsWith('/rashi/')) {
    const slug = pathname.slice('/rashi/'.length) as ZodiacSlug;
    if (Object.prototype.hasOwnProperty.call(RASHI_BY_SLUG, slug)) {
      return (
        <ErrorBoundary>
          <PublicRashiPage slug={slug} />
        </ErrorBoundary>
      );
    }
  }

  const matchedTopic = TOPIC_PAGE_BY_PATH[pathname];
  if (matchedTopic) {
    return (
      <ErrorBoundary>
        <PublicTopicPage slug={matchedTopic.slug} lang={matchedTopic.lang} />
      </ErrorBoundary>
    );
  }

  const matchedQuestionGuide = QUESTION_GUIDE_BY_PATH[pathname];
  if (matchedQuestionGuide) {
    return (
      <ErrorBoundary>
        <PublicQuestionGuidePage page={matchedQuestionGuide} />
      </ErrorBoundary>
    );
  }

  if (isConsoleOrAdminRoute(pathname)) {
    return (
      <ErrorBoundary>
        <Suspense fallback={<LazyRouteFallback />}>
          <LazyConsoleRouter pathname={pathname} />
        </Suspense>
      </ErrorBoundary>
    );
  }

  const startInAppFlow =
    pathname === '/start' || pathname === '/app' || pathname === '/login' || pathname === '/disha';

  // Root landing page renders synchronously with zero Firebase / AppStore overhead.
  // Firebase Auth & the app bundle load ONLY when the user taps Start/Login or submits a question.
  if ((pathname === '' || pathname === '/') && !rootAppLaunch) {
    return (
      <ErrorBoundary>
        <PublicLandingPage
          onStartApp={(mode = 'start', question) => {
            setRootAppLaunch({mode, question});
          }}
        />
      </ErrorBoundary>
    );
  }

  if (pathname === '' || pathname === '/' || startInAppFlow) {
    return (
      <ErrorBoundary>
        <Suspense fallback={<LazyRouteFallback />}>
          <LazyAppClientShell
            pathname={pathname}
            startInAppFlow={startInAppFlow || Boolean(rootAppLaunch)}
            initialMode={rootAppLaunch?.mode}
            initialQuestion={rootAppLaunch?.question}
            shouldShowLanding={shouldShowPublicLanding}
          />
        </Suspense>
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <PublicNotFoundPage />
    </ErrorBoundary>
  );
}
