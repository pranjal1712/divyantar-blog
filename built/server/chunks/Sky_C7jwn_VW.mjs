import { _ as addAttribute, m as maybeRenderHead, p as renderTemplate } from "./server_pMy-i0oG.mjs";
import { c as createComponent } from "./config_B8qRxGyy.mjs";
import "./compiler_D9VmPJ6x.mjs";
// src/components/Sky.astro
var $$Sky = createComponent(($$result, $$props, $$slots) => {
	Array.from({ length: 72 }, (_, i) => i);
	let n = 7;
	const rnd = () => (n = n * 16807 % 0x7fffffff) / 0x7fffffff;
	const stars = Array.from({ length: 90 }, () => [
		Math.round(rnd() * 1280),
		Math.round(rnd() * 760),
		[
			.8,
			1.1,
			1.7
		][Math.floor(rnd() * 3)],
		[
			.25,
			.4,
			.6
		][Math.floor(rnd() * 3)]
	]);
	return renderTemplate`${maybeRenderHead($$result)}<svg class="stars" viewBox="0 0 1280 760" preserveAspectRatio="xMidYMid slice" aria-hidden="true" fill="#fbf5e6">${stars.map(([x, y, r, o]) => renderTemplate`<circle${addAttribute(x, "cx")}${addAttribute(y, "cy")}${addAttribute(r, "r")}${addAttribute(o, "opacity")}></circle>`)}</svg><div class="sky" aria-hidden="true">${[
		[
			6,
			20,
			15,
			0
		],
		[
			15,
			62,
			11,
			1.6
		],
		[
			22,
			9,
			10,
			3.1
		],
		[
			79,
			13,
			12,
			.8
		],
		[
			87,
			55,
			16,
			2.3
		],
		[
			94,
			27,
			10,
			3.8
		],
		[
			70,
			84,
			10,
			1.2
		],
		[
			31,
			88,
			12,
			2.8
		]
	].map(([x, y, s, d]) => renderTemplate`<svg class="tw" viewBox="0 0 20 20"${addAttribute(`left:${x}%;top:${y}%;width:${s}px;animation-delay:-${d}s`, "style")}><path fill="#fcd98f" d="M10 0Q10.800 9.200 20 10 10.800 10.800 10 20 9.200 10.800 0 10 9.200 9.200 10 0z"></path></svg>`)}${[
		[
			"c1",
			[
				[12, 40],
				[58, 22],
				[96, 48],
				[136, 62],
				[150, 108],
				[214, 118],
				[224, 66]
			],
			"M12 40L58 22 96 48 136 62 150 108 214 118 224 66 136 62"
		],
		[
			"c2",
			[
				[30, 20],
				[22, 56],
				[36, 88],
				[78, 74],
				[100, 98],
				[124, 134],
				[150, 172],
				[196, 178],
				[222, 150],
				[206, 126]
			],
			"M30 20L22 56 36 88M22 56L78 74 100 98 124 134 150 172 196 178 222 150 206 126"
		],
		[
			"c3",
			[
				[212, 30],
				[176, 12],
				[146, 34],
				[152, 72],
				[182, 92],
				[40, 104],
				[16, 146],
				[66, 138]
			],
			"M212 30L176 12 146 34 152 72 182 92 66 138 16 146 40 104 152 72"
		]
	].map(([c, pts, d]) => renderTemplate`<svg${addAttribute(`con ${c}`, "class")} viewBox="0 0 240 200" fill="none"><path${addAttribute(d, "d")} pathLength="1" stroke="#f7b84f" stroke-width="1.2" stroke-linejoin="round"></path>${pts.map(([x, y], i) => renderTemplate`<circle${addAttribute(x, "cx")}${addAttribute(y, "cy")}${addAttribute(i % 3 ? 2.4 : 3.4, "r")} fill="#fdf1d3"></circle>`)}</svg>`)}<i class="shoot"></i></div>`;
}, "/src/components/Sky.astro", void 0);
export { $$Sky as t };
