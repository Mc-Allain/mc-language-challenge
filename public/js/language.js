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

    // A divider heading, with how many of the challenges up to the next divider are done.
    function dividerHeading(index) {
      let total = 0;
      let finished = 0;
      for (let i = index + 1; i < items.length && !isDivider(items[i]); i++) {
        total++;
        if (progress[items[i].id]) finished++;
      }
      return el('div', { class: 'list-divider' },
        el('h2', {}, items[index].title),
        total > 0 && el('span', { class: 'muted small' }, `${finished} of ${total} done`)
      );
    }

    function drawList() {
      // Sections only make sense in the full list; a type filter shows a flat list.
      const nodes = filter === 'all'
        ? items.map((c, i) => (isDivider(c) ? dividerHeading(i) : challengeCard(c)))
        : challenges.filter((c) => c.type === filter).map(challengeCard);
      list.replaceChildren(...nodes);
    }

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
        ? [filters, list]
        : [el('div', { class: 'card empty' }, el('div', { class: 'big' }, '🧭'), el('p', {}, 'No challenges for this language yet.'),
            App.isAdmin() && el('a', { class: 'btn primary', href: `/admin.html#challenges?lang=${language.id}` }, 'Add a challenge'))])
    );
    drawFilters();
    drawList();
  } catch (err) {
    App.showError(main, err);
  }
})();
