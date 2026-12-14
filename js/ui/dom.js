// Small DOM toolkit: safe templating, toasts, modals, tables, downloads.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ESC[c]);

class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = s => new Raw(s);

/** Tagged template: interpolations are escaped unless wrapped in raw() or are arrays of raw. */
export function html(strings, ...vals) {
  let out = '';
  strings.forEach((s, i) => {
    out += s;
    if (i < vals.length) out += render(vals[i]);
  });
  return raw(out);
}
function render(v) {
  if (v === null || v === undefined || v === false) return '';
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(render).join('');
  return esc(v);
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function setHTML(el, tpl) { el.innerHTML = String(tpl); }

/** Delegate clicks on [data-action] within root. handlers: { name(el, ev) } */
export function onActions(root, handlers) {
  root.addEventListener('click', ev => {
    const t = ev.target.closest('[data-action]');
    if (!t || !root.contains(t)) return;
    const fn = handlers[t.dataset.action];
    if (fn) { ev.preventDefault(); fn(t, ev); }
  });
}

// ---- icons (inline SVG, Fluent-like line icons) ----------------------------
const ICONS = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  plus: 'M12 5v14M5 12h14',
  clock: 'M12 7v5l3 2M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7z',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  table: 'M3 5h18v14H3zM3 10h18M3 15h18M9 5v14',
  calendar: 'M4 6h16v15H4zM4 10h16M8 3v4M16 3v4',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  report: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7',
  upload: 'M12 16V4M7 9l5-5 5 5M4 20h16',
  download: 'M12 4v12M7 11l5 5 5-5M4 20h16',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  circuit: 'M4 12h4l2-5 4 10 2-5h4',
  play: 'M7 4v16l13-8z',
  pause: 'M7 4h4v16H7zM13 4h4v16h-4z',
  stop: 'M6 6h12v12H6z',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  repeat: 'M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3',
  search: 'M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14zM21 21l-5-5',
  print: 'M6 9V3h12v6M6 18H4v-7h16v7h-2M6 14h12v7H6z',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z',
  menu: 'M3 6h18M3 12h18M3 18h18',
  check: 'M5 12l5 5L20 7',
  warn: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  info: 'M12 16v-4M12 8h.01M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z',
  x: 'M18 6 6 18M6 6l12 12',
  chevL: 'M15 18l-6-6 6-6',
  chevR: 'M9 18l6-6-6-6',
  archive: 'M3 4h18v4H3zM5 8v12h14V8M10 12h4',
  image: 'M3 5h18v14H3zM8 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM21 15l-5-5L5 19',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  lock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  cloud: 'M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 9.5 4.3 4.3 0 0 0 7 18z',
  history: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l4 2',
};
export function icon(name, cls = '') {
  return raw(`<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${ICONS[name] || ''}"/></svg>`);
}

// ---- toasts ----------------------------------------------------------------
export function toast(msg, { type = 'success', action, timeout = 4500 } = {}) {
  const region = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.innerHTML = String(html`${icon(type === 'error' ? 'warn' : type === 'warn' ? 'warn' : type === 'info' ? 'info' : 'check')}<span class="toast-msg">${msg}</span>${action ? html`<button class="btn btn-subtle btn-sm">${action.label}</button>` : ''}<button class="icon-btn" aria-label="Dismiss">${icon('x')}</button>`);
  region.appendChild(el);
  const close = () => { el.classList.add('out'); setTimeout(() => el.remove(), 200); };
  el.querySelector('.icon-btn').onclick = close;
  if (action) el.querySelector('.btn').onclick = () => { action.fn(); close(); };
  setTimeout(close, action ? Math.max(timeout, 8000) : timeout);
}

// ---- modal -----------------------------------------------------------------
let modalStack = 0;
/**
 * Open a modal. content: html template. Returns { el, close }.
 * onMount(el, close) wires up behaviour.
 */
export function modal({ title, content, wide = false, onMount, onClose }) {
  const root = document.getElementById('modal-root');
  const prevFocus = document.activeElement;
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  wrap.innerHTML = String(html`<div class="modal ${wide ? 'modal-wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="mt${modalStack}">
    <header class="modal-head"><h2 id="mt${modalStack}">${title}</h2><button class="icon-btn" data-close aria-label="Close">${icon('x')}</button></header>
    <div class="modal-body">${content}</div></div>`);
  modalStack++;
  root.appendChild(wrap);
  document.body.classList.add('modal-open');
  const close = () => {
    wrap.remove(); modalStack--;
    if (!modalStack) document.body.classList.remove('modal-open');
    document.removeEventListener('keydown', onKey, true);
    onClose && onClose();
    prevFocus && prevFocus.focus && prevFocus.focus();
  };
  const onKey = e => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    if (e.key === 'Tab') trapFocus(wrap, e);
  };
  document.addEventListener('keydown', onKey, true);
  wrap.addEventListener('mousedown', e => { if (e.target === wrap) close(); });
  wrap.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
  onMount && onMount(wrap.querySelector('.modal'), close);
  const first = wrap.querySelector('[autofocus]') || wrap.querySelector('input, select, textarea, button:not([data-close])');
  first && first.focus();
  return { el: wrap, close };
}

function trapFocus(root, e) {
  const f = [...root.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])')].filter(x => x.offsetParent !== null);
  if (!f.length) return;
  const first = f[0]; const last = f[f.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

export function confirmDialog({ title, message, confirmLabel = 'Confirm', danger = false }) {
  return new Promise(resolve => {
    let done = false;
    modal({
      title,
      content: html`<p class="confirm-msg">${message}</p><div class="form-actions"><button class="btn" data-close>Cancel</button><button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-ok autofocus>${confirmLabel}</button></div>`,
      onMount: (el, close) => { el.querySelector('[data-ok]').onclick = () => { done = true; close(); resolve(true); }; },
      onClose: () => { if (!done) resolve(false); },
    });
  });
}

// ---- downloads -------------------------------------------------------------
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// ---- sortable / searchable table -------------------------------------------
/**
 * Render a data table into `el`.
 * columns: [{ key, label, sort?: (row)=>value, render: (row)=>tpl, cls, align }]
 * Returns { update(rows) }.
 */
export function dataTable(el, { columns, rows, search = true, searchText = r => '', empty = 'No records yet.', initialSort, pageSize = 0, toolbar = '', rowAttrs = () => '' }) {
  let sortKey = initialSort?.key ?? null; let sortDir = initialSort?.dir ?? 'asc';
  let q = ''; let data = rows;
  el.innerHTML = String(html`<div class="table-tools">${search ? html`<label class="search">${icon('search')}<input type="search" placeholder="Search…" aria-label="Search table"></label>` : ''}<div class="table-toolbar">${toolbar}</div></div><div class="table-wrap"><table class="table stack"><thead><tr>${columns.map(c => html`<th scope="col" class="${c.align === 'right' ? 'num' : ''} ${c.cls || ''} ${c.hideMobile ? 'hide-m' : ''}">${c.sort ? html`<button class="th-sort" data-sort="${c.key}">${c.label}<span class="sort-ind"></span></button>` : c.label}</th>`)}</tr></thead><tbody></tbody></table></div><div class="table-foot"></div>`);
  const tbody = el.querySelector('tbody');
  const draw = () => {
    let list = data;
    if (q) { const qq = q.toLowerCase(); list = list.filter(r => searchText(r).toLowerCase().includes(qq)); }
    if (sortKey) {
      const col = columns.find(c => c.key === sortKey);
      list = [...list].sort((a, b) => {
        const va = col.sort(a); const vb = col.sort(b);
        const na = va === null || va === undefined || va === ''; const nb = vb === null || vb === undefined || vb === '';
        if (na && nb) return 0; if (na) return 1; if (nb) return -1;
        const r = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), undefined, { numeric: true });
        return sortDir === 'asc' ? r : -r;
      });
    }
    tbody.innerHTML = list.length
      ? list.map(r => `<tr ${rowAttrs(r)}>${columns.map(c => `<td class="${c.align === 'right' ? 'num' : ''} ${c.cls || ''} ${c.hideMobile ? 'hide-m' : ''} ${c.title ? 'cell-title' : ''}" data-label="${esc(typeof c.label === 'string' ? c.label : '')}">${render(c.render(r))}</td>`).join('')}</tr>`).join('')
      : `<tr><td colspan="${columns.length}" class="empty">${esc(empty)}</td></tr>`;
    el.querySelectorAll('[data-sort]').forEach(b => {
      const on = b.dataset.sort === sortKey;
      b.closest('th').setAttribute('aria-sort', on ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none');
      b.querySelector('.sort-ind').textContent = on ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '';
    });
    el.querySelector('.table-foot').textContent = `${list.length} of ${data.length} row${data.length === 1 ? '' : 's'}`;
  };
  el.querySelectorAll('[data-sort]').forEach(b => b.addEventListener('click', () => {
    if (sortKey === b.dataset.sort) sortDir = sortDir === 'asc' ? 'desc' : 'asc';
    else { sortKey = b.dataset.sort; sortDir = 'asc'; }
    draw();
  }));
  const input = el.querySelector('input[type=search]');
  if (input) input.addEventListener('input', () => { q = input.value.trim(); draw(); });
  draw();
  return { update(r) { data = r; draw(); } };
}

// ---- form helpers ----------------------------------------------------------
export function formData(form) {
  const o = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === 'checkbox') o[el.name] = el.checked;
    else if (el.type === 'radio') { if (el.checked) o[el.name] = el.value; }
    else o[el.name] = el.value;
  }
  return o;
}

export function showErrors(form, errors) {
  let box = form.querySelector('.form-errors');
  if (!box) { box = document.createElement('div'); box.className = 'form-errors'; box.setAttribute('role', 'alert'); form.prepend(box); }
  box.innerHTML = errors.length ? String(html`${icon('warn')}<ul>${errors.map(e => html`<li>${e}</li>`)}</ul>`) : '';
  box.hidden = !errors.length;
}

export function options(list, selected, { placeholder } = {}) {
  return html`${placeholder !== undefined ? html`<option value="">${placeholder}</option>` : ''}${list.map(o => {
    const v = typeof o === 'object' ? o.value : o; const l = typeof o === 'object' ? o.label : o;
    return html`<option value="${v}" ${String(v) === String(selected ?? '') ? raw('selected') : ''}>${l}</option>`;
  })}`;
}
