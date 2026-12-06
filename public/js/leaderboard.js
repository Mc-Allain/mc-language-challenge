(async () => {
  const { el } = App;
  const user = await App.init();
  const main = document.getElementById('main');

  let languages = [];
  try {
    languages = (await App.api('/api/languages')).languages;
  } catch (err) {
    App.showError(main, err);
    return;
  }

  // ?lang=<id> picks a language; no value means all languages.
  let langId = Number(App.param('lang')) || null;
  if (langId && !languages.some((l) => l.id === langId)) langId = null;

  const tabs = el('div', { class: 'filters' });
  const board = el('div');

  function drawTabs() {
    const tab = (id, label) =>
      el('button', {
        type: 'button',
        class: `filter${langId === id ? ' active' : ''}`,
        onclick: () => {
          langId = id;
          history.replaceState(null, '', id ? `?lang=${id}` : location.pathname);
          drawTabs();
          load();
        },
      }, label);
    tabs.replaceChildren(tab(null, '🌍 All languages'), ...languages.map((l) => tab(l.id, `${l.flag || '🌐'} ${l.name}`)));
    tabs.classList.toggle('hidden', languages.length < 2);
  }

  const medal = (rank) => ({ 1: '🥇', 2: '🥈', 3: '🥉' })[rank] || String(rank);
  const when = (iso) =>
    iso
      ? new Date(iso).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
      : '—';

  function row(p) {
    return el('tr', { class: p.isMe ? 'me' : null },
      el('td', { class: 'rank' }, medal(p.rank)),
      el('td', {}, el('strong', {}, p.name), p.isMe && el('span', { class: 'you' }, 'You')),
      el('td', { class: 'accomplished' },
        el('div', { class: 'acc-line' },
          el('strong', {}, `${p.percent}%`),
          el('span', { class: 'muted small' }, `${p.accomplished} of ${board.dataset.total} quizzes`)
        ),
        el('div', { class: 'bar' }, el('span', { style: `width:${Math.min(100, p.percent)}%` }))
      ),
      el('td', { class: 'num' }, p.avgAttempts.toFixed(1)),
      el('td', { class: 'num muted small' }, when(p.reachedAt))
    );
  }

  async function load() {
    board.replaceChildren(el('p', { class: 'muted' }, 'Loading…'));
    try {
      const data = await App.api(`/api/leaderboard${langId ? `?languageId=${langId}` : ''}`);
      board.dataset.total = data.totalQuizzes;
      if (!data.players.length) {
        board.replaceChildren(
          el('div', { class: 'card empty' }, el('div', { class: 'big' }, '🏁'), el('p', {}, 'No one is on the leaderboard yet. Finish a quiz to be the first!'))
        );
        return;
      }
      const meOutside = data.me && !data.players.some((p) => p.isMe);
      board.replaceChildren(
        el('div', { class: 'card table-card' },
          el('table', { class: 'table leaderboard' },
            el('thead', {}, el('tr', {},
              el('th', { class: 'rank' }, 'Rank'),
              el('th', {}, 'Player'),
              el('th', {}, 'Quizzes accomplished'),
              el('th', { class: 'num', title: 'Average attempts per quiz played' }, 'Avg. attempts'),
              el('th', { class: 'num', title: 'When the player reached this score' }, 'Reached')
            )),
            el('tbody', {},
              data.players.map(row),
              meOutside && el('tr', { class: 'gap' }, el('td', { colspan: '5' }, '…')),
              meOutside && row(data.me)
            )
          )
        ),
        el('p', { class: 'muted small' }, `${data.rankedPlayers} player${data.rankedPlayers === 1 ? '' : 's'} ranked.`)
      );
    } catch (err) {
      App.showError(board, err);
    }
  }

  // Native replaceChildren() would print a skipped item (false) as text, so drop it first.
  main.replaceChildren(...[
    el('div', { class: 'page-head' },
      el('div', {},
        el('h1', {}, '🏆 Leaderboard'),
        el('p', { class: 'muted', style: 'margin:0' },
          'Ranked by the share of quizzes completed with 100%. Study pages don\'t count. ',
          'If players are tied, fewer average attempts ranks higher; if still tied, whoever reached the score first. ',
          'Attempts stop counting once you score 100% on a quiz.')
      )
    ),
    !user && el('div', { class: 'banner' },
      el('span', {}, '👋 Only logged-in players are ranked. Guest progress stays in your browser, so log in or sign up to get on the board.'),
      el('a', { href: '/login.html?next=/leaderboard.html', class: 'btn small primary' }, 'Log in / Sign up')
    ),
    tabs,
    board,
  ].filter(Boolean));
  drawTabs();
  load();
})();
