import { html, icon, setHTML, onActions, modal, toast, showErrors, options, confirmDialog } from '../ui/dom.js';
import { fmtH, fmtDuration, msToCH } from '../core/hours.js';
import { todayISO, fmtDate, addDays, isISODate } from '../core/dates.js';
import { isRunning, elapsedMs, sessionsOn, msByDate } from '../core/timer.js';
import { circuitLabel } from '../core/model.js';
import { circuitOptions, circuitById } from './shared.js';

export default function timerView(el, ctx) {
  const { store } = ctx;
  let day = isISODate(ctx.params.date) ? ctx.params.date : todayISO();
  let tick = null;

  const draw = () => {
    const s = store.state;
    const t = s.timer;
    const running = isRunning(t);
    const c = t ? circuitById(s, t.circuitId) : null;
    const sessions = sessionsOn(s.timerSessions, day).sort((a, b) => a.segments[0].start - b.segments[0].start);
    const dayMs = sessions.reduce((a, x) => a + (msByDate(x.segments)[day] || 0), 0);

    setHTML(el, html`<div class="split">
      <section class="card" aria-labelledby="h-timer">
        <div class="card-head"><h2 id="h-timer">${icon('clock')} Work timer</h2>${t ? html`<span class="badge ${running ? 'green' : 'amber'}">${running ? 'Running' : 'Paused'}</span>` : ''}</div>
        <label class="field">Circuit
          <select id="timer-circuit">${options(circuitOptions(s, t?.circuitId), t?.circuitId, { placeholder: 'Select a circuit…' })}</select>
          <span class="hint">${t ? 'Choosing a different circuit and pressing Start stops the current timer and starts the new one.' : 'Pick the circuit you are about to work on.'}</span>
        </label>
        <div class="timer-face">
          <div class="timer-clock" id="clock" aria-live="off">${fmtDuration(elapsedMs(t))}</div>
          <div class="timer-state">${t ? html`${circuitLabel(c)} · ${fmtH(msToCH(elapsedMs(t)))} h` : 'Not running'}</div>
        </div>
        <div class="timer-controls">
          ${!t ? html`<button class="btn btn-primary btn-lg" data-action="start">${icon('play')} Start</button>` : ''}
          ${t && running ? html`<button class="btn btn-lg" data-action="pause">${icon('pause')} Pause</button>` : ''}
          ${t && !running ? html`<button class="btn btn-primary btn-lg" data-action="resume">${icon('play')} Resume</button>` : ''}
          ${t ? html`<button class="btn btn-lg" data-action="switch">${icon('repeat')} Switch circuit</button><button class="btn btn-danger btn-lg" data-action="stop">${icon('stop')} Stop & save</button>` : ''}
        </div>
        ${t ? html`<p class="small muted" style="text-align:center;margin-top:12px">Started ${new Date(t.startedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · keeps running if you close the page · <button class="btn btn-subtle btn-sm" data-action="discard">Discard</button></p>` : ''}
        <div class="banner" style="margin-top:16px">${icon('info')}<div class="small">Stopping saves the time to that day's timesheet as a <b>Timer</b> entry for the circuit. Only one timer runs at a time, so time is never counted twice. If you also typed hours for the same circuit and day, the timesheet flags it so you can check.</div></div>
      </section>
      <section class="card" aria-labelledby="h-hist">
        <div class="card-head"><h2 id="h-hist">Timer history</h2>
          <div class="btn-group"><button class="icon-btn" data-action="prev" aria-label="Previous day">${icon('chevL')}</button><input type="date" id="hist-day" value="${day}" style="width:auto"><button class="icon-btn" data-action="next" aria-label="Next day">${icon('chevR')}</button></div></div>
        <p class="muted">${fmtDate(day, { long: true })} · <b class="tabnum">${fmtDuration(dayMs)}</b> (${fmtH(msToCH(dayMs))} h) in ${sessions.length} session${sessions.length === 1 ? '' : 's'}</p>
        ${sessions.length ? html`<div class="table-wrap"><table class="table stack"><thead><tr><th>Circuit</th><th>Time</th><th class="num">Duration</th><th></th></tr></thead><tbody>
          ${sessions.map(x => html`<tr><td data-label="Circuit">${circuitLabel(circuitById(s, x.circuitId))}</td>
            <td data-label="Time" class="small">${x.segments.map(g => html`<div class="tabnum">${clock(g.start)} – ${clock(g.end)}</div>`)}</td>
            <td class="num" data-label="Duration">${fmtDuration(x.totalMs)}</td>
            <td class="actions"><button class="icon-btn" data-action="editSession" data-id="${x.id}" aria-label="Adjust session times">${icon('edit')}</button><button class="icon-btn danger" data-action="delSession" data-id="${x.id}" aria-label="Delete session">${icon('trash')}</button></td></tr>`)}
        </tbody></table></div>` : html`<p class="muted">No timer sessions on this day.</p>`}
      </section>
    </div>`);

    el.querySelector('#hist-day').addEventListener('change', e => { if (isISODate(e.target.value)) { day = e.target.value; draw(); } });
    clearInterval(tick);
    if (running) tick = setInterval(() => {
      const ck = el.querySelector('#clock');
      if (ck) ck.textContent = fmtDuration(elapsedMs(store.state.timer));
    }, 500);
  };

  const sel = () => el.querySelector('#timer-circuit').value;
  const report = r => {
    if (!r) return;
    const parts = Object.entries(msByDate(r.session.segments)).map(([d, ms]) => `${fmtH(msToCH(ms))} h on ${fmtDate(d, { short: true })}`);
    toast(`Saved ${parts.join(', ')} for ${circuitById(store.state, r.session.circuitId)?.name}.`);
    if (r.manualConflicts.length) toast(`You also have manually entered hours for this circuit on ${r.manualConflicts.map(d => fmtDate(d, { short: true })).join(', ')}. Check the timesheet so the same time isn't recorded twice.`, { type: 'warn', timeout: 12000 });
  };

  onActions(el, {
    start: () => { if (!sel()) return toast('Select a circuit first.', { type: 'error' }); store.timerStart(sel()); draw(); },
    pause: () => { store.timerPause(); draw(); },
    resume: () => { store.timerResume(); draw(); },
    stop: () => { report(store.timerStop()); draw(); },
    switch: () => {
      const id = sel();
      if (!id) return toast('Select the circuit to switch to.', { type: 'error' });
      if (id === store.state.timer.circuitId) return toast('Choose a different circuit in the list above, then press Switch.', { type: 'info' });
      report(store.timerStart(id)); draw();
    },
    discard: async () => {
      if (await confirmDialog({ title: 'Discard timer?', message: 'The running time will not be saved to your timesheet.', confirmLabel: 'Discard', danger: true })) { store.timerDiscard(); draw(); }
    },
    prev: () => { day = addDays(day, -1); draw(); },
    next: () => { day = addDays(day, 1); draw(); },
    editSession: b => editSession(store, b.dataset.id, draw),
    delSession: async b => {
      const x = store.get('timerSessions', b.dataset.id);
      if (await confirmDialog({ title: 'Delete session?', message: `This removes ${fmtDuration(x.totalMs)} from the timer entry for ${circuitById(store.state, x.circuitId)?.name}.`, confirmLabel: 'Delete', danger: true })) {
        store.deleteSession(x.id); toast('Session deleted and hours updated.'); draw();
      }
    },
  });

  // Selecting a new circuit while running: hint the switch.
  el.addEventListener('change', e => {
    if (e.target.id === 'timer-circuit' && store.state.timer && e.target.value && e.target.value !== store.state.timer.circuitId) {
      toast('Press "Switch circuit" to stop the current timer and start this one.', { type: 'info', timeout: 3000 });
    }
  });

  draw();
  return () => clearInterval(tick);
}

function clock(ms) { return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
function toLocalInput(ms) {
  const d = new Date(ms);
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function editSession(store, id, after) {
  const x = store.get('timerSessions', id);
  modal({
    title: 'Adjust timer session',
    content: html`<form novalidate>
      <p class="muted small">${circuitLabel(circuitById(store.state, x.circuitId))}. Changing times updates the timer entry's hours. Times may not overlap another session.</p>
      ${x.segments.map((g, i) => html`<div class="form-grid" style="margin-bottom:10px"><label class="field">Segment ${i + 1} start<input type="datetime-local" name="s${i}" value="${toLocalInput(g.start)}"></label><label class="field">End<input type="datetime-local" name="e${i}" value="${toLocalInput(g.end)}"></label></div>`)}
      <div class="form-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn-primary" type="submit">Save times</button></div></form>`,
    onMount: (mel, close) => {
      const form = mel.querySelector('form');
      form.addEventListener('submit', ev => {
        ev.preventDefault();
        // Unchanged fields keep their exact original time (inputs are minute precision).
        const val = (name, orig) => { const v = form.elements[name].value; return v === toLocalInput(orig) ? orig : new Date(v).getTime(); };
        const segs = x.segments.map((g, i) => ({ start: val(`s${i}`, g.start), end: val(`e${i}`, g.end) }));
        if (segs.some(g => Number.isNaN(g.start) || Number.isNaN(g.end))) return showErrors(form, ['Enter all start and end times.']);
        const r = store.updateSession(id, segs);
        if (!r.ok) return showErrors(form, r.errors);
        close(); toast('Session updated.'); after();
      });
    },
  });
}
