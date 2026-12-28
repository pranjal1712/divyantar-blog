import { _ as addAttribute, a as Fragment, h as renderHead, i as renderComponent, m as maybeRenderHead, p as renderTemplate, u as renderSlot, y as unescapeHTML } from "./server_pMy-i0oG.mjs";
import { t as createAstro } from "./compiler_D9VmPJ6x.mjs";
import { t as $$Logo } from "./Logo_DyIT7kIs.mjs";
import { c as createComponent, i as T, n as LINKS, s as url } from "./config_B8qRxGyy.mjs";
// src/scripts/site.js?raw
var site_default = "// Behaviour for both pages. Works on one page, or on several \".view\" blocks joined in one file.\n{\n  const all = (root, q) => [...root.querySelectorAll(q)];\n  // Address of a list. One page: ?page=2 on the page of the category. Joined app: #topic-money-2\n  const href = (root, topic, page) => (root === document ? `${location.pathname}${page > 1 ? `?page=${page}` : ''}` : `#${root.lang === 'hi' ? 'hi-' : ''}topic-${topic}${page > 1 ? `-${page}` : ''}`);\n  // Show the blogs of one category (or \"all\"), one page at a time. Without a topic: the category cards.\n  function show(root, topic, page, first) {\n    const box = root.querySelector('.topicbox');\n    if (!box) return;\n    const side = all(box, '[data-topic]'), on = side.find((a) => a.dataset.topic === topic);\n    const cards = box.querySelector('.cards'), hero = root.querySelector('.hero');\n    if (cards) cards.hidden = !!on;\n    box.querySelector('.reader').hidden = !on;\n    if (hero) hero.hidden = !!on;\n    (root === document ? document.body : root).classList.toggle('full', !!on); // the list uses the whole screen\n    if (!on) return;\n    side.forEach((a) => (a === on ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')));\n    const nav = on.parentElement;\n    nav.scrollLeft = on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2; // phones: the row of categories scrolls sideways\n    const heading = box.querySelector('[data-heading]');\n    heading.textContent = on.dataset.name;\n\n    const per = +box.dataset.per, items = all(box, 'li[data-cats]'), list = items.filter((li) => topic === 'all' || li.dataset.cats.split(' ').includes(topic));\n    const last = Math.max(1, Math.ceil(list.length / per)), now = Math.min(last, Math.max(1, Math.floor(page) || 1)), seen = list.slice((now - 1) * per, now * per);\n    items.forEach((li) => {\n      const big = li === seen[0]; // the first blog on each page is large\n      li.hidden = !seen.includes(li);\n      li.className = big ? (now === 1 ? 'lg' : 'lg old') : 'sm';\n      li.querySelector('img').sizes = big ? '(max-width: 760px) 94vw, 270px' : '220px';\n    });\n    if (seen.length > 1 && seen.length % 2 === 0) seen.at(-1).classList.add('wide'); // no gap at the end of the last row\n\n    box.querySelector('.titles ul').classList.toggle('three', seen.length > 1 && (seen.length - 1) % 3 === 0); // wide screens: rows of three when they fill up\n\n    const pages = box.querySelector('.pages'), link = (n, text, cls = '') => `<a href=\"${href(root, topic, n)}\" data-page=\"${n}\"${cls}>${text}</a>`;\n    const near = [...new Set(last <= 5 ? [1, 2, 3, 4, 5] : [1, now - 1, now, now + 1, last])].filter((n) => n >= 1 && n <= last);\n    pages.hidden = last === 1;\n    pages.innerHTML = (now > 1 ? link(now - 1, `← ${pages.dataset.prev}`, ' class=\"step\" rel=\"prev\"') : '')\n      + near.map((n, i) => (i && n - near[i - 1] > 1 ? '<span>…</span>' : '') + link(n, n, n === now ? ' aria-current=\"page\"' : '')).join('')\n      + (now < last ? link(now + 1, `${pages.dataset.next} →`, ' class=\"step\" rel=\"next\"') : '');\n    if (!first && (document.activeElement === document.body || !document.activeElement?.offsetParent)) heading.focus({ preventScroll: true });\n  }\n\n  // On the page of a category, turn the pages of the list without loading again\n  const here = document.querySelector('.topicbox[data-now]');\n  if (here && !document.querySelector('.view')) {\n    const read = (first) => show(document, here.dataset.now, new URLSearchParams(location.search).get('page'), first === true);\n    document.addEventListener('click', (e) => {\n      const a = e.target.closest('.topicbox [data-page]');\n      if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;\n      e.preventDefault();\n      history.pushState(null, '', a.href);\n      read();\n      scrollTo({ top: 0, behavior: 'instant' });\n    });\n    addEventListener('popstate', read);\n    read(true);\n  }\n\n  // \"New\" shows on the latest blog for its first 7 days only\n  all(document, '[data-new]').forEach((n) => { n.hidden = Date.now() - new Date(n.dataset.new) > 7 * 864e5; });\n\n  document.addEventListener('click', (e) => {\n    const el = e.target.closest('[data-jump]');\n    if (!el) return;\n    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;\n    e.preventDefault();\n    (el.closest('.view') || document).querySelector(`[id=\"${CSS.escape(el.dataset.jump)}\"]`).scrollIntoView({ behavior: calm ? 'auto' : 'smooth' });\n  });\n  // Reading progress and the current heading\n  function scrolled() {\n    const read = all(document, '.read').find((r) => r.offsetParent !== null);\n    all(document, '.progress').forEach((p) => {\n      let x = 0;\n      if (read) { const b = read.getBoundingClientRect(); x = Math.min(1, Math.max(0, -b.top / Math.max(1, b.height - innerHeight))); }\n      p.style.transform = `scaleX(${x})`;\n    });\n    if (!read) return;\n    const links = all(read, '[data-jump]');\n    let on = null;\n    links.forEach((a) => { if (read.querySelector(`[id=\"${CSS.escape(a.dataset.jump)}\"]`).getBoundingClientRect().top < 180) on = a; });\n    links.forEach((a) => (a === on ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')));\n  }\n  addEventListener('scroll', scrolled, { passive: true }); addEventListener('resize', scrolled);\n  scrolled();\n  window.blog = { show, scrolled };\n}\n\n// The small-screen menu closes on a tap outside it, on a link, or with Escape\n{\n  const shut = (keep) => document.querySelectorAll('.mob[open]').forEach((d) => { if (d !== keep) d.open = false; });\n  document.addEventListener('click', (e) => shut(e.target.closest('a') ? null : e.target.closest('.mob')));\n  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { const d = document.querySelector('.mob[open]'); shut(); d?.querySelector('summary').focus(); } });\n}\n\n// Button that closes the side bar to icons and opens it again. The choice is remembered on this device.\n{\n  const fold = (shut) => document.querySelectorAll('.reader').forEach((r) => {\n    r.classList.toggle('shut', shut);\n    const b = r.querySelector('.fold'), text = shut ? b.dataset.open : b.dataset.close;\n    b.setAttribute('aria-expanded', !shut); b.setAttribute('aria-label', text); b.title = text;\n  });\n  try { if (localStorage.getItem('blog-side') === 'shut') fold(true); } catch {}\n  document.addEventListener('click', (e) => {\n    const b = e.target.closest('.fold'); if (!b) return;\n    const shut = b.getAttribute('aria-expanded') === 'true';\n    fold(shut);\n    try { localStorage.setItem('blog-side', shut ? 'shut' : 'open'); } catch {}\n  });\n}\n";
// src/components/Footer.astro
createAstro("https://divyantar.com");
var $$Footer = createComponent(($$result, $$props, $$slots) => {
	const Astro = $$result.createAstro($$props, $$slots);
	Astro.self = $$Footer;
	const { lang } = Astro.props;
	const t = T[lang], m = (p) => LINKS.home + p;
	const top = [
		["about", "About"],
		["pricing", "Pricing"],
		["sample", "Sample answer"],
		["guides", "Timing Guides"],
		["rashi", "12 Rashis"],
		["terms", "Terms"],
		["privacy", "Privacy"],
		["refund-policy", "Refund Policy"],
		["contact", "Contact"]
	];
	const groups = [
		{
			h: "Timing Guides",
			to: "guides",
			links: [
				["career-astrology", "Career Astrology"],
				["marriage-timing", "Marriage Timing"],
				["business-timing", "Business Timing"],
				["foreign-travel-yoga", "Foreign Travel Yoga"]
			]
		},
		{
			h: "हिन्दी (Hindi)",
			hi: true,
			links: [
				["hi", "दिव्यांतर होम (Hindi)"],
				["hi/career-astrology", "करियर टाइमिंग"],
				["hi/marriage-timing", "विवाह समय"],
				["hi/business-timing", "व्यापार और धन समय"],
				["hi/foreign-travel-yoga", "विदेश यात्रा और प्रवास"]
			]
		},
		{
			h: "Vedic Rashis (Zodiac)",
			to: "rashi",
			two: true,
			links: [
				["mesh-aries", "Mesh (Aries)"],
				["vrishabha-taurus", "Vrishabha (Taurus)"],
				["mithun-gemini", "Mithun (Gemini)"],
				["karka-cancer", "Karka (Cancer)"],
				["simha-leo", "Simha (Leo)"],
				["kanya-virgo", "Kanya (Virgo)"],
				["tula-libra", "Tula (Libra)"],
				["vrishchika-scorpio", "Vrishchika (Scorpio)"],
				["dhanu-sagittarius", "Dhanu (Sagittarius)"],
				["makara-capricorn", "Makara (Capricorn)"],
				["kumbha-aquarius", "Kumbha (Aquarius)"],
				["meena-pisces", "Meena (Pisces)"]
			].map(([p, n]) => [`rashi/${p}`, n])
		}
	];
	return renderTemplate`${maybeRenderHead($$result)}<footer class="foot"><div class="in"><div class="f1"><div><a class="brand"${addAttribute(url(lang), "href")}>${renderComponent($$result, "Logo", $$Logo, {})}Divyantar</a><p>${t.tagline}</p></div><nav aria-label="Divyantar">${top.map(([p, n]) => renderTemplate`<a${addAttribute(m(p), "href")}>${n}</a>`)}<a${addAttribute(LINKS.whatsapp, "href")} target="_blank" rel="noopener"><svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.52 3.48A11.86 11.86 0 0 0 12.06 0C5.5 0 .16 5.33.16 11.9c0 2.1.55 4.14 1.59 5.94L0 24l6.33-1.66a11.84 11.84 0 0 0 5.73 1.46h.01c6.56 0 11.9-5.34 11.9-11.9 0-3.18-1.24-6.17-3.45-8.42ZM12.07 21.8h-.01a9.86 9.86 0 0 1-5.03-1.38l-.36-.21-3.76.99 1-3.66-.24-.38a9.84 9.84 0 0 1-1.51-5.26c0-5.45 4.44-9.88 9.9-9.88 2.64 0 5.13 1.03 7 2.9a9.82 9.82 0 0 1 2.89 7c0 5.45-4.43 9.88-9.88 9.88Zm5.42-7.4c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.64.07-.3-.15-1.25-.46-2.38-1.47-.88-.78-1.48-1.75-1.65-2.05-.17-.3-.02-.46.13-.6.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.61-.92-2.2-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.48 0 1.46 1.07 2.88 1.21 3.08.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.08 1.76-.72 2.01-1.42.25-.69.25-1.29.17-1.42-.07-.12-.27-.2-.57-.35Z"></path></svg>WhatsApp</a></nav></div><div class="f2">${groups.map((g) => renderTemplate`<div${addAttribute({ two: g.two }, "class:list")}>${g.to ? renderTemplate`<a class="fh"${addAttribute(m(g.to), "href")}>${g.h}</a>` : renderTemplate`<span class="fh">${g.h}</span>`}<ul${addAttribute(g.hi ? "hi" : void 0, "lang")}>${g.links.map(([p, n]) => renderTemplate`<li><a${addAttribute(m(p), "href")}>${n}</a></li>`)}</ul></div>`)}</div><div class="f3"><span>© ${(/* @__PURE__ */ new Date()).getFullYear()} Divyantar · Operated by JAASN Technologies Pvt. Ltd.</span><span>${t.legal}</span></div></div></footer>`;
}, "/src/components/Footer.astro", void 0);
// src/components/Cta.astro
createAstro("https://divyantar.com");
var $$Cta = createComponent(($$result, $$props, $$slots) => {
	const Astro = $$result.createAstro($$props, $$slots);
	Astro.self = $$Cta;
	const { href, kind = "gold" } = Astro.props;
	return renderTemplate`${maybeRenderHead($$result)}<a${addAttribute(["cta", kind], "class:list")}${addAttribute(href, "href")}>${kind === "glass" && renderTemplate`<svg class="book" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M12 6.500C10 5 7 4.500 3.500 4.800v13.400c3.500-.3 6.500.2 8.500 1.800 2-1.600 5-2.100 8.500-1.800V4.800C17 4.500 14 5 12 6.500zM12 6.500V20"></path></svg>`}<span>${renderSlot($$result, $$slots["default"])}</span><i aria-hidden="true"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8h10M9 4l4 4-4 4"></path></svg></i></a>`;
}, "/src/components/Cta.astro", void 0);
// src/layouts/Base.astro
createAstro("https://divyantar.com");
var $$Base = createComponent(($$result, $$props, $$slots) => {
	const Astro = $$result.createAstro($$props, $$slots);
	Astro.self = $$Base;
	const { lang, title, description, alternate, type = "website", image, imageAlt, schema, noindex = false, bodyClass, published, modified } = Astro.props;
	const t = T[lang], other = lang === "en" ? "hi" : "en";
	const menu = [
		[`${LINKS.home}#how-it-works`, t.how],
		[`${LINKS.home}pricing`, t.pricing],
		[`${LINKS.home}about`, t.about],
		[`${LINKS.home}contact`, t.contact]
	];
	const abs = (p) => new URL(p, Astro.site).href;
	const canonical = abs(Astro.url.pathname);
	return renderTemplate`<html${addAttribute(lang, "lang")}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><meta name="description"${addAttribute(description, "content")}><meta name="theme-color" content="#0e1030"><meta name="robots"${addAttribute(noindex ? "noindex" : "max-image-preview:large", "content")}>${!noindex && renderTemplate`<link rel="canonical"${addAttribute(canonical, "href")}>`}<link rel="icon" type="image/svg+xml"${addAttribute(`${url("en")}favicon.svg`, "href")}>${alternate && renderTemplate`<link rel="alternate"${addAttribute(lang, "hreflang")}${addAttribute(canonical, "href")}>`}${alternate && renderTemplate`<link rel="alternate"${addAttribute(other, "hreflang")}${addAttribute(abs(alternate), "href")}>`}${!noindex && renderTemplate`<link rel="alternate" hreflang="x-default"${addAttribute(lang === "en" || !alternate ? canonical : abs(alternate), "href")}>`}<meta property="og:type"${addAttribute(type, "content")}><meta property="og:site_name" content="Divyantar"><meta property="og:locale"${addAttribute(lang === "hi" ? "hi_IN" : "en_IN", "content")}>${alternate && renderTemplate`<meta property="og:locale:alternate"${addAttribute(lang === "hi" ? "en_IN" : "hi_IN", "content")}>`}<meta property="og:title"${addAttribute(title, "content")}><meta property="og:description"${addAttribute(description, "content")}><meta property="og:url"${addAttribute(canonical, "content")}>${image && renderTemplate`${renderComponent($$result, "Fragment", Fragment, {}, { "default": ($$result) => renderTemplate`<meta property="og:image"${addAttribute(image, "content")}>${imageAlt && renderTemplate`<meta property="og:image:alt"${addAttribute(imageAlt, "content")}>`}<meta name="twitter:card" content="summary_large_image">` })}`}${published && renderTemplate`${renderComponent($$result, "Fragment", Fragment, {}, { "default": ($$result) => renderTemplate`<meta property="article:published_time"${addAttribute(published, "content")}><meta property="article:modified_time"${addAttribute(modified ?? published, "content")}>` })}`}${schema && renderTemplate`<script type="application/ld+json">${unescapeHTML(JSON.stringify(schema).replace(/</g, "\\u003c"))}<\/script>`}${renderHead($$result)}</head><body${addAttribute(bodyClass, "class")}><a class="skip" href="#main">${t.skip}</a><header class="top"><div class="bar"><a class="brand"${addAttribute(url(lang), "href")}>${renderComponent($$result, "Logo", $$Logo, {})}Divyantar</a><nav class="menu"${addAttribute(t.menu, "aria-label")}>${menu.map(([h, n]) => renderTemplate`<a${addAttribute(h, "href")}>${n}</a>`)}</nav><a class="lang"${addAttribute(alternate ?? url(other), "href")}${addAttribute(other, "lang")}${addAttribute(other, "hreflang")}>${t.other}</a><a class="btn"${addAttribute(LINKS.start, "href")}>${t.start}</a><details class="mob"><summary${addAttribute(t.menu, "aria-label")}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"></path></svg></summary><nav${addAttribute(t.menu, "aria-label")}>${menu.map(([h, n]) => renderTemplate`<a${addAttribute(h, "href")}>${n}</a>`)}<a class="btn"${addAttribute(LINKS.start, "href")}>${t.start}</a></nav></details></div>${type === "article" && renderTemplate`<div class="progress" aria-hidden="true"></div>`}</header><main id="main">${renderSlot($$result, $$slots["default"])}</main><section class="ask"><div class="in"><div><h2>${t.askH}</h2><p>${t.askP}</p></div>${renderComponent($$result, "Cta", $$Cta, { "href": LINKS.start }, { "default": ($$result) => renderTemplate`${t.cta}` })}</div></section>${renderComponent($$result, "Footer", $$Footer, { "lang": lang })}<script>${unescapeHTML(site_default)}<\/script></body></html>`;
}, "/src/layouts/Base.astro", void 0);
export { $$Cta as n, $$Base as t };
