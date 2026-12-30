import crypto from 'crypto';
import {Type} from '@google/genai';
import {DateTime} from 'luxon';
import type {ChartResult} from '../../src/types/chart.ts';
import type {
  ConfidenceLevel,
  DishaPlanBundleResponse,
  DishaPlanKind,
  DishaPlanRecord,
  DishaPlanStageSummary,
  DishaPlanWeekAction,
  DishaPlanWeekRecord,
  DishaPlanWeekTrackItem,
  DishaStageKey,
  DueTrackRecordPrompt,
  PersonalContextRecord,
  PillarKey,
  SeasonPillarWindow,
  SeasonWindowStrength,
  TrackRecordOutcome,
  WeeklyCheckInRecapRecord,
} from '../../src/types/compass.ts';
import type {ContentBundle} from '../../src/types/content.ts';
import type {LanguageCode} from '../../src/types/divtara.ts';
import {
  AiDailyCapError,
  assertAiDailyCapAvailable,
  recordAiUsage,
} from '../ai/costControl.ts';
import {getAnyCachedUserChart} from '../chart/cache.ts';
import {getPillarLocalizedName} from '../compass/pillars.ts';
import {BASIS_LINE_BY_LANG, evaluatePillarWindows} from '../compass/rulesEngine.ts';
import {getActivePillars, getContentBundle} from '../content/store.ts';
import {getIstDateString} from '../daily/ist.ts';
import {
  getIstWeekKey,
  recordDishaEvent,
  recordTimingTrackRecord,
} from '../disha/service.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {getGeminiFastModel, getGeminiModel} from '../ai/config.ts';
import {
  findBannedGenericPhrases,
  runGeminiAstroJson,
  type JsonModelCaller,
} from '../guidance/guideVoice.ts';
import {buildLanguageInstructionBlock, normalizeLanguage} from '../guidance/language.ts';
import {redactPersonalContextForLlm} from '../personalContext/service.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';

const plansMemory = new Map<string, DishaPlanRecord>();
const planWeeksMemory = new Map<string, DishaPlanWeekRecord>();
const recapsMemory = new Map<string, WeeklyCheckInRecapRecord>();

const STAGE_META: Record<
  LanguageCode,
  Record<DishaStageKey, {title: string; subtitle: string}>
> = {
  en: {
    samajh: {
      title: 'Samajh — Understand',
      subtitle: 'Days 1–30 · Map facts, spot patterns, and steady your baseline',
    },
    kadam: {
      title: 'Kadam — Act',
      subtitle: 'Days 31–60 · Take timed steps and hold clear conversations',
    },
    sthirta: {
      title: 'Sthirta — Stabilise',
      subtitle: 'Days 61–90 · Lock in gains, verify outcomes, and protect rhythm',
    },
  },
  hinglish: {
    samajh: {
      title: 'Samajh — Clarity banayein',
      subtitle: 'Din 1–30 · Facts aur patterns samjhein, baseline steady karein',
    },
    kadam: {
      title: 'Kadam — Sahi waqt par action',
      subtitle: 'Din 31–60 · Timed steps lein aur clear baat karein',
    },
    sthirta: {
      title: 'Sthirta — Rhythm lock karein',
      subtitle: 'Din 61–90 · Progress consolidate karein aur outcomes verify karein',
    },
  },
  hi: {
    samajh: {
      title: 'समझ — स्पष्टता बनाएं',
      subtitle: 'दिन 1–30 · तथ्य समझें, पैटर्न पहचानें और आधार स्थिर करें',
    },
    kadam: {
      title: 'कदम — समय पर कार्य',
      subtitle: 'दिन 31–60 · उपयुक्त विंडो में स्पष्ट निर्णय और संवाद करें',
    },
    sthirta: {
      title: 'स्थिरता — लय मजबूत करें',
      subtitle: 'दिन 61–90 · प्रगति को स्थायी बनाएं और परिणाम जांचें',
    },
  },
};

const PILLAR_TIME_OF_DAY: Record<PillarKey, string> = {
  dharma: 'mornings',
  artha: 'late mornings',
  kama: 'evenings',
  moksha: 'early mornings',
  swasthya: 'mornings & wind-down',
};

const STAGE_ACTIONS_LIBRARY: Record<
  PillarKey,
  Record<
    DishaStageKey,
    Array<{
      goal: string;
      actions: string[];
      stretchAction: string;
      ifThen: (endShort: string, nextShort: string) => string;
      trackPrompt: string;
    }>
  >
> = {
  dharma: {
    samajh: [
      {
        goal: 'Clarify what is genuinely working vs draining in your current role',
        actions: [
          'Write 3 concrete wins and 2 friction points from the past 90 days on one page',
          'List your top 3 non-negotiables for role scope, manager fit, and pay',
        ],
        stretchAction: 'Ask one trusted peer for 10 minutes of candid feedback on your strongest skill',
        ifThen: (e, n) =>
          `If a sudden role pitch arrives before ${e}, ask for written scope first; hold final calls until ${n}.`,
        trackPrompt: 'Did writing down your non-negotiables make one work priority noticeably clearer?',
      },
      {
        goal: 'Gather real market or internal facts before making a career move',
        actions: [
          'Review 5 real role descriptions or internal paths and mark your exact skill match',
          'Send one concise message to an alumni or peer to verify ground reality',
        ],
        stretchAction: 'Update one key project summary with measurable outcomes',
        ifThen: (e, n) =>
          `If you feel rushed to commit before ${e}, request 48 hours to review written terms; revisit by ${n}.`,
        trackPrompt: 'Did one fact-finding conversation clarify an assumption about your work path?',
      },
      {
        goal: 'Spot the main bottleneck slowing down your work momentum',
        actions: [
          'Block two 45-minute morning focus windows on your highest-leverage deliverable',
          'Trim or delegate one recurring low-value task before week end',
        ],
        stretchAction: 'Share a crisp 5-line progress note with your manager or key stakeholder',
        ifThen: (e, n) =>
          `If urgent requests crowd your mornings before ${e}, protect one 45-min block first; defer extras to ${n}.`,
        trackPrompt: 'Did protecting morning focus windows noticeably improve your work clarity?',
      },
      {
        goal: 'Review your Samajh findings and choose your 30-day Kadam target',
        actions: [
          'Compare your top 2 career paths side-by-side on pay, learning, and stability',
          'Pick one concrete target conversation or application batch for next month',
        ],
        stretchAction: 'Draft the exact 3-line opening script for your key work conversation',
        ifThen: (e, n) =>
          `If two paths feel equally split by ${e}, pick the one with clearer written terms and review in ${n}.`,
        trackPrompt: 'Did your Samajh stage end with one clear focus for the next 30 days?',
      },
    ],
    kadam: [
      {
        goal: 'Open one direct, prepared conversation inside your supportive window',
        actions: [
          'Send the prepared message or schedule your 1:1 on role scope or transition',
          'Document written takeaways immediately after the conversation',
        ],
        stretchAction: 'Follow up with a second warm outreach or internal sponsor note',
        ifThen: (e, n) =>
          `If the role or offer discussion lands before ${e}, confirm terms in writing; if delayed, follow up by ${n}.`,
        trackPrompt: 'Did your direct work conversation open a concrete next step or clear answer?',
      },
      {
        goal: 'Demonstrate visible ownership on one measurable work deliverable',
        actions: [
          'Ship one clean milestone ahead of deadline and share a 3-bullet summary',
          'Confirm any open expectations on timeline or compensation in writing',
        ],
        stretchAction: 'Propose one small improvement that saves your team recurring effort',
        ifThen: (e, n) =>
          `If scope expands unexpectedly before ${e}, clarify trade-offs calmly in writing; re-align by ${n}.`,
        trackPrompt: 'Did shipping one visible milestone shift how your work was received?',
      },
      {
        goal: 'Test options calmly and negotiate from written facts',
        actions: [
          'Compare written offer or appraisal numbers line-by-line (fixed, variable, notice)',
          'Ask one direct, respectful question on growth or terms before deciding',
        ],
        stretchAction: 'Run your decision checklist past one calm mentor or family stakeholder',
        ifThen: (e, n) =>
          `If verbal promises stay vague by ${e}, ask for a short written email recap before committing in ${n}.`,
        trackPrompt: 'Did checking written numbers prevent confusion or strengthen your negotiating hand?',
      },
      {
        goal: 'Close the core Kadam milestone and log what moved',
        actions: [
          'Send any pending follow-up or decision confirmation cleanly',
          'Note 2 lessons from this month’s actions before entering Sthirta',
        ],
        stretchAction: 'Block a 20-minute review to design your steady weekly cadence for next month',
        ifThen: (e, n) =>
          `If an external answer is still pending on ${e}, set one polite check-in date for ${n} and refocus energy.`,
        trackPrompt: 'Did this 30-day Kadam stretch produce a measurable step forward in Dharma?',
      },
    ],
    sthirta: [
      {
        goal: 'Build a sustainable weekly rhythm around your new commitment',
        actions: [
          'Set 3 fixed morning deep-work blocks on your calendar for the week',
          'Establish one clean boundary around after-hours messages',
        ],
        stretchAction: 'Write a 30-day success checklist for your current role or project',
        ifThen: (e, n) =>
          `If old overwork habits creep back before ${e}, drop one non-essential meeting and reset by ${n}.`,
        trackPrompt: 'Did your new weekly work rhythm hold steady without energy burnout?',
      },
      {
        goal: 'Deepen one core skill that compounds over the next year',
        actions: [
          'Complete two 30-minute deliberate practice sessions on your key skill',
          'Apply one new technique directly to a live deliverable',
        ],
        stretchAction: 'Share a short takeaway with a peer to lock in learning',
        ifThen: (e, n) =>
          `If schedule pressure squeezes learning before ${e}, protect one 20-min slot and catch up by ${n}.`,
        trackPrompt: 'Did deliberate skill practice feel grounded and immediately useful?',
      },
      {
        goal: 'Strengthen key work relationships with calm consistency',
        actions: [
          'Send a thoughtful thank-you or clear status update to one key collaborator',
          'Review your energy and boundaries so work supports life outside it',
        ],
        stretchAction: 'Schedule a 15-minute alignment coffee with a mentor or senior peer',
        ifThen: (e, n) =>
          `If friction surfaces before ${e}, address one fact calmly in 1:1 rather than over chat; check in by ${n}.`,
        trackPrompt: 'Did steady communication make your work week noticeably calmer?',
      },
      {
        goal: 'Complete your 90-day Disha review and choose what comes next',
        actions: [
          'Compare where Dharma stood on Day 1 vs today across clarity, stability, and pace',
          'Decide whether to continue deepening Dharma or shift primary focus calmly',
        ],
        stretchAction: 'Write 3 rules you want to carry into your next 90-day cycle',
        ifThen: (e, n) =>
          `If Dharma feels steady at 4+/5 by ${e}, consider rotating focus calmly in ${n}.`,
        trackPrompt: 'Looking back across all 12 weeks, did this timing plan help your real decisions?',
      },
    ],
  },
  artha: {
    samajh: [
      {
        goal: 'Get a clean, honest picture of monthly inflows and fixed outgoings',
        actions: [
          'List your top 5 fixed monthly expenses and current liquid cash runway in one sheet',
          'Identify 2 recurring leakages or unused subscriptions to trim',
        ],
        stretchAction: 'Calculate your exact 3-month essential emergency buffer target',
        ifThen: (e, n) =>
          `If an unplanned purchase comes up before ${e}, pause 48 hours and check your buffer first; revisit in ${n}.`,
        trackPrompt: 'Did seeing real monthly numbers on one page reduce money fog?',
      },
      {
        goal: 'Separate safety money from growth or decision money',
        actions: [
          'Tag existing savings into emergency reserve, near-term goal, and long-term buckets',
          'Verify all EMI, insurance, or family-support due dates for the next 60 days',
        ],
        stretchAction: 'Set up one calendar reminder 3 days before each major bill',
        ifThen: (e, n) =>
          `If a high-return pitch arrives before ${e}, skip it until your safety bucket is locked by ${n}.`,
        trackPrompt: 'Did separating safety vs goal buckets make financial choices calmer?',
      },
      {
        goal: 'Clarify your main income lever or pricing gap',
        actions: [
          'Write down the single clearest way to raise income or cut waste over 90 days',
          'Gather 3 real market benchmarks for your role, rate, or fee',
        ],
        stretchAction: 'Review one tax or fixed-cost optimization with a trusted advisor or tool',
        ifThen: (e, n) =>
          `If cash feels tight before ${e}, freeze discretionary buys first and revisit upgrades in ${n}.`,
        trackPrompt: 'Did benchmarking your real numbers clarify your next Artha move?',
      },
      {
        goal: 'Lock your 30-day Kadam money plan',
        actions: [
          'Choose one fixed monthly savings transfer amount you can sustain calmly',
          'Pick the exact fee, raise, or debt-reduction action for next month',
        ],
        stretchAction: 'Share household budget priorities calmly with any financial co-decision maker',
        ifThen: (e, n) =>
          `If household expectations clash before ${e}, write shared monthly limits first; review by ${n}.`,
        trackPrompt: 'Did your Samajh month end with a clear, realistic money baseline?',
      },
    ],
    kadam: [
      {
        goal: 'Execute your core savings or buffer transfer inside this window',
        actions: [
          'Automate or complete your planned emergency-buffer or SIP transfer',
          'Close or downgrade the 2 recurring expenses you flagged in Samajh',
        ],
        stretchAction: 'Move idle short-term cash into a clean, liquid reserve account',
        ifThen: (e, n) =>
          `If a major spend or risk lands before ${e}, verify your buffer stays intact; else defer to ${n}.`,
        trackPrompt: 'Did locking in your savings transfer hold cleanly through the week?',
      },
      {
        goal: 'Have one grounded conversation on pay, fees, or shared money terms',
        actions: [
          'Send a written proposal or invoice review with clear numbers',
          'Document agreed timelines and amounts in email or notes',
        ],
        stretchAction: 'Follow up on any overdue reimbursement, deposit, or receivable',
        ifThen: (e, n) =>
          `If pricing or salary talks stall before ${e}, confirm concrete review criteria for ${n}.`,
        trackPrompt: 'Did putting financial expectations in writing move things forward?',
      },
      {
        goal: 'Reduce one financial friction or debt drag',
        actions: [
          'Pay down or restructure one high-cost balance or clear pending paperwork',
          'Run a 15-minute mid-month cash check against your budget',
        ],
        stretchAction: 'Review nominee details and basic policy documents in one folder',
        ifThen: (e, n) =>
          `If an unexpected bill appears before ${e}, adjust discretionary spending calmly before ${n}.`,
        trackPrompt: 'Did clearing one pending money task lighten your mental load?',
      },
      {
        goal: 'Review Kadam outcomes and verify your updated cash cushion',
        actions: [
          'Update your liquid runway figure and celebrate steady discipline',
          'Note one spending trigger you handled well this month',
        ],
        stretchAction: 'Set your exact savings rate target for the Sthirta month',
        ifThen: (e, n) =>
          `If savings fell short by ${e}, shrink the automated step by 15% so consistency holds in ${n}.`,
        trackPrompt: 'Did your Kadam month measurably improve your sense of Artha stability?',
      },
    ],
    sthirta: [
      {
        goal: 'Turn money clarity into a 15-minute weekly ritual',
        actions: [
          'Run one calm 15-minute weekend expense & cash check without judgment',
          'Confirm automated transfers fired smoothly',
        ],
        stretchAction: 'Set a clear quarterly savings milestone on your calendar',
        ifThen: (e, n) =>
          `If impulse spending spikes before ${e}, apply a 72-hour cool-off rule through ${n}.`,
        trackPrompt: 'Did a short weekly money check feel calm and sustainable?',
      },
      {
        goal: 'Protect long-term goals from short-term noise',
        actions: [
          'Review your asset mix or fixed goals without chasing noisy market tips',
          'Keep 100% of your emergency reserve untouched',
        ],
        stretchAction: 'Organize key financial statements in one secure folder',
        ifThen: (e, n) =>
          `If hot investment tips arrive before ${e}, test them against your written goal sheet in ${n}.`,
        trackPrompt: 'Did sticking to your written plan help you avoid noisy financial distractions?',
      },
      {
        goal: 'Align money choices with peace of mind and family clarity',
        actions: [
          'Check that upcoming festival, travel, or family costs are already planned for',
          'Keep one small guilt-free enjoyment budget intact so discipline lasts',
        ],
        stretchAction: 'Review one annual renewal due in the next 60 days',
        ifThen: (e, n) =>
          `If seasonal costs bunch up before ${e}, cap the total pool in advance and rebalance in ${n}.`,
        trackPrompt: 'Did planning ahead for upcoming costs reduce stress this week?',
      },
      {
        goal: 'Close your 90-day Artha cycle with verified numbers',
        actions: [
          'Compare Day 1 vs Day 90 savings runway and monthly peace of mind',
          'Choose whether to keep Artha as primary focus or rotate calmly',
        ],
        stretchAction: 'Write 3 simple money rules that worked best for you',
        ifThen: (e, n) =>
          `If Artha feels steady by ${e}, keep your 15-min weekly ritual and pick your next focus in ${n}.`,
        trackPrompt: 'Did your 90-day Artha plan improve real financial steadiness?',
      },
    ],
  },
  kama: {
    samajh: [
      {
        goal: 'Notice what brings warmth vs recurring friction in close relationships',
        actions: [
          'Write down 2 moments that felt supportive and 1 recurring trigger this month',
          'Protect one 20-minute phone-free evening check-in with someone who matters',
        ],
        stretchAction: 'Express one specific, genuine appreciation without asking for anything back',
        ifThen: (e, n) =>
          `If tension rises before ${e}, pause 20 minutes before replying; revisit sensitive topics calmly by ${n}.`,
        trackPrompt: 'Did noticing patterns calmly reduce reactivity in a key interaction?',
      },
      {
        goal: 'Clarify what you truly need and what you can kindly offer',
        actions: [
          'Write 2 clear expectations you have been hinting at instead of stating plainly',
          'Listen for 10 uninterrupted minutes in one family or partner conversation',
        ],
        stretchAction: 'Plan one simple, low-pressure shared meal or walk',
        ifThen: (e, n) =>
          `If a disagreement loops before ${e}, name one shared goal first and park verdicts until ${n}.`,
        trackPrompt: 'Did listening first change the tone of an important conversation?',
      },
      {
        goal: 'Identify one boundary that protects both warmth and energy',
        actions: [
          'Write one calm, kind sentence to state a boundary without blame',
          'Avoid discussing heavy topics late at night when energy is low',
        ],
        stretchAction: 'Reach out to one supportive friend outside your daily circle',
        ifThen: (e, n) =>
          `If guilt pushes you to over-promise before ${e}, ask for a day to check your calendar before ${n}.`,
        trackPrompt: 'Did holding one kind boundary make you feel calmer and less resentful?',
      },
      {
        goal: 'Choose the single relationship conversation or habit for Kadam',
        actions: [
          'Pick one relationship priority to nurture over the next 30 days',
          'Agree on a calm time window for any deeper talk needed next month',
        ],
        stretchAction: 'Write 3 short bullet points so your upcoming talk stays warm and clear',
        ifThen: (e, n) =>
          `If timing feels rushed before ${e}, reschedule the deeper conversation to a calmer slot in ${n}.`,
        trackPrompt: 'Did Samajh bring clearer perspective on your relationship priorities?',
      },
    ],
    kadam: [
      {
        goal: 'Have one honest, unhurried conversation inside a supportive evening window',
        actions: [
          'Share your core point calmly using "I feel / I need" language without scorekeeping',
          'Agree on one small practical adjustment both sides can test for 2 weeks',
        ],
        stretchAction: 'Follow up the next day with a warm 1-line acknowledgment',
        ifThen: (e, n) =>
          `If emotions run hot before ${e}, take a respectful breather and finish the talk calmly by ${n}.`,
        trackPrompt: 'Did your planned conversation create more clarity or warmth?',
      },
      {
        goal: 'Follow through visibly on the small agreement you made',
        actions: [
          'Keep your side of the agreed habit consistently across 4 days this week',
          'Protect one dedicated unhurried evening together or with family',
        ],
        stretchAction: 'Plan one thoughtful gesture that requires attention rather than money',
        ifThen: (e, n) =>
          `If work spills into personal time before ${e}, communicate the delay early and protect ${n}.`,
        trackPrompt: 'Did consistent small follow-through strengthen trust this week?',
      },
      {
        goal: 'Repair a small misunderstanding early before it hardens',
        actions: [
          'Clear up one small unspoken assumption with curiosity rather than defensiveness',
          'Ask "What would feel supportive for you this week?" and listen fully',
        ],
        stretchAction: 'Reconnect with a family member or close friend you have missed',
        ifThen: (e, n) =>
          `If old grievances resurface before ${e}, anchor back to this week’s concrete topic; review in ${n}.`,
        trackPrompt: 'Did addressing a small friction early keep the week smoother?',
      },
      {
        goal: 'Review what brought closeness during Kadam',
        actions: [
          'Acknowledge one positive shift out loud to your partner, family, or yourself',
          'Note which communication habit worked best to carry into Sthirta',
        ],
        stretchAction: 'Set a recurring weekly 20-minute catch-up rhythm',
        ifThen: (e, n) =>
          `If big decisions still need space on ${e}, honour the slower pace and revisit calmly in ${n}.`,
        trackPrompt: 'Did your Kadam month bring noticeable steadiness in Kama?',
      },
    ],
    sthirta: [
      {
        goal: 'Protect a predictable weekly connection ritual',
        actions: [
          'Keep one weekly phone-free walk, tea, or dinner on the calendar',
          'Check in briefly on shared logistics so stress does not spill into warmth',
        ],
        stretchAction: 'Celebrate one small win together this week',
        ifThen: (e, n) =>
          `If schedules get hectic before ${e}, keep a 10-minute check-in rather than skipping until ${n}.`,
        trackPrompt: 'Did a predictable small ritual keep connection warm despite busyness?',
      },
      {
        goal: 'Keep kindness and clear boundaries working side-by-side',
        actions: [
          'Honour your personal recharge time without guilt',
          'Offer steady warmth in everyday small moments',
        ],
        stretchAction: 'Write down 2 things you genuinely appreciate about your closest bonds',
        ifThen: (e, n) =>
          `If external family pressure rises before ${e}, align privately first before responding by ${n}.`,
        trackPrompt: 'Did balancing boundaries with warmth feel easier this week?',
      },
      {
        goal: 'Deepen mutual trust through unhurried presence',
        actions: [
          'Spend 30 minutes doing something relaxing together without problem-solving',
          'Check that household or shared responsibilities feel fair',
        ],
        stretchAction: 'Plan one restorative weekend outing or quiet afternoon',
        ifThen: (e, n) =>
          `If fatigue dulls patience before ${e}, name your tiredness honestly and postpone heavy chats to ${n}.`,
        trackPrompt: 'Did naming low energy early help prevent avoidable friction?',
      },
      {
        goal: 'Close your 90-day Kama cycle with gratitude and clarity',
        actions: [
          'Compare how Kama felt on Day 1 vs today in warmth and ease',
          'Choose your primary focus for the next 90-day cycle',
        ],
        stretchAction: 'Note 2 relationship habits you never want to drop',
        ifThen: (e, n) =>
          `If Kama feels settled by ${e}, keep your weekly ritual and rotate focus calmly in ${n}.`,
        trackPrompt: 'Across 12 weeks, did paced timing help your close relationships?',
      },
    ],
  },
  moksha: {
    samajh: [
      {
        goal: 'Quiet mental noise by naming what is actually in your control',
        actions: [
          'Do a 10-minute brain dump on paper and circle only the 2 items you control this week',
          'Protect 10 quiet minutes each morning before checking messages',
        ],
        stretchAction: 'Take one 20-minute silent walk without podcasts or phone',
        ifThen: (e, n) =>
          `If overthinking loops build before ${e}, write 3 facts on paper and pause big choices until ${n}.`,
        trackPrompt: 'Did 10 quiet morning minutes noticeably steady your headspace?',
      },
      {
        goal: 'Spot the hidden energy drains crowding your attention',
        actions: [
          'Mute 3 noisy notification channels or feeds for 7 days',
          'Say a calm "not this week" to one non-essential obligation',
        ],
        stretchAction: 'Keep a 3-line evening reflection on what gave vs took peace',
        ifThen: (e, n) =>
          `If comparison or urgency hits before ${e}, step offline for 30 minutes and review calmly in ${n}.`,
        trackPrompt: 'Did cutting digital noise reduce background restlessness?',
      },
      {
        goal: 'Reconnect with one simple daily grounding practice',
        actions: [
          'Practise 7 minutes of slow breathing, prayer, or quiet sitting on 4 days',
          'Choose one single anchor task each morning before opening chat',
        ],
        stretchAction: 'Read 10 pages of something calm and timeless before bed',
        ifThen: (e, n) =>
          `If you miss a morning practice before ${e}, take 3 slow breaths at midday and resume by ${n}.`,
        trackPrompt: 'Did a short daily grounding ritual help you pause before reacting?',
      },
      {
        goal: 'Distil your Samajh insights into one clear inner priority',
        actions: [
          'Review your notes and name the 1 loop you are ready to release this month',
          'Set a gentle, realistic weekly rhythm for your Kadam stage',
        ],
        stretchAction: 'Share one honest reflection with a trusted mentor or journal',
        ifThen: (e, n) =>
          `If clarity still feels partial by ${e}, pick the smallest honest step and reassess in ${n}.`,
        trackPrompt: 'Did Samajh help you feel less scattered than four weeks ago?',
      },
    ],
    kadam: [
      {
        goal: 'Act on one deferred decision that has been draining mental space',
        actions: [
          'Close one lingering open loop (a message, cancellation, or clear boundary)',
          'Keep your 10-minute morning quiet block intact on 5 days',
        ],
        stretchAction: 'Declutter one physical corner of your desk or bedroom',
        ifThen: (e, n) =>
          `If indecision stalls you before ${e}, test a small reversible version first and evaluate by ${n}.`,
        trackPrompt: 'Did closing one lingering open loop free up real mental lightness?',
      },
      {
        goal: 'Build steadiness between inner reflection and outer action',
        actions: [
          'Pair one quiet morning reflection with one concrete practical step each day',
          'Take a 15-minute screen-free wind-down before sleep on 4 nights',
        ],
        stretchAction: 'Spend 30 minutes outdoors noticing pace and breath',
        ifThen: (e, n) =>
          `If perfectionism blocks action before ${e}, finish an 80% version calmly and refine in ${n}.`,
        trackPrompt: 'Did pairing quiet reflection with one concrete step keep momentum calm?',
      },
      {
        goal: 'Let go of one commitment that no longer fits this season',
        actions: [
          'Politely step back from one draining obligation or group',
          'Reinvest the freed hour into rest, study, or creative quiet',
        ],
        stretchAction: 'Write a 5-line note on what "enough" looks like for you right now',
        ifThen: (e, n) =>
          `If new obligations tempt you before ${e}, wait 24 hours before saying yes; review in ${n}.`,
        trackPrompt: 'Did letting go of one mismatched commitment increase calm?',
      },
      {
        goal: 'Review your Kadam month and anchor what brought genuine stillness',
        actions: [
          'Note the 2 practices that restored clarity fastest this month',
          'Keep your upcoming week intentionally light as you enter Sthirta',
        ],
        stretchAction: 'Plan one half-day tech-light morning this weekend',
        ifThen: (e, n) =>
          `If restlessness returns around ${e}, return to your simplest 7-min breath anchor through ${n}.`,
        trackPrompt: 'Did your Kadam month build noticeably stronger inner steadiness?',
      },
    ],
    sthirta: [
      {
        goal: 'Lock in a light, repeatable daily stillness habit',
        actions: [
          'Maintain your 10-minute morning anchor on 5 days without forcing intensity',
          'Do one 10-minute Sunday review of priorities for the week ahead',
        ],
        stretchAction: 'Keep one evening completely free of work or heavy news',
        ifThen: (e, n) =>
          `If busyness crowds your anchor before ${e}, shrink it to 3 quiet minutes so rhythm survives to ${n}.`,
        trackPrompt: 'Did keeping the practice light make consistency effortless?',
      },
      {
        goal: 'Carry inner calm into one high-noise everyday setting',
        actions: [
          'Take 3 slow breaths before answering any urgent or tense message',
          'Notice one moment where patience produced a better result than rushing',
        ],
        stretchAction: 'Write 3 lines of gratitude for steady progress made so far',
        ifThen: (e, n) =>
          `If someone else’s urgency pulls at you before ${e}, respond with a clear realistic timeline for ${n}.`,
        trackPrompt: 'Did pausing before responding noticeably improve an everyday interaction?',
      },
      {
        goal: 'Protect space for curiosity, reading, or quiet reflection',
        actions: [
          'Spend 45 minutes this week on reading, journaling, or contemplative study',
          'Check that your daily schedule leaves breathing room between tasks',
        ],
        stretchAction: 'Spend 20 minutes in nature or morning sunlight without screens',
        ifThen: (e, n) =>
          `If mental fatigue creeps up before ${e}, prioritise sleep over extra reading through ${n}.`,
        trackPrompt: 'Did protecting unhurried space deepen your sense of perspective?',
      },
      {
        goal: 'Close your 90-day Moksha cycle with quiet clarity',
        actions: [
          'Reflect on how your inner calm has shifted from Week 1 to Week 12',
          'Choose your next primary focus calmly from a steadier centre',
        ],
        stretchAction: 'Keep your 10-minute morning anchor as a permanent foundation',
        ifThen: (e, n) =>
          `If Moksha feels centred by ${e}, carry the daily anchor forward and pick your next focus in ${n}.`,
        trackPrompt: 'Looking back across 12 weeks, did this cycle genuinely steady your mind?',
      },
    ],
  },
  swasthya: {
    samajh: [
      {
        goal: 'Spot the main leak in your sleep and daily energy baseline',
        actions: [
          'Track bedtime, wake time, and afternoon energy dips for 4 days',
          'Move screens away 30 minutes before bed on at least 3 nights',
        ],
        stretchAction: 'Get 10 minutes of morning daylight within an hour of waking',
        ifThen: (e, n) =>
          `If energy sits at 2/5 or below before ${e}, bring bedtime 30 min earlier and defer heavy sprints to ${n}.`,
        trackPrompt: 'Did tracking sleep and dips reveal one clear energy drain?',
      },
      {
        goal: 'Establish one simple meal and hydration rhythm',
        actions: [
          'Keep lunch and dinner within a steady 1-hour window on 4 days',
          'Drink water before morning tea/coffee and stop caffeine after 3 PM',
        ],
        stretchAction: 'Add a 15-minute light walk after dinner on 3 evenings',
        ifThen: (e, n) =>
          `If late work disrupts dinner before ${e}, keep a light simple option ready and reset by ${n}.`,
        trackPrompt: 'Did steadier meal timing and earlier caffeine cut-off improve sleep quality?',
      },
      {
        goal: 'Introduce gentle, repeatable daily movement',
        actions: [
          'Complete four 20-minute brisk walks, stretches, or yoga sessions this week',
          'Take one 5-minute midday stretch break away from screens',
        ],
        stretchAction: 'Book any overdue routine check-up or basic blood work calmly',
        ifThen: (e, n) =>
          `If fatigue makes 20 minutes feel heavy before ${e}, do a gentle 8-minute walk and build back by ${n}.`,
        trackPrompt: 'Did gentle daily movement lift your baseline energy without exhaustion?',
      },
      {
        goal: 'Review your Samajh baseline and pick your 30-day Swasthya anchor',
        actions: [
          'Identify the 1 habit (sleep time, walk, or meal timing) that gave the biggest lift',
          'Lock a realistic weekly routine for your Kadam stage',
        ],
        stretchAction: 'Prepare your bedside wind-down cue (book, dim light, charger outside)',
        ifThen: (e, n) =>
          `If energy is still rebuilding by ${e}, keep only 1 core health anchor through ${n}.`,
        trackPrompt: 'Did Samajh clarify which single routine helps your energy most?',
      },
    ],
    kadam: [
      {
        goal: 'Hold a consistent lights-out window across the work week',
        actions: [
          'Protect your target lights-out time on 5 nights this week',
          'Keep morning hydration and 15–20 minutes of movement steady',
        ],
        stretchAction: 'Add one 15-minute restorative stretch or pranayama session mid-week',
        ifThen: (e, n) =>
          `If one late night happens before ${e}, protect the very next night’s sleep rather than pushing through ${n}.`,
        trackPrompt: 'Did a consistent sleep window noticeably improve daytime clarity?',
      },
      {
        goal: 'Build steady stamina with 4 structured movement sessions',
        actions: [
          'Complete four 25-minute movement sessions (walk, strength, or yoga)',
          'Keep one unhurried recovery break in the middle of busy workdays',
        ],
        stretchAction: 'Prep two wholesome, light workday lunches in advance',
        ifThen: (e, n) =>
          `If soreness or low energy hits before ${e}, swap intensity for a calm walk and resume by ${n}.`,
        trackPrompt: 'Did four steady movement sessions improve stamina and mood?',
      },
      {
        goal: 'Reduce evening nervous-system load so sleep restores deeply',
        actions: [
          'End work alerts and heavy scrolling 45 minutes before bed on 4 nights',
          'Practise 5 minutes of slow exhale breathing before lights-out',
        ],
        stretchAction: 'Spend one weekend morning walking outdoors in fresh air',
        ifThen: (e, n) =>
          `If stress spikes before ${e}, prioritise 7+ hours of sleep over late-night catch-up through ${n}.`,
        trackPrompt: 'Did a calmer evening wind-down noticeably deepen sleep recovery?',
      },
      {
        goal: 'Review your Kadam stamina and energy gains',
        actions: [
          'Compare your weekly energy rating now vs Week 1',
          'Adjust your routine for travel, workload, or seasonal shifts ahead',
        ],
        stretchAction: 'Set a gentle weekly movement minimum you can keep even on busy weeks',
        ifThen: (e, n) =>
          `If workload surges around ${e}, drop to your minimum routine rather than all-or-nothing until ${n}.`,
        trackPrompt: 'Did your Kadam month build steadier day-to-day energy?',
      },
    ],
    sthirta: [
      {
        goal: 'Protect your core sleep-and-walk rhythm on autopilot',
        actions: [
          'Keep your lights-out window and 4 weekly movement blocks effortless',
          'Stay hydrated and take short posture resets between meetings',
        ],
        stretchAction: 'Try one enjoyable weekend physical activity with family or friends',
        ifThen: (e, n) =>
          `If two busy days disrupt routine before ${e}, return immediately on Day 3 and steady through ${n}.`,
        trackPrompt: 'Did your core Swasthya rhythm feel automatic rather than forced?',
      },
      {
        goal: 'Use steady energy to support your other life pillars calmly',
        actions: [
          'Schedule your hardest work or conversations during your peak energy hours',
          'Keep one evening completely restful mid-week',
        ],
        stretchAction: 'Note how better rest improved one decision outside health',
        ifThen: (e, n) =>
          `If an afternoon slump repeats before ${e}, check lunch heaviness and hydration through ${n}.`,
        trackPrompt: 'Did aligning hard tasks with peak energy hours reduce end-of-day fatigue?',
      },
      {
        goal: 'Build travel-proof and busy-week fallback habits',
        actions: [
          'Define your 10-minute minimum routine for hectic days',
          'Keep steady sleep timing across the weekend (within 45 minutes)',
        ],
        stretchAction: 'Review one preventive wellness check for the coming quarter',
        ifThen: (e, n) =>
          `If travel or deadlines hit before ${e}, run your 10-min fallback routine and resume full pace in ${n}.`,
        trackPrompt: 'Did having a 10-minute fallback keep your streak calm on a busy day?',
      },
      {
        goal: 'Complete your 90-day Swasthya cycle and anchor your foundation',
        actions: [
          'Review how energy, sleep, and steadiness shifted across all 12 weeks',
          'Keep Swasthya habits running quietly while choosing your next focus',
        ],
        stretchAction: 'Write your 3 non-negotiable energy rules on a card',
        ifThen: (e, n) =>
          `If Swasthya holds steady at 4+/5 by ${e}, keep the baseline protected as you expand in ${n}.`,
        trackPrompt: 'Across 12 weeks, did pacing your energy improve how every pillar felt?',
      },
    ],
  },
};

const STRENGTH_LABELS: Record<LanguageCode, Record<SeasonWindowStrength, string>> = {
  en: {
    supportive: 'Supportive window',
    steady: 'Steady window',
    'lower-energy': 'Lower-energy window',
  },
  hinglish: {
    supportive: 'Supportive window',
    steady: 'Steady window',
    'lower-energy': 'Lower-energy window',
  },
  hi: {
    supportive: 'अनुकूल समय',
    steady: 'स्थिर समय',
    'lower-energy': 'धीमी ऊर्जा का समय',
  },
};

function formatDateRangeShort(startDt: DateTime, endDt: DateTime): string {
  if (startDt.month === endDt.month) {
    return `${startDt.day}–${endDt.day} ${endDt.toFormat('MMM')}`;
  }
  return `${startDt.day} ${startDt.toFormat('MMM')}–${endDt.day} ${endDt.toFormat('MMM')}`;
}

function deriveStageStrength(
  baseStrength: SeasonWindowStrength,
  stage: DishaStageKey
): SeasonWindowStrength {
  if (stage === 'samajh') {
    return baseStrength === 'supportive' ? 'steady' : baseStrength;
  }
  if (stage === 'kadam') {
    return baseStrength === 'lower-energy' ? 'steady' : 'supportive';
  }
  return baseStrength === 'lower-energy' ? 'lower-energy' : 'steady';
}

function deriveWeekStrength(
  stageStrength: SeasonWindowStrength,
  weekIndexInStage: number,
  chart: ChartResult | null
): SeasonWindowStrength {
  // Deterministically vary subtle weekly cadence based on chart antardasha/transits + stage phase
  const seed = (chart?.planets.Moon.house ?? 3) + weekIndexInStage;
  if (stageStrength === 'supportive') {
    return seed % 4 === 0 ? 'steady' : 'supportive';
  }
  if (stageStrength === 'lower-energy') {
    return weekIndexInStage === 2 ? 'steady' : 'lower-energy';
  }
  return weekIndexInStage === 1 || weekIndexInStage === 2 ? 'supportive' : 'steady';
}

/**
 * Pure deterministic 90-day Disha (12 weeks across Samajh/Kadam/Sthirta) OR
 * lighter 4-week secondary mini-plan skeleton builder.
 * Zero LLM calls: 100% anchored to rules engine timing windows, chart periods, and personalContext.
 */
export function buildDeterministicPlanSkeleton(params: {
  uid: string;
  pillar: PillarKey;
  kind: DishaPlanKind;
  chart: ChartResult | null;
  personalContext: PersonalContextRecord;
  bundle: ContentBundle;
  language?: LanguageCode;
  isFirstPlan?: boolean;
  now?: Date;
}): {plan: DishaPlanRecord; weeks: DishaPlanWeekRecord[]} {
  const now = params.now ?? new Date();
  const lang = normalizeLanguage(params.language ?? params.personalContext.preferredLanguage);
  const istStart = DateTime.fromJSDate(now, {zone: 'utc'}).setZone('Asia/Kolkata').startOf('day');
  const startDt = istStart.isValid ? istStart : DateTime.now().setZone('Asia/Kolkata').startOf('day');

  const pillarWindows: SeasonPillarWindow[] = evaluatePillarWindows({
    chart: params.chart,
    personalContext: params.personalContext,
    bundle: params.bundle,
    language: lang,
    now,
  });
  const baseWindow =
    pillarWindows.find((w) => w.pillar === params.pillar) ?? pillarWindows[0];
  const pillarRows = getActivePillars(params.bundle);
  const pillarName = getPillarLocalizedName(params.pillar, lang, pillarRows);
  const basisLine = BASIS_LINE_BY_LANG[lang] ?? BASIS_LINE_BY_LANG.en;

  const totalWeeks = params.kind === 'secondary_4w' ? 4 : 12;
  const endDt = startDt.plus({days: totalWeeks * 7 - 1});
  const planId = `plan_${params.kind === 'secondary_4w' ? 'sec' : '90d'}_${params.pillar}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;

  const stageSpecs: Array<{key: DishaStageKey; weekStart: number; weekEnd: number}> =
    params.kind === 'secondary_4w'
      ? [
          {key: 'samajh', weekStart: 1, weekEnd: 2},
          {key: 'kadam', weekStart: 3, weekEnd: 3},
          {key: 'sthirta', weekStart: 4, weekEnd: 4},
        ]
      : [
          {key: 'samajh', weekStart: 1, weekEnd: 4},
          {key: 'kadam', weekStart: 5, weekEnd: 8},
          {key: 'sthirta', weekStart: 9, weekEnd: 12},
        ];

  const baseStrength: SeasonWindowStrength = baseWindow?.strength ?? 'steady';
  const baseConfidence: ConfidenceLevel = baseWindow?.confidence ?? (params.chart ? 'Medium' : 'Low');
  const baseFactors = baseWindow?.deterministicFactors ?? [
    `Your ${pillarName} self-rating: ${params.personalContext.pillarRatings[params.pillar] ?? 3}/5`,
  ];

  const stages: DishaPlanStageSummary[] = stageSpecs.map((spec) => {
    const sStart = startDt.plus({days: (spec.weekStart - 1) * 7});
    const sEnd = startDt.plus({days: spec.weekEnd * 7 - 1});
    const sStrength = deriveStageStrength(baseStrength, spec.key);
    const meta = STAGE_META[lang][spec.key];
    return {
      key: spec.key,
      title: meta.title,
      subtitle: meta.subtitle,
      weekStart: spec.weekStart,
      weekEnd: spec.weekEnd,
      dateRange: formatDateRangeShort(sStart, sEnd),
      strength: sStrength,
      confidence: baseConfidence,
      basisLine,
      deterministicFactors: [
        ...baseFactors.slice(0, 4),
        `Stage window (${meta.title}): ${formatDateRangeShort(sStart, sEnd)} (${STRENGTH_LABELS[lang][sStrength]})`,
      ],
    };
  });

  const lowEnergyBaseline =
    (params.personalContext.recentMoodTrend.averageEnergy ?? 3) <= 2 ||
    (params.personalContext.pillarRatings[params.pillar] ?? 3) <= 2;

  const weeks: DishaPlanWeekRecord[] = [];
  const timeOfDay = PILLAR_TIME_OF_DAY[params.pillar];

  for (let w = 1; w <= totalWeeks; w += 1) {
    const stageSummary =
      stages.find((s) => w >= s.weekStart && w <= s.weekEnd) ?? stages[0];
    const weekIdxInStage = Math.max(0, Math.min(3, w - stageSummary.weekStart));
    const wStart = startDt.plus({days: (w - 1) * 7});
    const wEnd = wStart.plus({days: 6});
    const wStartIst = wStart.toISODate() ?? getIstDateString(now);
    const wEndIst = wEnd.toISODate() ?? getIstDateString(now);
    const dateRangeLabel = formatDateRangeShort(wStart, wEnd);
    const endShort = `${wEnd.day} ${wEnd.toFormat('MMM')}`;
    const nextShort = wEnd.plus({days: 14}).toFormat('MMM');

    const wStrength = deriveWeekStrength(stageSummary.strength, weekIdxInStage, params.chart);
    const templatePool = STAGE_ACTIONS_LIBRARY[params.pillar][stageSummary.key];
    const template = templatePool[weekIdxInStage % templatePool.length];

    // Secondary mini-plan is lighter (1 action); primary 90-day has 1–2 actions (lighter when energy/rating is low)
    const rawActions =
      params.kind === 'secondary_4w'
        ? template.actions.slice(0, 1)
        : lowEnergyBaseline && w === 1
          ? template.actions.slice(0, 1)
          : template.actions.slice(0, 2);

    const weekId = `${planId}_w${String(w).padStart(2, '0')}`;
    const actions: DishaPlanWeekAction[] = rawActions.map((title, idx) => {
      const actionDt = wStart.plus({days: idx === 0 ? 2 : 4});
      const dueDateIst = actionDt.toISODate() ?? wEndIst;
      return {
        id: `${weekId}_a${idx + 1}`,
        title,
        windowDate: `${actionDt.day} ${actionDt.toFormat('MMM')}, ${timeOfDay}`,
        dueDateIst,
        completed: false,
        completedAt: null,
        points: 15,
      };
    });

    const trackItem: DishaPlanWeekTrackItem = {
      windowId: `tr_${planId}_w${String(w).padStart(2, '0')}`,
      prompt: template.trackPrompt,
      windowDateRange: `${dateRangeLabel}, ${timeOfDay}`,
      verifyAfterIst: wEndIst,
      confidence: stageSummary.confidence,
      outcome: null,
      resolvedAt: null,
    };

    const deterministicFactors = [
      ...stageSummary.deterministicFactors.slice(0, 3),
      `Week ${w} timing (${dateRangeLabel}): ${STRENGTH_LABELS[lang][wStrength]}`,
    ];

    weeks.push({
      id: weekId,
      uid: params.uid,
      planId,
      weekNumber: w,
      stage: stageSummary.key,
      pillar: params.pillar,
      startDateIst: wStartIst,
      endDateIst: wEndIst,
      dateRangeLabel,
      windowStrength: wStrength,
      windowLabel: STRENGTH_LABELS[lang][wStrength],
      confidence: stageSummary.confidence,
      basisLine,
      deterministicFactors,
      goal: template.goal,
      actions,
      ifThenRule: template.ifThen(endShort, nextShort),
      trackItem,
      adaptationNote:
        lowEnergyBaseline && w === 1
          ? 'Paced gently for Week 1 based on your current energy and ratings.'
          : null,
      adaptationMode: lowEnergyBaseline && w === 1 ? 'lightened' : 'normal',
      wordingModel: 'deterministic',
      wordingWeekKey: null,
      wordingGeneratedAt: null,
      updatedAt: now.toISOString(),
    });
  }

  const headline =
    params.kind === 'secondary_4w'
      ? `${pillarName} — 4-week light Disha mini-plan`
      : lang === 'hi'
        ? `${pillarName} · 90 दिन की दिशा (समझ → कदम → स्थिरता)`
        : `${pillarName} · 90-day Disha (Understand → Act → Steady)`;

  const plan: DishaPlanRecord = {
    id: planId,
    uid: params.uid,
    kind: params.kind,
    pillar: params.pillar,
    pillarName,
    status: 'active',
    language: lang,
    totalWeeks,
    startDateIst: startDt.toISODate() ?? getIstDateString(now),
    endDateIst: endDt.toISODate() ?? getIstDateString(now),
    headline,
    basisLine,
    stages,
    writerModel: 'deterministic',
    isFirstPlan: Boolean(params.isFirstPlan),
    archivedAt: null,
    archiveReason: null,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  return {plan, weeks};
}

// =========================================================================
// Persistence Helpers (plans, planWeeks, recaps)
// =========================================================================

async function persistPlan(plan: DishaPlanRecord): Promise<void> {
  plansMemory.set(plan.id, plan);
  try {
    const db = getAdminDb();
    await db.collection('plans').doc(plan.id).set(plan, {merge: false});
    recordFirestoreWriteSuccess();
  } catch (err) {
    handleFirestoreWriteError('plans.set', err);
  }
}

async function persistPlanWeek(week: DishaPlanWeekRecord): Promise<void> {
  planWeeksMemory.set(week.id, week);
  try {
    const db = getAdminDb();
    await db.collection('planWeeks').doc(week.id).set(week, {merge: false});
    recordFirestoreWriteSuccess();
  } catch (err) {
    handleFirestoreWriteError('planWeeks.set', err);
  }
}

export async function listUserPlans(uid: string): Promise<DishaPlanRecord[]> {
  const merged = new Map<string, DishaPlanRecord>();
  for (const p of plansMemory.values()) {
    if (p.uid === uid) merged.set(p.id, p);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('plans').where('uid', '==', uid).get();
    for (const d of snap.docs) {
      const data = d.data() as DishaPlanRecord;
      const rec = {...data, id: data.id || d.id};
      merged.set(rec.id, rec);
      plansMemory.set(rec.id, rec);
    }
  } catch {
    // memory mirror fallback
  }
  return Array.from(merged.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listAllPlans(): Promise<DishaPlanRecord[]> {
  const merged = new Map<string, DishaPlanRecord>();
  for (const p of plansMemory.values()) merged.set(p.id, p);
  try {
    const db = getAdminDb();
    const snap = await db.collection('plans').get();
    for (const d of snap.docs) {
      const data = d.data() as DishaPlanRecord;
      const rec = {...data, id: data.id || d.id};
      merged.set(rec.id, rec);
      plansMemory.set(rec.id, rec);
    }
  } catch {
    // memory fallback
  }
  return Array.from(merged.values());
}

export async function listPlanWeeksForPlan(planId: string): Promise<DishaPlanWeekRecord[]> {
  const merged = new Map<string, DishaPlanWeekRecord>();
  for (const w of planWeeksMemory.values()) {
    if (w.planId === planId) merged.set(w.id, w);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('planWeeks').where('planId', '==', planId).get();
    for (const d of snap.docs) {
      const data = d.data() as DishaPlanWeekRecord;
      const rec = {...data, id: data.id || d.id};
      merged.set(rec.id, rec);
      planWeeksMemory.set(rec.id, rec);
    }
  } catch {
    // memory fallback
  }
  return Array.from(merged.values()).sort((a, b) => a.weekNumber - b.weekNumber);
}

export async function listUserPlanWeeks(uid: string): Promise<DishaPlanWeekRecord[]> {
  const merged = new Map<string, DishaPlanWeekRecord>();
  for (const w of planWeeksMemory.values()) {
    if (w.uid === uid) merged.set(w.id, w);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('planWeeks').where('uid', '==', uid).get();
    for (const d of snap.docs) {
      const data = d.data() as DishaPlanWeekRecord;
      const rec = {...data, id: data.id || d.id};
      merged.set(rec.id, rec);
      planWeeksMemory.set(rec.id, rec);
    }
  } catch {
    // memory fallback
  }
  return Array.from(merged.values()).sort(
    (a, b) => a.planId.localeCompare(b.planId) || a.weekNumber - b.weekNumber
  );
}

export async function listAllPlanWeeks(): Promise<DishaPlanWeekRecord[]> {
  const merged = new Map<string, DishaPlanWeekRecord>();
  for (const w of planWeeksMemory.values()) merged.set(w.id, w);
  try {
    const db = getAdminDb();
    const snap = await db.collection('planWeeks').get();
    for (const d of snap.docs) {
      const data = d.data() as DishaPlanWeekRecord;
      const rec = {...data, id: data.id || d.id};
      merged.set(rec.id, rec);
      planWeeksMemory.set(rec.id, rec);
    }
  } catch {
    // memory fallback
  }
  return Array.from(merged.values());
}

export async function saveWeeklyRecap(recap: WeeklyCheckInRecapRecord): Promise<void> {
  recapsMemory.set(recap.id, recap);
  try {
    const db = getAdminDb();
    await db.collection('recaps').doc(recap.id).set(recap, {merge: false});
    recordFirestoreWriteSuccess();
  } catch (err) {
    handleFirestoreWriteError('recaps.set', err);
  }
}

export async function listUserRecaps(uid: string): Promise<WeeklyCheckInRecapRecord[]> {
  const merged = new Map<string, WeeklyCheckInRecapRecord>();
  for (const r of recapsMemory.values()) {
    if (r.uid === uid) merged.set(r.id, r);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('recaps').where('uid', '==', uid).get();
    for (const d of snap.docs) {
      const data = d.data() as WeeklyCheckInRecapRecord;
      const rec = {...data, id: data.id || d.id};
      merged.set(rec.id, rec);
      recapsMemory.set(rec.id, rec);
    }
  } catch {
    // memory fallback
  }
  return Array.from(merged.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listAllRecaps(): Promise<WeeklyCheckInRecapRecord[]> {
  const merged = new Map<string, WeeklyCheckInRecapRecord>();
  for (const r of recapsMemory.values()) merged.set(r.id, r);
  try {
    const db = getAdminDb();
    const snap = await db.collection('recaps').get();
    for (const d of snap.docs) {
      const data = d.data() as WeeklyCheckInRecapRecord;
      const rec = {...data, id: data.id || d.id};
      merged.set(rec.id, rec);
      recapsMemory.set(rec.id, rec);
    }
  } catch {
    // memory fallback
  }
  return Array.from(merged.values());
}

// =========================================================================
// Current Week Computation & Cached Weekly Wording Polish (Gemini / Claude)
// =========================================================================

export function computeCurrentWeekNumber(plan: DishaPlanRecord, now: Date = new Date()): number {
  const start = DateTime.fromISO(plan.startDateIst, {zone: 'Asia/Kolkata'}).startOf('day');
  const today = DateTime.fromJSDate(now, {zone: 'utc'}).setZone('Asia/Kolkata').startOf('day');
  if (!start.isValid || !today.isValid) return 1;
  const diffDays = Math.floor(today.diff(start, 'days').days);
  if (diffDays < 0) return 1;
  const weekNum = Math.floor(diffDays / 7) + 1;
  return Math.max(1, Math.min(plan.totalWeeks, weekNum));
}

const WEEK_WORDING_SCHEMA: Record<string, unknown> = {
  type: Type.OBJECT,
  properties: {
    headline: {type: Type.STRING},
    goal: {type: Type.STRING},
    actionTitles: {
      type: Type.ARRAY,
      items: {type: Type.STRING},
    },
    ifThenRule: {type: Type.STRING},
  },
  required: ['goal', 'actionTitles', 'ifThenRule'],
};

/**
 * Polishes ONLY short 90-day timeline wording for the active week, generated at most ONCE per week per user and cached.
 * STRICT MODEL SPLIT: GEMINI ONLY (NEVER calls Claude for 90-day timeline wording).
 * - Uses GEMINI_MODEL (retrying GEMINI_FAST_MODEL once on error) for the user's first plan week 1.
 * - Uses GEMINI_FAST_MODEL for all subsequent weekly wording.
 * - Strictly respects `AI_DAILY_CAP` and falls back to deterministic skeleton wording on cap/error.
 */
export async function polishCurrentWeekWordingCached(params: {
  plan: DishaPlanRecord;
  week: DishaPlanWeekRecord;
  personalContext: PersonalContextRecord;
  now?: Date;
  /** Deprecated: kept for signature compatibility; 90-day timeline wording is GEMINI ONLY. */
  claudeCaller?: JsonModelCaller;
  geminiCaller?: JsonModelCaller;
  geminiFastCaller?: JsonModelCaller;
}): Promise<{
  plan: DishaPlanRecord;
  week: DishaPlanWeekRecord;
  cached: boolean;
  writerModel: string;
}> {
  const now = params.now ?? new Date();
  const weekKey = getIstWeekKey(now);

  // Cache hit: already generated wording this IST week for this week record
  if (params.week.wordingWeekKey === weekKey && params.week.wordingGeneratedAt) {
    return {
      plan: params.plan,
      week: params.week,
      cached: true,
      writerModel: params.week.wordingModel,
    };
  }

  const isFirstPlanOpeningWeek = params.plan.isFirstPlan && params.week.weekNumber === 1;
  const hasAnyGeminiKeyOrHook = Boolean(
    params.geminiCaller ||
      params.geminiFastCaller ||
      process.env.GEMINI_API_KEY?.trim()
  );

  if (!hasAnyGeminiKeyOrHook) {
    const stampedWeek: DishaPlanWeekRecord = {
      ...params.week,
      wordingModel: 'deterministic',
      wordingWeekKey: weekKey,
      wordingGeneratedAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    await persistPlanWeek(stampedWeek);
    return {
      plan: params.plan,
      week: stampedWeek,
      cached: false,
      writerModel: 'deterministic',
    };
  }

  try {
    await assertAiDailyCapAvailable({now});
  } catch (err) {
    if (err instanceof AiDailyCapError) {
      return {
        plan: params.plan,
        week: params.week,
        cached: false,
        writerModel: 'deterministic_cap_fallback',
      };
    }
    throw err;
  }

  const redactedCtx = redactPersonalContextForLlm(params.personalContext);
  const langBlock = buildLanguageInstructionBlock(params.plan.language);

  const systemPrompt = `You write concise, calm, grounded 90-day timing window wording for Divyantar ("90-day Disha").
STRICT RULES:
- Never predict outcomes or use fear language ("dosha", "bad luck", "danger"). Timing is a pacing tool, never fate.
- Keep wording short, clear, and specific to the user's real focus and constraints.
- Do NOT alter dates, stage names, or action count.
- Return ONLY JSON matching { headline, goal, actionTitles (exact same count as input), ifThenRule }.
${langBlock}`;

  const userPrompt = JSON.stringify({
    pillar: params.plan.pillar,
    stage: params.week.stage,
    weekNumber: params.week.weekNumber,
    dateRange: params.week.dateRangeLabel,
    windowLabel: params.week.windowLabel,
    adaptationMode: params.week.adaptationMode,
    userFocus: redactedCtx.primaryFocus,
    unsettledNote: redactedCtx.unsettledNote,
    constraints: redactedCtx.constraints.slice(0, 2),
    goalsInOwnWords: redactedCtx.goalsInOwnWords.slice(0, 2),
    wellnessSummary: redactedCtx.wellnessSummary,
    draft: {
      headline: params.plan.headline,
      goal: params.week.goal,
      actionTitles: params.week.actions.map((a) => a.title),
      ifThenRule: params.week.ifThenRule,
    },
  });

  let parsed: Record<string, unknown> | null = null;
  let modelUsed = 'deterministic';

  const res = await runGeminiAstroJson({
    systemPrompt,
    userPrompt,
    maxOutputTokens: isFirstPlanOpeningWeek ? 320 : 280,
    geminiSchema: WEEK_WORDING_SCHEMA,
    preferFastOnly: !isFirstPlanOpeningWeek,
    geminiCaller: params.geminiCaller,
    geminiFastCaller: params.geminiFastCaller,
  });

  for (const f of res.failures) {
    await recordAiUsage({
      provider: 'gemini',
      model: f.model,
      feature: 'disha_plan_wording',
      inputTokens: 0,
      outputTokens: 0,
      uid: params.plan.uid,
      isError: true,
      errorMessage: f.errorMessage,
      errorStatus: f.status,
      alertLine: f.alertLine,
      unavailable: f.unavailable,
      now,
    });
  }

  if (res.parsed && res.provider === 'gemini' && typeof res.parsed === 'object') {
    parsed = res.parsed as Record<string, unknown>;
    modelUsed =
      res.model || (isFirstPlanOpeningWeek ? getGeminiModel() : getGeminiFastModel());
    await recordAiUsage({
      provider: 'gemini',
      model: modelUsed,
      feature: 'disha_plan_wording',
      inputTokens: res.inputTokens,
      outputTokens: res.outputTokens,
      uid: params.plan.uid,
      attemptedClaude: false,
      now,
    });
  }

  let updatedPlan = params.plan;
  let updatedWeek: DishaPlanWeekRecord = {
    ...params.week,
    wordingModel: modelUsed,
    wordingWeekKey: weekKey,
    wordingGeneratedAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  if (parsed) {
    const candGoal = typeof parsed.goal === 'string' ? parsed.goal.trim().slice(0, 180) : '';
    const candIfThen =
      typeof parsed.ifThenRule === 'string' ? parsed.ifThenRule.trim().slice(0, 220) : '';
    const candHeadline =
      typeof parsed.headline === 'string' ? parsed.headline.trim().slice(0, 140) : '';
    const candActions = Array.isArray(parsed.actionTitles)
      ? parsed.actionTitles
          .filter((a): a is string => typeof a === 'string' && a.trim().length >= 10)
          .map((a) => a.trim().slice(0, 180))
      : [];

    if (candGoal.length >= 12 && findBannedGenericPhrases(candGoal).length === 0) {
      updatedWeek = {...updatedWeek, goal: candGoal};
    }
    if (candIfThen.length >= 16 && findBannedGenericPhrases(candIfThen).length === 0) {
      updatedWeek = {...updatedWeek, ifThenRule: candIfThen};
    }
    if (candActions.length === updatedWeek.actions.length) {
      const cleanActions = updatedWeek.actions.map((act, idx) => {
        const nextTitle = candActions[idx];
        if (nextTitle && findBannedGenericPhrases(nextTitle).length === 0) {
          return {...act, title: nextTitle};
        }
        return act;
      });
      updatedWeek = {...updatedWeek, actions: cleanActions};
    }
    if (
      candHeadline.length >= 10 &&
      params.week.weekNumber === 1 &&
      findBannedGenericPhrases(candHeadline).length === 0
    ) {
      updatedPlan = {
        ...params.plan,
        headline: candHeadline,
        writerModel: modelUsed,
        updatedAt: now.toISOString(),
      };
      await persistPlan(updatedPlan);
    } else if (params.plan.writerModel === 'deterministic' && modelUsed !== 'deterministic') {
      updatedPlan = {
        ...params.plan,
        writerModel: modelUsed,
        updatedAt: now.toISOString(),
      };
      await persistPlan(updatedPlan);
    }
  }

  await persistPlanWeek(updatedWeek);
  return {
    plan: updatedPlan,
    week: updatedWeek,
    cached: false,
    writerModel: modelUsed,
  };
}

// =========================================================================
// Public Plan Operations: Get/Create, Focus Switch Archive, Secondary Mini-Plan
// =========================================================================

export async function getOrCreateActiveDishaPlan(params: {
  uid: string;
  personalContext: PersonalContextRecord;
  chart?: ChartResult | null;
  bundle?: ContentBundle;
  language?: LanguageCode;
  now?: Date;
  skipWordingPolish?: boolean;
  claudeCaller?: JsonModelCaller;
  geminiCaller?: JsonModelCaller;
}): Promise<{
  plan: DishaPlanRecord;
  weeks: DishaPlanWeekRecord[];
  currentWeekNumber: number;
  created: boolean;
}> {
  const now = params.now ?? new Date();
  const existingPlans = await listUserPlans(params.uid);
  const activePrimary = existingPlans.find(
    (p) => p.kind === 'primary_90d' && p.status === 'active'
  );

  // If active plan exists and matches current primary focus, return it (and ensure current week wording is cached)
  if (activePrimary && activePrimary.pillar === params.personalContext.primaryFocus) {
    const weeks = await listPlanWeeksForPlan(activePrimary.id);
    const currentWeekNumber = computeCurrentWeekNumber(activePrimary, now);
    const curWeek = weeks.find((w) => w.weekNumber === currentWeekNumber);
    let finalPlan = activePrimary;
    let finalWeeks = weeks;

    if (curWeek && !params.skipWordingPolish) {
      const polished = await polishCurrentWeekWordingCached({
        plan: activePrimary,
        week: curWeek,
        personalContext: params.personalContext,
        now,
        claudeCaller: params.claudeCaller,
        geminiCaller: params.geminiCaller,
      });
      finalPlan = polished.plan;
      finalWeeks = weeks.map((w) => (w.id === polished.week.id ? polished.week : w));
    }
    return {plan: finalPlan, weeks: finalWeeks, currentWeekNumber, created: false};
  }

  // If user's primary focus changed since the last active plan, archive old active primary plans
  if (activePrimary && activePrimary.pillar !== params.personalContext.primaryFocus) {
    await archiveActivePrimaryPlans(
      params.uid,
      `Switched primary focus to ${params.personalContext.primaryFocus}`,
      now
    );
  }

  const [chart, bundleRes] = await Promise.all([
    params.chart !== undefined ? Promise.resolve(params.chart) : getAnyCachedUserChart(params.uid),
    params.bundle ? Promise.resolve({bundle: params.bundle}) : getContentBundle(false),
  ]);

  const isFirstPlan = existingPlans.filter((p) => p.kind === 'primary_90d').length === 0;
  const built = buildDeterministicPlanSkeleton({
    uid: params.uid,
    pillar: params.personalContext.primaryFocus,
    kind: 'primary_90d',
    chart,
    personalContext: params.personalContext,
    bundle: bundleRes.bundle,
    language: params.language ?? params.personalContext.preferredLanguage,
    isFirstPlan,
    now,
  });

  await persistPlan(built.plan);
  await Promise.all(built.weeks.map((w) => persistPlanWeek(w)));

  let finalPlan = built.plan;
  let finalWeeks = built.weeks;

  if (!params.skipWordingPolish && built.weeks[0]) {
    const polished = await polishCurrentWeekWordingCached({
      plan: built.plan,
      week: built.weeks[0],
      personalContext: params.personalContext,
      now,
      claudeCaller: params.claudeCaller,
      geminiCaller: params.geminiCaller,
    });
    finalPlan = polished.plan;
    finalWeeks = built.weeks.map((w) => (w.id === polished.week.id ? polished.week : w));
  }

  return {
    plan: finalPlan,
    weeks: finalWeeks,
    currentWeekNumber: 1,
    created: true,
  };
}

export async function archiveActivePrimaryPlans(
  uid: string,
  reason: string,
  now: Date = new Date()
): Promise<DishaPlanRecord[]> {
  const existing = await listUserPlans(uid);
  const toArchive = existing.filter((p) => p.kind === 'primary_90d' && p.status === 'active');
  const archived: DishaPlanRecord[] = [];
  for (const plan of toArchive) {
    const updated: DishaPlanRecord = {
      ...plan,
      status: 'archived',
      archivedAt: now.toISOString(),
      archiveReason: reason.trim().slice(0, 180) || 'Focus switched',
      updatedAt: now.toISOString(),
    };
    await persistPlan(updated);
    archived.push(updated);
  }
  return archived;
}

export async function archiveAndGeneratePlanOnFocusSwitch(params: {
  uid: string;
  newPillar: PillarKey;
  reason?: string;
  personalContext: PersonalContextRecord;
  chart?: ChartResult | null;
  bundle?: ContentBundle;
  language?: LanguageCode;
  now?: Date;
  skipWordingPolish?: boolean;
  claudeCaller?: JsonModelCaller;
  geminiCaller?: JsonModelCaller;
}): Promise<{
  archivedPlans: DishaPlanRecord[];
  newPlan: DishaPlanRecord;
  newWeeks: DishaPlanWeekRecord[];
}> {
  const now = params.now ?? new Date();
  const archivedPlans = await archiveActivePrimaryPlans(
    params.uid,
    params.reason || `Switched primary focus to ${params.newPillar}`,
    now
  );

  const ctxForNewFocus: PersonalContextRecord = {
    ...params.personalContext,
    primaryFocus: params.newPillar,
  };
  const created = await getOrCreateActiveDishaPlan({
    uid: params.uid,
    personalContext: ctxForNewFocus,
    chart: params.chart,
    bundle: params.bundle,
    language: params.language,
    now,
    skipWordingPolish: params.skipWordingPolish,
    claudeCaller: params.claudeCaller,
    geminiCaller: params.geminiCaller,
  });

  return {
    archivedPlans,
    newPlan: created.plan,
    newWeeks: created.weeks,
  };
}

/**
 * Secondary focus gets a lighter 4-week mini-plan unlocked after Sthir level (60+ Disha points).
 */
export async function getOrCreateSecondaryMiniPlan(params: {
  uid: string;
  secondaryPillar: PillarKey;
  secondaryUnlocked: boolean;
  personalContext: PersonalContextRecord;
  chart?: ChartResult | null;
  bundle?: ContentBundle;
  language?: LanguageCode;
  now?: Date;
}): Promise<{plan: DishaPlanRecord; weeks: DishaPlanWeekRecord[]; created: boolean}> {
  if (!params.secondaryUnlocked) {
    throw new Error('Secondary 4-week mini-plan unlocks at Sthir level (60+ Disha points).');
  }
  if (params.secondaryPillar === params.personalContext.primaryFocus) {
    throw new Error('Secondary focus must be different from your primary focus.');
  }

  const now = params.now ?? new Date();
  const existingPlans = await listUserPlans(params.uid);
  const existingActive = existingPlans.find(
    (p) =>
      p.kind === 'secondary_4w' &&
      p.status === 'active' &&
      p.pillar === params.secondaryPillar
  );
  if (existingActive) {
    const weeks = await listPlanWeeksForPlan(existingActive.id);
    return {plan: existingActive, weeks, created: false};
  }

  // Archive any previous active secondary mini-plan
  for (const prev of existingPlans.filter(
    (p) => p.kind === 'secondary_4w' && p.status === 'active'
  )) {
    await persistPlan({
      ...prev,
      status: 'archived',
      archivedAt: now.toISOString(),
      archiveReason: `Switched secondary focus to ${params.secondaryPillar}`,
      updatedAt: now.toISOString(),
    });
  }

  const [chart, bundleRes] = await Promise.all([
    params.chart !== undefined ? Promise.resolve(params.chart) : getAnyCachedUserChart(params.uid),
    params.bundle ? Promise.resolve({bundle: params.bundle}) : getContentBundle(false),
  ]);

  const built = buildDeterministicPlanSkeleton({
    uid: params.uid,
    pillar: params.secondaryPillar,
    kind: 'secondary_4w',
    chart,
    personalContext: params.personalContext,
    bundle: bundleRes.bundle,
    language: params.language ?? params.personalContext.preferredLanguage,
    isFirstPlan: false,
    now,
  });

  await persistPlan(built.plan);
  await Promise.all(built.weeks.map((w) => persistPlanWeek(w)));
  return {plan: built.plan, weeks: built.weeks, created: true};
}

export function getDueTrackRecordItemsFromWeeks(
  plan: DishaPlanRecord,
  weeks: DishaPlanWeekRecord[],
  now: Date = new Date()
): DueTrackRecordPrompt[] {
  const todayIst = getIstDateString(now);
  const currentWeekNum = computeCurrentWeekNumber(plan, now);
  return weeks
    .filter(
      (w) =>
        w.trackItem.outcome === null &&
        (w.trackItem.verifyAfterIst <= todayIst || w.weekNumber <= currentWeekNum)
    )
    .slice(0, 3)
    .map((w) => ({
      planId: plan.id,
      weekId: w.id,
      weekNumber: w.weekNumber,
      pillar: w.pillar,
      item: w.trackItem,
    }));
}

export async function getUserDishaPlanBundle(params: {
  uid: string;
  personalContext: PersonalContextRecord;
  secondaryUnlocked: boolean;
  chart?: ChartResult | null;
  bundle?: ContentBundle;
  language?: LanguageCode;
  now?: Date;
  skipWordingPolish?: boolean;
}): Promise<DishaPlanBundleResponse> {
  const now = params.now ?? new Date();
  const activeRes = await getOrCreateActiveDishaPlan({
    uid: params.uid,
    personalContext: params.personalContext,
    chart: params.chart,
    bundle: params.bundle,
    language: params.language,
    now,
    skipWordingPolish: params.skipWordingPolish,
  });

  let secondaryPlan: DishaPlanRecord | null = null;
  let secondaryWeeks: DishaPlanWeekRecord[] = [];
  if (
    params.secondaryUnlocked &&
    params.personalContext.secondaryFocus &&
    params.personalContext.secondaryFocus !== params.personalContext.primaryFocus
  ) {
    const sec = await getOrCreateSecondaryMiniPlan({
      uid: params.uid,
      secondaryPillar: params.personalContext.secondaryFocus,
      secondaryUnlocked: true,
      personalContext: params.personalContext,
      chart: params.chart,
      bundle: params.bundle,
      language: params.language,
      now,
    });
    secondaryPlan = sec.plan;
    secondaryWeeks = sec.weeks;
  }

  const allPlans = await listUserPlans(params.uid);
  const archivedOnly = allPlans.filter((p) => p.status === 'archived').slice(0, 6);
  const archivedPlans = await Promise.all(
    archivedOnly.map(async (plan) => ({
      plan,
      weeks: await listPlanWeeksForPlan(plan.id),
    }))
  );

  const dueTrackItems = getDueTrackRecordItemsFromWeeks(activeRes.plan, activeRes.weeks, now);

  return {
    activePlan: activeRes.plan,
    activeWeeks: activeRes.weeks,
    currentWeekNumber: activeRes.currentWeekNumber,
    secondaryPlan,
    secondaryWeeks,
    secondaryUnlocked: params.secondaryUnlocked,
    archivedPlans,
    dueTrackItems,
  };
}

// =========================================================================
// Toggle Week Action & Resolve Track Record Item
// =========================================================================

export async function togglePlanWeekAction(params: {
  uid: string;
  weekId: string;
  actionId: string;
  completed?: boolean;
  now?: Date;
}): Promise<{week: DishaPlanWeekRecord; pointsAwarded: number}> {
  const now = params.now ?? new Date();
  const userWeeks = await listUserPlanWeeks(params.uid);
  const targetWeek = userWeeks.find((w) => w.id === params.weekId);
  if (!targetWeek) {
    throw new Error('Plan week not found.');
  }
  const targetAction = targetWeek.actions.find((a) => a.id === params.actionId);
  if (!targetAction) {
    throw new Error('Plan action not found.');
  }

  const nextCompleted =
    typeof params.completed === 'boolean' ? params.completed : !targetAction.completed;

  const updatedWeek: DishaPlanWeekRecord = {
    ...targetWeek,
    actions: targetWeek.actions.map((a) =>
      a.id === params.actionId
        ? {
            ...a,
            completed: nextCompleted,
            completedAt: nextCompleted ? now.toISOString() : null,
          }
        : a
    ),
    updatedAt: now.toISOString(),
  };

  await persistPlanWeek(updatedWeek);

  let pointsAwarded = 0;
  if (nextCompleted) {
    const ev = await recordDishaEvent({
      uid: params.uid,
      type: 'window_action_done',
      pillar: targetWeek.pillar,
      windowId: params.actionId,
      label: targetAction.title.slice(0, 120),
      now,
    });
    if (!ev.deduplicated) {
      pointsAwarded = ev.event.points;
    }
  }

  return {week: updatedWeek, pointsAwarded};
}

export async function resolvePlanTrackRecordItem(params: {
  uid: string;
  windowId: string;
  outcome: TrackRecordOutcome;
  note?: string;
  now?: Date;
}): Promise<{
  updatedWeek: DishaPlanWeekRecord | null;
  pointsAwarded: number;
}> {
  const now = params.now ?? new Date();
  const userWeeks = await listUserPlanWeeks(params.uid);
  const matchedWeek = userWeeks.find((w) => w.trackItem.windowId === params.windowId) ?? null;

  if (matchedWeek) {
    const alreadyResolved = matchedWeek.trackItem.outcome !== null;
    const updatedWeek: DishaPlanWeekRecord = {
      ...matchedWeek,
      trackItem: {
        ...matchedWeek.trackItem,
        outcome: params.outcome,
        resolvedAt: now.toISOString(),
      },
      updatedAt: now.toISOString(),
    };
    await persistPlanWeek(updatedWeek);

    await recordTimingTrackRecord({
      uid: params.uid,
      windowId: matchedWeek.trackItem.windowId,
      pillar: matchedWeek.pillar,
      windowTitle: matchedWeek.goal.slice(0, 120),
      windowDateRange: matchedWeek.trackItem.windowDateRange,
      confidence: matchedWeek.trackItem.confidence,
      outcome: params.outcome,
      note: params.note,
      now,
    });

    return {
      updatedWeek,
      pointsAwarded: alreadyResolved ? 0 : 10,
    };
  }

  return {updatedWeek: null, pointsAwarded: 0};
}

// =========================================================================
// Adaptation Engine — Lighten or Stretch Next Week after Weekly Check-in
// =========================================================================

export async function adaptNextPlanWeekAfterCheckIn(params: {
  uid: string;
  energy: number;
  focusAreaRating: number;
  previousFocusRating: number | null;
  now?: Date;
}): Promise<{
  mode: 'none' | 'lightened' | 'stretched';
  summary: string | null;
  adaptedWeek: DishaPlanWeekRecord | null;
  plan: DishaPlanRecord | null;
}> {
  const now = params.now ?? new Date();
  const plans = await listUserPlans(params.uid);
  const activePlan = plans.find((p) => p.kind === 'primary_90d' && p.status === 'active');
  if (!activePlan) {
    return {mode: 'none', summary: null, adaptedWeek: null, plan: null};
  }

  const weeks = await listPlanWeeksForPlan(activePlan.id);
  const currentWeekNum = computeCurrentWeekNumber(activePlan, now);
  const currentWeek = weeks.find((w) => w.weekNumber === currentWeekNum) ?? weeks[0] ?? null;
  const nextWeek = weeks.find((w) => w.weekNumber === currentWeekNum + 1) ?? null;

  if (!nextWeek) {
    return {mode: 'none', summary: null, adaptedWeek: null, plan: activePlan};
  }

  const ratingDrop =
    params.previousFocusRating !== null ? params.previousFocusRating - params.focusAreaRating : 0;
  const ratingUp =
    params.previousFocusRating !== null
      ? params.focusAreaRating > params.previousFocusRating
      : params.focusAreaRating >= 4;

  const currentActionsAllDone = Boolean(
    currentWeek &&
      currentWeek.actions.length > 0 &&
      currentWeek.actions.every((a) => a.completed)
  );

  // Rule 1: Rating drops by 2+ OR energy <= 2 -> LIGHTEN next week
  if (ratingDrop >= 2 || params.energy <= 2) {
    const lighterActions = nextWeek.actions
      .filter((a) => !a.isStretch)
      .slice(0, 1);
    const reasonText =
      params.energy <= 2
        ? `Lightened Week ${nextWeek.weekNumber} to 1 focused step because your energy was ${params.energy}/5 this week.`
        : `Lightened Week ${nextWeek.weekNumber} to 1 grounded step after your focus rating dipped by ${ratingDrop} points.`;

    const adapted: DishaPlanWeekRecord = {
      ...nextWeek,
      actions: lighterActions.length > 0 ? lighterActions : nextWeek.actions.slice(0, 1),
      adaptationMode: 'lightened',
      adaptationNote: reasonText,
      updatedAt: now.toISOString(),
    };
    await persistPlanWeek(adapted);
    return {
      mode: 'lightened',
      summary: reasonText,
      adaptedWeek: adapted,
      plan: activePlan,
    };
  }

  // Rule 2: Previous week's actions done AND rating went up -> ADD A STRETCH ACTION (up to 3)
  if (currentActionsAllDone && ratingUp) {
    const alreadyHasStretch = nextWeek.actions.some((a) => a.isStretch);
    if (!alreadyHasStretch && nextWeek.actions.length < 3) {
      const stagePool = STAGE_ACTIONS_LIBRARY[nextWeek.pillar][nextWeek.stage];
      const idx = Math.max(0, (nextWeek.weekNumber - 1) % stagePool.length);
      const stretchTitle = stagePool[idx].stretchAction;
      const wStart = DateTime.fromISO(nextWeek.startDateIst, {zone: 'Asia/Kolkata'});
      const stretchDt = wStart.isValid ? wStart.plus({days: 5}) : DateTime.now().setZone('Asia/Kolkata');
      const stretchAction: DishaPlanWeekAction = {
        id: `${nextWeek.id}_a_stretch`,
        title: stretchTitle,
        windowDate: `${stretchDt.day} ${stretchDt.toFormat('MMM')}, ${PILLAR_TIME_OF_DAY[nextWeek.pillar]}`,
        dueDateIst: stretchDt.toISODate() ?? nextWeek.endDateIst,
        completed: false,
        completedAt: null,
        isStretch: true,
        points: 15,
      };
      const summary = `Added a stretch action to Week ${nextWeek.weekNumber} — your Week ${currentWeekNum} steps were completed and your rating moved up.`;
      const adapted: DishaPlanWeekRecord = {
        ...nextWeek,
        actions: [...nextWeek.actions, stretchAction],
        adaptationMode: 'stretched',
        adaptationNote: summary,
        updatedAt: now.toISOString(),
      };
      await persistPlanWeek(adapted);
      return {
        mode: 'stretched',
        summary,
        adaptedWeek: adapted,
        plan: activePlan,
      };
    }
  }

  return {mode: 'none', summary: null, adaptedWeek: nextWeek, plan: activePlan};
}

// =========================================================================
// DPDP Delete & Test Reset
// =========================================================================

export async function deleteUserPlanData(uid: string): Promise<string[]> {
  for (const [id, p] of plansMemory.entries()) {
    if (p.uid === uid) plansMemory.delete(id);
  }
  for (const [id, w] of planWeeksMemory.entries()) {
    if (w.uid === uid) planWeeksMemory.delete(id);
  }
  for (const [id, r] of recapsMemory.entries()) {
    if (r.uid === uid) recapsMemory.delete(id);
  }

  try {
    const db = getAdminDb();
    const [pSnap, wSnap, rSnap] = await Promise.all([
      db.collection('plans').where('uid', '==', uid).get(),
      db.collection('planWeeks').where('uid', '==', uid).get(),
      db.collection('recaps').where('uid', '==', uid).get(),
    ]);
    for (const d of pSnap.docs) await d.ref.delete();
    for (const d of wSnap.docs) await d.ref.delete();
    for (const d of rSnap.docs) await d.ref.delete();
  } catch {
    // Best-effort cleanup
  }
  return ['plans', 'planWeeks', 'recaps'];
}

export function resetPlansMemoryForTest(): void {
  plansMemory.clear();
  planWeeksMemory.clear();
  recapsMemory.clear();
}
