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
      'Your summary, reports, daily notes, and Ask answers will be written in this language. You can switch anytime in your profile.',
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
    chartBriefSub: 'Direct facts from your birth chart, in plain words.',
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
    ratingSaved: 'Saved. Thank you.',
    ratingCommentPlaceholder: 'Optional 1-line note on what matched or missed',
    ratingSend: 'Save note',

    askTitlePrefix: 'Ask',
    askSubtitleSingle: 'One grounded question a day. Plain, direct, and practical.',
    askSubtitleMulti: 'Up to {limit} grounded questions a day. Plain, direct, and practical.',
    askResetsMidnight: 'Pick a pack to keep asking',
    askFreeOneLeft: '1 free question',
    askFreeUsed: 'Your free question is used. Pick a pack to continue.',
    askTestingQuotaTemplate: '{remaining} of {limit} free questions left',
    askMultiQuotaTemplate: '{remaining} of {limit} questions left',
    askPlaceholderTemplate: 'Ask about {situation} (up to {max} chars)',
    askCacheHint: 'Asking the same question today shows your saved answer.',
    askMoreQuestionsBtn: 'More questions',
    askMoreQuestionsTitle: 'Browse questions by topic',
    askMoreQuestionsSub: 'Tap any question to ask right away.',
    askClose: 'Close',
    askThinking: 'Reading your chart, situation, and timing…',
    askGentleRedirect: 'Gentle redirect',
    askFreeKept: 'Free question kept',
    askSavedToday: 'Saved from earlier today',
    askRecentTitle: 'Your recent questions',
    askQuotaUpsellTitle: 'Your free question is used. Pick a pack to continue.',
    askBookGuideBtn: 'Talk to a guide',

    planTitle: 'Your next 90 days',
    planCheckInHeading: 'Day 7 follow-up question',
    productLine: 'Your Disha',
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
      'Tap a question below or type your own at the bottom. You get dates that matter and one practical step.',
    welcomeBackFocus: 'Welcome back. Your focus is {area}.',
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
    askTimeoutError: 'This took too long to finish. Your question is saved. Tap Retry.',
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
    dailyNoteLoading: 'Preparing today’s note…',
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
    dishaSampleLockedHint: 'Get Plus to see all 12 weekly timing windows and action steps.',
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

    statusSupportive: 'Good time',
    statusPrepare: 'Prepare',
    statusCareful: 'Be careful',
    yearlyRoadTitle: 'Yearly Road & Decision Calendar',
    decisionCalendarHeading: 'What to do when',
    map90DayHeading: '90-day timing map',
    addPartnerUnlockCouple: 'Add your partner to see Us two',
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
    langStepEyebrow: 'Apni bhasha chunein',
    langScreenTitle: 'Aap kis bhasha mein padhna pasand karenge?',
    langScreenSub:
      'Aapka summary, reports, roz ka note aur Ask ke jawab isi bhasha mein milenge. Profile se kabhi bhi badal sakte hain.',
    langContinue: 'Aage badhein',
    langProfileTitle: 'Bhasha',
    langProfileSub: 'Aapke reports, daily note, Ask ke jawab aur headings isi bhasha mein aayenge.',
    langSavedToast: 'Bhasha save ho gayi.',
    langMoreSoon: 'Kannada, Tamil, Telugu, Marathi aur Bengali jaldi aa rahi hain.',

    tabHome: 'Home',
    tabAsk: 'Poochhein',
    tabPlan: 'Disha',
    tabGuide: 'Guide',
    tabMore: 'Aap',

    sec1LifeNow: '1 · Abhi aapki life mein kya chal raha hai',
    sec2TimingSupports: '2 · Aapka samay kya support kar raha hai',
    sec3RealOptions: '3 · Aapke asli options',
    sec4ThisWeek: '4 · Is hafte kya karein',
    sec5WhatToWatch: '5 · Kin baaton ka dhyaan rakhein',
    sec6WhenToTalk: '6 · Guide se kab baat karein',

    optUpside: 'Fayda',
    optTradeOff: 'Kya manage karna hoga',
    optWhoItSuits: 'Kiske liye sahi hai',

    guideRole: 'Divyantar Guide',
    writtenForYouOn: 'Aapke liye likha gaya',
    basedOnLine:
      'Aapki current dasha aur is mahine ke transits ke hisaab se',

    chartBriefTitle: 'Aapka chart short mein',
    chartBriefSub: 'Aapke birth chart ke seedhe facts, aasan shabdon mein.',
    chartRisingLabel: 'Lagna rashi',
    chartMoonLabel: 'Moon sign',
    chartBirthStarLabel: 'Janam nakshatra',
    chartSunLabel: 'Sun sign',
    chartWherePlanetsSit: 'Har grah kahan baitha hai',
    chartPeriodsTitle: 'Abhi ke mukhya samay chakra',
    chartCurrentMainPrefix: 'Abhi ki main dasha',
    chartCurrentSubPrefix: 'Abhi ka sub-period',
    chartNextSubPrefix: 'Agla sub-period',
    chartUntilWord: 'tak',
    chartMoonLineTemplate: 'Aapka Moon sign {sign} hai',

    ratingPrompt: 'Kya yeh aapki real life se match karta hai?',
    ratingAccurate: 'Bilkul sahi',
    ratingPartly: 'Thoda sahi',
    ratingNotReally: 'Match nahi hua',
    ratingSaved: 'Save ho gaya. Shukriya.',
    ratingCommentPlaceholder: 'Optional: kya sahi laga ya kya miss hua (1 line)',
    ratingSend: 'Note save karein',

    askTitlePrefix: 'Poochhein',
    askSubtitleSingle: 'Roz 1 practical sawaal. Seedha aur upyogi jawab.',
    askSubtitleMulti: 'Roz {limit} practical sawaal tak. Seedha aur upyogi jawab.',
    askResetsMidnight: 'Aage poochhne ke liye ek pack chunein',
    askFreeOneLeft: '1 free sawaal',
    askFreeUsed: 'Aapka free sawaal use ho gaya. Aage ke liye ek pack chunein.',
    askTestingQuotaTemplate: '{remaining} / {limit} free sawaal bache hain',
    askMultiQuotaTemplate: '{remaining} / {limit} sawaal bache hain',
    askPlaceholderTemplate: '{situation} ke baare mein poochhein (max {max} chars)',
    askCacheHint: 'Aaj wahi sawaal dobara poochhne par saved jawab dikhega.',
    askMoreQuestionsBtn: 'Aur sawaal dekhein',
    askMoreQuestionsTitle: 'Topic ke hisaab se sawaal',
    askMoreQuestionsSub: 'Kisi bhi sawaal par tap karein aur turant poochhein.',
    askClose: 'Band karein',
    askThinking: 'Aapka chart, situation aur timing dekh rahe hain…',
    askGentleRedirect: 'Dhyan dein',
    askFreeKept: 'Free sawaal safe hai',
    askSavedToday: 'Aaj pehle save hua jawab',
    askRecentTitle: 'Aapke pichhle sawaal',
    askQuotaUpsellTitle: 'Aapka free sawaal use ho gaya. Ek pack chunein.',
    askBookGuideBtn: 'Guide se baat karein',

    planTitle: 'Agle 90 din',
    planCheckInHeading: 'Day 7 follow-up sawaal',
    productLine: 'Apni Disha',
    disha90DayTitle: 'Agle 90 din',
    dishaChartLabel: 'Life areas',
    whyThisTiming: 'Yeh timing kyun',
    helpfulForPhase: 'Is samay ke liye sahi',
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
    coachStep2: 'Uske liye aaj ka samay dekhein.',
    coachStep3: 'Kuch bhi poochhein ya batayein aaj kya ho raha hai.',
    todayForYour: 'Aaj aapke {area} ke liye',
    oneCalmStep: 'Ek shaant kadam',
    hideTimingNote: 'Timing note chhupayein ↑',
    whyThisTimingQ: 'Yeh timing kyun? ↓',
    hideFitsNote: 'Details chhupayein ↑',
    whyThisFitsYouQ: 'Yeh aapko kyun suit karta hai? ↓',
    seeNext90Days: 'Agle 90 din dekhein →',
    timingForMoment: 'Aaj ke khas pal ka samay',
    whatsHappeningToday: 'Aaj kya ho raha hai?',
    suggestedFor: '{area} ke liye sawaal',
    askAnything: 'Kuch bhi poochhein',
    askingAbout: 'Sawaal ka vishay',
    moreIdeas: 'Aur sawaal',
    closeIdeas: 'Band karein',
    showMore: 'Aur dikhayein',
    oneClearStep: 'Ek seedha kadam',
    newAnswer: 'Naya jawab ↓',
    divyantarThinking: 'Divyantar soch raha hai…',
    helpfulPrompt: 'Kaam aaya?',
    askComposerPlaceholder: 'Apna sawaal yahan likhein…',
    askEmptyTitle: 'Kisi bhi faisle ya timing ke baare mein poochhein',
    askEmptySub:
      'Neeche diye sawaal par tap karein ya apna sawaal likhein. Aapko dates aur ek practical step milega.',
    welcomeBackFocus: 'Wapas aane par swagat. Aapka focus hai {area}.',
    forYourCurrentChapter: 'Aapke abhi ke samay ke liye',
    todayCardTitle: 'Aaj ek nazar mein',
    todayDo: 'Karein',
    todayAvoid: 'Bachein',
    todayBestHour: 'Sahi samay',
    todayColour: 'Rang',
    todayWhy: 'Kyun',
    whyThisIsYouLabel: 'Yeh aapke liye kyun hai',

    askLeftTodayTemplate: 'Aaj {remaining} / {limit} bache hain',
    askStageChart: 'Aapka chart padh rahe hain…',
    askStageTiming: 'Is hafte ka samay dekh rahe hain…',
    askStageStep: 'Aapka practical step likh rahe hain…',
    askTakingLonger: 'Normal se thoda zyada waqt lag raha hai…',
    askTimeoutError: 'Jawab aane mein zyada samay lag gaya. Aapka sawaal safe hai. Dobara koshish karein.',
    askRetryBtn: 'Dobara koshish karein',
    homeMoreMoments: 'Aur',
    homeFewerMoments: 'Kam',
    homeWelcomeMergedSub: 'Upar apna focus tab chunein, aaj ka samay dekhein, ya subah ka poora note padhein.',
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
    dailyNoteLoading: 'Aaj ka note taiyaar ho raha hai…',
    dailyNoteReadMore: 'Aur padhein',
    dailyNoteShowLess: 'Kam dikhayein',
    dailyNoteQuickCheckIn: 'Chhota check-in',
    dailyNoteDoneBtn: 'Aaj ke liye ho gaya',
    dailyNoteShareBtn: 'Note share karein',
    dailyNoteGoodHour: 'Aaj ka sahi samay',
    dailyNoteBackHome: 'Home par wapas',
    appearanceTitle: 'Theme',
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
    disha90DayName: '90 din ki Disha',
    dishaSampleLockedBadge: 'Sample preview · Locked',
    dishaSampleLockedHint: 'Poore 12 hafte ke timing windows aur steps dekhne ke liye Plus lein.',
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
    yearlyRoadTitle: 'Yearly Road aur Kab Kya Karein',
    decisionCalendarHeading: 'Kab kya karein',
    map90DayHeading: '90-din ka naksha',
    addPartnerUnlockCouple: 'Hum dono dekhne ke liye partner add karein',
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
    langScreenTitle: 'आप किस भाषा में पढ़ना पसंद करेंगे?',
    langScreenSub:
      'आपका सारांश, रिपोर्ट, रोज़ का नोट और सवालों के जवाब इसी भाषा में मिलेंगे। प्रोफ़ाइल से कभी भी बदल सकते हैं।',
    langContinue: 'आगे बढ़ें',
    langProfileTitle: 'भाषा',
    langProfileSub: 'आपकी रिपोर्ट, रोज़ का नोट, सवालों के जवाब और शीर्षक इसी भाषा में दिखेंगे।',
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
    basedOnLine: 'आधार: आपकी वर्तमान दशा और इस महीने का गोचर',

    chartBriefTitle: 'आपकी कुंडली संक्षेप में',
    chartBriefSub: 'आपकी जन्म कुंडली के सीधे तथ्य, सरल शब्दों में।',
    chartRisingLabel: 'लग्न राशि',
    chartMoonLabel: 'चंद्र राशि',
    chartBirthStarLabel: 'जन्म नक्षत्र',
    chartSunLabel: 'सूर्य राशि',
    chartWherePlanetsSit: 'हर ग्रह कहाँ स्थित है',
    chartPeriodsTitle: 'वर्तमान समय चक्र',
    chartCurrentMainPrefix: 'वर्तमान महादशा',
    chartCurrentSubPrefix: 'वर्तमान अंतर्दशा',
    chartNextSubPrefix: 'अगली अंतर्दशा',
    chartUntilWord: 'तक',
    chartMoonLineTemplate: 'आपकी चंद्र राशि {sign} है',

    ratingPrompt: 'क्या यह आपके वास्तविक जीवन से मेल खाता है?',
    ratingAccurate: 'बिल्कुल सटीक',
    ratingPartly: 'कुछ हद तक',
    ratingNotReally: 'मेल नहीं खाया',
    ratingSaved: 'सेव हो गया। धन्यवाद।',
    ratingCommentPlaceholder: 'वैकल्पिक: क्या सटीक लगा या क्या छूटा (1 पंक्ति)',
    ratingSend: 'नोट सेव करें',

    askTitlePrefix: 'पूछें',
    askSubtitleSingle: 'रोज़ 1 व्यावहारिक सवाल। सीधा और उपयोगी जवाब।',
    askSubtitleMulti: 'रोज़ {limit} व्यावहारिक सवाल तक। सीधा और उपयोगी जवाब।',
    askResetsMidnight: 'आगे पूछने के लिए एक पैक चुनें',
    askFreeOneLeft: '1 मुफ़्त सवाल',
    askFreeUsed: 'आपका मुफ़्त सवाल उपयोग हो चुका है। आगे के लिए एक पैक चुनें।',
    askTestingQuotaTemplate: '{limit} में से {remaining} मुफ़्त सवाल शेष हैं',
    askMultiQuotaTemplate: '{limit} में से {remaining} सवाल शेष हैं',
    askPlaceholderTemplate: '{situation} के बारे में पूछें (अधिकतम {max} अक्षर)',
    askCacheHint: 'आज वही सवाल दोबारा पूछने पर आपका सेव जवाब दिखेगा।',
    askMoreQuestionsBtn: 'और सवाल देखें',
    askMoreQuestionsTitle: 'विषय के अनुसार सवाल',
    askMoreQuestionsSub: 'तुरंत पूछने के लिए किसी भी सवाल पर टैप करें।',
    askClose: 'बंद करें',
    askThinking: 'आपकी कुंडली, स्थिति और समय देख रहे हैं…',
    askGentleRedirect: 'ध्यान दें',
    askFreeKept: 'मुफ़्त सवाल सुरक्षित है',
    askSavedToday: 'आज पहले सेव किया गया जवाब',
    askRecentTitle: 'आपके हाल के सवाल',
    askQuotaUpsellTitle: 'आपका मुफ़्त सवाल उपयोग हो चुका है। एक पैक चुनें।',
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
    oneClearStep: 'एक सीधा कदम',
    newAnswer: 'नया उत्तर ↓',
    divyantarThinking: 'दिव्यांतर सोच रहा है…',
    helpfulPrompt: 'क्या यह उपयोगी रहा?',
    askComposerPlaceholder: 'अपना प्रश्न यहाँ लिखें…',
    askEmptyTitle: 'किसी भी निर्णय या समय के बारे में पूछें',
    askEmptySub:
      'नीचे दिए गए प्रश्न पर टैप करें या अपना प्रश्न लिखें। आपको सटीक महीने और एक व्यावहारिक कदम मिलेगा।',
    welcomeBackFocus: 'वापसी पर स्वागत है। आपका मुख्य क्षेत्र है {area}।',
    forYourCurrentChapter: 'आपके वर्तमान समय के लिए',
    todayCardTitle: 'आज एक नज़र में',
    todayDo: 'करें',
    todayAvoid: 'बचें',
    todayBestHour: 'शुभ समय',
    todayColour: 'रंग',
    todayWhy: 'क्यों',
    whyThisIsYouLabel: 'यह आपके लिए क्यों है',

    askLeftTodayTemplate: 'आज {limit} में से {remaining} शेष',
    askStageChart: 'आपकी कुंडली पढ़ रहे हैं…',
    askStageTiming: 'इस सप्ताह का समय जांच रहे हैं…',
    askStageStep: 'आपका अगला कदम लिख रहे हैं…',
    askTakingLonger: 'सामान्य से थोड़ा अधिक समय लग रहा है…',
    askTimeoutError: 'जवाब आने में अधिक समय लगा। आपका प्रश्न सुरक्षित है। फिर से कोशिश करें।',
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
    dailyNoteLoading: 'आज का नोट तैयार हो रहा है…',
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
    dishaSampleLockedHint: 'सभी 12 सप्ताहों के समय और कदम देखने के लिए Plus लें।',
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
    statusCareful: 'संभलकर',
    yearlyRoadTitle: 'वार्षिक मार्ग और कब क्या करें',
    decisionCalendarHeading: 'कब क्या करें',
    map90DayHeading: '90-दिन का नक्शा',
    addPartnerUnlockCouple: 'हम दोनों देखने के लिए अपने पार्टनर को जोड़ें',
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
    askV3ActiveSubPeriod: 'सक्रिय अंतर्दशा:',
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
  const displayLord = localizePlanetName(lord, code);
  const displayUntil = localizeDateString(untilLabel, code);
  const displayWindow = localizeDateString(windowLabel, code);

  if (kind === 'next_sub') {
    return displayWindow
      ? `${s.chartNextSubPrefix}: ${displayLord}, ${displayWindow}`
      : `${s.chartNextSubPrefix}: ${displayLord}`;
  }

  const prefix = kind === 'main' ? s.chartCurrentMainPrefix : s.chartCurrentSubPrefix;
  if (!displayUntil) return `${prefix}: ${displayLord}`;

  if (code === 'hinglish') {
    return `${prefix}: ${displayLord}, ${displayUntil} tak`;
  }
  if (code === 'hi') {
    return `${prefix}: ${displayLord}, ${displayUntil} तक`;
  }
  return `${prefix}: ${displayLord}, until ${displayUntil}`;
}

export function getDayVerdictLabel(
  status: 'good' | 'prepare' | 'careful',
  lang?: LanguageCode | null
): string {
  const code = normalizeLanguageCode(lang);
  if (status === 'good') {
    return code === 'hi' ? 'अच्छा समय' : code === 'en' ? 'Good time' : 'Achha samay';
  }
  if (status === 'careful') {
    return code === 'hi' ? 'संभलकर' : code === 'en' ? 'Be careful' : 'Sambhal kar';
  }
  return code === 'hi' ? 'तैयारी' : code === 'en' ? 'Prepare' : 'Taiyaari';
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

const SHORT_MONTHS_BY_LANG: Record<LanguageCode, readonly string[]> = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  hinglish: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  hi: ['जन', 'फ़र', 'मार्च', 'अप्रै', 'मई', 'जून', 'जुल', 'अग', 'सित', 'अक्टू', 'नवं', 'दिस'],
};

const LONG_MONTHS_BY_LANG: Record<LanguageCode, readonly string[]> = {
  en: [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ],
  hinglish: [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ],
  hi: [
    'जनवरी',
    'फ़रवरी',
    'मार्च',
    'अप्रैल',
    'मई',
    'जून',
    'जुलाई',
    'अगस्त',
    'सितंबर',
    'अक्टूबर',
    'नवंबर',
    'दिसंबर',
  ],
};

export function formatLocalizedMonth(
  monthIndex: number,
  lang?: LanguageCode | null,
  style: 'short' | 'long' = 'short'
): string {
  const code = normalizeLanguageCode(lang);
  const idx = ((monthIndex % 12) + 12) % 12;
  return style === 'long' ? LONG_MONTHS_BY_LANG[code][idx] : SHORT_MONTHS_BY_LANG[code][idx];
}

const PLANET_NAMES_HI: Record<string, string> = {
  sun: 'सूर्य',
  moon: 'चंद्र',
  mars: 'मंगल',
  mercury: 'बुध',
  jupiter: 'गुरु',
  venus: 'शुक्र',
  saturn: 'शनि',
  rahu: 'राहु',
  ketu: 'केतु',
};

const SIGN_NAMES_HI: Record<string, string> = {
  aries: 'मेष',
  taurus: 'वृषभ',
  gemini: 'मिथुन',
  cancer: 'कर्क',
  leo: 'सिंह',
  virgo: 'कन्या',
  libra: 'तुला',
  scorpio: 'वृश्चिक',
  sagittarius: 'धनु',
  capricorn: 'मकर',
  aquarius: 'कुंभ',
  pisces: 'मीन',
};

export function localizePlanetName(planet: string, lang?: LanguageCode | null): string {
  const code = normalizeLanguageCode(lang);
  if (code !== 'hi') return planet;
  const hit = PLANET_NAMES_HI[planet.trim().toLowerCase()];
  return hit ?? planet;
}

export function localizeSignName(sign: string, lang?: LanguageCode | null): string {
  const code = normalizeLanguageCode(lang);
  if (code !== 'hi') return sign;
  const hit = SIGN_NAMES_HI[sign.trim().toLowerCase()];
  return hit ?? sign;
}

/**
 * Translates English month tokens (e.g. "Dec 2026", "January", "Mar-Jun") to Devanagari when lang === 'hi'.
 */
export function localizeDateString(raw: string, lang?: LanguageCode | null): string {
  const code = normalizeLanguageCode(lang);
  if (!raw || code !== 'hi') return raw;
  let out = raw;
  const pairs: Array<[RegExp, string]> = [
    [/\bJanuary\b/gi, 'जनवरी'],
    [/\bFebruary\b/gi, 'फ़रवरी'],
    [/\bMarch\b/gi, 'मार्च'],
    [/\bApril\b/gi, 'अप्रैल'],
    [/\bMay\b/gi, 'मई'],
    [/\bJune\b/gi, 'जून'],
    [/\bJuly\b/gi, 'जुलाई'],
    [/\bAugust\b/gi, 'अगस्त'],
    [/\bSeptember\b/gi, 'सितंबर'],
    [/\bOctober\b/gi, 'अक्टूबर'],
    [/\bNovember\b/gi, 'नवंबर'],
    [/\bDecember\b/gi, 'दिसंबर'],
    [/\bJan\b/gi, 'जन'],
    [/\bFeb\b/gi, 'फ़र'],
    [/\bMar\b/gi, 'मार्च'],
    [/\bApr\b/gi, 'अप्रै'],
    [/\bJun\b/gi, 'जून'],
    [/\bJul\b/gi, 'जुल'],
    [/\bAug\b/gi, 'अग'],
    [/\bSep(?:t)?\b/gi, 'सित'],
    [/\bOct\b/gi, 'अक्टू'],
    [/\bNov\b/gi, 'नवं'],
    [/\bDec\b/gi, 'दिस'],
  ];
  for (const [re, repl] of pairs) {
    out = out.replace(re, repl);
  }
  return out;
}

export interface AppCopy {
  // Shared
  back: string;
  you: string;
  family: string;
  openProfileAria: string;
  active: string;
  unlocked: string;
  notNow: string;

  // Ask tab labels
  askChartBasis: string;
  askNextQuestions: string;

  // Reports hub & views
  reportsEyebrow: string;
  reportsHubTitle: string;
  reportsHubSub: string;
  reportsYearlyHeading: string;
  reportsMonthlyHeading: string;
  reportsDailyHeading: string;
  reportsCoupleHeading: string;
  reportsAddFamilyChip: string;
  reportsAnnualEyebrow: string;
  reportsMonthlyEyebrow: string;
  reportsDailyEyebrow: string;
  reportsCoupleEyebrow: string;
  reportsPreviewFreeYearly: string;
  reportsPreviewFreeCouple: string;
  reportsThisMonthFreeNextPlus: string;
  reportsFreeForever: string;
  reportsYearlyCardTitle: string;
  reportsYearlyCardSub: string;
  reportsMonthlyCardTitle: string;
  reportsMonthlyCardSub: string;
  reportsDailyCardFallbackTitle: string;
  reportsDailyCardFallbackSub: string;
  reportsCoupleCardTitleWithPartner: string;
  reportsCoupleCardTitleNoPartner: string;
  reportsCoupleCardSubWithPartner: string;
  reportsCoupleCardSubNoPartner: string;
  reportsRemindersHeading: string;
  reportsReminderDaily: string;
  reportsReminderEvening: string;
  reportsReminderMonthly: string;
  reportsReminderYearly: string;
  reportsLoadingYearly: string;
  reportsLoadingMonthly: string;
  reportsLoadingDaily: string;
  reportsYearInOneLine: string;
  reportsYearAtAGlance: string;
  reportsQuarterByQuarter: string;
  reportsYearlyLockedQuarterHint: string;
  reportsUnlockYearlyBtn: string;
  reportsUnlockingBtn: string;
  reportsThemeOfYear: string;
  reportsDecisionCalendarHeading: string;
  reportsDashaAndTransits: string;
  reportsMainPeriodLabel: string;
  reportsSubPeriodLabel: string;
  reportsMahadashaWord: string;
  reportsAntardashaWord: string;
  reportsAll8AreasHeading: string;
  reportsYearlyLockedAreaHint: string;
  reportsBestMonthsLabel: string;
  reportsCarefulMonthsLabel: string;
  reportsDoLabel: string;
  reportsDontLabel: string;
  reportsMarkCalendarLabel: string;
  reportsMonthByMonthHeading: string;
  reportsYearlyLockedMonthHint: string;
  reportsFocusLabel: string;
  reportsOpportunityLabel: string;
  reportsCautionLabel: string;
  reportsPrioritiesHeading: string;
  reportsThisMonthTab: string;
  reportsNextMonthTab: string;
  reportsNextMonthLockedTitle: string;
  reportsNextMonthLockedBody: string;
  reportsUnlockWithPlusBtn: string;
  reportsScorecardByArea: string;
  reportsKeyDatesCalendar: string;
  reportsGoalsForMonth: string;
  reportsLastMonthReview: string;
  reportsEveningsMatched: string;
  reportsEveningLogHint: string;
  reportsDoToday: string;
  reportsAvoidToday: string;
  reportsTodayByArea: string;
  reportsEveningCheckInTitle: string;
  reportsEveningCheckInSub: string;
  reportsMatchedBtn: string;
  reportsNotReallyBtn: string;
  reportsCheckInSavedMatched: string;
  reportsCheckInSavedOther: string;
  reportsCheckInSaveError: string;

  // Legacy ReportOverlay + ReportPreviewOverlay
  reportFallbackTitle: string;
  reportTapDay: string;
  reportDayGood: string;
  reportDayPrepare: string;
  reportDayNeutral: string;
  reportTapMonth: string;
  reportLegendReflect: string;
  reportLegendBuild: string;
  reportLegendCommit: string;
  reportLegendMove: string;
  reportGoodDayLegend: string;
  reportPrepareFirstLegend: string;
  reportWeekdays: readonly string[];
  previewOverlayTitle: string;
  previewComputing: string;
  previewWhatsInside: string;
  previewLiveSampleBadge: string;
  previewFullReportTitle: string;
  previewOneTimeNote: string;
  previewUnlockBtn: string;

  // Plans & Paywall Overlay
  plansOverlayTitle: string;
  packsOverlayTitle: string;
  plansTestModeBanner: string;
  plansYourBalance: string;
  plansFreeAvailable: string;
  plansFreeUsed: string;
  plansCheckoutNote: string;
  plansTabQuestions: string;
  plansTabReports: string;
  plansTabPlans: string;
  plansMostPickedBadge: string;
  plansPerMonth: string;
  plansOneTime: string;
  plansRenewsMonthly: string;
  plansFreeBookCall: string;
  plansActiveCheck: string;
  plansOpeningCheckout: string;
  plansUnlocking: string;
  plansSubscribeCta: string;
  plansPayCta: string;
  plansUnlockCta: string;
  plansExtraMemberTitle: string;
  plansExtraMemberSub: string;
  plansAddExtraBtn: string;
  plansAddingBtn: string;
  plansUnlockedToast: string;
  plansTierFree: string;
  plansTierPlus: string;
  plansTierFamily: string;
  plansWelcomeActiveEyebrow: string;
  plansWelcomePlusTopbar: string;
  plansWelcomeFamilyTopbar: string;
  plansWelcomePlusTitle: string;
  plansWelcomeFamilyTitle: string;
  plansWelcomeSub: string;
  plansWelcomePlusBullets: readonly string[];
  plansWelcomeFamilyBullets: readonly string[];
  plansWelcomeAskBtn: string;
  plansWelcomeReportsPlusBtn: string;
  plansWelcomeReportsFamilyBtn: string;
  plansWelcomeAddFamilyBtn: string;
  plansLegalTerms: string;
  plansLegalPrivacy: string;
  plansLegalRefund: string;
  plansLegalContact: string;

  // Family Overlay
  familyOverlayTitle: string;
  familyAddTitle: string;
  familyCoupleTitle: string;
  familySlotsEyebrow: string;
  familySlotsUsed: string;
  familyOneIncluded: string;
  familySlotsSub: string;
  familyUpgradeSlotsBtn: string;
  familyAddMemberBtn: string;
  familyCooldownNotice: string;
  familyMembersHeading: string;
  familyCoupleMatchBtn: string;
  familyAskForMemberBtn: string;
  familyConfirmRemoveBtn: string;
  familyRemoveBtn: string;
  familyEmptyTitle: string;
  familyEmptySub: string;
  familyNext15Title: string;
  familyNext15Sub: string;
  familyTogetherRowLabel: string;
  familyBestDaysTogether: string;
  familyRelationLabel: string;
  familyNameLabel: string;
  familyNamePlaceholder: string;
  familyBirthDateLabel: string;
  familyBirthTimeLabel: string;
  familyTimeUnknownLabel: string;
  familyBirthPlaceLabel: string;
  familyPermissionLabel: string;
  familyUpgradeCta: string;
  familySaveMemberBtn: string;
  familySavingBtn: string;
  familyErrEnterName: string;
  familyErrEnterDob: string;
  familyErrSelectPlace: string;
  familyErrTickConsent: string;
  familyLoadingCouple: string;
  familyGunaSuffix: string;
  familyAskAboutUsBtn: string;
  familyAskAboutUsPrompt: string;
  familyGunaPlainHeading: string;
  familyStrengthsHeading: string;
  familyWatchPointsHeading: string;
  familySharedWindowsHeading: string;
  familyUnlockCoupleBtn: string;
  familyCoupleLoadError: string;
  familyAddedToast: string;
  familyMenuRowTitle: string;
  familyMenuRowSubCount: string;
  familyMenuRowSubEmpty: string;
  familyRelations: Record<'partner' | 'mother' | 'father' | 'child' | 'sibling' | 'other', string>;

  // Disha 90-day timeline
  dishaMapSummary: string;
}

export const APP_COPY: Record<LanguageCode, AppCopy> = {
  en: {
    back: 'Back',
    you: 'You',
    family: 'Family',
    openProfileAria: 'Open profile',
    active: 'Active',
    unlocked: 'Included',
    notNow: 'Not now',

    askChartBasis: 'Chart basis',
    askNextQuestions: 'Next questions',

    reportsEyebrow: 'Reports · Daily · Monthly · Yearly · Couple',
    reportsHubTitle: 'Your reports',
    reportsHubSub: 'Your daily note, monthly review, yearly map, and couple reading from your birth chart.',
    reportsYearlyHeading: '{year} Yearly Report',
    reportsMonthlyHeading: 'Monthly Review',
    reportsDailyHeading: 'Daily Report',
    reportsCoupleHeading: 'Couple Report',
    reportsAddFamilyChip: '+ Family',
    reportsAnnualEyebrow: 'Annual Plan',
    reportsMonthlyEyebrow: 'Monthly Review',
    reportsDailyEyebrow: 'Daily Check-in',
    reportsCoupleEyebrow: 'Us two',
    reportsPreviewFreeYearly: 'Preview free · Full ₹399',
    reportsPreviewFreeCouple: 'Preview free · Full ₹499',
    reportsThisMonthFreeNextPlus: 'This month free · Next in Plus',
    reportsFreeForever: 'Free forever',
    reportsYearlyCardTitle: '{year} Yearly Road & What to do when',
    reportsYearlyCardSub: 'Your 12-month timing curve, biggest planetary shift, and best months for Career, Love, and Money.',
    reportsMonthlyCardTitle: 'Monthly Scorecard & Key Dates',
    reportsMonthlyCardSub: 'Scorecard across all 5 areas, key-dates calendar, 3 monthly goals, and last month review.',
    reportsDailyCardFallbackTitle: "Today's Daily Report",
    reportsDailyCardFallbackSub: "Today's timing, Do and Avoid, breakdown by area, and evening check-in.",
    reportsCoupleCardTitleWithPartner: 'Us two · Compatibility & shared windows',
    reportsCoupleCardTitleNoPartner: 'Add your partner to see Us two',
    reportsCoupleCardSubWithPartner: 'Plain-language compatibility breakdown, strengths, watch points, and good months together.',
    reportsCoupleCardSubNoPartner: 'Add your partner or spouse in Family to view compatibility and shared timing windows.',
    reportsRemindersHeading: 'Report reminders',
    reportsReminderDaily: 'Daily morning report (7:30 AM)',
    reportsReminderEvening: 'Evening check-in prompt (8:00 PM)',
    reportsReminderMonthly: 'Monthly review on the 1st',
    reportsReminderYearly: 'Major yearly shift alerts',
    reportsLoadingYearly: 'Loading {year} report...',
    reportsLoadingMonthly: 'Loading monthly review...',
    reportsLoadingDaily: "Loading today's report...",
    reportsYearInOneLine: '{year} in one line',
    reportsYearAtAGlance: '{year} at a glance',
    reportsQuarterByQuarter: 'What to do when',
    reportsYearlyLockedQuarterHint: 'Get the full Yearly Report (₹399) to read exact timing for this quarter.',
    reportsUnlockYearlyBtn: 'Unlock full {year} Yearly Report · ₹{price}',
    reportsUnlockingBtn: 'Opening...',
    reportsThemeOfYear: 'Main shift of the year',
    reportsDecisionCalendarHeading: 'Best months by area',
    reportsDashaAndTransits: 'Dasha and transits',
    reportsMainPeriodLabel: 'Main period: ',
    reportsSubPeriodLabel: 'Sub-period: ',
    reportsMahadashaWord: 'Mahadasha',
    reportsAntardashaWord: 'Antardasha',
    reportsAll8AreasHeading: 'All 8 life areas in detail',
    reportsYearlyLockedAreaHint: "Get the full {year} report (₹{price}) for {area}'s full months, steps, and key dates.",
    reportsBestMonthsLabel: 'Best months: ',
    reportsCarefulMonthsLabel: 'Be careful in: ',
    reportsDoLabel: 'Do:',
    reportsDontLabel: 'Avoid: ',
    reportsMarkCalendarLabel: 'Mark on calendar: ',
    reportsMonthByMonthHeading: '{year} month by month (12 months)',
    reportsYearlyLockedMonthHint: 'Get the full Yearly Report to view this month.',
    reportsFocusLabel: 'Focus: ',
    reportsOpportunityLabel: 'Opportunity: ',
    reportsCautionLabel: 'Watch out: ',
    reportsPrioritiesHeading: 'Your 3 priorities for {year}',
    reportsThisMonthTab: 'This month (Free)',
    reportsNextMonthTab: 'Next month (Plus)',
    reportsNextMonthLockedTitle: '{month}: Next month preview is locked',
    reportsNextMonthLockedBody: 'Get Plus (₹299/month) or Family (₹599/month) to read next month’s scorecard, key dates, and 3 goals ahead of time.',
    reportsUnlockWithPlusBtn: 'Unlock with Plus · ₹299/month',
    reportsScorecardByArea: '{month}: Scorecard by area',
    reportsKeyDatesCalendar: 'Key dates calendar',
    reportsGoalsForMonth: '3 goals for this month',
    reportsLastMonthReview: 'Last month review ({month})',
    reportsEveningsMatched: '{matched}/{total} evenings matched',
    reportsEveningLogHint: 'Tap Matched or Not really in your Daily Report each evening to build your accuracy log.',
    reportsDoToday: 'Do today',
    reportsAvoidToday: 'Avoid today',
    reportsTodayByArea: 'Today by area',
    reportsEveningCheckInTitle: 'Evening check-in: did today match?',
    reportsEveningCheckInSub: 'Saved per day and rolled into your Monthly Review.',
    reportsMatchedBtn: 'Matched',
    reportsNotReallyBtn: 'Not really',
    reportsCheckInSavedMatched: 'Saved. Today matched your timing note.',
    reportsCheckInSavedOther: 'Saved. Noted for your monthly review.',
    reportsCheckInSaveError: 'Could not save your check-in right now.',

    reportFallbackTitle: 'Report',
    reportTapDay: 'Tap a day.',
    reportDayGood: '{date}: good day for this. Go ahead.',
    reportDayPrepare: '{date}: prepare first, decide a day later.',
    reportDayNeutral: '{date}: steady day. Nothing in the way.',
    reportTapMonth: 'Tap a month to see what to do.',
    reportLegendReflect: 'Reflect',
    reportLegendBuild: 'Build',
    reportLegendCommit: 'Commit',
    reportLegendMove: 'Move',
    reportGoodDayLegend: 'Good day',
    reportPrepareFirstLegend: 'Prepare first',
    reportWeekdays: ['M', 'T', 'W', 'T', 'F', 'S', 'S'],
    previewOverlayTitle: 'Your personal timing report',
    previewComputing: 'Reading your birth chart sample…',
    previewWhatsInside: 'What is inside',
    previewLiveSampleBadge: 'Live sample from your chart',
    previewFullReportTitle: 'Full personal report',
    previewOneTimeNote: 'One-time payment. No recurring charges.',
    previewUnlockBtn: 'Unlock full report · {price}',

    plansOverlayTitle: 'Plans & packs',
    packsOverlayTitle: 'Packs & reports',
    plansTestModeBanner: 'TEST MODE: no real money',
    plansYourBalance: 'Your balance',
    plansFreeAvailable: '1 free question available',
    plansFreeUsed: 'Your free question is used. Pick a pack below.',
    plansCheckoutNote: 'One-time packs & reports · Paid via Razorpay',
    plansTabQuestions: 'Questions',
    plansTabReports: 'Reports',
    plansTabPlans: 'Plans',
    plansMostPickedBadge: 'Most picked',
    plansPerMonth: '/month',
    plansOneTime: 'one-time',
    plansRenewsMonthly: 'Renews on your purchase date every month · Cancel anytime',
    plansFreeBookCall: 'Book call · ₹1,000',
    plansActiveCheck: 'Active ✓',
    plansOpeningCheckout: 'Opening checkout…',
    plansUnlocking: 'Unlocking…',
    plansSubscribeCta: 'Subscribe · ₹{price}/month',
    plansPayCta: 'Pay ₹{price}',
    plansUnlockCta: 'Unlock · ₹{price}',
    plansExtraMemberTitle: '+ ₹99/month per extra member (add-on to Family)',
    plansExtraMemberSub: 'Add extra family profiles up to 6 total.',
    plansAddExtraBtn: '+ Add ₹99/mo',
    plansAddingBtn: 'Adding…',
    plansUnlockedToast: 'Done. Your purchase is active.',
    plansTierFree: 'Free',
    plansTierPlus: 'Plus',
    plansTierFamily: 'Family',
    plansWelcomeActiveEyebrow: 'Subscription active',
    plansWelcomePlusTopbar: 'Welcome to Plus',
    plansWelcomeFamilyTopbar: 'Welcome to Family',
    plansWelcomePlusTitle: 'Welcome to Divyantar Plus',
    plansWelcomeFamilyTitle: 'Welcome to Divyantar Family',
    plansWelcomeSub: 'Your first month’s question credits and reports are ready right now.',
    plansWelcomePlusBullets: [
      '12 monthly questions on your birth chart',
      'Full 90-day Disha timing map',
      'Full Monthly report with next-month preview',
      'Renews on your purchase date every month · Cancel anytime',
    ],
    plansWelcomeFamilyBullets: [
      '40 shared monthly questions across all saved profiles',
      'You + 3 family member profiles included (add more up to 6)',
      'Full 90-day Disha timing maps for everyone',
      'Full Monthly report with next-month preview',
      'Full Couple compatibility report included',
    ],
    plansWelcomeAskBtn: 'Ask a question',
    plansWelcomeReportsPlusBtn: 'Open Yearly & Monthly reports',
    plansWelcomeReportsFamilyBtn: 'Open Couple & Monthly reports',
    plansWelcomeAddFamilyBtn: 'Add family member',
    plansLegalTerms: 'Terms',
    plansLegalPrivacy: 'Privacy',
    plansLegalRefund: 'Refunds',
    plansLegalContact: 'Contact',

    familyOverlayTitle: 'Family',
    familyAddTitle: 'Add family member',
    familyCoupleTitle: 'Us two · Compatibility (/36)',
    familySlotsEyebrow: 'Family slots',
    familySlotsUsed: '{used} / {max} slots used',
    familyOneIncluded: '1 family member included',
    familySlotsSub: 'Free = 1 member · Family plan = You + 3 · Extra ₹99/month (max 6).',
    familyUpgradeSlotsBtn: 'Upgrade slots',
    familyAddMemberBtn: '+ Add member',
    familyCooldownNotice: '{count} removed slot(s) in 30-day cooldown (reusable after {date}).',
    familyMembersHeading: 'Your family',
    familyCoupleMatchBtn: 'Us two · Couple match (/36)',
    familyAskForMemberBtn: 'Ask for {name}',
    familyConfirmRemoveBtn: 'Confirm remove (30d cooldown)',
    familyRemoveBtn: 'Remove',
    familyEmptyTitle: 'Add your first family member free',
    familyEmptySub: 'Add your partner, parent, or child to see 15-day timing strips, Together days, and couple compatibility.',
    familyNext15Title: 'Next 15 days: Family & Together strip',
    familyNext15Sub: 'The Together row turns green only when every member has a good day.',
    familyTogetherRowLabel: 'Together (all green)',
    familyBestDaysTogether: 'Best days together',
    familyRelationLabel: 'Relation',
    familyNameLabel: 'Name',
    familyNamePlaceholder: 'e.g. Riya',
    familyBirthDateLabel: 'Birth date (DD/MM/YYYY)',
    familyBirthTimeLabel: 'Birth time (leave blank if unsure)',
    familyTimeUnknownLabel: 'Time unknown',
    familyBirthPlaceLabel: 'Birth place',
    familyPermissionLabel: 'I have their permission to add their birth details. Birth details lock 24 hours after saving.',
    familyUpgradeCta: 'Upgrade to Family (₹599/month) or add an extra member (₹99/month)',
    familySaveMemberBtn: 'Save member',
    familySavingBtn: 'Saving...',
    familyErrEnterName: 'Please enter their name.',
    familyErrEnterDob: 'Enter birth date as DD/MM/YYYY.',
    familyErrSelectPlace: 'Please select a birth place from suggestions.',
    familyErrTickConsent: 'Please tick the permission checkbox before adding.',
    familyLoadingCouple: 'Calculating compatibility from both birth charts...',
    familyGunaSuffix: '/ {max} points',
    familyAskAboutUsBtn: 'Ask about us (reads both charts)',
    familyAskAboutUsPrompt: 'How do the next 12 months look for {owner} and {partner} together?',
    familyGunaPlainHeading: 'Compatibility in plain language',
    familyStrengthsHeading: 'Strengths',
    familyWatchPointsHeading: 'Watch points',
    familySharedWindowsHeading: 'Shared windows together',
    familyUnlockCoupleBtn: 'Unlock full Couple Report · ₹{price} (or included in Family)',
    familyCoupleLoadError: 'Could not load compatibility right now.',
    familyAddedToast: '{name} added to your Family.',
    familyMenuRowTitle: 'Family & Couple',
    familyMenuRowSubCount: '{count} saved · Add spouse or family members',
    familyMenuRowSubEmpty: 'Add spouse, parents or kids (1 free)',
    familyRelations: {
      partner: 'Partner / Spouse',
      mother: 'Mother',
      father: 'Father',
      child: 'Child',
      sibling: 'Sibling',
      other: 'Other',
    },

    dishaMapSummary: '90-day timing map ({good} Good time · {careful} Be careful)',
  },
  hinglish: {
    back: 'Wapas',
    you: 'Aap',
    family: 'Parivaar',
    openProfileAria: 'Profile kholein',
    active: 'Active',
    unlocked: 'Khula hua',
    notNow: 'Abhi nahi',

    askChartBasis: 'Kundli aadhar',
    askNextQuestions: 'Aage ke sawaal',

    reportsEyebrow: 'Reports · Roz · Mahina · Saal · Couple',
    reportsHubTitle: 'Aapki timing reports',
    reportsHubSub: 'Roz ka note, monthly review, saal ka naksha aur couple report aapke birth chart se.',
    reportsYearlyHeading: '{year} ka Yearly Report',
    reportsMonthlyHeading: 'Monthly Review',
    reportsDailyHeading: 'Aaj ka Daily Report',
    reportsCoupleHeading: 'Hum dono · Couple Report',
    reportsAddFamilyChip: '+ Parivaar',
    reportsAnnualEyebrow: 'Saal ka Plan',
    reportsMonthlyEyebrow: 'Monthly Review',
    reportsDailyEyebrow: 'Roz ka Check-in',
    reportsCoupleEyebrow: 'Hum dono',
    reportsPreviewFreeYearly: 'Preview free · Poora ₹399',
    reportsPreviewFreeCouple: 'Preview free · Poora ₹499',
    reportsThisMonthFreeNextPlus: 'Is mahine free · Agla Plus mein',
    reportsFreeForever: 'Hamesha free',
    reportsYearlyCardTitle: '{year} ka naksha aur Kab kya karein',
    reportsYearlyCardSub: '12 mahinon ka timing curve, saal ka bada badlaav aur Career, Rishte aur Paise ke best mahine.',
    reportsMonthlyCardTitle: 'Monthly Scorecard aur Khaas Dates',
    reportsMonthlyCardSub: '5 areas ka scorecard, khaas dates ka calendar, 3 monthly goals aur pichhle mahine ka review.',
    reportsDailyCardFallbackTitle: 'Aaj ka Daily Report',
    reportsDailyCardFallbackSub: 'Aaj ka haal, kya karein aur kya taalein, area wise note aur shaam ka check-in.',
    reportsCoupleCardTitleWithPartner: 'Hum dono · Guna Milan aur saath ka samay',
    reportsCoupleCardTitleNoPartner: 'Hum dono dekhne ke liye partner add karein',
    reportsCoupleCardSubWithPartner: 'Aasan bhasha mein Guna Milan, strengths, dhyan rakhne ki baatein aur saath ke achhe mahine.',
    reportsCoupleCardSubNoPartner: 'Partner ki birth details Parivaar mein add karein, phir Guna Milan aur shared timing dikhegi.',
    reportsRemindersHeading: 'Report reminders',
    reportsReminderDaily: 'Subah ka daily report (7:30 AM)',
    reportsReminderEvening: 'Shaam ka check-in (8:00 PM)',
    reportsReminderMonthly: 'Har mahine ki 1 tareekh ko monthly review',
    reportsReminderYearly: 'Saal ke bade shift ke alerts',
    reportsLoadingYearly: '{year} ka report load ho raha hai...',
    reportsLoadingMonthly: 'Monthly review load ho raha hai...',
    reportsLoadingDaily: 'Aaj ka report load ho raha hai...',
    reportsYearInOneLine: '{year} ek line mein',
    reportsYearAtAGlance: '{year} ek nazar mein',
    reportsQuarterByQuarter: 'Quarter by quarter · Kab kya karein',
    reportsYearlyLockedQuarterHint: 'Is quarter ki poori guide dekhne ke liye Yearly Report (₹399) lein.',
    reportsUnlockYearlyBtn: 'Poora {year} Yearly Report unlock karein · ₹{price}',
    reportsUnlockingBtn: 'Khul raha hai...',
    reportsThemeOfYear: 'Saal ka mukhya badlaav',
    reportsDecisionCalendarHeading: 'Har area ke best mahine',
    reportsDashaAndTransits: 'Dasha aur Transits',
    reportsMainPeriodLabel: 'Main dasha: ',
    reportsSubPeriodLabel: 'Sub-period: ',
    reportsMahadashaWord: 'Mahadasha',
    reportsAntardashaWord: 'Antardasha',
    reportsAll8AreasHeading: 'Sabhi 8 life areas ka detail',
    reportsYearlyLockedAreaHint: '{area} ke best mahine, steps aur khaas dates dekhne ke liye poora {year} report (₹{price}) lein.',
    reportsBestMonthsLabel: 'Best mahine: ',
    reportsCarefulMonthsLabel: 'Sambhal kar chalne ke mahine: ',
    reportsDoLabel: 'Kya karein:',
    reportsDontLabel: 'Kya taalein: ',
    reportsMarkCalendarLabel: 'Calendar par note karein: ',
    reportsMonthByMonthHeading: '{year} mahina-dar-mahina (12 mahine)',
    reportsYearlyLockedMonthHint: 'Is mahine ka detail dekhne ke liye poora Yearly Report lein.',
    reportsFocusLabel: 'Focus: ',
    reportsOpportunityLabel: 'Mauka: ',
    reportsCautionLabel: 'Dhyan rakhein: ',
    reportsPrioritiesHeading: '{year} ke liye aapki 3 priorities',
    reportsThisMonthTab: 'Is mahine (Free)',
    reportsNextMonthTab: 'Agla mahina (Plus)',
    reportsNextMonthLockedTitle: '{month}: Agle mahine ka preview band hai',
    reportsNextMonthLockedBody: 'Plus (₹299/mahina) ya Family (₹599/mahina) ke saath agle mahine ka scorecard, khaas dates aur 3 goals pehle se dekhein.',
    reportsUnlockWithPlusBtn: 'Plus se unlock karein · ₹299/mahina',
    reportsScorecardByArea: '{month}: Area ke hisaab se scorecard',
    reportsKeyDatesCalendar: 'Khaas dates ka calendar',
    reportsGoalsForMonth: 'Is mahine ke 3 goals',
    reportsLastMonthReview: 'Pichhle mahine ka review ({month})',
    reportsEveningsMatched: '{matched}/{total} shaam match hui',
    reportsEveningLogHint: 'Har shaam Daily Report mein Match hua ya Khaas nahi tap karein, aapka accuracy log banta jayega.',
    reportsDoToday: 'Aaj karein',
    reportsAvoidToday: 'Aaj taalein',
    reportsTodayByArea: 'Aaj ka din area ke hisaab se',
    reportsEveningCheckInTitle: 'Shaam ka check-in: kya aaj ka note match hua?',
    reportsEveningCheckInSub: 'Har din save hota hai aur Monthly Review mein dikhta hai.',
    reportsMatchedBtn: 'Match hua',
    reportsNotReallyBtn: 'Khaas nahi',
    reportsCheckInSavedMatched: 'Save ho gaya. Aaj ka din timing note se match hua.',
    reportsCheckInSavedOther: 'Save ho gaya. Monthly review ke liye note kar liya.',
    reportsCheckInSaveError: 'Abhi check-in save nahi ho paya.',

    reportFallbackTitle: 'Report',
    reportTapDay: 'Kisi din par tap karein.',
    reportDayGood: '{date}: is kaam ke liye achha din hai. Aage badhein.',
    reportDayPrepare: '{date}: pehle taiyaari karein, faisla agle din lein.',
    reportDayNeutral: '{date}: theek-thaak din hai. Koi rukawat nahi.',
    reportTapMonth: 'Kisi mahine par tap karein.',
    reportLegendReflect: 'Sochein',
    reportLegendBuild: 'Banayein',
    reportLegendCommit: 'Pakka karein',
    reportLegendMove: 'Aage badhein',
    reportGoodDayLegend: 'Achha din',
    reportPrepareFirstLegend: 'Pehle taiyaari',
    reportWeekdays: ['M', 'T', 'W', 'T', 'F', 'S', 'S'],
    previewOverlayTitle: 'Aapki personal timing report',
    previewComputing: 'Aapke chart se sample ban raha hai…',
    previewWhatsInside: 'Is report mein kya hai',
    previewLiveSampleBadge: 'Aapke chart se live sample',
    previewFullReportTitle: 'Poori personal report',
    previewOneTimeNote: 'Ek baar payment. Koi extra charge nahi.',
    previewUnlockBtn: 'Poori report unlock karein · {price}',

    plansOverlayTitle: 'Plans aur Packs',
    packsOverlayTitle: 'Packs aur Reports',
    plansTestModeBanner: 'TEST MODE: asli paise nahi katenge',
    plansYourBalance: 'Aapka balance',
    plansFreeAvailable: '1 free sawaal bacha hai',
    plansFreeUsed: 'Aapka free sawaal use ho gaya. Neeche se pack chunein.',
    plansCheckoutNote: 'One-time packs aur reports · Razorpay se payment',
    plansTabQuestions: 'Sawaal',
    plansTabReports: 'Reports',
    plansTabPlans: 'Plans',
    plansMostPickedBadge: 'Sabse zyada liya',
    plansPerMonth: '/mahina',
    plansOneTime: 'ek baar',
    plansRenewsMonthly: 'Har mahine kharidne ki tareekh par renew hoga · Kabhi bhi cancel karein',
    plansFreeBookCall: 'Call book karein · ₹1,000',
    plansActiveCheck: 'Active ✓',
    plansOpeningCheckout: 'Checkout khul raha hai…',
    plansUnlocking: 'Khul raha hai…',
    plansSubscribeCta: 'Subscribe karein · ₹{price}/mahina',
    plansPayCta: 'Pay ₹{price}',
    plansUnlockCta: 'Unlock karein · ₹{price}',
    plansExtraMemberTitle: '+ ₹99/mahina har extra member ke liye (Family add-on)',
    plansExtraMemberSub: 'Total 6 parivaar members tak add kar sakte hain.',
    plansAddExtraBtn: '+ ₹99/mo jodein',
    plansAddingBtn: 'Jod rahe hain…',
    plansUnlockedToast: 'Ho gaya. Aapka plan active hai.',
    plansTierFree: 'Free',
    plansTierPlus: 'Plus',
    plansTierFamily: 'Family',
    plansWelcomeActiveEyebrow: 'Subscription active hai',
    plansWelcomePlusTopbar: 'Plus mein swagat hai',
    plansWelcomeFamilyTopbar: 'Family mein swagat hai',
    plansWelcomePlusTitle: 'Divyantar Plus mein aapka swagat hai',
    plansWelcomeFamilyTitle: 'Divyantar Family mein aapka swagat hai',
    plansWelcomeSub: 'Aapke pehle mahine ke sawaal aur reports abhi taiyaar hain.',
    plansWelcomePlusBullets: [
      'Aapki kundli par har mahine 12 sawaal',
      'Poora 90 din ka Disha timing map',
      'Agle mahine ke preview ke saath Monthly report',
      'Har mahine kharidne ki tareekh par renew · Kabhi bhi cancel karein',
    ],
    plansWelcomeFamilyBullets: [
      'Sabhi saved profiles ke liye har mahine 40 shared sawaal',
      'Aap + 3 parivaar members shamil (total 6 tak badha sakte hain)',
      'Sabke liye 90 din ke Disha timing maps',
      'Agle mahine ke preview ke saath Monthly report',
      'Poori Couple compatibility report shamil',
    ],
    plansWelcomeAskBtn: 'Sawaal poochhein',
    plansWelcomeReportsPlusBtn: 'Yearly aur Monthly reports kholein',
    plansWelcomeReportsFamilyBtn: 'Couple aur Monthly reports kholein',
    plansWelcomeAddFamilyBtn: 'Parivaar member jodein',
    plansLegalTerms: 'Terms',
    plansLegalPrivacy: 'Privacy',
    plansLegalRefund: 'Refunds',
    plansLegalContact: 'Contact',

    familyOverlayTitle: 'Parivaar',
    familyAddTitle: 'Naya member jodein',
    familyCoupleTitle: 'Hum dono · Guna Milan (/36)',
    familySlotsEyebrow: 'Parivaar slots',
    familySlotsUsed: '{used} / {max} slots use hue',
    familyOneIncluded: '1 parivaar member free shamil hai',
    familySlotsSub: 'Free = 1 member · Family plan = Aap + 3 · Extra ₹99/mahina (max 6).',
    familyUpgradeSlotsBtn: 'Slots badhayein',
    familyAddMemberBtn: '+ Member jodein',
    familyCooldownNotice: '{count} hataye gaye slot 30-din cooldown mein hain ({date} ke baad dobara use honge).',
    familyMembersHeading: 'Aapka parivaar',
    familyCoupleMatchBtn: 'Hum dono · Couple match (/36)',
    familyAskForMemberBtn: '{name} ke liye poochhein',
    familyConfirmRemoveBtn: 'Hatana pakka karein (30 din)',
    familyRemoveBtn: 'Hatayein',
    familyEmptyTitle: 'Apna pehla parivaar member free jodein',
    familyEmptySub: 'Partner, parents ya bachche ko jodein aur 15-din ka strip, Together din aur Guna Milan dekhein.',
    familyNext15Title: 'Agle 15 din: Parivaar aur Together strip',
    familyNext15Sub: 'Together line tabhi hari hoti hai jab har member ka din achha ho.',
    familyTogetherRowLabel: 'Together (sabka achha din)',
    familyBestDaysTogether: 'Saath ke sabse achhe din',
    familyRelationLabel: 'Rishta',
    familyNameLabel: 'Naam',
    familyNamePlaceholder: 'jaise: Riya',
    familyBirthDateLabel: 'Janam tareekh (DD/MM/YYYY)',
    familyBirthTimeLabel: 'Janam samay (pata na ho toh khali chhodein)',
    familyTimeUnknownLabel: 'Samay pata nahi',
    familyBirthPlaceLabel: 'Janam sthaan',
    familyPermissionLabel: 'Mere paas unki birth details jodne ki permission hai. Save hone ke 24 ghante baad details lock ho jayengi.',
    familyUpgradeCta: 'Family plan (₹599/mahina) lein ya Extra member (₹99/mahina) jodein',
    familySaveMemberBtn: 'Member save karein',
    familySavingBtn: 'Save ho raha hai...',
    familyErrEnterName: 'Kripya unka naam likhein.',
    familyErrEnterDob: 'Janam tareekh DD/MM/YYYY format mein likhein.',
    familyErrSelectPlace: 'List mein se janam sthaan chunein.',
    familyErrTickConsent: 'Jodne se pehle permission box par tick karein.',
    familyLoadingCouple: 'Dono charts se Guna Milan calculate ho raha hai...',
    familyGunaSuffix: '/ {max} Guna',
    familyAskAboutUsBtn: 'Hum dono ke baare mein poochhein',
    familyAskAboutUsPrompt: 'Hum dono ({owner} aur {partner}) ka aane wala saal aur rishta kaisa rahega?',
    familyGunaPlainHeading: 'Guna Milan aasan bhasha mein',
    familyStrengthsHeading: 'Achhi baatein',
    familyWatchPointsHeading: 'Dhyan rakhein',
    familySharedWindowsHeading: 'Saath ke achhe mahine',
    familyUnlockCoupleBtn: 'Poori Couple Report unlock karein · ₹{price} (ya Family plan mein shamil)',
    familyCoupleLoadError: 'Abhi Guna Milan load nahi ho paya.',
    familyAddedToast: '{name} aapke Parivaar mein jud gaye.',
    familyMenuRowTitle: 'Parivaar aur Couple',
    familyMenuRowSubCount: '{count} saved · Spouse ya parivaar jodein',
    familyMenuRowSubEmpty: 'Spouse, parents ya bachchon ko jodein (1 free)',
    familyRelations: {
      partner: 'Partner / Spouse',
      mother: 'Maa',
      father: 'Pita',
      child: 'Bachcha',
      sibling: 'Bhai / Behen',
      other: 'Koi aur',
    },

    dishaMapSummary: '90-din ka naksha ({good} Achha samay · {careful} Sambhal kar)',
  },
  hi: {
    back: 'वापस',
    you: 'आप',
    family: 'परिवार',
    openProfileAria: 'प्रोफ़ाइल खोलें',
    active: 'सक्रिय',
    unlocked: 'खुला हुआ',
    notNow: 'अभी नहीं',

    askChartBasis: 'कुंडली आधार',
    askNextQuestions: 'आगे के सवाल',

    reportsEyebrow: 'रिपोर्ट्स · दैनिक · मासिक · वार्षिक · कपल',
    reportsHubTitle: 'आपकी रिपोर्ट्स',
    reportsHubSub: 'रोज़ का नोट, मासिक समीक्षा, वार्षिक नक्शा और कपल रिपोर्ट आपकी जन्म कुंडली के अनुसार।',
    reportsYearlyHeading: '{year} की वार्षिक रिपोर्ट',
    reportsMonthlyHeading: 'मासिक समीक्षा',
    reportsDailyHeading: 'आज की दैनिक रिपोर्ट',
    reportsCoupleHeading: 'हम दोनों · कपल रिपोर्ट',
    reportsAddFamilyChip: '+ परिवार',
    reportsAnnualEyebrow: 'वार्षिक योजना',
    reportsMonthlyEyebrow: 'मासिक समीक्षा',
    reportsDailyEyebrow: 'दैनिक नोट',
    reportsCoupleEyebrow: 'हम दोनों',
    reportsPreviewFreeYearly: 'प्रीव्यू मुफ़्त · पूरा ₹399',
    reportsPreviewFreeCouple: 'प्रीव्यू मुफ़्त · पूरा ₹499',
    reportsThisMonthFreeNextPlus: 'यह महीना मुफ़्त · अगला Plus में',
    reportsFreeForever: 'हमेशा मुफ़्त',
    reportsYearlyCardTitle: '{year} वार्षिक मार्ग और कब क्या करें',
    reportsYearlyCardSub: '12 महीनों का समय वक्र, साल का बड़ा बदलाव और करियर, रिश्ते व पैसे के सबसे अच्छे महीने।',
    reportsMonthlyCardTitle: 'मासिक स्कोरकार्ड और खास तारीख़ें',
    reportsMonthlyCardSub: '5 क्षेत्रों का स्कोरकार्ड, खास तारीख़ों का कैलेंडर, 3 मासिक लक्ष्य और पिछले महीने की समीक्षा।',
    reportsDailyCardFallbackTitle: 'आज की दैनिक रिपोर्ट',
    reportsDailyCardFallbackSub: 'आज का संकेत, क्या करें और क्या टालें, हर क्षेत्र का हाल और शाम का चेक-इन।',
    reportsCoupleCardTitleWithPartner: 'हम दोनों · गुण मिलान और साझा समय',
    reportsCoupleCardTitleNoPartner: 'हम दोनों देखने के लिए अपने पार्टनर को जोड़ें',
    reportsCoupleCardSubWithPartner: 'आसान भाषा में अष्टकूट मिलान, मज़बूत पहलू, ध्यान रखने योग्य बातें और साथ के अच्छे महीने।',
    reportsCoupleCardSubNoPartner: 'परिवार में पार्टनर का जन्म विवरण जोड़ने के बाद गुण मिलान और साझा समय रिपोर्ट खुलती है।',
    reportsRemindersHeading: 'रिपोर्ट रिमाइंडर',
    reportsReminderDaily: 'सुबह की दैनिक रिपोर्ट (7:30)',
    reportsReminderEvening: 'शाम का चेक-इन (8:00)',
    reportsReminderMonthly: 'हर महीने की 1 तारीख को मासिक समीक्षा',
    reportsReminderYearly: 'साल के बड़े ग्रह परिवर्तन की सूचना',
    reportsLoadingYearly: '{year} की रिपोर्ट तैयार हो रही है...',
    reportsLoadingMonthly: 'मासिक समीक्षा खुल रही है...',
    reportsLoadingDaily: 'आज की रिपोर्ट खुल रही है...',
    reportsYearInOneLine: '{year} एक पंक्ति में',
    reportsYearAtAGlance: '{year} एक नज़र में',
    reportsQuarterByQuarter: 'तिमाही के अनुसार कब क्या करें',
    reportsYearlyLockedQuarterHint: 'इस तिमाही का पूरा विवरण पढ़ने के लिए वार्षिक रिपोर्ट (₹399) लें।',
    reportsUnlockYearlyBtn: 'पूरी {year} वार्षिक रिपोर्ट खोलें · ₹{price}',
    reportsUnlockingBtn: 'खुल रहा है...',
    reportsThemeOfYear: 'साल का मुख्य बदलाव',
    reportsDecisionCalendarHeading: 'हर क्षेत्र के सबसे अच्छे महीने',
    reportsDashaAndTransits: 'दशा और गोचर',
    reportsMainPeriodLabel: 'मुख्य महादशा: ',
    reportsSubPeriodLabel: 'अंतर्दशा: ',
    reportsMahadashaWord: 'महादशा',
    reportsAntardashaWord: 'अंतर्दशा',
    reportsAll8AreasHeading: 'सभी 8 जीवन क्षेत्रों का विस्तार',
    reportsYearlyLockedAreaHint: '{area} के महीने, कदम और खास तारीख़ें देखने के लिए पूरी {year} रिपोर्ट (₹{price}) लें।',
    reportsBestMonthsLabel: 'सबसे अच्छे महीने: ',
    reportsCarefulMonthsLabel: 'सावधानी के महीने: ',
    reportsDoLabel: 'क्या करें:',
    reportsDontLabel: 'क्या टालें: ',
    reportsMarkCalendarLabel: 'कैलेंडर में नोट करें: ',
    reportsMonthByMonthHeading: '{year} महीना-दर-महीना (12 महीने)',
    reportsYearlyLockedMonthHint: 'इस महीने का विवरण पढ़ने के लिए पूरी वार्षिक रिपोर्ट लें।',
    reportsFocusLabel: 'मुख्य ध्यान: ',
    reportsOpportunityLabel: 'अवसर: ',
    reportsCautionLabel: 'सावधानी: ',
    reportsPrioritiesHeading: '{year} के लिए आपकी 3 प्राथमिकताएँ',
    reportsThisMonthTab: 'यह महीना (मुफ़्त)',
    reportsNextMonthTab: 'अगला महीना (Plus)',
    reportsNextMonthLockedTitle: '{month}: अगले महीने की झलक बंद है',
    reportsNextMonthLockedBody: 'Plus (₹299/माह) या Family (₹599/माह) के साथ अगले महीने का पूरा स्कोरकार्ड, खास तारीख़ें और 3 लक्ष्य पहले से देखें।',
    reportsUnlockWithPlusBtn: 'Plus से खोलें · ₹299/माह',
    reportsScorecardByArea: '{month}: क्षेत्र के अनुसार स्कोरकार्ड',
    reportsKeyDatesCalendar: 'इस महीने की खास तारीख़ें',
    reportsGoalsForMonth: 'इस महीने के 3 लक्ष्य',
    reportsLastMonthReview: 'पिछले महीने की समीक्षा ({month})',
    reportsEveningsMatched: '{matched}/{total} शामें मेल खाईं',
    reportsEveningLogHint: 'अपनी सटीकता का रिकॉर्ड बनाने के लिए हर शाम दैनिक रिपोर्ट में मेल खाया या खास नहीं चुनें।',
    reportsDoToday: 'आज करें',
    reportsAvoidToday: 'आज टालें',
    reportsTodayByArea: 'आज का दिन क्षेत्र के अनुसार',
    reportsEveningCheckInTitle: 'शाम का चेक-इन: क्या आज का नोट मेल खाया?',
    reportsEveningCheckInSub: 'आपका जवाब हर दिन सेव होता है और मासिक समीक्षा में दिखता है।',
    reportsMatchedBtn: 'मेल खाया',
    reportsNotReallyBtn: 'खास नहीं',
    reportsCheckInSavedMatched: 'सेव हो गया। आज का दिन मेल खाया।',
    reportsCheckInSavedOther: 'सेव हो गया। मासिक समीक्षा में दर्ज कर लिया।',
    reportsCheckInSaveError: 'अभी चेक-इन सेव नहीं हो सका।',

    reportFallbackTitle: 'रिपोर्ट',
    reportTapDay: 'किसी दिन पर टैप करें।',
    reportDayGood: '{date}: इस काम के लिए अच्छा दिन है। आगे बढ़ें।',
    reportDayPrepare: '{date}: पहले तैयारी करें, फ़ैसला अगले दिन लें।',
    reportDayNeutral: '{date}: सामान्य दिन है। कोई बड़ी अड़चन नहीं।',
    reportTapMonth: 'देखने के लिए किसी महीने पर टैप करें।',
    reportLegendReflect: 'सोचें',
    reportLegendBuild: 'बनाएँ',
    reportLegendCommit: 'तय करें',
    reportLegendMove: 'आगे बढ़ें',
    reportGoodDayLegend: 'अच्छा दिन',
    reportPrepareFirstLegend: 'पहले तैयारी',
    reportWeekdays: ['सो', 'मं', 'बु', 'गु', 'शु', 'श', 'र'],
    previewOverlayTitle: 'आपकी व्यक्तिगत समय रिपोर्ट',
    previewComputing: 'आपकी कुंडली से नमूना तैयार हो रहा है…',
    previewWhatsInside: 'इस रिपोर्ट में क्या है',
    previewLiveSampleBadge: 'आपकी कुंडली से लाइव नमूना',
    previewFullReportTitle: 'पूर्ण व्यक्तिगत रिपोर्ट',
    previewOneTimeNote: 'एक बार भुगतान। कोई अतिरिक्त शुल्क नहीं।',
    previewUnlockBtn: 'पूरी रिपोर्ट खोलें · {price}',

    plansOverlayTitle: 'प्लान और पैक',
    packsOverlayTitle: 'पैक और रिपोर्ट',
    plansTestModeBanner: 'टेस्ट मोड: असली पैसे नहीं कटेंगे',
    plansYourBalance: 'आपका बैलेंस',
    plansFreeAvailable: '1 मुफ़्त सवाल उपलब्ध',
    plansFreeUsed: 'आपका मुफ़्त सवाल उपयोग हो चुका है। नीचे से पैक चुनें।',
    plansCheckoutNote: 'वन-टाइम पैक और रिपोर्ट · Razorpay से सुरक्षित भुगतान',
    plansTabQuestions: 'सवाल',
    plansTabReports: 'रिपोर्ट',
    plansTabPlans: 'प्लान',
    plansMostPickedBadge: 'सबसे लोकप्रिय',
    plansPerMonth: '/माह',
    plansOneTime: 'एक बार',
    plansRenewsMonthly: 'हर महीने खरीदारी की तारीख पर नवीनीकरण · कभी भी रद्द करें',
    plansFreeBookCall: 'कॉल बुक करें · ₹1,000',
    plansActiveCheck: 'सक्रिय ✓',
    plansOpeningCheckout: 'भुगतान खुल रहा है…',
    plansUnlocking: 'खुल रहा है…',
    plansSubscribeCta: 'सब्सक्राइब करें · ₹{price}/माह',
    plansPayCta: 'भुगतान करें · ₹{price}',
    plansUnlockCta: 'खोलें · ₹{price}',
    plansExtraMemberTitle: '+ ₹99/माह प्रति अतिरिक्त सदस्य (Family ऐड-ऑन)',
    plansExtraMemberSub: 'कुल 6 परिवार सदस्यों तक जोड़ सकते हैं।',
    plansAddExtraBtn: '+ ₹99/माह जोड़ें',
    plansAddingBtn: 'जोड़ रहे हैं…',
    plansUnlockedToast: 'हो गया। आपका प्लान सक्रिय है।',
    plansTierFree: 'मुफ़्त',
    plansTierPlus: 'Plus',
    plansTierFamily: 'Family',
    plansWelcomeActiveEyebrow: 'सदस्यता सक्रिय है',
    plansWelcomePlusTopbar: 'Plus में स्वागत है',
    plansWelcomeFamilyTopbar: 'Family में स्वागत है',
    plansWelcomePlusTitle: 'Divyantar Plus में आपका स्वागत है',
    plansWelcomeFamilyTitle: 'Divyantar Family में आपका स्वागत है',
    plansWelcomeSub: 'आपके पहले महीने के सवाल और रिपोर्ट्स अभी तैयार हैं।',
    plansWelcomePlusBullets: [
      'आपकी जन्म कुंडली पर हर महीने 12 सवाल',
      'पूरा 90 दिन का दिशा समय नक्शा',
      'अगले महीने की झलक के साथ मासिक रिपोर्ट',
      'हर महीने खरीदारी की तारीख पर नवीनीकरण · कभी भी रद्द करें',
    ],
    plansWelcomeFamilyBullets: [
      'सभी सेव प्रोफ़ाइलों के लिए हर महीने 40 साझा सवाल',
      'आप + 3 परिवार सदस्य शामिल (कुल 6 तक बढ़ा सकते हैं)',
      'सबके लिए 90 दिन के दिशा समय नक्शे',
      'अगले महीने की झलक के साथ मासिक रिपोर्ट',
      'पूरी कपल मिलान रिपोर्ट शामिल',
    ],
    plansWelcomeAskBtn: 'सवाल पूछें',
    plansWelcomeReportsPlusBtn: 'वार्षिक और मासिक रिपोर्ट खोलें',
    plansWelcomeReportsFamilyBtn: 'कपल और मासिक रिपोर्ट खोलें',
    plansWelcomeAddFamilyBtn: 'परिवार सदस्य जोड़ें',
    plansLegalTerms: 'नियम',
    plansLegalPrivacy: 'गोपनीयता',
    plansLegalRefund: 'रिफ़ंड',
    plansLegalContact: 'संपर्क',

    familyOverlayTitle: 'परिवार',
    familyAddTitle: 'परिवार सदस्य जोड़ें',
    familyCoupleTitle: 'हम दोनों · गुण मिलान (/36)',
    familySlotsEyebrow: 'परिवार स्लॉट',
    familySlotsUsed: '{used} / {max} स्लॉट उपयोग हुए',
    familyOneIncluded: '1 परिवार सदस्य शामिल है',
    familySlotsSub: 'मुफ़्त में 1 सदस्य · Family प्लान में आप + 3 · अतिरिक्त ₹99/माह (अधिकतम 6)।',
    familyUpgradeSlotsBtn: 'स्लॉट बढ़ाएँ',
    familyAddMemberBtn: '+ सदस्य जोड़ें',
    familyCooldownNotice: '{count} हटाए गए स्लॉट 30 दिन की प्रतीक्षा में हैं ({date} के बाद फिर उपयोग होंगे)।',
    familyMembersHeading: 'आपके परिवार के सदस्य',
    familyCoupleMatchBtn: 'हम दोनों · गुण मिलान (/36)',
    familyAskForMemberBtn: '{name} के लिए पूछें',
    familyConfirmRemoveBtn: 'हटाने की पुष्टि करें (30 दिन)',
    familyRemoveBtn: 'हटाएँ',
    familyEmptyTitle: 'अपना पहला सदस्य मुफ़्त जोड़ें',
    familyEmptySub: 'पार्टनर, माता-पिता या बच्चे को जोड़कर 15-दिन की समय पट्टी, साझा अच्छे दिन और गुण मिलान देखें।',
    familyNext15Title: 'अगले 15 दिन: परिवार और साझा समय',
    familyNext15Sub: 'साझा पंक्ति तभी हरी होती है जब हर सदस्य का दिन अच्छा हो।',
    familyTogetherRowLabel: 'एक साथ (सभी का अच्छा दिन)',
    familyBestDaysTogether: 'साथ के सबसे अच्छे दिन',
    familyRelationLabel: 'रिश्ता चुनें',
    familyNameLabel: 'नाम',
    familyNamePlaceholder: 'जैसे: रिया',
    familyBirthDateLabel: 'जन्म तिथि (DD/MM/YYYY)',
    familyBirthTimeLabel: 'जन्म समय (पता न हो तो खाली छोड़ें)',
    familyTimeUnknownLabel: 'समय पता नहीं',
    familyBirthPlaceLabel: 'जन्म स्थान',
    familyPermissionLabel: 'मेरे पास इस सदस्य की जन्म जानकारी जोड़ने की अनुमति है। सेव होने के 24 घंटे बाद विवरण लॉक हो जाएगा।',
    familyUpgradeCta: 'Family प्लान (₹599/माह) लें या अतिरिक्त सदस्य (₹99/माह) जोड़ें',
    familySaveMemberBtn: 'सदस्य सेव करें',
    familySavingBtn: 'सेव हो रहा है...',
    familyErrEnterName: 'कृपया नाम लिखें।',
    familyErrEnterDob: 'जन्म तिथि DD/MM/YYYY रूप में लिखें।',
    familyErrSelectPlace: 'सूची से जन्म स्थान चुनें।',
    familyErrTickConsent: 'जोड़ने से पहले अनुमति वाले बॉक्स पर निशान लगाएँ।',
    familyLoadingCouple: 'दोनों कुंडलियों से गुण मिलान निकाला जा रहा है...',
    familyGunaSuffix: '/ {max} गुण',
    familyAskAboutUsBtn: 'हम दोनों के बारे में पूछें',
    familyAskAboutUsPrompt: 'मेरे ({owner}) और {partner} के रिश्ते और आने वाले समय के बारे में बताएं।',
    familyGunaPlainHeading: 'आसान भाषा में गुण मिलान',
    familyStrengthsHeading: 'मज़बूत पहलू',
    familyWatchPointsHeading: 'ध्यान रखने योग्य बातें',
    familySharedWindowsHeading: 'साथ के अच्छे समय',
    familyUnlockCoupleBtn: 'पूरी कपल रिपोर्ट खोलें · ₹{price} (या Family प्लान में शामिल)',
    familyCoupleLoadError: 'अभी गुण मिलान नहीं खुल सका।',
    familyAddedToast: '{name} आपके परिवार में जुड़ गए।',
    familyMenuRowTitle: 'परिवार और कपल',
    familyMenuRowSubCount: '{count} सहेजे गए · जीवनसाथी या परिवार जोड़ें',
    familyMenuRowSubEmpty: 'जीवनसाथी, माता-पिता या बच्चों को जोड़ें (1 मुफ़्त)',
    familyRelations: {
      partner: 'जीवनसाथी / पार्टनर',
      mother: 'माँ',
      father: 'पिता',
      child: 'बच्चा',
      sibling: 'भाई / बहन',
      other: 'अन्य',
    },

    dishaMapSummary: '90-दिन का नक्शा ({good} अच्छा समय · {careful} संभलकर)',
  },
};

export function getAppCopy(lang?: LanguageCode | string | null): AppCopy {
  return APP_COPY[normalizeLanguageCode(lang)];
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
    kama: {en: 'Relationships', hinglish: 'Rishte', hi: 'रिश्ते'},
    relationships: {en: 'Relationships', hinglish: 'Rishte', hi: 'रिश्ते'},
    marriage: {en: 'Relationships', hinglish: 'Rishte', hi: 'रिश्ते'},
    love: {en: 'Relationships', hinglish: 'Rishte', hi: 'रिश्ते'},
    artha: {en: 'Money', hinglish: 'Paisa', hi: 'पैसा'},
    money: {en: 'Money', hinglish: 'Paisa', hi: 'पैसा'},
    finance: {en: 'Money', hinglish: 'Paisa', hi: 'पैसा'},
    moksha: {en: 'Family & home', hinglish: 'Parivaar aur ghar', hi: 'परिवार और घर'},
    family: {en: 'Family & home', hinglish: 'Parivaar aur ghar', hi: 'परिवार और घर'},
    property: {en: 'Property & home', hinglish: 'Property aur ghar', hi: 'संपत्ति और घर'},
    swasthya: {en: 'Health', hinglish: 'Sehat', hi: 'सेहत'},
    health: {en: 'Health', hinglish: 'Sehat', hi: 'सेहत'},
    education: {en: 'Education', hinglish: 'Padhai', hi: 'शिक्षा'},
    travel: {en: 'Travel & relocation', hinglish: 'Travel aur shift', hi: 'यात्रा और बदलाव'},
    general: {en: 'General', hinglish: 'General', hi: 'सामान्य'},
    off_topic: {en: 'Out of scope', hinglish: 'Dayre se bahar', hi: 'दायरे से बाहर'},
  };
  const found = map[key];
  if (found) return found[code];
  if (!key) return code === 'hi' ? 'सामान्य' : 'General';
  return key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, ' ');
}
