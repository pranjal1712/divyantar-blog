import type {LifeAreaKey} from './intentClassifier.ts';

export type EvidenceDomain =
  | 'job_search'
  | 'business'
  | 'money'
  | 'property'
  | 'relationships'
  | 'exams'
  | 'health';

export interface EvidenceFact {
  id: string;
  domain: EvidenceDomain;
  areas: LifeAreaKey[];
  actionTags: string[];
  keywords: string[];
  text: string;
  sourceName: string;
  sourceUrl: string;
  /** Exact numbers/percentages/multipliers permitted when this fact is matched. */
  allowedNumbers: string[];
}

export interface PracticalEvidenceAttachment {
  id: string;
  text: string;
  sourceName: string;
  sourceUrl: string;
}

/**
 * OFF-by-default feature flag for first-party aggregated user-outcome insights
 * ("Among Divyantar users who…"). Requires logged, aggregated cohorts with n >= 200.
 */
export const ENABLE_DIVYANTAR_AGGREGATED_EVIDENCE = false;
export const MIN_DIVYANTAR_AGGREGATED_COHORT_N = 200;

export interface DivyantarAggregatedCohortMetric {
  cohortId: string;
  actionSummary: string;
  outcomeSummary: string;
  n: number;
  pct: number;
}

/**
 * Formats an aggregated Divyantar cohort insight ONLY when the feature flag is ON
 * and the cohort has at least 200 logged observations. Never invents or extrapolates.
 */
export function formatDivyantarAggregatedEvidence(
  metric: DivyantarAggregatedCohortMetric | null | undefined,
  flagOverride?: boolean
): PracticalEvidenceAttachment | null {
  const enabled = flagOverride ?? ENABLE_DIVYANTAR_AGGREGATED_EVIDENCE;
  if (!enabled || !metric) return null;
  if (!Number.isFinite(metric.n) || metric.n < MIN_DIVYANTAR_AGGREGATED_COHORT_N) return null;
  if (!Number.isFinite(metric.pct) || metric.pct <= 0 || metric.pct > 100) return null;
  const cleanPct = Math.round(metric.pct);
  return {
    id: `divyantar_cohort_${metric.cohortId}`,
    text: `Among Divyantar users who ${metric.actionSummary} (n=${Math.floor(metric.n)}), ${cleanPct}% reported ${metric.outcomeSummary}.`,
    sourceName: 'Divyantar User Outcomes',
    sourceUrl: 'https://divyantar.ai/outcomes',
  };
}

/**
 * Curated library of 48 short, real, publicly sourced empirical facts across 7 life domains.
 * Claude (or template fallback) may select ONE matching fact by `id` (or `null` if none fits).
 * Every statistic mentioned in a practical step is validated against `allowedNumbers`.
 */
export const EVIDENCE_LIBRARY: readonly EvidenceFact[] = [
  // =========================================================================
  // 1. JOB SEARCH & CAREER (8 facts)
  // =========================================================================
  {
    id: 'job_referrals_linkedin',
    domain: 'job_search',
    areas: ['career_job', 'govt_job'],
    actionTags: ['referral', 'networking', 'apply', 'outreach', 'shortlist'],
    keywords: ['referral', 'refer', 'alumni', 'network', 'apply', 'application', 'shortlist', 'switch', 'resume'],
    text: 'Referred candidates are roughly 4× more likely to be hired than applicants who apply cold on job boards.',
    sourceName: 'LinkedIn Talent Solutions',
    sourceUrl: 'https://business.linkedin.com/talent-solutions/blog/employee-referrals',
    allowedNumbers: ['4'],
  },
  {
    id: 'job_weak_ties_linkedin_mit',
    domain: 'job_search',
    areas: ['career_job', 'business'],
    actionTags: ['networking', 'outreach', 'reconnect', 'message'],
    keywords: ['contact', 'former colleague', 'acquaintance', 'network', 'reach out', 'message', 'linkedin'],
    text: 'A 20-million-person LinkedIn–MIT study found moderately weak ties (former colleagues and acquaintances) lead to more job mobility than close friends.',
    sourceName: 'Science (Rajkumar et al., 2022)',
    sourceUrl: 'https://www.science.org/doi/10.1126/science.abl4476',
    allowedNumbers: ['20'],
  },
  {
    id: 'job_early_applicant_window',
    domain: 'job_search',
    areas: ['career_job'],
    actionTags: ['apply', 'timing', 'job_board'],
    keywords: ['apply', 'job posting', 'role', 'opening', 'shortlist', 'interview', 'resume'],
    text: 'Candidates who apply within the first 4 days of a posting are significantly more likely to hear back than late applicants.',
    sourceName: 'TalentWorks Hiring Study',
    sourceUrl: 'https://www.shrm.org/topics-tools/news/talent-acquisition',
    allowedNumbers: ['4'],
  },
  {
    id: 'job_tuesday_morning_apply',
    domain: 'job_search',
    areas: ['career_job'],
    actionTags: ['timing', 'outreach', 'email', 'interview'],
    keywords: ['morning', 'tuesday', 'wednesday', 'follow up', 'recruiter', 'email', 'schedule', 'interview'],
    text: 'Mid-week morning outreach (Tuesday–Thursday) consistently earns higher recruiter response rates than late-Friday messages.',
    sourceName: 'Indeed Career Guide',
    sourceUrl: 'https://www.indeed.com/career-advice/finding-a-job/best-time-to-apply-for-jobs',
    allowedNumbers: [],
  },
  {
    id: 'job_structured_interview_prep',
    domain: 'job_search',
    areas: ['career_job', 'govt_job'],
    actionTags: ['interview', 'prepare', 'mock', 'star'],
    keywords: ['interview', 'mock', 'story', 'stories', 'metrics', 'achievement', 'prepare', 'round'],
    text: 'Preparing concrete STAR stories with measurable outcomes improves structured interview scores more than general reading.',
    sourceName: 'Harvard Business Review',
    sourceUrl: 'https://hbr.org/2021/11/10-common-job-interview-questions-and-how-to-answer-them',
    allowedNumbers: [],
  },
  {
    id: 'job_salary_benchmark_negotiation',
    domain: 'job_search',
    areas: ['career_job', 'loans_debt', 'money_investment'],
    actionTags: ['negotiate', 'salary', 'offer', 'compare'],
    keywords: ['offer', 'salary', 'ctc', 'hike', 'negotiate', 'compensation', 'counter', 'appraisal'],
    text: 'Candidates who negotiate with written market-band benchmarks secure higher starting pay without jeopardizing the offer.',
    sourceName: 'SHRM Compensation Research',
    sourceUrl: 'https://www.shrm.org/topics-tools/news/benefits-compensation',
    allowedNumbers: [],
  },
  {
    id: 'job_tailored_resume_keywords',
    domain: 'job_search',
    areas: ['career_job'],
    actionTags: ['resume', 'cv', 'apply', 'portfolio'],
    keywords: ['resume', 'cv', 'portfolio', 'tailor', 'role', 'shortlist', 'skills', 'ats'],
    text: 'Tailoring your top resume bullets to the role’s core outcomes raises shortlist rates far more than mass-applying with one generic CV.',
    sourceName: 'Harvard Career Services',
    sourceUrl: 'https://careerservices.fas.harvard.edu/resources/create-a-strong-resume/',
    allowedNumbers: [],
  },
  {
    id: 'job_informational_interviews',
    domain: 'job_search',
    areas: ['career_job', 'foreign_relocation'],
    actionTags: ['career_switch', 'industry', 'explore', 'informational'],
    keywords: ['industry', 'sector', 'switch', 'field', 'pivot', 'transition', 'explore', 'talk to'],
    text: 'Short 15-minute informational chats with people already in a target industry uncover unposted roles and real skill gaps faster than job portals.',
    sourceName: 'MIT Career Advising & Professional Development',
    sourceUrl: 'https://capd.mit.edu/resources/informational-interviews/',
    allowedNumbers: ['15'],
  },

  // =========================================================================
  // 2. BUSINESS & ENTREPRENEURSHIP (7 facts)
  // =========================================================================
  {
    id: 'biz_no_market_need_cbinsights',
    domain: 'business',
    areas: ['business', 'career_job'],
    actionTags: ['validate', 'customers', 'pilot', 'pre_sell'],
    keywords: ['business', 'startup', 'venture', 'customers', 'pilot', 'validate', 'launch', 'quit job'],
    text: 'CB Insights post-mortems list running out of cash (38%) and no market need (35%) as the top two reasons new businesses fail.',
    sourceName: 'CB Insights Startup Post-Mortems',
    sourceUrl: 'https://www.cbinsights.com/research/report/startup-failure-reasons-top/',
    allowedNumbers: ['38', '35'],
  },
  {
    id: 'biz_side_project_survival_amj',
    domain: 'business',
    areas: ['business', 'career_job'],
    actionTags: ['side_project', 'quit_job', 'transition', 'pilot'],
    keywords: ['quit', 'job', 'business', 'hybrid', 'side', 'parallel', 'switch', 'resign'],
    text: 'Research in the Academy of Management Journal found founders who test a venture alongside a day job have a 33% lower failure risk than those who quit upfront.',
    sourceName: 'Academy of Management Journal (Raffiee & Feng)',
    sourceUrl: 'https://journals.aom.org/doi/10.5465/amj.2012.0522',
    allowedNumbers: ['33'],
  },
  {
    id: 'biz_cash_runway_buffer',
    domain: 'business',
    areas: ['business', 'loans_debt', 'money_investment'],
    actionTags: ['runway', 'cashflow', 'budget', 'reserve'],
    keywords: ['runway', 'capital', 'savings', 'cash', 'buffer', 'months', 'expenses', 'working capital'],
    text: 'Holding 12 months of personal and operating runway prevents forced discounting and poor early client choices.',
    sourceName: 'Y Combinator Startup Library',
    sourceUrl: 'https://www.ycombinator.com/library',
    allowedNumbers: ['12'],
  },
  {
    id: 'biz_paying_customers_first',
    domain: 'business',
    areas: ['business'],
    actionTags: ['pre_sell', 'validate', 'revenue', 'pilot'],
    keywords: ['paying', 'customer', 'client', 'order', 'pilot', 'sales', 'invoice', 'revenue'],
    text: 'Securing even 3 to 5 paying pilot customers before signing fixed overheads validates willingness to pay better than surveys.',
    sourceName: 'Harvard Business Review',
    sourceUrl: 'https://hbr.org/2013/05/why-the-lean-start-up-changes-everything',
    allowedNumbers: ['3', '5'],
  },
  {
    id: 'biz_written_partnership_terms',
    domain: 'business',
    areas: ['business', 'legal_dispute'],
    actionTags: ['partnership', 'agreement', 'terms', 'equity'],
    keywords: ['partner', 'partnership', 'co-founder', 'equity', 'split', 'agreement', 'roles'],
    text: 'Writing down role ownership, capital contributions, and exit rules before launch prevents the majority of co-founder disputes.',
    sourceName: 'Harvard Business School (Noam Wasserman)',
    sourceUrl: 'https://www.hbs.edu/faculty/Pages/item.aspx?num=41720',
    allowedNumbers: [],
  },
  {
    id: 'biz_unit_economics_margins',
    domain: 'business',
    areas: ['business', 'loans_debt', 'money_investment'],
    actionTags: ['pricing', 'margin', 'cost', 'cashflow'],
    keywords: ['margin', 'pricing', 'profit', 'cost', 'breakeven', 'expansion', 'scale'],
    text: 'Tracking gross margin and receivable days weekly catches cash-flow crunches months before revenue looks slow.',
    sourceName: 'SBA Financial Management Guide',
    sourceUrl: 'https://www.sba.gov/business-guide/manage-your-business/manage-your-finances',
    allowedNumbers: [],
  },
  {
    id: 'biz_customer_interviews',
    domain: 'business',
    areas: ['business'],
    actionTags: ['research', 'discovery', 'validate'],
    keywords: ['market', 'demand', 'product', 'service', 'feedback', 'launch', 'idea'],
    text: 'Asking prospects about past spending behaviour rather than hypothetical interest avoids polite false positives.',
    sourceName: 'Stanford eCorner',
    sourceUrl: 'https://ecorner.stanford.edu/',
    allowedNumbers: [],
  },

  // =========================================================================
  // 3. MONEY, SAVINGS & DEBT (8 facts)
  // =========================================================================
  {
    id: 'money_emergency_fund_6mo',
    domain: 'money',
    areas: ['loans_debt', 'money_investment', 'career_job', 'business'],
    actionTags: ['emergency_fund', 'savings', 'buffer'],
    keywords: ['emergency', 'fund', 'savings', 'buffer', 'liquid', 'safety net', 'expenses'],
    text: 'Keeping 6 months of essential household expenses in liquid savings sharply lowers the chance of high-interest borrowing during income gaps.',
    sourceName: 'RBI Financial Literacy Guide',
    sourceUrl: 'https://www.rbi.org.in/financialeducation/Home.aspx',
    allowedNumbers: ['6'],
  },
  {
    id: 'money_debt_avalanche_interest',
    domain: 'money',
    areas: ['loans_debt', 'money_investment'],
    actionTags: ['debt', 'repay', 'prepay', 'credit_card', 'loan'],
    keywords: ['debt', 'karz', 'loan', 'credit card', 'interest', 'emi', 'repay', 'prepay', 'clear'],
    text: 'Directing extra repayments to the highest-interest debt first (the avalanche method) minimizes total interest paid over the life of your loans.',
    sourceName: 'Consumer Financial Protection Bureau',
    sourceUrl: 'https://www.consumerfinance.gov/about-us/blog/how-reduce-your-debt/',
    allowedNumbers: [],
  },
  {
    id: 'money_debt_snowball_momentum',
    domain: 'money',
    areas: ['loans_debt', 'money_investment'],
    actionTags: ['debt', 'repay', 'close_account'],
    keywords: ['debt', 'karz', 'loan', 'multiple loans', 'overwhelmed', 'relief', 'pay off', 'balance'],
    text: 'Harvard Business Review research shows closing one smaller debt account completely builds measurable momentum to stay on a repayment plan.',
    sourceName: 'Harvard Business Review',
    sourceUrl: 'https://hbr.org/2016/12/research-the-best-strategy-for-paying-off-credit-card-debt',
    allowedNumbers: [],
  },
  {
    id: 'money_sip_rupee_cost_averaging',
    domain: 'money',
    areas: ['loans_debt', 'money_investment'],
    actionTags: ['sip', 'invest', 'automate', 'mutual_fund'],
    keywords: ['sip', 'invest', 'investment', 'mutual fund', 'wealth', 'savings', 'automate', 'monthly'],
    text: 'Automated monthly SIP contributions reduce market-timing mistakes through rupee-cost averaging across volatile cycles.',
    sourceName: 'SEBI Investor Education',
    sourceUrl: 'https://investor.sebi.gov.in/',
    allowedNumbers: [],
  },
  {
    id: 'money_credit_card_apr_cost',
    domain: 'money',
    areas: ['loans_debt', 'money_investment'],
    actionTags: ['credit_card', 'debt', 'interest'],
    keywords: ['credit card', 'minimum due', 'revolving', 'debt', 'karz', 'emi', 'interest'],
    text: 'Paying only the minimum due on Indian credit cards leaves balances compounding at 36%–42% annualized interest.',
    sourceName: 'RBI Credit Card Directions',
    sourceUrl: 'https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx',
    allowedNumbers: ['36', '42'],
  },
  {
    id: 'money_automate_payday_savings',
    domain: 'money',
    areas: ['loans_debt', 'money_investment'],
    actionTags: ['automate', 'budget', 'savings'],
    keywords: ['save', 'savings', 'salary', 'budget', 'spending', 'expenses', 'money'],
    text: 'Automating a fixed transfer on salary day increases realized savings far more reliably than saving whatever remains at month-end.',
    sourceName: 'NBER Behavioral Finance Research',
    sourceUrl: 'https://www.nber.org/papers/w9400',
    allowedNumbers: [],
  },
  {
    id: 'money_prepay_early_tenure',
    domain: 'money',
    areas: ['loans_debt', 'money_investment', 'property_home'],
    actionTags: ['prepay', 'loan', 'emi'],
    keywords: ['prepay', 'prepayment', 'home loan', 'loan', 'emi', 'interest', 'tenure', 'relief'],
    text: 'Making even one extra EMI equivalent per year early in a loan tenure cuts total interest dramatically because early EMIs are mostly interest.',
    sourceName: 'National Housing Bank Consumer Guide',
    sourceUrl: 'https://nhb.org.in/',
    allowedNumbers: ['1'],
  },
  {
    id: 'money_credit_utilization_30pct',
    domain: 'money',
    areas: ['loans_debt', 'money_investment', 'property_home'],
    actionTags: ['credit_score', 'loan_approval', 'debt'],
    keywords: ['cibil', 'credit score', 'loan', 'sanction', 'approval', 'limit'],
    text: 'Keeping credit utilization under 30% and paying every EMI on time are the two largest drivers of credit score recovery.',
    sourceName: 'TransUnion CIBIL',
    sourceUrl: 'https://www.cibil.com/credit-education',
    allowedNumbers: ['30'],
  },

  // =========================================================================
  // 4. PROPERTY & HOME BUYING (6 facts)
  // =========================================================================
  {
    id: 'prop_emi_income_ratio',
    domain: 'property',
    areas: ['property_home', 'loans_debt', 'money_investment'],
    actionTags: ['emi', 'affordability', 'budget', 'buy_flat'],
    keywords: ['flat', 'house', 'home', 'property', 'emi', 'loan', 'buy', 'afford', 'down payment'],
    text: 'Keeping total monthly EMIs under 35%–40% of net take-home income protects household cash flow if interest rates or job timelines shift.',
    sourceName: 'RBI Financial Literacy & Lending Norms',
    sourceUrl: 'https://www.rbi.org.in/financialeducation/Home.aspx',
    allowedNumbers: ['35', '40'],
  },
  {
    id: 'prop_rera_registration_check',
    domain: 'property',
    areas: ['property_home', 'legal_dispute'],
    actionTags: ['rera', 'verify', 'due_diligence', 'buy_flat'],
    keywords: ['flat', 'builder', 'property', 'rera', 'registration', 'possession', 'project', 'house'],
    text: 'Checking the project’s state RERA registration, quarterly construction updates, and past litigation history before paying a booking token avoids delayed-possession traps.',
    sourceName: 'Ministry of Housing & Urban Affairs (RERA)',
    sourceUrl: 'https://mohua.gov.in/cms/rera.php',
    allowedNumbers: [],
  },
  {
    id: 'prop_title_encumbrance_30yr',
    domain: 'property',
    areas: ['property_home', 'legal_dispute'],
    actionTags: ['title', 'legal_check', 'encumbrance', 'documents'],
    keywords: ['title', 'registry', 'plot', 'land', 'resale', 'property', 'deed', 'documents', 'lawyer'],
    text: 'An independent property lawyer checking a 30-year chain of title and Encumbrance Certificate catches hidden mortgages before stamp duty is paid.',
    sourceName: 'National Generic Document Registration System (NGDRS)',
    sourceUrl: 'https://ngdrs.gov.in/',
    allowedNumbers: ['30'],
  },
  {
    id: 'prop_all_in_closing_costs',
    domain: 'property',
    areas: ['property_home', 'loans_debt', 'money_investment'],
    actionTags: ['budget', 'stamp_duty', 'down_payment'],
    keywords: ['down payment', 'stamp duty', 'registration', 'cost', 'budget', 'flat', 'house'],
    text: 'Budgeting an extra 8%–12% beyond the agreement price for stamp duty, registration, GST, and fit-out prevents post-booking liquidity stress.',
    sourceName: 'NHB Home Buyer Guide',
    sourceUrl: 'https://nhb.org.in/',
    allowedNumbers: ['8', '12'],
  },
  {
    id: 'prop_pre_approval_leverage',
    domain: 'property',
    areas: ['property_home'],
    actionTags: ['pre_approval', 'negotiate', 'bank'],
    keywords: ['bank', 'pre-approval', 'home loan', 'rate', 'negotiate', 'flat', 'buy'],
    text: 'Comparing sanction offers from at least 3 lenders and locking pre-approval first gives you stronger negotiation leverage with sellers.',
    sourceName: 'RBI Banking Consumer Education',
    sourceUrl: 'https://www.rbi.org.in/financialeducation/Home.aspx',
    allowedNumbers: ['3'],
  },
  {
    id: 'prop_ready_vs_under_construction',
    domain: 'property',
    areas: ['property_home'],
    actionTags: ['occupancy_certificate', 'inspect', 'buy_flat'],
    keywords: ['oc', 'occupancy', 'possession', 'ready', 'under construction', 'flat', 'builder'],
    text: 'Verifying the Occupancy Certificate (OC) on ready homes removes construction-delay and GST surprises.',
    sourceName: 'MoHUA RERA Guidelines',
    sourceUrl: 'https://mohua.gov.in/cms/rera.php',
    allowedNumbers: [],
  },

  // =========================================================================
  // 5. RELATIONSHIPS & MARRIAGE (6 facts)
  // =========================================================================
  {
    id: 'rel_gottman_soft_startup',
    domain: 'relationships',
    areas: ['marriage_love', 'reconciliation', 'second_marriage', 'parents_family', 'children'],
    actionTags: ['talk', 'conversation', 'conflict', 'repair'],
    keywords: ['partner', 'spouse', 'husband', 'wife', 'fight', 'conflict', 'talk', 'marriage', 'relationship'],
    text: 'Gottman Institute longitudinal studies show how a difficult conversation starts in the first 3 minutes strongly predicts whether it ends in resolution.',
    sourceName: 'The Gottman Institute',
    sourceUrl: 'https://www.gottman.com/blog/softening-startup/',
    allowedNumbers: ['3'],
  },
  {
    id: 'rel_gottman_five_to_one',
    domain: 'relationships',
    areas: ['marriage_love', 'reconciliation', 'second_marriage', 'parents_family'],
    actionTags: ['appreciation', 'connection', 'repair', 'listen'],
    keywords: ['marriage', 'love', 'partner', 'distance', 'trust', 'warmth', 'relationship', 'shaadi'],
    text: 'Stable couples maintain roughly a 5:1 ratio of small positive moments to negative exchanges during disagreements.',
    sourceName: 'The Gottman Institute',
    sourceUrl: 'https://www.gottman.com/blog/the-magic-relationship-ratio-according-science/',
    allowedNumbers: ['5', '1'],
  },
  {
    id: 'rel_pause_when_flooded',
    domain: 'relationships',
    areas: ['marriage_love', 'parents_family', 'legal_dispute'],
    actionTags: ['pause', 'calm', 'cool_down'],
    keywords: ['argument', 'anger', 'fight', 'heated', 'tension', 'stress', 'parents', 'in-laws'],
    text: 'Taking a 20-minute agreed cool-down break when heart rates spike allows physiological calm to return before resuming a sensitive talk.',
    sourceName: 'The Gottman Institute',
    sourceUrl: 'https://www.gottman.com/blog/making-sure-emotional-flooding-doesnt-capsize-your-relationship/',
    allowedNumbers: ['20'],
  },
  {
    id: 'rel_shared_expectations_premarriage',
    domain: 'relationships',
    areas: ['marriage_love', 'reconciliation', 'second_marriage'],
    actionTags: ['align', 'expectations', 'pre_marriage', 'finances'],
    keywords: ['match', 'compatibility', 'arranged', 'proposal', 'marriage', 'shaadi', 'finances', 'living'],
    text: 'Couples who openly align on finances, family boundaries, and living arrangements before marriage report higher early-marriage satisfaction.',
    sourceName: 'American Psychological Association',
    sourceUrl: 'https://www.apa.org/topics/marriage-divorce',
    allowedNumbers: [],
  },
  {
    id: 'rel_active_listening_summary',
    domain: 'relationships',
    areas: ['marriage_love', 'parents_family'],
    actionTags: ['listen', 'empathy', 'conversation'],
    keywords: ['listen', 'misunderstanding', 'communication', 'parents', 'partner', 'family', 'talk'],
    text: 'Reflecting back the other person’s main concern before sharing your view reduces defensiveness and speeds up agreement.',
    sourceName: 'APA Communication Research',
    sourceUrl: 'https://www.apa.org/topics/relationships',
    allowedNumbers: [],
  },
  {
    id: 'rel_weekly_check_in',
    domain: 'relationships',
    areas: ['marriage_love', 'parents_family', 'children'],
    actionTags: ['ritual', 'check_in', 'schedule'],
    keywords: ['reconnect', 'quality time', 'distance', 'busy', 'marriage', 'partner', 'family'],
    text: 'Scheduling one distraction-free 20-minute weekly check-in helps couples resolve logistics before small irritations compound.',
    sourceName: 'Greater Good Science Center (UC Berkeley)',
    sourceUrl: 'https://greatergood.berkeley.edu/topic/love_relationships',
    allowedNumbers: ['20'],
  },

  // =========================================================================
  // 6. EXAMS & LEARNING (6 facts)
  // =========================================================================
  {
    id: 'exam_retrieval_practice_roediger',
    domain: 'exams',
    areas: ['education_exams', 'govt_job'],
    actionTags: ['practice_test', 'mock', 'recall', 'pyq'],
    keywords: ['exam', 'upsc', 'ssc', 'gate', 'cat', 'neet', 'jee', 'test', 'mock', 'pyq', 'study', 'sarkari'],
    text: 'Testing yourself with timed practice questions (retrieval practice) produces much stronger long-term retention than re-reading or highlighting notes.',
    sourceName: 'Psychological Science in the Public Interest (Dunlosky et al.)',
    sourceUrl: 'https://journals.sagepub.com/doi/10.1177/1529100612453266',
    allowedNumbers: [],
  },
  {
    id: 'exam_spaced_repetition',
    domain: 'exams',
    areas: ['education_exams', 'govt_job'],
    actionTags: ['schedule', 'revision', 'spaced'],
    keywords: ['revision', 'syllabus', 'study', 'exam', 'schedule', 'plan', 'memory', 'retain'],
    text: 'Spacing revision across shorter daily sessions beats last-minute cramming for recall accuracy on exam day.',
    sourceName: 'APA Learning & Memory Research',
    sourceUrl: 'https://www.apa.org/science/about/psa/2016/06/learning-memory',
    allowedNumbers: [],
  },
  {
    id: 'exam_error_log_review',
    domain: 'exams',
    areas: ['education_exams', 'govt_job'],
    actionTags: ['error_log', 'mock', 'review'],
    keywords: ['mock', 'score', 'mistake', 'weak', 'attempt', 'clear', 'exam', 'cutoff'],
    text: 'Reviewing why each mock-test error happened and re-testing those exact weak topics within 48 hours lifts scores faster than adding new books.',
    sourceName: 'Learning Scientists (Cognitive Psychology)',
    sourceUrl: 'https://www.learningscientists.org/retrieval-practice',
    allowedNumbers: ['48'],
  },
  {
    id: 'exam_interleaved_practice',
    domain: 'exams',
    areas: ['education_exams', 'govt_job'],
    actionTags: ['mix_topics', 'practice', 'problem_solving'],
    keywords: ['quant', 'math', 'reasoning', 'practice', 'topics', 'exam', 'study'],
    text: 'Mixing related problem types in one practice block (interleaving) sharpens your ability to pick the right method under exam pressure.',
    sourceName: 'The Learning Scientists',
    sourceUrl: 'https://www.learningscientists.org/interleaving',
    allowedNumbers: [],
  },
  {
    id: 'exam_sleep_memory_consolidation',
    domain: 'exams',
    areas: ['education_exams', 'govt_job', 'health_wellness'],
    actionTags: ['sleep', 'rest', 'study'],
    keywords: ['sleep', 'late night', 'exam', 'memory', 'focus', 'study', 'concentration'],
    text: 'Getting 7–8 hours of sleep after studying consolidates newly learned material in memory far better than pulling an all-nighter.',
    sourceName: 'NIH National Institute of Neurological Disorders',
    sourceUrl: 'https://www.ninds.nih.gov/health-information/public-education/brain-basics/brain-basics-understanding-sleep',
    allowedNumbers: ['7', '8'],
  },
  {
    id: 'exam_timed_simulation',
    domain: 'exams',
    areas: ['education_exams', 'govt_job'],
    actionTags: ['timed_mock', 'exam_slot'],
    keywords: ['time management', 'speed', 'accuracy', 'mock', 'paper', 'exam', 'attempt'],
    text: 'Taking weekly full-length mocks at the same hour as the actual exam reduces test-day anxiety and pacing errors.',
    sourceName: 'Harvard Bok Center for Teaching & Learning',
    sourceUrl: 'https://bokcenter.harvard.edu/how-memory-works',
    allowedNumbers: [],
  },

  // =========================================================================
  // 7. HEALTH, WELLNESS & FOCUS (7 facts)
  // =========================================================================
  {
    id: 'health_walking_who_150min',
    domain: 'health',
    areas: ['health_wellness', 'spiritual', 'health_wellness'],
    actionTags: ['walk', 'movement', 'exercise', 'routine'],
    keywords: ['walk', 'walking', 'energy', 'fatigue', 'routine', 'fitness', 'health', 'stress'],
    text: 'WHO guidelines show 150 minutes a week of brisk walking (about 20–25 minutes daily) measurably improves mood, sleep quality, and daytime energy.',
    sourceName: 'World Health Organization (WHO)',
    sourceUrl: 'https://www.who.int/news-room/fact-sheets/detail/physical-activity',
    allowedNumbers: ['150', '20', '25'],
  },
  {
    id: 'health_sleep_consistent_wake',
    domain: 'health',
    areas: ['health_wellness', 'health_wellness'],
    actionTags: ['sleep', 'routine', 'circadian'],
    keywords: ['sleep', 'insomnia', 'restless', 'tired', 'energy', 'wake', 'routine', 'focus'],
    text: 'Keeping a consistent wake time and 7+ hours of sleep regulates circadian rhythm and steadies daytime emotional resilience.',
    sourceName: 'CDC Sleep & Health Guidelines',
    sourceUrl: 'https://www.cdc.gov/sleep/about/index.html',
    allowedNumbers: ['7'],
  },
  {
    id: 'health_morning_daylight',
    domain: 'health',
    areas: ['health_wellness', 'spiritual'],
    actionTags: ['sunlight', 'morning', 'walk', 'sleep'],
    keywords: ['morning', 'sunlight', 'routine', 'sleep', 'mood', 'sluggish', 'energy'],
    text: 'Getting 10–15 minutes of outdoor morning daylight helps anchor melatonin timing so falling asleep at night comes more easily.',
    sourceName: 'NIH Circadian Rhythm Research',
    sourceUrl: 'https://www.nigms.nih.gov/education/fact-sheets/Pages/circadian-rhythms.aspx',
    allowedNumbers: ['10', '15'],
  },
  {
    id: 'health_short_walk_post_meal',
    domain: 'health',
    areas: ['health_wellness'],
    actionTags: ['walk', 'post_meal', 'energy'],
    keywords: ['walk', 'meal', 'afternoon', 'slump', 'health', 'energy', 'routine'],
    text: 'A gentle 10-minute walk after meals helps smooth post-meal blood-sugar spikes and afternoon energy dips.',
    sourceName: 'Sports Medicine Review (Buffey et al.)',
    sourceUrl: 'https://link.springer.com/article/10.1007/s40279-022-01649-4',
    allowedNumbers: ['10'],
  },
  {
    id: 'health_slow_breathing_stress',
    domain: 'health',
    areas: ['health_wellness', 'spiritual', 'spiritual'],
    actionTags: ['breath', 'calm', 'stress', 'grounding'],
    keywords: ['stress', 'anxious', 'overwhelmed', 'restless', 'calm', 'breath', 'peace', 'mind'],
    text: 'A few minutes of slow exhale-extended breathing activates the parasympathetic nervous system and lowers acute physiological tension.',
    sourceName: 'Stanford Medicine (Balban et al., 2023)',
    sourceUrl: 'https://med.stanford.edu/news/all-news/2023/01/cyclic-sighing-stress-anxiety.html',
    allowedNumbers: [],
  },
  {
    id: 'health_implementation_intentions',
    domain: 'health',
    areas: ['health_wellness', 'career_job', 'health_wellness', 'loans_debt', 'money_investment', 'education_exams'],
    actionTags: ['plan', 'habit', 'when_where', 'schedule'],
    keywords: ['habit', 'consistent', 'stuck', 'procrastinate', 'start', 'routine', 'schedule', 'plan'],
    text: 'Writing down the exact day, time, and place for a next step ("implementation intentions") significantly boosts follow-through.',
    sourceName: 'Advances in Experimental Social Psychology (Gollwitzer & Sheeran)',
    sourceUrl: 'https://www.sciencedirect.com/science/article/abs/pii/S0065260106380021',
    allowedNumbers: [],
  },
  {
    id: 'health_preventive_checkup',
    domain: 'health',
    areas: ['health_wellness'],
    actionTags: ['checkup', 'doctor', 'routine'],
    keywords: ['checkup', 'doctor', 'health', 'fatigue', 'preventive', 'screening', 'wellness'],
    text: 'Routine annual preventive blood work and check-ups catch vitamin, thyroid, and metabolic issues early before they drain energy.',
    sourceName: 'WHO Preventive Health Guidance',
    sourceUrl: 'https://www.who.int/health-topics/primary-health-care',
    allowedNumbers: [],
  },
];

const EVIDENCE_BY_ID = new Map<string, EvidenceFact>(
  EVIDENCE_LIBRARY.map((fact) => [fact.id, fact])
);

export function getEvidenceFactById(id: string | null | undefined): EvidenceFact | null {
  if (!id || typeof id !== 'string') return null;
  return EVIDENCE_BY_ID.get(id.trim()) ?? null;
}

export function toPracticalEvidenceAttachment(
  fact: EvidenceFact | null | undefined
): PracticalEvidenceAttachment | null {
  if (!fact) return null;
  return {
    id: fact.id,
    text: fact.text,
    sourceName: fact.sourceName,
    sourceUrl: fact.sourceUrl,
  };
}

/**
 * Ranks up to `limit` candidate facts from EVIDENCE_LIBRARY for Claude to choose ONE from
 * (or return `null` if none genuinely fits the user's question and practical step).
 */
export function selectMatchingEvidenceFacts(params: {
  area?: LifeAreaKey | string | null;
  question: string;
  practicalStep?: string | null;
  limit?: number;
}): EvidenceFact[] {
  const limit = params.limit ?? 6;
  const hay = `${params.question} ${params.practicalStep ?? ''}`.toLowerCase();
  const area = (params.area ?? '').toLowerCase();

  const scored: Array<{fact: EvidenceFact; score: number}> = [];
  for (const fact of EVIDENCE_LIBRARY) {
    let score = 0;
    if (area && fact.areas.includes(area as LifeAreaKey)) {
      score += 4;
    }
    for (const kw of fact.keywords) {
      if (hay.includes(kw.toLowerCase())) {
        score += kw.includes(' ') ? 3 : 2;
      }
    }
    for (const tag of fact.actionTags) {
      const cleanTag = tag.replace(/_/g, ' ');
      if (hay.includes(cleanTag)) {
        score += 2;
      }
    }
    if (score >= 4) {
      scored.push({fact, score});
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.fact);
}

/**
 * Deterministic single-fact matcher used by template fallback or when Claude omits `evidenceId`.
 * Returns `null` when no fact reaches a genuine relevance threshold (never forces an unrelated fact).
 */
export function matchSingleEvidenceFact(params: {
  area?: LifeAreaKey | string | null;
  question: string;
  practicalStep: string;
}): EvidenceFact | null {
  const hay = `${params.question} ${params.practicalStep}`.toLowerCase();
  const area = (params.area ?? '').toLowerCase();
  let best: {fact: EvidenceFact; score: number} | null = null;

  for (const fact of EVIDENCE_LIBRARY) {
    let score = 0;
    const areaMatch = Boolean(area && fact.areas.includes(area as LifeAreaKey));
    if (areaMatch) score += 3;

    let kwHits = 0;
    for (const kw of fact.keywords) {
      if (hay.includes(kw.toLowerCase())) {
        kwHits += 1;
        score += kw.includes(' ') ? 3 : 2;
      }
    }
    for (const tag of fact.actionTags) {
      const cleanTag = tag.replace(/_/g, ' ');
      if (hay.includes(cleanTag)) {
        kwHits += 1;
        score += 2;
      }
    }

    // Require at least one keyword/action hit so we never attach an unrelated fact purely on area
    if (kwHits >= 1 && score >= 5 && (!best || score > best.score)) {
      best = {fact, score};
    }
  }
  return best ? best.fact : null;
}

/**
 * Validates that a practical step does NOT contain an invented statistic, percentage,
 * multiplier, or "based on X people/users/studies" claim that is absent from the matched
 * EVIDENCE_LIBRARY fact.
 *
 * Returns a human-readable violation reason string, or `null` if clean.
 */
export function findUnverifiedStatisticInStep(
  stepText: string,
  matchedEvidence: EvidenceFact | null | undefined
): string | null {
  const text = (stepText || '').trim();
  if (!text) return null;

  const allowedSet = new Set<string>(
    (matchedEvidence?.allowedNumbers ?? []).map((n) => n.trim().toLowerCase())
  );

  // 1) Ban any fabricated "based on / among N users/people/respondents/studies" claim
  //    unless explicitly backed by the OFF-by-default aggregated cohort feature
  if (
    /\b(?:based\s+on|among|from|across|survey\s+of|study\s+of|data\s+from)\s+(?:over\s+|more\s+than\s+|nearly\s+)?\d[\d,]*(?:\s*(?:k|m|million|lakh|crore|thousand))?\s+(?:people|users|indians|candidates|founders|couples|buyers|students|respondents|cases|charts|studies)\b/i.test(
      text
    )
  ) {
    return 'unverified_cohort_claim';
  }
  if (/\b(?:among|most)\s+divyantar\s+users\b/i.test(text) && !ENABLE_DIVYANTAR_AGGREGATED_EVIDENCE) {
    return 'unverified_divyantar_cohort_claim';
  }

  // 2) Check explicit percentages (e.g. "42%", "73 percent", "80 per cent")
  const pctMatches = text.matchAll(/\b(\d+(?:\.\d+)?)\s*(?:%|(?:percent|per\s+cent)\b)/gi);
  for (const m of pctMatches) {
    const num = m[1];
    if (!allowedSet.has(num)) {
      return `unverified_percentage:${num}%`;
    }
  }

  // 3) Check explicit multipliers ("3x more likely", "4× higher", "5 times more likely")
  const multMatches = text.matchAll(
    /\b(\d+(?:\.\d+)?)\s*(?:[x×]|times)\s+(?:more|higher|faster|better|less|lower|likely)\b/gi
  );
  for (const m of multMatches) {
    const num = m[1];
    if (!allowedSet.has(num)) {
      return `unverified_multiplier:${num}x`;
    }
  }

  // 4) Check "X out of Y" ratios ("7 out of 10 people/founders/candidates")
  const ratioMatch = /\b(\d+)\s+out\s+of\s+(\d+)\s+(?:people|users|founders|candidates|buyers|couples|students|startups)\b/i.exec(
    text
  );
  if (ratioMatch) {
    if (!allowedSet.has(ratioMatch[1]) || !allowedSet.has(ratioMatch[2])) {
      return `unverified_ratio:${ratioMatch[1]}_of_${ratioMatch[2]}`;
    }
  }

  return null;
}
