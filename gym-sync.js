import { effectiveSessions } from './logic.js';

const KEY = 'trained.gymSync.v1';

// Allowlist every value leaving the phone. Never send session objects or IDs.
export function gymHistory({ categories, sessions }) {
  const indexes = new Map(categories.map((c, i) => [c.id, i]));
  return {
    categories: categories.map(c => c.name),
    days: effectiveSessions(sessions)
      .map(s => [s.date, indexes.get(s.categoryId) ?? -1])
      .sort((a, b) => b[0].localeCompare(a[0]))
  };
}

export function parseCode(code) {
  const match = /^(https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,256}\/exec)\|([a-f0-9]{64})$/.exec(code.trim());
  return match && { url: match[1], key: match[2] };
}

export function initGymSync(getSavedState) {
  const el = id => document.getElementById(id);
  const input = el('gymCode');
  const status = el('gymStatus');
  let link = null;
  let timer, active, failures = 0;
  let storageError = false;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved && parseCode(saved.url + '|' + saved.key) && Number.isSafeInteger(saved.revision)) link = saved;
  } catch { storageError = true; }

  function render(message) {
    const available = !!getSavedState();
    el('gymPairing').hidden = !!link;
    el('gymConnected').hidden = !link;
    el('gymPair').disabled = !available;
    el('gymPush').disabled = !available || !!active;
    const last = link?.synced ? 'Last synced ' + new Date(link.synced).toLocaleString('en-AU', {
      day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit'
    }) : '';
    let text = message || last;
    if (link?.blocked === 'invalid') text = 'The Sheet rejected this history. Check your categories and dates.';
    else if (link?.blocked) text = 'Sync paused. Disconnect and pair again with a fresh code.';
    else if (active) text = 'Syncing gym history…';
    else if (link?.pending) text = (navigator.onLine ? 'Waiting to retry.' : 'Offline. Sync queued.') + (last ? ' ' + last : '');
    if (storageError) text = 'Couldn’t save sync settings. Check phone storage and try again.';
    if (!available) text = 'Save or restore your data in Trained before syncing.';
    status.textContent = text;
    el('gymIndicator').textContent = !link ? 'Off' : !available || storageError || link.blocked ? 'Paused'
      : active ? 'Syncing' : link.pending ? 'Pending' : 'On';
  }

  function persist(next) {
    try {
      if (next) localStorage.setItem(KEY, JSON.stringify(next));
      else localStorage.removeItem(KEY);
      link = next;
      storageError = false;
    } catch { storageError = true; }
    render();
    return !storageError;
  }

  // Persist a revision before sending. A suspended app may lose the response,
  // so repeating the exact same revision must be safe.
  function queue(force = false) {
    if (!link) return;
    const state = getSavedState();
    if (!state) return render();
    const snapshot = JSON.stringify(gymHistory(state));
    if (!force && snapshot === link.snapshot) return;
    const revision = Math.max(Date.now(), link.revision + 1);
    if (!persist({ ...link, revision, snapshot, pending: true, blocked: null })) return;
    failures = 0;
    schedule(force ? 0 : 350);
  }

  function schedule(delay) {
    clearTimeout(timer);
    if (active || storageError || !link?.pending || link.blocked || !navigator.onLine) return render();
    timer = setTimeout(push, delay);
  }

  async function push() {
    if (active || storageError || !link?.pending || !getSavedState() || !navigator.onLine) return render();
    const { url, key, revision, snapshot } = link;
    const request = new AbortController();
    active = request;
    render();
    const timeout = setTimeout(() => request.abort(), 30000);
    try {
      const response = await fetch(url, {
        method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify({ key, revision, ...JSON.parse(snapshot) }),
        signal: request.signal
      });
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (active !== request || link.revision !== revision) return;
      if (result.ok === true && result.revision === revision) {
        persist({ ...link, pending: false, synced: Date.now() });
        failures = 0;
      } else if (['denied', 'invalid', 'stale'].includes(result.error)) {
        persist({ ...link, blocked: result.error });
      } else throw new Error();
    } catch { if (active === request) failures++; }
    finally {
      clearTimeout(timeout);
      if (active === request) {
        active = null;
        render();
        if (!storageError) schedule(link.revision !== revision ? 0 : Math.min(300000, 5000 * 2 ** Math.min(failures, 6)));
      }
    }
  }

  function resume() {
    if (!link) return;
    // Refresh the timestamp once a day even during a stretch of rest days.
    queue(!link.pending && Date.now() - link.synced >= 86400000);
    schedule(0);
  }

  el('gymPair').onclick = () => {
    const code = parseCode(input.value);
    if (!code) return render('Paste the full code from Trained → Pair phone in your Google Sheet.');
    if (!getSavedState()) return render();
    input.value = '';
    link = { ...code, revision: 0 };
    queue(true);
    if (storageError) { link = null; render(); }
  };
  el('gymPush').onclick = () => queue(true);
  el('gymDisconnect').onclick = () => {
    if (!persist(null)) return;
    clearTimeout(timer);
    active?.abort();
    active = null;
    render('Disconnected. Your Sheet keeps its existing history.');
  };
  window.addEventListener('online', resume);
  window.addEventListener('offline', () => render());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') resume();
  });
  render();
  resume();
  return { changed() { if (link) queue(); render(); } };
}
