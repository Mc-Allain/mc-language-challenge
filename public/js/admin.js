(async () => {
  const { el } = App;
  const user = await App.init();
  const main = document.getElementById('main');

  if (!App.isAdmin()) {
    main.replaceChildren(
      el('div', { class: 'card empty' },
        el('div', { class: 'big' }, '🔒'),
        el('h2', {}, 'Admins only'),
        el('p', {}, user ? 'Your account does not have admin access.' : 'Please log in with an admin account.'),
        !user && el('a', { class: 'btn primary', href: '/login.html?next=/admin.html' }, 'Log in')
      )
    );
    return;
  }

  const isMaster = user.role === 'master';
  const TABS = [['challenges', '🧩 Challenges']];
  if (isMaster) TABS.push(['admins', '🛡️ Admins']);
  const VIEWS = { challenges: challengesView, admins: adminsView };

  const nav = el('nav', { class: 'tabs' });
  const view = el('div');
  main.replaceChildren(el('h1', {}, 'Admin'), nav, view);

  const hashParams = () => new URLSearchParams(location.hash.split('?')[1] || '');

  async function route() {
    let tab = location.hash.slice(1).split('?')[0] || 'challenges';
    if (!TABS.some(([k]) => k === tab)) tab = 'challenges';
    nav.replaceChildren(...TABS.map(([k, label]) => el('a', { href: `#${k}`, class: `tab${k === tab ? ' active' : ''}` }, label)));
    view.replaceChildren(el('p', { class: 'muted' }, 'Loading…'));
    try {
      await VIEWS[tab](view);
    } catch (err) {
      App.showError(view, err);
    }
  }
  window.addEventListener('hashchange', route);
  route();

  // Small form helpers
  const field = (label, input, hint) => el('label', { class: 'field' }, el('span', {}, label), input, hint && el('small', {}, hint));
  const formError = () => el('p', { class: 'form-error hidden' });
  function showFormError(p, err) {
    p.textContent = err.message;
    p.classList.remove('hidden');
  }

  // Go to a hash, re-rendering even if we're already on it.
  function go(hash) {
    if (location.hash === hash) route();
    else location.hash = hash;
  }

  /* ================= Languages (managed from the Challenges tab) ================= */

  // Add (lang = null) or edit a language. canCancel: show a Cancel button that clears host.
  function languageForm(host, lang, { canCancel = true } = {}) {
    const name = el('input', { type: 'text', required: true, maxlength: '100', value: lang ? lang.name : '', placeholder: 'Spanish' });
    const code = el('input', { type: 'text', maxlength: '20', value: lang ? lang.code : '', placeholder: 'es' });
    const flag = el('input', { type: 'text', maxlength: '16', value: lang ? lang.flag : '', placeholder: '🇪🇸' });
    const description = el('textarea', { rows: '3', maxlength: '1000', value: lang ? lang.description : '', placeholder: 'Short description shown to learners' });
    const err = formError();
    const form = el('form', { class: 'card editor' },
      el('h3', {}, lang ? `Edit ${lang.name}` : 'Add a language'),
      err,
      field('Name', name),
      el('div', { class: 'row' },
        field('Code', code, 'Used for read-aloud, e.g. es, fr, ko, pt-BR'),
        field('Flag / emoji', flag)
      ),
      field('Description', description),
      el('div', { class: 'actions' },
        el('button', { type: 'submit', class: 'btn primary' }, lang ? 'Save changes' : 'Add language'),
        canCancel && el('button', { type: 'button', class: 'btn ghost', onclick: () => host.replaceChildren() }, 'Cancel')
      )
    );
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = { name: name.value, code: code.value, flag: flag.value, description: description.value };
      try {
        if (lang) {
          await App.api(`/api/admin/languages/${lang.id}`, { method: 'PUT', body });
          App.toast('Language updated.', 'success');
          go(`#challenges?lang=${lang.id}`);
        } else {
          const { language } = await App.api('/api/admin/languages', { method: 'POST', body });
          App.toast('Language added.', 'success');
          go(`#challenges?lang=${language.id}`);
        }
      } catch (ex) {
        showFormError(err, ex);
      }
    });
    host.replaceChildren(form);
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    name.focus({ preventScroll: true });
  }

  async function deleteLanguage(lang) {
    const n = lang.challengeIds.length;
    if (!confirm(`Delete ${lang.name}${n ? ` and its ${n} challenge${n === 1 ? '' : 's'}` : ''}? This cannot be undone.`)) return;
    try {
      await App.api(`/api/admin/languages/${lang.id}`, { method: 'DELETE' });
      App.toast('Language deleted.', 'success');
      go('#challenges');
    } catch (ex) {
      App.toast(ex.message, 'error');
    }
  }

  /* ================= Challenges ================= */

  async function challengesView(host) {
    const { languages } = await App.api('/api/languages');
    if (!languages.length) {
      const formHost = el('div');
      host.replaceChildren(
        el('div', { class: 'auth-wrap' },
          el('p', { class: 'muted' }, 'No languages yet. Add your first language, then add challenges to it.'),
          formHost
        )
      );
      languageForm(formHost, null, { canCancel: false });
      return;
    }
    let langId = Number(hashParams().get('lang'));
    if (!languages.some((l) => l.id === langId)) langId = languages[0].id;
    const { challenges } = await App.api(`/api/languages/${langId}`);

    const editorHost = el('div');
    const openEditor = (challenge) =>
      challengeEditor(editorHost, {
        languages,
        langId,
        challenge,
        nextPosition: challenges.length ? Math.max(...challenges.map((c) => c.position)) + 1 : 1,
      });

    async function edit(c) {
      try {
        const { challenge } = await App.api(`/api/challenges/${c.id}`);
        openEditor(challenge);
      } catch (ex) {
        App.toast(ex.message, 'error');
      }
    }

    async function remove(c) {
      const isDivider = c.type === 'divider';
      const question = isDivider
        ? `Delete the divider "${c.title}"? The challenges under it are kept.`
        : `Delete "${c.title}"? Learners' progress on it will also be removed.`;
      if (!confirm(question)) return;
      try {
        await App.api(`/api/admin/challenges/${c.id}`, { method: 'DELETE' });
        App.toast(isDivider ? 'Divider deleted.' : 'Challenge deleted.', 'success');
        route();
      } catch (ex) {
        App.toast(ex.message, 'error');
      }
    }

    const handle = (c) =>
      el('td', { class: 'drag-cell' },
        el('button', {
          type: 'button',
          class: 'drag-handle',
          title: 'Drag to reorder, or focus and use the arrow keys',
          'aria-label': `Move "${c.title}" (use the up and down arrow keys)`,
        }, '⠿')
      );

    let number = 0; // challenges are numbered 1, 2, 3…; dividers aren't
    const tbody = el('tbody', { class: 'reorderable' },
      challenges.map((c) => {
        if (c.type === 'divider') {
          return el('tr', { draggable: 'true', class: 'divider-row', dataset: { id: String(c.id) } },
            handle(c),
            el('td', { colspan: '4' }, el('span', { class: 'divider-label' }, '§ ', c.title)),
            el('td', { class: 'actions-cell' },
              el('button', { class: 'btn small', onclick: () => dividerForm(editorHost, langId, c) }, 'Rename'),
              el('button', { class: 'btn small danger', onclick: () => remove(c) }, 'Delete')
            )
          );
        }
        const t = Formats.TYPES[c.type] || { icon: '❔', label: c.type };
        return el('tr', { draggable: 'true', dataset: { id: String(c.id) } },
          handle(c),
          el('td', { class: 'muted pos-cell' }, String(++number)),
          el('td', {}, el('strong', {}, c.title)),
          el('td', {}, `${t.icon} ${t.label}`),
          el('td', {}, el('span', { class: `pill ${c.difficulty}` }, c.difficulty)),
          el('td', { class: 'actions-cell' },
            el('button', {
              class: 'btn small ghost',
              title: 'Add a divider above or below this challenge',
              onclick: () => dividerForm(editorHost, langId, null, { items: challenges, anchorId: c.id }),
            }, '+ Divider'),
            el('a', { class: 'btn small', href: `/play.html?id=${c.id}`, draggable: 'false' }, 'Play'),
            el('button', { class: 'btn small', onclick: () => edit(c) }, 'Edit'),
            el('button', { class: 'btn small danger', onclick: () => remove(c) }, 'Delete')
          )
        );
      })
    );
    if (challenges.length > 1) enableReorder(tbody, langId);

    const list = challenges.length
      ? el('div', {},
          challenges.length > 1 && el('p', { class: 'muted small reorder-hint' }, '⠿ Drag the rows to change the order learners see. Dividers (§) group the challenges below them.'),
          el('div', { class: 'card table-card' },
            el('table', { class: 'table' },
              el('thead', {}, el('tr', {}, el('th', {}), el('th', {}, '#'), el('th', {}, 'Title'), el('th', {}, 'Type'), el('th', {}, 'Difficulty'), el('th', {}))),
              tbody
            )
          )
        )
      : el('div', { class: 'card empty' }, el('div', { class: 'big' }, '🧩'), el('p', {}, 'No challenges for this language yet.'));

    const current = languages.find((l) => l.id === langId);
    const sidebar = el('nav', { class: 'lang-sidebar card', 'aria-label': 'Languages' },
      el('div', { class: 'sidebar-title' }, 'Languages'),
      languages.map((l) =>
        el('a', {
          href: `#challenges?lang=${l.id}`,
          class: `sidebar-item${l.id === langId ? ' active' : ''}`,
          'aria-current': l.id === langId ? 'page' : null,
        },
          el('span', { class: 'sidebar-flag' }, l.flag || '🌐'),
          el('span', { class: 'sidebar-name' }, l.name),
          el('span', { class: 'sidebar-count' }, String(l.challengeIds.length))
        )
      ),
      el('button', { type: 'button', class: 'btn small sidebar-add', onclick: () => languageForm(editorHost, null) }, '+ Add language')
    );

    host.replaceChildren(
      el('div', { class: 'with-sidebar' },
        sidebar,
        el('div', { class: 'sidebar-main' },
          el('div', { class: 'toolbar' },
            el('div', { class: 'toolbar-title' },
              el('h2', { style: 'margin:0' }, `${current.flag || '🌐'} ${current.name}`),
              el('button', { type: 'button', class: 'btn small', onclick: () => languageForm(editorHost, current) }, 'Edit language'),
              el('button', { type: 'button', class: 'btn small danger', onclick: () => deleteLanguage(current) }, 'Delete language')
            ),
            el('div', { class: 'toolbar-title' },
              el('button', { class: 'btn', onclick: () => dividerForm(editorHost, langId, null, { items: challenges }) }, '+ Add divider'),
              el('button', { class: 'btn primary', onclick: () => openEditor(null) }, '+ New challenge')
            )
          ),
          editorHost,
          list
        )
      )
    );
    if (hashParams().get('new') === '1') openEditor(null);
  }

  // Add (divider = null) or rename a divider: a section heading in the challenge list.
  // When adding: items = the language's rows in order, anchorId = the row it was opened from (if any).
  function dividerForm(host, langId, divider, { items = [], anchorId = null } = {}) {
    const title = el('input', { type: 'text', required: true, maxlength: '150', value: divider ? divider.title : '', placeholder: 'e.g. Hangeul letters' });
    const err = formError();

    // Where to put a new divider: above/below a row, or at the end.
    let n = 0;
    const rowLabel = (c) => (c.type === 'divider' ? `§ ${c.title}` : `${++n}. ${c.title}`);
    const where = el('select', { 'aria-label': 'Where' },
      el('option', { value: 'above' }, 'Above'),
      el('option', { value: 'below' }, 'Below'),
      el('option', { value: 'end' }, 'At the end of the list')
    );
    const rowSelect = el('select', { 'aria-label': 'Row' }, items.map((c) => el('option', { value: String(c.id) }, rowLabel(c))));
    if (anchorId) rowSelect.value = String(anchorId);
    // Opened from a row: default to "Above" that row. Opened from the toolbar: default to the end.
    where.value = anchorId && items.length ? 'above' : 'end';
    const syncWhere = () => (rowSelect.disabled = where.value === 'end');
    where.addEventListener('change', syncWhere);
    syncWhere();
    if (!items.length) where.disabled = true;

    const form = el('form', { class: 'card editor' },
      el('h3', {}, divider ? 'Rename divider' : 'Add a divider'),
      el('p', { class: 'muted small' }, divider
        ? 'Learners see this as the heading above the challenges that follow it.'
        : 'A divider is a heading that groups the challenges below it. You can still drag it afterwards.'),
      err,
      field('Divider title', title),
      !divider && el('div', { class: 'field' },
        el('span', {}, 'Place it'),
        el('div', { class: 'place-row' }, where, rowSelect)
      ),
      el('div', { class: 'actions' },
        el('button', { type: 'submit', class: 'btn primary' }, divider ? 'Save' : 'Add divider'),
        el('button', { type: 'button', class: 'btn ghost', onclick: () => host.replaceChildren() }, 'Cancel')
      )
    );
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        if (divider) {
          await App.api(`/api/admin/dividers/${divider.id}`, { method: 'PUT', body: { title: title.value } });
          App.toast('Divider renamed.', 'success');
        } else {
          const body = { title: title.value };
          if (where.value === 'above') body.beforeId = Number(rowSelect.value);
          if (where.value === 'below') body.afterId = Number(rowSelect.value);
          await App.api(`/api/admin/languages/${langId}/dividers`, { method: 'POST', body });
          App.toast('Divider added.', 'success');
        }
        route();
      } catch (ex) {
        showFormError(err, ex);
      }
    });
    host.replaceChildren(form);
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    title.focus({ preventScroll: true });
  }

  // Drag rows (or press ↑/↓ on a row's handle) to reorder; the new order is saved right away.
  function enableReorder(tbody, langId) {
    let dragging = null;
    let before = null;
    const order = () => [...tbody.children].map((r) => Number(r.dataset.id));
    const renumber = () => {
      let n = 0;
      for (const cell of tbody.querySelectorAll('.pos-cell')) cell.textContent = String(++n);
    };

    async function save(previous) {
      const ids = order();
      if (ids.join() === previous.join()) return;
      renumber();
      try {
        await App.api(`/api/admin/languages/${langId}/order`, { method: 'PUT', body: { ids } });
        App.toast('Order saved.', 'success');
      } catch (ex) {
        App.toast(ex.message, 'error');
        route(); // put the list back the way the server has it
      }
    }

    tbody.addEventListener('dragstart', (e) => {
      const row = e.target.closest && e.target.closest('tr');
      if (!row) return;
      dragging = row;
      before = order();
      row.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', row.dataset.id);
    });
    tbody.addEventListener('dragover', (e) => {
      if (!dragging) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const row = e.target.closest && e.target.closest('tr');
      if (!row || row === dragging || row.parentNode !== tbody) return;
      const box = row.getBoundingClientRect();
      const after = e.clientY > box.top + box.height / 2;
      tbody.insertBefore(dragging, after ? row.nextSibling : row);
    });
    tbody.addEventListener('drop', (e) => e.preventDefault());
    tbody.addEventListener('dragend', () => {
      if (!dragging) return;
      dragging.classList.remove('dragging');
      dragging = null;
      save(before);
    });

    tbody.addEventListener('keydown', (e) => {
      if (!e.target.classList.contains('drag-handle') || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
      e.preventDefault();
      const row = e.target.closest('tr');
      const previous = order();
      if (e.key === 'ArrowUp' && row.previousElementSibling) tbody.insertBefore(row, row.previousElementSibling);
      else if (e.key === 'ArrowDown' && row.nextElementSibling) tbody.insertBefore(row.nextElementSibling, row);
      else return;
      e.target.focus();
      save(previous);
    });
  }

  function challengeEditor(host, { languages, langId, challenge, nextPosition }) {
    const c = challenge || {};
    const typeKeys = Object.keys(Formats.TYPES);

    const language = el('select', {}, languages.map((l) => el('option', { value: String(l.id) }, `${l.flag || '🌐'} ${l.name}`)));
    language.value = String(c.languageId || langId);
    const title = el('input', { type: 'text', required: true, maxlength: '150', value: c.title || '', placeholder: 'e.g. Greetings' });
    const type = el('select', {}, typeKeys.map((k) => el('option', { value: k }, `${Formats.TYPES[k].icon} ${Formats.TYPES[k].label}`)));
    type.value = c.type || typeKeys[0];
    const difficulty = el('select', {}, ['easy', 'medium', 'hard'].map((d) => el('option', { value: d }, d[0].toUpperCase() + d.slice(1))));
    difficulty.value = c.difficulty || 'easy';
    const position = el('input', { type: 'number', step: '1', value: String(c.position != null ? c.position : nextPosition) });
    const instructions = el('textarea', { rows: '2', maxlength: '1000', value: c.instructions || '', placeholder: 'Optional. Leave empty to use the default for this type.' });
    const source = el('textarea', { class: 'code', required: true, spellcheck: 'false', value: c.source || '' });
    const status = el('div', { class: 'parse-status' });
    const help = el('div', { class: 'format-help' });
    const preview = el('div', { class: 'preview hidden' });
    const err = formError();

    function validate() {
      if (!source.value.trim()) {
        status.className = 'parse-status';
        status.textContent = '';
        return null;
      }
      try {
        const content = Formats.parse(type.value, source.value);
        status.className = 'parse-status ok';
        status.textContent = `✓ Looks good: ${Formats.describe(type.value, content)}`;
        return content;
      } catch (e) {
        status.className = 'parse-status bad';
        status.textContent = `⚠ ${e.message}`;
        return null;
      }
    }

    function drawHelp() {
      const t = Formats.TYPES[type.value];
      help.replaceChildren(
        el('strong', {}, `${t.icon} ${t.label}`),
        el('p', {}, t.help),
        el('div', { class: 'muted small' }, 'Example:'),
        el('pre', {}, t.example),
        el('button', {
          type: 'button',
          class: 'btn small',
          onclick: () => {
            if (source.value.trim() && !confirm('Replace what you wrote with the example?')) return;
            source.value = t.example;
            if (!title.value.trim()) title.value = t.sampleTitle;
            validate();
          },
        }, 'Use this example')
      );
    }

    function showPreview() {
      const content = validate();
      if (!content) {
        App.toast('Fix the content first.', 'error');
        return;
      }
      const lang = languages.find((l) => String(l.id) === language.value) || {};
      const stage = el('div');
      preview.replaceChildren(el('div', { class: 'preview-label' }, 'Preview (results are not saved)'), stage);
      preview.classList.remove('hidden');
      Player.mount(stage, { id: 0, type: type.value, title: title.value, content, language: lang });
      preview.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    type.addEventListener('change', () => {
      drawHelp();
      validate();
      preview.classList.add('hidden');
    });
    source.addEventListener('input', validate);

    const form = el('form', { class: 'card editor' },
      el('h3', {}, challenge ? `Edit "${c.title}"` : 'New challenge'),
      err,
      el('div', { class: 'editor-grid' },
        el('div', {},
          el('div', { class: 'row' }, field('Language', language), field('Type', type)),
          field('Title', title),
          el('div', { class: 'row' }, field('Difficulty', difficulty), field('Order', position, 'Lower numbers come first')),
          field('Instructions', instructions),
          field('Content', source),
          status
        ),
        help
      ),
      el('div', { class: 'actions' },
        el('button', { type: 'submit', class: 'btn primary' }, challenge ? 'Save changes' : 'Create challenge'),
        el('button', { type: 'button', class: 'btn', onclick: showPreview }, '▶ Preview'),
        el('button', { type: 'button', class: 'btn ghost', onclick: () => host.replaceChildren() }, 'Cancel')
      ),
      preview
    );

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = {
        languageId: Number(language.value),
        title: title.value,
        type: type.value,
        difficulty: difficulty.value,
        position: Number(position.value) || 0,
        instructions: instructions.value,
        source: source.value,
      };
      try {
        if (challenge) await App.api(`/api/admin/challenges/${challenge.id}`, { method: 'PUT', body });
        else await App.api('/api/admin/challenges', { method: 'POST', body });
        App.toast(challenge ? 'Challenge saved.' : 'Challenge created.', 'success');
        const target = `#challenges?lang=${body.languageId}`;
        if (location.hash === target) route();
        else location.hash = target;
      } catch (ex) {
        showFormError(err, ex);
        err.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });

    host.replaceChildren(form);
    drawHelp();
    validate();
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    title.focus({ preventScroll: true });
  }

  /* ================= Admins (Master Admin only) ================= */

  async function adminsView(host) {
    const { admins } = await App.api('/api/admin/admins');

    const email = el('input', { type: 'email', required: true, placeholder: 'name@example.com' });
    const displayName = el('input', { type: 'text', maxlength: '60', placeholder: 'Their name' });
    const password = el('input', { type: 'password', minlength: '6', autocomplete: 'new-password' });
    const err = formError();
    const form = el('form', { class: 'card' },
      el('h3', {}, 'Add an admin'),
      el('p', { class: 'muted small' }, 'If the email already has an account, it is promoted to admin and keeps its password. Otherwise a new admin account is created with the name and password below.'),
      err,
      field('Email', email),
      field('Name', displayName, 'Only needed for a new account'),
      field('Password', password, 'Only needed for a new account (at least 6 characters)'),
      el('button', { type: 'submit', class: 'btn primary' }, 'Add admin')
    );
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const r = await App.api('/api/admin/admins', {
          method: 'POST',
          body: { email: email.value, displayName: displayName.value, password: password.value },
        });
        App.toast(r.promoted ? 'Existing account promoted to admin.' : 'Admin account created.', 'success');
        route();
      } catch (ex) {
        showFormError(err, ex);
      }
    });

    async function remove(a) {
      if (!confirm(`Remove admin rights from ${a.displayName}? Their account stays as a learner.`)) return;
      try {
        await App.api(`/api/admin/admins/${a.id}`, { method: 'DELETE' });
        App.toast('Admin removed.', 'success');
        route();
      } catch (ex) {
        App.toast(ex.message, 'error');
      }
    }

    const list = el('div', { class: 'card table-card' },
      el('table', { class: 'table' },
        el('thead', {}, el('tr', {}, el('th', {}, 'Name'), el('th', {}, 'Email'), el('th', {}, 'Role'), el('th', {}))),
        el('tbody', {},
          admins.map((a) =>
            el('tr', {},
              el('td', {}, el('strong', {}, a.displayName), a.id === user.id && el('span', { class: 'muted small' }, ' (you)')),
              el('td', {}, a.email),
              el('td', {}, el('span', { class: `role role-${a.role}` }, a.role === 'master' ? 'Master Admin' : 'Admin')),
              el('td', { class: 'actions-cell' },
                a.role === 'admin' && el('button', { class: 'btn small danger', onclick: () => remove(a) }, 'Remove')
              )
            )
          )
        )
      )
    );

    host.replaceChildren(el('div', { class: 'admin-grid' }, form, list));
  }
})();
