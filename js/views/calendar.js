import { html, icon, setHTML, onActions, modal } from '../ui/dom.js';
import { fmtH, sumCH } from '../core/hours.js';
import { todayISO, monthGrid, MONTHS, DOW_SHORT, fmtDate, weekEnding, weekDays, addDays, fmtWeek, isISODate } from '../core/dates.js';
import { dailyIndex, dayStatus, entriesOn } from '../core/calc.js';
import { circuitById, openEntryModal, trackerCell, deleteEntryWithUndo } from './shared.js';

export default function calendarView(el, ctx) {
  const { store } = ctx;
  let mode = ctx.params.mode === 'week' ? 'week' : 'month';
  let anchor = isISODate(ctx.params.date) ? ctx.params.date : todayISO();

  const draw = () => {
    const s = store.state; const set = s.settings;
    const idx = dailyIndex(s.entries);
    const today = todayISO();
    const [y, m] = anchor.split('-').map(Number);
    const cell = (d, out) => {
      const info = idx.get(d);
      const st = dayStatus(info?.hoursCH || 0, info?.count || 0, set.standardDayCH);
      const label = st === 'none' ? 'No entries' : st === 'under' ? 'Under' : st === 'exact' ? 'Complete' : 'Over';
      const list = mode === 'week' ? entriesOn(s.entries, d) : [];
      const off = (set.daysOff || []).find(x => x.date === d);
      return html`<button class="cal-day st-${st} ${out ? 'out' : ''} ${d === today ? 'today' : ''}" data-action="open" data-date="${d}" aria-label="${fmtDate(d, { long: true })}: ${info ? fmtH(info.hoursCH) + ' hours, ' + info.circuits.size + ' circuits' : 'no entries'}">
        <span class="cal-num">${Number(d.slice(8))}</span>
        ${info ? html`<span class="cal-hours">${fmtH(info.hoursCH)}</span><span class="cal-meta">${info.circuits.size} circuit${info.circuits.size === 1 ? '' : 's'} · ${label}</span>` : ''}
        ${off ? html`<span class="cal-off" title="${off.label}">${off.label}</span>` : ''}
        ${list.map(e => html`<span class="cal-entry"><span>${circuitById(s, e.circuitId)?.name}</span><b class="tabnum">${fmtH(e.hoursCH)}</b></span>`)}
      </button>`;
    };
    const we = weekEnding(anchor, set.weekEndDow);
    const wdays = weekDays(we);
    const monthTotal = sumCH(s.entries.filter(e => e.date.startsWith(anchor.slice(0, 7))).map(e => e.hoursCH));
    const weekTotal = sumCH(s.entries.filter(e => e.date >= wdays[0] && e.date <= we).map(e => e.hoursCH));

    setHTML(el, html`<section class="card">
      <div class="cal-head">
        <button class="btn" data-action="prev" aria-label="Previous">${icon('chevL')}</button>
        <h2>${mode === 'month' ? `${MONTHS[m - 1]} ${y}` : fmtWeek(we)}</h2>
        <button class="btn" data-action="next" aria-label="Next">${icon('chevR')}</button>
        <button class="btn btn-subtle" data-action="today">Today</button>
        <span style="flex:1"></span>
        <span class="muted">${mode === 'month' ? `Month total ${fmtH(monthTotal)} h` : `Week total ${fmtH(weekTotal)} h`}</span>
        <div class="seg" role="group" aria-label="View"><button aria-pressed="${mode === 'month'}" data-action="mode" data-mode="month">Month</button><button aria-pressed="${mode === 'week'}" data-action="mode" data-mode="week">Week</button></div>
      </div>
      ${mode === 'month' ? html`
        <div class="cal" role="grid">${DOW_SHORT.map(d => html`<div class="cal-dow">${d}</div>`)}
        ${monthGrid(y, m).flat().map(d => cell(d, Number(d.slice(5, 7)) !== m))}</div>`
      : html`<div class="cal week">${wdays.map(d => html`<div class="cal-dow">${DOW_SHORT[new Date(d + 'T00:00:00Z').getUTCDay()]}</div>`)}${wdays.map(d => cell(d, false))}</div>`}
      <div class="legend"><span><i class="st-none"></i>No entries</span><span><i class="st-under"></i>Under ${fmtH(set.standardDayCH)} h</span><span><i class="st-exact"></i>Exactly ${fmtH(set.standardDayCH)} h</span><span><i class="st-over"></i>Over ${fmtH(set.standardDayCH)} h</span></div>
    </section>`);
  };

  onActions(el, {
    prev: () => { anchor = mode === 'month' ? shiftMonth(anchor, -1) : addDays(anchor, -7); draw(); },
    next: () => { anchor = mode === 'month' ? shiftMonth(anchor, 1) : addDays(anchor, 7); draw(); },
    today: () => { anchor = todayISO(); draw(); },
    mode: b => { mode = b.dataset.mode; draw(); },
    open: b => dayModal(store, b.dataset.date, draw),
  });
  draw();
}

function shiftMonth(isoDate, n) {
  let [y, m] = isoDate.split('-').map(Number);
  m += n; while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; }
  return `${y}-${String(m).padStart(2, '0')}-01`;
}

function dayModal(store, date, after) {
  const s = store.state;
  const list = entriesOn(s.entries, date);
  const total = sumCH(list.map(e => e.hoursCH));
  const { close } = modal({
    title: fmtDate(date, { long: true }),
    content: html`<p><b>${fmtH(total)} h</b> <span class="muted">· ${list.length} entr${list.length === 1 ? 'y' : 'ies'} · WE ${fmtDate(weekEnding(date, s.settings.weekEndDow))}</span></p>
      ${list.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Circuit</th><th class="num">Hours</th><th class="num">Tracker</th><th></th></tr></thead><tbody>
        ${list.map(e => { const c = circuitById(s, e.circuitId); return html`<tr><td>${c?.name}<div class="small muted">${c?.number || ''}${c?.dop ? ' · DOP ' + c.dop : ''}${e.notes ? ' · ' + e.notes : ''}</div></td><td class="num">${fmtH(e.hoursCH)}</td><td class="num">${trackerCell(e)}</td>
          <td class="actions"><button class="icon-btn" data-edit="${e.id}" aria-label="Edit">${icon('edit')}</button><button class="icon-btn danger" data-del="${e.id}" aria-label="Delete">${icon('trash')}</button></td></tr>`; })}
        <tr class="total"><td>Total</td><td class="num">${fmtH(total)}</td><td></td><td></td></tr></tbody></table></div>` : html`<p class="muted">No entries on this day.</p>`}
      <div class="form-actions"><a class="btn" href="#/log?date=${date}">Open in Log Time</a><button class="btn btn-primary" data-add>${icon('plus')} Add entry</button></div>`,
    onMount: (mel, closeFn) => {
      mel.querySelector('[data-add]').onclick = () => { closeFn(); openEntryModal(store, { date }, { onSaved: after }); };
      mel.querySelectorAll('[data-edit]').forEach(b => { b.onclick = () => { closeFn(); openEntryModal(store, store.get('entries', b.dataset.edit), { onSaved: after }); }; });
      mel.querySelectorAll('[data-del]').forEach(b => { b.onclick = () => { closeFn(); deleteEntryWithUndo(store, b.dataset.del, after); }; });
    },
  });
  return close;
}
