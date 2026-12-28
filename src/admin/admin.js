(() => {
  const $ = (q, r = document) => r.querySelector(q), $$ = (q, r = document) => [...r.querySelectorAll(q)];
  const home = document.body.dataset.home;
  const call = async (act, body, more = '') => {
    let r, o;
    try {
      r = await fetch(`${home}api/?do=${act}${more}`, { method: 'POST', headers: { 'X-Blog-Admin': '1', ...(body instanceof Blob ? {} : { 'Content-Type': 'application/json' }) }, body: body instanceof Blob ? body : JSON.stringify(body ?? {}) });
      o = await r.json();
    } catch { throw new Error('No connection to the server. Your text is still here. Please try again.'); }
    if (!r.ok) throw new Error(o.error);
    return o;
  };
  const toast = (text) => { const t = $('.toast'); t.textContent = text; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 6000); };
  const kept = sessionStorage.getItem('blog-toast'); if (kept) { sessionStorage.removeItem('blog-toast'); toast(kept); }
  const later = (text, href) => { sessionStorage.setItem('blog-toast', text); location.href = href; };
  const err = (box, text = '') => { const p = $('.err', box); if (!p) return text && toast(text); p.textContent = text; p.hidden = !text; };
  const busy = async (button, job) => { if (button.getAttribute('aria-busy')) return; button.setAttribute('aria-busy', 'true'); try { await job(); } finally { button.removeAttribute('aria-busy'); } };
  let dirty = false;
  addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });

  // The team link: /blog/admin/#KEY
  const door = $('.door');
  const enter = () => location.hash.length > 1 && call('open', { key: decodeURIComponent(location.hash.slice(1)) }).then(() => { history.replaceState(null, '', home); location.reload(); }, (x) => err(door, x.message));
  if (door) { enter(); addEventListener('hashchange', enter); }

  // Share page: the button copies the text with its bold words, lists and links
  const copy = async (b) => {
    const { own, link, text } = JSON.parse($('#share').textContent), id = b.dataset.copy, add = b.dataset.with && $(`[data-own=${b.dataset.with}]`).checked;
    const plain = text[id] + (add ? `\n\n${own}` : ''), rich = $(`[data-html=${id}]`)?.innerHTML;
    try {
      if (rich && window.ClipboardItem) await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([plain], { type: 'text/plain' }), 'text/html': new Blob([rich + (add ? `<p>${own.replace(link, `<a href="${link}">${link}</a>`)}</p>` : '')], { type: 'text/html' }) })]);
      else await navigator.clipboard.writeText(plain);
    } catch { return toast('The browser did not allow copying. Open the text below and copy it by hand.'); }
    const was = b.dataset.was ??= b.textContent; b.textContent = 'Copied ✓'; clearTimeout(b.t); b.t = setTimeout(() => { b.textContent = was; }, 2500);
  };

  document.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.copy) return copy(b);
    const d = b.dataset, run = (job) => busy(b, () => job().catch((x) => ($('.editor') ? err($('.sticky'), x.message) : toast(x.message))));
    if (d.mark && (!d.ask || confirm(d.ask))) run(async () => { await call('mark', { slug: d.slug, status: d.mark }); dirty = false; later(d.mark === 'deleted' ? 'Deleted. You can bring it back from the Deleted list.' : 'Saved as a draft.', home); });
  });

  // List: tabs and search
  const find = $('[data-find]');
  if (find) {
    let tab = '';
    const draw = () => { const q = find.value.trim().toLowerCase(); let n = 0; $$('.rows li').forEach((l) => { const s = l.dataset.state; l.hidden = !((tab ? s === tab : s !== 'deleted') && l.dataset.text.includes(q)); n += !l.hidden; }); $('.none').hidden = !!n; };
    find.addEventListener('input', draw);
    $$('[data-tab]').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; $$('[data-tab]').forEach((x) => x.setAttribute('aria-pressed', x === b)); draw(); }));
  }

  // Editor
  const f = $('.editor'); if (!f) return;
  const val = (n) => f.elements[n]?.value.trim() ?? '', slug = f.elements.slug;
  const text = (l) => ({ title: val(`${l}.title`), description: val(`${l}.description`), answer: val(`${l}.answer`), seoTitle: val(`${l}.seoTitle`), qa: $$(`[data-pane=${l}] .qa`).map((x) => ({ q: $('[data-q]', x).value.trim(), a: $('[data-a]', x).value.trim() })) });
  const some = (t) => t.title || t.description || t.answer || t.qa.some((x) => x.q || x.a);
  const whole = (t) => t.title && t.description && t.answer && t.qa.some((x) => x.q && x.a) && t.qa.every((x) => !x.q === !x.a);
  const count = (t) => [t.answer, ...t.qa.flatMap((x) => [x.q, x.a])].join(' ').split(/\s+/).filter(Boolean).length;
  let typed = !!slug.value;
  const draw = () => {
    if (!typed) slug.value = val('en.title').toLowerCase().normalize('NFKD').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').split('-').slice(0, 7).join('-');
    const en = text('en'), hi = text('hi'), main = some(en) || !some(hi) ? en : hi, n = count(main), g = main.seoTitle || main.title;
    const list = [
      [f.elements.category.value, 'Category chosen'], [val('art'), 'Picture chosen'],
      [whole(en), 'English ready'], [whole(hi), 'Hindi ready'],
      [g && g.length <= 60, g.length > 60 ? `Title is long for Google: ${g.length} of 60` : 'Title fits in Google'],
      [main.answer.length >= 80, 'Short answer has 2 or 3 sentences'],
      [main.qa.filter((x) => x.q && x.a).length >= 4, '4 or more questions'], [n >= 600, `${n} words. 600 or more is good for Google`],
    ];
    $('.ticks').replaceChildren(...list.map(([ok, name]) => { const li = document.createElement('li'); li.className = ok ? 'ok' : ''; li.innerHTML = `<i aria-hidden="true">${ok ? '✓' : ''}</i>`; li.append(name); if (!ok) li.insertAdjacentHTML('beforeend', '<span class="sr"> (not yet)</span>'); return li; }));
    [['en', en], ['hi', hi]].forEach(([l, t]) => { $(`[data-ready=${l}]`).textContent = whole(t) ? '✓' : some(t) ? '…' : ''; });
  };
  const grow = (t) => { t.style.height = 'auto'; if (t.scrollHeight) t.style.height = `${t.scrollHeight + 4}px`; };
  const changed = () => { dirty = true; err($('.sticky')); draw(); };
  f.addEventListener('input', (e) => { if (e.target === slug) typed = !!slug.value; if (e.target.matches('textarea')) grow(e.target); if (!e.target.matches('[type=file]')) changed(); });
  f.addEventListener('submit', (e) => e.preventDefault());
  f.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input')) e.preventDefault(); });

  const open = (l) => { $$('[data-lang]').forEach((b) => { const on = b.dataset.lang === l; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; }); $$('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== l; }); $$(`[data-pane=${l}] textarea`).forEach(grow); };
  $$('[data-lang]').forEach((b) => { b.addEventListener('click', () => open(b.dataset.lang)); b.addEventListener('keydown', (e) => { if (/^Arrow(Left|Right)$/.test(e.key)) { const o = $$('[data-lang]').find((x) => x !== b); open(o.dataset.lang); o.focus(); } }); });

  const style = (t, kind) => {
    const { selectionStart: a, selectionEnd: b, value: v } = t, pick = v.slice(a, b);
    let from = a, to = b, put;
    if (kind === 'b') put = `**${pick || 'bold words'}**`;
    else if (kind === 'a') { const u = prompt('Link address. Example: /blog/manglik-dosha/ or https://...'); if (!u) return; put = `[${pick || 'link words'}](${/^(https?:|\/|#|mailto:)/.test(u) ? u : `https://${u}`})`; }
    else { from = v.lastIndexOf('\n', a - 1) + 1; const e = v.indexOf('\n', b); to = e < 0 ? v.length : e; put = (v.slice(from, to) || 'First point').split('\n').map((x, i) => (kind === 'ul' ? '- ' : `${i + 1}. `) + x.replace(/^(- |\d+\. )/, '')).join('\n'); const before = v.slice(0, from); if (before.trim() && !/\n\n$/.test(before) && !/^(- |\d+\. )/.test(before.trimEnd().split('\n').pop())) put = `\n${put}`; }
    t.focus(); t.setSelectionRange(from, to);
    if (!document.execCommand('insertText', false, put)) { t.setRangeText(put, from, to, 'end'); grow(t); changed(); }
  };
  f.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset, qa = b.closest('.qa');
    if (d.style) style($('[data-a]', qa), d.style);
    if ('more' in d) { const n = $('.qa', b.parentElement).cloneNode(true); $$('input, textarea', n).forEach((x) => { x.value = ''; x.removeAttribute('value'); if (x.matches('textarea')) { x.textContent = ''; x.style.height = ''; } }); b.before(n); $('[data-q]', n).focus(); draw(); }
    if ('drop' in d) { const box = qa.parentElement; if (($('[data-q]', qa).value || $('[data-a]', qa).value) && !confirm('Remove this question and its answer?')) return; if ($$('.qa', box).length > 1) qa.remove(); else $$('input, textarea', qa).forEach((x) => { x.value = ''; }); changed(); $('[data-more]', box).focus(); }
    if ('up' in d && qa.previousElementSibling?.matches('.qa')) { qa.previousElementSibling.before(qa); b.focus(); changed(); }
    if ('down' in d && qa.nextElementSibling?.matches('.qa')) { qa.nextElementSibling.after(qa); b.focus(); changed(); }
    if ('pictures' in d) { const g = $('.gallery'); g.hidden = !g.hidden; b.setAttribute('aria-expanded', !g.hidden); }
    if (d.art) art(d.art, $('img', b).src);
    if (d.go) save(b, d.go);
  });
  const art = (name, src) => { f.elements.art.value = name; const i = new Image(); i.src = src; i.alt = ''; $('.now').replaceChildren(i); $$('[data-art]').forEach((x) => x.setAttribute('aria-pressed', x.dataset.art === name)); $('.gallery').hidden = true; $('[data-pictures]').setAttribute('aria-expanded', 'false'); changed(); };
  $('[data-upload]').addEventListener('change', async (e) => {
    const file = e.target.files[0]; if (!file) return;
    const now = $('.now'), before = [...now.childNodes];
    now.textContent = 'Uploading…'; err($('.sticky')); $('.toast').classList.remove('on');
    try {
      const p = await call('picture', file, `&en=${encodeURIComponent(val('en.title'))}&hi=${encodeURIComponent(val('hi.title'))}`), src = `${home.replace('admin/', 'media/')}${p.name}-320.webp`;
      $('.gallery').insertAdjacentHTML('afterbegin', `<button type="button" data-art="${p.name}"><img src="${src}" alt="Uploaded picture" width="320" height="240"></button>`);
      art(p.name, src);
    } catch (x) { now.replaceChildren(...before); toast(x.message); }
    e.target.value = '';
  });
  const save = (b, go) => busy(b, async () => {
    err($('.sticky'));
    const tab = go === 'preview' ? window.open('', '_blank') : null, lang = $('[data-lang][aria-selected=true]').dataset.lang;
    try {
      const en = text('en'), hi = text('hi');
      const o = await call('save', { go, was: f.dataset.was, rev: +f.dataset.rev, slug: val('slug'), category: f.elements.category.value, art: val('art'), reviewer: val('reviewer'), day: val('day'), en, hi });
      dirty = false; f.dataset.was = o.slug; f.dataset.rev = o.rev; typed = true;
      const url = `${home}edit/?slug=${o.slug}`; history.replaceState(null, '', url);
      if (go === 'live') {
        const half = o.half.map((l) => (l === 'hi' ? 'Hindi' : 'English'));
        return later(`${o.scheduled ? 'Saved. It goes live by itself on the day you chose.' : f.dataset.live ? 'Updated. The site shows it within half a minute.' : 'Published. The site shows it within half a minute.'}${half.length ? ` ${half.join(' and ')} is not finished, so it is not shown yet.` : ''}`, home);
      }
      if (tab) tab.location = `${home}preview/?slug=${o.slug}&lang=${lang}`;
      toast(go === 'preview' ? 'Saved as a draft. The preview is in a new tab.' : 'Draft saved.');
    } catch (x) { tab?.close(); err($('.sticky'), x.message); $('.sticky .err').scrollIntoView({ block: 'nearest' }); }
  });
  $$('[data-pane]:not([hidden]) textarea').forEach(grow); draw();
})();
