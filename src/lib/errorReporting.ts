/**
 * Lightweight browser error reporter.
 * Sends redacted client crashes (ErrorBoundary, window.onerror, unhandledrejection)
 * to POST /api/errors/report (which logs structured Google Cloud Error Reporting JSON).
 */

let lastReportMs = 0;
let globalHandlersInstalled = false;

function redact(text: string, maxLen = 400): string {
  return String(text ?? '')
    .replace(/\+?\d[\d\s-]{8,14}\d/g, '[redacted-phone]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
    .slice(0, maxLen);
}

export function reportClientError(
  error: unknown,
  context?: {componentStack?: string | null; source?: string}
): void {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return;
  const now = Date.now();
  // Throttle bursts to max 1 report every 2 seconds per tab
  if (now - lastReportMs < 2000) return;
  lastReportMs = now;

  const err = error instanceof Error ? error : new Error(String(error ?? 'Unknown client error'));
  const payload = {
    name: redact(err.name || context?.source || 'ClientError', 80),
    message: redact(err.message || 'Client error', 400),
    stack: redact(
      [err.stack, context?.componentStack ? `ComponentStack:\n${context.componentStack}` : '']
        .filter(Boolean)
        .join('\n'),
      1400
    ),
    route: window.location?.pathname || '/',
  };

  try {
    void fetch('/api/errors/report', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // never throw from error reporter
  }
}

export function installGlobalErrorHandlers(): void {
  if (typeof window === 'undefined' || globalHandlersInstalled) return;
  globalHandlersInstalled = true;

  window.addEventListener('error', (event) => {
    if (event.error) {
      reportClientError(event.error, {source: 'window.error'});
    } else if (event.message) {
      reportClientError(new Error(event.message), {source: 'window.error'});
    }
  });

  window.addEventListener('unhandledrejection', (event) => {
    reportClientError(event.reason ?? new Error('Unhandled promise rejection'), {
      source: 'unhandledrejection',
    });
  });
}
