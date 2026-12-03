(async () => {
  const { el } = App;
  const user = await App.init();
  const host = document.getElementById('languages');

  if (!user) {
    document.getElementById('guest-banner').replaceChildren(
      el('div', { class: 'banner' },
        el('span', {}, '👋 You are playing as a guest. Your progress is saved in this browser only. Log in or sign up to keep it in your account.'),
        el('a', { href: '/login.html', class: 'btn small primary' }, 'Log in / Sign up')
      )
    );
  }

  try {
    const [{ languages }, progress] = await Promise.all([App.api('/api/languages'), App.progress.all()]);

    if (!languages.length) {
      host.classList.remove('grid');
      host.replaceChildren(
        el('div', { class: 'card empty' },
          el('div', { class: 'big' }, '🗺️'),
          el('p', {}, 'No languages yet.'),
          App.isAdmin() ? el('a', { href: '/admin.html', class: 'btn primary' }, 'Add a language') : el('p', { class: 'small' }, 'Check back soon!')
        )
      );
      return;
    }

    host.replaceChildren(
      ...languages.map((l) => {
        const total = l.challengeIds.length;
        const done = l.challengeIds.filter((id) => progress[id]).length;
        return el('a', { href: `/language.html?id=${l.id}`, class: 'card lang-card' },
          el('div', { class: 'lang-flag' }, l.flag || '🌐'),
          el('div', { class: 'lang-name' }, l.name),
          el('div', { class: 'lang-desc' }, l.description),
          el('div', { class: 'small muted' }, total ? `${done} of ${total} challenge${total === 1 ? '' : 's'} done` : 'No challenges yet'),
          total > 0 && el('div', { class: 'bar' }, el('span', { style: `width:${(done / total) * 100}%` }))
        );
      })
    );
  } catch (err) {
    App.showError(host, err);
  }
})();
