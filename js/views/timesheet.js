import { html, icon, setHTML, onActions, modal, toast, downloadBlob, XLSX_MIME, options } from '../ui/dom.js';
import { fmtH, toCH, sumCH } from '../core/hours.js';
import { todayISO, weekEnding, fmtDate, fmtWeek, addDays, isISODate, DOW_LONG, dow, fmtUS } from '../core/dates.js';
import { weekSummary, weeksWithEntries, hoursBy } from '../core/calc.js';
import { entryDupKey } from '../core/model.js';
import { buildWorkbook, buildCSV } from '../core/excel.js';
import { circuitById, trackerCell, openEntryModal, deleteEntryWithUndo, sampleBadge } from './shared.js';

export default function timesheetView(el, ctx) {
  const { store } = ctx;
  const endDow = () => store.state.settings.weekEndDow;
  let we = isISODate(ctx.params.we) ? weekEnding(ctx.params.we, endDow()) : weekEnding(todayISO(), endDow());

  const draw = () => {
    const s = store.state; const set = s.settings;
    const w = weekSummary(s.entries, we, set);
    const weeks = [...new Set([weekEnding(todayISO(), endDow()), we, ...weeksWithEntries(s.entries, endDow())])].sort().reverse();
    const issues = collectIssues(s, w);
    const today = todayISO();

    setHTML(el, html`
      <div class="card no-print" style="margin-bottom:16px">
        <div class="week-nav">
          <button class="btn" data-action="prev" aria-label="Previous week">${icon('chevL')}</button>
          <select id="week-select" aria-label="Select workweek">${options(weeks.map(x => ({ value: x, label: `${fmtWeek(x)}${x === weekEnding(today, endDow()) ? ' (this week)' : ''}` })), we)}</select>
          <button class="btn" data-action="next" aria-label="Next week">${icon('chevR')}</button>
          <button class="btn btn-subtle" data-action="thisWeek">This week</button>
          <span style="flex:1" class="hide-m"></span>
          <div class="btn-group export-row">
          <button class="btn" data-action="summary">${icon('report')} Weekly summary</button>
          <button class="btn" data-action="xlsx">${icon('download')} Excel</button>
          <button class="btn" data-action="csv">${icon('download')} CSV</button>
          <button class="btn" data-action="print">${icon('print')} Print</button>
          </div>
        </div>
      </div>

      <div class="print-only"><h2>Weekly Timesheet – Week ending ${fmtDate(we, { long: true })}</h2><p>${fmtWeek(we)} · Total ${fmtH(w.totalCH)} hours</p></div>

      <div class="grid grid-4 stat-grid no-print" style="margin-bottom:16px">
        <div class="card"><div class="stat-label">Weekly total</div><div class="stat-value">${fmtH(w.totalCH)}<small> h</small></div><div class="stat-sub">Expected ${fmtH(w.expectedCH)} h${w.expectedCH !== set.standardWeekCH ? ` (${w.offDays.length} day${w.offDays.length === 1 ? '' : 's'} off)` : ''}</div></div>
        <div class="card"><div class="stat-label">${w.overCH ? 'Over expected' : 'Remaining to expected'}</div><div class="stat-value">${fmtH(w.overCH || w.remainingCH)}<small> h</small></div><div class="stat-sub">${w.circuitIds.length} circuit${w.circuitIds.length === 1 ? '' : 's'} · ${w.entries.length} entr${w.entries.length === 1 ? 'y' : 'ies'}</div></div>
        <div class="card"><div class="stat-label">Tracker hours (daily values)</div><div class="stat-value">${fmtH(w.tracker.ch)}<small> h</small></div><div class="stat-sub">${w.tracker.recorded} recorded · ${w.tracker.pending} pending · ${w.tracker.unavailable} none · ${w.tracker.missing} blank${w.tracker.circuit ? ` · ${w.tracker.circuit} as circuit total` : ''}</div></div>
        <div class="card"><div class="stat-label">Items to review</div><div class="stat-value">${issues.length}</div><div class="stat-sub">${issues.length ? 'See list below' : 'Nothing flagged'}</div></div>
      </div>

      ${issues.length ? html`<div class="banner warn no-print">${icon('warn')}<div><b>Review before submitting to Fieldglass</b> – hours are never changed automatically.<ul style="margin:6px 0 0;padding-left:18px">${issues.map(i => html`<li>${i}</li>`)}</ul></div></div>` : ''}

      <section class="card">
        <div class="table-wrap"><table class="table ts-table stack">
          <thead><tr><th class="hide-m">Date</th><th class="hide-m">WE</th><th class="hide-m">Project</th><th>Circuit</th><th>Circuit #</th><th>DOP</th><th class="num">Hours</th><th class="num">Tracker</th><th class="num">Daily total</th><th class="no-print"></th></tr></thead>
          <tbody>
          ${w.days.map(d => {
            const st = d.status; const dayCls = st === 'none' ? '' : st;
            const head = html`<tr class="day-head"><td colspan="8">${DOW_LONG[dow(d.date)]}, ${fmtDate(d.date)} ${d.dayOff ? html`<span class="badge blue">${d.dayOff.label}</span><button class="btn btn-subtle btn-sm no-print" data-action="unoff" data-date="${d.date}" aria-label="Remove day off">${icon('x')}</button>` : ''}${d.beforeStart && !d.entries.length ? html`<span class="badge">Before start date</span>` : ''}${d.issues.includes('missing') && d.date <= today ? html`<span class="badge amber">No entries</span><button class="btn btn-subtle btn-sm no-print" data-action="dayoff" data-date="${d.date}">Mark day off</button>` : ''}${d.issues.includes('under') ? html`<span class="badge amber">Under ${fmtH(set.standardDayCH)}</span>` : ''}${d.issues.includes('over') ? html`<span class="badge purple">Over ${fmtH(set.standardDayCH)}</span>` : ''}</td>
              <td class="num ts-day-total ${dayCls}">${d.entries.length ? fmtH(d.totalCH) : '—'}</td><td class="actions no-print"><button class="icon-btn" data-action="add" data-date="${d.date}" aria-label="Add entry on ${fmtDate(d.date)}">${icon('plus')}</button></td></tr>`;
            const rows = d.entries.map(e => {
              const c = circuitById(s, e.circuitId);
              const flagged = (e.flags && e.flags.length) || (e.importRaw?.we && false);
              return html`<tr>
                <td class="hide-m">${fmtUS(e.date)}</td><td class="hide-m">${fmtUS(we)}</td><td class="hide-m">${c?.project || ''}</td>
                <td class="cell-title" data-label="Circuit">${c?.name || '(deleted)'}${sampleBadge(e)}${e.source === 'timer' ? html` <span class="badge blue">Timer</span>` : ''}${flagged ? html` <span class="row-flag" title="${e.flags.join('\n')}">${icon('warn')}</span>` : ''}</td>
                <td class="mono" data-label="Circuit #">${c?.number || '—'}</td><td class="mono" data-label="DOP">${c?.dop || '—'}</td>
                <td class="num" data-label="Hours"><input class="inline-hours" data-field="hours" data-id="${e.id}" data-key="h_${e.id}" value="${fmtH(e.hoursCH)}" inputmode="decimal" aria-label="Hours for ${c?.name} on ${fmtDate(e.date)}"></td>
                <td class="num" data-label="Tracker"><input class="inline-hours" data-field="tracker" data-id="${e.id}" data-key="t_${e.id}" value="${e.trackerCH != null ? fmtH(e.trackerCH) : ''}" placeholder="${e.trackerStatus === 'pending' ? 'pending' : e.trackerStatus === 'unavailable' ? 'none' : e.trackerStatus === 'circuit' ? 'circuit total' : '—'}" inputmode="decimal" aria-label="Tracker hours for ${c?.name} on ${fmtDate(e.date)}"></td>
                <td class="hide-m"></td>
                <td class="actions no-print"><button class="icon-btn" data-action="edit" data-id="${e.id}" aria-label="Edit entry">${icon('edit')}</button><button class="icon-btn danger" data-action="del" data-id="${e.id}" aria-label="Delete entry">${icon('trash')}</button></td></tr>`;
            });
            return html`${head}${rows}`;
          })}
          <tr class="total"><td colspan="6" class="cell-title">Weekly total · ${fmtWeek(we)}</td><td class="num" data-label="Hours">${fmtH(w.totalCH)}</td><td class="num" data-label="Tracker">${fmtH(w.tracker.ch)}${w.tracker.complete || !w.tracker.total ? '' : '*'}</td><td class="num hide-m">${fmtH(w.totalCH)}</td><td class="no-print hide-m"></td></tr>
          </tbody></table></div>
        ${w.tracker.total && !w.tracker.complete ? html`<p class="small muted" style="margin-top:8px">* Tracker total covers only entries with a recorded daily value. Blank or pending tracker hours are not counted as zero.</p>` : ''}
      </section>`);

    el.querySelector('#week-select').addEventListener('change', e => { we = e.target.value; draw(); });
  };

  // Inline edits: save on change, re-render after focus has moved.
  el.addEventListener('change', e => {
    const inp = e.target.closest('input.inline-hours');
    if (!inp) return;
    const entry = store.get('entries', inp.dataset.id);
    const v = toCH(inp.value);
    let res;
    if (inp.dataset.field === 'hours') {
      if (v === null || Number.isNaN(v)) { toast('Enter hours as a number, e.g. 1.59.', { type: 'error' }); inp.value = fmtH(entry.hoursCH); return; }
      res = store.saveEntry({ id: entry.id, hoursCH: v }, { allowDuplicate: true });
    } else {
      if (Number.isNaN(v)) { toast('Tracker hours must be a number, or leave blank.', { type: 'error' }); inp.value = entry.trackerCH != null ? fmtH(entry.trackerCH) : ''; return; }
      res = store.saveEntry({ id: entry.id, trackerCH: v, trackerStatus: v === null ? (entry.trackerStatus === 'recorded' ? 'missing' : entry.trackerStatus) : 'recorded' }, { allowDuplicate: true });
    }
    if (!res.ok) { toast(res.errors.join(' '), { type: 'error' }); return; }
    setTimeout(() => {
      const key = document.activeElement?.dataset?.key;
      const y = window.scrollY;
      draw();
      window.scrollTo(0, y);
      if (key) el.querySelector(`[data-key="${key}"]`)?.focus();
    }, 0);
  });
  el.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input.inline-hours')) e.target.blur(); });

  onActions(el, {
    prev: () => { we = addDays(we, -7); draw(); },
    next: () => { we = addDays(we, 7); draw(); },
    thisWeek: () => { we = weekEnding(todayISO(), endDow()); draw(); },
    add: b => openEntryModal(store, { date: b.dataset.date }, { onSaved: draw }),
    edit: b => openEntryModal(store, store.get('entries', b.dataset.id), { onSaved: draw }),
    del: b => deleteEntryWithUndo(store, b.dataset.id, draw),
    print: () => window.print(),
    dayoff: b => markDayOff(store, b.dataset.date, draw),
    unoff: b => { store.updateSettings({ daysOff: (store.state.settings.daysOff || []).filter(x => x.date !== b.dataset.date) }); toast('Day off removed.'); draw(); },
    summary: () => showSummary(store, we),
    xlsx: async () => {
      if (!window.ExcelJS) return toast('Excel library not loaded.', { type: 'error' });
      const buf = await buildWorkbook(window.ExcelJS, timesheetSpecs(store.state, we));
      downloadBlob(new Blob([buf], { type: XLSX_MIME }), `Timesheet WE ${we}.xlsx`);
      toast('Excel timesheet downloaded.');
    },
    csv: () => {
      const spec = timesheetSpecs(store.state, we)[0];
      downloadBlob(new Blob([buildCSV({ ...spec, rows: spec.rows.filter(r => !r.__bold) })], { type: 'text/csv' }), `Timesheet WE ${we}.csv`);
      toast('CSV downloaded.');
    },
  });

  draw();
}

/** Ask for a label and record a day off (holiday, PTO…). Hours are never changed. */
export function markDayOff(store, date, after) {
  modal({
    title: `Day off · ${fmtDate(date, { withDow: true })}`,
    content: html`<form novalidate><p class="muted small">Days off aren't flagged as missing, and the week's expected hours drop by one standard day.</p>
      <label class="field">What was it?<input name="label" list="off-labels" value="Holiday" autocomplete="off" autofocus></label>
      <datalist id="off-labels">${['Holiday', 'PTO', 'Sick', 'Unpaid day off', ...new Set((store.state.settings.daysOff || []).map(x => x.label))].map(l => html`<option value="${l}">`)}</datalist>
      <div class="form-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn-primary" type="submit">Mark day off</button></div></form>`,
    onMount: (mel, close) => mel.querySelector('form').addEventListener('submit', ev => {
      ev.preventDefault();
      const label = ev.target.elements.label.value.trim() || 'Day off';
      const list = (store.state.settings.daysOff || []).filter(x => x.date !== date);
      store.updateSettings({ daysOff: [...list, { date, label }].sort((a, b) => a.date.localeCompare(b.date)) });
      close(); toast(`${fmtDate(date, { withDow: true })} marked as ${label}.`); after && after();
    }),
  });
}

function collectIssues(s, w) {
  const set = s.settings; const out = [];
  const today = todayISO();
  for (const d of w.days) {
    if (d.issues.includes('missing') && d.date <= today) out.push(`${fmtDate(d.date, { withDow: true })}: no entries`);
    if (d.issues.includes('under')) out.push(`${fmtDate(d.date, { withDow: true })}: ${fmtH(d.totalCH)} h (under ${fmtH(set.standardDayCH)})`);
    if (d.issues.includes('over')) out.push(`${fmtDate(d.date, { withDow: true })}: ${fmtH(d.totalCH)} h (over ${fmtH(set.standardDayCH)})`);
  }
  const keys = new Map();
  for (const e of w.entries) {
    const k = entryDupKey(e);
    keys.set(k, (keys.get(k) || 0) + 1);
    if (e.flags?.length) out.push(`${fmtDate(e.date, { withDow: true })} ${circuitById(s, e.circuitId)?.name}: ${e.flags.join('; ')}`);
  }
  for (const [k, n] of keys) if (n > 1) { const [date, cid, h] = k.split('|'); out.push(`${fmtDate(date, { withDow: true })} ${circuitById(s, cid)?.name}: ${n} identical entries of ${fmtH(Number(h))} h – possible duplicate`); }
  const pairs = new Set();
  for (const e of w.entries) if (e.source === 'timer' && w.entries.some(o => o !== e && o.date === e.date && o.circuitId === e.circuitId && o.source !== 'timer')) pairs.add(`${e.date}|${e.circuitId}`);
  for (const p of pairs) { const [date, cid] = p.split('|'); out.push(`${fmtDate(date, { withDow: true })} ${circuitById(s, cid)?.name}: has both timer and typed hours – check for double counting`); }
  return out;
}

export function timesheetSpecs(s, we) {
  const w = weekSummary(s.entries, we, s.settings);
  const columns = [
    { header: 'Date', key: 'date', type: 'date', width: 12 },
    { header: 'WE', key: 'we', type: 'date', width: 12 },
    { header: 'Project', key: 'project', width: 18 },
    { header: 'Circuit', key: 'circuit', width: 22 },
    { header: 'Circuit #', key: 'number', type: 'text', width: 12 },
    { header: 'DOP', key: 'dop', type: 'text', width: 12 },
    { header: 'Hours', key: 'hours', type: 'hours', width: 9 },
    { header: 'Tracker Hours', key: 'tracker', type: 'hours', width: 13 },
    { header: 'Tracker Status', key: 'trackerStatus', width: 14 },
    { header: 'Platform', key: 'platform', width: 11 },
    { header: 'Daily Total', key: 'dayTotal', type: 'hours', width: 11 },
    { header: 'Notes', key: 'notes', width: 30 },
  ];
  const rows = [];
  for (const d of w.days) {
    d.entries.forEach((e, i) => {
      const c = circuitById(s, e.circuitId);
      rows.push({ date: e.date, we, project: c?.project || '', circuit: c?.name || '', number: c?.number || '', dop: c?.dop || '', hours: e.hoursCH, tracker: e.trackerCH, trackerStatus: e.trackerCH != null ? '' : e.trackerStatus === 'missing' ? '' : e.trackerStatus === 'circuit' ? 'circuit total' : e.trackerStatus, platform: e.platform || c?.platform || '', dayTotal: i === d.entries.length - 1 ? d.totalCH : null, notes: e.notes || '' });
    });
  }
  const totals = { date: null, circuit: 'Weekly Total', hours: w.totalCH, tracker: w.tracker.ch, dayTotal: w.totalCH, notes: w.tracker.total && !w.tracker.complete ? 'Tracker total covers recorded values only' : '' };
  const daily = w.days.map(d => ({ date: d.date, day: DOW_LONG[dow(d.date)], hours: d.entries.length ? d.totalCH : null, circuits: new Set(d.entries.map(e => e.circuitId)).size || null, status: d.dayOff && !d.entries.length ? d.dayOff.label : d.issues.includes('missing') ? 'No entries' : d.status === 'under' ? 'Under' : d.status === 'over' ? 'Over' : d.status === 'exact' ? 'OK' : '' }));
  const byCircuit = [...hoursBy(w.entries, e => e.circuitId)].map(([cid, ch]) => { const c = circuitById(s, cid); return { circuit: c?.name, number: c?.number, dop: c?.dop, project: c?.project, hours: ch }; }).sort((a, b) => b.hours - a.hours);
  return [
    { name: 'Timesheet', title: `Weekly Timesheet – WE ${fmtUS(we)}`, subtitle: `${fmtWeek(we)} · generated by CircuitTrack`, columns, rows, totals },
    { name: 'Daily totals', columns: [{ header: 'Date', key: 'date', type: 'date', width: 12 }, { header: 'Day', key: 'day', width: 12 }, { header: 'Hours', key: 'hours', type: 'hours' }, { header: 'Circuits', key: 'circuits' }, { header: 'Status', key: 'status', width: 14 }], rows: daily, totals: { day: 'Total', hours: w.totalCH } },
    { name: 'By circuit', columns: [{ header: 'Circuit', key: 'circuit', width: 22 }, { header: 'Circuit #', key: 'number', type: 'text' }, { header: 'DOP', key: 'dop', type: 'text' }, { header: 'Project', key: 'project', width: 18 }, { header: 'Hours', key: 'hours', type: 'hours' }], rows: byCircuit, totals: { circuit: 'Total', hours: w.totalCH } },
  ];
}

function showSummary(store, we) {
  const s = store.state;
  const w = weekSummary(s.entries, we, s.settings);
  const byC = [...hoursBy(w.entries, e => e.circuitId)].sort((a, b) => b[1] - a[1]);
  const byP = [...hoursBy(w.entries, e => circuitById(s, e.circuitId)?.project || '(No project)')].sort((a, b) => b[1] - a[1]);
  const text = [
    `Week ending ${fmtUS(we)} (${fmtWeek(we)})`,
    ...w.days.filter(d => d.entries.length).map(d => `${fmtDate(d.date, { withDow: true })}: ${d.entries.map(e => `${circuitById(s, e.circuitId)?.name} ${fmtH(e.hoursCH)}`).join(', ')} = ${fmtH(d.totalCH)}`),
    `Total: ${fmtH(w.totalCH)} h`,
  ].join('\n');
  modal({
    title: `Weekly summary · ${fmtWeek(we)}`,
    wide: true,
    content: html`<div class="grid grid-2">
      <div><h3 style="margin-bottom:8px">By day</h3><table class="table"><tbody>${w.days.map(d => html`<tr><td>${fmtDate(d.date, { withDow: true })}</td><td class="num">${d.entries.length ? fmtH(d.totalCH) : '—'}</td></tr>`)}<tr class="total"><td>Total</td><td class="num">${fmtH(w.totalCH)}</td></tr></tbody></table></div>
      <div><h3 style="margin-bottom:8px">By circuit</h3><table class="table"><tbody>${byC.map(([cid, ch]) => { const c = circuitById(s, cid); return html`<tr><td>${c?.name} <span class="muted small">${c?.number || ''}</span></td><td class="num">${fmtH(ch)}</td></tr>`; })}</tbody></table>
      <h3 style="margin:14px 0 8px">By project</h3><table class="table"><tbody>${byP.map(([p, ch]) => html`<tr><td>${p}</td><td class="num">${fmtH(ch)}</td></tr>`)}</tbody></table></div>
    </div>
    <h3 style="margin:16px 0 8px">Plain-text summary</h3><textarea rows="8" class="mono" readonly>${text}</textarea>
    <div class="form-actions"><button class="btn" data-copy>${icon('copy')} Copy text</button><button class="btn btn-primary" data-close>Done</button></div>`,
    onMount: mel => {
      mel.querySelector('[data-copy]').onclick = async () => {
        try { await navigator.clipboard.writeText(text); toast('Summary copied.'); } catch { mel.querySelector('textarea').select(); toast('Press Ctrl+C to copy.', { type: 'info' }); }
      };
    },
  });
}
