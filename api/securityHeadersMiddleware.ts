import type express from 'express';

/**
 * Builds the scoped Content-Security-Policy header allowing only origins
 * required by Divyantar: self, Google Tag Manager, Google Analytics (GA4),
 * Microsoft Clarity, Razorpay Checkout, Firebase Auth/Firestore/reCAPTCHA,
 * and Google Fonts.
 */
export function buildContentSecurityPolicy(): string {
  const directives = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://www.google-analytics.com https://www.clarity.ms https://scripts.clarity.ms https://connect.facebook.net https://checkout.razorpay.com https://apis.google.com https://www.gstatic.com https://www.google.com https://www.recaptcha.net",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https://www.google-analytics.com https://www.googletagmanager.com https://*.clarity.ms https://c.bing.com https://www.facebook.com https://connect.facebook.net https://checkout.razorpay.com https://*.googleapis.com https://www.gstatic.com https://www.google.com https://www.recaptcha.net",
    "connect-src 'self' https://www.google-analytics.com https://region1.google-analytics.com https://analytics.google.com https://*.analytics.google.com https://www.googletagmanager.com https://*.clarity.ms https://www.facebook.com https://connect.facebook.net https://lumberjack.razorpay.com https://api.razorpay.com https://checkout.razorpay.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://*.googleapis.com https://firebaseinstallations.googleapis.com https://fcmregistrations.googleapis.com https://accounts.google.com https://www.google.com https://www.gstatic.com https://www.recaptcha.net",
    "frame-src 'self' https://api.razorpay.com https://checkout.razorpay.com https://www.facebook.com https://*.firebaseapp.com https://accounts.google.com https://www.google.com https://www.recaptcha.net https://www.googletagmanager.com",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "form-action 'self' https://api.razorpay.com https://checkout.razorpay.com",
  ];
  return directives.join('; ');
}

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Content-Security-Policy': buildContentSecurityPolicy(),
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
};

/**
 * Applies hardened security headers on every response (HTML, API, and static assets)
 * while keeping Razorpay/Firebase popups (COOP same-origin-allow-popups) working.
 */
export function createSecurityHeadersMiddleware(): express.RequestHandler {
  return (_req, res, next) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      res.setHeader(name, value);
    }
    next();
  };
}
