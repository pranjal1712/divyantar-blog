import type {FaqItem} from './contentPages.ts';

export type QuestionGuideSlug = 'job-change-timing-astrology';
export type QuestionGuidePath = `/${QuestionGuideSlug}`;

export interface QuestionGuideSection {
  id: string;
  eyebrow: string;
  heading: string;
  paragraphs: readonly string[];
  bullets?: readonly {label: string; detail: string}[];
}

export interface QuestionGuideExampleRow {
  month: string;
  dashaAndTransit: string;
  signal: 'Prepare' | 'Mixed' | 'Supportive' | 'Careful';
  practicalStep: string;
}

export interface QuestionGuideFrameworkItem {
  key: string;
  title: string;
  tag: string;
  chartSignals: string;
  whatToDo: string;
}

export interface QuestionGuidePageContent {
  slug: QuestionGuideSlug;
  path: QuestionGuidePath;
  lang: 'en';
  publishFlagKey: 'JOB_CHANGE_PAGE_PUBLISHED';
  seoTitle: string;
  seoDescription: string;
  eyebrow: string;
  h1: string;
  intro: string;
  checkedByText: string;
  updatedText: string;
  ctaLabel: string;
  ctaHref: string;
  ctaSubtext: string;
  sections: readonly QuestionGuideSection[];
  example: {
    heading: string;
    subtitle: string;
    profileNote: string;
    rows: readonly QuestionGuideExampleRow[];
  };
  framework: {
    heading: string;
    intro: string;
    items: readonly QuestionGuideFrameworkItem[];
  };
  limitations: {
    heading: string;
    intro: string;
    points: readonly string[];
  };
  faqs: readonly FaqItem[];
  aiDisclosure: string;
  disclaimerLine: string;
  classicalSources: readonly string[];
}

export const JOB_CHANGE_GUIDE_PAGE: QuestionGuidePageContent = {
  slug: 'job-change-timing-astrology',
  path: '/job-change-timing-astrology',
  lang: 'en',
  publishFlagKey: 'JOB_CHANGE_PAGE_PUBLISHED',
  seoTitle: 'Job Change Timing by Kundli: When to Switch | Divyantar',
  seoDescription:
    'How your kundli shows job change timing through career houses, Vimshottari Dasha and transits, with a fictional chart example and FAQs.',
  eyebrow: 'CAREER TIMING GUIDE',
  h1: 'Job change timing by kundli: when to switch, wait or push for a promotion',
  intro:
    'Deciding when to leave a role is rarely just about a single week. In classical Vedic astrology (Jyotish), job change timing is read by layering your natal career houses, your active Vimshottari Dasha, and slow-moving planetary transits — turning vague restlessness into a clear window to prepare, interview, or stay steady.',
  checkedByText: 'Checked by <name>',
  updatedText: 'Updated <date>',
  ctaLabel: 'Check my job change timing — first question free',
  ctaHref: '/start?q=When%20should%20I%20change%20jobs%3F&lang=en',
  ctaSubtext: 'Enter your birth details once · Answer in English, Hindi or Hinglish',
  sections: [
    {
      id: 'houses',
      eyebrow: '01 · NATAL HOUSES',
      heading: 'Which houses in your kundli govern a job change?',
      paragraphs: [
        'Following the house significations laid out in Brihat Parashara Hora Shastra and Phaladeepika, career movement is never read from one planet alone. A real role switch shows up when multiple career houses link together cleanly.',
      ],
      bullets: [
        {
          label: '10th house (Karma Bhava)',
          detail:
            'Your core profession, visible authority, role title, and standing with leadership. Strong 10th-lord periods spotlight career pivots and new responsibilities.',
        },
        {
          label: '6th house (Seva & Service)',
          detail:
            'Day-to-day employment, interviews, competition, and colleagues. Activation of the 6th house often coincides with active hiring rounds or stepping into a demanding new mandate.',
        },
        {
          label: '2nd & 11th houses (Income & Gains)',
          detail:
            'Compensation growth, savings, and tangible rewards. When the 10th or 6th house connects with the 2nd or 11th lord, a switch tends to bring a meaningful salary or title upgrade.',
        },
        {
          label: '3rd, 9th & 12th houses (Change & Relocation)',
          detail:
            'The 3rd house marks initiative and short transitions, the 9th brings mentors and broader scope, and the 12th frequently activates when a move involves relocation or an international team.',
        },
      ],
    },
    {
      id: 'dasha',
      eyebrow: '02 · VIMSHOTTARI DASHA',
      heading: 'How Vimshottari Dasha sets the timing window',
      paragraphs: [
        'In Brihat Parashara Hora Shastra, Vimshottari Dasha is the primary timing clock of a Vedic birth chart. Your Mahadasha sets the multi-year career backdrop, while your Antardasha (sub-period) narrows down which 6 to 18 months actually open doors for a switch.',
        'A clean job move usually appears when the active Antardasha lord rules or occupies the 10th, 6th, 2nd, or 11th house, or forms a strong connection with the 10th lord. By contrast, when a challenging 8th-house sub-period dominates without supportive transit relief, sudden resignations without a signed offer tend to create unnecessary friction.',
      ],
    },
    {
      id: 'transits',
      eyebrow: '03 · PLANETARY TRANSITS (GOCHARA)',
      heading: 'How Saturn, Jupiter and Rahu-Ketu transits confirm the months',
      paragraphs: [
        'Phaladeepika emphasizes that transits (Gochara) deliver what the natal chart and running Dasha promise. Fast planets move too quickly to define a full career shift, so Jyotish focuses first on slow transits over your Lagna and Moon chart.',
        'When Jupiter aspects or transits the 10th, 2nd, or 11th house during an active career Antardasha, interviews progress faster and offers feel well aligned. Saturn transits over career houses reward structured preparation and long-term titles, though they can slow down HR timelines by a few weeks. Rahu transits across the 10th or 6th house can trigger unconventional pivots, startup jumps, or domain changes that benefit from careful due diligence on role scope.',
      ],
    },
  ],
  example: {
    heading: 'Fictional example: Meera’s job change window (Dec 2026 to Apr 2027)',
    subtitle:
      'To illustrate how houses, Dasha and transits work together in practice, here is a fictional walkthrough for Meera (a product manager with Virgo Lagna and Taurus Moon, running Mercury Mahadasha and Jupiter Antardasha).',
    profileNote:
      'Fictional profile for educational illustration only — real timelines depend on your exact birth date, time and place.',
    rows: [
      {
        month: 'Dec 2026',
        dashaAndTransit:
          'Mercury–Jupiter sub-period active; Saturn slows 6th-house follow-ups while Jupiter prepares a clean aspect on the 10th house.',
        signal: 'Prepare',
        practicalStep:
          'Update portfolio metrics, shortlist 8–10 target teams, and hold exploratory chats without resigning yet.',
      },
      {
        month: 'Jan 2027',
        dashaAndTransit:
          'Sun and Mercury activate the 5th/6th axis; early screening rounds open, though role budgets remain in review.',
        signal: 'Mixed',
        practicalStep:
          'Run mock interviews, benchmark compensation bands, and ask clarifying questions on team stability.',
      },
      {
        month: 'Feb 2027',
        dashaAndTransit:
          'Jupiter strengthens the 10th/11th link while Mars boosts 6th-house initiative; decision-makers move faster.',
        signal: 'Supportive',
        practicalStep:
          'Push priority applications and schedule final-round panels during this clearer conversion window.',
      },
      {
        month: 'Mar 2027',
        dashaAndTransit:
          'Peak alignment of Mercury–Jupiter Dasha with favourable transit support over natal 2nd and 10th houses.',
        signal: 'Supportive',
        practicalStep:
          'Negotiate fixed pay, level, and joining bonus in writing before giving formal notice.',
      },
      {
        month: 'Apr 2027',
        dashaAndTransit:
          'Slower Saturn–Moon pressure early in the month; smooth handover matters more than starting fresh searches.',
        signal: 'Careful',
        practicalStep:
          'Close transition handovers cleanly, double-check offer clauses, and avoid impulsive counter-offer reversals.',
      },
    ],
  },
  framework: {
    heading: 'Switch, wait, or ask for a promotion? A simple kundli framework',
    intro:
      'Rather than forcing every career question into a yes or no, compare which of these three patterns your chart reflects right now.',
    items: [
      {
        key: 'switch',
        title: 'Switch externally',
        tag: 'Active transition',
        chartSignals:
          'Running Antardasha links the 10th or 6th house with the 3rd, 11th, or 12th house, backed by supportive Jupiter or Mars transits.',
        whatToDo:
          'Interview selectively across 2–3 months, verify role scope in writing, and resign only after a confirmed offer.',
      },
      {
        key: 'wait',
        title: 'Wait & prepare',
        tag: 'Consolidation phase',
        chartSignals:
          'Heavy 8th-house friction, tight Saturn/Rahu drag on the Moon or 10th house, or a Dasha junction where clarity is still settling.',
        whatToDo:
          'Avoid quitting in frustration. Use the next 60–90 days to close one visible skill gap and build savings buffer.',
      },
      {
        key: 'promotion',
        title: 'Push for internal promotion',
        tag: 'Growth in place',
        chartSignals:
          'Strong 10th + 11th + 2nd house activation with steady Jupiter support and low 3rd/12th relocation pull.',
        whatToDo:
          'Document measurable impact from the past two quarters and initiate a structured appraisal or role-expansion conversation.',
      },
    ],
  },
  limitations: {
    heading: 'What a kundli cannot tell you',
    intro:
      'Calm, useful astrology is honest about its boundaries. Your birth chart highlights timing weather — it does not replace real-world judgment.',
    points: [
      'A kundli cannot guarantee that a specific company will make an offer or predict exact HR turnaround days.',
      'It cannot replace interview preparation, portfolio quality, networking, or financial planning for a notice period.',
      'It cannot verify an employer’s internal cash flow, culture, or contract fine print — always inspect those independently.',
      'If your birth time is approximate or unknown, house-level precision narrows and readings rely more on Moon chart and broader Dasha cycles.',
    ],
  },
  faqs: [
    {
      q: 'Which dasha is strongest for a job change in Vedic astrology?',
      a: 'An Antardasha linked to your 10th, 6th, 2nd, or 11th house lord (as described in Brihat Parashara Hora Shastra) is typically strongest for a constructive switch, especially when confirmed by supportive Jupiter or Saturn transits.',
    },
    {
      q: 'Can I still check job change timing if I do not know my exact birth time?',
      a: 'Yes. You can enter an approximate time or mark it as unknown. Divyantar then focuses on your Moon chart, Vimshottari Dasha, and slow transits, while clearly noting that narrow timing windows are less precise.',
    },
    {
      q: 'Should I resign immediately if my chart shows a supportive career window?',
      a: 'No. A supportive window means your odds of landing a well-matched role and negotiating clearly are higher — it is a cue to interview actively and secure a written offer before resigning, not to quit without a plan.',
    },
  ],
  aiDisclosure:
    'AI disclosure: On Divyantar, deterministic sidereal Vedic calculations compute your chart, Vimshottari Dasha, and transits first; AI then drafts your personalized explanation using an interpretation framework guided by a third-generation Vedic astrologer.',
  disclaimerLine:
    'For personal reflection and career planning only — this guide and Divyantar readings are not medical, legal or financial advice.',
  classicalSources: ['Brihat Parashara Hora Shastra', 'Phaladeepika'],
};

export const QUESTION_GUIDE_PAGES: readonly QuestionGuidePageContent[] = [JOB_CHANGE_GUIDE_PAGE];

export const QUESTION_GUIDE_BY_PATH: Record<string, QuestionGuidePageContent> = Object.fromEntries(
  QUESTION_GUIDE_PAGES.map((p) => [p.path, p])
);
