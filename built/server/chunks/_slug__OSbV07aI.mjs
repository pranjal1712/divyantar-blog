import { r as __exportAll } from "./rolldown-runtime_DTMTOcZb.mjs";
import { i as renderComponent, p as renderTemplate } from "./server_pMy-i0oG.mjs";
import { c as createComponent } from "./config_B8qRxGyy.mjs";
import { t as createAstro } from "./compiler_D9VmPJ6x.mjs";
import { t as $$Article } from "./Article_4wAhBAX1.mjs";
import { c as postFor } from "./lib_BI7-JmF4.mjs";
// src/pages/hi/[slug].astro
var _slug__exports = /* @__PURE__ */ __exportAll({
	default: () => $$Slug,
	file: () => $$file,
	url: () => $$url
});
createAstro("https://divyantar.com");
var $$Slug = createComponent(async ($$result, $$props, $$slots) => {
	const Astro = $$result.createAstro($$props, $$slots);
	Astro.self = $$Slug;
	const post = await postFor("hi", Astro.params.slug);
	if (!post) return new Response(null, { status: 404 });
	return renderTemplate`${renderComponent($$result, "Article", $$Article, {
		"post": post,
		"lang": "hi"
	})}`;
}, "/src/pages/hi/[slug].astro", void 0);
var $$file = "/home/user/divyantar-blog/src/pages/hi/[slug].astro";
var $$url = "/blog/hi/[slug]";
// \0virtual:astro:page:src/pages/hi/[slug]@_@astro
var page = () => _slug__exports;
export { page };
