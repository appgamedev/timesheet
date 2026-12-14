import { html, icon, setHTML, onActions, modal, toast, dataTable, options, confirmDialog } from '../ui/dom.js';
import { fmtH } from '../core/hours.js';
import { fmtDate, fmtUS } from '../core/dates.js';
import { circuitStats } from '../core/calc.js';
import { CIRCUIT_STATUSES, circuitLabel } from '../core/model.js';
import { statusBadge, openCircuitForm, sampleBadge, diffCell, trackerCell, openEntryModal } from './shared.js';

export default function circuitsView(el, ctx) {
  const { store } = ctx;
  const f = { status: ctx.params.status || '', project: '', archived: false };

  const rowsFor = () => {
    const s = store.state;
    return s.circuits
      .filter(c => (f.archived ? true : !c.archived) && (!f.status || c.status === f.status) && (!f.project || c.project === f.project))
      .map(c => ({ c, st: circuitStats(c, s.entries, s.productivity) }));
  };

  const draw = () => {
    const s = store.state;
    const projects = [...new Set(s.circuits.map(c => c.project).filter(Boolean))].sort();
    setHTML(el, html`<section class="card">
      <div class="card-head"><h2>${icon('circuit')} Circuits</h2><button class="btn btn-primary" data-action="new">${icon('plus')} New circuit</button></div>
      <div class="btn-group" style="margin-bottom:12px">
        <select id="f-status" aria-label="Filter by status" style="width:auto">${options(CIRCUIT_STATUSES, f.status, { placeholder: 'All statuses' })}</select>
        <select id="f-project" aria-label="Filter by project" style="width:auto">${options(projects, f.project, { placeholder: 'All projects' })}</select>
        <label class="check"><input type="checkbox" id="f-arch" ${f.archived ? 'checked' : ''}> Show archived</label>
      </div>
      <div id="tbl"></div>
      <p class="small muted" style="margin-top:10px">Circuit numbers are text: 0000305 and 0000309 are always separate circuits. Tracker: <b>cum.</b> = circuit-level cumulative value, <b>daily</b> = sum of daily values, <b>partial</b> = some days missing (compared on those days only). Img/h with * = platform images ÷ timesheet hours, used when there are no review-time records.</p>
    </section>`);

    dataTable(el.querySelector('#tbl'), {
      rows: rowsFor(),
      searchText: r => `${r.c.name} ${r.c.number} ${r.c.dop} ${r.c.project} ${r.c.platform} ${r.c.notes}`,
      initialSort: { key: 'last', dir: 'desc' },
      empty: s.circuits.length ? 'No circuits match the filters.' : 'No circuits yet. Add one, or import your spreadsheet.',
      columns: [
        { key: 'name', title: true, label: 'Circuit', sort: r => r.c.name, render: r => html`<button class="btn-link th-sort" data-action="detail" data-id="${r.c.id}"><b>${r.c.name}</b></button>${sampleBadge(r.c)}${r.c.archived ? html` <span class="badge">Archived</span>` : ''}` },
        { key: 'number', label: 'Circuit #', sort: r => r.c.number, render: r => html`<span class="mono">${r.c.number || '—'}</span>` },
        { key: 'dop', label: 'DOP', sort: r => r.c.dop, render: r => html`<span class="mono">${r.c.dop || '—'}</span>` },
        { key: 'project', hideMobile: true, label: 'Project', sort: r => r.c.project, render: r => r.c.project },
        { key: 'platform', hideMobile: true, label: 'Platform', sort: r => r.c.platform, render: r => r.c.platform },
        { key: 'status', label: 'Status', sort: r => CIRCUIT_STATUSES.indexOf(r.c.status), render: r => statusBadge(r.c.status) },
        { key: 'start', hideMobile: true, label: 'Start', sort: r => r.c.startDate, render: r => r.c.startDate ? fmtUS(r.c.startDate) : '' },
        { key: 'done', hideMobile: true, label: 'Completed', sort: r => r.c.completionDate, render: r => r.c.completionDate ? fmtUS(r.c.completionDate) : '' },
        { key: 'last', label: 'Last worked', sort: r => r.st.lastDate, render: r => r.st.lastDate ? fmtUS(r.st.lastDate) : '' },
        { key: 'actual', label: 'Actual h', align: 'right', sort: r => r.st.actualCH, render: r => fmtH(r.st.actualCH) },
        { key: 'tracker', label: 'Tracker h', align: 'right', sort: r => r.st.tracker.trackerCH, render: r => r.st.tracker.trackerCH === null ? html`<span class="muted" title="${r.st.tracker.note}">—</span>` : html`${fmtH(r.st.tracker.trackerCH)} <span class="small muted">${r.st.tracker.kind === 'cumulative' ? 'cum.' : r.st.tracker.kind === 'daily-partial' ? 'partial' : 'daily'}</span>` },
        { key: 'diff', hideMobile: true, label: 'Diff', align: 'right', sort: r => r.st.tracker.diffCH, render: r => diffCell(r.st.tracker.diffCH, r.st.tracker.diffPct) },
        { key: 'ecc', hideMobile: true, label: 'Inspection', sort: r => r.c.inspectionId, render: r => html`<span class="mono">${r.c.inspectionId || ''}</span>` },
        { key: 'findings', label: 'Findings', align: 'right', sort: r => r.c.findings, render: r => r.c.findings ?? '—' },
        { key: 'tier1', label: 'Tier 1', align: 'right', sort: r => r.c.tier1, render: r => r.c.tier1 ? html`<span class="badge red">${r.c.tier1}</span>` : (r.c.tier1 === 0 ? '0' : '—') },
        { key: 'images', hideMobile: true, label: 'Images', align: 'right', sort: r => r.st.images, render: r => r.st.images ?? '—' },
        { key: 'iph', label: 'Img/h', align: 'right', sort: r => r.st.iph ?? r.st.iphWorked, render: r => r.st.iph !== null ? r.st.iph.toFixed(1) : r.st.iphWorked !== null ? html`<span title="Images ÷ timesheet hours (no review-time records)">${r.st.iphWorked.toFixed(0)}<span class="small muted">*</span></span>` : '—' },
        { key: 'act', label: '', cls: 'actions', render: r => html`<button class="icon-btn" data-action="edit" data-id="${r.c.id}" aria-label="Edit ${r.c.name}">${icon('edit')}</button><button class="icon-btn" data-action="archive" data-id="${r.c.id}" aria-label="${r.c.archived ? 'Unarchive' : 'Archive'} ${r.c.name}" title="${r.c.archived ? 'Unarchive' : 'Archive'}">${icon('archive')}</button><button class="icon-btn danger" data-action="del" data-id="${r.c.id}" aria-label="Delete ${r.c.name}">${icon('trash')}</button>` },
      ],
    });
    el.querySelector('#f-status').onchange = e => { f.status = e.target.value; draw(); };
    el.querySelector('#f-project').onchange = e => { f.project = e.target.value; draw(); };
    el.querySelector('#f-arch').onchange = e => { f.archived = e.target.checked; draw(); };
  };

  onActions(el, {
    new: () => openCircuitForm(store, {}, draw),
    edit: b => openCircuitForm(store, store.get('circuits', b.dataset.id), draw),
    archive: b => {
      const c = store.get('circuits', b.dataset.id);
      store.saveCircuit({ id: c.id, archived: !c.archived });
      toast(c.archived ? `${c.name} restored.` : `${c.name} archived. Its hours stay in all totals and reports.`);
      draw();
    },
    del: async b => {
      const c = store.get('circuits', b.dataset.id);
      if (!await confirmDialog({ title: `Delete ${c.name}?`, message: 'Only circuits with no time or productivity records can be deleted. Use Archive to hide a circuit you are finished with.', confirmLabel: 'Delete', danger: true })) return;
      const r = store.deleteCircuit(c.id);
      if (!r.ok) toast(r.errors[0], { type: 'error' }); else { toast('Circuit deleted.'); draw(); }
    },
    detail: b => circuitDetail(store, b.dataset.id, draw),
  });

  draw();
  if (ctx.params.new) openCircuitForm(store, {}, draw);
}

function circuitDetail(store, id, after) {
  const s = store.state;
  const c = store.get('circuits', id);
  const st = circuitStats(c, s.entries, s.productivity);
  const list = s.entries.filter(e => e.circuitId === id).sort((a, b) => a.date.localeCompare(b.date));
  modal({
    title: circuitLabel(c),
    wide: true,
    content: html`<div class="grid grid-4" style="margin-bottom:14px">
        <div><div class="stat-label">Actual hours</div><div class="stat-value">${fmtH(st.actualCH)}</div><div class="stat-sub">${st.daysWorked} day(s) worked</div></div>
        <div><div class="stat-label">Tracker hours</div><div class="stat-value">${fmtH(st.tracker.trackerCH)}</div><div class="stat-sub">${st.tracker.note}</div></div>
        <div><div class="stat-label">Difference</div><div class="stat-value" style="font-size:22px">${diffCell(st.tracker.diffCH, st.tracker.diffPct)}</div><div class="stat-sub">Tracker − actual (compared)</div></div>
        <div><div class="stat-label">Images / hour</div><div class="stat-value">${st.iph !== null ? st.iph.toFixed(1) : st.iphWorked !== null ? st.iphWorked.toFixed(0) : '—'}</div><div class="stat-sub">${(st.images ?? 0).toLocaleString()} images${st.iph === null && st.iphWorked !== null ? ' ÷ hours worked' : ''}</div></div>
      </div>
      <dl class="dl" style="margin-bottom:14px">${c.inspectionId ? html`<dt>Inspection</dt><dd class="mono">${c.inspectionId}</dd>` : ''}<dt>Findings</dt><dd>${c.findings ?? '—'}${c.tier1 ? html` · <span class="badge red">${c.tier1} Tier 1</span>` : ''}</dd><dt>Project</dt><dd>${c.project || '—'}</dd><dt>DOP</dt><dd>${c.dop || '—'}</dd><dt>Platform</dt><dd>${c.platform || '—'}</dd><dt>Status</dt><dd>${statusBadge(c.status)}</dd>
        <dt>Start / completion</dt><dd>${c.startDate ? fmtDate(c.startDate) : '—'} → ${c.completionDate ? fmtDate(c.completionDate) : '—'}</dd><dt>Notes</dt><dd style="white-space:pre-line;font-weight:400">${c.notes || '—'}</dd></dl>
      <h3 style="margin-bottom:8px">Hours by date worked</h3>
      ${list.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Date</th><th class="num">Hours</th><th class="num">Daily tracker</th><th>Source</th><th>Notes</th><th></th></tr></thead><tbody>
        ${list.map(e => html`<tr><td>${fmtDate(e.date, { withDow: true })}</td><td class="num">${fmtH(e.hoursCH)}</td><td class="num">${trackerCell(e)}</td><td>${e.source}</td><td class="small">${e.notes}</td><td class="actions"><button class="icon-btn" data-edit="${e.id}" aria-label="Edit entry">${icon('edit')}</button></td></tr>`)}
        <tr class="total"><td>Total</td><td class="num">${fmtH(st.actualCH)}</td><td class="num">${fmtH(st.tracker.daily.ch)}</td><td colspan="3"></td></tr></tbody></table></div>` : html`<p class="muted">No hours recorded yet.</p>`}
      <div class="form-actions"><button class="btn" data-editc>${icon('edit')} Edit circuit</button><button class="btn btn-primary" data-close>Close</button></div>`,
    onMount: (mel, close) => {
      mel.querySelector('[data-editc]').onclick = () => { close(); openCircuitForm(store, c, after); };
      mel.querySelectorAll('[data-edit]').forEach(b => { b.onclick = () => { close(); openEntryModal(store, store.get('entries', b.dataset.edit), { onSaved: after }); }; });
    },
  });
}
