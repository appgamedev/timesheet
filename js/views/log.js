import { html, icon, setHTML, onActions, modal, toast, showErrors, esc } from '../ui/dom.js';
import { fmtH, toCH, sumCH } from '../core/hours.js';
import { todayISO, weekEnding, fmtDate, weekDays, addDays, DOW_SHORT, dow, isISODate } from '../core/dates.js';
import { entriesOn, weekSummary, dayStatus } from '../core/calc.js';
import { circuitLabel, makeEntry } from '../core/model.js';
import { entryFormHTML, wireEntryForm, saveEntryFlow, applyStatusToCircuit, circuitById, trackerCell, openEntryModal, deleteEntryWithUndo, sampleBadge, statusBadge } from './shared.js';

export default function logView(el, ctx) {
  const { store } = ctx;
  let date = isISODate(ctx.params.date) ? ctx.params.date : todayISO();

  const draw = (keep = {}) => {
    const s = store.state;
    const set = s.settings;
    const remaining = Math.max(0, set.standardDayCH - sumCH(entriesOn(s.entries, date).map(e => e.hoursCH)));
    setHTML(el, html`<div class="split">
      <section class="card" aria-labelledby="h-log">
        <div class="card-head"><h2 id="h-log">${icon('plus')} Log time</h2>
          <div class="btn-group">
            <button class="btn btn-sm" data-action="repeat" title="Fill in the circuit you used most recently">${icon('repeat')} Repeat circuit</button>
            <button class="btn btn-sm" data-action="copyPrev" title="Copy entries from the previous day you worked">${icon('copy')} Copy previous day</button>
          </div>
        </div>
        ${entryFormHTML(s, { date, circuitId: keep.circuitId || '', platform: keep.platform }, { afterHours: html`
          <div class="chips quick-chips" role="group" aria-label="Quick hours">
            ${remaining > 0 ? html`<button type="button" class="chip" data-action="quick" data-v="${fmtH(remaining)}">Rest of day · ${fmtH(remaining)}</button>` : ''}
            ${['0.25', '0.50', '1.00', '2.00', '4.00', '8.00'].map(v => html`<button type="button" class="chip" data-action="quick" data-v="${v}">${v}</button>`)}
          </div>` })}
        <div class="form-actions save-bar"><span class="small muted hide-m" style="margin-right:auto;align-self:center">Press <span class="kbd">Enter</span> to save</span><button class="btn btn-primary btn-lg" data-action="save">${icon('check')} Save entry</button></div>
      </section>
      <section aria-live="polite" id="day-panel">${dayPanel(store, date)}</section>
    </div>`);

    const form = el.querySelector('form.entry-form');
    const read = wireEntryForm(form, store);
    form.elements.date.addEventListener('change', () => {
      if (isISODate(form.elements.date.value)) { date = form.elements.date.value; el.querySelector('#day-panel').innerHTML = String(dayPanel(store, date)); }
    });
    form.addEventListener('keydown', ev => {
      if (ev.key === 'Enter' && ev.target.tagName === 'INPUT') { ev.preventDefault(); save(); }
    });
    // On phones, don't auto-focus: it pops the keyboard/picker open on arrival.
    if (matchMedia('(min-width: 861px)').matches) (keep.focus === 'hours' ? form.elements.hours : form.elements.circuitId).focus();

    async function save() {
      const fields = { ...read(), source: 'manual' };
      const saved = await saveEntryFlow(store, fields, form);
      if (!saved) return;
      applyStatusToCircuit(store, saved);
      date = saved.date;
      const s2 = store.state;
      const day = sumCH(entriesOn(s2.entries, date).map(e => e.hoursCH));
      const wk = weekSummary(s2.entries, weekEnding(date, s2.settings.weekEndDow), s2.settings).totalCH;
      draw({ platform: fields.platform });
      toast(html`Saved ${fmtH(saved.hoursCH)} h on ${circuitLabel(circuitById(s2, saved.circuitId))}. Day <b>${fmtH(day)}</b> h · Week <b>${fmtH(wk)}</b> h`);
    }
    ctx._save = save;
  };

  onActions(el, {
    save: () => ctx._save(),
    quick: b => {
      const f = el.querySelector('form.entry-form'); f.elements.hours.value = b.dataset.v;
      el.querySelectorAll('.quick-chips .chip').forEach(x => x.classList.toggle('on', x === b));
      if (matchMedia('(min-width: 861px)').matches) f.elements.hours.focus();
    },
    repeat: () => {
      const last = [...store.state.entries].filter(e => !store.state.circuits.find(c => c.id === e.circuitId)?.archived)
        .sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt))[0];
      if (!last) return toast('No previous entries yet.', { type: 'info' });
      const f = el.querySelector('form.entry-form');
      f.elements.circuitId.value = last.circuitId;
      f.elements.circuitId.dispatchEvent(new Event('change'));
      if (matchMedia('(min-width: 861px)').matches) f.elements.hours.focus();
      toast(`Circuit set to ${circuitLabel(circuitById(store.state, last.circuitId))}.`, { type: 'info', timeout: 2500 });
    },
    copyPrev: () => copyPreviousDay(store, date, () => draw()),
    pickDay: b => { date = b.dataset.date; draw(); },
    edit: b => openEntryModal(store, store.get('entries', b.dataset.id), { onSaved: () => draw() }),
    del: b => deleteEntryWithUndo(store, b.dataset.id, () => draw()),
  });

  draw();
}

function dayPanel(store, date) {
  const s = store.state; const set = s.settings;
  const list = entriesOn(s.entries, date);
  const total = sumCH(list.map(e => e.hoursCH));
  const we = weekEnding(date, set.weekEndDow);
  const w = weekSummary(s.entries, we, set);
  const st = dayStatus(total, list.length, set.standardDayCH);
  return html`<div class="card">
    <div class="card-head"><h2>${fmtDate(date, { long: true })}</h2><span class="badge ${st === 'exact' ? 'green' : st === 'under' ? 'amber' : st === 'over' ? 'purple' : ''}">${fmtH(total)} / ${fmtH(set.standardDayCH)} h</span></div>
    ${list.length ? html`<div class="table-wrap"><table class="table stack"><thead><tr><th>Circuit</th><th class="num">Hours</th><th class="num">Tracker</th><th></th></tr></thead><tbody>
      ${list.map(e => { const c = circuitById(s, e.circuitId); return html`<tr>
        <td class="cell-title" data-label="Circuit"><b>${c?.name || '(deleted)'}</b>${sampleBadge(e)} <span class="muted small">${c?.number || ''}${c?.dop ? ' · DOP ' + c.dop : ''}</span>${e.source === 'timer' ? html` <span class="badge blue">Timer</span>` : ''}${e.projectStatus ? html` ${statusBadge(e.projectStatus)}` : ''}${e.notes ? html`<div class="small muted">${e.notes}</div>` : ''}</td>
        <td class="num" data-label="Hours"><b>${fmtH(e.hoursCH)}</b></td>
        <td class="num" data-label="Tracker">${trackerCell(e)}</td>
        <td class="actions"><button class="icon-btn" data-action="edit" data-id="${e.id}" aria-label="Edit entry">${icon('edit')}</button><button class="icon-btn danger" data-action="del" data-id="${e.id}" aria-label="Delete entry">${icon('trash')}</button></td></tr>`; })}
      <tr class="total"><td>Daily total</td><td class="num">${fmtH(total)}</td><td></td><td></td></tr>
    </tbody></table></div>` : html`<p class="muted">No entries for this day yet.</p>`}
  </div>
  <div class="card" style="margin-top:16px">
    <div class="card-head"><h3>Week ending ${fmtDate(we)}</h3><a class="small" href="#/timesheet?we=${we}">Open timesheet</a></div>
    <div class="cal" role="list">${w.days.map(d => html`<button role="listitem" class="cal-day st-${d.status} ${d.date === date ? 'today' : ''}" style="min-height:64px" data-action="pickDay" data-date="${d.date}" aria-label="${fmtDate(d.date, { long: true })}: ${fmtH(d.totalCH)} hours">
      <span class="cal-num" style="width:auto">${DOW_SHORT[dow(d.date)]} ${Number(d.date.slice(8))}</span><span class="cal-hours">${d.entries.length ? fmtH(d.totalCH) : '–'}</span></button>`)}</div>
    <div class="stat-row" style="margin-top:14px">
      <div class="stat-mini"><span class="stat-label">Week total</span><span class="v">${fmtH(w.totalCH)} h</span></div>
      <div class="stat-mini"><span class="stat-label">Remaining to ${fmtH(set.standardWeekCH)}</span><span class="v">${fmtH(w.remainingCH)} h</span></div>
    </div>
  </div>`;
}

function copyPreviousDay(store, targetDate, after) {
  const s = store.state;
  const prevDates = [...new Set(s.entries.map(e => e.date).filter(d => d < targetDate))].sort();
  const src = prevDates[prevDates.length - 1];
  if (!src) return toast('No earlier day with entries to copy.', { type: 'info' });
  const list = entriesOn(s.entries, src);
  const existing = entriesOn(s.entries, targetDate);
  modal({
    title: `Copy ${fmtDate(src, { withDow: true })} to ${fmtDate(targetDate, { withDow: true })}`,
    content: html`<form novalidate>
      ${existing.length ? html`<div class="banner warn">${icon('warn')}<div>${fmtDate(targetDate)} already has ${existing.length} entr${existing.length === 1 ? 'y' : 'ies'} (${fmtH(sumCH(existing.map(e => e.hoursCH)))} h). Copied entries will be added.</div></div>` : ''}
      <p class="muted small">Copies circuits and hours only. Tracker hours are not copied. Adjust hours before copying.</p>
      <div class="table-wrap"><table class="table"><thead><tr><th>Copy</th><th>Circuit</th><th class="num">Hours</th></tr></thead><tbody>
      ${list.map(e => html`<tr><td><input type="checkbox" name="pick" value="${e.id}" checked aria-label="Copy this entry"></td><td>${circuitLabel(circuitById(s, e.circuitId))}</td><td class="num"><input class="inline-hours" name="h_${e.id}" value="${fmtH(e.hoursCH)}" inputmode="decimal" aria-label="Hours"></td></tr>`)}
      </tbody></table></div>
      <div class="form-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn-primary" type="submit">${icon('copy')} Copy entries</button></div>
    </form>`,
    onMount: (mel, close) => {
      const form = mel.querySelector('form');
      form.addEventListener('submit', ev => {
        ev.preventDefault();
        const picked = [...form.querySelectorAll('input[name=pick]:checked')].map(i => i.value);
        const errs = []; const out = [];
        for (const id of picked) {
          const e = list.find(x => x.id === id);
          const h = toCH(form.elements[`h_${id}`].value);
          if (h === null || Number.isNaN(h) || h < 0) { errs.push(`Invalid hours for ${circuitById(s, e.circuitId)?.name}`); continue; }
          out.push(makeEntry({ date: targetDate, circuitId: e.circuitId, hoursCH: h, platform: e.platform, source: 'copy', notes: '' }));
        }
        if (errs.length) return showErrors(form, errs);
        if (!out.length) return showErrors(form, ['Select at least one entry.']);
        store.addEntries(out, `Copied ${out.length} entries from ${src}`);
        close();
        toast(`Copied ${out.length} entr${out.length === 1 ? 'y' : 'ies'} to ${fmtDate(targetDate)}.`);
        after();
      });
    },
  });
}
