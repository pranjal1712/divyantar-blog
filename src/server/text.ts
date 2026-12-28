// Turns the text of a blog into HTML. Raw HTML in it is shown as text, never run.
import { Marked } from 'marked';
const esc = (s: string) => s.replace(/&(?!#?\w+;)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const curly = (s: string) => s.replace(/(^|[\s([{])"/g, '$1“').replace(/"/g, '”').replace(/(^|[\s([{“])'/g, '$1‘').replace(/'/g, '’');
export const okLink = (href: string) => /^(https?:\/\/|mailto:|tel:|\/(?!\/)|#)/i.test(href);

export function toHtml(source: string) {
  const headings: { slug: string; text: string; depth: number }[] = [], used = new Map<string, number>();
  const md = new Marked({
    gfm: true,
    walkTokens(t) { if (t.type === 'text' && !('tokens' in t && t.tokens)) t.text = curly(t.text); },
    renderer: {
      html: ({ text }) => esc(text),
      image: ({ text }) => esc(text),
      heading({ tokens, depth }) {
        const inner = this.parser.parseInline(tokens), text = this.parser.parseInline(tokens, this.parser.textRenderer);
        const base = text.toLowerCase().replace(/&\w+;/g, '').replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-') || 'q', n = used.get(base) ?? 0;
        used.set(base, n + 1);
        const slug = n ? `${base}-${n}` : base;
        headings.push({ slug, text: text.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&amp;/g, '&'), depth });
        return `<h${depth} id="${slug}">${inner}</h${depth}>\n`;
      },
      link({ href, tokens }) {
        const inner = this.parser.parseInline(tokens);
        return okLink(href) ? `<a href="${esc(href)}">${inner}</a>` : inner;
      },
    },
  });
  return { html: md.parse(source, { async: false }), headings };
}
