import { html, icon, setHTML, onActions, toast, options, downloadBlob, XLSX_MIME } from '../ui/dom.js';
import { fmtH, sumCH } from '../core/hours.js';
import { todayISO, weekEnding, fmtUS, addDays, fmtWeek, isISODate, DOW_SHORT, dow } from '../core/dates.js';
import { entriesBetween, circuitTracker, circuitStats, productivityBy, imagesPerHour, weekSummary, hoursBy } from '../core/calc.js';
import { buildWorkbook, buildCSV } from '../core/excel.js';
import { circuitOptions, circuitById } from './shared.js';
import { timesheetSpecs } from './timesheet.js';

const TYPES = [
  { value: 'daily', label: 'Daily activity report' },
  { value: 'weekly', label: 'Weekly timesheet report' },
  { value: 'monthly', label: 'Monthly hours report' },
  { value: 'completion', label: 'Circuit completion report' },
  { value: 'productivity', label: 'Productivity report' },
  { value: 'tracker', label: 'Tracker comparison report' },
];

export default function reportsView(el, ctx) {
  const { store } = ctx;
  const today = todayISO();
  const f = {
    type: TYPES.some(t => t.value === ctx.params.type) ? ctx.params.type : 'daily',
    from: addDays(today, -30), to: today, circuit: '',
  };

  const draw = () => {
    const s = store.state;
    const spec = buildReport(s, f);
    setHTML(el, html`<section class="card no-print" style="margin-bottom:16px">
      <div class="form-grid">
        <label class="field span-2">Report<select id="r-type">${options(TYPES, f.type)}</select></label>
        <label class="field">From<input type="date" id="r-from" value="${f.from}"></label>
        <label class="field">To<input type="date" id="r-to" value="${f.to}"></label>
        <label class="field span-2">Circuit<select id="r-circuit">${options(circuitOptions(s, f.circuit, { includeArchived: true }), f.circuit, { placeholder: 'All circuits' })}</select></label>
      </div>
      <div class="form-actions">
        <div class="chips" style="margin-right:auto">
          <button class="chip" data-action="range" data-r="week">This week</button><button class="chip" data-action="range" data-r="lastweek">Last week</button>
          <button class="chip" data-action="range" data-r="month">This month</button><button class="chip" data-action="range" data-r="lastmonth">Last month</button><button class="chip" data-action="range" data-r="all">All time</button>
        </div>
        <button class="btn" data-action="xlsx">${icon('download')} Excel</button><button class="btn" data-action="csv">${icon('download')} CSV</button><button class="btn" data-action="print">${icon('print')} Print</button>
      </div>
    </section>
    <section class="card">
      <div class="card-head"><h2>${spec.title}</h2><span class="muted">${spec.subtitle}</span></div>
      ${spec.note ? html`<p class="small muted">${spec.note}</p>` : ''}
      <div class="table-wrap"><table class="table stack"><thead><tr>${spec.columns.map(c => html`<th class="${isNum(c) ? 'num' : ''}">${c.header}</th>`)}</tr></thead><tbody>
        ${spec.rows.length ? spec.rows.map(r => html`<tr class="${r.__bold ? 'total' : ''}">${spec.columns.map((c, i) => html`<td class="${isNum(c) ? 'num' : ''} ${c.type === 'text' ? 'mono' : ''} ${i === 0 ? 'cell-title' : ''}" data-label="${c.header}">${show(r[c.key], c)}</td>`)}</tr>`) : html`<tr><td class="empty" colspan="${spec.columns.length}">No data for these filters.</td></tr>`}
        ${spec.totals && spec.rows.length ? html`<tr class="total">${spec.columns.map((c, i) => html`<td class="${isNum(c) ? 'num' : ''} ${i === 0 ? 'cell-title' : ''}" data-label="${c.header}">${show(spec.totals[c.key], c)}</td>`)}</tr>` : ''}
      </tbody></table></div>
    </section>`);
    el.querySelector('#r-type').onchange = e => { f.type = e.target.value; draw(); };
    el.querySelector('#r-from').onchange = e => { if (isISODate(e.target.value)) { f.from = e.target.value; draw(); } };
    el.querySelector('#r-to').onchange = e => { if (isISODate(e.target.value)) { f.to = e.target.value; draw(); } };
    el.querySelector('#r-circuit').onchange = e => { f.circuit = e.target.value; draw(); };
  };

  onActions(el, {
    range: b => {
      const set = store.state.settings; const we = weekEnding(today, set.weekEndDow);
      const [y, m] = today.split('-').map(Number);
      const firstOf = (yy, mm) => `${yy}-${String(mm).padStart(2, '0')}-01`;
      const r = b.dataset.r;
      if (r === 'week') { f.from = addDays(we, -6); f.to = we; }
      if (r === 'lastweek') { f.from = addDays(we, -13); f.to = addDays(we, -7); }
      if (r === 'month') { f.from = firstOf(y, m); f.to = addDays(m === 12 ? firstOf(y + 1, 1) : firstOf(y, m + 1), -1); }
      if (r === 'lastmonth') { const py = m === 1 ? y - 1 : y; const pm = m === 1 ? 12 : m - 1; f.from = firstOf(py, pm); f.to = addDays(firstOf(y, m), -1); }
      if (r === 'all') { const ds = store.state.entries.map(e => e.date).sort(); f.from = ds[0] || today; f.to = ds[ds.length - 1] || today; }
      draw();
    },
    print: () => window.print(),
    csv: () => { const spec = buildReport(store.state, f); downloadBlob(new Blob([buildCSV(spec)], { type: 'text/csv' }), `${spec.file}.csv`); toast('CSV downloaded.'); },
    xlsx: async () => {
      if (!window.ExcelJS) return toast('Excel library not loaded.', { type: 'error' });
      const spec = buildReport(store.state, f);
      const buf = await buildWorkbook(window.ExcelJS, spec.sheets || [{ name: spec.title.slice(0, 31), title: spec.title, subtitle: spec.subtitle, columns: spec.columns, rows: spec.rows, totals: spec.totals }]);
      downloadBlob(new Blob([buf], { type: XLSX_MIME }), `${spec.file}.xlsx`); toast('Excel report downloaded.');
    },
  });
  draw();
}

const isNum = c => ['hours', 'number', 'percent'].includes(c.type);
function show(v, c) {
  if (v === null || v === undefined || v === '') return c.type === 'hours' ? '—' : '';
  if (c.type === 'hours') return fmtH(v);
  if (c.type === 'date') return fmtUS(v);
  if (c.type === 'percent') return `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;
  return v;
}

function buildReport(s, f) {
  const inRange = entriesBetween(s.entries, f.from, f.to).filter(e => !f.circuit || e.circuitId === f.circuit);
  const cname = id => circuitById(s, id);
  const subtitle = `${fmtUS(f.from)} – ${fmtUS(f.to)}${f.circuit ? ' · ' + (cname(f.circuit)?.name || '') : ''}`;
  const base = { subtitle, file: `CircuitTrack ${f.type} ${f.from} to ${f.to}` };

  if (f.type === 'daily') {
    const rows = [...inRange].sort((a, b) => a.date.localeCompare(b.date) || (cname(a.circuitId)?.name || '').localeCompare(cname(b.circuitId)?.name || ''))
      .map(e => { const c = cname(e.circuitId); return { date: e.date, day: DOW_SHORT[dow(e.date)], project: c?.project, circuit: c?.name, number: c?.number, dop: c?.dop, platform: e.platform || c?.platform, hours: e.hoursCH, tracker: e.trackerCH, notes: e.notes }; });
    const days = new Set(inRange.map(e => e.date)).size;
    return { ...base, title: 'Daily activity report', note: `${days} day(s) worked · blank tracker hours are not counted.`,
      columns: [{ header: 'Date', key: 'date', type: 'date' }, { header: 'Day', key: 'day' }, { header: 'Project', key: 'project', width: 18 }, { header: 'Circuit', key: 'circuit', width: 20 }, { header: 'Circuit #', key: 'number', type: 'text' }, { header: 'DOP', key: 'dop', type: 'text' }, { header: 'Platform', key: 'platform' }, { header: 'Hours', key: 'hours', type: 'hours' }, { header: 'Tracker', key: 'tracker', type: 'hours' }, { header: 'Notes', key: 'notes', width: 30 }],
      rows, totals: { date: null, circuit: 'Total', hours: sumCH(inRange.map(e => e.hoursCH)), tracker: sumCH(inRange.map(e => e.trackerCH)) } };
  }
  if (f.type === 'weekly') {
    const weeks = [...new Set(inRange.map(e => weekEnding(e.date, s.settings.weekEndDow)))].sort();
    const rows = weeks.map(we => {
      const w = weekSummary(inRange, we, s.settings);
      return { we, range: fmtWeek(we), hours: w.totalCH, expected: w.expectedCH, diff: w.totalCH - w.expectedCH, tracker: w.tracker.ch, circuits: w.circuitIds.length, days: w.days.filter(d => d.entries.length).length, flags: [w.missingDays.length ? `${w.missingDays.length} missing` : '', w.offStandardDays.length ? `${w.offStandardDays.length} off-standard` : ''].filter(Boolean).join(', ') };
    });
    const latest = weeks[weeks.length - 1];
    return { ...base, title: 'Weekly timesheet report', note: 'Excel export includes the full Fieldglass-style timesheet for the latest week in range.',
      columns: [{ header: 'Week ending', key: 'we', type: 'date' }, { header: 'Week', key: 'range', width: 22 }, { header: 'Days worked', key: 'days', type: 'number' }, { header: 'Circuits', key: 'circuits', type: 'number' }, { header: 'Hours', key: 'hours', type: 'hours' }, { header: 'Expected', key: 'expected', type: 'hours' }, { header: '± Expected', key: 'diff', type: 'hours' }, { header: 'Tracker (daily)', key: 'tracker', type: 'hours' }, { header: 'Flags', key: 'flags', width: 26 }],
      rows, totals: { we: null, range: 'Total', hours: sumCH(rows.map(r => r.hours)) },
      sheets: latest ? [{ name: 'Weekly summary', title: 'Weekly timesheet report', subtitle, columns: [{ header: 'Week ending', key: 'we', type: 'date' }, { header: 'Week', key: 'range', width: 22 }, { header: 'Days worked', key: 'days' }, { header: 'Circuits', key: 'circuits' }, { header: 'Hours', key: 'hours', type: 'hours' }, { header: 'Expected', key: 'expected', type: 'hours' }, { header: '± Expected', key: 'diff', type: 'hours' }, { header: 'Tracker (daily)', key: 'tracker', type: 'hours' }, { header: 'Flags', key: 'flags', width: 26 }], rows }, ...timesheetSpecs(s, latest)] : null };
  }
  if (f.type === 'monthly') {
    const byMonth = new Map();
    for (const e of inRange) { const k = e.date.slice(0, 7); if (!byMonth.has(k)) byMonth.set(k, []); byMonth.get(k).push(e); }
    const rows = [...byMonth].sort().map(([k, list]) => ({ month: k, hours: sumCH(list.map(e => e.hoursCH)), days: new Set(list.map(e => e.date)).size, circuits: new Set(list.map(e => e.circuitId)).size, avg: null, tracker: sumCH(list.map(e => e.trackerCH)) }))
      .map(r => ({ ...r, avg: r.days ? Math.round(r.hours / r.days) : null }));
    const byC = [...hoursBy(inRange, e => e.circuitId)].sort((a, b) => b[1] - a[1]).map(([id, ch]) => ({ month: '', circuit: cname(id)?.name, hours: ch }));
    return { ...base, title: 'Monthly hours report', note: 'Average is hours per day worked.',
      columns: [{ header: 'Month', key: 'month' }, { header: 'Days worked', key: 'days', type: 'number' }, { header: 'Circuits', key: 'circuits', type: 'number' }, { header: 'Hours', key: 'hours', type: 'hours' }, { header: 'Avg / day', key: 'avg', type: 'hours' }, { header: 'Tracker (daily)', key: 'tracker', type: 'hours' }],
      rows, totals: { month: 'Total', hours: sumCH(rows.map(r => r.hours)), days: rows.reduce((a, r) => a + r.days, 0) },
      sheets: [{ name: 'By month', title: 'Monthly hours report', subtitle, columns: [{ header: 'Month', key: 'month' }, { header: 'Days worked', key: 'days' }, { header: 'Circuits', key: 'circuits' }, { header: 'Hours', key: 'hours', type: 'hours' }, { header: 'Avg / day', key: 'avg', type: 'hours' }, { header: 'Tracker (daily)', key: 'tracker', type: 'hours' }], rows },
        { name: 'By circuit', columns: [{ header: 'Circuit', key: 'circuit', width: 22 }, { header: 'Hours', key: 'hours', type: 'hours' }], rows: byC }] };
  }
  if (f.type === 'completion') {
    const list = s.circuits.filter(c => (!f.circuit || c.id === f.circuit) && ((c.completionDate && c.completionDate >= f.from && c.completionDate <= f.to) || (!c.completionDate && inRange.some(e => e.circuitId === c.id))));
    const rows = list.map(c => { const st = circuitStats(c, s.entries, s.productivity); return { circuit: c.name, number: c.number, dop: c.dop, project: c.project, status: c.status, start: c.startDate || st.firstDate, first: st.firstDate, last: st.lastDate, done: c.completionDate, days: st.daysWorked, hours: st.actualCH, tracker: st.tracker.trackerCH, images: st.images, ecc: c.inspectionId, findings: c.findings, tier1: c.tier1 }; })
      .sort((a, b) => (a.done || '9999').localeCompare(b.done || '9999'));
    return { ...base, title: 'Circuit completion report', note: 'Circuits completed in the range, plus circuits worked in the range that are not completed. Hours are all-time totals for each circuit, recorded on the dates actually worked.',
      columns: [{ header: 'Circuit', key: 'circuit', width: 20 }, { header: 'Circuit #', key: 'number', type: 'text' }, { header: 'DOP', key: 'dop', type: 'text' }, { header: 'Project', key: 'project' }, { header: 'Status', key: 'status' }, { header: 'First worked', key: 'first', type: 'date' }, { header: 'Last worked', key: 'last', type: 'date' }, { header: 'Completed', key: 'done', type: 'date' }, { header: 'Days', key: 'days', type: 'number' }, { header: 'Actual h', key: 'hours', type: 'hours' }, { header: 'Tracker h', key: 'tracker', type: 'hours' }, { header: 'Images', key: 'images', type: 'number' }, { header: 'Inspection', key: 'ecc', type: 'text' }, { header: 'Findings', key: 'findings', type: 'number' }, { header: 'Tier 1', key: 'tier1', type: 'number' }],
      rows, totals: { circuit: 'Total', hours: sumCH(rows.map(r => r.hours)) } };
  }
  if (f.type === 'productivity') {
    const recs = s.productivity.filter(r => r.date >= f.from && r.date <= f.to && (!f.circuit || r.circuitId === f.circuit));
    const rows = productivityBy(recs, r => `${r.date}|${r.circuitId}|${r.platform}`).sort((a, b) => a.key.localeCompare(b.key))
      .map(g => { const [date, cid, platform] = g.key.split('|'); return { date, circuit: cname(cid)?.name || '—', platform, images: g.images, review: g.reviewCH, iph: g.iph === null ? null : Math.round(g.iph * 10) / 10 }; });
    const tot = { images: recs.reduce((a, r) => a + r.images, 0), review: sumCH(recs.map(r => r.reviewCH)) };
    const bench = s.settings.benchmarkIPH;
    return { ...base, title: 'Productivity report', note: `Images per hour = images ÷ review hours (review time is recorded separately from timesheet hours).${bench ? ` Benchmark: ${bench} img/h.` : ''}`,
      columns: [{ header: 'Date', key: 'date', type: 'date' }, { header: 'Circuit', key: 'circuit', width: 20 }, { header: 'Platform', key: 'platform' }, { header: 'Images', key: 'images', type: 'number' }, { header: 'Review h', key: 'review', type: 'hours' }, { header: 'Images / h', key: 'iph', type: 'number' }],
      rows, totals: { date: null, circuit: 'Total', ...tot, iph: imagesPerHour(tot.images, tot.review) === null ? null : Math.round(imagesPerHour(tot.images, tot.review) * 10) / 10 } };
  }
  // tracker comparison
  const ids = [...new Set(inRange.map(e => e.circuitId))];
  const rows = ids.map(id => {
    const c = cname(id);
    // A cumulative value covers the whole circuit, so compare it with all-time actual hours.
    const t = c?.trackerCumCH != null ? circuitTracker(c, s.entries) : circuitTracker(c, inRange);
    return { circuit: c?.name, number: c?.number, kind: t.kind === 'cumulative' ? 'Cumulative' : t.kind === 'daily' ? 'Daily' : t.kind === 'daily-partial' ? 'Daily (partial)' : 'None', actual: t.actualCH, compared: t.trackerCH === null ? null : t.compareActualCH, tracker: t.trackerCH, diff: t.diffCH, pct: t.diffPct, note: t.note };
  }).sort((a, b) => (a.circuit || '').localeCompare(b.circuit || ''));
  return { ...base, title: 'Tracker comparison report', note: 'Actual and tracker hours are different measurements. Missing tracker hours are shown as — and never treated as zero. Cumulative values are whole-circuit totals, so those rows compare against all-time actual hours.',
    columns: [{ header: 'Circuit', key: 'circuit', width: 20 }, { header: 'Circuit #', key: 'number', type: 'text' }, { header: 'Tracker type', key: 'kind' }, { header: 'Actual h', key: 'actual', type: 'hours' }, { header: 'Actual compared', key: 'compared', type: 'hours' }, { header: 'Tracker h', key: 'tracker', type: 'hours' }, { header: 'Difference', key: 'diff', type: 'hours' }, { header: '% diff', key: 'pct', type: 'percent' }, { header: 'Note', key: 'note', width: 40 }],
    rows };
}
