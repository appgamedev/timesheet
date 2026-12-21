// CircuitTrack application shell: boot, routing, navigation, theme, shortcuts.
import { Store, browserPersistence, migrate } from './core/store.js';
import { Sync, supabaseBackend, namespaced, mergeLocalIntoAccount } from './core/sync.js';
import { makeClient, showAuth, hideAuth } from './auth.js';
import { html, icon, setHTML, toast, confirmDialog } from './ui/dom.js';
import { destroyCharts } from './ui/charts.js';
import { isRunning, elapsedMs } from './core/timer.js';
import { fmtDuration } from './core/hours.js';
import { circuitLabel } from './core/model.js';

import dashboard from './views/dashboard.js';
import logTime from './views/log.js';
import timer from './views/timer.js';
import timesheet from './views/timesheet.js';
import calendar from './views/calendar.js';
import circuits from './views/circuits.js';
import productivity from './views/productivity.js';
import reports from './views/reports.js';
import importer from './views/import.js';
import settings from './views/settings.js';

const ROUTES = [
  { path: 'dashboard', title: 'Dashboard', icon: 'home', view: dashboard, section: 'Overview', key: 'd' },
  { path: 'log', title: 'Log Time', icon: 'plus', view: logTime, key: 'n' },
  { path: 'timer', title: 'Timer', icon: 'clock', view: timer, key: 't' },
  { path: 'timesheet', title: 'Weekly Timesheet', navTitle: 'Timesheet', icon: 'table', view: timesheet, key: 'w' },
  { path: 'calendar', title: 'Calendar', icon: 'calendar', view: calendar, key: 'c' },
  { path: 'circuits', title: 'Circuits', icon: 'circuit', view: circuits, section: 'Work', key: 'r' },
  { path: 'productivity', title: 'Productivity', icon: 'image', view: productivity, key: 'p' },
  { path: 'reports', title: 'Reports', icon: 'report', view: reports },
  { path: 'import', title: 'Import Excel', icon: 'upload', view: importer, section: 'Data' },
  { path: 'settings', title: 'Settings & Backup', navTitle: 'Settings', icon: 'gear', view: settings },
];

// Bottom tab bar on phones: the four most-used pages plus "More" (opens the full menu).
const TABS = ['dashboard', 'log', 'timer', 'timesheet'];
ROUTES.find(r => r.path === 'dashboard').tab = 'Home';
ROUTES.find(r => r.path === 'log').tab = 'Log';

const ctx = { store: null, params: {}, nav, refresh: () => route(), signOut: o => signOut(o), mergeLegacyNow: r => mergeLegacyNow(r) };
let current = null;
let cleanup = null;

function nav(path, params = {}) {
  const q = new URLSearchParams(params).toString();
  const target = `#/${path}${q ? '?' + q : ''}`;
  if (location.hash === target) route(); else location.hash = target;
}

function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, q] = h.split('?');
  return { path: path || 'dashboard', params: Object.fromEntries(new URLSearchParams(q || '')) };
}

function route(opts = {}) {
  const { path, params } = parseHash();
  const r = ROUTES.find(x => x.path === path) || ROUTES[0];
  if (cleanup) { try { cleanup(); } catch { /* ignore */ } cleanup = null; }
  destroyCharts();
  current = r;
  ctx.params = params;
  document.getElementById('page-title').textContent = r.title;
  document.title = `${r.title} · CircuitTrack`;
  document.querySelectorAll('.tab').forEach(a => {
    const on = a.dataset.path === r.path || (a.dataset.path === 'more' && !TABS.includes(r.path));
    a.classList.toggle('active', on);
    if (on && a.dataset.path !== 'more') a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  document.querySelectorAll('.nav-link').forEach(a => {
    const on = a.dataset.path === r.path;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  const main = document.getElementById('main');
  const el = document.createElement('div');
  el.className = 'view';
  main.replaceChildren(el);
  try {
    cleanup = r.view(el, ctx) || null;
  } catch (err) {
    console.error(err);
    setHTML(el, html`<div class="banner bad">${icon('warn')}<div><b>Something went wrong showing this page.</b><br><span class="mono">${err.message}</span><br>Your saved data is not affected.</div></div>`);
  }
  closeSidebar();
  if (!params.keepScroll && !opts.keepScroll) window.scrollTo(0, 0);
}

function buildNav() {
  const navEl = document.getElementById('nav');
  setHTML(navEl, html`${ROUTES.map(r => html`${r.section ? html`<div class="nav-section">${r.section}</div>` : ''}<a class="nav-link" href="#/${r.path}" data-path="${r.path}">${icon(r.icon)}<span>${r.navTitle || r.title}</span>${r.key ? html`<span class="kbd" title="Keyboard shortcut">${r.key.toUpperCase()}</span>` : ''}</a>`)}`);
  setHTML(document.getElementById('tabbar'), html`${TABS.map(p => { const r = ROUTES.find(x => x.path === p); return html`<a class="tab" href="#/${p}" data-path="${p}">${icon(r.icon)}<span>${r.tab || r.navTitle || r.title}</span></a>`; })}<button class="tab" data-path="more" id="more-btn" aria-controls="sidebar" aria-expanded="false">${icon('menu')}<span>More</span></button>`);
  document.getElementById('more-btn').addEventListener('click', () => document.getElementById('menu-btn').click());
  document.getElementById('menu-btn').innerHTML = String(icon('menu'));
  document.getElementById('quick-log').innerHTML = String(html`${icon('plus')}<span class="label">Log time</span>`);
  document.getElementById('menu-btn').addEventListener('click', () => {
    const sb = document.getElementById('sidebar');
    const open = !sb.classList.contains('open');
    sb.classList.toggle('open', open);
    document.getElementById('scrim').hidden = !open;
    document.getElementById('menu-btn').setAttribute('aria-expanded', String(open));
  });
  document.getElementById('scrim').addEventListener('click', closeSidebar);
}

function closeSidebar() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('scrim').hidden = true;
  document.getElementById('menu-btn').setAttribute('aria-expanded', 'false');
}

// ---- theme -----------------------------------------------------------------
function applyTheme() {
  const pref = ctx.store.state.settings.theme;
  const dark = pref === 'dark' || (pref === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const btn = document.getElementById('theme-btn');
  btn.innerHTML = String(icon(dark ? 'sun' : 'moon'));
  btn.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
  document.querySelector('meta[name=theme-color]').content = dark ? '#161718' : '#0f6cbd';
}

// ---- header widgets --------------------------------------------------------
function updateSaveStatus() {
  const el = document.getElementById('save-status');
  const local = ctx.store?.status;
  const sync = ctx.sync?.status;
  const pending = ctx.sync ? ctx.sync.pending() : 0;
  let cls = ''; let body;
  if (local === 'error') { cls = 'error'; body = html`${icon('warn')}<span class="label">Not saved – export a backup</span>`; }
  else if (local === 'saving' || sync === 'syncing') body = html`${icon('cloud')}<span class="label">Syncing…</span>`;
  else if (sync === 'offline') { cls = 'warn'; body = html`${icon('cloud')}<span class="label">Offline – saved here${pending ? `, ${pending} to sync` : ''}</span>`; }
  else if (sync === 'error') { cls = 'error'; body = html`${icon('warn')}<span class="label">Sync problem – tap to retry</span>`; }
  else if (sync === 'synced' && !pending) body = html`${icon('check')}<span class="label">Synced</span>`;
  else if (pending) body = html`${icon('cloud')}<span class="label">${pending} to sync</span>`;
  else body = '';
  el.className = `save-status ${cls}`;
  el.innerHTML = String(body);
  el.title = sync === 'error' && ctx.sync.lastError ? `Sync error: ${ctx.sync.lastError.message || ctx.sync.lastError}` : ctx.sync?.lastSyncedAt ? `Last synced ${ctx.sync.lastSyncedAt.toLocaleTimeString()}. Tap to sync now.` : 'Tap to sync now';
}

function updateTimerPill() {
  const t = ctx.store.state.timer;
  const pill = document.getElementById('timer-pill');
  if (!t) { pill.hidden = true; return; }
  const c = ctx.store.state.circuits.find(x => x.id === t.circuitId);
  pill.hidden = false;
  pill.classList.toggle('paused', !isRunning(t));
  pill.innerHTML = String(html`<span class="dot"></span>${fmtDuration(elapsedMs(t))}<span class="small" style="font-weight:500">${c ? c.name : ''}</span>`);
  pill.title = `${isRunning(t) ? 'Timer running' : 'Timer paused'}: ${circuitLabel(c)}`;
}

// ---- shortcuts ---------------------------------------------------------------
function onKey(e) {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = (e.target.tagName || '').toLowerCase();
  if (['input', 'textarea', 'select'].includes(tag) || e.target.isContentEditable) return;
  if (document.body.classList.contains('modal-open')) return;
  if (e.key === '/') {
    const s = document.querySelector('main input[type=search]');
    if (s) { e.preventDefault(); s.focus(); }
    return;
  }
  if (e.key === '?') { showShortcuts(); return; }
  const r = ROUTES.find(x => x.key === e.key.toLowerCase());
  if (r) { e.preventDefault(); nav(r.path); }
}

function showShortcuts() {
  import('./ui/dom.js').then(({ modal }) => modal({
    title: 'Keyboard shortcuts',
    content: html`<dl class="dl">${ROUTES.filter(r => r.key).map(r => html`<dt><span class="kbd">${r.key.toUpperCase()}</span></dt><dd>${r.title}</dd>`)}
      <dt><span class="kbd">/</span></dt><dd>Search the current table</dd>
      <dt><span class="kbd">Enter</span></dt><dd>Save the entry form</dd>
      <dt><span class="kbd">Esc</span></dt><dd>Close a dialog</dd>
      <dt><span class="kbd">?</span></dt><dd>This list</dd></dl>`,
  }));
}

// ---- boot --------------------------------------------------------------------
const LAST_USER = 'circuittrack-last-user';
let shellReady = false;

async function boot() {
  buildNav();
  const base = await browserPersistence();
  ctx.base = base;
  const client = makeClient();
  ctx.client = client;
  if (navigator.storage && navigator.storage.persist) navigator.storage.persisted().then(p => p || navigator.storage.persist()).catch(() => {});
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(err => console.warn('Service worker not registered', err));
  }
  if (!client) {
    document.getElementById('auth-root').hidden = false;
    document.getElementById('auth-root').innerHTML = '<div class="auth-wrap"><div class="auth-card"><h1>Can\'t load sign-in</h1><p>Check your internet connection and reload the page.</p></div></div>';
    return;
  }

  let recovering = false;
  client.auth.onAuthStateChange((event) => {
    if (event === 'PASSWORD_RECOVERY') {
      recovering = true;
      showAuth(client, 'reset', { onSignedIn: () => { toast('Password changed.'); location.replace(location.pathname + '#/dashboard'); location.reload(); } });
    }
  });

  let session = null;
  try { session = (await client.auth.getSession()).data.session; } catch (err) { console.warn(err); }
  // Remove ?code=… left by email links.
  if (location.search) history.replaceState(null, '', location.pathname + location.hash);
  if (recovering) return; // the "set a new password" screen is showing

  if (session?.user) return startApp(session.user, { online: true });
  // Offline with a remembered account: open this device's copy; sync resumes later.
  const last = readLastUser();
  if (last && navigator.onLine === false) return startApp(last, { online: false });
  showAuth(client, 'signin', { email: last?.email || '', onSignedIn: s => startApp(s.user, { online: true, justSignedIn: true }) });
}

function readLastUser() { try { return JSON.parse(localStorage.getItem(LAST_USER) || 'null'); } catch { return null; } }

async function startApp(user, { justSignedIn = false } = {}) {
  hideAuth();
  try { localStorage.setItem(LAST_USER, JSON.stringify({ id: user.id, email: user.email })); } catch { /* ignore */ }
  ctx.user = { id: user.id, email: user.email };
  const p = namespaced(ctx.base, `u:${user.id}:`);
  const store = new Store(p);
  ctx.store = store;
  try { await store.load(); } catch (err) {
    console.error(err);
    toast('Could not read data saved on this device. Nothing has been changed. Try reloading.', { type: 'error', timeout: 15000 });
  }
  const meta = await p.get('sync-meta');
  const sync = new Sync(store, supabaseBackend(ctx.client, user.id), meta, m => p.set('sync-meta', m));
  ctx.sync = sync;
  sync.onStatus(updateSaveStatus);

  document.getElementById('storage-note').innerHTML = String(html`${icon('cloud')} Signed in as <b>${user.email}</b>. Changes sync to your account. <a href="#/settings">Account</a>`);

  if (!shellReady) setupShell();
  store.subscribe(reason => {
    if (reason === 'status') return updateSaveStatus();
    updateTimerPill();
    if (reason === 'settings') { applyTheme(); if (current?.path === 'settings' || current?.path === 'dashboard') route(); }
    if (reason === 'sync') { redrawAfterSync(); return; }
    if (reason !== 'load') scheduleSync();
  });
  applyTheme();
  updateTimerPill();
  route();

  // First sync (downloads the account's data on a new device), then offer to
  // add anything saved on this device before sign-in existed.
  await sync.sync();
  if (sync.status === 'synced') { applyTheme(); route(); }
  await offerLegacyMerge();
}

// Changes arrived from another device: redraw the current page in place (same
// scroll position). If a dialog is open or you're typing, wait until you're done.
let redrawPending = false;
function redrawAfterSync() {
  redrawPending = true;
  if (document.body.classList.contains('modal-open') || document.activeElement?.matches?.('input, textarea, select')) return;
  redrawPending = false;
  const y = window.scrollY;
  route({ keepScroll: true });
  window.scrollTo(0, y);
}
document.addEventListener('focusout', () => setTimeout(() => { if (redrawPending) redrawAfterSync(); }, 300));

let syncTimer = null;
function scheduleSync(delay = 1500) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => ctx.sync?.sync(), delay);
}

function setupShell() {
  shellReady = true;
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  document.getElementById('theme-btn').addEventListener('click', () => {
    const dark = document.documentElement.dataset.theme === 'dark';
    ctx.store.updateSettings({ theme: dark ? 'light' : 'dark' });
  });
  document.getElementById('save-status').addEventListener('click', () => ctx.sync?.sync());
  setInterval(updateTimerPill, 1000);
  // Keep devices current: sync when the app comes back to the foreground, when
  // the connection returns, and every minute while open.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { if (ctx.store?.saveTimer) ctx.store.flush(); if (ctx.sync?.pending()) ctx.sync.sync(); }
    else ctx.sync?.sync();
  });
  window.addEventListener('online', () => ctx.sync?.sync());
  setInterval(() => { if (document.visibilityState === 'visible') ctx.sync?.sync(); }, 60000);
  const flush = () => { if (ctx.store?.saveTimer) ctx.store.flush(); };
  window.addEventListener('pagehide', flush);
  window.addEventListener('beforeunload', e => { if (ctx.store?.saveTimer) { flush(); e.preventDefault(); } });
  window.addEventListener('hashchange', route);
  document.addEventListener('keydown', onKey);
  if (!window.Chart) console.warn('Chart.js not loaded – charts disabled');
  window.CircuitTrack = ctx; // handy for debugging in the console
}

/** Data saved on this device before sign-in was added. Offer to move it into the account once. */
async function offerLegacyMerge() {
  const flagKey = `legacy-merged:${ctx.user.id}`;
  if (await ctx.base.get(flagKey)) return;
  const legacy = await ctx.base.get('state');
  if (!legacy || !((legacy.entries || []).length || (legacy.circuits || []).length)) return;
  const real = { ...legacy, circuits: legacy.circuits.filter(c => !c.sample), entries: legacy.entries.filter(e => !e.sample), productivity: (legacy.productivity || []).filter(x => !x.sample) };
  if (!real.entries.length && !real.circuits.length) { await ctx.base.set(flagKey, true); return; }
  const ok = await confirmDialog({
    title: 'Add this device\'s data to your account?',
    message: `This browser has ${real.entries.length} time entries and ${real.circuits.length} circuits saved before you signed in.\n\nAdd them to your account so they appear on all your devices? Circuits with the same number and entries already in your account are not duplicated. (Sample data is left out.)`,
    confirmLabel: 'Add to my account',
  });
  if (!ok) { toast('Not added. You can do this later from Settings.', { type: 'info' }); return; }
  mergeLegacyNow(real);
  await ctx.base.set(flagKey, true);
}

export function mergeLegacyNow(real) {
  let added;
  ctx.store.commit('Added data saved before sign-in', s => { const r = mergeLocalIntoAccount(s, migrate(real)); added = r.added; return r.state; });
  toast(`Added ${added.entries} entries and ${added.circuits} circuits to your account.`);
  route();
  ctx.sync.sync();
}

export async function signOut({ removeLocal }) {
  if (ctx.sync) await ctx.sync.sync();
  if (ctx.store?.saveTimer) await ctx.store.flush();
  try { await ctx.client.auth.signOut(); } catch (err) { console.warn(err); }
  if (removeLocal) {
    const p = namespaced(ctx.base, `u:${ctx.user.id}:`);
    for (const k of await p.keys()) await p.del(k);
  }
  try { localStorage.removeItem(LAST_USER); } catch { /* ignore */ }
  location.replace(location.pathname + '#/dashboard');
  location.reload();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
