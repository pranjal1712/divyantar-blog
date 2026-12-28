// Behaviour for both pages. Works on one page, or on several ".view" blocks joined in one file.
{
  const all = (root, q) => [...root.querySelectorAll(q)];
  // Address of a list. One page: ?page=2 on the page of the category. Joined app: #topic-money-2
  const href = (root, topic, page) => (root === document ? `${location.pathname}${page > 1 ? `?page=${page}` : ''}` : `#${root.lang === 'hi' ? 'hi-' : ''}topic-${topic}${page > 1 ? `-${page}` : ''}`);
  // Show the blogs of one category (or "all"), one page at a time. Without a topic: the category cards.
  function show(root, topic, page, first) {
    const box = root.querySelector('.topicbox');
    if (!box) return;
    const side = all(box, '[data-topic]'), on = side.find((a) => a.dataset.topic === topic);
    const cards = box.querySelector('.cards'), hero = root.querySelector('.hero');
    if (cards) cards.hidden = !!on;
    box.querySelector('.reader').hidden = !on;
    if (hero) hero.hidden = !!on;
    (root === document ? document.body : root).classList.toggle('full', !!on); // the list uses the whole screen
    if (!on) return;
    side.forEach((a) => (a === on ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')));
    const nav = on.parentElement;
    nav.scrollLeft = on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2; // phones: the row of categories scrolls sideways
    const heading = box.querySelector('[data-heading]');
    heading.textContent = on.dataset.name;

    const per = +box.dataset.per, items = all(box, 'li[data-cats]'), list = items.filter((li) => topic === 'all' || li.dataset.cats.split(' ').includes(topic));
    const last = Math.max(1, Math.ceil(list.length / per)), now = Math.min(last, Math.max(1, Math.floor(page) || 1)), seen = list.slice((now - 1) * per, now * per);
    items.forEach((li) => {
      const big = li === seen[0]; // the first blog on each page is large
      li.hidden = !seen.includes(li);
      li.className = big ? (now === 1 ? 'lg' : 'lg old') : 'sm';
      li.querySelector('img').sizes = big ? '(max-width: 760px) 94vw, 270px' : '220px';
    });
    if (seen.length > 1 && seen.length % 2 === 0) seen.at(-1).classList.add('wide'); // no gap at the end of the last row

    box.querySelector('.titles ul').classList.toggle('three', seen.length > 1 && (seen.length - 1) % 3 === 0); // wide screens: rows of three when they fill up

    const pages = box.querySelector('.pages'), link = (n, text, cls = '') => `<a href="${href(root, topic, n)}" data-page="${n}"${cls}>${text}</a>`;
    const near = [...new Set(last <= 5 ? [1, 2, 3, 4, 5] : [1, now - 1, now, now + 1, last])].filter((n) => n >= 1 && n <= last);
    pages.hidden = last === 1;
    pages.innerHTML = (now > 1 ? link(now - 1, `← ${pages.dataset.prev}`, ' class="step" rel="prev"') : '')
      + near.map((n, i) => (i && n - near[i - 1] > 1 ? '<span>…</span>' : '') + link(n, n, n === now ? ' aria-current="page"' : '')).join('')
      + (now < last ? link(now + 1, `${pages.dataset.next} →`, ' class="step" rel="next"') : '');
    if (!first && (document.activeElement === document.body || !document.activeElement?.offsetParent)) heading.focus({ preventScroll: true });
  }

  // On the page of a category, turn the pages of the list without loading again
  const here = document.querySelector('.topicbox[data-now]');
  if (here && !document.querySelector('.view')) {
    const read = (first) => show(document, here.dataset.now, new URLSearchParams(location.search).get('page'), first === true);
    document.addEventListener('click', (e) => {
      const a = e.target.closest('.topicbox [data-page]');
      if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
      e.preventDefault();
      history.pushState(null, '', a.href);
      read();
      scrollTo({ top: 0, behavior: 'instant' });
    });
    addEventListener('popstate', read);
    read(true);
  }

  // "New" shows on the latest blog for its first 7 days only
  all(document, '[data-new]').forEach((n) => { n.hidden = Date.now() - new Date(n.dataset.new) > 7 * 864e5; });

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-jump]');
    if (!el) return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    e.preventDefault();
    (el.closest('.view') || document).querySelector(`[id="${CSS.escape(el.dataset.jump)}"]`).scrollIntoView({ behavior: calm ? 'auto' : 'smooth' });
  });
  // Reading progress and the current heading
  function scrolled() {
    const read = all(document, '.read').find((r) => r.offsetParent !== null);
    all(document, '.progress').forEach((p) => {
      let x = 0;
      if (read) { const b = read.getBoundingClientRect(); x = Math.min(1, Math.max(0, -b.top / Math.max(1, b.height - innerHeight))); }
      p.style.transform = `scaleX(${x})`;
    });
    if (!read) return;
    const links = all(read, '[data-jump]');
    let on = null;
    links.forEach((a) => { if (read.querySelector(`[id="${CSS.escape(a.dataset.jump)}"]`).getBoundingClientRect().top < 180) on = a; });
    links.forEach((a) => (a === on ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')));
  }
  addEventListener('scroll', scrolled, { passive: true }); addEventListener('resize', scrolled);
  scrolled();
  window.blog = { show, scrolled };
}

// The small-screen menu closes on a tap outside it, on a link, or with Escape
{
  const shut = (keep) => document.querySelectorAll('.mob[open]').forEach((d) => { if (d !== keep) d.open = false; });
  document.addEventListener('click', (e) => shut(e.target.closest('a') ? null : e.target.closest('.mob')));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { const d = document.querySelector('.mob[open]'); shut(); d?.querySelector('summary').focus(); } });
}

// Button that closes the side bar to icons and opens it again. The choice is remembered on this device.
{
  const fold = (shut) => document.querySelectorAll('.reader').forEach((r) => {
    r.classList.toggle('shut', shut);
    const b = r.querySelector('.fold'), text = shut ? b.dataset.open : b.dataset.close;
    b.setAttribute('aria-expanded', !shut); b.setAttribute('aria-label', text); b.title = text;
  });
  try { if (localStorage.getItem('blog-side') === 'shut') fold(true); } catch {}
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.fold'); if (!b) return;
    const shut = b.getAttribute('aria-expanded') === 'true';
    fold(shut);
    try { localStorage.setItem('blog-side', shut ? 'shut' : 'open'); } catch {}
  });
}
