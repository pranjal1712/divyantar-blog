/**
 * Shared Firebase Auth domain configuration helper (client + server safe).
 * Allows adding custom domains (e.g. www.divyantar.com, divyantar.com) via
 * environment config + Firebase Console authorized domains with zero code edits.
 */

const LOCAL_DEV_DOMAINS = ['localhost', '127.0.0.1'] as const;

export const DEFAULT_EXPECTED_AUTH_DOMAINS = [
  'divyantar.com',
  'www.divyantar.com',
  'divyantar.ai.studio',
] as const;

export function normalizeAuthDomain(raw: string): string {
  const trimmed = (raw || '').trim().toLowerCase();
  if (!trimmed) return '';
  const withoutProtocol = trimmed.replace(/^https?:\/\//, '');
  const withoutPath = withoutProtocol.split('/')[0] || '';
  const withoutPort = withoutPath.split(':')[0] || '';
  if (!/^[a-z0-9.-]+$/.test(withoutPort) || withoutPort.startsWith('.') || withoutPort.endsWith('.')) {
    return '';
  }
  return withoutPort;
}

export function parseAllowedAuthDomains(
  rawList: string | undefined,
  defaultAuthDomain: string
): string[] {
  const domains = new Set<string>();
  const normalizedDefault = normalizeAuthDomain(defaultAuthDomain);
  if (normalizedDefault) {
    domains.add(normalizedDefault);
  }
  for (const expected of DEFAULT_EXPECTED_AUTH_DOMAINS) {
    domains.add(expected);
  }
  for (const local of LOCAL_DEV_DOMAINS) {
    domains.add(local);
  }
  if (rawList) {
    for (const token of rawList.split(/[,\s]+/)) {
      const normalized = normalizeAuthDomain(token);
      if (normalized) {
        domains.add(normalized);
      }
    }
  }
  return Array.from(domains);
}

export interface ResolveAuthDomainOptions {
  defaultAuthDomain: string;
  explicitAuthDomain?: string;
  allowedDomainsRaw?: string;
  currentHostname?: string;
}

/**
 * Resolves the effective Firebase `authDomain` for the current runtime:
 * 1) Explicit `VITE_FIREBASE_AUTH_DOMAIN` override (when configured).
 * 2) Current hostname if it is explicitly listed in `VITE_FIREBASE_AUTH_ALLOWED_DOMAINS`
 *    (excluding localhost/127.0.0.1 so local dev keeps the project firebaseapp.com domain).
 * 3) Default `authDomain` from `firebase-applet-config.json`.
 */
export function resolveFirebaseAuthDomain(options: ResolveAuthDomainOptions): string {
  const fallback = normalizeAuthDomain(options.defaultAuthDomain) || options.defaultAuthDomain;
  const explicit = normalizeAuthDomain(options.explicitAuthDomain || '');
  if (explicit) {
    return explicit;
  }

  const currentHost = normalizeAuthDomain(options.currentHostname || '');
  if (currentHost && !LOCAL_DEV_DOMAINS.includes(currentHost as (typeof LOCAL_DEV_DOMAINS)[number])) {
    const configuredCustom = (options.allowedDomainsRaw || '')
      .split(/[,\s]+/)
      .map(normalizeAuthDomain)
      .filter(Boolean);
    if (configuredCustom.includes(currentHost)) {
      return currentHost;
    }
  }

  return fallback;
}
