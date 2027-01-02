/**
 * Ultra-lightweight API helpers for public marketing & SEO pages.
 * Deliberately has zero dependencies on Firebase, AppStore, or the full app API client
 * so public pages stay small and fast.
 */

import {detectClientDeviceType} from '../../config/sourceAttribution.ts';
import {getLandingAttribution} from './landingAttribution.ts';

export type PublicFunnelEvent =
  | 'page_visit'
  | 'hero_view'
  | 'hero_input_focus'
  | 'chip_tap'
  | 'hero_submit';

export interface PublicAuthConfig {
  authMode?: 'fixed_code' | 'sms';
  testingOpenReport?: boolean;
  paywallMode?: 'beta' | 'live';
  paymentProvider?: 'none' | 'razorpay';
  razorpayMode?: 'test' | 'live' | 'unconfigured';
  subscriptionsEnabled?: boolean;
  publicBaseUrl?: string;
}

export async function trackPublicFunnelEvent(
  event: PublicFunnelEvent,
  visitorKey: string
): Promise<void> {
  if (typeof fetch !== 'function') return;
  const {
    landingPath,
    referrerDomain,
    fbclid,
    gclid,
    utmSource,
    utmMedium,
    utmCampaign,
    utmContent,
    utmTerm,
    inAppBrowser,
  } = getLandingAttribution();
  const deviceType = detectClientDeviceType();
  try {
    await fetch('/api/analytics/event', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        event,
        visitorKey,
        landingPath,
        referrerDomain,
        ...(deviceType !== 'unknown' ? {deviceType} : {}),
        ...(fbclid ? {fbclid} : {}),
        ...(gclid ? {gclid} : {}),
        ...(utmSource ? {utmSource} : {}),
        ...(utmMedium ? {utmMedium} : {}),
        ...(utmCampaign ? {utmCampaign} : {}),
        ...(utmContent ? {utmContent} : {}),
        ...(utmTerm ? {utmTerm} : {}),
        ...(inAppBrowser ? {inAppBrowser} : {}),
      }),
      keepalive: true,
    });
  } catch {
    // Non-blocking telemetry
  }
}

export async function getPublicAuthConfig(): Promise<PublicAuthConfig> {
  if (typeof fetch !== 'function') {
    return {paywallMode: 'live', subscriptionsEnabled: true};
  }
  const res = await fetch('/api/auth/config', {cache: 'no-store'});
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return (await res.json()) as PublicAuthConfig;
}
