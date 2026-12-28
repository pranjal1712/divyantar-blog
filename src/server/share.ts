// The text of a live blog, ready to post on Substack, Quora and Reddit. A person pastes it: these sites have no official way to post by program.
import { MAIN, url, type Lang } from '../config';
import { toHtml } from './text';
import type { Doc } from './posts';
const MORE = {
  en: { blog: 'I am from the Divyantar team. The full article is on our blog:', rest: (n: number) => `Read ${n === 1 ? 'one more answer' : `${n} more answers`} in the full article:` },
  hi: { blog: 'यह जवाब Divyantar टीम की ओर से है। पूरा लेख हमारे ब्लॉग पर है:', rest: (n: number) => `पूरे लेख में ${n} और जवाब पढ़ें:` },
};
const cells = (row: string) => row.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
/** None of the three sites keeps tables from a paste, so each row becomes a point */
const noTables = (md: string) => md.replace(/^\|.*\|[ \t]*\n\|[ :|-]+\|[ \t]*\n((?:\|.*\|[ \t]*(?:\n|$))+)/gm, (_, rows: string) => rows.trim().split('\n').map((r) => { const [a, ...b] = cells(r); return `- **${a.replace(/\*\*/g, '')}:** ${b.join(', ')}`; }).join('\n') + '\n');
const noLinks = (md: string) => md.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
const wholeLinks = (md: string) => md.replace(/\]\(\/(?!\/)/g, `](${MAIN}/`);
const html = (md: string) => toHtml(md).html.replace(/<(h\d) id="[^"]*"/g, '<$1');

export function shareOf(doc: Doc, lang: Lang) {
  const t = doc[lang]!, link = url(lang, doc.slug), full = link.startsWith('http') ? link : MAIN + link;
  const qas = noTables(t.body).split(/^## /m).slice(1).map((s) => { const i = s.indexOf('\n'); return { q: noLinks(s.slice(0, i)).trim(), a: s.slice(i).trim() }; });
  const n = Math.max(1, Math.min(3, qas.length - 1)), left = qas.length - n, some = (k: number) => qas.slice(0, k).map((x) => `## ${x.q}\n\n${x.a}`).join('\n\n');
  const own = `${MORE[lang].blog} ${full}`;
  const letter = wholeLinks(`${t.answer}\n\n${some(n)}\n\n${left > 0 ? `**${MORE[lang].rest(left)}** ` : ''}[${full}](${full})`);
  return {
    link: full, own, title: t.title, line: t.description,
    substack: { md: letter, html: html(letter) },
    quora: qas.map((x) => { const md = noLinks(x.a); return { q: x.q, md, html: html(md) }; }),
    reddit: noLinks(`${t.answer}\n\n${qas.slice(0, 2).map((x) => `**${x.q}**\n\n${x.a}`).join('\n\n')}`),
  };
}
