import { r as __exportAll } from "./rolldown-runtime_DTMTOcZb.mjs";
import { i as renderComponent, p as renderTemplate } from "./server_pMy-i0oG.mjs";
import { c as createComponent } from "./config_B8qRxGyy.mjs";
import "./compiler_D9VmPJ6x.mjs";
import { t as $$Home } from "./Home_CUMvmR8V.mjs";
// src/pages/hi/index.astro
var hi_exports = /* @__PURE__ */ __exportAll({
	default: () => $$Index,
	file: () => $$file,
	url: () => $$url
});
var $$Index = createComponent(($$result, $$props, $$slots) => {
	return renderTemplate`${renderComponent($$result, "Home", $$Home, { "lang": "hi" })}`;
}, "/src/pages/hi/index.astro", void 0);
var $$file = "/home/user/divyantar-blog/src/pages/hi/index.astro";
var $$url = "/blog/hi";
// \0virtual:astro:page:src/pages/hi/index@_@astro
var page = () => hi_exports;
export { page };
