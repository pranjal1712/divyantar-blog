export type ZodiacSlug =
  | 'mesh-aries'
  | 'vrishabha-taurus'
  | 'mithun-gemini'
  | 'karka-cancer'
  | 'simha-leo'
  | 'kanya-virgo'
  | 'tula-libra'
  | 'vrishchika-scorpio'
  | 'dhanu-sagittarius'
  | 'makara-capricorn'
  | 'kumbha-aquarius'
  | 'meena-pisces';

export type ZodiacIconKey =
  | 'aries'
  | 'taurus'
  | 'gemini'
  | 'cancer'
  | 'leo'
  | 'virgo'
  | 'libra'
  | 'scorpio'
  | 'sagittarius'
  | 'capricorn'
  | 'aquarius'
  | 'pisces';

export type TopicSlug =
  | 'career-astrology'
  | 'marriage-timing'
  | 'business-timing'
  | 'foreign-travel-yoga';

export interface FaqItem {
  q: string;
  a: string;
  link?: {href: string; label: string};
}

export interface RashiPageContent {
  slug: ZodiacSlug;
  path: `/rashi/${ZodiacSlug}`;
  iconKey: ZodiacIconKey;
  sanskritName: string;
  englishName: string;
  hindiName: string;
  rulingPlanet: string;
  element: 'Fire' | 'Earth' | 'Air' | 'Water';
  quality: 'Movable (Chara)' | 'Fixed (Sthira)' | 'Dual (Dwiswabhava)';
  seoTitle: string;
  seoDescription: string;
  headline: string;
  intro: string;
  traits: string[];
  timingFocus: {
    career: string;
    money: string;
    relationships: string;
  };
  whyChartMatters: string;
  sampleQuestion: string;
  quickChips: Array<{label: string; question: string}>;
}

export interface TopicSection {
  heading: string;
  paragraphs: string[];
}

export interface TopicPageContent {
  slug: TopicSlug;
  lang: 'en' | 'hi';
  path: `/${TopicSlug}` | `/hi/${TopicSlug}`;
  alternatePath: `/${TopicSlug}` | `/hi/${TopicSlug}`;
  eyebrow: string;
  seoTitle: string;
  seoDescription: string;
  h1: string;
  subheadline: string;
  sections: TopicSection[];
  faqs: FaqItem[];
  sampleQuestion: string;
  quickChips: Array<{label: string; question: string}>;
  ctaHeading: string;
  ctaSubtext: string;
  ctaButtonLabel: string;
}

export const HOME_FAQS_EN: readonly FaqItem[] = [
  {
    q: 'How accurate are Divyantar answers?',
    a: 'Every reading starts from deterministic Vedic planetary math, dashas, and transits for your exact birth chart — mapping supportive and careful timing windows rather than fixed fate.',
  },
  {
    q: 'What if I do not know my exact birth time?',
    a: 'You can enter an approximate range or mark birth time as unknown. We note the confidence level and focus on broader planetary periods that stay reliable.',
  },
  {
    q: 'Which languages are supported?',
    a: 'Ask and read answers in English, Hindi (Devanagari), or Hinglish, and switch anytime.',
  },
  {
    q: 'Is my personal birth data kept private?',
    a: 'Yes. Your account and birth details are encrypted in India, never sold to ad networks, and exportable or deletable anytime.',
    link: {href: '/privacy', label: 'Privacy Policy'},
  },
];

export const HOME_FAQS_HI: readonly FaqItem[] = [
  {
    q: 'दिव्यांतर के उत्तर कितने सटीक होते हैं?',
    a: 'हर उत्तर आपकी सटीक जन्म कुंडली की वैदिक ग्रह गणना, विंशोत्तरी दशा और गोचर पर आधारित होता है। हम भाग्य के डर की जगह अनुकूल और सतर्क समय की स्पष्ट खिड़कियाँ दिखाते हैं।',
  },
  {
    q: 'अगर मुझे अपना सही जन्म समय नहीं पता तो क्या करें?',
    a: 'आप अनुमानित समय चुन सकते हैं या जन्म समय अज्ञात बता सकते हैं। हम स्पष्ट रूप से विश्वसनीयता स्तर बताते हैं और चंद्र कुंडली व बड़े दशा चक्रों पर ध्यान देते हैं।',
  },
  {
    q: 'दिव्यांतर किन भाषाओं में उपलब्ध है?',
    a: 'आप अंग्रेज़ी, हिंदी (देवनागरी) या हिंग्लिश में कभी भी प्रश्न पूछ सकते हैं और उत्तर पढ़ सकते हैं।',
  },
  {
    q: 'क्या मेरा जन्म विवरण पूरी तरह सुरक्षित रहता है?',
    a: 'हाँ। आपका खाता और जन्म विवरण भारत में एन्क्रिप्टेड रहते हैं, कभी किसी विज्ञापन नेटवर्क को नहीं बेचे जाते, और आप जब चाहें उन्हें डाउनलोड या हटा सकते हैं।',
    link: {href: '/privacy', label: 'गोपनीयता नीति'},
  },
];

export const PRICING_FAQS: readonly FaqItem[] = [
  {
    q: "What's included in Plus and Family?",
    a: 'Plus (₹299/month) includes 12 monthly questions, your full 90-day Disha timing map, and the full Monthly report with next-month preview. Family (₹599/month) includes 40 shared monthly questions across You + 3 family members, 90-day Disha maps for everyone, full Monthly reports, and the Couple report — plus optional extra family members at ₹99/month each (up to 6 total).',
  },
  {
    q: 'How does monthly renewal work?',
    a: 'Plans renew automatically via UPI Autopay or card e-mandate on the same date every month as your original purchase date. Monthly question credits refresh on every renewal without rollover; any one-time question packs you buy stay in a separate balance and never expire early.',
  },
  {
    q: 'How do I cancel?',
    a: 'You can cancel anytime in the You tab inside Divyantar. Auto-renewal stops immediately, your plan benefits continue through the end of the current paid cycle, and your one-time packs and separately purchased reports always remain yours.',
  },
];

export const RASHI_PAGES: readonly RashiPageContent[] = [
  {
    slug: 'mesh-aries',
    path: '/rashi/mesh-aries',
    iconKey: 'aries',
    sanskritName: 'Mesh',
    englishName: 'Aries',
    hindiName: 'मेष',
    rulingPlanet: 'Mars (Mangal)',
    element: 'Fire',
    quality: 'Movable (Chara)',
    seoTitle: 'Mesh Rashi (Aries) Traits & Timing — Divyantar',
    seoDescription:
      'Explore Mesh Rashi (Vedic Aries) traits, career and relationship rhythm, and get exact timing from your birth chart on Divyantar.',
    headline: 'Mesh Rashi (Aries): Initiative, Pace & Timing',
    intro:
      'In Vedic astrology, Mesh Rashi is ruled by Mars (Mangal) and marks the first sign of the sidereal zodiac. People with Mesh Moon or Lagna tend to act decisively, prefer clear ownership, and build momentum fastest when goals have visible milestones.',
    traits: [
      'Direct, energetic problem-solver who prefers taking the first step over endless hesitation.',
      'Thrives in roles with autonomy, measurable targets, and room to lead new initiatives.',
      'Learns best through action; benefits from pausing briefly before major financial or emotional commitments.',
      'Natural resilience during change, especially when Mars and Jupiter form supportive transits.',
    ],
    timingFocus: {
      career:
        'Strongest career leaps usually align with 10th-house Saturn or Mars-Jupiter dasha links, rewarding bold role transitions prepared 2–3 months ahead.',
      money:
        'Impulse spending drops when savings are automated; major asset purchases work best during steady Venus or Jupiter antardashas.',
      relationships:
        'Clear, honest conversations build lasting trust; slowing down during heated Mars transits prevents avoidable friction.',
    },
    whyChartMatters:
      'Two people with Mesh Rashi can experience completely different years depending on their Vimshottari Mahadasha, Antardasha, and natal house placements. Your exact birth date, time, and place reveal which months are open for action and which call for preparation.',
    sampleQuestion: 'As a Mesh Rashi, which months are best for my next career move?',
    quickChips: [
      {label: 'Career move', question: 'Which months are best for my career move this year?'},
      {label: 'Marriage timing', question: 'When is my strongest window for marriage?'},
      {label: 'Money & property', question: 'Is this year supportive for buying property or investing?'},
    ],
  },
  {
    slug: 'vrishabha-taurus',
    path: '/rashi/vrishabha-taurus',
    iconKey: 'taurus',
    sanskritName: 'Vrishabha',
    englishName: 'Taurus',
    hindiName: 'वृषभ',
    rulingPlanet: 'Venus (Shukra)',
    element: 'Earth',
    quality: 'Fixed (Sthira)',
    seoTitle: 'Vrishabha Rashi (Taurus) Traits & Timing — Divyantar',
    seoDescription:
      'Discover Vrishabha Rashi (Vedic Taurus) traits, financial and career rhythm, and check your exact birth chart timing on Divyantar.',
    headline: 'Vrishabha Rashi (Taurus): Stability, Craft & Timing',
    intro:
      'Ruled by Venus (Shukra), Vrishabha Rashi represents grounded persistence, practical taste, and steady wealth creation. When Vrishabha is your Vedic Moon or Ascendant, you rarely rush into choices — preferring durable foundations over short-lived hype.',
    traits: [
      'Patient builder who compounds skill, reputation, and resources reliably over time.',
      'Values financial clarity, dependable relationships, and calm working environments.',
      'Strong sense of aesthetics and quality; excels in finance, design, operations, and advisory work.',
      'Can hold onto familiar routines too long; knowing when a fresh dasha opens helps you pivot confidently.',
    ],
    timingFocus: {
      career:
        'Saturn acts as a yogakaraka for Vrishabha Lagna, making structured skill upgrades and leadership tracks pay off strongly during Saturn or Venus periods.',
      money:
        'Consistent long-term compounding suits Vrishabha well; checking 2nd and 11th house activations sharpens major investment timing.',
      relationships:
        'Loyalty runs deep; Venus and Jupiter transits often highlight meaningful commitments and home milestones.',
    },
    whyChartMatters:
      'General Vrishabha horoscopes only look at one sign. Divyantar computes your sidereal Lahiri chart, Nakshatra, and active dasha sequence so you know the exact months that support change versus consolidation.',
    sampleQuestion: 'When do my finances and career show the strongest growth window?',
    quickChips: [
      {label: 'Salary & growth', question: 'When is my strongest window for a raise or promotion?'},
      {label: 'Business timing', question: 'When should I launch a side venture or business?'},
      {label: 'Relationships', question: 'What do the next 12 months look like for marriage?'},
    ],
  },
  {
    slug: 'mithun-gemini',
    path: '/rashi/mithun-gemini',
    iconKey: 'gemini',
    sanskritName: 'Mithun',
    englishName: 'Gemini',
    hindiName: 'मिथुन',
    rulingPlanet: 'Mercury (Budha)',
    element: 'Air',
    quality: 'Dual (Dwiswabhava)',
    seoTitle: 'Mithun Rashi (Gemini) Traits & Timing — Divyantar',
    seoDescription:
      'Explore Mithun Rashi (Vedic Gemini) traits, strengths, and decision timing — then ask your exact birth chart question free.',
    headline: 'Mithun Rashi (Gemini): Curiosity, Clarity & Timing',
    intro:
      'Ruled by Mercury (Budha), Mithun Rashi is quick-thinking, articulate, and adaptable. Individuals with Mithun Moon or Lagna connect ideas across domains and spot opportunities early — especially when they narrow their focus to one priority at a time.',
    traits: [
      'Sharp communicator who thrives in strategy, product, media, commerce, and analytical roles.',
      'Naturally curious and multi-skilled; gains leverage by choosing one clear quarterly goal.',
      'Reads social and market shifts quickly, adapting smoothly to new cities or teams.',
      'Decision fatigue fades when timing windows clarify what to launch now versus next quarter.',
    ],
    timingFocus: {
      career:
        'Mercury and Venus periods frequently bring fresh roles, consulting openings, or cross-functional leadership opportunities.',
      money:
        'Multiple income streams and skill-based growth shine when backed by structured cash-flow review during careful months.',
      relationships:
        'Intellectual rapport and transparent expectations matter most; Jupiter transits often steady long-term commitments.',
    },
    whyChartMatters:
      'Your Mithun placement interacts with nine planets and twelve houses. Checking your personal Dasha and Ashtakavarga transit strength turns curiosity into well-timed decisions.',
    sampleQuestion: 'Should I switch roles this year or wait for a stronger window?',
    quickChips: [
      {label: 'Job switch', question: 'Should I switch jobs this year or wait for a better window?'},
      {label: 'Foreign opportunity', question: 'Do I have a supportive window for moving abroad?'},
      {label: 'Marriage timing', question: 'When is a good period for marriage in my chart?'},
    ],
  },
  {
    slug: 'karka-cancer',
    path: '/rashi/karka-cancer',
    iconKey: 'cancer',
    sanskritName: 'Karka',
    englishName: 'Cancer',
    hindiName: 'कर्क',
    rulingPlanet: 'Moon (Chandra)',
    element: 'Water',
    quality: 'Movable (Chara)',
    seoTitle: 'Karka Rashi (Cancer) Traits & Timing — Divyantar',
    seoDescription:
      'Understand Karka Rashi (Vedic Cancer) traits, emotional rhythm, and career timing — get a personalised Vedic chart answer free.',
    headline: 'Karka Rashi (Cancer): Intuition, Care & Timing',
    intro:
      'Ruled by the Moon (Chandra), Karka Rashi blends deep emotional intelligence with quiet protective strength. Those with Karka Moon or Lagna sense subtle shifts in people and workplaces early and build deeply loyal circles.',
    traits: [
      'Empathetic, observant leader who remembers details others miss.',
      'Strongly motivated by family stability, meaningful work, and a calm home base.',
      'Thrives when intuition is paired with concrete facts and realistic timelines.',
      'Responds sensitively to lunar and Saturn cycles; pacing energy during demanding stretches keeps clarity high.',
    ],
    timingFocus: {
      career:
        'Mars and Jupiter periods often bring recognition, promotions, or leadership in people-centred and strategic domains.',
      money:
        'Property, home upgrades, and long-term family savings tend to prosper when planned around supportive 4th-house transits.',
      relationships:
        'Deep emotional alignment is essential; checking compatibility and shared timing windows helps couples navigate big steps calmly.',
    },
    whyChartMatters:
      'Because Karka is ruled by the fast-moving Moon, your exact Nakshatra and current Mahadasha shape your year far more than any weekly sun-sign column.',
    sampleQuestion: 'When is the best window for home, family, or career stability?',
    quickChips: [
      {label: 'Buying a home', question: 'Is the next 12 months supportive for buying a home?'},
      {label: 'Career growth', question: 'When will work pressure ease and career growth pick up?'},
      {label: 'Relationship clarity', question: 'What does my chart say about marriage timing?'},
    ],
  },
  {
    slug: 'simha-leo',
    path: '/rashi/simha-leo',
    iconKey: 'leo',
    sanskritName: 'Simha',
    englishName: 'Leo',
    hindiName: 'सिंह',
    rulingPlanet: 'Sun (Surya)',
    element: 'Fire',
    quality: 'Fixed (Sthira)',
    seoTitle: 'Simha Rashi (Leo) Traits & Timing — Divyantar',
    seoDescription:
      'Learn Simha Rashi (Vedic Leo) traits, leadership rhythm, and career or business timing. Ask your exact birth chart question free.',
    headline: 'Simha Rashi (Leo): Presence, Purpose & Timing',
    intro:
      'Ruled by the Sun (Surya), Simha Rashi carries natural self-respect, warmth, and a desire to build work that matters. With Simha Moon or Ascendant, you perform best when given clear responsibility and creative pride in the outcome.',
    traits: [
      'Confident decision-maker who rallies teams around a clear vision.',
      'Generous and principled; values mutual respect in both work and partnerships.',
      'Shines in entrepreneurship, management, public roles, and independent craft.',
      'Grows fastest when timing big leaps with supportive Sun, Mars, and Jupiter windows.',
    ],
    timingFocus: {
      career:
        'Mars and Jupiter act as key supporters for Simha Lagna, often marking visible authority jumps, promotions, or founding moments.',
      money:
        'High-conviction bets succeed best when balanced with disciplined reserves during careful Saturn transit phases.',
      relationships:
        'Warmth and admiration sustain Simha partnerships; giving space for shared decision-making strengthens harmony.',
    },
    whyChartMatters:
      'Your solar and lunar chart details, exact ascendant degree, and active Antardasha determine whether this quarter favours visibility or quiet strategy.',
    sampleQuestion: 'When is my strongest period to step into leadership or start a business?',
    quickChips: [
      {label: 'Start a business', question: 'When should I start my own business?'},
      {label: 'Promotion timing', question: 'When do I have the best chance for leadership growth?'},
      {label: 'Marriage timing', question: 'Which months look most supportive for marriage?'},
    ],
  },
  {
    slug: 'kanya-virgo',
    path: '/rashi/kanya-virgo',
    iconKey: 'virgo',
    sanskritName: 'Kanya',
    englishName: 'Virgo',
    hindiName: 'कन्या',
    rulingPlanet: 'Mercury (Budha)',
    element: 'Earth',
    quality: 'Dual (Dwiswabhava)',
    seoTitle: 'Kanya Rashi (Virgo) Traits & Timing — Divyantar',
    seoDescription:
      'Explore Kanya Rashi (Vedic Virgo) traits, analytical strengths, and career, money, or marriage windows. Try your first question free.',
    headline: 'Kanya Rashi (Virgo): Precision, Craft & Timing',
    intro:
      'Ruled by Mercury (Budha), Kanya Rashi prizes precision, reliability, and thoughtful refinement. People with Kanya Moon or Lagna notice details that turn good plans into dependable results.',
    traits: [
      'Methodical thinker who turns complex decisions into clear checklists and practical routines.',
      'Dependable collaborator; thrives in engineering, healthcare, finance, research, and operations.',
      'High internal standards; knowing a supportive window is open helps curb over-analysis.',
      'Steady daily habits compound into major long-term career and health gains.',
    ],
    timingFocus: {
      career:
        'Mercury and Venus periods frequently reward specialization, role upgrades, and structured career pivots.',
      money:
        'Careful budgeting comes naturally; checking 2nd and 11th house periods helps time higher-return investments calmly.',
      relationships:
        'Consistency and clear communication beat grand gestures; supportive Jupiter transits often bring steady relational milestones.',
    },
    whyChartMatters:
      'A Kanya Moon can pair with any of twelve ascendants and dozens of dasha combinations. Divyantar maps your exact birth chart into clear months and practical next steps.',
    sampleQuestion: 'Which upcoming months favour a career upgrade or relocation for me?',
    quickChips: [
      {label: 'Career switch', question: 'Should I switch jobs in the next 6 to 12 months?'},
      {label: 'Foreign move', question: 'Is foreign study or work supported in my chart?'},
      {label: 'Marriage timing', question: 'When is my best window for marriage?'},
    ],
  },
  {
    slug: 'tula-libra',
    path: '/rashi/tula-libra',
    iconKey: 'libra',
    sanskritName: 'Tula',
    englishName: 'Libra',
    hindiName: 'तुला',
    rulingPlanet: 'Venus (Shukra)',
    element: 'Air',
    quality: 'Movable (Chara)',
    seoTitle: 'Tula Rashi (Libra) Traits & Timing — Divyantar',
    seoDescription:
      'Discover Tula Rashi (Vedic Libra) traits, partnership and career rhythm, and get personalised timing windows from your birth chart.',
    headline: 'Tula Rashi (Libra): Balance, Diplomacy & Timing',
    intro:
      'Ruled by Venus (Shukra), Tula Rashi represents proportion, fairness, and relationship intelligence. With Tula Moon or Ascendant, you weigh trade-offs carefully and excel at bringing people and ideas into alignment.',
    traits: [
      'Calm negotiator who sees multiple sides of a decision before committing.',
      'Strong sense of fairness, design, and partnership building.',
      'Thrives in consulting, law, product leadership, brand building, and client-facing ventures.',
      'Avoids decision paralysis when clear timing windows show when to commit versus wait.',
    ],
    timingFocus: {
      career:
        'Saturn is a yogakaraka for Tula Lagna, rewarding sustained partnerships, institutional roles, and measured scaling.',
      money:
        'Joint ventures, contracts, and balanced portfolios grow steadily when agreements are signed in clear Mercury-Venus windows.',
      relationships:
        'Partnership is central to Tula; evaluating both birth charts together clarifies shared timing and expectations.',
    },
    whyChartMatters:
      'Generic sign forecasts cannot weigh your active Dasha or 7th and 10th house lords. Ask a real-life question to see your exact timing curve.',
    sampleQuestion: 'When is the right window for marriage or a major partnership?',
    quickChips: [
      {label: 'Marriage timing', question: 'When is my strongest window for marriage?'},
      {label: 'Business partnership', question: 'Is starting a business partnership favourable for me?'},
      {label: 'Career growth', question: 'Which months are best for a career move?'},
    ],
  },
  {
    slug: 'vrishchika-scorpio',
    path: '/rashi/vrishchika-scorpio',
    iconKey: 'scorpio',
    sanskritName: 'Vrishchika',
    englishName: 'Scorpio',
    hindiName: 'वृश्चिक',
    rulingPlanet: 'Mars (Mangal)',
    element: 'Water',
    quality: 'Fixed (Sthira)',
    seoTitle: 'Vrishchika Rashi (Scorpio) Traits & Timing — Divyantar',
    seoDescription:
      'Explore Vrishchika Rashi (Vedic Scorpio) traits, focus, and transformation timing — ask your exact birth chart question free.',
    headline: 'Vrishchika Rashi (Scorpio): Depth, Resolve & Timing',
    intro:
      'Ruled by Mars (Mangal), Vrishchika Rashi combines quiet intensity with deep strategic endurance. Individuals with Vrishchika Moon or Lagna rarely settle for surface answers — once committed, they see complex transformations through.',
    traits: [
      'Deep researcher and strategist who excels at high-stakes problem solving.',
      'Fiercely loyal once trust is earned; values privacy and authenticity.',
      'Handles major career or personal pivots with grit when given clear visibility ahead.',
      'Thrives in finance, medicine, technology, investigation, and turnaround leadership.',
    ],
    timingFocus: {
      career:
        'Jupiter, Sun, and Moon periods often bring breakthroughs after periods of quiet preparation and behind-the-scenes skill building.',
      money:
        'Long-term compounding, equity, and disciplined risk management outperform quick speculation.',
      relationships:
        'Emotional depth and honesty anchor Vrishchika bonds; calm communication during intense transits protects trust.',
    },
    whyChartMatters:
      'Vrishchika charts often move in distinct chapters driven by Vimshottari Mahadasha shifts. Seeing your exact 12-month phases helps you prepare early and act calmly.',
    sampleQuestion: 'When does my next strong breakthrough phase begin in career or finances?',
    quickChips: [
      {label: 'Career pivot', question: 'When is the best window for a career breakthrough?'},
      {label: 'Financial growth', question: 'When will my financial phase become stronger?'},
      {label: 'Marriage & relationships', question: 'What does my chart show for relationship stability?'},
    ],
  },
  {
    slug: 'dhanu-sagittarius',
    path: '/rashi/dhanu-sagittarius',
    iconKey: 'sagittarius',
    sanskritName: 'Dhanu',
    englishName: 'Sagittarius',
    hindiName: 'धनु',
    rulingPlanet: 'Jupiter (Guru)',
    element: 'Fire',
    quality: 'Dual (Dwiswabhava)',
    seoTitle: 'Dhanu Rashi (Sagittarius) Traits & Timing — Divyantar',
    seoDescription:
      'Learn Dhanu Rashi (Vedic Sagittarius) traits, growth cycles, and travel or career timing. Check your exact birth chart free.',
    headline: 'Dhanu Rashi (Sagittarius): Vision, Learning & Timing',
    intro:
      'Ruled by Jupiter (Guru), Dhanu Rashi looks toward the horizon — valuing wisdom, independence, and purposeful growth. With Dhanu Moon or Ascendant, you stay energized when learning, mentoring, or expanding into new geographies.',
    traits: [
      'Optimistic, big-picture thinker guided by principles and long-term meaning.',
      'Natural mentor, strategist, educator, or global builder.',
      'Drawn to higher education, travel, cross-border work, and purpose-driven ventures.',
      'Reaches peak execution when big vision is paired with realistic quarterly milestones.',
    ],
    timingFocus: {
      career:
        'Sun, Mars, and Jupiter periods often unlock higher roles, international projects, or independent advisory work.',
      money:
        'Steady wealth grows when optimism is paired with clear savings rules and timed business investments.',
      relationships:
        'Shared values, honesty, and room to grow together keep Dhanu partnerships vibrant.',
    },
    whyChartMatters:
      'Jupiter transits shift every year, while your personal Dasha runs across years and months. Divyantar maps both together so you act when expansion is genuinely supported.',
    sampleQuestion: 'Do I have a strong window for foreign travel, study, or career expansion?',
    quickChips: [
      {label: 'Foreign travel', question: 'When do I have the strongest yoga for moving abroad?'},
      {label: 'Career expansion', question: 'Which months are best for a big career leap?'},
      {label: 'Business launch', question: 'Is the coming year supportive for launching a venture?'},
    ],
  },
  {
    slug: 'makara-capricorn',
    path: '/rashi/makara-capricorn',
    iconKey: 'capricorn',
    sanskritName: 'Makara',
    englishName: 'Capricorn',
    hindiName: 'मकर',
    rulingPlanet: 'Saturn (Shani)',
    element: 'Earth',
    quality: 'Movable (Chara)',
    seoTitle: 'Makara Rashi (Capricorn) Traits & Timing — Divyantar',
    seoDescription:
      'Explore Makara Rashi (Vedic Capricorn) traits, Saturn cycles, and career or money timing. Ask your exact birth chart question free.',
    headline: 'Makara Rashi (Capricorn): Discipline, Scale & Timing',
    intro:
      'Ruled by Saturn (Shani), Makara Rashi values structure, accountability, and measurable progress. Those with Makara Moon or Lagna often mature early, shoulder real responsibility, and achieve their strongest gains through steady compounding.',
    traits: [
      'Disciplined strategist who builds durable careers, businesses, and family security.',
      'Calm under pressure; prefers proof and execution over loud promises.',
      'Excels in operations, finance, infrastructure, engineering, and executive leadership.',
      'Benefits deeply from pacing workload and recognising when Saturn transitions from testing to rewarding.',
    ],
    timingFocus: {
      career:
        'Venus acts as a yogakaraka for Makara Lagna; Venus and Mercury dashas frequently convert years of hard work into visible status.',
      money:
        'Real estate, long-term equity, and structured business cash flows align closely with Makara temperament.',
      relationships:
        'Dependability and shared life goals matter deeply; making space for warmth alongside ambition strengthens close bonds.',
    },
    whyChartMatters:
      'Makara natives often wonder when a long stretch of heavy responsibility will pay off. Your exact Dasha and Saturn transit house reveal when momentum opens up.',
    sampleQuestion: 'When will my career efforts turn into a clear promotion or financial jump?',
    quickChips: [
      {label: 'Career payoff', question: 'When will my career momentum and recognition pick up?'},
      {label: 'Business scale', question: 'When is the best period to expand my business?'},
      {label: 'Marriage timing', question: 'Which months favour marriage in my birth chart?'},
    ],
  },
  {
    slug: 'kumbha-aquarius',
    path: '/rashi/kumbha-aquarius',
    iconKey: 'aquarius',
    sanskritName: 'Kumbha',
    englishName: 'Aquarius',
    hindiName: 'कुंभ',
    rulingPlanet: 'Saturn (Shani)',
    element: 'Air',
    quality: 'Fixed (Sthira)',
    seoTitle: 'Kumbha Rashi (Aquarius) Traits & Timing — Divyantar',
    seoDescription:
      'Discover Kumbha Rashi (Vedic Aquarius) traits, innovation and career timing, and get an exact birth chart reading free.',
    headline: 'Kumbha Rashi (Aquarius): Originality, Systems & Timing',
    intro:
      'Ruled by Saturn (Shani), Kumbha Rashi blends independent thinking with systems-level perspective. People with Kumbha Moon or Ascendant look beyond convention, spotting patterns in technology, communities, and long-term markets.',
    traits: [
      'Original thinker who enjoys building scalable systems, products, or community-led ideas.',
      'Values intellectual freedom, authenticity, and principled work.',
      'Steady behind-the-scenes persistence once convinced a goal is worth pursuing.',
      'Balances independence with strong networks when timing collaborations well.',
    ],
    timingFocus: {
      career:
        'Venus is a yogakaraka for Kumbha Lagna; Venus and Saturn periods often align with breakthroughs in tech, research, and leadership.',
      money:
        'Network-driven opportunities and scalable income streams flourish when paired with disciplined reserves.',
      relationships:
        'Friendship, mutual respect, and personal space form the bedrock of thriving Kumbha relationships.',
    },
    whyChartMatters:
      'Because Saturn transits affect Kumbha charts across multi-year arcs, checking your exact Antardasha helps separate short-term pauses from major openings.',
    sampleQuestion: 'Which months ahead are best for my career change or new venture?',
    quickChips: [
      {label: 'Job switch', question: 'Should I switch jobs this year or build skills first?'},
      {label: 'Startup timing', question: 'When is a supportive window to launch my venture?'},
      {label: 'Foreign opportunity', question: 'Do I have favourable timing for working abroad?'},
    ],
  },
  {
    slug: 'meena-pisces',
    path: '/rashi/meena-pisces',
    iconKey: 'pisces',
    sanskritName: 'Meena',
    englishName: 'Pisces',
    hindiName: 'मीन',
    rulingPlanet: 'Jupiter (Guru)',
    element: 'Water',
    quality: 'Dual (Dwiswabhava)',
    seoTitle: 'Meena Rashi (Pisces) Traits & Timing — Divyantar',
    seoDescription:
      'Explore Meena Rashi (Vedic Pisces) traits, creativity, and timing windows — ask your personalised birth chart question free.',
    headline: 'Meena Rashi (Pisces): Insight, Empathy & Timing',
    intro:
      'Ruled by Jupiter (Guru), Meena Rashi is reflective, imaginative, and deeply perceptive. Individuals with Meena Moon or Lagna sense subtle undercurrents early and excel in advisory, creative, healing, and strategic roles.',
    traits: [
      'Thoughtful, empathetic observer who sees human motivations clearly.',
      'Creative and adaptable; excels in design, counselling, teaching, research, and global work.',
      'Finds deep clarity when reflective instincts are anchored to clear schedules and boundaries.',
      'Flourishes during supportive Jupiter, Moon, and Mars cycles.',
    ],
    timingFocus: {
      career:
        'Jupiter and Mars periods frequently bring recognition, global assignments, or transitions into more meaningful work.',
      money:
        'Clear financial boundaries and planned investments protect peace of mind during shifting transit phases.',
      relationships:
        'Emotional sincerity and shared calm routines nurture long-term Meena partnerships.',
    },
    whyChartMatters:
      'With Meena being the twelfth sign of the zodiac, your exact Nakshatra (Purva Bhadrapada, Uttara Bhadrapada, or Revati) and active Dasha dramatically alter timing. Check your exact chart before deciding.',
    sampleQuestion: 'When do the next 12 months open up for career clarity and peace of mind?',
    quickChips: [
      {label: 'Career direction', question: 'Which months are best for career growth and clarity?'},
      {label: 'Foreign travel', question: 'Is moving or travelling abroad supported for me?'},
      {label: 'Marriage timing', question: 'When is my most supportive window for marriage?'},
    ],
  },
];

export const RASHI_BY_SLUG: Record<ZodiacSlug, RashiPageContent> = Object.fromEntries(
  RASHI_PAGES.map((r) => [r.slug, r])
) as Record<ZodiacSlug, RashiPageContent>;

export const TOPIC_PAGES_EN: readonly TopicPageContent[] = [
  {
    slug: 'career-astrology',
    lang: 'en',
    path: '/career-astrology',
    alternatePath: '/hi/career-astrology',
    eyebrow: 'CAREER TIMING',
    seoTitle: 'Career Astrology & Job Switch Timing — Divyantar',
    seoDescription:
      'Find your best months for a job switch, promotion, or career pivot using exact Vedic Dasha and 10th-house birth chart math. First answer free.',
    h1: 'Career Astrology: Know When to Switch, Negotiate, or Build',
    subheadline:
      'Exact Vedic birth chart timing for job changes, promotions, and role pivots — calm analysis, clear months, and practical next steps.',
    sections: [
      {
        heading: 'How Vedic astrology actually reads career timing',
        paragraphs: [
          'Career decisions rarely fail because of effort alone — more often, people push hard during a consolidation phase or hesitate when an expansion window opens. In classical Vedic astrology (Jyotish), career momentum is never judged from a generic sun-sign horoscope. Instead, it combines your 10th house (karma and profession), 6th house (daily work and competition), 2nd and 11th houses (income and gains), the D-10 Dashamsha divisional chart, and your active Vimshottari Mahadasha and Antardasha.',
          'When a supportive planetary period activates your 10th lord or 11th house while Jupiter and Saturn form constructive transits, interviews convert faster, negotiations land more smoothly, and role transitions stick. Conversely, when slower or testing transits dominate, preparing quietly — sharpening skills, updating your portfolio, and shortlisting target teams — delivers far better outcomes than an impulsive resignation.',
        ],
      },
      {
        heading: 'Timing a job switch, promotion, or career pivot',
        paragraphs: [
          'Divyantar turns your exact birth date, time, and place into a clear 3-phase timing roadmap. First, we identify your current baseline: whether the next few months favour active interviewing, internal negotiation, or quiet skill consolidation. Second, we pinpoint specific upcoming months where career visibility and conversion odds peak, alongside careful stretches where contract details and role expectations deserve extra scrutiny.',
          'Rather than offering vague predictions or fear-based warnings about planetary doshas, every answer pairs chart reasoning with concrete actions — when to start outreach, when to schedule compensation discussions, and what signals to verify before signing an offer letter.',
        ],
      },
      {
        heading: 'Built for real-world decisions, not superstition',
        paragraphs: [
          'Whether you are deciding between two job offers, weighing an MBA or upskilling break, or wondering if 2027 is the right year to move into leadership, your birth chart works best as a decision calendar. You remain in complete control of your career; Vedic timing simply helps you align your effort with the months that carry natural tailwinds.',
        ],
      },
    ],
    faqs: [
      {
        q: 'Can Vedic astrology show the best months for a job switch?',
        a: 'Yes. By combining your active Vimshottari Mahadasha-Antardasha with 10th-house and 11th-house transits of Jupiter and Saturn, your chart highlights months with stronger interview conversion and role stability versus months better suited for preparation.',
      },
      {
        q: 'What if I do not know my exact birth time for a career reading?',
        a: 'You can enter an approximate window or mark birth time as unknown. Divyantar adjusts the reading to rely on Moon-chart (Chandra Lagna) transits and broader Dasha periods, and clearly notes the confidence level.',
      },
      {
        q: 'Does Divyantar recommend expensive remedies for career blocks?',
        a: 'Never. Divyantar is strictly non-fear-based with zero gemstone or ritual upsells. You get transparent chart reasoning, clear timing windows, and practical career steps you can act on immediately.',
      },
    ],
    sampleQuestion: 'Should I switch jobs this year, and which months are strongest?',
    quickChips: [
      {label: 'Job switch timing', question: 'Should I switch jobs this year, and which months are strongest?'},
      {label: 'Promotion window', question: 'When is my strongest window for a promotion or hike?'},
      {label: 'Career pivot', question: 'Is the next 12 months good for changing my career track?'},
    ],
    ctaHeading: 'Ask your career timing question',
    ctaSubtext: 'Enter your question below — your first birth-chart answer is free.',
    ctaButtonLabel: 'Get my free answer →',
  },
  {
    slug: 'marriage-timing',
    lang: 'en',
    path: '/marriage-timing',
    alternatePath: '/hi/marriage-timing',
    eyebrow: 'MARRIAGE TIMING',
    seoTitle: 'Marriage Timing & Compatibility Astrology — Divyantar',
    seoDescription:
      'Discover supportive marriage windows and grounded Kundali compatibility from your exact Vedic birth chart. Ask your first question free.',
    h1: 'Marriage Timing: Clear Windows & Grounded Compatibility',
    subheadline:
      'Understand when commitment windows open in your Vedic chart — without fear-based dosha panic or vague timelines.',
    sections: [
      {
        heading: 'How your Vedic chart maps marriage timing',
        paragraphs: [
          'Questions about marriage timing are among the most personal decisions families and individuals navigate. In Vedic astrology, marriage readiness and commitment windows are evaluated through the 7th house (partnership), its ruling planet, Venus (and Jupiter for clarity of commitment), the D-9 Navamsha chart, and the unfolding Vimshottari Mahadasha and Antardasha.',
          'Strong marriage windows typically open when your running Dasha connects to the 7th house, 2nd house (family expansion), or 11th house (fulfilment of wishes), reinforced by Jupiter or Saturn aspecting key natal points. Rather than giving a single rigid date, a careful reading maps the months when meeting aligned partners, holding serious family conversations, or formalising engagement flows with the least friction.',
        ],
      },
      {
        heading: 'Calm compatibility without fear-based labels',
        paragraphs: [
          'Many people feel anxious after seeing raw Guna Milan scores or alarming labels like Manglik dosha presented without context. Traditional Jyotish was never meant to induce fear. Real compatibility looks at emotional temperament, communication patterns, life-stage alignment, and how both partners’ Dasha timelines overlap over the coming years.',
          'On Divyantar, compatibility and marriage timing are explained in plain, respectful language — highlighting natural strengths, practical areas where honest conversation helps before marriage, and shared windows that support big milestones together.',
        ],
      },
      {
        heading: 'Practical guidance for your exact stage',
        paragraphs: [
          'Whether you are actively meeting prospects, deciding whether to commit to someone you already know, or planning wedding timing with your partner, your chart gives you a calm timeline. You see which upcoming quarters favour active introductions, which periods invite patience and clearer boundaries, and what practical questions to align on next.',
        ],
      },
    ],
    faqs: [
      {
        q: 'How does Vedic astrology estimate marriage timing?',
        a: 'It examines your 7th house, Venus/Jupiter strength, D-9 Navamsha placements, active Vimshottari Dasha periods, and double transits of Jupiter and Saturn to identify the months most supportive for commitment.',
      },
      {
        q: 'Can I check compatibility if I already have a partner in mind?',
        a: 'Yes. You can save your partner’s birth profile inside Divyantar to ask couple questions or unlock a full Couple Report with plain-language 8-koota analysis and shared timing windows.',
      },
      {
        q: 'Will Divyantar scare me about Manglik or other doshas?',
        a: 'No. We explain chart factors objectively and calmly, focusing on temperament, communication, and timing rather than fear-based claims or costly ritual upsells.',
      },
    ],
    sampleQuestion: 'When is my strongest window for marriage in the next two years?',
    quickChips: [
      {label: 'Marriage window', question: 'When is my strongest window for marriage in the next two years?'},
      {label: 'Love vs arranged', question: 'What does my chart indicate about marriage timing and partner fit?'},
      {label: 'Ready to commit', question: 'Is 2027 a supportive year for engagement or marriage?'},
    ],
    ctaHeading: 'Ask your marriage timing question',
    ctaSubtext: 'Private, calm birth-chart guidance — your first answer is free.',
    ctaButtonLabel: 'Get my free answer →',
  },
  {
    slug: 'business-timing',
    lang: 'en',
    path: '/business-timing',
    alternatePath: '/hi/business-timing',
    eyebrow: 'BUSINESS & MONEY TIMING',
    seoTitle: 'Business & Startup Timing Astrology — Divyantar',
    seoDescription:
      'Know when to launch a business, scale, or hold cash using Vedic 7th, 10th, and 11th house Dasha math. Practical steps, first answer free.',
    h1: 'Business Timing: When to Launch, Scale, or Protect Cash',
    subheadline:
      'Use your exact Vedic birth chart to sequence launches, partnerships, and capital commitments with calm discipline.',
    sections: [
      {
        heading: 'Job vs business in your Vedic birth chart',
        paragraphs: [
          'Deciding whether to start a business — and exactly when to leave a steady salary or deploy savings — carries real financial weight. In Vedic astrology, entrepreneurial appetite and business cash flow are studied through the 3rd house (courage and self-effort), 7th house (trade, clients, and partnerships), 10th house (execution and authority), 11th house (revenue and networks), and the strength of Mercury, Saturn, and Jupiter.',
          'Just as important as natal potential is timing. Even a strong entrepreneurial chart goes through alternating seasons: preparation phases ideal for validating demand as a side project, expansion windows where client acquisition and partnerships accelerate, and cautious periods where protecting working capital and tightening unit economics beats rapid hiring.',
        ],
      },
      {
        heading: 'Sequencing your launch and expansion windows',
        paragraphs: [
          'Divyantar calculates your Lahiri sidereal chart and Vimshottari Dasha down to the month so you can plan business milestones like a founder. Each reading breaks the year into clear phases — highlighting the best months to register, launch, pitch investors, or onboard co-founders, alongside careful periods where contracts, debt, or speculative bets require extra guardrails.',
          'Our guidance never replaces financial modelling or legal due diligence. Instead, it acts as a personal timing lens that helps you decide whether to go all-in immediately, build a lean pilot first, or wait a quarter for stronger planetary tailwinds.',
        ],
      },
      {
        heading: 'Clarity on partnerships and risk appetite',
        paragraphs: [
          'Many founders also ask whether to build solo or with a partner, or when revenue momentum will stabilize after an early slog. By examining your 7th-house lord, 2nd-house savings stability, and active Antardasha, you receive grounded, jargon-free guidance tailored to your real business situation.',
        ],
      },
    ],
    faqs: [
      {
        q: 'Can my birth chart show whether business or a job suits me better?',
        a: 'Yes. Comparing the strength of your 6th house (service/employment) against your 3rd, 7th, and 10th houses — plus your active Dasha — clarifies whether independent business, side-building, or salaried leadership fits this chapter best.',
      },
      {
        q: 'What makes a good timing window to launch a startup or shop?',
        a: 'Supportive launch windows generally combine constructive 10th and 11th house Dasha links with steady Mercury and Jupiter transits, helping early customer traction and cash-flow stability.',
      },
      {
        q: 'Is this financial or investment advice?',
        a: 'No. Divyantar provides Vedic timing insights for personal reflection and planning. Always pair timing guidance with sound financial budgets and qualified advisors.',
      },
    ],
    sampleQuestion: 'When should I start my business, or should I validate it alongside my job first?',
    quickChips: [
      {label: 'Start a business', question: 'When should I start my business this year or next?'},
      {label: 'Solo vs partner', question: 'Does my chart favour building solo or with a business partner?'},
      {label: 'Scale & cash flow', question: 'Which upcoming months are strongest for business revenue growth?'},
    ],
    ctaHeading: 'Ask your business timing question',
    ctaSubtext: 'Get exact timing phases and practical steps — first answer free.',
    ctaButtonLabel: 'Get my free answer →',
  },
  {
    slug: 'foreign-travel-yoga',
    lang: 'en',
    path: '/foreign-travel-yoga',
    alternatePath: '/hi/foreign-travel-yoga',
    eyebrow: 'FOREIGN TRAVEL & RELOCATION',
    seoTitle: 'Foreign Travel & Settlement Yoga Timing — Divyantar',
    seoDescription:
      'Check foreign travel, study abroad, and relocation timing in your Vedic birth chart (9th & 12th house Dasha math). First answer free.',
    h1: 'Foreign Travel Yoga: Study, Work & Relocation Timing',
    subheadline:
      'See if and when your birth chart opens strong windows for moving abroad, higher studies, or international career roles.',
    sections: [
      {
        heading: 'What creates Foreign Travel Yoga in Vedic astrology',
        paragraphs: [
          'In Vedic astrology, overseas travel, foreign education, and long-term settlement abroad are read through specific house combinations — never guesswork. The 9th house governs long-distance journeys and higher studies, the 12th house represents distant lands and settling away from one’s birthplace, the 4th house reflects home and relocation, and movable signs (Mesh, Karka, Tula, Makara) alongside Rahu, Saturn, and Jupiter add momentum for crossing borders.',
          'When links form between your 1st, 4th, 9th, 10th, and 12th houses, your chart carries natural potential for international mobility. Whether that expresses as short business trips, a master’s degree abroad, an overseas job transfer, or permanent residency depends on which houses and planets are strongest.',
        ],
      },
      {
        heading: 'Pinpointing visa, admission, and relocation windows',
        paragraphs: [
          'Having foreign yoga in a natal chart is only half the picture — timing determines when applications, interviews, and paperwork actually move smoothly. Divyantar examines your active Vimshottari Mahadasha, Antardasha, and key planetary transits to highlight the months when 9th and 12th house activations peak.',
          'You see clear phases: when to prepare exams, shortlist universities, or apply to global roles; when offer letters and relocation approvals tend to accelerate; and which stretches call for extra patience with documentation and timelines.',
        ],
      },
      {
        heading: 'Practical clarity before a big move',
        paragraphs: [
          'Relocating to another country affects career trajectory, family plans, and savings all at once. A calm Vedic timing reading helps you weigh whether moving abroad now advances your broader 3-year arc, or whether building experience at home first puts you in a stronger position for a later window.',
        ],
      },
    ],
    faqs: [
      {
        q: 'Which houses indicate foreign travel or settling abroad?',
        a: 'Primarily the 9th house (long travel and higher education), 12th house (foreign lands and settlement), and 4th house (change of residence), supported by 10th-house links for overseas career transfers.',
      },
      {
        q: 'Can my chart distinguish between short travel and long-term settlement?',
        a: 'Yes. Stronger 3rd and 9th house links typically favour periodic travel or education, while sustained 4th–12th house and Rahu/Saturn Dasha activations more often indicate multi-year relocation.',
      },
      {
        q: 'How far ahead can I check relocation timing?',
        a: 'Your first free question maps the key phases over the coming 12 to 24 months, and you can explore deeper yearly timing whenever you need more detail.',
      },
    ],
    sampleQuestion: 'Do I have foreign travel or settlement yoga, and when is my best window?',
    quickChips: [
      {label: 'Work abroad', question: 'When is my strongest window for getting a job abroad?'},
      {label: 'Study abroad', question: 'Is the coming year supportive for higher studies abroad?'},
      {label: 'PR / Settlement', question: 'Does my chart support long-term foreign settlement?'},
    ],
    ctaHeading: 'Check your foreign travel timing',
    ctaSubtext: 'Ask about study, work, or relocation — your first answer is free.',
    ctaButtonLabel: 'Get my free answer →',
  },
];

export const TOPIC_PAGES_HI: readonly TopicPageContent[] = [
  {
    slug: 'career-astrology',
    lang: 'hi',
    path: '/hi/career-astrology',
    alternatePath: '/career-astrology',
    eyebrow: 'करियर टाइमिंग',
    seoTitle: 'करियर ज्योतिष और जॉब बदलाव समय — दिव्यांतर',
    seoDescription:
      'अपनी सटीक वैदिक जन्म कुंडली और दशा गणना से जानें जॉब स्विच, प्रमोशन और करियर बदलाव के सबसे अनुकूल महीने। पहला उत्तर मुफ़्त।',
    h1: 'करियर ज्योतिष: जॉब बदलने, प्रमोशन और तैयारी का सही समय जानें',
    subheadline:
      'आपकी सटीक जन्म कुंडली, दशम भाव और विंशोत्तरी दशा पर आधारित स्पष्ट महीने और व्यावहारिक कदम — बिना किसी डर के।',
    sections: [
      {
        heading: 'वैदिक ज्योतिष में करियर का सही समय कैसे देखा जाता है',
        paragraphs: [
          'करियर के फैसले केवल मेहनत से नहीं, बल्कि सही समय पर उठाए गए कदम से सफल होते हैं। कई बार हम स्थिरता के दौर में जल्दबाज़ी कर बैठते हैं, या जब अनुकूल समय खुलता है तब संकोच में अवसर छोड़ देते हैं। पारंपरिक वैदिक ज्योतिष में करियर की गति सामान्य राशिफल से नहीं, बल्कि आपकी जन्म कुंडली के दशम भाव (कर्म और पद), षष्ठ भाव (प्रतियोगिता और दैनिक कार्य), द्वितीय व एकादश भाव (आय और लाभ), दशमांश (D-10) वर्ग कुंडली तथा सक्रिय विंशोत्तरी महादशा और अंतर्दशा से देखी जाती है।',
          'जब अनुकूल दशा और गुरु-शनि का गोचर दशम या एकादश भाव को सक्रिय करते हैं, तो इंटरव्यू में सफलता, वेतन वृद्धि और नए रोल में स्थायित्व स्वाभाविक रूप से बढ़ जाता है। वहीं सतर्क महीनों में बिना सोचे इस्तीफ़ा देने के बजाय कौशल निखारना और सही कंपनियों की तैयारी करना अधिक लाभकारी रहता है।',
        ],
      },
      {
        heading: 'जॉब स्विच, प्रमोशन और नए रोल की स्पष्ट समय-रेखा',
        paragraphs: [
          'दिव्यांतर आपकी सटीक जन्म तिथि, समय और स्थान से अगले महीनों को तीन स्पष्ट चरणों में दिखाता है। सबसे पहले हम वर्तमान दौर को समझते हैं — क्या अभी सक्रिय रूप से आवेदन करने का समय है या भीतर से तैयारी करने का। इसके बाद वे विशेष महीने बताए जाते हैं जहाँ अवसर, बातचीत और निर्णय में स्पष्ट बढ़त मिलती है।',
          'हम किसी भी प्रकार के भय या महँगे उपायों की बात नहीं करते। हर उत्तर में सरल कुंडली तर्क के साथ व्यावहारिक कदम दिए जाते हैं — जैसे रिज़्यूमे अपडेट कब करें, सैलरी बातचीत कब रखें और ऑफर स्वीकार करने से पहले किन बातों पर ध्यान दें।',
        ],
      },
      {
        heading: 'वास्तविक जीवन के निर्णयों के लिए स्पष्ट मार्गदर्शन',
        paragraphs: [
          'चाहे आप दो जॉब ऑफर के बीच चुन रहे हों, नई भूमिका में जाने की सोच रहे हों या करियर की दिशा बदलना चाहते हों, आपकी जन्म कुंडली एक शांत निर्णय कैलेंडर की तरह काम करती है। निर्णय हमेशा आपका रहता है; सही समय की समझ आपके प्रयास को सही दिशा देती है।',
        ],
      },
    ],
    faqs: [
      {
        q: 'क्या जन्म कुंडली से जॉब बदलने के सबसे अच्छे महीने पता चल सकते हैं?',
        a: 'हाँ। आपकी सक्रिय महादशा-अंतर्दशा और दशम व एकादश भाव पर गुरु-शनि के गोचर को मिलाकर वे महीने स्पष्ट दिखते हैं जब इंटरव्यू और नई भूमिका में सफलता की संभावना अधिक होती है।',
      },
      {
        q: 'यदि मुझे अपना सटीक जन्म समय न पता हो तो क्या करें?',
        a: 'आप अनुमानित समय चुन सकते हैं या समय अज्ञात बता सकते हैं। दिव्यांतर चंद्र कुंडली और बड़े दशा चक्रों के आधार पर उत्तर देता है और स्पष्ट रूप से विश्वसनीयता स्तर बताता है।',
      },
      {
        q: 'क्या दिव्यांतर करियर के लिए महँगे रत्न या पूजा का सुझाव देता है?',
        a: 'बिलकुल नहीं। दिव्यांतर पूरी तरह शांत, तार्किक और व्यावहारिक मार्गदर्शन देता है — कोई डर नहीं और कोई उपाय बेचने का दबाव नहीं।',
      },
    ],
    sampleQuestion: 'क्या मुझे इस साल जॉब बदलनी चाहिए और कौन से महीने सबसे अच्छे हैं?',
    quickChips: [
      {label: 'जॉब बदलाव', question: 'क्या मुझे इस साल जॉब बदलनी चाहिए और कौन से महीने सबसे अच्छे हैं?'},
      {label: 'प्रमोशन समय', question: 'मेरी कुंडली में प्रमोशन या सैलरी बढ़ने का सबसे मजबूत समय कब है?'},
      {label: 'करियर दिशा', question: 'क्या अगले 12 महीने करियर ट्रैक बदलने के लिए अनुकूल हैं?'},
    ],
    ctaHeading: 'अपना करियर समय प्रश्न पूछें',
    ctaSubtext: 'नीचे अपना सवाल लिखें — आपकी जन्म कुंडली से पहला उत्तर बिल्कुल मुफ़्त है।',
    ctaButtonLabel: 'मेरा मुफ़्त उत्तर पाएं →',
  },
  {
    slug: 'marriage-timing',
    lang: 'hi',
    path: '/hi/marriage-timing',
    alternatePath: '/marriage-timing',
    eyebrow: 'विवाह समय',
    seoTitle: 'विवाह समय और कुंडली मिलान मार्गदर्शन — दिव्यांतर',
    seoDescription:
      'अपनी वैदिक जन्म कुंडली और सप्तम भाव दशा से जानें विवाह के अनुकूल महीने और शांत, स्पष्ट अनुकूलता। पहला उत्तर मुफ़्त।',
    h1: 'विवाह समय: अनुकूल महीने और शांत कुंडली अनुकूलता',
    subheadline:
      'डरावने दोषों या अस्पष्ट भविष्यवाणियों के बिना समझें कि आपकी जन्म कुंडली में विवाह और साझेदारी का सही समय कब खुलता है।',
    sections: [
      {
        heading: 'वैदिक कुंडली में विवाह का समय कैसे देखा जाता है',
        paragraphs: [
          'विवाह का निर्णय व्यक्ति और परिवार दोनों के लिए जीवन के सबसे महत्वपूर्ण पड़ावों में से एक है। वैदिक ज्योतिष में विवाह का समय सप्तम भाव (जीवनसाथी और साझेदारी), सप्तमेश, शुक्र व गुरु की स्थिति, नवमांश (D-9) कुंडली और आपकी सक्रिय विंशोत्तरी महादशा व अंतर्दशा से देखा जाता है।',
          'जब दशा सप्तम, द्वितीय (परिवार विस्तार) या एकादश भाव से जुड़ती है और गुरु-शनि का गोचर सहायक होता है, तब अच्छे प्रस्ताव आने, बातचीत आगे बढ़ने और विवाह तय होने की संभावना स्वाभाविक रूप से मजबूत होती है। एक कठोर तारीख थोपने के बजाय हम उन महीनों को स्पष्ट करते हैं जहाँ समझ और सामंजस्य सबसे बेहतर बनता है।',
        ],
      },
      {
        heading: 'दोष के डर के बिना संतुलित कुंडली मिलान',
        paragraphs: [
          'अक्सर केवल गुण मिलान के अंक या मांगलिक जैसे शब्दों को बिना संदर्भ देखकर परिवार अनावश्यक तनाव में आ जाता है। सच्चा वैदिक ज्योतिष कभी डराने के लिए नहीं बना। वास्तविक अनुकूलता दोनों व्यक्तियों के स्वभाव, संवाद शैली, जीवन मूल्यों और आने वाले वर्षों की साझा दशा के तालमेल से समझी जाती है।',
          'दिव्यांतर पर विवाह समय और जोड़ी अनुकूलता को सरल, सम्मानजनक भाषा में समझाया जाता है — कहाँ स्वाभाविक तालमेल है, किन विषयों पर विवाह से पहले खुलकर बात करना उपयोगी है, और कौन से महीने शुभ शुरुआत के लिए अनुकूल हैं।',
        ],
      },
      {
        heading: 'आपके वर्तमान चरण के अनुसार व्यावहारिक स्पष्टता',
        paragraphs: [
          'चाहे आप अभी जीवनसाथी की तलाश शुरू कर रहे हों, किसी विशेष रिश्ते को आगे बढ़ाने का निर्णय ले रहे हों या सगाई-विवाह के महीने तय कर रहे हों, आपकी जन्म कुंडली आपको शांत दृष्टिकोण देती है।',
        ],
      },
    ],
    faqs: [
      {
        q: 'कुंडली से विवाह के अनुकूल महीने कैसे पता चलते हैं?',
        a: 'सप्तम भाव, शुक्र और गुरु की स्थिति, नवमांश कुंडली, सक्रिय विंशोत्तरी दशा और गुरु-शनि के गोचर के संयोजन से वे महीने पहचाने जाते हैं जब विवाह या सगाई के योग मजबूत होते हैं।',
      },
      {
        q: 'क्या मैं अपने पार्टनर की कुंडली के साथ अनुकूलता भी देख सकता हूँ?',
        a: 'हाँ। आप दिव्यांतर ऐप में पार्टनर का जन्म विवरण जोड़कर जोड़ी प्रश्न पूछ सकते हैं या सरल भाषा में पूरी कपल रिपोर्ट देख सकते हैं।',
      },
      {
        q: 'क्या दिव्यांतर मांगलिक या अन्य दोष बताकर डराता है?',
        a: 'नहीं। हम हर ग्रह स्थिति को शांत और तथ्यात्मक रूप से समझाते हैं, ताकि आप सही संवाद और तैयारी के साथ निर्णय ले सकें।',
      },
    ],
    sampleQuestion: 'अगले दो वर्षों में मेरी कुंडली में विवाह का सबसे मजबूत समय कब है?',
    quickChips: [
      {label: 'विवाह का समय', question: 'अगले दो वर्षों में मेरी कुंडली में विवाह का सबसे मजबूत समय कब है?'},
      {label: '2027 में विवाह', question: 'क्या 2027 मेरे विवाह या सगाई के लिए अनुकूल वर्ष है?'},
      {label: 'रिश्ते की स्पष्टता', question: 'मेरी कुंडली में जीवनसाथी और विवाह के संकेत क्या कहते हैं?'},
    ],
    ctaHeading: 'अपना विवाह समय प्रश्न पूछें',
    ctaSubtext: 'निजी, शांत और सटीक जन्म कुंडली उत्तर — पहला उत्तर मुफ़्त है।',
    ctaButtonLabel: 'मेरा मुफ़्त उत्तर पाएं →',
  },
  {
    slug: 'business-timing',
    lang: 'hi',
    path: '/hi/business-timing',
    alternatePath: '/business-timing',
    eyebrow: 'व्यापार और धन समय',
    seoTitle: 'व्यापार और स्टार्टअप समय ज्योतिष — दिव्यांतर',
    seoDescription:
      'जन्म कुंडली के सप्तम, दशम व एकादश भाव की दशा से जानें व्यापार शुरू करने, विस्तार या बचत का सही समय। पहला उत्तर मुफ़्त।',
    h1: 'व्यापार समय: नया काम कब शुरू करें, बढ़ाएं या पूंजी सुरक्षित रखें',
    subheadline:
      'अपनी वैदिक जन्म कुंडली के आधार पर व्यापार शुरुआत, साझेदारी और निवेश के लिए स्पष्ट महीने और व्यावहारिक कदम जानें।',
    sections: [
      {
        heading: 'कुंडली में नौकरी बनाम व्यापार और सही समय',
        paragraphs: [
          'नया व्यापार शुरू करने, नौकरी छोड़ने या अपनी बचत लगाने का फैसला बड़ा आर्थिक कदम होता है। वैदिक ज्योतिष में उद्यमिता और व्यापारिक स्थिरता को तृतीय भाव (साहस और पहल), सप्तम भाव (ग्राहक और साझेदारी), दशम भाव (कर्म और नेतृत्व), एकादश भाव (आय और नेटवर्क) तथा बुध, शनि और गुरु की स्थिति से समझा जाता है।',
          'जन्म क्षमता जितना ही महत्वपूर्ण है सही समय। मजबूत व्यापारिक कुंडली में भी अलग-अलग चरण आते हैं — कुछ महीने नौकरी के साथ पायलट मॉडल आज़माने के लिए बेहतर होते हैं, कुछ महीने नए ग्राहक और विस्तार के लिए, और कुछ सतर्क महीने पूंजी बचाने व खर्च नियंत्रित रखने के लिए।',
        ],
      },
      {
        heading: 'व्यापार शुरुआत और विस्तार की चरणबद्ध योजना',
        paragraphs: [
          'दिव्यांतर आपकी लाहिरी जन्म कुंडली और विंशोत्तरी दशा की गणना करके आने वाले वर्ष को स्पष्ट चरणों में बाँटता है। आपको पता चलता है कि कब कंपनी या दुकान की शुरुआत करना अनुकूल है, कब साझेदारी के समझौते करना ठीक रहेगा और किन महीनों में बड़े ऋण या जोखिम भरे निवेश से बचना समझदारी है।',
          'यह मार्गदर्शन वित्तीय योजना या कानूनी सलाह का विकल्प नहीं है, बल्कि एक समय-दृष्टि है जो आपकी मेहनत और पूंजी को अधिक सुरक्षित व संतुलित बनाती है।',
        ],
      },
      {
        heading: 'साझेदारी और आय स्थिरता पर स्पष्ट दृष्टि',
        paragraphs: [
          'चाहे आप अकेले काम शुरू करना चाहते हों या किसी पार्टनर के साथ, या मौजूदा व्यापार में आय की रफ्तार समझना चाहते हों — अपनी वास्तविक स्थिति के साथ प्रश्न पूछें और सरल, स्पष्ट उत्तर पाएं।',
        ],
      },
    ],
    faqs: [
      {
        q: 'क्या कुंडली बता सकती है कि मेरे लिए व्यापार बेहतर है या नौकरी?',
        a: 'हाँ। षष्ठ भाव (नौकरी) की तुलना तृतीय, सप्तम और दशम भाव तथा आपकी चल रही दशा से करने पर स्पष्ट होता है कि अभी स्वतंत्र व्यापार, साइड-बिज़नेस या नौकरी में आगे बढ़ना अधिक अनुकूल है।',
      },
      {
        q: 'व्यापार शुरू करने के लिए अनुकूल समय कैसे तय होता है?',
        a: 'दशम और एकादश भाव से जुड़ी अनुकूल दशा तथा बुध और गुरु के सहायक गोचर नए काम की शुरुआत और शुरुआती नकदी प्रवाह के लिए मजबूत आधार देते हैं।',
      },
      {
        q: 'क्या यह वित्तीय या निवेश सलाह है?',
        a: 'नहीं। दिव्यांतर वैदिक समय मार्गदर्शन देता है। बड़े आर्थिक निर्णयों के लिए हमेशा बजट और योग्य वित्तीय सलाहकार की मदद लें।',
      },
    ],
    sampleQuestion: 'मुझे अपना व्यापार कब शुरू करना चाहिए — अभी या नौकरी के साथ पहले टेस्ट करूँ?',
    quickChips: [
      {label: 'व्यापार की शुरुआत', question: 'मुझे अपना व्यापार कब शुरू करना चाहिए?'},
      {label: 'साझेदारी या अकेले', question: 'क्या मेरी कुंडली में पार्टनरशिप या अकेले व्यापार करना बेहतर है?'},
      {label: 'व्यापार विस्तार', question: 'अगले 12 महीनों में व्यापार बढ़ाने के सबसे मजबूत महीने कौन से हैं?'},
    ],
    ctaHeading: 'अपना व्यापार समय प्रश्न पूछें',
    ctaSubtext: 'स्पष्ट समय चरण और व्यावहारिक कदम पाएं — पहला उत्तर मुफ़्त है।',
    ctaButtonLabel: 'मेरा मुफ़्त उत्तर पाएं →',
  },
  {
    slug: 'foreign-travel-yoga',
    lang: 'hi',
    path: '/hi/foreign-travel-yoga',
    alternatePath: '/foreign-travel-yoga',
    eyebrow: 'विदेश यात्रा और प्रवास',
    seoTitle: 'विदेश यात्रा और विदेश बसने के योग — दिव्यांतर',
    seoDescription:
      'जन्म कुंडली के नवम और द्वादश भाव की दशा से जानें विदेश पढ़ाई, नौकरी या बसने के अनुकूल महीने। पहला उत्तर मुफ़्त।',
    h1: 'विदेश यात्रा योग: विदेश पढ़ाई, नौकरी और बसने का सही समय',
    subheadline:
      'जानें कि आपकी जन्म कुंडली में विदेश जाने, अंतर्राष्ट्रीय करियर या स्थायी प्रवास के सबसे मजबूत महीने कब खुलते हैं।',
    sections: [
      {
        heading: 'वैदिक कुंडली में विदेश यात्रा योग कैसे बनता है',
        paragraphs: [
          'वैदिक ज्योतिष में विदेश यात्रा, विदेशी विश्वविद्यालय में पढ़ाई और विदेश में नौकरी या बसने के योग स्पष्ट भाव संयोजनों से देखे जाते हैं। नवम भाव लंबी यात्रा और उच्च शिक्षा का है, द्वादश भाव दूर देश और जन्म स्थान से बाहर बसने का संकेत देता है, चतुर्थ भाव निवास परिवर्तन दिखाता है, और चर राशियाँ (मेष, कर्क, तुला, मकर) तथा राहु, शनि व गुरु विदेश गति को बल देते हैं।',
          'जब लग्न, चतुर्थ, नवम, दशम और द्वादश भाव के बीच मजबूत संबंध बनते हैं, तो व्यक्ति के जीवन में अंतर्राष्ट्रीय अवसर आते हैं — चाहे वह अल्पकालिक यात्रा हो, विदेशी डिग्री हो या विदेश में दीर्घकालिक करियर।',
        ],
      },
      {
        heading: 'वीज़ा, एडमिशन और विदेश नौकरी के अनुकूल महीने',
        paragraphs: [
          'कुंडली में योग होने के साथ यह जानना ज़रूरी है कि वह योग कब सक्रिय होगा। दिव्यांतर आपकी चल रही विंशोत्तरी महादशा, अंतर्दशा और गोचर की गणना करके उन महीनों को चिह्नित करता है जब नवम और द्वादश भाव की ऊर्जा चरम पर होती है।',
          'इससे आप साफ देख सकते हैं कि परीक्षा, विश्वविद्यालय आवेदन या अंतर्राष्ट्रीय जॉब आवेदन कब शुरू करें और कब दस्तावेज़ी प्रक्रिया में अतिरिक्त धैर्य रखना चाहिए।',
        ],
      },
      {
        heading: 'बड़े निर्णय से पहले शांत स्पष्टता',
        paragraphs: [
          'दूसरे देश में जाना करियर, परिवार और आर्थिक योजना तीनों को प्रभावित करता है। जन्म कुंडली की समय-रेखा आपको यह तौलने में मदद करती है कि अभी विदेश जाना आपके अगले कुछ वर्षों के लिए कितना सहायक है।',
        ],
      },
    ],
    faqs: [
      {
        q: 'विदेश यात्रा या विदेश में बसने के लिए कौन से भाव देखे जाते हैं?',
        a: 'मुख्य रूप से नवम भाव (लंबी यात्रा व उच्च शिक्षा), द्वादश भाव (विदेश भूमि) और चतुर्थ भाव (निवास परिवर्तन), साथ ही विदेशी नौकरी के लिए दशम भाव का संबंध देखा जाता है।',
      },
      {
        q: 'क्या कुंडली छोटी यात्रा और लंबे प्रवास का अंतर बता सकती है?',
        a: 'हाँ। तृतीय और नवम भाव के योग अक्सर यात्रा व पढ़ाई से जुड़ते हैं, जबकि चतुर्थ-द्वादश संबंध और राहु या शनि की दशा लंबे समय के लिए विदेश प्रवास का संकेत देती है।',
      },
      {
        q: 'मैं कितने समय आगे तक के योग देख सकता हूँ?',
        a: 'आपका पहला मुफ़्त उत्तर आने वाले 12 से 24 महीनों के मुख्य समय चरण दिखाता है, और जरूरत होने पर आप पूरी वार्षिक रिपोर्ट भी देख सकते हैं।',
      },
    ],
    sampleQuestion: 'क्या मेरी कुंडली में विदेश जाने या बसने का योग है और सबसे अच्छा समय कब है?',
    quickChips: [
      {label: 'विदेश में नौकरी', question: 'मेरी कुंडली में विदेश में नौकरी मिलने का सबसे मजबूत समय कब है?'},
      {label: 'विदेश में पढ़ाई', question: 'क्या आने वाला वर्ष विदेश में उच्च शिक्षा के लिए अनुकूल है?'},
      {label: 'विदेश प्रवास', question: 'क्या मेरी कुंडली में लंबे समय के लिए विदेश बसने का योग है?'},
    ],
    ctaHeading: 'अपना विदेश यात्रा समय जानें',
    ctaSubtext: 'पढ़ाई, नौकरी या प्रवास से जुड़ा प्रश्न पूछें — पहला उत्तर मुफ़्त है।',
    ctaButtonLabel: 'मेरा मुफ़्त उत्तर पाएं →',
  },
];

export const ALL_TOPIC_PAGES: readonly TopicPageContent[] = [
  ...TOPIC_PAGES_EN,
  ...TOPIC_PAGES_HI,
];

export const TOPIC_PAGE_BY_PATH: Record<string, TopicPageContent> = Object.fromEntries(
  ALL_TOPIC_PAGES.map((p) => [p.path, p])
);
