// Shared view helpers: entry form, circuit form, badges, select options.
import { html, raw, esc, icon, modal, toast, formData, showErrors, options, confirmDialog } from '../ui/dom.js';
import { fmtH, toCH } from '../core/hours.js';
import { weekEnding, fmtDate, todayISO, fmtWeek } from '../core/dates.js';
import { CIRCUIT_STATUSES, PLATFORMS, circuitLabel } from '../core/model.js';
import { dayTotalCH, weekSummary } from '../core/calc.js';

export function statusBadge(status) {
  const cls = { 'Not Started': '', 'In Progress': 'blue', Paused: 'amber', Completed: 'green' }[status] ?? '';
  return status ? html`<span class="badge ${cls}">${status}</span>` : '';
}

export function trackerCell(e) {
  if (e.trackerCH !== null && e.trackerCH !== undefined) return fmtH(e.trackerCH);
  const st = e.trackerStatus;
  if (st === 'pending') return html`<span class="badge amber">Pending</span>`;
  if (st === 'unavailable') return html`<span class="badge">None</span>`;
  if (st === 'circuit') return html`<span class="badge blue" title="Tracker hours for this circuit are stored once as a circuit total (see Circuits)">Circuit total</span>`;
  return html`<span class="muted">—</span>`;
}

export function sampleBadge(x) { return x?.sample ? html` <span class="badge sample" title="Sample data – not real">Sample</span>` : ''; }

export function diffCell(diffCH, pctV) {
  if (diffCH === null) return html`<span class="muted">—</span>`;
  const cls = diffCH > 0 ? 'pos' : diffCH < 0 ? 'neg' : '';
  return html`<span class="${cls} tabnum">${diffCH > 0 ? '+' : ''}${fmtH(diffCH)}${pctV !== null && pctV !== undefined ? ` (${pctV > 0 ? '+' : ''}${pctV.toFixed(1)}%)` : ''}</span>`;
}

/** Circuits for selects: active (non-archived), most recently used first. */
export function circuitOptions(state, selected, { includeArchived = false } = {}) {
  const lastUsed = new Map();
  for (const e of state.entries) if (!lastUsed.has(e.circuitId) || lastUsed.get(e.circuitId) < e.date) lastUsed.set(e.circuitId, e.date);
  const list = state.circuits
    .filter(c => includeArchived || !c.archived || c.id === selected)
    .sort((a, b) => (lastUsed.get(b.id) || '').localeCompare(lastUsed.get(a.id) || '') || a.name.localeCompare(b.name));
  return list.map(c => ({ value: c.id, label: `${circuitLabel(c)}${c.dop ? ` · DOP ${c.dop}` : ''}${c.status === 'Completed' ? ' (completed)' : ''}${c.sample ? ' [sample]' : ''}` }));
}

export function circuitById(state, id) { return state.circuits.find(c => c.id === id) || null; }

/** Save an entry, asking about duplicates. Returns saved entry or null. */
export async function saveEntryFlow(store, fields, form) {
  let res = store.saveEntry(fields);
  if (!res.ok && res.duplicates) {
    const d = res.duplicates[0];
    const ok = await confirmDialog({
      title: 'Possible duplicate',
      message: `There is already an entry on ${fmtDate(d.date)} for this circuit with ${fmtH(d.hoursCH)} hours.\n\nSave this one as an additional entry?`,
      confirmLabel: 'Save anyway',
    });
    if (!ok) return null;
    res = store.saveEntry(fields, { allowDuplicate: true });
  }
  if (!res.ok) { if (form) showErrors(form, res.errors); else toast(res.errors.join(' '), { type: 'error' }); return null; }
  return res.entry;
}

export function totalsMessage(store, date) {
  const s = store.state;
  const day = dayTotalCH(s.entries, date);
  const w = weekSummary(s.entries, weekEnding(date, s.settings.weekEndDow), s.settings);
  return `Day total ${fmtH(day)} h · Week total ${fmtH(w.totalCH)} h`;
}

/**
 * Entry form markup. `e` may be a partial entry (defaults).
 */
export function entryFormHTML(state, e = {}, { afterHours = '' } = {}) {
  const c = e.circuitId ? circuitById(state, e.circuitId) : null;
  const isTimer = e.source === 'timer';
  const hasDetails = e.trackerCH != null || (e.trackerStatus && !['missing', 'recorded'].includes(e.trackerStatus)) || e.notes || e.projectStatus;
  return html`<form class="entry-form" novalidate>
    <div class="form-grid">
      <label class="field pair">Date<input type="date" name="date" value="${e.date || todayISO()}" required></label>
      <label class="field pair">Week ending<input type="text" name="we" value="${e.date ? fmtDate(weekEnding(e.date, state.settings.weekEndDow)) : ''}" readonly tabindex="-1" aria-readonly="true"></label>
      <label class="field span-2">Circuit
        <select name="circuitId" required>${options(circuitOptions(state, e.circuitId), e.circuitId, { placeholder: 'Select a circuit…' })}<option value="__new">+ New circuit…</option></select>
        <span class="hint circuit-info">${c ? circuitInfo(c) : ''}</span>
      </label>
      <label class="field span-2">Hours worked<input class="big" name="hours" inputmode="decimal" enterkeyhint="done" placeholder="0.00" value="${e.hoursCH != null ? fmtH(e.hoursCH) : ''}" autocomplete="off" required>
        <span class="hint">${isTimer ? 'From timer – edits are kept as an adjustment' : 'Decimal hours (1.59) or h:mm (1:35)'}</span></label>
      ${afterHours ? html`<div class="span-all">${afterHours}</div>` : ''}
    </div>
    <details class="more-details" ${hasDetails ? raw('open data-keep-open') : ''}>
      <summary>Tracker hours, status &amp; notes</summary>
    <div class="form-grid">
      <label class="field">Daily tracker hours<input name="tracker" inputmode="decimal" placeholder="Leave blank if unknown" value="${e.trackerCH != null ? fmtH(e.trackerCH) : ''}" autocomplete="off">
        <span class="hint">This day only. Circuit totals go on the circuit.</span></label>
      <label class="field">If no tracker value
        <select name="trackerStatus">${options([{ value: 'missing', label: 'Not recorded yet' }, { value: 'pending', label: 'Pending' }, { value: 'unavailable', label: 'No tracker hours' }, { value: 'circuit', label: 'Kept as circuit total' }], e.trackerStatus === 'recorded' ? 'missing' : (e.trackerStatus || 'missing'))}</select></label>
      <label class="field">Platform<select name="platform">${options(PLATFORMS, e.platform || c?.platform || state.settings.defaultPlatform, { placeholder: '—' })}</select></label>
      <label class="field">Circuit status<select name="projectStatus">${options(CIRCUIT_STATUSES, e.projectStatus || '', { placeholder: 'No change' })}</select></label>
      <label class="field span-all">Notes<textarea name="notes" rows="2">${e.notes || ''}</textarea></label>
    </div>
    </details>
  </form>`;
}

function circuitInfo(c) {
  return `${c.project ? c.project + ' · ' : ''}Circuit # ${c.number || '—'} · DOP ${c.dop || '—'}${c.platform ? ' · ' + c.platform : ''}`;
}

/** Wire behaviour onto an entry form. Returns a function that reads fields. */
export function wireEntryForm(form, store, onCircuitCreated) {
  const sel = form.elements.circuitId;
  const info = form.querySelector('.circuit-info');
  // Extra fields start open on wide screens, folded on phones (unless they hold values).
  const det = form.querySelector('.more-details');
  if (det && !det.hasAttribute('data-keep-open') && matchMedia('(min-width: 861px)').matches) det.open = true;
  const dateEl = form.elements.date; const weEl = form.elements.we;
  const updWE = () => { weEl.value = dateEl.value ? fmtDate(weekEnding(dateEl.value, store.state.settings.weekEndDow)) : ''; };
  dateEl.addEventListener('change', updWE); dateEl.addEventListener('input', updWE);
  let prev = sel.value;
  sel.addEventListener('change', () => {
    if (sel.value === '__new') {
      sel.value = prev;
      openCircuitForm(store, {}, c => {
        sel.insertAdjacentHTML('afterbegin', String(html`<option value="${c.id}">${circuitLabel(c)}</option>`));
        sel.value = c.id; prev = c.id; sel.dispatchEvent(new Event('change'));
        onCircuitCreated && onCircuitCreated(c);
      });
      return;
    }
    prev = sel.value;
    const c = circuitById(store.state, sel.value);
    info.textContent = c ? circuitInfo(c) : '';
    if (c?.platform) form.elements.platform.value = c.platform;
  });
  return () => {
    const d = formData(form);
    const trackerCH = toCH(d.tracker);
    return {
      date: d.date,
      circuitId: d.circuitId === '__new' ? '' : d.circuitId,
      hoursCH: toCH(d.hours),
      trackerCH: trackerCH,
      trackerStatus: trackerCH === null ? d.trackerStatus : 'recorded',
      platform: d.platform,
      projectStatus: d.projectStatus,
      notes: d.notes.trim(),
    };
  };
}

/** If the entry sets a circuit status, apply it to the circuit as well. */
export function applyStatusToCircuit(store, entry) {
  if (!entry.projectStatus) return;
  const c = circuitById(store.state, entry.circuitId);
  if (!c || c.status === entry.projectStatus) return;
  const patch = { id: c.id, status: entry.projectStatus };
  if (entry.projectStatus === 'In Progress' && !c.startDate) patch.startDate = entry.date;
  // Completion date is set to the entry date only if not already set; hours stay on their own dates.
  if (entry.projectStatus === 'Completed' && !c.completionDate) patch.completionDate = entry.date;
  store.saveCircuit(patch);
}

/** Entry editor in a modal. */
export function openEntryModal(store, entry = {}, { onSaved } = {}) {
  const editing = !!entry.id;
  modal({
    title: editing ? 'Edit time entry' : 'Log time',
    content: html`${entryFormHTML(store.state, entry)}
      <div class="form-actions">${editing ? html`<button class="btn btn-subtle danger-text" data-del>${icon('trash')} Delete</button><span style="flex:1"></span>` : ''}
      <button class="btn" data-close>Cancel</button><button class="btn btn-primary" data-save>${icon('check')} Save</button></div>
      ${entry.importRaw ? html`<details class="small muted" style="margin-top:12px"><summary>Original imported values</summary><pre class="mono">${JSON.stringify(entry.importRaw, null, 2)}</pre></details>` : ''}`,
    onMount: (el, close) => {
      const form = el.querySelector('form');
      const read = wireEntryForm(form, store);
      const save = async () => {
        const fields = { ...read(), ...(editing ? { id: entry.id } : {}) };
        if (!editing) fields.source = entry.source || 'manual';
        const saved = await saveEntryFlow(store, fields, form);
        if (!saved) return;
        applyStatusToCircuit(store, saved);
        close();
        toast(`Saved. ${totalsMessage(store, saved.date)}`);
        onSaved && onSaved(saved);
      };
      el.querySelector('[data-save]').onclick = save;
      form.addEventListener('keydown', ev => { if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey || ev.target.tagName === 'INPUT')) { ev.preventDefault(); save(); } });
      const del = el.querySelector('[data-del]');
      if (del) del.onclick = () => { close(); deleteEntryWithUndo(store, entry.id, onSaved); };
    },
  });
}

export function deleteEntryWithUndo(store, id, after) {
  const removed = store.deleteEntry(id);
  if (!removed) return;
  toast(`Deleted ${fmtH(removed.hoursCH)} h on ${fmtDate(removed.date)}.`, { type: 'info', action: { label: 'Undo', fn: () => { store.restoreEntry(removed); after && after(); } } });
  after && after();
}

// ---- circuit form ---------------------------------------------------------
/**
 * Circuit form: exactly the columns of the Circuits table.
 * Fields not shown here (notes, inspection ID…) are kept unchanged when editing.
 */
export function openCircuitForm(store, c = {}, onSaved) {
  const editing = !!c.id;
  modal({
    title: editing ? `Edit circuit` : 'New circuit',
    content: html`<form novalidate>
      <div class="form-grid">
        <label class="field span-2">Circuit<input name="name" value="${c.name || ''}" required autofocus autocomplete="off" placeholder="e.g. Beatty Road"></label>
        <label class="field">Circuit #<input name="number" value="${c.number || ''}" inputmode="numeric" pattern="[0-9]*" autocomplete="off" placeholder="e.g. 0007404" required><span class="hint">Digits only – leading zeros kept</span></label>
        <label class="field">DOP<input name="dop" value="${c.dop || ''}" autocomplete="off" autocapitalize="characters" placeholder="e.g. DOP0432783"><span class="hint">Optional. Typing just the digits adds “DOP”.</span></label>
        <label class="field">Platform<select name="platform">${options(PLATFORMS, c.platform || store.state.settings.defaultPlatform)}</select></label>
        <label class="field">Status<select name="status">${options(CIRCUIT_STATUSES, c.status || 'In Progress')}</select></label>
        <label class="field">Start<input type="date" name="startDate" value="${c.startDate || ''}"></label>
        <label class="field">Completed<input type="date" name="completionDate" value="${c.completionDate || ''}"><span class="hint">Hours stay on the dates worked</span></label>
        <label class="field">Tracker h<input name="trackerCum" inputmode="decimal" value="${c.trackerCumCH != null ? fmtH(c.trackerCumCH) : ''}" autocomplete="off" placeholder="e.g. 3.60"><span class="hint">Circuit total from the platform</span></label>
        <label class="field">Findings<input name="findings" inputmode="numeric" pattern="[0-9]*" value="${c.findings ?? ''}" autocomplete="off"></label>
        <label class="field">Tier 1<input name="tier1" inputmode="numeric" pattern="[0-9]*" value="${c.tier1 ?? ''}" autocomplete="off"></label>
        <label class="field">Images<input name="imagesTotal" inputmode="numeric" pattern="[0-9]*" value="${c.imagesTotal ?? ''}" autocomplete="off"></label>
        <label class="field">Img/h<input name="iph" inputmode="decimal" value="${c.iph ?? ''}" autocomplete="off" placeholder="e.g. 378"><span class="hint">Images per hour. Leave blank to calculate it.</span></label>
      </div>
      <div class="form-actions"><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn btn-primary">${icon('check')} Save circuit</button></div>
    </form>`,
    onMount: (el, close) => {
      const form = el.querySelector('form');
      // Tidy DOP as you leave the box: digits -> DOP + digits, always upper case.
      form.elements.dop.addEventListener('blur', () => { const v = normalizeDop(form.elements.dop.value); if (v !== null) form.elements.dop.value = v; });
      form.addEventListener('submit', ev => {
        ev.preventDefault();
        const r = readCircuitForm(formData(form), c);
        if (r.errors.length) return showErrors(form, r.errors);
        const res = store.saveCircuit({ ...(editing ? { id: c.id } : {}), ...r.fields });
        if (!res.ok) return showErrors(form, res.errors);
        close();
        toast(editing ? 'Circuit updated.' : `Circuit "${res.circuit.name}" added.`);
        onSaved && onSaved(res.circuit);
      });
    },
  });
}

/** "0432783" or "dop0432783" -> "DOP0432783"; "" -> ""; anything else -> null (invalid). */
export function normalizeDop(v) {
  const s = String(v ?? '').trim().replace(/\s+/g, '').toUpperCase();
  if (s === '' || s === '-' || s === '—') return '';
  if (/^\d+$/.test(s)) return `DOP${s}`;
  if (/^DOP\d+$/.test(s)) return s;
  return null;
}

/** Validate the circuit form. Only the table's fields are accepted. */
export function readCircuitForm(d, prev = {}) {
  const errors = [];
  const name = String(d.name ?? '').trim().replace(/\s+/g, ' ');
  const number = String(d.number ?? '').trim();
  const dop = normalizeDop(d.dop);
  const whole = (label, v) => {
    const t = String(v ?? '').trim();
    if (t === '' || t === '-' || t === '—') return null;
    if (!/^\d+$/.test(t)) { errors.push(`${label} must be a whole number (or leave it blank).`); return null; }
    return Number(t);
  };
  if (!name) errors.push('Enter the circuit name.');
  if (!number) errors.push('Enter the circuit number.');
  else if (!/^\d+$/.test(number)) errors.push('Circuit # must be digits only, e.g. 0007404.');
  if (dop === null) errors.push('DOP must look like DOP0432783 (or leave it blank).');
  const tRaw = String(d.trackerCum ?? '').trim();
  const trackerCumCH = tRaw === '' || tRaw === '-' || tRaw === '—' ? null : toCH(tRaw);
  if (Number.isNaN(trackerCumCH) || (trackerCumCH !== null && trackerCumCH < 0)) errors.push('Tracker h must be a number of hours, e.g. 3.60 (or leave it blank).');
  const findings = whole('Findings', d.findings);
  const tier1 = whole('Tier 1', d.tier1);
  const imagesTotal = whole('Images', d.imagesTotal);
  const iRaw = String(d.iph ?? '').trim();
  let iph = null;
  if (iRaw !== '' && iRaw !== '-' && iRaw !== '—') {
    if (/^\d+(\.\d{1,2})?$/.test(iRaw)) iph = Number(iRaw);
    else errors.push('Img/h must be a number, e.g. 378 or 378.5 (or leave it blank).');
  }
  if (!PLATFORMS.includes(d.platform)) errors.push('Choose a platform.');
  if (!CIRCUIT_STATUSES.includes(d.status)) errors.push('Choose a status.');
  if (d.startDate && d.completionDate && d.completionDate < d.startDate) errors.push('Completed date is before the start date.');
  const recorded = trackerCumCH !== null && !Number.isNaN(trackerCumCH);
  return {
    errors,
    fields: {
      name, number, dop: dop ?? '', platform: d.platform, status: d.status,
      startDate: d.startDate || '', completionDate: d.completionDate || '',
      trackerCumCH: recorded ? trackerCumCH : null,
      trackerCumStatus: recorded ? 'recorded' : (prev.trackerCumStatus && prev.trackerCumStatus !== 'recorded' ? prev.trackerCumStatus : 'missing'),
      findings, tier1, imagesTotal, iph,
    },
  };
}

export function weekLabel(we) { return `Week ${fmtWeek(we)}`; }

export function emptyState(ic, title, body, action) {
  return html`<div class="empty-state">${icon(ic)}<h3>${title}</h3><p>${body}</p>${action || ''}</div>`;
}

export { esc, raw };
