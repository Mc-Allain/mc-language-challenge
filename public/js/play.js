(async () => {
  const { el } = App;
  const user = await App.init();
  const main = document.getElementById('main');

  try {
    const { challenge } = await App.api(`/api/challenges/${encodeURIComponent(App.param('id'))}`);
    const lang = challenge.language;
    const t = Formats.TYPES[challenge.type] || { icon: '❔', label: challenge.type, description: '' };
    document.title = `${challenge.title} · ${lang.name}`;

    const stage = el('div');
    main.replaceChildren(
      el('div', { class: 'play-head' },
        el('div', { class: 'breadcrumb' },
          el('a', { href: '/' }, 'Languages'), ' / ',
          el('a', { href: `/language.html?id=${lang.id}` }, `${lang.flag || ''} ${lang.name}`.trim()), ' / ',
          challenge.title
        ),
        el('h1', {}, `${t.icon} ${challenge.title}`),
        el('div', { class: 'challenge-meta' }, t.label, el('span', { class: `pill ${challenge.difficulty}` }, challenge.difficulty)),
        el('p', { class: 'instructions' }, challenge.instructions || t.description)
      ),
      stage
    );

    Player.mount(stage, challenge, {
      async onFinish(score, max) {
        try {
          await App.progress.record(challenge.id, score, max);
          if (!user) App.toast('Saved in this browser. Log in to keep your progress in your account.');
          else App.toast('Progress saved.', 'success');
        } catch (err) {
          App.toast(`Could not save progress: ${err.message}`, 'error');
        }
      },
      resultActions: () => [
        challenge.nextId && el('a', { class: 'btn primary', href: `/play.html?id=${challenge.nextId}` }, 'Next challenge →'),
        el('a', { class: 'btn', href: `/language.html?id=${lang.id}` }, `All ${lang.name} challenges`),
      ],
    });
  } catch (err) {
    App.showError(main, err);
  }
})();
