(async () => {
  // Only allow redirects to pages on this site.
  const rawNext = App.param('next') || '/';
  const next = rawNext.startsWith('/') && !rawNext.startsWith('//') && !rawNext.startsWith('/login') ? rawNext : '/';

  const user = await App.init();
  if (user) {
    location.replace(next);
    return;
  }

  const forms = { login: document.getElementById('login-form'), register: document.getElementById('register-form') };
  const tabs = document.querySelectorAll('.tab');

  function show(name) {
    tabs.forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
    Object.entries(forms).forEach(([k, f]) => f.classList.toggle('hidden', k !== name));
    forms[name].querySelector('input').focus();
  }
  tabs.forEach((t) => t.addEventListener('click', () => show(t.dataset.tab)));
  if (location.hash === '#register') show('register');

  const saved = App.guest.count();
  if (saved) {
    const note = document.getElementById('guest-note');
    note.textContent = `Your ${saved} guest result${saved === 1 ? '' : 's'} from this browser will be saved to your account.`;
    note.classList.remove('hidden');
  }

  for (const [kind, form] of Object.entries(forms)) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errorEl = form.querySelector('.form-error');
      const button = form.querySelector('button[type=submit]');
      errorEl.classList.add('hidden');
      button.disabled = true;
      try {
        const body = Object.fromEntries(new FormData(form));
        await App.api(`/api/auth/${kind}`, { method: 'POST', body });
        // App.init() on the next page moves guest progress into the account.
        location.href = next;
      } catch (err) {
        errorEl.textContent = err.message;
        errorEl.classList.remove('hidden');
        button.disabled = false;
      }
    });
  }
})();
