(async () => {
  const { el } = App;
  await App.init();
  const main = document.getElementById('main');

  try {
    const id = App.param('id');
    const [{ language, challenges: items }, progress] = await Promise.all([
      App.api(`/api/languages/${encodeURIComponent(id)}`),
      App.progress.all(),
    ]);
    document.title = `${language.name} · Language Challenge`;

    // The list mixes challenges with dividers (section headings set by admins).
    const isDivider = (c) => c.type === 'divider';
    const challenges = items.filter((c) => !isDivider(c));
    const done = challenges.filter((c) => progress[c.id]).length;
    const types = [...new Set(challenges.map((c) => c.type))].filter((t) => Formats.TYPES[t]);
    let filter = 'all';

    const list = el('div', { class: 'challenge-list' });
    const filters = el('div', { class: 'filters' });

    function drawFilters() {
      const make = (key, label) =>
        el('button', { type: 'button', class: `filter${filter === key ? ' active' : ''}`, onclick: () => { filter = key; drawFilters(); drawList(); } }, label);
      filters.replaceChildren(make('all', 'All'), ...types.map((t) => make(t, `${Formats.TYPES[t].icon} ${Formats.TYPES[t].label}`)));
      filters.classList.toggle('hidden', types.length < 2);
    }

    function challengeCard(c) {
      const t = Formats.TYPES[c.type] || { icon: '❔', label: c.type };
      const p = progress[c.id];
      return el('a', { href: `/play.html?id=${c.id}`, class: 'card challenge-item' },
        el('div', { class: 'challenge-icon' }, t.icon),
        el('div', { class: 'challenge-main' },
          el('div', { class: 'challenge-title' }, c.title),
          el('div', { class: 'challenge-meta' }, t.label, el('span', { class: `pill ${c.difficulty}` }, c.difficulty))
        ),
        el('div', { class: 'status' },
          c.type === 'study'
            ? (p ? el('div', { class: 'score' }, '✓ Studied') : el('span', { class: 'muted' }, 'Study →'))
            : p
              ? [el('div', { class: 'score' }, `Best ${p.bestPercent}%`), el('div', { class: 'muted small' }, `${p.attempts} attempt${p.attempts === 1 ? '' : 's'}`)]
              : el('span', { class: 'muted' }, 'Start →')
        )
      );
    }

    // Sections = dividers, each with the challenges up to the next divider.
    const sections = items
      .map((c, index) => ({ c, index }))
      .filter(({ c }) => isDivider(c))
      .map(({ c, index }) => {
        let total = 0;
        let finished = 0;
        for (let i = index + 1; i < items.length && !isDivider(items[i]); i++) {
          total++;
          if (progress[items[i].id]) finished++;
        }
        return { id: c.id, title: c.title, total, finished, anchor: `section-${c.id}` };
      });
    const sectionById = new Map(sections.map((s) => [s.id, s]));

    function dividerHeading(c) {
      const s = sectionById.get(c.id);
      return el('div', { class: 'list-divider', id: s.anchor },
        el('h2', {}, s.title),
        s.total > 0 && el('span', { class: 'muted small' }, `${s.finished} of ${s.total} done`)
      );
    }

    function drawList() {
      // Sections only make sense in the full list; a type filter shows a flat list.
      const nodes = filter === 'all'
        ? items.map((c) => (isDivider(c) ? dividerHeading(c) : challengeCard(c)))
        : challenges.filter((c) => c.type === filter).map(challengeCard);
      list.replaceChildren(...nodes);
      updateActive();
    }

    /* ---------- section sidebar (only when the admin added dividers) ---------- */

    const navLinks = new Map();
    const nav = sections.length
      ? el('nav', { class: 'section-nav card', 'aria-label': 'Sections' },
          el('div', { class: 'sidebar-title' }, 'Sections'),
          sections.map((s) => {
            const complete = s.total > 0 && s.finished === s.total;
            const link = el('a', {
              href: `#${s.anchor}`,
              class: 'section-link',
              onclick: (e) => {
                e.preventDefault();
                goToSection(s);
              },
            },
              el('span', { class: 'section-name' }, s.title),
              s.total > 0 && el('span', { class: `section-count${complete ? ' complete' : ''}` }, complete ? '✓' : `${s.finished}/${s.total}`)
            );
            navLinks.set(s.anchor, link);
            return link;
          })
        )
      : null;

    function goToSection(s) {
      if (filter !== 'all') {
        // Sections are hidden while filtering by type, so show the full list first.
        filter = 'all';
        drawFilters();
        drawList();
      }
      const target = document.getElementById(s.anchor);
      if (!target) return;
      // Keep the clicked section highlighted while the page scrolls there: near the bottom
      // of the page a short section can't reach the top, so the scroll rule would pick another.
      lockUntil = Date.now() + 1000;
      pinned = s.anchor;
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      history.replaceState(null, '', `#${s.anchor}`);
      setActive(s.anchor);
    }
    let lockUntil = 0;
    let pinned = null; // the last clicked section, kept while the page doesn't move by hand

    let activeAnchor;
    function setActive(anchor) {
      if (anchor === activeAnchor) return;
      activeAnchor = anchor;
      for (const [key, link] of navLinks) {
        link.classList.toggle('active', key === anchor);
        if (key === anchor) link.setAttribute('aria-current', 'true');
        else link.removeAttribute('aria-current');
      }
      if (anchor) keepInView(navLinks.get(anchor));
    }

    // Scroll the sidebar itself (not the page) so the active section stays visible:
    // sideways in the phone strip, up/down in a tall desktop sidebar.
    function keepInView(link) {
      if (nav.scrollWidth > nav.clientWidth) {
        nav.scrollLeft = link.offsetLeft - nav.clientWidth / 2 + link.offsetWidth / 2;
      } else if (nav.scrollHeight > nav.clientHeight) {
        const top = link.offsetTop;
        const bottom = top + link.offsetHeight;
        if (top < nav.scrollTop || bottom > nav.scrollTop + nav.clientHeight) {
          nav.scrollTop = top - nav.clientHeight / 2 + link.offsetHeight / 2;
        }
      }
    }

    // The active section is the last heading that has scrolled past the top of the page.
    // At the very bottom of the page, the last section counts as active.
    function updateActive() {
      if (!nav) return;
      if (filter !== 'all') return setActive(null);
      if (Date.now() < lockUntil) return;
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      if (atBottom && pinned) return setActive(pinned);
      let current = sections[0].anchor;
      // A heading counts as reached once it is near the top, below the sticky bars.
      const line = nav.getBoundingClientRect().height < 80 ? nav.getBoundingClientRect().bottom + 40 : 120;
      for (const s of sections) {
        const h = document.getElementById(s.anchor);
        if (h && h.getBoundingClientRect().top <= line) current = s.anchor;
      }
      if (atBottom) current = sections[sections.length - 1].anchor;
      setActive(current);
    }
    // Scrolling by hand (wheel, touch, keys) forgets the clicked section.
    for (const evt of ['wheel', 'touchmove', 'keydown']) {
      window.addEventListener(evt, () => {
        lockUntil = 0;
        pinned = null;
      }, { passive: true });
    }
    // Checking a handful of headings is cheap, so just do it on every scroll event.
    if (nav) window.addEventListener('scroll', updateActive, { passive: true });

    main.replaceChildren(
      el('div', { class: 'breadcrumb' }, el('a', { href: '/' }, 'Languages'), ' / ', language.name),
      el('div', { class: 'page-head' },
        el('div', {},
          el('h1', {}, `${language.flag || '🌐'} ${language.name}`),
          language.description && el('p', { class: 'muted', style: 'margin:0' }, language.description)
        ),
        challenges.length > 0 && el('div', { class: 'muted' }, `${done} of ${challenges.length} done`)
      ),
      ...(challenges.length
        ? nav
          ? [el('div', { class: 'with-sections' }, nav, el('div', { class: 'sections-main' }, filters, list))]
          : [filters, list]
        : [el('div', { class: 'card empty' }, el('div', { class: 'big' }, '🧭'), el('p', {}, 'No challenges for this language yet.'),
            App.isAdmin() && el('a', { class: 'btn primary', href: `/admin.html#challenges?lang=${language.id}` }, 'Add a challenge'))])
    );
    drawFilters();
    drawList();

    // Opened with a section in the address (e.g. after a refresh): jump there.
    const fromHash = sections.find((s) => `#${s.anchor}` === location.hash);
    if (fromHash) document.getElementById(fromHash.anchor).scrollIntoView({ block: 'start' });
    updateActive();
  } catch (err) {
    App.showError(main, err);
  }
})();
