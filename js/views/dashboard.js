import { html, icon, setHTML, onActions } from '../ui/dom.js';
import { chart, palette, refLinePlugin } from '../ui/charts.js';
import { fmtH, chToNumber, sumCH } from '../core/hours.js';
import { todayISO, weekEnding, fmtDate, fmtWeek, addDays, weekStart } from '../core/dates.js';
import { entriesOn, weekSummary, lastNDates, lastNWeeks, dailyIndex, hoursBy, circuitTracker, projectOverview, productivityBy, imagesPerHour, entriesBetween } from '../core/calc.js';
import { isRunning } from '../core/timer.js';
import { circuitLabel } from '../core/model.js';
import { circuitById, openEntryModal, emptyState } from './shared.js';
import { loadSampleData } from './sample.js';

export default function dashboard(el, ctx) {
  const { store } = ctx;
  const s = store.state;
  const set = s.settings;
  const today = todayISO();
  const we = weekEnding(today, set.weekEndDow);
  const todays = entriesOn(s.entries, today);
  const todayCH = sumCH(todays.map(e => e.hoursCH));
  const remainingToday = Math.max(0, set.standardDayCH - todayCH);
  const w = weekSummary(s.entries, we, set);
  const weekProd = s.productivity.filter(p => p.date >= weekStart(we) && p.date <= we);
  const weekIPH = imagesPerHour(weekProd.reduce((a, p) => a + p.images, 0), sumCH(weekProd.map(p => p.reviewCH)));
  const po = projectOverview(s.circuits);
  const activeTimer = s.timer;
  const activeCircuit = activeTimer ? circuitById(s, activeTimer.circuitId) : null;
  const lastToday = todays.length ? circuitById(s, [...todays].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0].circuitId) : null;
  const dayPct = Math.min(100, Math.round(todayCH / set.standardDayCH * 100));
  const weekPct = Math.min(100, Math.round(w.totalCH / set.standardWeekCH * 100));
  const hasData = s.entries.length || s.circuits.length;
  const hasSample = s.circuits.some(c => c.sample) || s.entries.some(e => e.sample);

  const todayByCircuit = [...hoursBy(todays, e => e.circuitId)].sort((a, b) => b[1] - a[1]);

  setHTML(el, html`
    ${hasSample ? html`<div class="banner warn">${icon('warn')}<div><b>Sample data is loaded.</b> Figures marked "Sample" are made up for demonstration and are not your work records. <a href="#/settings">Remove sample data</a> before entering real hours.</div></div>` : ''}
    ${!hasData ? html`<div class="card" style="margin-bottom:16px">
      ${emptyState('circuit', 'Welcome to CircuitTrack', 'Start by importing your existing Excel timesheets, adding a circuit, or logging today\'s hours. Everything is saved in this browser automatically.',
        html`<div class="btn-group" style="justify-content:center"><a class="btn btn-primary" href="#/import">${icon('upload')} Import Excel</a><a class="btn" href="#/log">${icon('plus')} Log time</a><a class="btn" href="#/circuits?new=1">${icon('circuit')} Add circuit</a><button class="btn btn-subtle" data-action="sample">Load sample data</button></div>`)}
    </div>` : ''}

    <div class="grid grid-3">
      <section class="card" aria-labelledby="t-today">
        <div class="card-head"><h2 id="t-today">Today</h2><span class="muted">${fmtDate(today, { long: true })}</span></div>
        <div class="today-card">
          <div class="ring" style="--p:${dayPct}; --ring-c: var(${todayCH > set.standardDayCH ? '--c-over' : todayCH === set.standardDayCH ? '--c-good' : '--c-primary'})" role="img" aria-label="${fmtH(todayCH)} of ${fmtH(set.standardDayCH)} hours today">
            <div class="ring-inner"><div><b>${fmtH(todayCH)}</b><span>of ${fmtH(set.standardDayCH)} h</span></div></div>
          </div>
          <div style="flex:1;min-width:0">
            <div class="stat-row">
              <div class="stat-mini"><span class="stat-label">Remaining</span><span class="v">${fmtH(remainingToday)} h</span></div>
              <div class="stat-mini"><span class="stat-label">Circuits today</span><span class="v">${todayByCircuit.length}</span></div>
            </div>
            <div class="stat-label" style="margin-top:12px">Active circuit</div>
            <div>${activeCircuit ? html`<span class="badge green">${isRunning(activeTimer) ? 'Timer running' : 'Timer paused'}</span> ${circuitLabel(activeCircuit)}`
              : lastToday ? html`<span class="muted small">Last logged:</span> ${circuitLabel(lastToday)}` : html`<span class="muted">None</span>`}</div>
          </div>
        </div>
        ${todayByCircuit.length ? html`<ul class="small" style="margin:14px 0 0;padding-left:18px">${todayByCircuit.map(([cid, ch]) => html`<li>${circuitLabel(circuitById(s, cid))} – <b class="tabnum">${fmtH(ch)} h</b></li>`)}</ul>` : ''}
        <div class="btn-group" style="margin-top:14px"><button class="btn btn-primary btn-sm" data-action="log">${icon('plus')} Log time</button><a class="btn btn-sm" href="#/timer">${icon('clock')} Timer</a></div>
      </section>

      <a class="card" href="#/timesheet?we=${we}" aria-labelledby="t-week">
        <div class="card-head"><h2 id="t-week">This week</h2><span class="muted">${fmtWeek(we)}</span></div>
        <div class="stat-value">${fmtH(w.totalCH)}<small> / ${fmtH(set.standardWeekCH)} h</small></div>
        <div class="progress ${w.totalCH > set.standardWeekCH ? 'over' : w.totalCH === set.standardWeekCH ? 'done' : ''}"><span style="width:${weekPct}%"></span></div>
        <div class="stat-row" style="margin-top:16px">
          <div class="stat-mini"><span class="stat-label">To ${fmtH(set.standardWeekCH)} h</span><span class="v">${fmtH(w.remainingCH)}</span></div>
          <div class="stat-mini"><span class="stat-label">Circuits</span><span class="v">${w.circuitIds.length}</span></div>
          <div class="stat-mini"><span class="stat-label">Tracker hours</span><span class="v">${fmtH(w.tracker.ch)}</span><span class="small muted">${w.tracker.total ? `${w.tracker.recorded} of ${w.tracker.total} entries recorded` : 'no entries'}</span></div>
          <div class="stat-mini"><span class="stat-label">Images / hour</span><span class="v">${weekIPH === null ? '—' : weekIPH.toFixed(1)}</span></div>
        </div>
        ${w.missingDays.length || w.offStandardDays.length ? html`<div class="small" style="margin-top:12px;color:var(--c-warn)">${icon('warn')} ${[w.missingDays.filter(d => d <= today).length ? `${w.missingDays.filter(d => d <= today).length} workday(s) with no entries so far` : '', w.offStandardDays.length ? `${w.offStandardDays.length} day(s) not at ${fmtH(set.standardDayCH)} h` : ''].filter(Boolean).join(' · ')}</div>` : ''}
      </a>

      <a class="card" href="#/circuits" aria-labelledby="t-proj">
        <div class="card-head"><h2 id="t-proj">Projects & circuits</h2></div>
        <div class="stat-row">
          <div class="stat-mini"><span class="stat-label">Active projects</span><span class="v">${po.activeProjects}</span></div>
          <div class="stat-mini"><span class="stat-label">Completed projects</span><span class="v">${po.completedProjects}</span></div>
          <div class="stat-mini"><span class="stat-label">Awaiting review</span><span class="v">${po.awaiting}</span><span class="small muted">Not started</span></div>
          <div class="stat-mini"><span class="stat-label">In progress</span><span class="v">${po.inProgress}</span></div>
          <div class="stat-mini"><span class="stat-label">Circuits reviewed</span><span class="v">${po.reviewed}</span><span class="small muted">Completed</span></div>
        </div>
      </a>
    </div>

    ${hasData ? html`
    <h2 class="section-title">Analytics</h2>
    <div class="grid grid-2">
      <section class="card"><div class="card-head"><h3>Daily hours · last 14 days</h3></div><div class="chart-box"><canvas id="ch-daily" role="img" aria-label="Daily hours for the last 14 days"></canvas></div></section>
      <section class="card"><div class="card-head"><h3>Weekly hours · last 8 weeks</h3></div><div class="chart-box"><canvas id="ch-weekly" role="img" aria-label="Weekly hours for the last 8 weeks"></canvas></div></section>
      <section class="card"><div class="card-head"><h3>Hours by circuit · last 30 days</h3></div><div class="chart-box"><canvas id="ch-circuit" role="img" aria-label="Hours by circuit"></canvas></div></section>
      <section class="card"><div class="card-head"><h3>Hours by project · last 30 days</h3></div><div class="chart-box"><canvas id="ch-project" role="img" aria-label="Hours by project"></canvas></div></section>
      <section class="card"><div class="card-head"><h3>Actual vs tracker hours</h3><a class="small" href="#/reports?type=tracker">Details</a></div><div class="chart-box"><canvas id="ch-tracker" role="img" aria-label="Actual versus tracker hours by circuit"></canvas></div><p class="small muted" id="tracker-note"></p></section>
      <section class="card"><div class="card-head"><h3>Productivity trend · images per hour</h3><a class="small" href="#/productivity">Details</a></div><div class="chart-box"><canvas id="ch-prod" role="img" aria-label="Images per hour trend"></canvas></div><p class="small muted" id="prod-note"></p></section>
    </div>` : ''}
  `);

  onActions(el, {
    log: () => openEntryModal(store, { date: today }, { onSaved: () => ctx.refresh() }),
    sample: () => { loadSampleData(store); ctx.refresh(); },
  });

  if (!hasData) return;
  const p = palette();
  const idx = dailyIndex(s.entries);

  // Daily
  const days = lastNDates(today, 14);
  chart(el.querySelector('#ch-daily'), {
    type: 'bar',
    data: { labels: days.map(d => fmtDate(d, { withDow: true })), datasets: [{ label: 'Hours', data: days.map(d => chToNumber(idx.get(d)?.hoursCH ?? 0)), backgroundColor: days.map(d => { const v = idx.get(d)?.hoursCH ?? 0; return v > set.standardDayCH ? p.series[2] : v === set.standardDayCH ? p.good : p.primary; }), borderRadius: 4 }] },
    options: { plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => `${c.parsed.y.toFixed(2)} h` } } }, scales: { y: { beginAtZero: true, suggestedMax: chToNumber(set.standardDayCH) + 1 } } },
    plugins: [refLinePlugin(chToNumber(set.standardDayCH), `${fmtH(set.standardDayCH)} h`, p.warn)],
  });

  // Weekly
  const weeks = lastNWeeks(today, 8, set.weekEndDow);
  const weekTotals = weeks.map(x => sumCH(entriesBetween(s.entries, weekStart(x), x).map(e => e.hoursCH)));
  chart(el.querySelector('#ch-weekly'), {
    type: 'bar',
    data: { labels: weeks.map(x => `WE ${fmtDate(x, { short: true })}`), datasets: [{ label: 'Hours', data: weekTotals.map(chToNumber), backgroundColor: p.primary, borderRadius: 4 }] },
    options: { plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => `${c.parsed.y.toFixed(2)} h` } } }, scales: { y: { beginAtZero: true, suggestedMax: chToNumber(set.standardWeekCH) + 4 } } },
    plugins: [refLinePlugin(chToNumber(set.standardWeekCH), `${fmtH(set.standardWeekCH)} h`, p.warn)],
  });

  // By circuit / project (last 30 days)
  const recent = entriesBetween(s.entries, addDays(today, -29), today);
  const byC = [...hoursBy(recent, e => e.circuitId)].sort((a, b) => b[1] - a[1]).slice(0, 12);
  chart(el.querySelector('#ch-circuit'), {
    type: 'bar',
    data: { labels: byC.map(([id]) => circuitLabel(circuitById(s, id))), datasets: [{ label: 'Hours', data: byC.map(([, v]) => chToNumber(v)), backgroundColor: p.series[1], borderRadius: 4 }] },
    options: { indexAxis: 'y', plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => `${c.parsed.x.toFixed(2)} h` } } }, scales: { x: { beginAtZero: true } } },
  });
  const byP = [...hoursBy(recent, e => circuitById(s, e.circuitId)?.project || '(No project)')].sort((a, b) => b[1] - a[1]);
  chart(el.querySelector('#ch-project'), {
    type: 'doughnut',
    data: { labels: byP.map(([k]) => k), datasets: [{ data: byP.map(([, v]) => chToNumber(v)), backgroundColor: p.series, borderWidth: 2, borderColor: getComputedStyle(document.documentElement).getPropertyValue('--c-surface') }] },
    options: { cutout: '62%', plugins: { legend: { position: 'right' }, tooltip: { callbacks: { label: c => `${c.label}: ${c.parsed.toFixed(2)} h` } } } },
  });

  // Tracker comparison — only circuits with a known tracker value
  const comps = s.circuits.filter(c => !c.archived).map(c => ({ c, t: circuitTracker(c, s.entries) })).filter(x => x.t.trackerCH !== null)
    .sort((a, b) => b.t.actualCH - a.t.actualCH).slice(0, 10);
  const noTracker = s.circuits.filter(c => !c.archived && s.entries.some(e => e.circuitId === c.id)).length - comps.length;
  el.querySelector('#tracker-note').textContent = comps.length
    ? `Circuits without tracker hours are not shown${noTracker > 0 ? ` (${noTracker})` : ''}. Partial daily data compares only days with values.`
    : 'No tracker hours recorded yet. Missing tracker hours are never counted as zero.';
  chart(el.querySelector('#ch-tracker'), {
    type: 'bar',
    data: {
      labels: comps.map(x => x.c.name + (x.t.kind === 'cumulative' ? ' (cum.)' : x.t.kind === 'daily-partial' ? ' (partial)' : '')),
      datasets: [
        { label: 'Actual (compared)', data: comps.map(x => chToNumber(x.t.compareActualCH)), backgroundColor: p.primary, borderRadius: 4 },
        { label: 'Tracker', data: comps.map(x => chToNumber(x.t.trackerCH)), backgroundColor: p.series[3], borderRadius: 4 },
      ],
    },
    options: { plugins: { tooltip: { callbacks: { label: c => `${c.dataset.label}: ${c.parsed.y.toFixed(2)} h` } } }, scales: { y: { beginAtZero: true } } },
  });

  // Productivity trend (last 30 days, per day)
  const prodRecent = s.productivity.filter(r => r.date >= addDays(today, -29) && r.date <= today);
  const byDay = productivityBy(prodRecent, r => r.date).sort((a, b) => a.key.localeCompare(b.key));
  el.querySelector('#prod-note').textContent = byDay.length ? 'Images ÷ review hours, from productivity records (separate from timesheet hours).' : 'No productivity records yet. Add them on the Productivity page.';
  chart(el.querySelector('#ch-prod'), {
    type: 'line',
    data: { labels: byDay.map(g => fmtDate(g.key, { short: true })), datasets: [{ label: 'Images / hour', data: byDay.map(g => g.iph === null ? null : Math.round(g.iph * 10) / 10), borderColor: p.series[2], backgroundColor: p.series[2], tension: .3, pointRadius: 3 }] },
    options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } },
    plugins: set.benchmarkIPH ? [refLinePlugin(set.benchmarkIPH, `Benchmark ${set.benchmarkIPH}`, p.good)] : [],
  });
}
