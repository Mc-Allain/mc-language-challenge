(async () => {
  const { el } = App;
  const user = await App.init();
  const main = document.getElementById('main');

  if (!user) {
    location.replace('/login.html?next=/account.html');
    return;
  }

  const roleName = { master: 'Master Admin', admin: 'Admin', learner: 'Learner' }[user.role] || user.role;
  const field = (label, input, hint) => el('label', { class: 'field' }, el('span', {}, label), input, hint && el('small', {}, hint));

  const current = el('input', { type: 'password', required: true, autocomplete: 'current-password' });
  const next = el('input', { type: 'password', required: true, minlength: '6', autocomplete: 'new-password' });
  const confirmPw = el('input', { type: 'password', required: true, minlength: '6', autocomplete: 'new-password' });
  const error = el('p', { class: 'form-error hidden' });
  const button = el('button', { type: 'submit', class: 'btn primary' }, 'Change password');

  const form = el('form', { class: 'card' },
    el('h3', {}, 'Change password'),
    error,
    field('Current password', current),
    field('New password', next, 'At least 6 characters.'),
    field('Confirm new password', confirmPw),
    button
  );

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    error.classList.add('hidden');
    const fail = (msg) => {
      error.textContent = msg;
      error.classList.remove('hidden');
    };
    if (next.value !== confirmPw.value) return fail('The new passwords do not match.');
    button.disabled = true;
    try {
      await App.api('/api/auth/password', {
        method: 'POST',
        body: { currentPassword: current.value, newPassword: next.value },
      });
      form.reset();
      App.toast('Password changed.', 'success');
    } catch (err) {
      fail(err.message);
    } finally {
      button.disabled = false;
    }
  });

  main.replaceChildren(
    el('div', { class: 'auth-wrap' },
      el('h1', {}, 'My account'),
      el('div', { class: 'card', style: 'margin-bottom:16px' },
        el('div', { class: 'lang-name' }, user.displayName),
        el('div', { class: 'muted' }, user.email),
        el('div', { style: 'margin-top:8px' }, el('span', { class: `role role-${user.role}` }, roleName))
      ),
      form
    )
  );
  current.focus();
})();
