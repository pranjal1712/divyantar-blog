// Text for search engines: page titles, picture descriptions and category pages. None of it changes what the page itself shows.
import type { Lang } from './config';
type Both = { en: string; hi: string };

// Titles in Google for the first 30 posts, where they differ from the heading. New posts have a field for this in the admin panel.
export const TITLES: Record<string, Partial<Both>> = {
  'switch-jobs-this-year': { en: 'Should You Switch Jobs This Year? Astrology Guide', hi: 'क्या इस साल नौकरी बदलें? ज्योतिष से समझें' },
  'promotion-delay': { en: 'Why Is My Promotion Delayed? Astrology and Real Reasons', hi: 'प्रमोशन में देरी क्यों? ज्योतिष और असली वजहें' },
  'business-launch-timing': { en: 'Good Time to Launch a Business, as per Astrology', hi: 'व्यापार शुरू करने का सही समय, ज्योतिष से' },
  'job-or-business': { en: 'Job or Business: What Does Your Kundli Suggest?', hi: 'नौकरी या व्यापार: कुंडली क्या कहती है?' },
  'why-money-does-not-stay': { en: 'Why Money Does Not Stay: 12th House in Astrology', hi: 'पैसा क्यों नहीं टिकता? कुंडली का बारहवाँ भाव' },
  'love-or-arranged-marriage': { en: 'Love or Arranged Marriage: What Your Kundli Shows', hi: 'लव मैरिज या अरेंज मैरिज? कुंडली से जानें' },
  'seventh-house-life-partner': { en: '7th House in Astrology: What It Says About Your Partner', hi: 'सातवाँ भाव और जीवनसाथी: कुंडली से समझें' },
  'sixth-house-daily-routine': { en: '6th House in Astrology: What It Says About Routine', hi: 'छठा भाव और दिनचर्या: कुंडली से समझें' },
  'moon-sleep-and-stress': { en: 'Moon, Sleep and Stress in Vedic Astrology', hi: 'चंद्रमा, नींद और तनाव: वैदिक ज्योतिष' },
  'mulank-1-to-9': { en: 'What Is My Mulank? Numbers 1 to 9 and Their Meaning', hi: 'मूलांक क्या है? 1 से 9 तक का मतलब' },
  'bhagyank-life-path': { en: 'Bhagyank: How to Find It and What It Means', hi: 'भाग्यांक कैसे निकालें और उसका मतलब' },
  'dhaiya-vs-sade-sati': { en: 'Dhaiya vs Sade Sati: What Is the Difference?' },
  'jupiter-transit-2027': { en: 'Jupiter Transit 2027: Dates and Supported Moon Signs', hi: 'गुरु गोचर 2027: तारीख़ें और शुभ राशियाँ' },
  'moon-sign-vs-sun-sign': { hi: 'चंद्र राशि या सूर्य राशि: आपकी राशि कौन सी?' },
};
export const titleOf = (title: string) => {
  const full = `${title} | Divyantar`;
  return full.length > 65 ? title : full; // a long title is cut off in Google, so the name goes first
};

// Description in Google: as many full sentences of the short answer as fit
export const metaOf = (answer: string, max = 160) => {
  const parts = answer.match(/[^.?!।]+(?:[.?!।](?=\d)[^.?!।]*)*[.?!।]+\s*/g) ?? [answer];
  let out = '';
  for (const p of parts) { if ((out + p).trim().length > max) break; out += p; }
  out = out.trim();
  if (out.length >= 70 || out.length === answer.trim().length) return out;
  const cut = answer.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[,;:]$/, '')}…`;
};

// Pages of the categories: /blog/category/KEY/
export const CATEGORY: Record<string, { title: Both; meta: Both }> = {
  all: { title: { en: 'All Vedic Astrology Blogs | Divyantar', hi: 'सभी वैदिक ज्योतिष ब्लॉग | Divyantar' },
    meta: { en: 'Every Divyantar blog in one list: marriage, money, career, health, personality and planet transits, answered from the kundli in simple words.', hi: 'Divyantar के सभी ब्लॉग एक जगह: विवाह, धन, करियर, स्वास्थ्य, व्यक्तित्व और गोचर के सवालों के जवाब, सरल हिन्दी में।' } },
  relationships: { title: { en: 'Marriage and Relationship Astrology Blogs | Divyantar', hi: 'विवाह और रिश्तों के ज्योतिष ब्लॉग | Divyantar' },
    meta: { en: 'Read about guna milan, manglik dosha, love or arranged marriage, the 7th house and marriage timing in your kundli. Clear answers, without the fear.', hi: 'गुण मिलान, मांगलिक दोष, प्रेम विवाह, सातवाँ भाव और शादी का समय। कुंडली से जुड़े सवालों के साफ़ जवाब, बिना डर के।' } },
  money: { title: { en: 'Money and Finance Astrology Blogs | Divyantar', hi: 'धन और वित्त के ज्योतिष ब्लॉग | Divyantar' },
    meta: { en: 'Which houses show wealth in a kundli, when to launch a business or buy a house, and how loans are read. Simple answers with practical steps.', hi: 'कुंडली में धन के भाव, व्यापार शुरू करने और घर ख़रीदने का समय, और क़र्ज़ से जुड़े सवाल। सरल जवाब और काम के क़दम।' } },
  career: { title: { en: 'Career Astrology Blogs: Jobs and Promotion | Divyantar', hi: 'करियर ज्योतिष ब्लॉग: नौकरी और प्रमोशन | Divyantar' },
    meta: { en: 'Job change, government job, promotion delay, job or business, and the right career as per your kundli. Clear answers and practical next steps.', hi: 'नौकरी बदलना, सरकारी नौकरी, प्रमोशन में देरी, नौकरी या व्यापार और सही करियर। कुंडली के नज़रिए से साफ़ जवाब।' } },
  health: { title: { en: 'Health Astrology Blogs: Body and Mind | Divyantar', hi: 'स्वास्थ्य ज्योतिष ब्लॉग: तन और मन | Divyantar' },
    meta: { en: 'What a kundli can and cannot say about health, sleep, stress, routine, fasting and surgery dates. A doctor always comes first.', hi: 'कुंडली स्वास्थ्य, नींद, तनाव, दिनचर्या, व्रत और ऑपरेशन की तारीख़ के बारे में क्या बता सकती है और क्या नहीं। डॉक्टर हमेशा पहले।' } },
  personality: { title: { en: 'Personality Astrology Blogs: Rashi and Lagna | Divyantar', hi: 'व्यक्तित्व ज्योतिष ब्लॉग: राशि और लग्न | Divyantar' },
    meta: { en: 'Learn your Moon sign, lagna, nakshatra, Mulank and Bhagyank, and what each one says about your nature. Explained in simple words.', hi: 'अपनी चंद्र राशि, लग्न, नक्षत्र, मूलांक और भाग्यांक जानें, और यह भी कि वे आपके स्वभाव के बारे में क्या कहते हैं।' } },
  transits: { title: { en: 'Planet Transits 2027: Saturn, Jupiter, Rahu | Divyantar', hi: 'ग्रह गोचर 2027: शनि, गुरु, राहु | Divyantar' },
    meta: { en: 'Sade Sati, Dhaiya, Jupiter, Rahu-Ketu and Mercury retrograde in 2027: the dates, the Moon signs they touch and what to do.', hi: '2027 में साढ़ेसाती, ढैया, गुरु, राहु-केतु और वक्री बुध: तारीख़ें, किन राशियों पर असर और क्या करें।' } },
};
export const catSeo = (key: string, name: string, line: string, lang: Lang) => ({
  title: CATEGORY[key]?.title[lang] ?? `${name} | Divyantar`, meta: CATEGORY[key]?.meta[lang] ?? line });

// The main site's own guide on the same subject. It gets a link from each post, so that Google sees which page is the main one.
export const GUIDES: Record<string, { to: string } & Both> = {
  relationships: { to: 'marriage-timing', en: 'Marriage timing guide', hi: 'विवाह समय गाइड' },
  money: { to: 'business-timing', en: 'Business timing guide', hi: 'व्यापार और धन समय गाइड' },
  career: { to: 'career-astrology', en: 'Career astrology guide', hi: 'करियर टाइमिंग गाइड' },
};

// What each picture shows
export const ALT: Record<string, Both> = {
  bhagyank: { en: 'A child on stepping stones that cross a pond to a golden door', hi: 'तालाब पर रखे पत्थरों से सुनहरे दरवाज़े की ओर जाता बच्चा' },
  biz: { en: 'A pot of gold coins with a growing plant in front of a shop', hi: 'दुकान के आगे सोने के सिक्कों से भरा घड़ा और उसमें उगता पौधा' },
  career: { en: 'A woman with an office bag walking down city steps under the sun', hi: 'शहर की सीढ़ियों पर ऑफ़िस बैग लिए चलती महिला' },
  compass: { en: 'A compass with symbols of art, technology, study and office work', hi: 'कंपास और उसके चारों ओर कला, तकनीक, पढ़ाई और नौकरी के चिह्न' },
  dhaiya: { en: 'The full moon and Saturn above a small boat on the sea', hi: 'समुद्र में छोटी नाव के ऊपर पूरा चाँद और शनि' },
  fasting: { en: 'A puja plate with a lit diya and flowers under the full moon', hi: 'पूरे चाँद के नीचे जलते दीये और फूलों वाली पूजा की थाली' },
  govt: { en: 'Two people walking towards a government building with pillars', hi: 'खंभों वाली सरकारी इमारत की ओर जाते दो लोग' },
  health: { en: 'A woman meditating on a lotus in front of the sun', hi: 'सूरज के आगे कमल पर ध्यान करती महिला' },
  home: { en: 'A house with a garden and a large golden key', hi: 'बग़ीचे वाला घर और एक बड़ी सुनहरी चाबी' },
  jobbiz: { en: 'A person where the road splits towards an office and a shop', hi: 'दफ़्तर और दुकान की ओर बँटते रास्ते पर खड़ा व्यक्ति' },
  jupiter: { en: 'A person looking up at the planet Jupiter in the night sky', hi: 'रात के आकाश में गुरु ग्रह को देखता व्यक्ति' },
  lagna: { en: 'The sun rising over a river with temples and a boat', hi: 'मंदिरों और नाव वाली नदी पर उगता सूरज' },
  leak: { en: 'Gold coins falling out of a cracked clay pot', hi: 'टूटे मिट्टी के घड़े से गिरते सोने के सिक्के' },
  loan: { en: 'A balance scale with gold coins on one side and a stone on the other', hi: 'तराज़ू में एक ओर सोने के सिक्के और दूसरी ओर पत्थर' },
  love: { en: 'A couple talking over tea under flowering trees', hi: 'फूलों वाले पेड़ के नीचे चाय पर बात करता जोड़ा' },
  mars: { en: 'Two wedding rings in front of the planet Mars', hi: 'मंगल ग्रह के आगे शादी की दो अँगूठियाँ' },
  match: { en: 'An Indian bride and groom holding hands in front of the moon', hi: 'चाँद के आगे हाथ थामे दूल्हा और दुल्हन' },
  mercury: { en: 'The planet Mercury with letters, messages and paper planes around it', hi: 'बुध ग्रह और उसके चारों ओर चिट्ठियाँ, संदेश और काग़ज़ के जहाज़' },
  moonsun: { en: 'One face made of half sun and half moon', hi: 'आधे सूरज और आधे चाँद से बना एक चेहरा' },
  mulank: { en: 'An open hand under a mandala with nine coloured gems', hi: 'नौ रंगीन रत्नों वाले मंडल के नीचे खुली हथेली' },
  nakshatra: { en: 'A person pointing at the moon and a curve of stars', hi: 'चाँद और तारों की कतार की ओर इशारा करता व्यक्ति' },
  partner: { en: 'Two hands reaching towards one bright star', hi: 'एक चमकते तारे की ओर बढ़ते दो हाथ' },
  personality: { en: 'A man looking up, with planets and stars flowing from his hair', hi: 'ऊपर देखता व्यक्ति, जिसके बालों में ग्रह और तारे हैं' },
  promotion: { en: 'A person on rising steps reaching for a star', hi: 'बढ़ती सीढ़ियों पर तारे की ओर हाथ बढ़ाता व्यक्ति' },
  rahu: { en: 'A serpent around the eclipsed sun', hi: 'ग्रहण लगे सूरज के चारों ओर लिपटा साँप' },
  routine: { en: 'Fruit, a glass of water and a dumbbell by a sunny window', hi: 'धूप वाली खिड़की के पास फल, पानी का गिलास और डंबल' },
  saturn: { en: 'The planet Saturn and its rings above hills and temples', hi: 'पहाड़ों और मंदिरों के ऊपर शनि ग्रह और उसके छल्ले' },
  sleep: { en: 'A person asleep in bed under the moon and stars', hi: 'चाँद और तारों के नीचे सोता हुआ व्यक्ति' },
  surgery: { en: 'A stethoscope with a heart, and a calendar beside it', hi: 'दिल के चिह्न वाला स्टेथोस्कोप और पास में कैलेंडर' },
  wealth: { en: 'An open chest of coins and gems in front of a lotus', hi: 'कमल के आगे सिक्कों और रत्नों से भरा खुला संदूक' },
  wedding: { en: 'An hourglass filled with marigold petals inside a wedding mandap', hi: 'शादी के मंडप में गेंदे की पंखुड़ियों से भरी रेतघड़ी' },
};
