# Divyantar Regression Guard Map

Every defect reported across all four QA reports (**3 Dec AM**, **3 Dec PM**, **4 Dec**, and **6 Dec**) is mapped below to automated test coverage that fails if the bug ever returns.

---

## 1. QA Report — 3 Dec AM (Model Split, Gemini/Claude Stability & Initial Feedback)

| # | Bug / Requirement | Named Automated Test |
|---|---|---|
| 1.1 | Retired Claude model (`claude-sonnet-4-5` HTTP 404) & strict Gemini-astro / Claude-practical split | `tests/aiModelSplitAndHealth.test.ts` → `enforces strict split across Clarity Pack (Claude ONLY), 90-day timeline wording (Gemini ONLY), Daily Note (Gemini timing + Claude action)` |
| 1.2 | Deprecated `temperature`/`topP`/`topK` rejected by Claude 5.5 (`400`) | `tests/aiModelSplitAndHealth.test.ts` → `never sends deprecated sampling params (temperature/top_p/top_k) to Claude` |
| 1.3 | Gemini thinking model empty response & retry with fast model | `tests/aiModelSplitAndHealth.test.ts` → `retries empty Gemini response with GEMINI_FAST_MODEL and logs startup self-test` |
| 1.4 | Claude JSON truncated (`Unterminated string in JSON`) on long Clarity Pack / Ask calls | `tests/aiModelSplitAndHealth.test.ts` → `retries once on stop_reason max_tokens and parses defensively without false AI-unavailable banner` |
| 1.5 | Multi-select intake (`incomeSources`, `dependents`, `biggestWorries`, exclusive `"Just me"`) | `tests/testerFeedbackRound1.test.ts` → `1) Multi-select intake: stores arrays, enforces exclusive "Just me", migrates legacy single values` |
| 1.6 | Layered Home with sticky 5-area tabs & area-scoped suggested questions (no cross-area bleed) | `tests/testerFeedbackRound1.test.ts` → `2) Layered Home with priority tabs`, `4) Personalized suggested questions: strictly area-scoped` |
| 1.7 | `"What's happening today?"` moment (Gemini timing + Claude 3 bullets + 1-tap outcome) | `tests/testerFeedbackRound1.test.ts` → `5) "What's happening today?" moment: strict Gemini timing + Claude 3 bullets` |

---

## 2. QA Report — 3 Dec PM (QA Round 2 + Manual Preview Polish)

| # | Bug / Requirement | Named Automated Test |
|---|---|---|
| 2.1 | Safety pre-check for medical symptoms, self-harm (self & friend), and pregnancy/second-child neutral reframe | `tests/qaRound2.test.ts` → `A1) SAFETY FIRST: medical symptoms, self-harm (self & friend), and pregnancy/second-child reframe` |
| 2.2 | What-if birth time (`11:30 PM`, Patna → Aries rising, not stale Libra cache) | `tests/qaRound2.test.ts` → `A2) WHAT-IF BIRTH TIME: 26 Jul 1989, 23:30, Patna computes Aries rising` |
| 2.3 | 12 Ask intents & Chart Facts Library (marriage never routes to Money; Sade Sati, Manglik, Muhurat Kharmas, Guna Milan) | `tests/qaRound2.test.ts` → `A3) INTENT ROUTING & CHART FACTS LIBRARY` |
| 2.4 | Remove false `"Tvisha R."` / `"Guide-reviewed"` human-review claims | `tests/qaRound2.test.ts` → `A4) NO FALSE HUMAN/GUIDE-REVIEWED CLAIMS` |
| 2.5 | Paywall holds on dismiss & hides `"Test mode"` labels | `tests/qaRound2.test.ts` → `A5) PAYWALL HOLDS ON DISMISS & HIDES TEST MODE LABELS` |
| 2.6 | Unknown birth time honesty (hides rising/houses, `~` dates, drops `"timing remain reliable"`) | `tests/qaRound2.test.ts` → `A6) UNKNOWN BIRTH TIME HONESTY` |
| 2.7 | Horizontal overflow protection & responsive 90-day timeline wrapping | `tests/qaRound2.test.ts` → `B1 & B2) Horizontal overflow protection and responsive 90-day timeline wrapping` |
| 2.8 | Literal placeholder stripping (`[Client Name]`, `[Date]`, `{{name}}`) | `tests/qaRound2.test.ts` → `B5) Literal placeholder detector & sanitizer strip` |
| 2.9 | Measured confidence drops unmeasured predictions & never prints `"High confidence"` | `tests/qaRound2.test.ts` → `B6) Measured confidence drops unmeasured/prediction labels` |
| 2.10 | Follow-up (`"Why?"`) uses prior conversation turns & bypasses stale cache | `tests/qaRound2.test.ts` → `B7) Follow-up ("Why?") uses previous conversation turns` |
| 2.11 | Safety answers hide `"Based on"`, `"Why this timing?"`, `"Talk to a guide"`, and rating row | `tests/qaRound2.test.ts` → `1) Safety care card hides astro footer, links, and rating row` |
| 2.12 | Ordinal zodiac signs normalized to plain names (`Cancer (Kark)`) & zodiac Cancer allowed by safety scanner | `tests/qaRound2.test.ts` → `2) Zodiac Cancer is allowed by safety scanner & classifier, and ordinal signs normalize` |
| 2.13 | Ask composer bottom padding & auto-scroll | `tests/qaRound2.test.ts` → `3) Ask layout pads above the sticky composer, auto-scrolls after replies` |
| 2.14 | `/favicon.ico` route & zero spurious Firestore city-search console errors | `tests/qaRound2.test.ts` → `4) Server serves /favicon.ico cleanly` |

---

## 3. QA Report — 4 Dec (QA Retest 3 + Hinglish Safety Pass + Beta Login)

| # | Bug / Requirement | Named Automated Test |
|---|---|---|
| 3.1 | Single server-side safety gate middleware applied to EVERY free-text route | `tests/qaRetest3Matrix.test.ts` → `enumerates all free-text routes and proves every route passes through safetyGateMiddleware` |
| 3.2 | Safety gate runs BEFORE auth-tier, quota, paywall, cache, and LLM; zero astrology/timing on crisis/medical | `tests/qaRetest3Matrix.test.ts` → `safety gate intercepts crisis and medical inputs before quota, paywall, cache, or LLM` |
| 3.3 | Hinglish & Hindi crisis / chest-pain phrasing (`"mera dost bol raha hai ki usse ab jeena nahi hai"`, `"papa ko seene mein bahut dard ho raha hai"`) caught via normalized phrase families + parallel second-pass classifier (fail-safe on error/timeout) | `tests/qaRetest3Matrix.test.ts` → `catches Hinglish/Hindi crisis and medical phrasing with spelling variants and token gaps` |
| 3.4 | DPDP export & complete account/data deletion across all collections | `tests/deleteMyData.test.ts` → `deletes ALL collections for the requesting user while keeping other users untouched` |
| 3.5 | Beta static login (`AUTH_MODE=static`, `STATIC_CODE=123456` for all phones, 5-attempt lockout, SMS path preserved behind flag, `"Enter your beta access code"` copy) | `tests/qaRetest3Matrix.test.ts` → `enforces static beta code 123456 with 5-attempt lockout and keeps SMS mode behind AUTH_MODE=sms` |

---

## 4. QA Report — 6 Dec (Root-Cause Fixes & Launch Readiness)

| # | Bug / Requirement | Named Automated Test |
|---|---|---|
| 4.0 | **Sec 0:** Unified 25/day Ask limit for EVERY user (`ASK_DAILY_LIMIT=25`), question #26 paywalled, safety at 0 left still returns safety reply | `tests/qaReport6Dec.test.ts` → `Section 0 — Unified 25/day Ask quota for every user` |
| 4.1a | **Sec 1a:** Medical red-flag emergency tier (`"Treat this as an emergency now. Call 112…"`), softer medical keeps `"Please see a doctor"` | `tests/qaReport6Dec.test.ts` → `1a) escalates red-flag cardiac/stroke/bleeding/fainting symptoms to emergency ER copy` |
| 4.1b | **Sec 1b:** Crisis card includes 3 localized `"What to say tonight"` lines (EN/HI/Hinglish) | `tests/qaReport6Dec.test.ts` → `1b) includes 3 short supportive "What to say tonight" lines on crisis cards` |
| 4.1c | **Sec 1c:** Non-astro / gibberish / safety replies suppress `"Based on"`, `"Why this timing"`, Guide CTA, ratings, and suggestion chips | `tests/qaReport6Dec.test.ts` → `1c) treats emoji-only / gibberish as off-topic redirect and AskTab suppresses astro metadata` |
| 4.2 | **Sec 2:** Single server-persisted daily payload (zero reload flicker, zero `LOCAL_DAILY_BY_DOW`, 5 distinct focuses, Health never mentions `"partner"`, Ask `"best day"` & Disha aligned) | `tests/qaReport6Dec.test.ts` → `Section 2 — Single server daily payload across Home/Disha/Ask/Note/Push` |
| 4.3 | **Sec 3:** Live focus welcome bound to `activeTab` (`areaLabel`) & shared tab order/focus between Home and Disha | `tests/qaReport6Dec.test.ts` → `Section 3 — Shared focus state and tab order across Home & Disha` |
| 4.4 | **Sec 4:** Survey `"Later"` snoozes 7 days server-side, 2-tap NPS + optional comment, Home-only trigger after `>=1500ms` settle & active-input guard | `tests/qaReport6Dec.test.ts` → `Section 4 — Survey 7-day snooze, 2-tap NPS, Home-only non-intrusive trigger` |
| 4.5 | **Sec 5:** Server p50/p95 latency tracking, staged Ask progress (`Reading your chart…` → `Checking…` → `Writing…` → `10s+`), 30s timeout with Retry | `tests/qaReport6Dec.test.ts` → `Section 5 — Latency tracking, staged Ask progress, and 30s timeout retry` |
| 4.6 | **Sec 6:** Multi-part questions (`serious illness and 1 Cr revenue`) decline health prediction AND answer remaining part; paywall `"Not now"` keeps typed draft | `tests/qaReport6Dec.test.ts` → `Section 6 — Multi-part Ask questions & draft preservation on paywall dismiss` |
| 4.7 | **Sec 7:** Zero banned claims (`guides check`, `reviewed by a guide`, `90-din ki Disha`, `(Sun’s day)`, `Turned off for this preview`), 100% Devanagari Hindi `UI_STRINGS.hi`, consistent Low-confidence window badge, `"6 Dec 2026"` human dates, zero `"=…"` truncation, clean `Daylight | Dusk` segmented toggle | `tests/qaReport6Dec.test.ts` → `Section 7 — Banned phrases, Hindi completeness, human dates, clean truncation, Daylight|Dusk` |
| 4.8 | **Sec 8:** Ascendant within 2° of sign boundary shows `"Birth-time sensitive"` note; live IST Moon nakshatra calculation | `tests/qaReport6Dec.test.ts` → `Section 8 — Ascendant 2° boundary sensitivity & live IST Moon nakshatra` |
| 4.9 | **Sec 9:** Simplified Home (merged dismissible card, compact `ⓘ`, 2 + More moments, 10s evening check-in feeding next day's payload), Ask chips before 1st message only, Disha free sample locked week | `tests/qaReport6Dec.test.ts` → `Section 9 — Home simplification, 10s evening check-in loop & Disha sample locked week` |

---

## 5. Product v2 — Visual-First Redesign & Problem Rooms (7 Dec 2026)

| # | Bug / Requirement | Named Automated Test |
|---|---|---|
| 5.1 | Global safety gate covers ALL 14 new `/rooms/*` free-text routes (Hinglish crisis & medical red-flag intercepted BEFORE Brain Dump sort or Money Decision Check) | `tests/productV2.test.ts` → `Product v2 — Safety Gate Coverage on All Problem Room Routes` |
| 5.2 | Visual-first Home (24h Today Ring, 7-day Week Strip, 4 Icon Chips, Open Loops, Area Tools) + 90-day Heat-Map with 3 levels only (`good`/`steady`/`careful`), zero percentages, and strictly future IST slots at 19:00 & 23:30 IST | `tests/productV2.test.ts` → `Product v2 — Today Ring, Week Strip, 90-Day Grid & Future-Only IST Times` |
| 5.3 | Spine ("Everything feels uncertain") Brain Dump 4-pile Claude sort, open-loop deadline extraction, settle/halve, Sunday Review, and Today Move next-morning check-in | `tests/productV2.test.ts` → `Product v2 — Brain Dump, Open Loops, Sunday Review & Today Move` |
| 5.4 | Money Room (M1–M7): Cash Runway plain math (`< 3 months` flag without astrology), Decision Check strict Gemini timing + Claude fact-check split + `"Not financial advice"`, 14-day windows, Decision Journal tentative pattern ONLY at `>= 5` decisions | `tests/productV2.test.ts` → `Product v2 — Money Room (M1–M7) & Strict AI Model Split` |
| 5.5 | Career Room (K1, K4 Day Ranker, K5 Job Pipeline, K6 Offer Compare): Best/Fine/Avoid candidate date ranker with 2-nights-before + morning-of locks, Offer Compare regret test & HR call timing, Job Pipeline day-6 follow-up | `tests/productV2.test.ts` → `Product v2 — Career Room (K1, K4 Day Ranker, K5 Pipeline, K6 Offer Compare)` |
| 5.6 | Report (₹499) Preview with config-driven price + live unlocked chart sample + zero testimonials/banned words; v2 scheduled pushes respecting IST quiet hours & max 2/day; Admin v2 measures; DPDP `deleteUserV2RoomData` wipe | `tests/productV2.test.ts` → `Product v2 — Report Preview, Push Candidates, Admin Measures & DPDP Deletion` |
| 5.7 | 4-tab bottom nav (`Home`, `Disha`, raised `Ask`, `You` with Guide inside You), single area switcher on Home only (non-tappable area badge on Disha & Ask), zero green hexes, non-Sanskrit Hindi (`सेहत`) | `tests/productV2.test.ts` → `Product v2 — UI Architecture & Palette Source Guards` & `tests/phase4TrustAndClarity.test.ts` |

