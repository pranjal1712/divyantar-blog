# Divyantar — Production Deployment Guide (Cloud Run + Firebase)

This guide covers deploying **Divyantar — Apni Disha** (दिव्यान्तर · अपनी दिशा) from Google AI Studio to Google Cloud Run against Firebase project `gen-lang-client-0045890588` and Firestore database `divyantar-prod` (defaulted in `api/config/launchDefaults.ts`).

---

## 1. Deploy to Cloud Run from AI Studio

1. Open **Deploy → Cloud Run** in AI Studio and select Google Cloud project `gen-lang-client-0045890588` (region `asia-south1` recommended for India).
2. Confirm the container starts with `npm run start` (`node server.ts` serving the built Vite SPA from `dist/` and Express `/api/*` on port `3000` / `$PORT`).
3. Ensure the Cloud Run runtime service account (`512049390374-compute@developer.gserviceaccount.com`) has:
   - **Cloud Datastore User** (`roles/datastore.user`) so server-side Admin SDK writes persist directly to Firestore.
   - **Firebase Authentication Admin** (`roles/firebaseauth.admin`) for phone verification and admin role lookups.
   - **Service Account Token Creator** (`roles/iam.serviceAccountTokenCreator`) if custom token signing is needed.

---

## 2. Environment Secrets (Only 7 Custom Secrets)

The AI Studio Secrets panel retains ~10 custom secrets. Keep **only** these 7 real secrets in the Secrets panel (or Cloud Run Secret Manager). `GEMINI_API_KEY` is managed separately by AI Studio.

| Secret | Purpose | If Missing at Startup |
| --- | --- | --- |
| `RAZORPAY_KEY_ID` | Razorpay Key ID (`rzp_test_...` for testing, `rzp_live_...` for live). Public key sent to Checkout only. | Server boots cleanly; online checkout is disabled with a clear `[razorpay][config_missing]` admin log. |
| `RAZORPAY_KEY_SECRET` | Razorpay Key Secret (server-only; used for Orders API + signature verification). | Server boots cleanly; online checkout is disabled with a clear `[razorpay][config_missing]` admin log. |
| `RAZORPAY_WEBHOOK_SECRET` | Razorpay Webhook signing secret for HMAC-SHA256 verification on `/api/billing/razorpay/webhook`. | Server boots cleanly; webhook route returns `503` with a clear admin log. |
| `TESTER_LOGIN_CODE` | 6-digit invite/reviewer code checked timing-safely for allowlisted test accounts (`TEST_PHONE_ALLOWLIST`). | Server boots cleanly; falls back to dev default when unset. |
| `FCM_VAPID_KEY` | Firebase Cloud Messaging Web Push VAPID key (quiet hours 9 PM – 8 AM IST enforced automatically). | Server boots cleanly; Web Push stays disabled, in-app reminders still work. |
| `JOB_SECRET` | Shared random secret (32+ chars) validated timing-safely via `X-Job-Secret` on `/api/jobs/*`. | Server boots cleanly; `/api/jobs/*` endpoints stay disabled (`503`) with a `[jobs][config_missing]` startup notice. |
| `META_CAPI_TOKEN` | Optional Meta Conversions API token for server-side Purchase & Subscribe deduplication. | Server boots cleanly; server-side Meta CAPI calls are skipped cleanly. |

### Non-Secret Launch Flags (`api/config/launchDefaults.ts`)

All non-secret launch flags are **code-controlled** in `api/config/launchDefaults.ts` and **completely ignore `process.env`** at runtime so stale or resurfaced AI Studio Secrets entries can never override production behaviour. If any non-secret flag is still present in the environment, startup logs a warning with the variable name only: `[config] ignoring env <NAME> (non-secret flag is code-controlled)`. Only the 6 real secrets above (plus `GEMINI_API_KEY`) are read from `process.env`:

- `AUTH_MODE = 'sms'` (real Firebase Phone OTP; `TEST_PHONE_ALLOWLIST` allows reviewer static login)
- `PAYMENT_PROVIDER = 'razorpay'`
- `PAYWALL_MODE = 'live'`
- `PAYMENTS_MODE = 'live'`
- `TESTING_OPEN_REPORT = 'false'`
- `FREE_QUESTION_RESET_DAYS = '20'`
- `SUBSCRIPTIONS_ENABLED = 'false'` (only 5 one-time items active at launch)
- `SMS_ALLOWED_COUNTRIES = 'IN'`
- `PUBLIC_BASE_URL = 'https://divyantar.com'`
- `ASTRO_AYANAMSA = 'Lahiri'`
- `AI_USER_DAILY_CAP = '60'`, `ASK_PAID_DAILY_SAFETY_CAP = '20'`
- `PAYMENTS_TEST_PHONES = '+919599533090'` (ignored when `rzp_live_` keys are active)
- `TEST_PHONE_ALLOWLIST = '+919000500000'`
- Rate limits and Firestore database IDs (`divyantar-prod`).

Check `GET /api/health` after deploy (and `GET /api/health?probe=1` as admin) to verify Firestore persistence and active flags.

---

## 3. Firebase Authorized Domains

Firebase Auth requires deployed domains to be listed in Firebase Authentication:

1. Open **Firebase Console → Project `gen-lang-client-0045890588` → Authentication → Settings → Authorized domains**.
2. Add `divyantar.com`, `www.divyantar.com`, your Cloud Run hostname, and any custom domain.
3. Verify Phone sign-in is enabled for India (`+91`) under SMS region policy.

---

## 4. Cloud Scheduler Jobs (IST)

Set `SERVICE_URL` and `JOB_SECRET` in your shell, then create the Web Push scheduler job:

```bash
export PROJECT_ID="gen-lang-client-0045890588"
export REGION="asia-south1"
export SERVICE_URL="https://divyantar.com"
export JOB_SECRET="YOUR_JOB_SECRET_VALUE"
```

### Daily Push Reminders (8:00 AM IST — respects 9 PM–8 AM IST quiet hours)

```bash
gcloud scheduler jobs create http divyantar-daily-push \
  --project="$PROJECT_ID" \
  --location="$REGION" \
  --schedule="0 8 * * *" \
  --time-zone="Asia/Kolkata" \
  --uri="${SERVICE_URL}/api/jobs/daily-push" \
  --http-method=POST \
  --headers="X-Job-Secret=${JOB_SECRET},Content-Type=application/json" \
  --message-body="{}"
```

---

## 5. Pre-Launch Checklist

- [ ] **Firestore Rules deployed** to `divyantar-prod`.
- [ ] **7 custom secrets configured**: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `TESTER_LOGIN_CODE`, `FCM_VAPID_KEY`, `JOB_SECRET`, `META_CAPI_TOKEN` (optional for Meta Conversions API; plus `GEMINI_API_KEY` managed by AI Studio).
- [ ] **Razorpay self-test passing**: admin `GET /api/billing/razorpay/selftest` returns `ok: true`.
- [ ] **Cloud Scheduler active**: `divyantar-daily-push` (`0 8 * * *` IST) tested and returning `200`.
- [ ] **End-to-end smoke test**: Phone OTP sign-in → chart & Ask → test Razorpay checkout (with `PAYMENTS_TEST_PHONES`) → receipt & entitlement → account deletion with fresh OTP re-auth.
