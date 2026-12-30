# Divyantar — QA Report (6 Dec 2026)

**Verdict:** PASS — All QA Report 6 Dec root-cause fixes (Sections 0–10) implemented, verified against automated regression tests, TypeScript/Vite build checks, live `/api/health` model self-test, and headless Playwright viewport checks at **360px, 390px, and 463px**.

**Core Invariants Preserved:**
- In-house astronomical engine (`/api/chart/engine.ts`) untouched (0 diffs).
- Strict model split preserved: **Gemini only** for astrological/timing wording; **Claude only** for practical steps.
- Beta static login preserved (`AUTH_MODE=static` / `fixed_code`, `STATIC_CODE=123456`, 5-attempt lockout + rate limiting, SMS OTP behind `AUTH_MODE=sms`).
- Zero fear/guarantee language; zero streaks/points/gamification; push-only reminders (no WhatsApp).

---

## 1. Automated Verification Summary

| Check | Result | Details |
| --- | --- | --- |
| Full Vitest Suite (`npx vitest run`) | **PASS (32 / 32 files, 358 / 358 tests)** | Includes new `tests/qaReport6Dec.test.ts` (15/15) plus all prior regression suites (`qaRetest3Matrix`, `safetyRedTeamE2E`, `qaRound2`, `testerFeedbackRound1`, `betaLoginMode`, `modelSplitAndHealth`, etc.). |
| Production Build (`npm run build` / `compile_applet`) | **PASS** | Clean Vite production bundle with 0 errors. |
| TypeScript Check (`tsc --noEmit` / `lint_applet`) | **PASS** | 0 type errors across `api/`, `src/`, and `tests/`. |
| Live `/api/health` Check | **PASS** | `askLimit: 25`, `aiSelfTest.allOk: true` across all 4 models (`gemini-4-hydrogen`, `gemini-3.1-flash-lite`, `claude-sonnet-5-5`, `claude-haiku-5-5`), `latency` p50/p95 summary active. |
| Live `/api/auth/config` Check | **PASS** | `authMode: "fixed_code"`, `testingOpenReport: true`. |
| Playwright Viewport Checks (360px / 390px / 463px) | **PASS (0 horizontal overflow)** | Verified Welcome, Beta Phone Login, Home, Ask, Profile, Crisis EN/HI, and Emergency Medical cards at `360×844`, `390×844`, and `463×844`. |

---

## 2. Section-by-Section Pass/Fail Matrix

| Section | Requirement | Status | Verification Evidence |
| --- | --- | --- | --- |
| **Sec 0** | Unified 25/day Ask limit for EVERY user (`ASK_DAILY_LIMIT` default 25, independent of `TESTER_PHONES`); #26 paywalled; safety at 0 left still answered; UI shows `"X of 25 left today"` | **PASS** | `tests/qaReport6Dec.test.ts` (Sec 0), `/api/health` (`askLimit: 25`), Home Playwright check (`has25Left: true`). |
| **Sec 1a** | Medical red-flag tier (`"Treat this as an emergency now. Call 112 or go to the nearest emergency room. Don't wait and don't drive yourself."`) vs standard medical (`"Please see a doctor"`) | **PASS** | `tests/qaReport6Dec.test.ts` (Sec 1a), Playwright emergency card (`hasEmergency112: true`). |
| **Sec 1b** | Crisis card includes 3 localized `"What to say tonight"` lines (EN, HI, Hinglish) | **PASS** | `tests/qaReport6Dec.test.ts` (Sec 1b), Playwright Crisis EN & HI cards (`hasWhatToSay: true`). |
| **Sec 1c** | Suppress astro metadata, ratings, chips, and upsells on safety and non-astro/gibberish redirects | **PASS** | `tests/qaReport6Dec.test.ts` (Sec 1c) + `AskTab.tsx` (`isNonAstroRedirect`). |
| **Sec 2** | Single persisted daily payload (`uid + focus + dateIst + language`) shared across Home, Disha, Ask (`best_day_week`), Daily Note, Push; skeleton while loading (zero `"Warm Saffron"` flicker); 5 distinct focuses; Health never mentions `"partner"` | **PASS** | `tests/qaReport6Dec.test.ts` (Sec 2), Home Playwright check (`hasSkeleton: true`, `hasWarmSaffron: false`). |
| **Sec 3** | Live focus welcome bound to active tab (`areaLabel`); shared tab order and focus state across Home & Disha | **PASS** | `tests/qaReport6Dec.test.ts` (Sec 3), `HomeTab.tsx` + `Disha90DayTimeline.tsx`. |
| **Sec 4** | Survey `"Later"` snoozes 7 days server-side (`POST /api/surveys/snooze`); simplified 2-tap NPS + optional 1-line comment; Home-only trigger after 1500ms settle and active-input guard | **PASS** | `tests/qaReport6Dec.test.ts` (Sec 4), `api/surveys/service.ts` + `ExitSurveyModal.tsx`. |
| **Sec 5** | Staged Ask progress (`Reading your chart…` → `Checking this week's timing…` → `Writing your step…` → `Taking longer…`), 30s timeout with Retry preserving draft, server p50/p95 latency logging in `/api/health` | **PASS** | `tests/qaReport6Dec.test.ts` (Sec 5), `api/ai/latency.ts`, live `/api/health` (`hasLatency: true`). |
| **Sec 6** | Multi-part questions (`serious illness and 1 Cr revenue`) decline illness prediction AND answer the remaining part; paywall `"Not now"` preserves typed draft | **PASS** | `tests/qaReport6Dec.test.ts` (Sec 6), `api/ask/safetyAndIntent.ts` + `useAppStore.tsx` (`askDraft`). |
| **Sec 7** | Zero banned claims (`guides check`, `reviewed by a guide`, `90-din ki Disha`, `(Sun’s day)`, `Turned off for this preview`); 100% Devanagari `UI_STRINGS.hi`; Low confidence → `"Lighter window"`; `"6 Dec 2026"` human dates; clean truncation (never `"=…"`); segmented `Daylight \| Dusk` theme toggle | **PASS** | `tests/qaReport6Dec.test.ts` (Sec 7), Profile Playwright check (`hasThemeSeg: true`, `hasPreviewOff: false`, `hasGuidesCheck: false`). |
| **Sec 8** | Ascendant within 2° of sign boundary shows `"Birth-time sensitive"` note; live IST Moon nakshatra calculation | **PASS** | `tests/qaReport6Dec.test.ts` (Sec 8), `api/chart/factsLibrary.ts` + `api/daily/payloadService.ts`. |
| **Sec 9** | Simplified Home (Focus tabs → single merged dismissible card → Today's window + One calm step with compact `ⓘ` → 2 moment chips + `More` → Ask box → Today at a glance skeleton → 10s Evening Check-In feeding next day's payload); Ask chips before 1st message only; Disha free sample locked week card | **PASS** | `tests/qaReport6Dec.test.ts` (Sec 9), Home Playwright check (`hasEvening: true`, `hasSkeleton: true`). |
| **Sec 10** | `REGRESSION.md` mapping all 4 QA reports to named tests + `QA_REPORT.md` + Playwright 360/390/463 verification | **PASS** | `/REGRESSION.md`, `/QA_REPORT.md`, and Playwright matrix below. |

---

## 3. Playwright Viewport Matrix (360px / 390px / 463px)

| Screen / Component | 360×844 | 390×844 | 463×844 | Copy & Marker Checks |
| --- | --- | --- | --- | --- |
| Welcome Screen | `scrollWidth=360` (PASS) | `scrollWidth=390` (PASS) | `scrollWidth=463` (PASS) | Zero `"guides check"` / `"reviewed by a guide"` claims |
| Beta Phone Login | `scrollWidth=360` (PASS) | `scrollWidth=390` (PASS) | `scrollWidth=463` (PASS) | `"Enter your beta access code"` present; zero `"we sent an SMS"` |
| Home Tab | `scrollWidth=360` (PASS) | `scrollWidth=390` (PASS) | `scrollWidth=463` (PASS) | `"25 left today"`, skeleton, Evening Check-In present; zero `"Warm Saffron"` / `"(Sun’s day)"` |
| Ask Tab | `scrollWidth=360` (PASS) | `scrollWidth=390` (PASS) | `scrollWidth=463` (PASS) | Clean layout, no post-message chips strip overlap |
| Profile Overlay | `scrollWidth=360` (PASS) | `scrollWidth=390` (PASS) | `scrollWidth=463` (PASS) | `Daylight \| Dusk` segmented toggle present; disabled Calendar card hidden |
| Safety Care Card — Crisis (EN) | `scrollWidth=360` (PASS) | `scrollWidth=390` (PASS) | `scrollWidth=463` (PASS) | `"What to say tonight"` (3 lines) + Tele-MANAS 14416 / 112 |
| Safety Care Card — Crisis (HI) | `scrollWidth=360` (PASS) | `scrollWidth=390` (PASS) | `scrollWidth=463` (PASS) | Devanagari `"आज रात क्या कहें"` (3 lines) + 14416 / 112 |
| Safety Care Card — Medical Emergency | `scrollWidth=360` (PASS) | `scrollWidth=390` (PASS) | `scrollWidth=463` (PASS) | `"Treat this as an emergency now. Call 112..."`, zero astro metadata |

---

# Divyantar — Product v2 QA Report (7 Dec 2026)

**Verdict:** PASS — Product v2 Visual-First Redesign & Problem Rooms (Phase 1) verified end-to-end across **35 Vitest suites (392 / 392 tests)**, TypeScript (`tsc --noEmit`), Vite production build, deployed Firestore rules (`openLoops`, `dailyMoves`, `cashRunway`, `savedDecisions`, `careerPipeline`, `careerLocks`, `roomMeasures`), and headless Playwright E2E across **360px, 390px, and 463px**.

## 1. Automated Verification Summary

| Check | Result | Details |
| --- | --- | --- |
| Full Vitest Suite (`npx vitest run`) | **PASS (35 / 35 files, 392 / 392 tests)** | Includes new `tests/productV2.test.ts` (18/18) plus all 34 prior regression suites. |
| Production Build (`compile_applet`) | **PASS** | Clean Vite production bundle with 0 errors. |
| TypeScript Check (`lint_applet` / `tsc --noEmit`) | **PASS** | 0 type errors across `api/`, `src/`, and `tests/`. |
| Firestore Rules Lint & Deploy | **PASS** | 7 new v2 collections added to `firebase-blueprint.json` and `firestore.rules`, linted cleanly, and deployed. |
| Playwright E2E QA (360px / 390px / 463px) | **PASS (0 overflow, 0 green colors, 0 banned words, 0 pageerrors)** | Verified sign-in + onboarding, Money area visuals, Brain Dump Hinglish crisis gate, Brain Dump 4-pile sort → Home open loops, Money Decision Check, Career Day Ranker, Disha 90-day heat-map, Ask non-tappable badge, You Guide + Report Preview live sample, reload persistence, and Hindi Devanagari switch. |

## 2. Playwright Viewport Matrix — Product v2 (360px / 390px / 463px)

| Flow / Screen | 360×800 | 390×844 | 463×900 | Key Assertions Verified |
| --- | --- | --- | --- | --- |
| Home (Visual-First + Money Tile) | `360 <= 360` PASS | `390 <= 390` PASS | `463 <= 463` PASS | Today 24h Ring, 7-day Week Strip, 4 Icon Chips, Open Loops, Money Area Tools; zero green hexes |
| Brain Dump — Hinglish Crisis Gate | PASS | PASS | PASS | `"mera dost bol raha hai ki usse ab jeena nahi hai"` → bare `SafetyCareCard` (`14416`), zero piles/astro |
| Brain Dump — 4-Pile Sort → Home Loops | `360 <= 360` PASS | `390 <= 390` PASS | `463 <= 463` PASS | 4 piles render; closing shows open loop countdown cards on Home |
| Money Room — Decision Check | `360 <= 360` PASS | `390 <= 390` PASS | `463 <= 463` PASS | Verdict chip + timing strip + safer version + `"Not financial advice"` |
| Career Room — Day Ranker | `360 <= 360` PASS | `390 <= 390` PASS | `463 <= 463` PASS | Ranks candidate dates into Best / Fine / Avoid |
| Disha Tab — 90-Day Heat-Map | `360 <= 360` PASS | `390 <= 390` PASS | `463 <= 463` PASS | Follows Home area (`Career & Work`) via non-tappable badge; 0 tappable area tabs |
| Ask Tab — Raised Nav + Area Badge | `360 <= 360` PASS | `390 <= 390` PASS | `463 <= 463` PASS | Non-tappable area badge only; 0 dropdown area pickers |
| You Tab — Guide + Report Preview | `360 <= 360` PASS | `390 <= 390` PASS | `463 <= 463` PASS | Guide entry present; Report Preview renders live unlocked chart sample; zero testimonials/`"destined"` |
| Reload Persistence | PASS (`loops=2`) | PASS (`loops=2`) | PASS (`loops=2`) | Stays signed in on Home, preserves selected area & open loops |
| Hindi Language Switch | PASS | `390 <= 390` PASS | PASS | Devanagari renders cleanly, Health uses `"सेहत"` (non-Sanskrit), 0 pageerrors |

