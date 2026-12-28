import { i as renderComponent, p as renderTemplate } from "./server_pMy-i0oG.mjs";
import { t as createAstro } from "./compiler_D9VmPJ6x.mjs";
import { t as $$Base } from "./Base_DcPM5o_u.mjs";
import { t as $$Topics } from "./Topics_D796ozeW.mjs";
import { a as catUrl, c as createComponent, i as T, n as LINKS, o as lineOf, s as url, t as CATS } from "./config_B8qRxGyy.mjs";
import { d as slugOf, l as postsFor, n as catsOf } from "./lib_BI7-JmF4.mjs";
import { l as catSeo, s as ALT } from "./posts_CGj_tsl7.mjs";
// src/components/Category.astro
createAstro("https://divyantar.com");
var $$Category = createComponent(async ($$result, $$props, $$slots) => {
	const Astro = $$result.createAstro($$props, $$slots);
	Astro.self = $$Category;
	const { lang, topic } = Astro.props;
	const t = T[lang], c = CATS[topic], name = c?.[lang] ?? t.allBlogs;
	const { title, meta } = catSeo(topic, name, c ? lineOf(c, lang) : t.meta, lang);
	const full = (p) => new URL(p, Astro.site).href;
	const posts = (await postsFor(lang)).filter((p) => topic === "all" || catsOf(p).includes(topic));
	const schema = {
		"@context": "https://schema.org",
		"@graph": [{
			"@type": "CollectionPage",
			name,
			description: meta,
			inLanguage: lang,
			url: full(catUrl(lang, topic)),
			publisher: {
				"@type": "Organization",
				name: "Divyantar",
				url: LINKS.home
			},
			mainEntity: {
				"@type": "ItemList",
				itemListElement: posts.map((p, i) => ({
					"@type": "ListItem",
					position: i + 1,
					name: p.data.title,
					url: full(url(lang, slugOf(p)))
				}))
			}
		}, {
			"@type": "BreadcrumbList",
			itemListElement: [[t.crumb, url(lang)], [name, catUrl(lang, topic)]].map(([n, p], i) => ({
				"@type": "ListItem",
				position: i + 1,
				name: n,
				item: full(p)
			}))
		}]
	};
	return renderTemplate`${renderComponent($$result, "Base", $$Base, {
		"lang": lang,
		"title": title,
		"description": meta,
		"image": full(`${url("en")}img/saturn-og.jpg`),
		"imageAlt": ALT.saturn[lang],
		"schema": schema,
		"alternate": catUrl(lang === "en" ? "hi" : "en", topic),
		"bodyClass": "full"
	}, { "default": ($$result) => renderTemplate`${renderComponent($$result, "Topics", $$Topics, {
		"lang": lang,
		"topic": topic
	})}` })}`;
}, "/src/components/Category.astro", void 0);
export { $$Category as t };
