import type {ReactNode} from 'react';
import {createRoot, hydrateRoot} from 'react-dom/client';
import App from './App.tsx';
import {installClarityInputMasking} from './lib/analytics.ts';
import {installGlobalErrorHandlers} from './lib/errorReporting.ts';
import {captureLandingAttribution} from './lib/landingAttribution.ts';
import './public.css';

// Capture first-touch & last-touch attribution immediately on first paint/load
// (before any SPA route transition or auth redirect can alter query params/referrer).
captureLandingAttribution();
installGlobalErrorHandlers();
installClarityInputMasking();

const rootEl = document.getElementById('root');
if (rootEl) {
  // Hydrate prerendered HTML in-place so first paint / LCP is never wiped by a second mount
  const mount = (page: ReactNode) => {
    if (rootEl.hasChildNodes()) {
      hydrateRoot(rootEl, page);
    } else {
      createRoot(rootEl).render(page);
    }
  };

  // Blog pages carry their own data and load their own small bundle; every other page is <App />
  const blogData = document.getElementById('dv-blog-data')?.textContent;
  if (blogData) {
    void import('./components/blog/BlogPage.tsx').then(({BlogPage}) =>
      mount(<BlogPage data={JSON.parse(blogData)} />)
    );
  } else {
    mount(<App />);
  }
}

// Defer Service Worker registration until after load + idle so it never competes with LCP
if (
  import.meta.env?.PROD &&
  typeof window !== 'undefined' &&
  typeof navigator !== 'undefined' &&
  'serviceWorker' in navigator
) {
  const registerDeferredSw = () => {
    void import('virtual:pwa-register')
      .then(({registerSW}) => {
        registerSW({
          immediate: false,
          onRegisterError() {
            // Ignore SW registration failures in restricted preview iframes
          },
        });
      })
      .catch(() => {
        // Ignore SW registration errors in restricted preview iframes
      });
  };

  const scheduleSw = () => {
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: {timeout: number}) => number;
    };
    if (typeof win.requestIdleCallback === 'function') {
      win.requestIdleCallback(registerDeferredSw, {timeout: 3000});
    } else {
      window.setTimeout(registerDeferredSw, 1200);
    }
  };

  if (document.readyState === 'complete') {
    scheduleSw();
  } else {
    window.addEventListener('load', scheduleSw, {once: true});
  }
}
