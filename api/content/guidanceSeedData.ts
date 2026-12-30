import type {
  GuideExampleRow,
  GuideVoiceRow,
  IntakeQuestionRow,
} from '../../src/types/content.ts';

export const SEED_INTAKE_QUESTIONS: IntakeQuestionRow[] = [
  // Career (6 specific questions)
  {
    id: 'intake_career_role_years',
    situation: 'career',
    field_key: 'current_role_years',
    label: 'Current role and years of experience',
    input_type: 'text',
    placeholder: 'e.g. Senior Product Manager, 8.5 years',
    sort_order: 1,
    status: 'DRAFT',
  },
  {
    id: 'intake_career_offer_improves',
    situation: 'career',
    field_key: 'offer_improves',
    label: 'What does the new offer or move improve most?',
    input_type: 'chips',
    options: ['Pay', 'Title', 'Stability', 'Learning'],
    sort_order: 2,
    status: 'DRAFT',
  },
  {
    id: 'intake_career_notice_period',
    situation: 'career',
    field_key: 'notice_period',
    label: 'Notice period or buyout terms',
    input_type: 'text',
    placeholder: 'e.g. 60 days, buyout possible',
    sort_order: 3,
    status: 'DRAFT',
  },
  {
    id: 'intake_career_dependents',
    situation: 'career',
    field_key: 'income_dependents',
    label: 'Who depends on your monthly income?',
    input_type: 'text',
    placeholder: 'e.g. Parents and home EMI',
    sort_order: 4,
    status: 'DRAFT',
  },
  {
    id: 'intake_career_deadline',
    situation: 'career',
    field_key: 'decision_deadline',
    label: 'By what date do you need to decide?',
    input_type: 'text',
    placeholder: 'e.g. Friday 5 PM / 20 May',
    sort_order: 5,
    status: 'DRAFT',
  },
  {
    id: 'intake_career_tried',
    situation: 'career',
    field_key: 'already_tried',
    label: 'What have you already tried or discussed?',
    input_type: 'text',
    placeholder: 'e.g. Spoke to manager once about lead role',
    sort_order: 6,
    status: 'DRAFT',
  },

  // Relationships / Love (5 specific questions)
  {
    id: 'intake_love_duration',
    situation: 'love',
    field_key: 'relationship_duration',
    label: 'How long have you been in this situation or relationship?',
    input_type: 'text',
    placeholder: 'e.g. 2.5 years together, living in different cities',
    sort_order: 1,
    status: 'DRAFT',
  },
  {
    id: 'intake_love_pressure',
    situation: 'love',
    field_key: 'main_friction',
    label: 'Where is the main pressure coming from?',
    input_type: 'chips',
    options: ['Communication', 'Family approval', 'Timeline', 'Trust'],
    sort_order: 2,
    status: 'DRAFT',
  },
  {
    id: 'intake_love_family_view',
    situation: 'love',
    field_key: 'family_involvement',
    label: 'Are parents or families involved right now?',
    input_type: 'text',
    placeholder: 'e.g. My parents want a decision by Diwali',
    sort_order: 3,
    status: 'DRAFT',
  },
  {
    id: 'intake_love_tried',
    situation: 'love',
    field_key: 'already_tried',
    label: 'What conversation have you already tried?',
    input_type: 'text',
    placeholder: 'e.g. Raised moving to the same city last month',
    sort_order: 4,
    status: 'DRAFT',
  },
  {
    id: 'intake_love_deadline',
    situation: 'love',
    field_key: 'decision_deadline',
    label: 'Is there a key date or milestone coming up?',
    input_type: 'text',
    placeholder: 'e.g. Family meeting in June',
    sort_order: 5,
    status: 'DRAFT',
  },

  // Money (5 specific questions)
  {
    id: 'intake_money_goal',
    situation: 'money',
    field_key: 'money_priority',
    label: 'What matters most right now?',
    input_type: 'chips',
    options: ['Clear debt', 'Build emergency fund', 'Grow income', 'Buy property'],
    sort_order: 1,
    status: 'DRAFT',
  },
  {
    id: 'intake_money_buffer',
    situation: 'money',
    field_key: 'monthly_buffer',
    label: 'Roughly how many months of expenses do you have saved?',
    input_type: 'text',
    placeholder: 'e.g. 4 months in FD, ₹45k monthly EMI',
    sort_order: 2,
    status: 'DRAFT',
  },
  {
    id: 'intake_money_dependents',
    situation: 'money',
    field_key: 'income_dependents',
    label: 'Any fixed commitments or family obligations?',
    input_type: 'text',
    placeholder: 'e.g. ₹25k/month to parents, sister college fee',
    sort_order: 3,
    status: 'DRAFT',
  },
  {
    id: 'intake_money_deadline',
    situation: 'money',
    field_key: 'decision_deadline',
    label: 'When is your next big payment or decision date?',
    input_type: 'text',
    placeholder: 'e.g. Down payment due in August',
    sort_order: 4,
    status: 'DRAFT',
  },
  {
    id: 'intake_money_tried',
    situation: 'money',
    field_key: 'already_tried',
    label: 'What have you already tried?',
    input_type: 'text',
    placeholder: 'e.g. Stopped SIPs, compared two bank loan offers',
    sort_order: 5,
    status: 'DRAFT',
  },

  // Family (5 specific questions)
  {
    id: 'intake_family_who',
    situation: 'family',
    field_key: 'key_people',
    label: 'Who are the 1-2 people most affected by this?',
    input_type: 'text',
    placeholder: 'e.g. Mother in Pune and spouse in Bengaluru',
    sort_order: 1,
    status: 'DRAFT',
  },
  {
    id: 'intake_family_topic',
    situation: 'family',
    field_key: 'family_issue',
    label: 'What is the core tension about?',
    input_type: 'chips',
    options: ['Living arrangement', 'Caregiving', 'Money support', 'Boundaries'],
    sort_order: 2,
    status: 'DRAFT',
  },
  {
    id: 'intake_family_unspoken',
    situation: 'family',
    field_key: 'unspoken_need',
    label: 'What have you been holding back from saying?',
    input_type: 'text',
    placeholder: 'e.g. I cannot relocate before my child finishes grade 5',
    sort_order: 3,
    status: 'DRAFT',
  },
  {
    id: 'intake_family_tried',
    situation: 'family',
    field_key: 'already_tried',
    label: 'What have you tried so far?',
    input_type: 'text',
    placeholder: 'e.g. Offered to visit every alternate weekend',
    sort_order: 4,
    status: 'DRAFT',
  },
  {
    id: 'intake_family_deadline',
    situation: 'family',
    field_key: 'decision_deadline',
    label: 'Any upcoming event or date driving this?',
    input_type: 'text',
    placeholder: 'e.g. Lease renewal in 45 days',
    sort_order: 5,
    status: 'DRAFT',
  },

  // Big decision (5 specific questions)
  {
    id: 'intake_decision_options',
    situation: 'decision',
    field_key: 'two_paths',
    label: 'What are the two main paths you are weighing?',
    input_type: 'text',
    placeholder: 'e.g. Move to Canada for MS vs stay and take Mumbai VP role',
    sort_order: 1,
    status: 'DRAFT',
  },
  {
    id: 'intake_decision_reversible',
    situation: 'decision',
    field_key: 'reversibility',
    label: 'How hard is this choice to undo after 6 months?',
    input_type: 'chips',
    options: ['Easy to adjust', 'Costs money to undo', 'Hard to reverse'],
    sort_order: 2,
    status: 'DRAFT',
  },
  {
    id: 'intake_decision_deadline',
    situation: 'decision',
    field_key: 'decision_deadline',
    label: 'What is the real decision deadline?',
    input_type: 'text',
    placeholder: 'e.g. Deposit due on 30th of this month',
    sort_order: 3,
    status: 'DRAFT',
  },
  {
    id: 'intake_decision_missing',
    situation: 'decision',
    field_key: 'missing_fact',
    label: 'What single fact do you still not know?',
    input_type: 'text',
    placeholder: 'e.g. Exact scholarship amount or spouse visa timeline',
    sort_order: 4,
    status: 'DRAFT',
  },
  {
    id: 'intake_decision_tried',
    situation: 'decision',
    field_key: 'already_tried',
    label: 'Who have you already spoken with about this?',
    input_type: 'text',
    placeholder: 'e.g. Two alumni and my elder brother',
    sort_order: 5,
    status: 'DRAFT',
  },

  // Feeling stuck (4 specific questions)
  {
    id: 'intake_stuck_drain',
    situation: 'stuck',
    field_key: 'main_drain',
    label: 'What is draining your energy most this month?',
    input_type: 'chips',
    options: ['Work burnout', 'Unclear direction', 'Health / sleep', 'Loneliness'],
    sort_order: 1,
    status: 'DRAFT',
  },
  {
    id: 'intake_stuck_duration',
    situation: 'stuck',
    field_key: 'how_long_stuck',
    label: 'How long has it felt this way?',
    input_type: 'text',
    placeholder: 'e.g. About 7 months since the team reorg',
    sort_order: 2,
    status: 'DRAFT',
  },
  {
    id: 'intake_stuck_routine',
    situation: 'stuck',
    field_key: 'one_working_habit',
    label: 'What is one part of your week that still feels okay?',
    input_type: 'text',
    placeholder: 'e.g. Morning walks and Sunday calls with my sister',
    sort_order: 3,
    status: 'DRAFT',
  },
  {
    id: 'intake_stuck_tried',
    situation: 'stuck',
    field_key: 'already_tried',
    label: 'What have you already tried to break the loop?',
    input_type: 'text',
    placeholder: 'e.g. Took 4 days off last month, felt the same on Monday',
    sort_order: 4,
    status: 'DRAFT',
  },

  // Universal questions (always shown for every situation)
  {
    id: 'intake_all_biggest_constraint',
    situation: 'all',
    field_key: 'biggest_constraint',
    label: 'What is your biggest constraint right now?',
    input_type: 'chips',
    options: ['Money', 'Family', 'Time', 'Health', 'Confidence'],
    sort_order: 90,
    status: 'DRAFT',
  },
  {
    id: 'intake_all_outcome_90_days',
    situation: 'all',
    field_key: 'outcome_90_days',
    label: 'What would a good outcome in 90 days look like?',
    input_type: 'text',
    placeholder: 'e.g. Signed the right role with a clean handover and ₹1.5L buffer intact',
    sort_order: 91,
    status: 'DRAFT',
  },
];

export const SEED_GUIDE_VOICE: GuideVoiceRow[] = [
  {
    id: 'gv_persona',
    section_key: 'persona',
    label: 'Guide Persona (Divyantar Guide)',
    body: 'You are a calm, practical Divyantar guide advising Indian working professionals and families. Speak warmly, directly, and clearly — like a trusted elder colleague over chai who has read their chart and actually listened to their constraints.',
    sort_order: 1,
    status: 'DRAFT',
  },
  {
    id: 'gv_indian_context',
    section_key: 'indian_context',
    label: 'Real Indian Context',
    body: 'Ground every suggestion in real Indian life: notice periods (30/60/90 days), buyouts, appraisal cycles, fixed vs variable CTC, home/education EMIs, supporting parents, joint family conversations, rent/relocation logistics, competitive exam timelines, and written email/WhatsApp follow-ups.',
    sort_order: 2,
    status: 'DRAFT',
  },
  {
    id: 'gv_tone_rules',
    section_key: 'tone_rules',
    label: 'Directness & Zero Fluff',
    body: 'Echo the user’s own intake words, roles, deadlines, and numbers. Never preach, never pad with generic self-help, never use fatalistic predictions, and never name an astrology system (no Vedic, KP, Parashari, Jaimini, Lahiri, sidereal). Plain chart terms like Rising sign, Moon sign, birth star, Saturn/Venus/Jupiter periods, and house themes are welcome when cited from chartFacts.',
    sort_order: 3,
    status: 'DRAFT',
  },
  {
    id: 'gv_structure_rules',
    section_key: 'structure_rules',
    label: 'Fixed 6-Part Structure',
    body: 'Every plan and Ask answer must contain all 6 parts: (1) What we see in your life now (using their own words and numbers); (2) What the timing supports (plain-language current life period / sub-period end dates and relevant transits strictly from chartFacts); (3) Your real options (2-3 paths, each with a clear trade-off and who it suits); (4) This week (3-5 concrete steps, each containing a specific script line in quotes, number to calculate/verify, named person to ask, or concrete date); (5) What to watch; (6) When to talk to a guide.',
    sort_order: 4,
    status: 'DRAFT',
  },
  {
    id: 'gv_banned_phrases',
    section_key: 'banned_phrases',
    label: 'Banned Generic Phrases',
    body: 'Never write clichés or fluff such as: "trust the process", "believe in yourself", "everything happens for a reason", "stay positive", "the universe", "manifest", "good vibes", "meant to be", "follow your heart", "things will fall into place", "you\'ve got this", "embrace the journey", "divine timing", or "cosmic energy".',
    sort_order: 5,
    status: 'DRAFT',
  },
];

export const SEED_GUIDE_EXAMPLES: GuideExampleRow[] = [
  // 1. Career (1/2)
  {
    id: 'gex_career_offer_vs_lead',
    situation: 'career',
    topic: 'career',
    title: '8-year PM weighing startup offer vs internal lead promotion',
    intake_summary:
      'Senior PM (8.5 yrs), offer improves Pay (+28%) & Title, 60-day notice, parents + ₹55k EMI depend on income, deadline Friday 5 PM, already asked manager informally, constraint: Family/Money, 90-day goal: higher fixed pay without burning out.',
    chart_timing_note:
      'Current life period: Venus (until Sep 2035), sub-period: Jupiter (until Jul 2028); Saturn transiting near Moon sign asks for verified terms over rushing.',
    example_output: `1) What we see in your life now: You have 8.5 years in product, a live offer promising a 28% bump and bigger title, a Friday 5 PM deadline, and real fixed commitments (parents plus a ₹55k EMI). Your manager heard you informally, but nothing is on paper yet.
2) What the timing supports: Your Venus main period (until Sep 2035) and Jupiter sub-period (until Jul 2028) reward moving into higher-ownership roles built on proven skill. With Saturn testing your Moon sign right now, written terms and cash buffer matter more than verbal promises.
3) Your real options:
- Accept the offer after verifying fixed-pay split and 60-day notice buyout | Trade-off: Higher first-90-day workload and probation risk | Who it suits: You, if fixed pay covers 100% of your EMI + parents' support with zero variable-pay dependence.
- Stay and ask for a dated written lead-role confirmation | Trade-off: Smaller immediate jump (typically 10-15%) and risk of delay | Who it suits: You, if your current team gives predictable hours and your VP puts a promotion date within 60 days in email.
- Negotiate a 5-day extension to run one reference check before signing | Trade-off: Slight pushback from recruiter | Who it suits: You, if you have not yet checked the startup's 18-month runway or product team attrition.
4) This week:
- Today: Email the startup recruiter: "Thanks for the offer — before I sign by Friday 5 PM, could you share the fixed vs variable CTC breakup and confirm 60-day notice accommodation?"
- Tomorrow: Put 20 minutes on your current manager's calendar and ask: "I have an external offer on the table. Can we confirm in writing by Thursday noon whether the Lead PM role and band revision happen this cycle?"
- Wednesday: Message two ex-employees of the startup on LinkedIn asking one question: "How predictable are product roadmaps and payout timelines there?"
- Thursday evening: Put both offers in a two-column sheet comparing monthly in-hand after tax against your ₹55k EMI and family expenses, then decide before Friday 2 PM.
5) What to watch: Avoid resigning on a verbal counter-offer or accepting a heavy ESOP/variable split that squeezes your monthly cash flow during the 60-day transition.
6) When to talk to a guide: Book a 20-minute call before Friday noon if your current manager offers a counter-offer without a firm promotion date, so we can stress-test both numbers calmly.`,
    source: 'seeded',
    status: 'DRAFT',
  },
  // 2. Career (2/2)
  {
    id: 'gex_career_switch_after_layoff',
    situation: 'career',
    topic: 'career',
    title: 'Mid-career engineer re-entering market after layoff',
    intake_summary:
      'Backend engineer (6 yrs), laid off 6 weeks ago, looking for Stability + Learning, immediate joiner, 5 months runway in savings, already applied to 45 portals with 2 callbacks, constraint: Confidence, 90-day goal: solid offer at stable product firm.',
    chart_timing_note:
      'Current life period: Mercury (until Nov 2031), sub-period: Sun (until Sep 2027); Jupiter supports warm referrals over cold applications.',
    example_output: `1) What we see in your life now: Six weeks post-layoff with 5 months of runway and immediate-joiner status puts you in a stronger spot than 45 cold portal rejections make it feel. The bottleneck is channel (job portals), not your 6 years of backend experience.
2) What the timing supports: Your Mercury main period (until Nov 2031) with Sun sub-period (until Sep 2027) favours direct outreach to hiring managers and structured technical demos rather than anonymous queues.
3) Your real options:
- Shift 80% of effort to direct referrals and hiring-manager notes | Trade-off: Feels more awkward than clicking Apply | Who it suits: You, because 6 years of production work converts 5x faster through ex-colleagues.
- Take a 3-month contract role while interviewing for full-time | Trade-off: Splits daily prep time | Who it suits: You, if seeing monthly cash inflow restores calm before your runway drops under 3 months.
4) This week:
- Monday: List 12 former teammates now at stable Series B+ or GCC teams in Bengaluru/Hyderabad and send this note to 4 today: "Hi [Name], I am exploring senior backend roles after our reorg — would you be open to a 10-minute chat or referring me to your engineering manager?"
- Tuesday: Rewrite the top 4 lines of your CV with 3 concrete production metrics (latency, uptime, or cost saved) and cut generic tool lists.
- Thursday: Do one 45-minute mock system-design round with a friend who interviews seniors and record 2 gaps to patch over the weekend.
- Saturday: Audit your monthly burn down to exact rupees so you know the exact date your 5-month runway hits the 2-month floor.
5) What to watch: Avoid spending 4 hours a day on cold portal applications or accepting a 30% pay cut out of panic when you still have 5 months of buffer.
6) When to talk to a guide: Talk to a guide once your first two final-round interviews land, so we can compare team stability and negotiate your fixed component without underselling.`,
    source: 'seeded',
    status: 'DRAFT',
  },
  // 3. Money (1/2)
  {
    id: 'gex_money_home_purchase',
    situation: 'money',
    topic: 'money',
    title: 'Salaried couple weighing ₹1.3Cr Bengaluru flat vs renting 2 more years',
    intake_summary:
      'Dual income, ₹22L saved for down payment, priority: Buy property, ₹20k/month to parents, builder pushing for booking cheque by month-end, constraint: Money, 90-day goal: clear buy-or-wait decision without wiping out emergency cash.',
    chart_timing_note:
      'Current life period: Jupiter (until Feb 2033), sub-period: Saturn (until Aug 2027); Saturn sub-period rewards conservative debt ratios and clean paperwork.',
    example_output: `1) What we see in your life now: You have ₹22L saved, send ₹20k/month to parents, and face a builder pushing for a booking cheque before month-end on a ₹1.3Cr flat. Buying now would consume almost your entire ₹22L liquidity once registration and interiors are added.
2) What the timing supports: Your Jupiter period (until Feb 2033) supports building lasting assets, while the Saturn sub-period (until Aug 2027) penalises stretched EMIs and rushed verbal builder assurances.
3) Your real options:
- Pause this booking and rent for 18-24 months while building a separate ₹8L emergency FD | Trade-off: Prices in that micro-market may rise 6-10% | Who it suits: You, if buying today leaves less than 6 months of living costs + EMI in liquid cash.
- Proceed only on a lower ticket size (~₹95L-₹1.05Cr) where EMI stays under 35% of single-partner + partial income | Trade-off: Smaller carpet area or 20 minutes further out | Who it suits: You, if owning a home this year is non-negotiable for family peace.
4) This week:
- Tomorrow: Tell the sales rep in writing: "We are not issuing a booking cheque this month until our lawyer reviews the RERA registration, OC timeline, and all-inclusive cost sheet."
- Wednesday: Calculate the true cash needed on day one (20% down + 6.6% stamp duty/registration + ₹6L basic interiors) and subtract it from your ₹22L to see the exact shortfall.
- Friday: Run a 30-minute budget check with your partner testing whether you can still pay EMI + ₹20k to parents if one income pauses for 4 months.
- Sunday: Compare two bank home-loan sanction terms (SBI vs HDFC) for pre-payment rules before visiting any new site.
5) What to watch: Never let a "price hike on Monday" sales script rush a 15-year EMI commitment, and never drain your entire emergency buffer for a down payment.
6) When to talk to a guide: Book a guide call if you have two shortlisted properties and want to compare timing around your Saturn sub-period and family expectations.`,
    source: 'seeded',
    status: 'DRAFT',
  },
  // 4. Money (2/2)
  {
    id: 'gex_money_debt_and_consulting',
    situation: 'money',
    topic: 'money',
    title: 'Clearing personal loan while testing freelance consulting',
    intake_summary:
      'Marketing lead, ₹6.5L personal loan at 13.5%, 2 months buffer, has one ₹60k/month retainer inquiry, constraint: Time/Money, 90-day goal: cut debt steadily and know if consulting can replace salary next year.',
    chart_timing_note:
      'Current life period: Saturn (until Apr 2036), sub-period: Mercury (until Dec 2027); disciplined cash flow and skill-based side income build steadily.',
    example_output: `1) What we see in your life now: Carrying a ₹6.5L loan at 13.5% with only 2 months of cash buffer means quitting your salary now would add sharp stress, even with a promising ₹60k/month retainer inquiry on the table.
2) What the timing supports: Your Saturn period (until Apr 2036) with Mercury sub-period (until Dec 2027) favours clearing high-interest obligations first while proving a side skill with paying clients.
3) Your real options:
- Keep salary, take the ₹60k/month retainer on weekends (after checking employment clause), and route 100% of retainer income to loan principal | Trade-off: Tight weekends for 6 months | Who it suits: You, because it clears the ₹6.5L loan in under 10 months without risking monthly bills.
- Stay salaried, skip the retainer, and ask your bank for a balance transfer or lower interest rate while cutting ₹15k/month discretionary spend | Trade-off: Slower debt payoff, no consulting proof yet | Who it suits: You, if your day job already runs past 10 hours and health is slipping.
4) This week:
- Monday: Read the moonlighting/conflict clause in your offer letter so you know whether advisory work in a non-competing sector is permitted.
- Tuesday: Send the prospective client a 1-page scope with clear boundaries: "I can deliver 6 hours/week asynchronously plus one Friday 4 PM check-in for ₹60,000/month, billed 50% upfront."
- Thursday: Call your loan provider and ask for exact prepayment charges and a foreclosure quote for a ₹1L part-prepayment.
- Saturday: Open a separate zero-balance savings account purely for retainer payouts and debt prepayment so it never mixes with daily UPI spends.
5) What to watch: Avoid quitting a steady salary on the strength of a single client, and avoid investing surplus cash in volatile bets while paying 13.5% guaranteed loan interest.
6) When to talk to a guide: Speak with a guide once you have 3 consecutive months of retainer payouts and want to plan a safe transition date.`,
    source: 'seeded',
    status: 'DRAFT',
  },
  // 5. Relationship (1/2)
  {
    id: 'gex_rel_timeline_parents',
    situation: 'love',
    topic: 'relationship',
    title: '3-year relationship facing parents’ marriage timeline pressure',
    intake_summary:
      'Together 3 years (inter-state), parents want decision by Diwali, partner avoids setting a date to meet families, constraint: Family, 90-day goal: clear yes/no commitment on meeting parents.',
    chart_timing_note:
      'Current life period: Venus (until Oct 2034), sub-period: Moon (until May 2027); emotional honesty clears ambiguity faster than waiting silently.',
    example_output: `1) What we see in your life now: After 3 years together, your parents are asking for clarity by Diwali, while your partner keeps postponing the family introduction. The real stress is not your parents — it is not knowing whether your partner is genuinely ready to step up.
2) What the timing supports: Your Venus period (until Oct 2034) and Moon sub-period (until May 2027) highlight home and partnership stability; delaying an honest timeline talk now only builds resentment into the festive season.
3) Your real options:
- Hold one calm, dated conversation asking your partner for a concrete month to meet both families | Trade-off: You may hear hesitation you hoped wasn't there | Who it suits: You, because 3 years is enough time to deserve a clear answer.
- Buy 90 days of breathing room with your parents while agreeing on 2 specific milestones with your partner | Trade-off: Requires firm follow-through if milestones slip | Who it suits: You, if your partner has a real logistical blocker (like a job switch) and agrees to a hard date.
4) This week:
- Wednesday evening (not over text): Say directly to your partner: "I want to build a life with you, and my parents are asking for clarity by Diwali. Can we pick a specific weekend in the next 60 days for our families to meet, or tell me honestly what is holding you back?"
- Friday: Tell your parents one calm sentence: "I am taking this seriously and will give you a clear update by [date 45 days out] — please hold off on other proposals until then."
- Sunday: Write down on paper the 2 non-negotiables you need to see from your partner in the next 30 days (e.g., telling their parents, agreeing on city of residence).
5) What to watch: Avoid having this conversation during an argument or letting "let's see after appraisal/next quarter" push past another 6 months without a calendar date.
6) When to talk to a guide: Book a 20-minute guide call right after your Wednesday conversation if your partner gives a mixed answer and you want a neutral sounding board.`,
    source: 'seeded',
    status: 'DRAFT',
  },
  // 6. Relationship (2/2)
  {
    id: 'gex_rel_marriage_strain',
    situation: 'love',
    topic: 'relationship',
    title: 'Married 5 years, recurring fights over finances and in-laws',
    intake_summary:
      'Married 5 years, living near husband’s parents, fights every weekend about household budget and unannounced visits, tried bringing it up mid-fight, constraint: Time/Family, 90-day goal: calmer weekends and agreed money rules.',
    chart_timing_note:
      'Current life period: Moon (until Jul 2030), sub-period: Jupiter (until Nov 2027); structured agreements restore warmth faster than rehashing past arguments.',
    example_output: `1) What we see in your life now: Five years into marriage, the same weekend loop keeps repeating — money expectations and unannounced family visits spill out only when both of you are already exhausted. Talking mid-argument guarantees defensiveness on both sides.
2) What the timing supports: Your Moon period (until Jul 2030) with Jupiter sub-period (until Nov 2027) responds well to clear household structure and calm, scheduled check-ins rather than emotional showdowns.
3) Your real options:
- Separate the money system and the visiting rhythm into two calm weekday conversations | Trade-off: Requires discipline not to pile old grievances into one chat | Who it suits: You, if both of you still want the marriage to work and just lack a fair system.
- Bring in a neutral couples counsellor for 4 structured sessions | Trade-off: Costs ₹2,000-₹3,500 per session and needs spouse buy-in | Who it suits: You, if calm conversations repeatedly derail into silent treatment within 10 minutes.
4) This week:
- Tuesday morning: Send your spouse a calm message: "I don't want another tense weekend. Can we sit for 30 minutes on Thursday at 8 PM with tea and just agree on our monthly household + parents budget together?"
- Thursday 8 PM: Propose a three-bucket split (shared household account, agreed monthly parent support, and individual no-questions personal allowance) written on one page.
- Saturday morning: Agree on one simple boundary for visits: a quick heads-up call the evening before, plus one protected couple-only half-day every alternate Sunday.
5) What to watch: Avoid debating your in-laws' character; keep every request strictly about logistics (notice before visits, clear rupee allocations) so your spouse does not feel cornered into choosing sides.
6) When to talk to a guide: Reach out for a guide session if Thursday's conversation gets shut down twice in a row, so we can plan your next boundary calmly.`,
    source: 'seeded',
    status: 'DRAFT',
  },
  // 7. Family (1/2)
  {
    id: 'gex_family_parent_care',
    situation: 'family',
    topic: 'family',
    title: 'Eldest daughter balancing ageing parents in another city and Bengaluru career',
    intake_summary:
      'Mother recovering from knee surgery in Nagpur, sibling lives abroad, guilt about not relocating, lease up in 45 days, constraint: Family/Time, 90-day goal: reliable care setup in Nagpur without quitting job.',
    chart_timing_note:
      'Current life period: Saturn (until Jan 2034), sub-period: Venus (until Mar 2028); sharing responsibility with paid help and family removes unsustainable guilt.',
    example_output: `1) What we see in your life now: Your mother is recovering in Nagpur, your sibling is abroad, your Bengaluru lease renews in 45 days, and guilt is pushing you toward an all-or-nothing move that could derail your career.
2) What the timing supports: Your Saturn period (until Jan 2034) with Venus sub-period (until Mar 2028) supports building dependable systems and domestic support rather than trying to carry every duty alone.
3) Your real options:
- Stay in Bengaluru, fund vetted daytime physio/home-care in Nagpur split with your sibling, and work from Nagpur 1 week every 6 weeks | Trade-off: ₹18k-₹25k/month care cost and travel fatigue | Who it suits: You, if your job allows hybrid flexibility and your mother prefers her own home.
- Bring your mother to Bengaluru for a 3-month trial post-recovery before deciding on a permanent move | Trade-off: Adjusting household routines and finding local doctors | Who it suits: You, if she is open to trying a bigger flat on your upcoming lease renewal.
4) This week:
- Tomorrow: Call your sibling and propose an exact split: "Mom needs 6 months of structured post-surgery support. Can we split ₹24k/month for a trusted daytime attendant + physio while I travel every 6 weeks?"
- Wednesday: Ask your HR or manager for written approval on a predictable 1-week-per-6-weeks remote work rhythm for the next quarter.
- Friday: Ask your mother directly what would make her feel safest for the next 90 days — staying in Nagpur with vetted help or trying 8 weeks with you in Bengaluru — before you sign the lease renewal.
5) What to watch: Avoid making a permanent resignation or relocation choice during the peak stress of post-surgery recovery when a 90-day care bridge solves 80% of the risk.
6) When to talk to a guide: Book a guide call before you sign or break your Bengaluru lease (at least 15 days before renewal) if family opinions clash.`,
    source: 'seeded',
    status: 'DRAFT',
  },
  // 8. Family (2/2)
  {
    id: 'gex_family_business_exit',
    situation: 'family',
    topic: 'family',
    title: 'Working in father’s business and wanting independent corporate path',
    intake_summary:
      'Age 29, 4 years in family textile trading business in Surat, no formal salary slip, father expects him to take over, constraint: Family/Confidence, 90-day goal: respectful transition plan without breaking family ties.',
    chart_timing_note:
      'Current life period: Rahu (until Aug 2032), sub-period: Jupiter (until Feb 2028); gradual handover with a hired operations manager preserves both respect and independence.',
    example_output: `1) What we see in your life now: After 4 years running operations in your father's Surat business without a formal salary slip, leaving abruptly feels like betrayal — yet staying without ownership or a personal track is quietly draining your confidence.
2) What the timing supports: Your Rahu main period (until Aug 2032) and Jupiter sub-period (until Feb 2028) strongly favour stepping into a wider professional network, provided you leave clean systems behind.
3) Your real options:
- Propose a 6-month handover where you hire and train an operations manager, then move to a salaried role | Trade-off: Takes 6 months before you start outside | Who it suits: You, because it protects your father's cash flow and earns his blessing.
- Formalise your role inside the business with a fixed monthly draw, separate new vertical (e.g., B2B export), and a 12-month review | Trade-off: Still tied to family dynamics | Who it suits: You, if you actually enjoy business but hate the lack of structure and clear pay.
4) This week:
- Tuesday: Write down every task you currently handle in the business in two lists: tasks a ₹30k-₹40k operations manager can own, and tasks only you or your father handle.
- Thursday: Speak with 2 mentors or alumni in supply-chain/sales roles to check how to frame your 4 years of P&L and vendor experience on a corporate resume.
- Sunday afternoon (not at the shop): Tell your father calmly: "I respect everything you built. Over the next 6 months I want to document our systems and train a manager so the business doesn't break — and I want to discuss whether I build a new vertical here with fixed pay or step out to gain outside experience."
5) What to watch: Avoid walking out mid-season or leaving without a clean documented handover; financial surprise hurts Indian family trust far more than career ambition does.
6) When to talk to a guide: Book a call after Sunday's talk with your father if emotions run high and you want help pacing the 6-month transition.`,
    source: 'seeded',
    status: 'DRAFT',
  },
  // 9. Study (1/2)
  {
    id: 'gex_study_mba_vs_job',
    situation: 'decision',
    topic: 'study',
    title: 'Choosing between ₹28L MBA loan vs staying in product analytics role',
    intake_summary:
      '4 yrs experience, ₹18L CTC, got Tier-1 MBA admit needing ₹28L loan, deposit ₹2L due on 25th, constraint: Money, 90-day goal: commit cleanly with zero second-guessing.',
    chart_timing_note:
      'Current life period: Mercury (until Jun 2033), sub-period: Venus (until Oct 2027); higher education pays off best when tied to a clear post-degree role target.',
    example_output: `1) What we see in your life now: You earn ₹18L with 4 years in analytics, hold a strong MBA admit, and face a ₹2L deposit deadline on the 25th alongside a ₹28L education loan (~₹34k-₹38k/month EMI post-graduation).
2) What the timing supports: Your Mercury period (until Jun 2033) with Venus sub-period (until Oct 2027) supports credential upgrades and network expansion, especially when your target post-MBA role is clear before campus starts.
3) Your real options:
- Accept the admit and lock education loan terms before the 25th | Trade-off: 2 years of forgone salary (~₹36L opportunity cost) + ₹28L loan | Who it suits: You, if you want to pivot into strategy/consulting/general management where campus placement is the cleanest bridge.
- Decline, keep the ₹18L base, and target a ₹25L+ Senior Analytics/PM switch in the next 6 months | Trade-off: No marquee campus network | Who it suits: You, if you already enjoy product/analytics and the ₹28L loan would restrict family support or marriage plans over the next 4 years.
4) This week:
- Tomorrow: Call 3 recent alumni (2023-2025 batches) with pre-MBA analytics backgrounds and ask: "What was the realistic median fixed pay for people with 4 years experience, and how long did loan comfort take?"
- Wednesday: Build a 5-year cash-flow table comparing staying (₹18L -> ₹25L -> ₹30L) vs MBA (2 years zero pay + ₹36k EMI for 8 years).
- Friday: Check exact refund rules on the ₹2L deposit and pre-approval interest rates from SBI Scholar Loan vs HDFC Credila.
- Before the 24th: Decide using one clear rule — go only if the post-MBA role is genuinely unreachable without the degree.
5) What to watch: Avoid taking a ₹28L loan purely out of peer pressure or prestige if you plan to return to the exact same analytics track you can enter laterally.
6) When to talk to a guide: Talk to a guide by the 22nd once you have spoken to those 3 alumni so we can weigh the 5-year payback against your timing.`,
    source: 'seeded',
    status: 'DRAFT',
  },
  // 10. Study (2/2)
  {
    id: 'gex_study_exam_attempt',
    situation: 'stuck',
    topic: 'study',
    title: 'Deciding whether to take a 3rd UPSC/competitive exam attempt or join work',
    intake_summary:
      'Age 26, cleared prelims once, missed mains cutoff by 18 marks, living on parents’ support in Delhi, feeling burnt out for 6 months, constraint: Confidence/Money, 90-day goal: sustainable plan with financial dignity.',
    chart_timing_note:
      'Current life period: Jupiter (until May 2031), sub-period: Mars (until Apr 2027); focused structure beats endless isolated study hours.',
    example_output: `1) What we see in your life now: Missing mains by 18 marks proves your grasp is real, not a fluke — yet 6 months of burnout in Delhi on your parents' support is eroding both your focus and your confidence.
2) What the timing supports: Your Jupiter period (until May 2031) with Mars sub-period (until Apr 2027) rewards sharp, time-boxed execution with a hard exit boundary rather than open-ended grinding.
3) Your real options:
- Take one final, strictly structured attempt (with a hard stop date) while moving home or cutting Delhi costs by 40% | Trade-off: One more year without salary | Who it suits: You, only if your optional + GS weak areas are diagnosed to the exact paper and your parents are comfortable supporting 12 more months.
- Take a full-time policy/research/edtech job now and prepare on a 2-hour morning schedule | Trade-off: Slower prep pace | Who it suits: You, if financial dependence is the main source of your daily anxiety.
4) This week:
- Monday: Pull your last mains marksheet and list the exact 2 papers where those 18+ marks were lost — no vague "study harder" plans.
- Wednesday: Have a transparent 15-minute call with your parents confirming budget comfort for the next 12 months and share your hard stop date if this is your final full-time attempt.
- Friday: Apply to 5 think-tank, state fellowship, or policy-analyst roles (which value UPSC mains experience) so you hold a concrete Plan B instead of an abstract fear.
- Sunday: Set a fixed 7-hour daily study cap with one full non-study half-day per week to reverse the 6-month burnout.
5) What to watch: Avoid drifting into a 4th unstructured attempt without a backup skill or hiding your burnout from your family.
6) When to talk to a guide: Book a guide call if you receive a fellowship/job interview and want help deciding between working now versus one last full-time attempt.`,
    source: 'seeded',
    status: 'DRAFT',
  },
  // 11. Move (1/2)
  {
    id: 'gex_move_abroad_vs_india',
    situation: 'decision',
    topic: 'move',
    title: 'Relocating to London on internal transfer vs staying in Bengaluru near parents',
    intake_summary:
      'Tech lead (9 yrs), internal London transfer £78k, spouse would need to find work there, parents in Mysuru (2.5 hrs away), deadline 30th of month, constraint: Family, 90-day goal: clear family-aligned decision.',
    chart_timing_note:
      'Current life period: Rahu (until Dec 2035), sub-period: Venus (until Sep 2028); foreign exposure is well supported if spouse career and savings maths work.',
    example_output: `1) What we see in your life now: An internal London transfer at £78k is a clean career credential, but living in Bengaluru 2.5 hours from your parents in Mysuru is hard to give up — and your spouse's job search in the UK is the biggest real-world variable before your 30th deadline.
2) What the timing supports: Your Rahu period (until Dec 2035) with Venus sub-period (until Sep 2028) favours international exposure and stepping outside familiar comfort zones, provided partnership equity stays intact.
3) Your real options:
- Take the transfer on an explicit 2-year trial with a written savings floor and annual Mysuru visit budget | Trade-off: Higher UK living costs (rent + childcare/tax) and slower savings in Year 1 on one income | Who it suits: You, if both you and your spouse want global CV capital and can treat it as a 24-month chapter, not permanent exile.
- Decline London and negotiate a global-scope Staff role from Bengaluru | Trade-off: Less direct HQ visibility | Who it suits: You, if your parents' health needs frequent visits or your spouse's India career is hitting peak momentum right now.
4) This week:
- Tomorrow: Ask HR in writing for the full relocation package: visa + IHS fees for both of you, 60-day temporary housing, and whether your spouse gets unrestricted right to work on the dependant visa.
- Wednesday: Model real London monthly take-home on £78k (~£4,500/month net) minus Zone 3 rent (~£2,000), council tax, bills, and 2 India trips/year so you compare real savings against Bengaluru.
- Friday: Have your spouse speak to 2 recruiters or peers in London in their exact field to gauge a realistic 3-to-6-month job search timeline.
- Sunday: Sit with your parents in Mysuru (or video call) to check their honest health and support setup for the next 24 months before deciding by the 28th.
5) What to watch: Never convert £78k directly into rupees (₹82L) when comparing against India CTC — London rent and tax change net savings completely if your spouse is unpaid for 6 months.
6) When to talk to a guide: Book a 20-minute guide call with your spouse around the 25th once HR sends the relocation breakup, so we can compare both paths side by side.`,
    source: 'seeded',
    status: 'DRAFT',
  },
  // 12. Move (2/2)
  {
    id: 'gex_move_tier2_return',
    situation: 'family',
    topic: 'move',
    title: 'Moving from Mumbai back to Jaipur for lower cost and family space',
    intake_summary:
      'Product designer (7 yrs), pays ₹52k Mumbai rent, employer allows hybrid (2 days/month possible), wife works remote, constraint: Money/Time, 90-day goal: clear relocation test without hurting career progression.',
    chart_timing_note:
      'Current life period: Moon (until Mar 2032), sub-period: Saturn (until Nov 2027); simplifying fixed costs and commute restores daily energy.',
    example_output: `1) What we see in your life now: Paying ₹52k/month in Mumbai rent while your wife is fully remote and your employer may allow 2 days/month in office makes Jaipur financially compelling — the only real risk is unspoken office-presence expectations during next year's appraisal.
2) What the timing supports: Your Moon period (until Mar 2032) and Saturn sub-period (until Nov 2027) reward cutting unnecessary lifestyle burn and anchoring your daily routine in a calmer home environment.
3) Your real options:
- Run a 60-day Jaipur trial first while keeping a written 2-days/month hybrid agreement before cancelling Mumbai long-term ties | Trade-off: ₹12k-₹16k/month flight + stay cost for Mumbai visits | Who it suits: You, because it tests real commute fatigue and family dynamics with zero irreversible burn.
- Stay in Mumbai 12 more months, negotiate a promotion first, then relocate from a higher band | Trade-off: Another ₹6.2L spent on Mumbai rent | Who it suits: You, if your manager hints that full-remote designers are capped at your current level.
4) This week:
- Tuesday: Ask your manager directly on 1:1: "I am considering relocating to Jaipur while flying in 2 days every month at my own cost. Would that stay fully eligible for my current role and next promotion cycle?" Get the reply in email.
- Thursday: Price out 12 round-trip Jaipur-Mumbai flights + 24 hotel nights/year (~₹1.8L/yr) against your ₹6.24L/yr Mumbai rent to verify the real net saving (~₹4.4L/yr).
- Saturday: Agree with your wife on living logistics in Jaipur (independent flat vs joint house, separate work desks, backup fiber internet) before telling extended family.
5) What to watch: Avoid moving purely on informal verbal manager approval; if leadership changes in 6 months, only a written hybrid arrangement or strong portfolio protects you.
6) When to talk to a guide: Book a call once your manager replies on Tuesday if the answer is vague, so we can weigh the rent savings against your 2-year career curve.`,
    source: 'seeded',
    status: 'DRAFT',
  },
];
