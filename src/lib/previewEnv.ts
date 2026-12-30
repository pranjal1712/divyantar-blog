/**
 * Returns true ONLY for explicit local development or AI Studio preview hosts
 * (`localhost`, `127.0.0.1`, `::1`, `ais-dev-*.run.app`, `ais-pre-*.run.app`).
 * Published Cloud Run hosts and custom production domains always return false.
 */
export function isPreviewHostname(hostname: string): boolean {
  const host = (hostname ?? '').trim().toLowerCase();
  if (!host) return false;
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
    return true;
  }
  return /^ais-(?:dev|pre)-[a-z0-9-]+(?:\.[a-z0-9-]+)?\.run\.app$/i.test(host);
}

/**
 * True only when running in Vite dev mode AND served from a preview/local host.
 * Ensures dev-only controls ("Make test user Admin (dev)", "Open Calls Console (dev)", etc.)
 * and preview auth bypasses never render on any published or non-preview host.
 */
export function isPreviewDevEnvironment(): boolean {
  const isDev = Boolean((import.meta as {env?: {DEV?: boolean}}).env?.DEV);
  if (!isDev) return false;
  if (typeof window === 'undefined') return false;
  return isPreviewHostname(window.location.hostname);
}
