import { html, icon, setHTML, onActions, toast, dataTable, options, formData, showErrors, confirmDialog, modal } from '../ui/dom.js';
import { chart, palette, refLinePlugin } from '../ui/charts.js';
import { fmtH, toCH, sumCH, chToNumber } from '../core/hours.js';
import { todayISO, weekEnding, weekStart, fmtDate, fmtUS, addDays } from '../core/dates.js';
import { productivityBy, imagesPerHour } from '../core/calc.js';
import { PLATFORMS, circuitLabel } from '../core/model.js';
import { circuitOptions, circuitById, sampleBadge } from './shared.js';

export default function productivityView(el, ctx) {
  const { store } = ctx;

  const draw = () => {
    const s = store.state; const set = s.settings;
    const today = todayISO(); const we = weekEnding(today, set.weekEndDow);
    const sum = recs => ({ images: recs.reduce((a, r) => a + r.images, 0), reviewCH: sumCH(recs.map(r => r.reviewCH)) });
    const tday = sum(s.productivity.filter(r => r.date === today));
    const twk = sum(s.productivity.filter(r => r.date >= weekStart(we) && r.date <= we));
    const all = sum(s.productivity);
    const iph = x => imagesPerHour(x.images, x.reviewCH);
    const bench = set.benchmarkIPH;
    const vs = v => v === null || !bench ? '' : html`<span class="${v >= bench ? 'pos' : 'neg'}">${v >= bench ? '+' : ''}${((v - bench) / bench * 100).toFixed(1)}% vs benchmark</span>`;

    setHTML(el, html`
      <div class="grid grid-4" style="margin-bottom:16px">
        ${[['Today', tday], ['This week', twk], ['All time', all]].map(([l, x]) => html`<div class="card"><div class="stat-label">${l}</div><div class="stat-value">${iph(x) === null ? '—' : iph(x).toFixed(1)}<small> img/h</small></div><div class="stat-sub">${x.images.toLocaleString()} images · ${fmtH(x.reviewCH)} h review ${vs(iph(x))}</div></div>`)}
        <div class="card"><div class="stat-label">Personal benchmark</div><form id="bench-form" class="btn-group" style="margin-top:6px"><input id="bench" inputmode="decimal" value="${bench ?? ''}" placeholder="img/h" style="width:100px" aria-label="Benchmark images per hour"><button class="btn btn-sm" type="submit">Set</button></form><div class="stat-sub">Your target images per hour. Shown on charts.</div></div>
      </div>
      <div class="split">
        <section class="card"><div class="card-head"><h2>${icon('image')} Record review productivity</h2></div>
          <form id="prod-form" novalidate><div class="form-grid">
            <label class="field">Date<input type="date" name="date" value="${today}"></label>
            <label class="field span-2">Circuit<select name="circuitId">${options(circuitOptions(s), '', { placeholder: 'Select a circuit…' })}</select></label>
            <label class="field">Platform<select name="platform">${options(PLATFORMS, set.defaultPlatform, { placeholder: '—' })}</select></label>
            <label class="field">Images reviewed<input name="images" inputmode="numeric" placeholder="0"></label>
            <label class="field">Review time (hours)<input name="review" inputmode="decimal" placeholder="e.g. 2.50 or 2:30"><span class="hint">Separate from timesheet hours</span></label>
            <label class="field span-all">Notes<input name="notes"></label>
          </div><div class="form-actions"><span class="small muted" id="iph-preview" style="margin-right:auto;align-self:center"></span><button class="btn btn-primary" type="submit">${icon('check')} Save</button></div></form>
        </section>
        <section class="card"><div class="card-head"><h3>Images per hour · last 30 days</h3></div><div class="chart-box"><canvas id="c-trend"></canvas></div></section>
      </div>
      <div class="grid grid-3" style="margin-top:16px">
        <section class="card"><div class="card-head"><h3>Weekly</h3></div><div class="chart-box sm"><canvas id="c-week"></canvas></div></section>
        <section class="card"><div class="card-head"><h3>By circuit</h3></div><div class="chart-box sm"><canvas id="c-circuit"></canvas></div></section>
        <section class="card"><div class="card-head"><h3>By platform</h3></div><div class="chart-box sm"><canvas id="c-platform"></canvas></div></section>
      </div>
      <section class="card" style="margin-top:16px"><div class="card-head"><h3>Records</h3></div><div id="tbl"></div></section>`);

    const form = el.querySelector('#prod-form');
    const prev = el.querySelector('#iph-preview');
    form.addEventListener('input', () => {
      const d = formData(form); const r = toCH(d.review); const n = Number(d.images);
      const v = d.images && r > 0 && Number.isInteger(n) ? imagesPerHour(n, r) : null;
      prev.textContent = v === null ? '' : `= ${v.toFixed(1)} images per hour`;
    });
    form.elements.circuitId.addEventListener('change', () => { const c = circuitById(store.state, form.elements.circuitId.value); if (c?.platform) form.elements.platform.value = c.platform; });
    form.addEventListener('submit', ev => {
      ev.preventDefault();
      const d = formData(form);
      const res = store.saveProductivity({ date: d.date, circuitId: d.circuitId, platform: d.platform, images: d.images.trim() === '' ? NaN : Number(d.images), reviewCH: toCH(d.review), notes: d.notes });
      if (!res.ok) return showErrors(form, res.errors);
      toast(`Saved: ${imagesPerHour(res.record.images, res.record.reviewCH).toFixed(1)} images per hour.`);
      draw();
    });
    el.querySelector('#bench-form').addEventListener('submit', ev => {
      ev.preventDefault();
      const v = el.querySelector('#bench').value.trim();
      const n = v === '' ? null : Number(v);
      if (n !== null && !(n > 0)) return toast('Benchmark must be a positive number.', { type: 'error' });
      store.updateSettings({ benchmarkIPH: n }); toast(n ? `Benchmark set to ${n} images/hour.` : 'Benchmark cleared.'); draw();
    });

    dataTable(el.querySelector('#tbl'), {
      rows: s.productivity,
      initialSort: { key: 'date', dir: 'desc' },
      searchText: r => `${circuitById(s, r.circuitId)?.name || ''} ${r.platform} ${r.notes}`,
      empty: 'No productivity records yet.',
      columns: [
        { key: 'date', title: true, label: 'Date', sort: r => r.date, render: r => fmtUS(r.date) },
        { key: 'circuit', label: 'Circuit', sort: r => circuitById(s, r.circuitId)?.name, render: r => html`${r.circuitId ? circuitLabel(circuitById(s, r.circuitId)) : '—'}${sampleBadge(r)}` },
        { key: 'platform', label: 'Platform', sort: r => r.platform, render: r => r.platform },
        { key: 'images', label: 'Images', align: 'right', sort: r => r.images, render: r => r.images.toLocaleString() },
        { key: 'review', label: 'Review h', align: 'right', sort: r => r.reviewCH, render: r => fmtH(r.reviewCH) },
        { key: 'iph', label: 'Img/h', align: 'right', sort: r => imagesPerHour(r.images, r.reviewCH), render: r => imagesPerHour(r.images, r.reviewCH)?.toFixed(1) ?? '—' },
        { key: 'notes', hideMobile: true, label: 'Notes', render: r => r.notes },
        { key: 'a', label: '', cls: 'actions', render: r => html`<button class="icon-btn" data-action="edit" data-id="${r.id}" aria-label="Edit record">${icon('edit')}</button><button class="icon-btn danger" data-action="del" data-id="${r.id}" aria-label="Delete record">${icon('trash')}</button>` },
      ],
    });

    // Charts
    const p = palette();
    const benchPlug = bench ? [refLinePlugin(bench, `Benchmark ${bench}`, p.good)] : [];
    const recent = s.productivity.filter(r => r.date >= addDays(today, -29));
    const byDay = productivityBy(recent, r => r.date).sort((a, b) => a.key.localeCompare(b.key));
    chart(el.querySelector('#c-trend'), { type: 'line', data: { labels: byDay.map(g => fmtDate(g.key, { short: true })), datasets: [{ label: 'Images/hour', data: byDay.map(g => round1(g.iph)), borderColor: p.series[2], backgroundColor: p.series[2], tension: .3 }] }, options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } }, plugins: benchPlug });
    const byWeek = productivityBy(s.productivity, r => weekEnding(r.date, set.weekEndDow)).sort((a, b) => a.key.localeCompare(b.key)).slice(-10);
    chart(el.querySelector('#c-week'), { type: 'bar', data: { labels: byWeek.map(g => `WE ${fmtDate(g.key, { short: true })}`), datasets: [{ label: 'Images/hour', data: byWeek.map(g => round1(g.iph)), backgroundColor: p.primary, borderRadius: 4 }] }, options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } }, plugins: benchPlug });
    const byC = productivityBy(s.productivity.filter(r => r.circuitId), r => r.circuitId).sort((a, b) => (b.iph || 0) - (a.iph || 0)).slice(0, 10);
    chart(el.querySelector('#c-circuit'), { type: 'bar', data: { labels: byC.map(g => circuitById(s, g.key)?.name || '?'), datasets: [{ label: 'Images/hour', data: byC.map(g => round1(g.iph)), backgroundColor: p.series[1], borderRadius: 4 }] }, options: { indexAxis: 'y', plugins: { legend: { display: false } } } });
    const byP = productivityBy(s.productivity, r => r.platform || '(none)');
    chart(el.querySelector('#c-platform'), { type: 'bar', data: { labels: byP.map(g => g.key), datasets: [{ label: 'Images/hour', data: byP.map(g => round1(g.iph)), backgroundColor: p.series[3], borderRadius: 4 }] }, options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } }, plugins: benchPlug });
  };

  onActions(el, {
    del: async b => { if (await confirmDialog({ title: 'Delete record?', message: 'This productivity record will be removed.', confirmLabel: 'Delete', danger: true })) { store.deleteProductivity(b.dataset.id); draw(); } },
    edit: b => editRecord(store, b.dataset.id, draw),
  });
  draw();
}

const round1 = v => v === null ? null : Math.round(v * 10) / 10;

function editRecord(store, id, after) {
  const r = store.get('productivity', id); const s = store.state;
  modal({
    title: 'Edit productivity record',
    content: html`<form novalidate><div class="form-grid">
      <label class="field">Date<input type="date" name="date" value="${r.date}"></label>
      <label class="field span-2">Circuit<select name="circuitId">${options(circuitOptions(s, r.circuitId), r.circuitId, { placeholder: '—' })}</select></label>
      <label class="field">Platform<select name="platform">${options(PLATFORMS, r.platform, { placeholder: '—' })}</select></label>
      <label class="field">Images<input name="images" value="${r.images}" inputmode="numeric"></label>
      <label class="field">Review hours<input name="review" value="${fmtH(r.reviewCH)}" inputmode="decimal"></label>
      <label class="field span-all">Notes<input name="notes" value="${r.notes}"></label></div>
      <div class="form-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn-primary" type="submit">Save</button></div></form>`,
    onMount: (mel, close) => {
      const form = mel.querySelector('form');
      form.addEventListener('submit', ev => {
        ev.preventDefault();
        const d = formData(form);
        const res = store.saveProductivity({ id, date: d.date, circuitId: d.circuitId, platform: d.platform, images: Number(d.images), reviewCH: toCH(d.review), notes: d.notes });
        if (!res.ok) return showErrors(form, res.errors);
        close(); toast('Record updated.'); after();
      });
    },
  });
}
