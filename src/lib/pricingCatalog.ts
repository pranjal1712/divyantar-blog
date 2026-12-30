import type {BillingCatalogItem, BillingItemKey} from '../types/v2BuildB.ts';

/**
 * Single source of truth for Divyantar pricing, durations, and beta-free offers (C3).
 * Used across Plans, You, Disha, Reports, Guide, and public website pages so prices never diverge.
 */

export const ASTROLOGER_CALL_OFFER = {
  key: 'session_astrologer',
  durationMinutes: 30,
  priceInr: 1000,
  priceFormatted: '₹1,000',
  betaFree: true,
  labelEn: 'Astrologer call (30 min)',
  labelHinglish: 'Astrologer call (30 min)',
  labelHi: 'ज्योतिषी से कॉल (30 मिनट)',
  priceSummaryEn: '30 min · Complimentary for now',
  priceSummaryHinglish: '30 min · Abhi free hai',
  priceSummaryHi: '30 मिनट · अभी निःशुल्क',
  betaBadgeEn: 'Free for now',
  betaBadgeHinglish: 'Abhi free',
  betaBadgeHi: 'अभी निःशुल्क',
} as const;

export const QUESTION_PACK_PRICES = {
  pack1: {credits: 1, priceInr: 99, formatted: '₹99'},
  pack3: {credits: 3, priceInr: 199, formatted: '₹199'},
  pack10: {credits: 10, priceInr: 499, formatted: '₹499'},
} as const;

export const REPORT_PRICES = {
  yearly: {priceInr: 399, formatted: '₹399'},
  couple: {priceInr: 499, formatted: '₹499'},
} as const;

export const SUBSCRIPTION_PRICES = {
  plus: {priceInr: 299, formatted: '₹299/month', creditsPerMonth: 12},
  family: {
    priceInr: 599,
    formatted: '₹599/month',
    creditsPerMonth: 40,
    extraMemberAddonInr: 99,
    extraMemberAddonFormatted: '+ ₹99/month per extra member (add-on to Family)',
  },
} as const;

export const BILLING_CATALOG_ITEMS: Record<BillingItemKey, BillingCatalogItem> = {
  pack_1: {
    key: 'pack_1',
    category: 'pack',
    title: '1 Question',
    subtitle: 'Valid 1 year · usable for you or any family member',
    priceInr: QUESTION_PACK_PRICES.pack1.priceInr,
    billingCycle: 'one_time',
    creditsGranted: QUESTION_PACK_PRICES.pack1.credits,
    features: ['1 full chart answer', '1 free follow-up included'],
  },
  pack_3: {
    key: 'pack_3',
    category: 'pack',
    title: '3 Questions',
    subtitle: 'Valid 1 year · shareable across your family',
    priceInr: QUESTION_PACK_PRICES.pack3.priceInr,
    billingCycle: 'one_time',
    badge: 'Most picked',
    creditsGranted: QUESTION_PACK_PRICES.pack3.credits,
    features: ['3 full chart answers (₹66 each)', 'Valid 12 months'],
  },
  pack_10: {
    key: 'pack_10',
    category: 'pack',
    title: '10 Questions',
    subtitle: 'Valid 1 year · best value for ongoing decisions',
    priceInr: QUESTION_PACK_PRICES.pack10.priceInr,
    billingCycle: 'one_time',
    creditsGranted: QUESTION_PACK_PRICES.pack10.credits,
    features: ['10 full chart answers (₹50 each)', 'Usable across any family profile'],
  },
  report_yearly: {
    key: 'report_yearly',
    category: 'report',
    title: 'Yearly Report',
    subtitle: 'Full 12-month timing roadmap & decision calendar',
    priceInr: REPORT_PRICES.yearly.priceInr,
    billingCycle: 'one_time',
    features: ['Quarter-by-quarter timing guide', 'Key decision calendar for the year'],
  },
  report_couple: {
    key: 'report_couple',
    category: 'report',
    title: 'Couple Report',
    subtitle: 'Full Guna Milan & shared timing windows for both charts',
    priceInr: REPORT_PRICES.couple.priceInr,
    billingCycle: 'one_time',
    features: ['Plain-language 8-koota breakdown', 'Shared windows for the year ahead'],
  },
  session_astrologer: {
    key: 'session_astrologer',
    category: 'session',
    title: ASTROLOGER_CALL_OFFER.labelEn,
    subtitle: '1-on-1 calm consultation on your chart',
    priceInr: ASTROLOGER_CALL_OFFER.priceInr,
    billingCycle: 'one_time',
    features: ['30-minute private call with a senior astrologer', 'Focused on your top 1–2 decisions'],
  },
  session_decision: {
    key: 'session_decision',
    category: 'session',
    title: 'Decision Session (60 min)',
    subtitle: 'Astrologer + coach + written summary',
    priceInr: 2500,
    billingCycle: 'one_time',
    features: ['60-minute deep-dive session', 'Written decision summary'],
  },
  sub_plus: {
    key: 'sub_plus',
    category: 'subscription',
    title: 'Plus',
    subtitle: '12 questions/month + full 90-day timing map',
    priceInr: SUBSCRIPTION_PRICES.plus.priceInr,
    billingCycle: 'monthly',
    creditsGranted: SUBSCRIPTION_PRICES.plus.creditsPerMonth,
    features: ['Full 90-day Disha map unlocked', 'Full Monthly report + 12 questions/month'],
  },
  sub_family: {
    key: 'sub_family',
    category: 'subscription',
    title: 'Family',
    subtitle: 'You + 3 members · 40 shared questions/month',
    priceInr: SUBSCRIPTION_PRICES.family.priceInr,
    billingCycle: 'monthly',
    creditsGranted: SUBSCRIPTION_PRICES.family.creditsPerMonth,
    features: ['90-day Disha maps for everyone', 'Full Couple report + Together calendar included'],
  },
  addon_extra_member: {
    key: 'addon_extra_member',
    category: 'subscription',
    title: 'Extra member',
    subtitle: SUBSCRIPTION_PRICES.family.extraMemberAddonFormatted,
    priceInr: SUBSCRIPTION_PRICES.family.extraMemberAddonInr,
    billingCycle: 'monthly',
    features: ['Adds 1 extra family profile slot (up to 6 total)'],
  },
};

