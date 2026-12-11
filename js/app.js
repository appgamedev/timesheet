// CircuitTrack application shell: boot, routing, navigation, theme, shortcuts.
import { Store, browserPersistence } from './core/store.js';
import { html, icon, setHTML, toast } from './ui/dom.js';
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

const ctx = { store: null, params: {}, nav, refresh: () => route() };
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

function route() {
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
  if (!params.keepScroll) window.scrollTo(0, 0);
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
  const s = ctx.store.status;
  el.classList.toggle('error', s === 'error');
  if (s === 'saving') el.innerHTML = String(html`<span class="label">Saving…</span>`);
  else if (s === 'saved') el.innerHTML = String(html`${icon('check')}<span class="label">Saved</span>`);
  else if (s === 'error') el.innerHTML = String(html`${icon('warn')}<span class="label">Not saved – export a backup</span>`);
  else el.textContent = '';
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
async function boot() {
  buildNav();
  const persistence = await browserPersistence();
  const store = new Store(persistence);
  ctx.store = store;
  try {
    await store.load();
  } catch (err) {
    console.error(err);
    toast('Could not read saved data. Nothing has been changed. Try reloading.', { type: 'error', timeout: 15000 });
  }
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persisted().then(p => p || navigator.storage.persist()).catch(() => {});
  }
  document.getElementById('storage-note').innerHTML = String(html`Data is saved in this browser on this device (${persistence.kind === 'indexeddb' ? 'IndexedDB' : persistence.kind}). <a href="#/settings">Back up regularly.</a>`);

  applyTheme();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  document.getElementById('theme-btn').addEventListener('click', () => {
    const dark = document.documentElement.dataset.theme === 'dark';
    store.updateSettings({ theme: dark ? 'light' : 'dark' });
  });

  store.subscribe(reason => {
    if (reason === 'status') return updateSaveStatus();
    updateTimerPill();
    if (reason === 'settings') { applyTheme(); if (current?.path === 'settings' || current?.path === 'dashboard') route(); }
  });
  updateTimerPill();
  setInterval(updateTimerPill, 1000);

  // Flush pending saves when the page is hidden or closed.
  const flush = () => { if (store.saveTimer) store.flush(); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  window.addEventListener('pagehide', flush);
  window.addEventListener('beforeunload', e => { if (store.saveTimer) { flush(); e.preventDefault(); } });

  window.addEventListener('hashchange', route);
  document.addEventListener('keydown', onKey);
  if (!window.Chart) console.warn('Chart.js not loaded – charts disabled');
  route();
  // Offline support when hosted (e.g. Vercel). Skipped for file:// and localhost.
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(err => console.warn('Service worker not registered', err));
  }
  window.CircuitTrack = { store }; // handy for debugging in the console
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
