import type {AskBankTopic} from '../types/content.ts';
import type {LanguageCode, SituationKey} from '../types/divtara.ts';
import type {ReportFeedbackRating} from '../types/pack.ts';

export interface LanguageCatalogEntry {
  code: string;
  label: string;
  nativeLabel: string;
  description: string;
  enabled: boolean;
}

/**
 * Extensible language registry:
 * - en, hinglish, hi are active now.
 * - kn, ta, te, mr, bn are pre-registered so adding localized rows in the content store
 *   and enabling their dictionary entry activates them cleanly without schema changes.
 */
export const LANGUAGE_REGISTRY: readonly LanguageCatalogEntry[] = [
  {
    code: 'en',
    label: 'English',
    nativeLabel: 'English',
    description: 'Clear, direct everyday English',
    enabled: true,
  },
  {
    code: 'hinglish',
    label: 'Hinglish',
    nativeLabel: 'Hinglish (Roman Hindi)',
    description: 'Natural everyday Hindi + English mix',
    enabled: true,
  },
  {
    code: 'hi',
    label: 'Hindi',
    nativeLabel: 'हिन्दी',
    description: 'सरल, स्पष्ट रोज़मर्रा की हिन्दी',
    enabled: true,
  },
  {
    code: 'kn',
    label: 'Kannada',
    nativeLabel: 'ಕನ್ನಡ',
    description: 'Coming soon via content store',
    enabled: false,
  },
  {
    code: 'ta',
    label: 'Tamil',
    nativeLabel: 'தமிழ்',
    description: 'Coming soon via content store',
    enabled: false,
  },
  {
    code: 'te',
    label: 'Telugu',
    nativeLabel: 'తెలుగు',
    description: 'Coming soon via content store',
    enabled: false,
  },
  {
    code: 'mr',
    label: 'Marathi',
    nativeLabel: 'मराठी',
    description: 'Coming soon via content store',
    enabled: false,
  },
  {
    code: 'bn',
    label: 'Bengali',
    nativeLabel: 'বাংলা',
    description: 'Coming soon via content store',
    enabled: false,
  },
] as const;

export const ACTIVE_LANGUAGES: readonly LanguageCode[] = ['en', 'hinglish', 'hi'] as const;

export function normalizeLanguageCode(raw: unknown): LanguageCode {
  if (raw === 'hinglish' || raw === 'hi' || raw === 'en') {
    return raw;
  }
  return 'en';
}

export interface UiStrings {
  // Language picker (onboarding + profile)
  langStepEyebrow: string;
  langScreenTitle: string;
  langScreenSub: string;
  langContinue: string;
  langProfileTitle: string;
  langProfileSub: string;
  langSavedToast: string;
  langMoreSoon: string;

  // Navigation tabs
  tabHome: string;
  tabAsk: string;
  tabPlan: string;
  tabGuide: string;
  tabMore: string;

  // 6-part Guide Voice headings (Plan + Ask)
  sec1LifeNow: string;
  sec2TimingSupports: string;
  sec3RealOptions: string;
  sec4ThisWeek: string;
  sec5WhatToWatch: string;
  sec6WhenToTalk: string;

  // Option labels
  optUpside: string;
  optTradeOff: string;
  optWhoItSuits: string;

  // Author header
  guideRole: string;
  writtenForYouOn: string;
  basedOnLine: string;

  // Chart in brief
  chartBriefTitle: string;
  chartBriefSub: string;
  chartRisingLabel: string;
  chartMoonLabel: string;
  chartBirthStarLabel: string;
  chartSunLabel: string;
  chartWherePlanetsSit: string;
  chartPeriodsTitle: string;
  chartCurrentMainPrefix: string;
  chartCurrentSubPrefix: string;
  chartNextSubPrefix: string;
  chartUntilWord: string;
  chartMoonLineTemplate: string; // "Your Moon sign is {sign}" / "Aapka Moon sign {sign} hai"

  // Reality testing ratings
  ratingPrompt: string;
  ratingAccurate: string;
  ratingPartly: string;
  ratingNotReally: string;
  ratingSaved: string;
  ratingCommentPlaceholder: string;
  ratingSend: string;

  // Ask tab
  askTitlePrefix: string;
  askSubtitleSingle: string;
  askSubtitleMulti: string;
  askResetsMidnight: string;
  askFreeOneLeft: string;
  askFreeUsed: string;
  askTestingQuotaTemplate: string;
  askMultiQuotaTemplate: string;
  askPlaceholderTemplate: string;
  askCacheHint: string;
  askMoreQuestionsBtn: string;
  askMoreQuestionsTitle: string;
  askMoreQuestionsSub: string;
  askClose: string;
  askThinking: string;
  askGentleRedirect: string;
  askFreeKept: string;
  askSavedToday: string;
  askRecentTitle: string;
  askQuotaUpsellTitle: string;
  askBookGuideBtn: string;

  // Plan / Disha tab
  planTitle: string;
  planCheckInHeading: string;
  productLine: string;
  disha90DayTitle: string;
  dishaChartLabel: string;
  whyThisTiming: string;
  helpfulForPhase: string;
  trackRecordTitle: string;
  trackHappened: string;
  trackPartly: string;
  trackDidnt: string;

  // Daily note
  dailyNoteTitle: string;
  dailyActionLabel: string;
  dailyReflectionLabel: string;
  dailyMoodPrompt: string;

  // Home & Ask UI completeness (en / hinglish / hi)
  howItWorks: string;
  howDivyantarWorks: string;
  gotIt: string;
  coachStep1: string;
  coachStep2: string;
  coachStep3: string;
  todayForYour: string;
  oneCalmStep: string;
  hideTimingNote: string;
  whyThisTimingQ: string;
  hideFitsNote: string;
  whyThisFitsYouQ: string;
  seeNext90Days: string;
  timingForMoment: string;
  whatsHappeningToday: string;
  suggestedFor: string;
  askAnything: string;
  askingAbout: string;
  moreIdeas: string;
  closeIdeas: string;
  showMore: string;
  oneClearStep: string;
  newAnswer: string;
  divyantarThinking: string;
  helpfulPrompt: string;
  askComposerPlaceholder: string;
  askEmptyTitle: string;
  askEmptySub: string;
  welcomeBackFocus: string;
  forYourCurrentChapter: string;
  todayCardTitle: string;
  todayDo: string;
  todayAvoid: string;
  todayBestHour: string;
  todayColour: string;
  todayWhy: string;
  whyThisIsYouLabel: string;

  // QA 6 Dec completeness: Ask latency & quota, Home merged card & evening check-in, Today Note, Profile/Appearance, Disha, Survey
  askLeftTodayTemplate: string;
  askStageChart: string;
  askStageTiming: string;
  askStageStep: string;
  askTakingLonger: string;
  askTimeoutError: string;
  askRetryBtn: string;
  homeMoreMoments: string;
  homeFewerMoments: string;
  homeWelcomeMergedSub: string;
  homeOpenTodayNote: string;
  homeWhyTimingAria: string;
  homeEveningTitle: string;
  homeEveningSub: string;
  homeEveningLighter: string;
  homeEveningSteady: string;
  homeEveningHeavy: string;
  homeEveningNotePlaceholder: string;
  homeEveningSaveBtn: string;
  homeEveningSaved: string;
  dailyNoteLoading: string;
  dailyNoteReadMore: string;
  dailyNoteShowLess: string;
  dailyNoteQuickCheckIn: string;
  dailyNoteDoneBtn: string;
  dailyNoteShareBtn: string;
  dailyNoteGoodHour: string;
  dailyNoteBackHome: string;
  appearanceTitle: string;
  appearanceSub: string;
  themeDaylight: string;
  themeDusk: string;
  profileTitle: string;
  profileEditBtn: string;
  profileMyFocus: string;
  profileWhatKnows: string;
  profileMyChart: string;
  profileHowMade: string;
  profilePrivacyTitle: string;
  profileExportBtn: string;
  profileSignOutBtn: string;
  profileDeleteBtn: string;
  disha90DayName: string;
  dishaSampleLockedBadge: string;
  dishaSampleLockedHint: string;
  dishaUnlockFullBtn: string;
  surveyTitle: string;
  surveyNpsPrompt: string;
  surveyNotLikely: string;
  surveyVeryLikely: string;
  surveyCommentPlaceholder: string;
  surveyLaterBtn: string;
  surveySendBtn: string;
  surveySendingBtn: string;
  momentImportantMeeting: string;
  momentPromotionTalk: string;
  momentInterview: string;
  momentInvestmentDecision: string;
  momentFamilyConversation: string;
  momentTravel: string;
  momentDoctorVisit: string;
  momentSomethingElse: string;

  // Centralized v3 launch strings (strict EN / HI / Hinglish separation)
  statusSupportive: string;
  statusPrepare: string;
  statusCareful: string;
  yearlyRoadTitle: string;
  decisionCalendarHeading: string;
  map90DayHeading: string;
  addPartnerUnlockCouple: string;
  questionsLeftLabel: string;
  languageSettingLabel: string;

  // Ask v3 answer section headers & sub-labels (strict EN / HI / Hinglish)
  askV3ShortAnswer: string;
  askV3RealQuestions: string;
  askV3RoadAhead: string;
  askV3WhatToDo: string;
  askV3WatchOut: string;
  askV3WhatChartSays: string;
  askV3WatchOutFactor: string;
  askV3WhyItMatters: string;
  askV3PracticalSteps: string;
  askV3Milestones: string;
  askV3HowSure: string;
  askV3WhatsApproximate: string;
  askV3WhatAstrologyCannotDecide: string;
  askV3OverallReading: string;
  askV3HelpBeMorePrecise: string;
  askV3ActiveSubPeriod: string;
  askV3MainPeriod: string;
  askV3NextMahadasha: string;
  askV3AfterThat: string;
}

export const UI_STRINGS: Record<LanguageCode, UiStrings> = {
  en: {
    langStepEyebrow: 'Choose your language',
    langScreenTitle: 'Which language feels most natural to you?',
    langScreenSub:
      'Your summary, plan, daily notes, and Ask answers will be written in this language. You can switch anytime in My profile.',
    langContinue: 'Continue',
    langProfileTitle: 'Language',
    langProfileSub: 'Guidance, daily notes, Ask answers, and headings follow this language.',
    langSavedToast: 'Language updated.',
    langMoreSoon: 'Kannada, Tamil, Telugu, Marathi & Bengali coming soon.',

    tabHome: 'Home',
    tabAsk: 'Ask',
    tabPlan: 'Disha',
    tabGuide: 'Guide',
    tabMore: 'You',

    sec1LifeNow: '1 · What we see in your life now',
    sec2TimingSupports: '2 · What the timing supports',
    sec3RealOptions: '3 · Your real options',
    sec4ThisWeek: '4 · This week',
    sec5WhatToWatch: '5 · What to watch',
    sec6WhenToTalk: '6 · When to talk to a guide',

    optUpside: 'Upside',
    optTradeOff: 'Trade-off',
    optWhoItSuits: 'Who this suits',

    guideRole: 'Divyantar Guide',
    writtenForYouOn: 'Written for you on',
    basedOnLine:
      "Based on your current life period and this month's planet movement",

    chartBriefTitle: 'Your chart in brief',
    chartBriefSub: 'Direct facts from your birth chart — plain words, zero guesswork.',
    chartRisingLabel: 'Rising sign',
    chartMoonLabel: 'Moon sign',
    chartBirthStarLabel: 'Birth star',
    chartSunLabel: 'Sun sign',
    chartWherePlanetsSit: 'Where each planet sits',
    chartPeriodsTitle: 'Current timing periods',
    chartCurrentMainPrefix: 'Current life period',
    chartCurrentSubPrefix: 'Current sub-period',
    chartNextSubPrefix: 'Next sub-period',
    chartUntilWord: 'until',
    chartMoonLineTemplate: 'Your Moon sign is {sign}',

    ratingPrompt: 'Does this match your real life?',
    ratingAccurate: 'Accurate',
    ratingPartly: 'Partly',
    ratingNotReally: 'Not really',
    ratingSaved: 'Saved — thank you',
    ratingCommentPlaceholder: 'Optional 1-line note on what matched or missed',
    ratingSend: 'Save note',

    askTitlePrefix: 'Ask',
    askSubtitleSingle: 'One grounded question a day. Clear, calm, and practical.',
    askSubtitleMulti: 'Up to {limit} grounded questions a day. Clear, calm, and practical.',
    askResetsMidnight: 'Choose a pack to keep asking',
    askFreeOneLeft: '1 free question',
    askFreeUsed: 'Your free question is used — choose a pack',
    askTestingQuotaTemplate: '{remaining} of {limit} free questions left',
    askMultiQuotaTemplate: '{remaining} of {limit} questions left',
    askPlaceholderTemplate: 'Ask about {situation} (up to {max} chars)',
    askCacheHint: 'Asking the same question today shows your saved answer.',
    askMoreQuestionsBtn: 'More questions',
    askMoreQuestionsTitle: 'Browse questions by topic',
    askMoreQuestionsSub: 'Tap any question to ask right away.',
    askClose: 'Close',
    askThinking: 'Reading your chart, situation, and plan…',
    askGentleRedirect: 'Gentle redirect',
    askFreeKept: 'Free question kept',
    askSavedToday: 'Saved from earlier today',
    askRecentTitle: 'Your recent questions',
    askQuotaUpsellTitle: 'Your free question is used — choose a pack',
    askBookGuideBtn: 'Talk to a guide',

    planTitle: 'Your next 90 days',
    planCheckInHeading: 'Day 7 follow-up question',
    productLine: 'Apni Disha',
    disha90DayTitle: 'Your next 90 days',
    dishaChartLabel: 'Life areas',
    whyThisTiming: 'Why this timing',
    helpfulForPhase: 'Good for this window',
    trackRecordTitle: 'Track record',
    trackHappened: 'Happened',
    trackPartly: 'Partly',
    trackDidnt: "Didn't",

    dailyNoteTitle: 'Today’s note',
    dailyActionLabel: 'One small step for today',
    dailyReflectionLabel: 'One thought to sit with',
    dailyMoodPrompt: 'How does today feel?',

    howItWorks: 'How it works',
    howDivyantarWorks: 'How Divyantar works',
    gotIt: 'Got it',
    coachStep1: 'Pick your focus area.',
    coachStep2: "See today's timing for it.",
    coachStep3: "Ask anything or tell us what's happening today.",
    todayForYour: 'Today for your {area}',
    oneCalmStep: 'One calm step',
    hideTimingNote: 'Hide timing note ↑',
    whyThisTimingQ: 'Why this timing? ↓',
    hideFitsNote: 'Hide details ↑',
    whyThisFitsYouQ: 'Why this fits you ↓',
    seeNext90Days: 'See your next 90 days →',
    timingForMoment: 'Timing for a real moment',
    whatsHappeningToday: "What's happening today?",
    suggestedFor: 'Suggested for {area}',
    askAnything: 'Ask anything',
    askingAbout: 'Asking about',
    moreIdeas: 'More ideas',
    closeIdeas: 'Close ideas',
    showMore: 'Show more',
    oneClearStep: 'One clear step',
    newAnswer: 'New answer ↓',
    divyantarThinking: 'Divyantar is thinking…',
    helpfulPrompt: 'Helpful?',
    askComposerPlaceholder: 'Ask a real-life question…',
    askEmptyTitle: 'Ask about a real choice or timing question',
    askEmptySub:
      'Tap a question below or type your own at the bottom. You’ll get calm clarity, timing dates, and one clear practical step.',
    welcomeBackFocus: 'Welcome back — your focus is {area}',
    forYourCurrentChapter: 'For your current chapter',
    todayCardTitle: 'Today at a glance',
    todayDo: 'Do',
    todayAvoid: 'Avoid',
    todayBestHour: 'Best hour',
    todayColour: 'Colour',
    todayWhy: 'Why',
    whyThisIsYouLabel: 'Why this is you',

    askLeftTodayTemplate: '{remaining} of {limit} left today',
    askStageChart: 'Reading your chart…',
    askStageTiming: "Checking this week's timing…",
    askStageStep: 'Writing your step…',
    askTakingLonger: 'Taking longer than usual…',
    askTimeoutError: 'This took too long to finish. Your question is kept — tap Retry.',
    askRetryBtn: 'Retry',
    homeMoreMoments: 'More',
    homeFewerMoments: 'Less',
    homeWelcomeMergedSub: 'Pick a focus tab above, check today’s timing, or open your full morning note anytime.',
    homeOpenTodayNote: 'Read today’s note',
    homeWhyTimingAria: 'Why this timing',
    homeEveningTitle: '10-second evening check-in',
    homeEveningSub: 'How did today feel? Feeds quietly into tomorrow morning’s note.',
    homeEveningLighter: 'Lighter',
    homeEveningSteady: 'Steady',
    homeEveningHeavy: 'Heavy',
    homeEveningNotePlaceholder: 'Optional 1-line note (e.g. call went smoothly)',
    homeEveningSaveBtn: 'Save',
    homeEveningSaved: 'Saved for tomorrow’s note',
    dailyNoteLoading: 'Preparing today’s calm note…',
    dailyNoteReadMore: 'Read more',
    dailyNoteShowLess: 'Show less',
    dailyNoteQuickCheckIn: 'Quick check-in',
    dailyNoteDoneBtn: 'Done for today',
    dailyNoteShareBtn: 'Share note',
    dailyNoteGoodHour: 'Good hour today',
    dailyNoteBackHome: 'Back to Home',
    appearanceTitle: 'Appearance',
    appearanceSub: 'Choose how Divyantar looks on this device.',
    themeDaylight: 'Daylight',
    themeDusk: 'Dusk',
    profileTitle: 'Your profile',
    profileEditBtn: 'Edit details',
    profileMyFocus: 'My focus & life areas',
    profileWhatKnows: 'What Divyantar knows',
    profileMyChart: 'My birth chart',
    profileHowMade: 'How guidance is made',
    profilePrivacyTitle: 'Privacy & data',
    profileExportBtn: 'Export my data (JSON)',
    profileSignOutBtn: 'Sign out',
    profileDeleteBtn: 'Delete my account & data',
    disha90DayName: '90-day Disha',
    dishaSampleLockedBadge: 'Sample preview · Locked',
    dishaSampleLockedHint: 'Unlock Disha Plus to open all 12 weekly timing windows and action steps.',
    dishaUnlockFullBtn: 'Unlock full 90 days',
    surveyTitle: 'Quick 2-tap check-in',
    surveyNpsPrompt: 'How likely are you to recommend Divyantar to a friend?',
    surveyNotLikely: 'Not likely',
    surveyVeryLikely: 'Very likely',
    surveyCommentPlaceholder: 'Optional one-line note (what helped or felt off)',
    surveyLaterBtn: 'Later',
    surveySendBtn: 'Send',
    surveySendingBtn: 'Sending…',
    momentImportantMeeting: 'Important meeting',
    momentPromotionTalk: 'Promotion talk',
    momentInterview: 'Interview',
    momentInvestmentDecision: 'Money decision',
    momentFamilyConversation: 'Family talk',
    momentTravel: 'Travel',
    momentDoctorVisit: 'Doctor visit',
    momentSomethingElse: 'Something else',

    statusSupportive: 'Supportive',
    statusPrepare: 'Prepare',
    statusCareful: 'Careful',
    yearlyRoadTitle: 'Yearly Road & Decision Calendar',
    decisionCalendarHeading: 'Decision Calendar',
    map90DayHeading: '90-day timing map',
    addPartnerUnlockCouple: 'Add your partner to unlock Us two',
    questionsLeftLabel: 'questions left',
    languageSettingLabel: 'Language',

    askV3ShortAnswer: 'Short answer',
    askV3RealQuestions: 'Your real questions',
    askV3RoadAhead: 'The road ahead',
    askV3WhatToDo: 'What to do:',
    askV3WatchOut: 'Watch out:',
    askV3WhatChartSays: 'What your chart says',
    askV3WatchOutFactor: 'Watch-out factor',
    askV3WhyItMatters: 'Why it matters:',
    askV3PracticalSteps: 'Practical steps',
    askV3Milestones: 'Milestones to check',
    askV3HowSure: 'How sure is this',
    askV3WhatsApproximate: "What's approximate:",
    askV3WhatAstrologyCannotDecide: 'What astrology cannot decide:',
    askV3OverallReading: 'Overall reading',
    askV3HelpBeMorePrecise: 'Help me be more precise',
    askV3ActiveSubPeriod: 'Active sub-period:',
    askV3MainPeriod: 'Main period:',
    askV3NextMahadasha: 'Next Mahadasha:',
    askV3AfterThat: 'After that:',
  },
  hinglish: {
    langStepEyebrow: 'Apni language chunein',
    langScreenTitle: 'Aap kis language mein baat karna pasand karenge?',
    langScreenSub:
      'Aapka summary, Clarity Pack plan, daily note aur Ask ke jawab isi language mein milenge. Aap My profile se kabhi bhi change kar sakte hain.',
    langContinue: 'Aage badhein',
    langProfileTitle: 'Language (Bhasha)',
    langProfileSub: 'Aapka plan, daily note, Ask answers aur headings isi language mein aayenge.',
    langSavedToast: 'Language save ho gayi.',
    langMoreSoon: 'Kannada, Tamil, Telugu, Marathi aur Bengali jaldi aa rahi hain.',

    tabHome: 'Home',
    tabAsk: 'Poochhein',
    tabPlan: 'Disha',
    tabGuide: 'Guide',
    tabMore: 'Aap',

    sec1LifeNow: '1 · Abhi aapki life mein kya chal raha hai',
    sec2TimingSupports: '2 · Aapka timing kya support kar raha hai',
    sec3RealOptions: '3 · Aapke real options',
    sec4ThisWeek: '4 · Is hafte kya karein',
    sec5WhatToWatch: '5 · Kin baaton ka dhyaan rakhein',
    sec6WhenToTalk: '6 · Guide se kab baat karein',

    optUpside: 'Fayda (Upside)',
    optTradeOff: 'Trade-off (Kya manage karna hoga)',
    optWhoItSuits: 'Kiske liye sahi hai',

    guideRole: 'Divyantar Guide',
    writtenForYouOn: 'Aapke liye likha gaya',
    basedOnLine:
      'Based on aapka current life period aur is mahine ki planet movement',

    chartBriefTitle: 'Aapka chart short mein',
    chartBriefSub: 'Aapke birth chart ke seedhe facts — simple words mein, bina confusion.',
    chartRisingLabel: 'Rising sign',
    chartMoonLabel: 'Moon sign',
    chartBirthStarLabel: 'Birth star',
    chartSunLabel: 'Sun sign',
    chartWherePlanetsSit: 'Har planet kahan baitha hai',
    chartPeriodsTitle: 'Abhi ke main timing periods',
    chartCurrentMainPrefix: 'Current life period',
    chartCurrentSubPrefix: 'Current sub-period',
    chartNextSubPrefix: 'Agla sub-period',
    chartUntilWord: 'tak',
    chartMoonLineTemplate: 'Aapka Moon sign {sign} hai',

    ratingPrompt: 'Kya yeh aapki real life se match karta hai?',
    ratingAccurate: 'Bilkul sahi',
    ratingPartly: 'Thoda sahi',
    ratingNotReally: 'Match nahi hua',
    ratingSaved: 'Save ho gaya — shukriya',
    ratingCommentPlaceholder: 'Optional: kya sahi laga ya kya miss hua (1 line)',
    ratingSend: 'Note save karein',

    askTitlePrefix: 'Poochhein',
    askSubtitleSingle: 'Roz 1 practical sawal. Clear, calm aur seedhi baat.',
    askSubtitleMulti: 'Roz {limit} practical sawal tak. Clear, calm aur seedhi baat.',
    askResetsMidnight: 'Aage poochhne ke liye ek pack choose karein',
    askFreeOneLeft: '1 free sawaal',
    askFreeUsed: 'Aapka free sawaal use ho gaya — ek pack choose karein',
    askTestingQuotaTemplate: '{remaining} / {limit} free sawal bache hain',
    askMultiQuotaTemplate: '{remaining} / {limit} sawal bache hain',
    askPlaceholderTemplate: '{situation} ke baare mein poochhein (max {max} chars)',
    askCacheHint: 'Aaj wahi sawal dobara poochhne par saved jawab dikhega.',
    askMoreQuestionsBtn: 'Aur sawal dekhein',
    askMoreQuestionsTitle: 'Topic ke hisaab se sawal',
    askMoreQuestionsSub: 'Kisi bhi sawal par tap karein aur turant poochhein.',
    askClose: 'Band karein',
    askThinking: 'Aapka chart, situation aur plan dekh rahe hain…',
    askGentleRedirect: 'Gentle redirect',
    askFreeKept: 'Free sawal safe hai',
    askSavedToday: 'Aaj pehle save hua jawab',
    askRecentTitle: 'Aapke pichhle sawal',
    askQuotaUpsellTitle: 'Aapka free sawaal use ho gaya — ek pack choose karein',
    askBookGuideBtn: 'Guide se baat karein',

    planTitle: 'Your next 90 days',
    planCheckInHeading: 'Day 7 follow-up sawal',
    productLine: 'Apni Disha',
    disha90DayTitle: 'Your next 90 days',
    dishaChartLabel: 'Life areas',
    whyThisTiming: 'Yeh timing kyun',
    helpfulForPhase: 'Is window ke liye acha',
    trackRecordTitle: 'Track record',
    trackHappened: 'Hua',
    trackPartly: 'Thoda',
    trackDidnt: 'Nahi hua',

    dailyNoteTitle: 'Aaj ka note',
    dailyActionLabel: 'Aaj ka ek chhota step',
    dailyReflectionLabel: 'Sochne ke liye ek baat',
    dailyMoodPrompt: 'Aaj kaisa lag raha hai?',

    howItWorks: 'Kaise kaam karta hai',
    howDivyantarWorks: 'Divyantar kaise kaam karta hai',
    gotIt: 'Samajh gaya',
    coachStep1: 'Apna focus area chunein.',
    coachStep2: 'Uske liye aaj ka timing dekhein.',
    coachStep3: 'Kuch bhi poochhein ya batayein aaj kya ho raha hai.',
    todayForYour: 'Aaj aapke {area} ke liye',
    oneCalmStep: 'Ek shaant kadam',
    hideTimingNote: 'Timing note chhupayein ↑',
    whyThisTimingQ: 'Yeh timing kyun? ↓',
    hideFitsNote: 'Details chhupayein ↑',
    whyThisFitsYouQ: 'Yeh aapko kyun suit karta hai? ↓',
    seeNext90Days: 'Agle 90 din dekhein →',
    timingForMoment: 'Aaj ke khas pal ka timing',
    whatsHappeningToday: 'Aaj kya ho raha hai?',
    suggestedFor: '{area} ke liye sawal',
    askAnything: 'Kuch bhi poochhein',
    askingAbout: 'Sawal ka vishay',
    moreIdeas: 'Aur sawal',
    closeIdeas: 'Band karein',
    showMore: 'Aur dikhayein',
    oneClearStep: 'Ek seedha kadam',
    newAnswer: 'Naya jawab ↓',
    divyantarThinking: 'Divyantar soch raha hai…',
    helpfulPrompt: 'Kaam aaya?',
    askComposerPlaceholder: 'Apna sawal yahan likhein…',
    askEmptyTitle: 'Kisi bhi faisle ya timing ke baare mein poochhein',
    askEmptySub:
      'Neeche diye sawal par tap karein ya apna sawal likhein. Aapko seedhi clarity, dates aur ek practical step milega.',
    welcomeBackFocus: 'Wapas aane par swagat — aapka focus hai {area}',
    forYourCurrentChapter: 'Aapke abhi ke samay ke liye',
    todayCardTitle: 'Aaj ka sankshipt margdarshan',
    todayDo: 'Karein',
    todayAvoid: 'Bachein',
    todayBestHour: 'Sahi samay',
    todayColour: 'Rang',
    todayWhy: 'Kyun',
    whyThisIsYouLabel: 'Yeh aapke liye kyun hai',

    askLeftTodayTemplate: 'Aaj {remaining} / {limit} bache hain',
    askStageChart: 'Aapka chart padh rahe hain…',
    askStageTiming: 'Is hafte ka timing dekh rahe hain…',
    askStageStep: 'Aapka practical step likh rahe hain…',
    askTakingLonger: 'Normal se thoda zyada waqt lag raha hai…',
    askTimeoutError: 'Jawab aane mein zyada samay lag gaya. Aapka sawal safe hai — dobara koshish karein.',
    askRetryBtn: 'Dobara koshish karein',
    homeMoreMoments: 'Aur',
    homeFewerMoments: 'Kam',
    homeWelcomeMergedSub: 'Upar apna focus tab chunein, aaj ka timing dekhein, ya subah ka poora note padhein.',
    homeOpenTodayNote: 'Aaj ka note padhein',
    homeWhyTimingAria: 'Yeh timing kyun',
    homeEveningTitle: '10-second shaam ka check-in',
    homeEveningSub: 'Aaj ka din kaisa raha? Kal subah ka note iske hisaab se taiyaar hoga.',
    homeEveningLighter: 'Halka',
    homeEveningSteady: 'Theek-thaak',
    homeEveningHeavy: 'Bhaari',
    homeEveningNotePlaceholder: 'Optional 1-line note (jaise: call accha raha)',
    homeEveningSaveBtn: 'Save karein',
    homeEveningSaved: 'Kal ke note ke liye save ho gaya',
    dailyNoteLoading: 'Aaj ka shaant note taiyaar ho raha hai…',
    dailyNoteReadMore: 'Aur padhein',
    dailyNoteShowLess: 'Kam dikhayein',
    dailyNoteQuickCheckIn: 'Chhota check-in',
    dailyNoteDoneBtn: 'Aaj ke liye ho gaya',
    dailyNoteShareBtn: 'Note share karein',
    dailyNoteGoodHour: 'Aaj ka sahi samay',
    dailyNoteBackHome: 'Home par wapas',
    appearanceTitle: 'Appearance (Theme)',
    appearanceSub: 'Chunein ki Divyantar is device par kaisa dikhe.',
    themeDaylight: 'Daylight',
    themeDusk: 'Dusk',
    profileTitle: 'Aapki profile',
    profileEditBtn: 'Details badlein',
    profileMyFocus: 'Mera focus aur life areas',
    profileWhatKnows: 'Divyantar ko kya pata hai',
    profileMyChart: 'Mera birth chart',
    profileHowMade: 'Guidance kaise banti hai',
    profilePrivacyTitle: 'Privacy aur data',
    profileExportBtn: 'Mera data export karein (JSON)',
    profileSignOutBtn: 'Sign out',
    profileDeleteBtn: 'Account aur data delete karein',
    disha90DayName: '90-day Disha',
    dishaSampleLockedBadge: 'Sample preview · Locked',
    dishaSampleLockedHint: 'Poore 12 hafte ke timing windows aur steps dekhne ke liye Disha Plus unlock karein.',
    dishaUnlockFullBtn: 'Poore 90 din unlock karein',
    surveyTitle: 'Chhota 2-tap feedback',
    surveyNpsPrompt: 'Aap kisi dost ko Divyantar recommend karne ke kitne chances rakhenge?',
    surveyNotLikely: 'Kam chance',
    surveyVeryLikely: 'Zaroor karunga',
    surveyCommentPlaceholder: 'Optional ek line (kya helpful laga ya kya off laga)',
    surveyLaterBtn: 'Baad mein',
    surveySendBtn: 'Bhejein',
    surveySendingBtn: 'Bhej rahe hain…',
    momentImportantMeeting: 'Zaroori meeting',
    momentPromotionTalk: 'Promotion baat',
    momentInterview: 'Interview',
    momentInvestmentDecision: 'Paise ka faisla',
    momentFamilyConversation: 'Parivaar se baat',
    momentTravel: 'Yatra / Travel',
    momentDoctorVisit: 'Doctor visit',
    momentSomethingElse: 'Kuch aur',

    statusSupportive: 'Achha samay',
    statusPrepare: 'Taiyaari',
    statusCareful: 'Sambhal kar',
    yearlyRoadTitle: 'Yearly Road & Kab Kya Karein',
    decisionCalendarHeading: 'Kab kya karein',
    map90DayHeading: '90-din ka naksha',
    addPartnerUnlockCouple: 'Us two unlock karne ke liye partner add karein',
    questionsLeftLabel: 'sawaal bache hain',
    languageSettingLabel: 'Bhasha',

    askV3ShortAnswer: 'Seedha jawaab',
    askV3RealQuestions: 'Aapke asli sawaal',
    askV3RoadAhead: 'Aage ka raasta',
    askV3WhatToDo: 'Kya karein:',
    askV3WatchOut: 'Dhyan rakhein:',
    askV3WhatChartSays: 'Aapki kundli kya kehti hai',
    askV3WatchOutFactor: 'Dhyan dene wali baat',
    askV3WhyItMatters: 'Yeh kyon zaroori hai:',
    askV3PracticalSteps: 'Aage kya karein',
    askV3Milestones: 'Check karne ke padaav',
    askV3HowSure: 'Yeh kitna pakka hai',
    askV3WhatsApproximate: 'Kya andaazan hai:',
    askV3WhatAstrologyCannotDecide: 'Astrology kya decide nahi kar sakti:',
    askV3OverallReading: 'Poora nichod',
    askV3HelpBeMorePrecise: 'Aur sateek banane mein madad karein',
    askV3ActiveSubPeriod: 'Abhi ka sub-period:',
    askV3MainPeriod: 'Main period:',
    askV3NextMahadasha: 'Agli Mahadasha:',
    askV3AfterThat: 'Uske baad:',
  },
  hi: {
    langStepEyebrow: 'अपनी भाषा चुनें',
    langScreenTitle: 'आप किस भाषा में मार्गदर्शन पढ़ना पसंद करेंगे?',
    langScreenSub:
      'आपका सारांश, क्लैरिटी पैक प्लान, डेली नोट और सवालों के जवाब इसी भाषा में मिलेंगे। आप प्रोफ़ाइल से कभी भी बदल सकते हैं।',
    langContinue: 'आगे बढ़ें',
    langProfileTitle: 'भाषा',
    langProfileSub: 'आपका प्लान, डेली नोट, सवालों के जवाब और शीर्षक इसी भाषा में दिखेंगे।',
    langSavedToast: 'भाषा सेव हो गई।',
    langMoreSoon: 'कन्नड़, तमिल, तेलुगु, मराठी और बांग्ला जल्द आ रही हैं।',

    tabHome: 'होम',
    tabAsk: 'पूछें',
    tabPlan: 'दिशा',
    tabGuide: 'गाइड',
    tabMore: 'आप',

    sec1LifeNow: '1 · अभी आपके जीवन में क्या चल रहा है',
    sec2TimingSupports: '2 · आपका समय किस बात का साथ दे रहा है',
    sec3RealOptions: '3 · आपके वास्तविक विकल्प',
    sec4ThisWeek: '4 · इस सप्ताह क्या करें',
    sec5WhatToWatch: '5 · किन बातों से सावधान रहें',
    sec6WhenToTalk: '6 · गाइड से कब बात करें',

    optUpside: 'फ़ायदा',
    optTradeOff: 'ध्यान देने योग्य पहलू',
    optWhoItSuits: 'यह किसके लिए सही है',

    guideRole: 'दिव्यांतर गाइड',
    writtenForYouOn: 'आपके लिए लिखा गया',
    basedOnLine: 'आधार: आपका वर्तमान जीवन चरण और इस महीने की ग्रह स्थिति',

    chartBriefTitle: 'आपका चार्ट संक्षेप में',
    chartBriefSub: 'आपके जन्म चार्ट के सीधे तथ्य — सरल शब्दों में, बिना किसी उलझन के।',
    chartRisingLabel: 'लग्न राशि',
    chartMoonLabel: 'चंद्र राशि',
    chartBirthStarLabel: 'जन्म नक्षत्र',
    chartSunLabel: 'सूर्य राशि',
    chartWherePlanetsSit: 'हर ग्रह कहाँ स्थित है',
    chartPeriodsTitle: 'वर्तमान समय चक्र',
    chartCurrentMainPrefix: 'वर्तमान मुख्य अवधि',
    chartCurrentSubPrefix: 'वर्तमान उप-अवधि',
    chartNextSubPrefix: 'अगली उप-अवधि',
    chartUntilWord: 'तक',
    chartMoonLineTemplate: 'आपकी चंद्र राशि {sign} है',

    ratingPrompt: 'क्या यह आपके वास्तविक जीवन से मेल खाता है?',
    ratingAccurate: 'बिल्कुल सटीक',
    ratingPartly: 'कुछ हद तक',
    ratingNotReally: 'मेल नहीं खाया',
    ratingSaved: 'सेव हो गया — धन्यवाद',
    ratingCommentPlaceholder: 'वैकल्पिक: क्या सटीक लगा या क्या छूटा (1 पंक्ति)',
    ratingSend: 'नोट सेव करें',

    askTitlePrefix: 'पूछें',
    askSubtitleSingle: 'रोज़ 1 व्यावहारिक सवाल। स्पष्ट, शांत और उपयोगी।',
    askSubtitleMulti: 'रोज़ {limit} व्यावहारिक सवाल तक। स्पष्ट, शांत और उपयोगी।',
    askResetsMidnight: 'आगे पूछने के लिए एक पैक चुनें',
    askFreeOneLeft: '1 मुफ़्त सवाल',
    askFreeUsed: 'आपका मुफ़्त सवाल उपयोग हो चुका है — एक पैक चुनें',
    askTestingQuotaTemplate: '{limit} में से {remaining} मुफ़्त सवाल शेष हैं',
    askMultiQuotaTemplate: '{limit} में से {remaining} सवाल शेष हैं',
    askPlaceholderTemplate: '{situation} के बारे में पूछें (अधिकतम {max} अक्षर)',
    askCacheHint: 'आज वही सवाल दोबारा पूछने पर आपका सेव जवाब दिखेगा।',
    askMoreQuestionsBtn: 'और सवाल देखें',
    askMoreQuestionsTitle: 'विषय के अनुसार सवाल',
    askMoreQuestionsSub: 'तुरंत पूछने के लिए किसी भी सवाल पर टैप करें।',
    askClose: 'बंद करें',
    askThinking: 'आपका चार्ट, स्थिति और प्लान देख रहे हैं…',
    askGentleRedirect: 'सौम्य मार्गदर्शन',
    askFreeKept: 'मुफ़्त सवाल सुरक्षित है',
    askSavedToday: 'आज पहले सेव किया गया जवाब',
    askRecentTitle: 'आपके हाल के सवाल',
    askQuotaUpsellTitle: 'आपका मुफ़्त सवाल उपयोग हो चुका है — एक पैक चुनें',
    askBookGuideBtn: 'गाइड से बात करें',

    planTitle: 'आपके अगले 90 दिन',
    planCheckInHeading: 'दिन 7 का प्रश्न',
    productLine: 'अपनी दिशा',
    disha90DayTitle: 'आपके अगले 90 दिन',
    dishaChartLabel: 'जीवन के क्षेत्र',
    whyThisTiming: 'यह समय क्यों',
    helpfulForPhase: 'इस समय के लिए उपयुक्त',
    trackRecordTitle: 'प्रगति विवरण',
    trackHappened: 'हुआ',
    trackPartly: 'आंशिक',
    trackDidnt: 'नहीं हुआ',

    dailyNoteTitle: 'आज का नोट',
    dailyActionLabel: 'आज का एक छोटा कदम',
    dailyReflectionLabel: 'विचार करने के लिए एक बात',
    dailyMoodPrompt: 'आज कैसा महसूस हो रहा है?',

    howItWorks: 'यह कैसे काम करता है',
    howDivyantarWorks: 'दिव्यांतर कैसे काम करता है',
    gotIt: 'समझ गया',
    coachStep1: 'अपना मुख्य क्षेत्र चुनें।',
    coachStep2: 'उसके लिए आज का समय देखें।',
    coachStep3: 'कुछ भी पूछें या बताएँ कि आज क्या हो रहा है।',
    todayForYour: 'आज आपके {area} के लिए',
    oneCalmStep: 'एक शांत अगला कदम',
    hideTimingNote: 'आधार छिपाएँ ↑',
    whyThisTimingQ: 'यह समय क्यों? ↓',
    hideFitsNote: 'विवरण छिपाएँ ↑',
    whyThisFitsYouQ: 'यह आपके लिए क्यों उपयुक्त है? ↓',
    seeNext90Days: 'अपने अगले 90 दिन देखें →',
    timingForMoment: 'आज के खास अवसर का समय',
    whatsHappeningToday: 'आज क्या हो रहा है?',
    suggestedFor: '{area} के लिए सुझाव',
    askAnything: 'कुछ भी पूछें',
    askingAbout: 'विषय',
    moreIdeas: 'और सुझाव',
    closeIdeas: 'बंद करें',
    showMore: 'और देखें',
    oneClearStep: 'एक स्पष्ट कदम',
    newAnswer: 'नया उत्तर ↓',
    divyantarThinking: 'दिव्यांतर सोच रहा है…',
    helpfulPrompt: 'क्या यह उपयोगी रहा?',
    askComposerPlaceholder: 'अपना प्रश्न यहाँ लिखें…',
    askEmptyTitle: 'किसी भी निर्णय या समय के बारे में पूछें',
    askEmptySub:
      'नीचे दिए गए प्रश्न पर टैप करें या अपना प्रश्न लिखें। आपको शांत स्पष्टता, संभावित तिथियाँ और एक व्यावहारिक कदम मिलेगा।',
    welcomeBackFocus: 'वापसी पर स्वागत है — आपका मुख्य क्षेत्र है {area}',
    forYourCurrentChapter: 'आपके वर्तमान समय के लिए',
    todayCardTitle: 'आज एक नज़र में',
    todayDo: 'करें',
    todayAvoid: 'बचें',
    todayBestHour: 'शुभ समय',
    todayColour: 'रंग',
    todayWhy: 'क्यों',
    whyThisIsYouLabel: 'यह आपके लिए क्यों है',

    askLeftTodayTemplate: 'आज {limit} में से {remaining} शेष',
    askStageChart: 'आपका चार्ट पढ़ रहे हैं…',
    askStageTiming: 'इस सप्ताह का समय जांच रहे हैं…',
    askStageStep: 'आपका अगला कदम लिख रहे हैं…',
    askTakingLonger: 'सामान्य से थोड़ा अधिक समय लग रहा है…',
    askTimeoutError: 'जवाब आने में अधिक समय लगा। आपका प्रश्न सुरक्षित है — फिर से कोशिश करें।',
    askRetryBtn: 'फिर कोशिश करें',
    homeMoreMoments: 'और',
    homeFewerMoments: 'कम',
    homeWelcomeMergedSub: 'ऊपर अपना मुख्य क्षेत्र चुनें, आज का समय देखें, या आज का पूरा नोट पढ़ें।',
    homeOpenTodayNote: 'आज का नोट पढ़ें',
    homeWhyTimingAria: 'यह समय क्यों',
    homeEveningTitle: '10 सेकंड की शाम की समीक्षा',
    homeEveningSub: 'आज का दिन कैसा रहा? इससे कल सुबह का नोट आपके अनुसार बनेगा।',
    homeEveningLighter: 'हल्का',
    homeEveningSteady: 'संतुलित',
    homeEveningHeavy: 'भारी',
    homeEveningNotePlaceholder: 'वैकल्पिक एक पंक्ति (जैसे: बातचीत अच्छी रही)',
    homeEveningSaveBtn: 'सेव करें',
    homeEveningSaved: 'कल के नोट के लिए सेव हो गया',
    dailyNoteLoading: 'आज का शांत नोट तैयार हो रहा है…',
    dailyNoteReadMore: 'और पढ़ें',
    dailyNoteShowLess: 'कम देखें',
    dailyNoteQuickCheckIn: 'संक्षिप्त जांच',
    dailyNoteDoneBtn: 'आज के लिए पूर्ण',
    dailyNoteShareBtn: 'नोट साझा करें',
    dailyNoteGoodHour: 'आज का उपयुक्त समय',
    dailyNoteBackHome: 'होम पर वापस जाएँ',
    appearanceTitle: 'दिखावट',
    appearanceSub: 'चुनें कि यह ऐप आपकी स्क्रीन पर कैसा दिखे।',
    themeDaylight: 'दिन का उजाला',
    themeDusk: 'संध्या मोड',
    profileTitle: 'आपकी प्रोफ़ाइल',
    profileEditBtn: 'विवरण बदलें',
    profileMyFocus: 'मेरा मुख्य क्षेत्र और जीवन के पहलू',
    profileWhatKnows: 'दिव्यांतर को क्या पता है',
    profileMyChart: 'मेरी जन्म कुंडली',
    profileHowMade: 'मार्गदर्शन कैसे बनता है',
    profilePrivacyTitle: 'गोपनीयता और डेटा',
    profileExportBtn: 'मेरा डेटा डाउनलोड करें',
    profileSignOutBtn: 'साइन आउट',
    profileDeleteBtn: 'मेरा खाता और डेटा हटाएँ',
    disha90DayName: '90 दिन की दिशा',
    dishaSampleLockedBadge: 'नमूना झलक · लॉक',
    dishaSampleLockedHint: 'सभी 12 सप्ताहों के समय और कदम देखने के लिए पूरी 90 दिन की दिशा खोलें।',
    dishaUnlockFullBtn: 'पूरे 90 दिन खोलें',
    surveyTitle: 'दो टैप में आपकी राय',
    surveyNpsPrompt: 'आप किसी मित्र को दिव्यांतर का सुझाव देने की कितनी संभावना रखते हैं?',
    surveyNotLikely: 'कम संभावना',
    surveyVeryLikely: 'बहुत अधिक',
    surveyCommentPlaceholder: 'वैकल्पिक एक पंक्ति (क्या उपयोगी रहा या क्या बेहतर हो सकता है)',
    surveyLaterBtn: 'बाद में',
    surveySendBtn: 'भेजें',
    surveySendingBtn: 'भेज रहे हैं…',
    momentImportantMeeting: 'ज़रूरी मीटिंग',
    momentPromotionTalk: 'प्रमोशन की बातचीत',
    momentInterview: 'साक्षात्कार',
    momentInvestmentDecision: 'आर्थिक निर्णय',
    momentFamilyConversation: 'परिवार से बातचीत',
    momentTravel: 'यात्रा',
    momentDoctorVisit: 'डॉक्टर से मुलाकात',
    momentSomethingElse: 'कुछ और',

    statusSupportive: 'अच्छा समय',
    statusPrepare: 'तैयारी',
    statusCareful: 'संभल कर',
    yearlyRoadTitle: 'वार्षिक मार्ग और निर्णय कैलेंडर',
    decisionCalendarHeading: 'निर्णय कैलेंडर',
    map90DayHeading: '90-दिन का नक्शा',
    addPartnerUnlockCouple: 'हम दोनों अनलॉक करने के लिए अपने पार्टनर को जोड़ें',
    questionsLeftLabel: 'सवाल शेष',
    languageSettingLabel: 'भाषा',

    askV3ShortAnswer: 'संक्षिप्त उत्तर',
    askV3RealQuestions: 'आपके असली सवाल',
    askV3RoadAhead: 'आगे का रास्ता',
    askV3WhatToDo: 'क्या करें:',
    askV3WatchOut: 'ध्यान रखें:',
    askV3WhatChartSays: 'आपकी कुंडली क्या कहती है',
    askV3WatchOutFactor: 'ध्यान देने योग्य संकेत',
    askV3WhyItMatters: 'यह क्यों मायने रखता है:',
    askV3PracticalSteps: 'व्यावहारिक कदम',
    askV3Milestones: 'जाँचने के लिए पड़ाव',
    askV3HowSure: 'यह कितना सटीक है',
    askV3WhatsApproximate: 'क्या अनुमानित है:',
    askV3WhatAstrologyCannotDecide: 'ज्योतिष क्या तय नहीं कर सकता:',
    askV3OverallReading: 'समग्र निष्कर्ष',
    askV3HelpBeMorePrecise: 'और सटीक बनाने में मदद करें',
    askV3ActiveSubPeriod: 'सक्रिय उप-अवधि:',
    askV3MainPeriod: 'मुख्य महादशा:',
    askV3NextMahadasha: 'अगली महादशा:',
    askV3AfterThat: 'उसके बाद:',
  },
};

export const ASK_BANK_TOPIC_LABELS: Record<AskBankTopic, Record<LanguageCode, string>> = {
  career: {
    en: 'Career & work',
    hinglish: 'Career aur naukri',
    hi: 'करियर और काम',
  },
  marriage_love: {
    en: 'Marriage & love',
    hinglish: 'Shaadi aur rishte',
    hi: 'शादी और रिश्ते',
  },
  blocks: {
    en: 'Feeling stuck & blocks',
    hinglish: 'Rukawat aur stuck feel karna',
    hi: 'अटकाव और देरी',
  },
  timing: {
    en: 'Right timing',
    hinglish: 'Sahi samay (Timing)',
    hi: 'सही समय',
  },
  money: {
    en: 'Money & property',
    hinglish: 'Paisa aur property',
    hi: 'पैसा और संपत्ति',
  },
  study: {
    en: 'Study & exams',
    hinglish: 'Padhai aur exams',
    hi: 'पढ़ाई और परीक्षा',
  },
  family_children: {
    en: 'Family & children',
    hinglish: 'Parivar aur bachche',
    hi: 'परिवार और बच्चे',
  },
  move: {
    en: 'Relocation & abroad',
    hinglish: 'Shehar ya abroad shift',
    hi: 'शहर बदलना या विदेश',
  },
  health_general: {
    en: 'Energy & daily routine',
    hinglish: 'Energy aur daily routine',
    hi: 'ऊर्जा और दिनचर्या',
  },
};

export const SITUATION_LABELS_I18N: Record<SituationKey, Record<LanguageCode, string>> = {
  career: {en: 'Career', hinglish: 'Career', hi: 'करियर'},
  love: {en: 'Relationships', hinglish: 'Rishte aur shaadi', hi: 'रिश्ते और शादी'},
  money: {en: 'Money', hinglish: 'Paisa', hi: 'पैसा'},
  family: {en: 'Family', hinglish: 'Parivar', hi: 'परिवार'},
  decision: {en: 'A big decision', hinglish: 'Ek bada faisla', hi: 'एक बड़ा फ़ैसला'},
  stuck: {en: 'Feeling stuck', hinglish: 'Stuck feel karna', hi: 'अटका हुआ महसूस करना'},
};

export function getUiStrings(lang?: LanguageCode | string | null): UiStrings {
  return UI_STRINGS[normalizeLanguageCode(lang)];
}

export function formatTemplate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_match, key: string) =>
    key in vars ? String(vars[key]) : ''
  );
}

export function getRatingLabel(rating: ReportFeedbackRating, lang?: LanguageCode | null): string {
  const s = getUiStrings(lang);
  if (rating === 'accurate') return s.ratingAccurate;
  if (rating === 'partly') return s.ratingPartly;
  return s.ratingNotReally;
}

export function getAskBankTopicLabel(topic: string, lang?: LanguageCode | null): string {
  const code = normalizeLanguageCode(lang);
  const entry = ASK_BANK_TOPIC_LABELS[topic as AskBankTopic];
  if (entry) return entry[code];
  return topic;
}

/**
 * Formats chart timing period lines simply in the user's language, e.g.:
 * - en:       "Current life period: Venus, until May 2027"
 * - hinglish: "Current life period: Venus, May 2027 tak"
 * - hi:       "वर्तमान मुख्य अवधि: Venus, May 2027 तक"
 */
export function formatChartPeriodLine(
  kind: 'main' | 'current_sub' | 'next_sub',
  lord: string,
  untilLabel: string,
  windowLabel: string,
  lang?: LanguageCode | null
): string {
  const code = normalizeLanguageCode(lang);
  const s = UI_STRINGS[code];

  if (kind === 'next_sub') {
    return windowLabel
      ? `${s.chartNextSubPrefix}: ${lord}, ${windowLabel}`
      : `${s.chartNextSubPrefix}: ${lord}`;
  }

  const prefix = kind === 'main' ? s.chartCurrentMainPrefix : s.chartCurrentSubPrefix;
  if (!untilLabel) return `${prefix}: ${lord}`;

  if (code === 'hinglish') {
    return `${prefix}: ${lord}, ${untilLabel} tak`;
  }
  if (code === 'hi') {
    return `${prefix}: ${lord}, ${untilLabel} तक`;
  }
  return `${prefix}: ${lord}, until ${untilLabel}`;
}

export function getDayVerdictLabel(
  status: 'good' | 'prepare' | 'careful',
  lang?: LanguageCode | null
): string {
  const code = normalizeLanguageCode(lang);
  if (status === 'good') {
    return code === 'hi' ? 'अच्छा' : code === 'en' ? 'Good' : 'Achha';
  }
  if (status === 'careful') {
    return code === 'hi' ? 'संभलकर' : code === 'en' ? 'Careful' : 'Sambhal kar';
  }
  return code === 'hi' ? 'संतुलित' : code === 'en' ? 'Steady' : 'Taiyaari';
}

export function getWindowStatusLabel(
  status: 'good' | 'prepare' | 'careful',
  lang?: LanguageCode | null
): string {
  const s = getUiStrings(lang);
  if (status === 'good') return s.statusSupportive;
  if (status === 'careful') return s.statusCareful;
  return s.statusPrepare;
}

/**
 * Maps internal Sanskrit/pillar area keys (dharma, kama, artha, moksha, swasthya)
 * to clean user-facing labels across UI and Console (C7).
 */
export function getUserFacingAreaLabel(rawArea?: string | null, lang?: LanguageCode | null): string {
  const key = (rawArea ?? '').trim().toLowerCase();
  const code = normalizeLanguageCode(lang);
  const map: Record<string, Record<LanguageCode, string>> = {
    dharma: {en: 'Career', hinglish: 'Career', hi: 'करियर'},
    career: {en: 'Career', hinglish: 'Career', hi: 'करियर'},
    kama: {en: 'Relationships', hinglish: 'Relationships', hi: 'रिश्ते'},
    relationships: {en: 'Relationships', hinglish: 'Relationships', hi: 'रिश्ते'},
    marriage: {en: 'Relationships', hinglish: 'Relationships', hi: 'रिश्ते'},
    love: {en: 'Relationships', hinglish: 'Relationships', hi: 'रिश्ते'},
    artha: {en: 'Money', hinglish: 'Money', hi: 'पैसा'},
    money: {en: 'Money', hinglish: 'Money', hi: 'पैसा'},
    finance: {en: 'Money', hinglish: 'Money', hi: 'पैसा'},
    moksha: {en: 'Family & home', hinglish: 'Family & home', hi: 'परिवार और घर'},
    family: {en: 'Family & home', hinglish: 'Family & home', hi: 'परिवार और घर'},
    property: {en: 'Property & home', hinglish: 'Property & home', hi: 'संपत्ति और घर'},
    swasthya: {en: 'Health', hinglish: 'Health', hi: 'सेहत'},
    health: {en: 'Health', hinglish: 'Health', hi: 'सेहत'},
    education: {en: 'Education', hinglish: 'Education', hi: 'शिक्षा'},
    travel: {en: 'Travel & relocation', hinglish: 'Travel & relocation', hi: 'यात्रा और बदलाव'},
    general: {en: 'General', hinglish: 'General', hi: 'सामान्य'},
    off_topic: {en: 'Out of scope', hinglish: 'Out of scope', hi: 'दायरे से बाहर'},
  };
  const found = map[key];
  if (found) return found[code];
  if (!key) return code === 'hi' ? 'सामान्य' : 'General';
  return key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, ' ');
}
