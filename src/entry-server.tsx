import React from 'react';
import {renderToString} from 'react-dom/server';
import {RASHI_BY_SLUG, TOPIC_PAGE_BY_PATH, type ZodiacSlug} from '../config/contentPages.ts';
import {QUESTION_GUIDE_BY_PATH} from '../config/questionPages.ts';
import {normalizePublicPath} from '../config/publicSeo.ts';
import {LegalPages} from './components/screens/LegalPages.tsx';
import {PublicAboutPage} from './components/screens/PublicAboutPage.tsx';
import {PublicGuidesHubPage} from './components/screens/PublicGuidesHubPage.tsx';
import {PublicHindiLandingPage} from './components/screens/PublicHindiLandingPage.tsx';
import {PublicLandingPage} from './components/screens/PublicLandingPage.tsx';
import {PublicNotFoundPage} from './components/screens/PublicNotFoundPage.tsx';
import {PublicPricingPage} from './components/screens/PublicPricingPage.tsx';
import {PublicQuestionGuidePage} from './components/screens/PublicQuestionGuidePage.tsx';
import {PublicRashiHubPage} from './components/screens/PublicRashiHubPage.tsx';
import {PublicRashiPage} from './components/screens/PublicRashiPage.tsx';
import {PublicSamplePage} from './components/screens/PublicSamplePage.tsx';
import {PublicTopicPage} from './components/screens/PublicTopicPage.tsx';

/**
 * Server-renders any public marketing / content route (or the branded 404 page)
 * to full HTML markup so search crawlers receive real headings, copy, FAQs,
 * and links on the initial HTTP response without executing JavaScript.
 */
export function renderPublicPageMarkup(rawPath: string): {html: string; status: 200 | 404} {
  const pathname = normalizePublicPath(rawPath);

  if (pathname === '/') {
    return {
      status: 200,
      html: renderToString(React.createElement(PublicLandingPage, {initialPaywallMode: 'live'})),
    };
  }
  if (pathname === '/about') {
    return {
      status: 200,
      html: renderToString(React.createElement(PublicAboutPage)),
    };
  }
  if (pathname === '/pricing') {
    return {
      status: 200,
      html: renderToString(
        React.createElement(PublicPricingPage, {
          initialPaywallMode: 'live',
          initialSubscriptionsEnabled: true,
        })
      ),
    };
  }
  if (pathname === '/sample') {
    return {
      status: 200,
      html: renderToString(React.createElement(PublicSamplePage)),
    };
  }
  if (pathname === '/terms') {
    return {
      status: 200,
      html: renderToString(React.createElement(LegalPages, {page: 'terms'})),
    };
  }
  if (pathname === '/privacy') {
    return {
      status: 200,
      html: renderToString(React.createElement(LegalPages, {page: 'privacy'})),
    };
  }
  if (pathname === '/refund-policy') {
    return {
      status: 200,
      html: renderToString(React.createElement(LegalPages, {page: 'refund-policy'})),
    };
  }
  if (pathname === '/contact') {
    return {
      status: 200,
      html: renderToString(React.createElement(LegalPages, {page: 'contact'})),
    };
  }
  if (pathname === '/rashi') {
    return {
      status: 200,
      html: renderToString(React.createElement(PublicRashiHubPage)),
    };
  }
  if (pathname === '/guides') {
    return {
      status: 200,
      html: renderToString(React.createElement(PublicGuidesHubPage)),
    };
  }
  if (pathname === '/hi') {
    return {
      status: 200,
      html: renderToString(React.createElement(PublicHindiLandingPage)),
    };
  }
  if (pathname.startsWith('/rashi/')) {
    const slug = pathname.slice('/rashi/'.length) as ZodiacSlug;
    if (Object.prototype.hasOwnProperty.call(RASHI_BY_SLUG, slug)) {
      return {
        status: 200,
        html: renderToString(React.createElement(PublicRashiPage, {slug})),
      };
    }
  }
  const matchedTopic = TOPIC_PAGE_BY_PATH[pathname];
  if (matchedTopic) {
    return {
      status: 200,
      html: renderToString(
        React.createElement(PublicTopicPage, {
          slug: matchedTopic.slug,
          lang: matchedTopic.lang,
        })
      ),
    };
  }

  const matchedQuestionGuide = QUESTION_GUIDE_BY_PATH[pathname];
  if (matchedQuestionGuide) {
    return {
      status: 200,
      html: renderToString(
        React.createElement(PublicQuestionGuidePage, {
          page: matchedQuestionGuide,
        })
      ),
    };
  }

  return {
    status: 404,
    html: renderToString(React.createElement(PublicNotFoundPage)),
  };
}
