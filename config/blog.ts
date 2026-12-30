// Blog text, categories and addresses. Used by the server and by the blog's React pages.
export type Lang = 'en' | 'hi';

export const BLOG_BASE = '/blog';
/** Shows the हिन्दी / English link in the blog's mobile menu too. The footer always has it. */
export const SHOW_LANGUAGE_IN_MENU: boolean = false;
export const BLOG_ASSETS = '/blog-assets';

export const LINKS = {
  home: '/',
  homeHi: '/hi',
  guides: '/guides',
  instagram: 'https://www.instagram.com/divyantarofficial',
  youtube: 'https://www.youtube.com/@Divyantar-m7u',
};

/** Address of a blog page. No slash at the end, like every other page of the site. */
export const url = (lang: Lang, slug = ''): string =>
  `${BLOG_BASE}${lang === 'hi' ? '/hi' : ''}${slug ? `/${slug}` : ''}`;

/** Page of a category; 'all' lists every post. */
export const catUrl = (lang: Lang, key: string): string => `${url(lang)}/category/${key}`;

// `line` is the small text under the name on the card. Keep it true for every post in the category.
// A category without a `line` gets one by itself: "NAME astrology blogs".
export const CATS = {
  relationships: { en: 'Relationships', hi: 'रिश्ते', line: { en: 'Love, marriage and kundli matching', hi: 'प्रेम, विवाह और कुंडली मिलान' } },
  money: { en: 'Money and Finance', hi: 'धन और वित्त', line: { en: 'Wealth, savings and business timing', hi: 'धन, बचत और व्यापार का समय' } },
  career: { en: 'Career', hi: 'करियर', line: { en: 'Jobs, growth and right timing', hi: 'नौकरी, तरक्की और सही समय' } },
  health: { en: 'Health', hi: 'स्वास्थ्य', line: { en: 'Body, mind and daily balance', hi: 'तन, मन और रोज़ का संतुलन' } },
  personality: { en: 'Personality', hi: 'व्यक्तित्व', line: { en: 'Know your nature and strengths', hi: 'अपना स्वभाव और खूबियाँ जानें' } },
  transits: { en: 'Transits', hi: 'गोचर', line: { en: 'How moving planets affect you', hi: 'ग्रहों की चाल का असर' } },
} as const;
export type Topic = keyof typeof CATS;
type Cat = { en: string; hi: string; line?: { en: string; hi: string } };
export const lineOf = (c: Cat, lang: Lang) => c.line?.[lang] ?? `${c[lang]} ${lang === 'hi' ? 'ज्योतिष ब्लॉग' : 'astrology blogs'}`;

export const T = {
  en: {
    title: 'Vedic Astrology & Kundli Guides in Simple Words | Divyantar',
    meta: 'Vedic astrology and kundli guides in simple words. Choose a topic, find your question and read a short, direct answer.', skip: 'Skip to content', topicsNav: 'Topics', other: 'हिन्दी', start: 'Start free', menu: 'Menu', sideOpen: 'Open side bar', sideClose: 'Close side bar', how: 'How it works', pricing: 'Pricing', about: 'About', contact: 'Contact',
    eyebrow: 'Vedic astrology blog', intro: 'Simple answers about marriage, work, money and more, explained through your kundli. Pick a topic to start reading.',
    tryIt: 'Try a free question', guides: 'Read the timing guides', topicsH: 'Choose a category',
    min: 'min read', fresh: 'New', read: 'Read blog', cats: 'Categories', all: 'All', allBlogs: 'All blogs', seeAll: 'See all blogs', crumb: 'Blog', back: 'Home', pages: 'Pages', prev: 'Newer', nextPage: 'Older',
    askH: 'Get answers from your own kundli', askP: 'Ask about career, marriage or money. Your first answer is free.', cta: 'Ask my free question', askBoxH: 'Ask this about your own kundli', askBoxP: 'Your first answer is free. Next, you add your birth details.',
    short: 'Short answer', faq: 'Common questions', next: 'Read next', toc: 'Questions in this blog', reviewed: 'Reviewed by', updated: 'Updated',
    followH: 'Stay connected with Divyantar', appH: 'Ask your own kundli', igH: 'Follow us on Instagram', ytH: 'Watch us on YouTube',
  },
  hi: {
    title: 'वैदिक ज्योतिष और कुंडली ब्लॉग, सरल हिन्दी में | Divyantar',
    meta: 'वैदिक ज्योतिष और कुंडली की जानकारी सरल हिन्दी में। विषय चुनें, अपना सवाल खोजें और सीधा जवाब पढ़ें।', skip: 'मुख्य सामग्री पर जाएँ', topicsNav: 'विषय', other: 'English', start: 'मुफ़्त शुरू करें', menu: 'मेन्यू', sideOpen: 'साइड बार खोलें', sideClose: 'साइड बार बंद करें', how: 'कैसे काम करता है', pricing: 'कीमत', about: 'हमारे बारे में', contact: 'संपर्क',
    eyebrow: 'वैदिक ज्योतिष ब्लॉग', intro: 'शादी, नौकरी, पैसे और ऐसे ही सवालों के सरल जवाब, कुंडली के आधार पर। विषय चुनें और पढ़ना शुरू करें।',
    tryIt: 'मुफ़्त सवाल पूछें', guides: 'टाइमिंग गाइड पढ़ें', topicsH: 'विषय चुनें',
    min: 'मिनट', fresh: 'नया', read: 'ब्लॉग पढ़ें', cats: 'विषय', all: 'सभी', allBlogs: 'सभी ब्लॉग', seeAll: 'सभी ब्लॉग देखें', crumb: 'ब्लॉग', back: 'होम', pages: 'पेज', prev: 'नए', nextPage: 'पुराने',
    askH: 'अपनी कुंडली से जवाब पाएँ', askP: 'करियर, शादी या पैसे के बारे में पूछें। पहला जवाब मुफ़्त है।', cta: 'मुफ़्त सवाल पूछें', askBoxH: 'यही सवाल अपनी कुंडली के लिए पूछें', askBoxP: 'पहला जवाब मुफ़्त है। आगे आपको अपने जन्म का विवरण देना होगा।',
    short: 'संक्षिप्त उत्तर', faq: 'आम सवाल', next: 'आगे पढ़ें', toc: 'इस ब्लॉग के सवाल', reviewed: 'समीक्षा:', updated: 'अपडेट',
    followH: 'Divyantar से जुड़े रहें', appH: 'अपनी कुंडली से पूछें', igH: 'Instagram पर फ़ॉलो करें', ytH: 'YouTube पर देखें',
  },
};
