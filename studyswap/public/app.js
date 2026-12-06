'use strict';
// StudySwap UI. The server is the source of truth; every rule is re-checked there.
(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v);
    }
    n.append(...kids); // text nodes only: user data is never parsed as HTML
    return n;
  };

  const aliasInput = $('alias');
  const pending = new Set(); // keys of in-flight actions, blocks duplicate clicks
  let currentAlias = '';

  function say(msg, isError = false) {
    const s = $('status');
    s.className = 'status' + (isError ? ' error' : '');
    s.textContent = msg;
  }

  async function api(path, opts = {}) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    try {
      const res = await fetch(path, {
        ...opts,
        signal: ctl.signal,
        headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
      });
      let data = null;
      try { data = await res.json(); } catch { /* non-JSON body */ }
      if (!res.ok) {
        const err = new Error(data?.error?.message || `Server returned ${res.status}`);
        err.code = data?.error?.code;
        err.status = res.status;
        throw err;
      }
      return data;
    } catch (e) {
      if (e.name === 'AbortError') throw new Error('The server took too long to respond. Please try again.');
      if (e instanceof TypeError) throw new Error('Cannot reach the server. Is it still running? Please try again.');
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  const when = (s) => `Day ${s.projectDay} · ${s.time}`;

  function renderSessions(sessions) {
    const box = $('sessions');
    box.setAttribute('aria-busy', 'false');
    box.replaceChildren();
    if (!sessions.length) { box.append(el('p', { class: 'empty' }, 'No sessions are scheduled yet.')); return; }
    const ul = el('ul', { class: 'list' });
    for (const s of sessions) {
      const full = s.remaining === 0;
      const badge = el('span', { class: 'badge' + (full ? ' full' : s.remaining === 1 ? ' low' : '') },
        full ? 'Full' : `${s.remaining} of ${s.capacity} places left`);
      const btn = el('button', { type: 'button', 'data-session': s.id,
        'aria-label': full ? `${s.title} is full` : `Book ${s.title}` }, full ? 'Full' : 'Book');
      if (full) btn.disabled = true; // UI hint only: server enforces capacity
      btn.addEventListener('click', () => book(s, btn));
      ul.append(el('li', { class: 'item' },
        el('div', {}, el('h3', {}, s.title), el('div', { class: 'meta' }, when(s))),
        badge, btn));
    }
    box.append(ul);
  }

  function renderBookings(bookings, sessions) {
    const box = $('bookings');
    box.replaceChildren();
    if (!currentAlias) { box.append(el('p', { class: 'empty' }, 'Enter your alias above to see your bookings.')); return; }
    if (!bookings.length) { box.append(el('p', { class: 'empty' }, `No active bookings for "${currentAlias}" yet.`)); return; }
    const byId = Object.fromEntries(sessions.map((s) => [s.id, s]));
    const ul = el('ul', { class: 'list' });
    for (const b of bookings) {
      const s = byId[b.sessionId];
      const title = s ? s.title : b.sessionId;
      const btn = el('button', { type: 'button', class: 'danger', 'aria-label': `Cancel booking for ${title}` }, 'Cancel');
      btn.addEventListener('click', () => cancel(b, title, btn));
      ul.append(el('li', { class: 'item' },
        el('div', {}, el('h3', {}, title), el('div', { class: 'meta' }, `${s ? when(s) + ' · ' : ''}Ref ${b.id}`)),
        btn));
    }
    box.append(ul);
  }

  let sessionsCache = [];
  async function load({ keepStatus = false } = {}) {
    if (!keepStatus) say('');
    const box = $('sessions');
    if (!sessionsCache.length) {
      box.setAttribute('aria-busy', 'true');
      box.replaceChildren(el('p', { class: 'loading' }, 'Loading sessions…'));
    }
    try {
      const { sessions } = await api('/sessions');
      sessionsCache = sessions;
      renderSessions(sessions);
      if (currentAlias) {
        const { bookings } = await api('/bookings?alias=' + encodeURIComponent(currentAlias));
        renderBookings(bookings, sessions);
      } else renderBookings([], sessions);
    } catch (e) {
      box.setAttribute('aria-busy', 'false');
      box.replaceChildren(el('div', { class: 'error-box', role: 'alert' },
        el('div', {}, `Couldn't load sessions. ${e.message}`),
        el('button', { type: 'button', onclick: () => load() }, 'Try again')));
    }
  }

  async function act(key, btn, fn) {
    if (pending.has(key)) return; // duplicate click guard (server also protects against duplicates)
    pending.add(key);
    const label = btn.textContent;
    btn.disabled = true; btn.textContent = 'Working…';
    try { await fn(); } finally { pending.delete(key); btn.disabled = false; btn.textContent = label; }
  }

  function book(session, btn) {
    return act('book:' + session.id, btn, async () => {
      aliasInput.removeAttribute('aria-invalid');
      try {
        const alias = aliasInput.value;
        const r = await api('/bookings', { method: 'POST', body: JSON.stringify({ sessionId: session.id, alias }) });
        currentAlias = r.booking.alias;
        aliasInput.value = currentAlias;
        say(`Booked ${session.title} as ${currentAlias}. ${r.session.remaining} place${r.session.remaining === 1 ? '' : 's'} left. Ref ${r.booking.id}.`);
      } catch (e) {
        if (e.details?.field === 'alias' || e.status === 400) { aliasInput.setAttribute('aria-invalid', 'true'); aliasInput.focus(); }
        say(friendly(e), true);
      }
      await load({ keepStatus: true });
    });
  }

  function cancel(booking, title, btn) {
    return act('cancel:' + booking.id, btn, async () => {
      try {
        const r = await api(`/bookings/${encodeURIComponent(booking.id)}/cancel`, { method: 'POST' });
        say(r.alreadyCancelled ? `That booking for ${title} was already cancelled.` : `Cancelled ${title}. A place has been released.`);
      } catch (e) { say(friendly(e), true); }
      await load({ keepStatus: true });
    });
  }

  function friendly(e) {
    switch (e.code) {
      case 'session_full': return 'Sorry, that session just filled up. Pick another session.';
      case 'duplicate_booking': return 'You already have a booking for that session. Cancel it below to rebook.';
      case 'not_found': return 'That session or booking no longer exists. The list has been refreshed.';
      default: return e.message.charAt(0).toUpperCase() + e.message.slice(1) + (/[.!?]$/.test(e.message) ? '' : '.');
    }
  }

  $('alias-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    aliasInput.removeAttribute('aria-invalid');
    const v = aliasInput.value.trim();
    if (!v) { aliasInput.setAttribute('aria-invalid', 'true'); say('Please enter an alias first.', true); aliasInput.focus(); return; }
    currentAlias = v;
    await load();
    say(`Showing bookings for "${currentAlias}".`);
  });

  try { const saved = localStorage.getItem('studyswap.alias'); if (saved) aliasInput.value = saved; } catch { /* storage unavailable */ }
  aliasInput.addEventListener('change', () => { try { localStorage.setItem('studyswap.alias', aliasInput.value.trim()); } catch { /* ignore */ } });

  load();
})();
