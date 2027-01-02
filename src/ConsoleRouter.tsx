import React, {useEffect} from 'react';
import './index.css';
import {ConsoleSidebarShell} from './components/console/ConsoleLayout';
import {AdminChartPage} from './components/screens/AdminChartPage';
import {AdminContentPage} from './components/screens/AdminContentPage';
import {ConsoleCallsPage} from './components/screens/ConsoleCallsPage';
import {ConsoleClientsPage} from './components/screens/ConsoleClientsPage';
import {ConsoleDataPage} from './components/screens/ConsoleDataPage';
import {ConsoleDashboardPage} from './components/screens/ConsoleDashboardPage';
import {ConsoleHomePage} from './components/screens/ConsoleHomePage';
import {ConsoleInsightsPage} from './components/screens/ConsoleInsightsPage';
import {ConsoleLearningPage} from './components/screens/ConsoleLearningPage';
import {ConsoleRulesStudioPage} from './components/screens/ConsoleRulesStudioPage';
import {ConsoleSafetyLabPage} from './components/screens/ConsoleSafetyLabPage';
import {ConsoleTestersPage} from './components/screens/ConsoleTestersPage';
import {ConsoleWhatsappPage} from './components/screens/ConsoleWhatsappPage';
import {DesignSystemPage} from './components/screens/DesignSystemPage';
import {GuideReviewConsolePage} from './components/screens/GuideReviewConsolePage';
import {PublicNotFoundPage} from './components/screens/PublicNotFoundPage';

export function isConsoleOrAdminPath(pathname: string): boolean {
  return (
    pathname === '/admin' ||
    pathname === '/admin/chart' ||
    pathname === '/admin/content' ||
    pathname === '/design-system' ||
    pathname === '/console' ||
    pathname.startsWith('/console/')
  );
}

export default function ConsoleRouter({pathname}: {pathname: string}) {
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.add('dv-console-page');
    document.body.classList.add('dv-console-page');
    return () => {
      document.documentElement.classList.remove('dv-console-page');
      document.body.classList.remove('dv-console-page');
    };
  }, []);

  if (pathname === '/admin') {
    return <ConsoleHomePage />;
  }

  if (pathname === '/admin/chart') {
    return <AdminChartPage />;
  }

  if (pathname === '/design-system') {
    return <DesignSystemPage />;
  }

  if (pathname === '/admin/content') {
    return (
      <ConsoleSidebarShell activeNav="content">
        <AdminContentPage />
      </ConsoleSidebarShell>
    );
  }

  if (pathname === '/console') {
    return <ConsoleHomePage />;
  }

  if (pathname === '/console/insights') {
    return <ConsoleInsightsPage />;
  }

  if (pathname === '/console/testers') {
    return <ConsoleTestersPage />;
  }

  if (pathname === '/console/review') {
    return (
      <ConsoleSidebarShell activeNav="review">
        <GuideReviewConsolePage />
      </ConsoleSidebarShell>
    );
  }

  if (pathname === '/console/calls') {
    return (
      <ConsoleSidebarShell activeNav="calls">
        <ConsoleCallsPage />
      </ConsoleSidebarShell>
    );
  }

  if (pathname === '/console/whatsapp') {
    return (
      <ConsoleSidebarShell activeNav="whatsapp">
        <ConsoleWhatsappPage />
      </ConsoleSidebarShell>
    );
  }

  if (pathname === '/console/clients') {
    return <ConsoleClientsPage />;
  }

  if (pathname.startsWith('/console/clients/')) {
    const clientUid = decodeURIComponent(pathname.slice('/console/clients/'.length));
    return <ConsoleClientsPage initialUid={clientUid} />;
  }

  if (pathname === '/console/safety') {
    return <ConsoleSafetyLabPage />;
  }

  if (pathname === '/console/dashboard') {
    return <ConsoleDashboardPage />;
  }

  if (pathname === '/console/learning') {
    return (
      <ConsoleSidebarShell activeNav="learning">
        <ConsoleLearningPage />
      </ConsoleSidebarShell>
    );
  }

  if (pathname === '/console/rules') {
    return <ConsoleRulesStudioPage />;
  }

  if (pathname === '/console/users' || pathname.startsWith('/console/users/')) {
    return <ConsoleDataPage initialTab="users" />;
  }

  if (pathname === '/console/data' || pathname.startsWith('/console/data/')) {
    return <ConsoleDataPage />;
  }

  return <PublicNotFoundPage />;
}
