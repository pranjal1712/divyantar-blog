import { b as InvalidComponentArgs, t as AstroError } from "./errors_YCdxaBQU.mjs";
// node_modules/@astrojs/runtime/dist/internal/server/astro-component.js
function baseCreateComponent(cb, moduleId, propagation) {
	const name = moduleId?.split("/").pop()?.replace(".astro", "") ?? "";
	const fn = function(result, props, slots) {
		if (arguments.length !== 3 || !result || typeof result !== "object") throw new AstroError({
			...InvalidComponentArgs,
			message: InvalidComponentArgs.message(name)
		});
		return cb(result, props, slots);
	};
	Object.defineProperty(fn, "name", {
		value: name,
		writable: false
	});
	fn.isAstroComponentFactory = true;
	fn.moduleId = moduleId;
	fn.propagation = propagation;
	return fn;
}
function createComponentWithOptions(opts) {
	return baseCreateComponent(opts.factory, opts.moduleId, opts.propagation);
}
function createComponent(arg1, moduleId, propagation) {
	if (typeof arg1 === "function") return baseCreateComponent(arg1, moduleId, propagation);
	else return createComponentWithOptions(arg1);
}
// src/config.ts
var MAIN = "https://divyantar.com";
var LINKS = {
	home: `${MAIN}/`,
	homeHi: `${MAIN}/hi`,
	start: `${MAIN}/start`,
	guides: `${MAIN}/guides`,
	instagram: "https://www.instagram.com/divyantarofficial",
	youtube: "https://www.youtube.com/@Divyantar-m7u",
	whatsapp: "https://wa.me/919180281884?text=Hi%2C%20I%20have%20a%20question%20about%20Divyantar"
};
var base = "/blog".replace(/\/$/, "");
var url = (lang, slug = "") => `${base}/${lang === "hi" ? "hi/" : ""}${slug ? slug + "/" : ""}`;
var catUrl = (lang, key) => `${url(lang)}category/${key}/`;
var CATS = {
	relationships: {
		en: "Relationships",
		hi: "रिश्ते",
		line: {
			en: "Love, marriage and kundli matching",
			hi: "प्रेम, विवाह और कुंडली मिलान"
		}
	},
	money: {
		en: "Money and Finance",
		hi: "धन और वित्त",
		line: {
			en: "Wealth, savings and business timing",
			hi: "धन, बचत और व्यापार का समय"
		}
	},
	career: {
		en: "Career",
		hi: "करियर",
		line: {
			en: "Jobs, growth and right timing",
			hi: "नौकरी, तरक्की और सही समय"
		}
	},
	health: {
		en: "Health",
		hi: "स्वास्थ्य",
		line: {
			en: "Body, mind and daily balance",
			hi: "तन, मन और रोज़ का संतुलन"
		}
	},
	personality: {
		en: "Personality",
		hi: "व्यक्तित्व",
		line: {
			en: "Know your nature and strengths",
			hi: "अपना स्वभाव और खूबियाँ जानें"
		}
	},
	transits: {
		en: "Transits",
		hi: "गोचर",
		line: {
			en: "How moving planets affect you",
			hi: "ग्रहों की चाल का असर"
		}
	}
};
var lineOf = (c, lang) => c.line?.[lang] ?? `${c[lang]} ${lang === "hi" ? "ज्योतिष ब्लॉग" : "astrology blogs"}`;
var T = {
	en: {
		title: "Vedic Astrology & Kundli Guides in Simple Words | Divyantar",
		meta: "Read Vedic astrology and kundli guides in simple English and Hindi. Choose a topic, find your question and get a clear answer, without the fear.",
		skip: "Skip to content",
		topicsNav: "Topics",
		other: "हिन्दी",
		start: "Start free",
		menu: "Menu",
		sideOpen: "Open side bar",
		sideClose: "Close side bar",
		how: "How it works",
		pricing: "Pricing",
		about: "About",
		contact: "Contact",
		eyebrow: "Vedic astrology blog · English & हिन्दी",
		intro: "Clear answers to the big questions in life, read through your kundli. Choose a topic and start reading, without the fear.",
		tryIt: "Try a free question",
		guides: "Read the timing guides",
		topicsH: "Choose a category",
		min: "min read",
		fresh: "New",
		read: "Read blog",
		cats: "Categories",
		all: "All",
		allBlogs: "All blogs",
		seeAll: "See all blogs",
		crumb: "Blog",
		back: "Home",
		pages: "Pages",
		prev: "Newer",
		nextPage: "Older",
		askH: "Get answers from your own kundli",
		askP: "Ask about career, marriage or money. Your first answer is free.",
		cta: "Ask my free question",
		short: "Short answer",
		faq: "Common questions",
		next: "Read next",
		toc: "Questions in this blog",
		reviewed: "Reviewed by",
		updated: "Updated",
		followH: "Stay connected with Divyantar",
		appH: "Ask your own kundli",
		igH: "Follow us on Instagram",
		ytH: "Watch us on YouTube",
		tagline: "Calm, data-based Vedic astrology timing and practical guidance — built for clarity, never fear.",
		legal: "For personal reflection and planning — not medical, legal, or financial advice."
	},
	hi: {
		title: "वैदिक ज्योतिष और कुंडली ब्लॉग, सरल हिन्दी में | Divyantar",
		meta: "वैदिक ज्योतिष और कुंडली की जानकारी सरल हिन्दी में। विषय चुनें, अपना सवाल खोजें और साफ़ जवाब पढ़ें, बिना डर के।",
		skip: "मुख्य सामग्री पर जाएँ",
		topicsNav: "विषय",
		other: "English",
		start: "मुफ़्त शुरू करें",
		menu: "मेन्यू",
		sideOpen: "साइड बार खोलें",
		sideClose: "साइड बार बंद करें",
		how: "कैसे काम करता है",
		pricing: "कीमत",
		about: "हमारे बारे में",
		contact: "संपर्क",
		eyebrow: "वैदिक ज्योतिष ब्लॉग · हिन्दी और English",
		intro: "जीवन के बड़े सवालों के साफ़ जवाब, कुंडली के नज़रिए से। विषय चुनें और बिना डर के पढ़ें।",
		tryIt: "मुफ़्त सवाल पूछें",
		guides: "टाइमिंग गाइड पढ़ें",
		topicsH: "विषय चुनें",
		min: "मिनट",
		fresh: "नया",
		read: "ब्लॉग पढ़ें",
		cats: "विषय",
		all: "सभी",
		allBlogs: "सभी ब्लॉग",
		seeAll: "सभी ब्लॉग देखें",
		crumb: "ब्लॉग",
		back: "होम",
		pages: "पेज",
		prev: "नए",
		nextPage: "पुराने",
		askH: "अपनी कुंडली से जवाब पाएँ",
		askP: "करियर, शादी या पैसे के बारे में पूछें। पहला जवाब मुफ़्त है।",
		cta: "मुफ़्त सवाल पूछें",
		short: "संक्षिप्त उत्तर",
		faq: "आम सवाल",
		next: "आगे पढ़ें",
		toc: "इस ब्लॉग के सवाल",
		reviewed: "समीक्षा:",
		updated: "अपडेट",
		followH: "Divyantar से जुड़े रहें",
		appH: "अपनी कुंडली से पूछें",
		igH: "Instagram पर फ़ॉलो करें",
		ytH: "YouTube पर देखें",
		tagline: "शांत और डेटा पर आधारित वैदिक ज्योतिष, सही समय और व्यावहारिक सलाह के साथ। स्पष्टता के लिए, डर के लिए नहीं।",
		legal: "यह व्यक्तिगत चिंतन और योजना के लिए है। यह चिकित्सा, क़ानूनी या वित्तीय सलाह नहीं है।"
	}
};
export { catUrl as a, createComponent as c, T as i, LINKS as n, lineOf as o, MAIN as r, url as s, CATS as t };
