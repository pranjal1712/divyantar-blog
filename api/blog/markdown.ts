// Turns the text of a blog into HTML: "## " questions, paragraphs, lists, tables, **bold**, *italic* and links.
// Everything else, raw HTML included, is shown as text and never run.
export interface BlogHeading {
  slug: string;
  text: string;
}

const esc = (s: string): string =>
  s
    .replace(/&(?!#?\w+;)/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const curly = (s: string): string =>
  s
    .replace(/(^|[\s([{])"/g, '$1“')
    .replace(/"/g, '”')
    .replace(/(^|[\s([{“])'/g, '$1‘')
    .replace(/'/g, '’');

const isSafeLink = (href: string): boolean => /^(https?:\/\/|mailto:|tel:|\/(?!\/)|#)/i.test(href);

// Links to other blogs lose the slash at the end, so a tap does not go through a redirect
const tidyLink = (href: string): string => href.replace(/^(\/blog(?:\/[^/#?]+)*)\/(?=$|[#?])/, '$1');

function inline(source: string): string {
  const token = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*(.+?)\*\*|\*([^*\s][^*]*)\*/g;
  let out = '';
  let last = 0;
  for (const m of source.matchAll(token)) {
    out += esc(curly(source.slice(last, m.index)));
    if (m[1] !== undefined) {
      const text = inline(m[1]);
      out += isSafeLink(m[2]) ? `<a href="${esc(tidyLink(m[2]))}">${text}</a>` : text;
    } else if (m[3] !== undefined) {
      out += `<strong>${inline(m[3])}</strong>`;
    } else {
      out += `<em>${inline(m[4])}</em>`;
    }
    last = m.index + m[0].length;
  }
  return out + esc(curly(source.slice(last)));
}

const plain = (html: string): string =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

const cells = (row: string): string[] =>
  row
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => inline(c.trim()));

const tag = (name: string, items: string[]): string =>
  items.map((x) => `<${name}>${x}</${name}>`).join('');

export function blogMarkdownToHtml(source: string): {html: string; headings: BlogHeading[]} {
  const headings: BlogHeading[] = [];
  const used = new Map<string, number>();
  const html: string[] = [];

  for (const block of source.replace(/\r\n?/g, '\n').replace(/^(#{2,4} .+)$/gm, '\n$1\n').split(/\n\s*\n/)) {
    const lines = block.split('\n').filter((l) => l.trim());
    if (lines.length === 0) continue;

    const heading = /^(#{2,4}) (.+)$/.exec(lines[0]);
    if (heading) {
      const inner = inline(heading[2].trim());
      const text = plain(inner);
      const base =
        text
          .toLowerCase()
          .replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, '')
          .trim()
          .replace(/\s/g, '-') || 'q';
      const n = used.get(base) ?? 0;
      used.set(base, n + 1);
      const slug = n ? `${base}-${n}` : base;
      const depth = heading[1].length;
      if (depth === 2) headings.push({slug, text});
      html.push(`<h${depth} id="${slug}">${inner}</h${depth}>`);
    } else if (lines.length > 1 && lines[0].includes('|') && /^\|?[\s:|-]+\|?$/.test(lines[1])) {
      const rows = lines.slice(2).map((r) => `<tr>${tag('td', cells(r))}</tr>`);
      html.push(
        `<table><thead><tr>${tag('th', cells(lines[0]))}</tr></thead><tbody>${rows.join('')}</tbody></table>`
      );
    } else if (lines.every((l) => /^[-*] /.test(l))) {
      html.push(`<ul>${tag('li', lines.map((l) => inline(l.slice(2).trim())))}</ul>`);
    } else if (lines.every((l) => /^\d+\. /.test(l))) {
      html.push(`<ol>${tag('li', lines.map((l) => inline(l.replace(/^\d+\. /, '').trim())))}</ol>`);
    } else {
      html.push(`<p>${inline(lines.join('\n'))}</p>`);
    }
  }
  return {html: html.join('\n'), headings};
}
