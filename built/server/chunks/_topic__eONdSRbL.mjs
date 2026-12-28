import { r as __exportAll } from "./rolldown-runtime_DTMTOcZb.mjs";
import { i as renderComponent, p as renderTemplate } from "./server_pMy-i0oG.mjs";
import { c as createComponent } from "./config_B8qRxGyy.mjs";
import { t as createAstro } from "./compiler_D9VmPJ6x.mjs";
import { t as $$Category } from "./Category_NmNwy75f.mjs";
import { o as hasTopic } from "./lib_BI7-JmF4.mjs";
// src/pages/hi/category/[topic].astro
var _topic__exports = /* @__PURE__ */ __exportAll({
	default: () => $$Topic,
	file: () => $$file,
	url: () => $$url
});
createAstro("https://divyantar.com");
var $$Topic = createComponent(async ($$result, $$props, $$slots) => {
	const Astro = $$result.createAstro($$props, $$slots);
	Astro.self = $$Topic;
	const topic = Astro.params.topic;
	if (!await hasTopic("hi", topic)) return new Response(null, { status: 404 });
	return renderTemplate`${renderComponent($$result, "Category", $$Category, {
		"lang": "hi",
		"topic": topic
	})}`;
}, "/src/pages/hi/category/[topic].astro", void 0);
var $$file = "/home/user/divyantar-blog/src/pages/hi/category/[topic].astro";
var $$url = "/blog/hi/category/[topic]";
// \0virtual:astro:page:src/pages/hi/category/[topic]@_@astro
var page = () => _topic__exports;
export { page };
