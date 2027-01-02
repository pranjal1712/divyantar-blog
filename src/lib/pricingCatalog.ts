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
  betaFree: false,
  labelEn: 'Astrologer call (30 min)',
  labelHinglish: 'Astrologer call (30 min)',
  labelHi: 'ज्योतिषी से कॉल (30 मिनट)',
  priceSummaryEn: '30 min · ₹1,000',
  priceSummaryHinglish: '30 min · ₹1,000',
  priceSummaryHi: '30 मिनट · ₹1,000',
  betaBadgeEn: '₹1,000',
  betaBadgeHinglish: '₹1,000',
  betaBadgeHi: '₹1,000',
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
    subtitle: '30 minutes, one-on-one with an experienced astrologer, about your own chart (inclusive)',
    priceInr: ASTROLOGER_CALL_OFFER.priceInr,
    billingCycle: 'one_time',
    features: [
      'Your full birth chart read before the call',
      'Time for all your questions on one topic or several',
      'Clear timing and next steps you can act on',
    ],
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
    features: ['Full 90-day Disha map included', 'Full Monthly report + 12 questions/month'],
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

const LOCALIZED_BILLING_COPY: Record<
  'hi' | 'hinglish',
  Record<
    BillingItemKey,
    {title: string; subtitle: string; badge?: string; features: string[]}
  >
> = {
  hi: {
    pack_1: {
      title: '1 सवाल',
      subtitle: '1 साल तक वैध · अपने या परिवार के किसी सदस्य के लिए',
      features: ['1 पूरा कुंडली उत्तर', '1 मुफ़्त फ़ॉलो-अप शामिल'],
    },
    pack_3: {
      title: '3 सवाल',
      subtitle: '1 साल तक वैध · पूरे परिवार में उपयोग करें',
      badge: 'सबसे लोकप्रिय',
      features: ['3 पूरे कुंडली उत्तर (₹66 प्रति सवाल)', '12 महीने तक वैध'],
    },
    pack_10: {
      title: '10 सवाल',
      subtitle: '1 साल तक वैध · लगातार फ़ैसलों के लिए सबसे बेहतर',
      features: ['10 पूरे कुंडली उत्तर (₹50 प्रति सवाल)', 'परिवार के किसी भी प्रोफ़ाइल पर उपयोग करें'],
    },
    report_yearly: {
      title: 'वार्षिक रिपोर्ट',
      subtitle: 'पूरे 12 महीनों का समय नक्शा और कब क्या करें',
      features: ['तिमाही के अनुसार समय मार्गदर्शन', 'साल के प्रमुख फ़ैसलों का कैलेंडर'],
    },
    report_couple: {
      title: 'कपल रिपोर्ट',
      subtitle: 'दोनों कुंडलियों का गुण मिलान और साथ के अच्छे समय',
      features: ['आसान भाषा में अष्टकूट मिलान', 'आने वाले साल के साझा अच्छे महीने'],
    },
    session_astrologer: {
      title: 'ज्योतिषी से कॉल (30 मिनट)',
      subtitle: 'अनुभवी ज्योतिषी के साथ आपकी कुंडली पर 30 मिनट की सीधी बातचीत (सभी शुल्क शामिल)',
      features: [
        'कॉल से पहले आपकी पूरी जन्म कुंडली का अध्ययन',
        'एक या अधिक विषयों पर आपके सभी सवालों के लिए समय',
        'स्पष्ट समय और अगले व्यावहारिक कदम',
      ],
    },
    session_decision: {
      title: 'निर्णय सत्र (60 मिनट)',
      subtitle: 'ज्योतिषी + सलाहकार + लिखित सारांश',
      features: ['60 मिनट की विस्तृत चर्चा', 'लिखित निर्णय सारांश'],
    },
    sub_plus: {
      title: 'Plus',
      subtitle: '12 सवाल प्रति माह + पूरा 90 दिन का दिशा नक्शा',
      features: ['पूरा 90 दिन का दिशा नक्शा शामिल', 'पूरी मासिक रिपोर्ट + 12 सवाल प्रति माह'],
    },
    sub_family: {
      title: 'Family',
      subtitle: 'आप + 3 सदस्य · 40 साझा सवाल प्रति माह',
      features: ['सबके लिए 90 दिन के दिशा नक्शे', 'पूरी कपल रिपोर्ट + साझा कैलेंडर शामिल'],
    },
    addon_extra_member: {
      title: 'अतिरिक्त सदस्य',
      subtitle: '+ ₹99/माह प्रति अतिरिक्त सदस्य (Family ऐड-ऑन)',
      features: ['1 अतिरिक्त परिवार स्लॉट (कुल 6 तक)'],
    },
  },
  hinglish: {
    pack_1: {
      title: '1 Sawaal',
      subtitle: '1 saal tak valid · apne ya parivaar ke kisi member ke liye',
      features: ['1 poora kundli jawaab', '1 free follow-up shamil'],
    },
    pack_3: {
      title: '3 Sawaal',
      subtitle: '1 saal tak valid · parivaar mein kisi ke liye bhi use karein',
      badge: 'Sabse zyada liya',
      features: ['3 poore kundli jawaab (₹66 har sawaal)', '12 mahine tak valid'],
    },
    pack_10: {
      title: '10 Sawaal',
      subtitle: '1 saal tak valid · lagaatar faislon ke liye best value',
      features: ['10 poore kundli jawaab (₹50 har sawaal)', 'Kisi bhi parivaar profile par use karein'],
    },
    report_yearly: {
      title: 'Yearly Report',
      subtitle: 'Poore 12 mahinon ka samay naksha aur kab kya karein',
      features: ['Quarter by quarter timing guide', 'Saal ke bade faislon ka calendar'],
    },
    report_couple: {
      title: 'Couple Report',
      subtitle: 'Dono kundliyon ka Guna Milan aur saath ke achhe mahine',
      features: ['Aasan bhasha mein 8-koota milan', 'Aane wale saal ke shared windows'],
    },
    session_astrologer: {
      title: 'Astrologer call (30 min)',
      subtitle: 'Anubhavi astrologer ke saath aapki kundli par 30 minute ki 1-on-1 baat (sabhi charges shamil)',
      features: [
        'Call se pehle aapki poori janm kundli ka adhyayan',
        'Ek ya kai vishayon par aapke sabhi sawaalon ke liye samay',
        'Saaf timing aur agle kadam jin par aap chal sakein',
      ],
    },
    session_decision: {
      title: 'Decision Session (60 min)',
      subtitle: 'Astrologer + coach + likhit summary',
      features: ['60 minute gehri charcha', 'Likhit decision summary'],
    },
    sub_plus: {
      title: 'Plus',
      subtitle: '12 sawaal har mahine + poora 90 din ka Disha naksha',
      features: ['Poora 90 din ka Disha naksha shamil', 'Poori Monthly report + 12 sawaal har mahine'],
    },
    sub_family: {
      title: 'Family',
      subtitle: 'Aap + 3 members · 40 shared sawaal har mahine',
      features: ['Sabke liye 90 din ke Disha nakshe', 'Poori Couple report + Together calendar shamil'],
    },
    addon_extra_member: {
      title: 'Extra member',
      subtitle: '+ ₹99/mahina har extra member ke liye (Family add-on)',
      features: ['1 extra parivaar profile slot (total 6 tak)'],
    },
  },
};

export function getLocalizedBillingCatalogItem(
  item: BillingCatalogItem,
  lang: 'en' | 'hi' | 'hinglish'
): BillingCatalogItem {
  if (lang === 'en') {
    const base = BILLING_CATALOG_ITEMS[item.key];
    return base
      ? {
          ...item,
          title: base.title,
          subtitle: base.subtitle,
          badge: base.badge ?? item.badge,
          features: base.features,
        }
      : item;
  }
  const localized = LOCALIZED_BILLING_COPY[lang]?.[item.key];
  if (!localized) return item;
  return {
    ...item,
    title: localized.title,
    subtitle: localized.subtitle,
    badge: localized.badge ?? undefined,
    features: localized.features,
  };
}


