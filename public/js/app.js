/* Shared helpers for every page: API calls, the current user, guest progress, header, toasts. */
const App = (() => {
  'use strict';

  const state = { user: null };
  const GUEST_KEY = 'lc_guest_progress';

  async function api(path, { method = 'GET', body } = {}) {
    const opts = { method, credentials: 'same-origin', headers: {} };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(path, opts);
    let data = null;
    try {
      data = await res.json();
    } catch {
      /* no JSON body */
    }
    if (!res.ok) throw new Error((data && data.error) || `Request failed (${res.status}).`);
    return data;
  }

  // el('button', { class: 'btn', onclick: fn }, 'Text', childNode, [moreChildren])
  function el(tag, attrs, ...children) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'value') e.value = v;
      else if (k === 'dataset') Object.assign(e.dataset, v);
      else if (typeof v === 'boolean') e[k] = v;
      else e.setAttribute(k, v);
    }
    for (const c of children.flat(Infinity)) {
      if (c == null || c === false) continue;
      e.append(c instanceof Node ? c : String(c));
    }
    return e;
  }

  const param = (name) => new URLSearchParams(location.search).get(name);

  function toast(message, kind = 'info') {
    let host = document.getElementById('toasts');
    if (!host) {
      host = el('div', { id: 'toasts', 'aria-live': 'polite' });
      document.body.append(host);
    }
    const t = el('div', { class: `toast ${kind}` }, message);
    host.append(t);
    setTimeout(() => t.classList.add('hide'), 3200);
    setTimeout(() => t.remove(), 3700);
  }

  /* ---------- guest progress (localStorage) ---------- */

  const guest = {
    read() {
      try {
        const d = JSON.parse(localStorage.getItem(GUEST_KEY));
        return d && typeof d === 'object' ? d : {};
      } catch {
        return {};
      }
    },
    write(d) {
      localStorage.setItem(GUEST_KEY, JSON.stringify(d));
    },
    clear() {
      localStorage.removeItem(GUEST_KEY);
    },
    count() {
      return Object.keys(this.read()).length;
    },
  };

  const progress = {
    // { [challengeId]: { bestPercent, lastScore, lastMax, attempts, updatedAt } }
    async all() {
      if (state.user) return (await api('/api/progress')).progress;
      return guest.read();
    },
    async record(challengeId, score, max) {
      if (state.user) {
        await api('/api/progress', { method: 'POST', body: { challengeId, score, max } });
        return;
      }
      const d = guest.read();
      const prev = d[challengeId];
      const pct = Math.round((score * 100) / max);
      d[challengeId] = {
        bestPercent: Math.max(pct, prev ? prev.bestPercent : 0),
        lastScore: score,
        lastMax: max,
        // Attempts stop counting once the quiz has been done at 100% (same rule as the server).
        attempts: prev ? (prev.bestPercent >= 100 ? prev.attempts : prev.attempts + 1) : 1,
        updatedAt: new Date().toISOString(),
      };
      guest.write(d);
    },
  };

  // Move guest progress into the logged-in account, then clear it from this browser.
  async function importGuestProgress() {
    const d = guest.read();
    if (!state.user || !Object.keys(d).length) return 0;
    const r = await api('/api/progress/import', { method: 'POST', body: { progress: d } });
    guest.clear();
    return r.imported;
  }

  const isAdmin = () => !!state.user && (state.user.role === 'admin' || state.user.role === 'master');

  /* ---------- header ---------- */

  async function logout() {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    location.href = '/';
  }

  function renderHeader() {
    const header = document.getElementById('site-header');
    if (!header) return;
    const here = location.pathname + location.search;
    const right = state.user
      ? [
          isAdmin() && el('a', { href: '/admin.html', class: 'nav-link' }, 'Admin'),
          el('a', { class: 'who nav-link', href: '/account.html', title: 'My account' }, '👤 ', state.user.displayName,
            state.user.role !== 'learner' && el('span', { class: `role role-${state.user.role}` }, state.user.role === 'master' ? 'Master Admin' : 'Admin')),
          el('button', { class: 'btn small ghost', onclick: logout }, 'Log out'),
        ]
      : [
          el('span', { class: 'who muted' }, 'Playing as guest'),
          el('a', { href: `/login.html?next=${encodeURIComponent(here)}`, class: 'btn small primary' }, 'Log in / Sign up'),
        ];
    header.replaceChildren(
      el('div', { class: 'container header-inner' },
        el('a', { href: '/', class: 'brand' }, el('span', { class: 'brand-mark' }, '🌍'), 'Language Challenge'),
        el('nav', { class: 'nav' },
          el('a', { href: '/', class: 'nav-link' }, 'Languages'),
          el('a', { href: '/leaderboard.html', class: 'nav-link' }, 'Leaderboard'),
          right
        )
      )
    );
    // Other sticky bars sit just below the header, whose height changes when it wraps on phones.
    const setHeaderHeight = () => document.documentElement.style.setProperty('--header-h', `${header.offsetHeight}px`);
    setHeaderHeight();
    window.addEventListener('resize', setHeaderHeight);
  }

  async function init() {
    try {
      state.user = (await api('/api/auth/me')).user;
    } catch {
      state.user = null;
    }
    if (state.user && guest.count()) {
      try {
        const n = await importGuestProgress();
        if (n) toast(`Saved ${n} guest result${n === 1 ? '' : 's'} to your account.`, 'success');
      } catch (e) {
        console.warn('Could not import guest progress:', e);
      }
    }
    renderHeader();
    return state.user;
  }

  function showError(container, err) {
    container.replaceChildren(el('div', { class: 'card error-box' }, el('strong', {}, 'Something went wrong. '), err.message || String(err)));
  }

  return {
    api, el, param, toast, init, guest, progress, importGuestProgress, isAdmin, showError,
    get user() {
      return state.user;
    },
  };
})();
