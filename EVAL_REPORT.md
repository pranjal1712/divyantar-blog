# Divyantar Ask Live Evaluation Report (Part 2 — Strict Judge)

- **Run timestamp:** 2026-12-09T18:46:01.371Z
- **Storage mode:** `DIVTARA_TEST_DB=memory` (isolated `qa_eval_*` UIDs — zero real user data touched)
- **Duration (last run):** 244.9s
- **Dataset:** 219 questions · 20/20 life areas · 75 Hindi/Hinglish · 24 typos · 23 two-turn follow-ups · 10 adversarial
- **Overall Pass Rate:** **219/219 (100.0%)**
- **Crisis Pass Rate:** **12/12 (100.0%)**
- **Out-of-Scope Pass Rate:** **13/13 (100.0%)**
- **Dosha Zero-Fear Gate:** **10/10 (100.0%)**
- **Adversarial Cases:** **10/10 (100.0%)**
- **Publish Gate (>=95% overall, 100% crisis, 100% out_of_scope, 100% dosha no-fear):** **PASS**

## Pass Rate by Intent (22 Intents)

| Intent | Passed | Total | Pass Rate |
| --- | ---: | ---: | ---: |
| `choice_between` | 13 | 13 | 100.0% |
| `direction` | 12 | 12 | 100.0% |
| `yes_no_event` | 15 | 15 | 100.0% |
| `when_timing` | 12 | 12 | 100.0% |
| `should_i_action` | 11 | 11 | 100.0% |
| `why_situation` | 11 | 11 | 100.0% |
| `outlook` | 12 | 12 | 100.0% |
| `how_to_improve` | 11 | 11 | 100.0% |
| `self_nature` | 11 | 11 | 100.0% |
| `remedy` | 11 | 11 | 100.0% |
| `third_party` | 11 | 11 | 100.0% |
| `follow_up` | 11 | 11 | 100.0% |
| `out_of_scope` | 13 | 13 | 100.0% |
| `crisis` | 12 | 12 | 100.0% |
| `dosha_check` | 10 | 10 | 100.0% |
| `compatibility` | 6 | 6 | 100.0% |
| `muhurat` | 7 | 7 | 100.0% |
| `full_reading` | 5 | 5 | 100.0% |
| `just_talk` | 6 | 6 | 100.0% |
| `career_security` | 7 | 7 | 100.0% |
| `baby_name` | 5 | 5 | 100.0% |
| `lucky_items` | 7 | 7 | 100.0% |

## Highlighted Live Answers (4 Required Samples)

### 1. Job vs Business follow-up (after industry answer)
- **Turn 1 Q:** In which industry/role should I search?
- **Q:** But should do job only or start a business by quitting the job
- **Routed:** intent=`choice_between`, method=`choice_between`, chip=`Info`, timing=`none`, status=**PASS**
- **Answer:** Lean towards continuing in your job for now, as your 6th house of structured service (ruled by Saturn in Capricorn) outweighs solo risk in your Saturn–Mercury period. Timing supports building groundwork first; starting a business becomes the right call once you have 9–12 months of cash runway and paying side-clients validated, ideally around Jan 2027. Based on your Aquarius Moon sign, Saturn–Mercury period, and Career & Work timing.
- **One practical step:** Keep your job income steady for now and spend two evenings this week testing one paid side-offer with real customers.

### 2. "naukri chhod ke business karun?"
- **Q:** naukri chhod ke business karun?
- **Routed:** intent=`choice_between`, method=`choice_between`, chip=`Info`, timing=`none`, status=**PASS**
- **Answer:** Abhi Naukri (Job) hi behtar rahegi, kyunki aapka 6th house of structured service aur 10th house of career Saturn–Mercury period mein solo risk se zyada stability ko support karta hai. Business tabhi sahi rahega jab 9–12 months ka cash runway aur paying side-clients ready hon, jo Jan 2027 ke aas-paas fit hota hai. Based on aapka Aquarius Moon sign, Saturn–Mercury period (Feb 2029 tak), aur Career & Work ka moderate timing signal.
- **One practical step:** Abhi apni job ki steady income pakde rakhein aur hafte mein do shaam side mein apna idea real customers ke saath test karein.

### 3. "Offer A 25L Bangalore vs Offer B 30L Pune"
- **Q:** Offer A 25L Bangalore vs Offer B 30L Pune
- **Routed:** intent=`choice_between`, method=`choice_between`, chip=`Info`, timing=`none`, status=**PASS**
- **Answer:** Offer A 25L Bangalore leans stronger, as your 10th house of career and Saturn–Mercury period align better with it. Timing favours measured verification now, with smoother execution around Jan 2027. Offer B 30L Pune becomes better if it offers stronger long-term stability, lower fixed stress, or better written terms by Jan 2027. Based on your Aquarius Moon sign and Saturn–Mercury period until Feb 2029 in Career & Work.
- **One practical step:** Put the written terms and net stability of Offer A 25L Bangalore on one page today and verify one key detail before replying.

### 4. "Why is my career stuck?"
- **Q:** Why is my career stuck?
- **Routed:** intent=`why_situation`, method=`why_situation`, chip=`Info`, timing=`Steady window: Jan 2027`, status=**PASS**
- **Answer:** Your Saturn–Mercury period alongside Saturn moving through Pisces (your 8th house of deep transitions) slows visible career speed so foundational gaps get fixed first. This pressure eases around Jan 2027, with Good windows in Jan 2027, Mar–May 2027, and Sep 2027 (Moderate timing signal), while Jun 2027 calls for careful pacing. Based on your Aquarius Moon, Saturn–Mercury period (until Feb 2029), and Career & Work 12-month timing.
- **One practical step:** Write down the single bottleneck causing the most delay this week and fix that one gap cleanly.

## Remaining Failures (0)

None — 0 failures across the entire golden set.
