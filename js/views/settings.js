import { html, icon, setHTML, onActions, toast, options, confirmDialog, downloadBlob, XLSX_MIME, formData, showErrors, modal } from '../ui/dom.js';
import { fmtH, toCH } from '../core/hours.js';
import { DOW_LONG, todayISO, weekEnding, fmtDate, isISODate } from '../core/dates.js';
import { PLATFORMS } from '../core/model.js';
import { buildWorkbook } from '../core/excel.js';
import { circuitById } from './shared.js';
import { MIN_PASSWORD, friendlyError } from '../auth.js';
import { loadSampleData } from './sample.js';

export default function settingsView(el, ctx) {
  const { store } = ctx;

  const draw = async () => {
    const s = store.state; const set = s.settings;
    const snaps = await store.listSnapshots();
    let usage = null;
    try { usage = navigator.storage?.estimate ? await navigator.storage.estimate() : null; } catch { /* ignore */ }
    let persisted = null;
    try { persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : null; } catch { /* ignore */ }
    const hasSample = s.circuits.some(c => c.sample) || s.entries.some(e => e.sample) || s.productivity.some(p => p.sample);

    const sync = ctx.sync; const pending = sync ? sync.pending() : 0;
    const legacy = ctx.base ? await ctx.base.get('state') : null;
    const legacyCount = legacy ? (legacy.entries || []).filter(e => !e.sample).length : 0;
    const legacyMerged = ctx.base && ctx.user ? await ctx.base.get(`legacy-merged:${ctx.user.id}`) : true;
    setHTML(el, html`<div class="grid grid-2">
      ${ctx.user ? html`<section class="card"><div class="card-head"><h2>${icon('user')} Account</h2></div>
        <dl class="dl"><dt>Signed in as</dt><dd>${ctx.user.email}</dd>
          <dt>Sync</dt><dd>${sync?.status === 'synced' && !pending ? 'Up to date' : sync?.status === 'offline' ? 'Offline – changes are saved on this device and sync when you reconnect' : sync?.status === 'error' ? `Problem: ${sync.lastError?.message || 'unknown error'}` : pending ? `${pending} change(s) waiting to sync` : 'Waiting'}</dd>
          <dt>Last synced</dt><dd>${sync?.lastSyncedAt ? sync.lastSyncedAt.toLocaleString() : '—'}</dd></dl>
        <div class="btn-group" style="margin-top:14px"><button class="btn" data-action="syncNow">${icon('cloud')} Sync now</button><button class="btn" data-action="changePw">${icon('lock')} Change password</button><button class="btn" data-action="signOut">Sign out</button></div>
        ${legacyCount && !legacyMerged ? html`<div class="banner" style="margin-top:14px">${icon('info')}<div class="small">This browser has ${legacyCount} entries saved before you signed in. <button class="btn btn-sm" data-action="mergeLegacy">Add them to my account</button></div></div>` : ''}
        <p class="small muted" style="margin-top:12px">Your records are stored in your private CircuitTrack database and on each device you sign in on, so the app also works offline. Only your account can read them.</p>
      </section>` : ''}
      <section class="card"><div class="card-head"><h2>${icon('gear')} Preferences</h2></div>
        <form id="prefs" novalidate><div class="form-grid">
          <label class="field">Appearance<select name="theme">${options([{ value: 'system', label: 'Match device' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }], set.theme)}</select></label>
          <label class="field">Default platform<select name="defaultPlatform">${options(PLATFORMS, set.defaultPlatform, { placeholder: '—' })}</select></label>
          <label class="field">Standard workday (hours)<input name="day" value="${fmtH(set.standardDayCH)}" inputmode="decimal"></label>
          <label class="field">Standard workweek (hours)<input name="week" value="${fmtH(set.standardWeekCH)}" inputmode="decimal"></label>
          <label class="field span-2">Workweek ends on<select name="weekEndDow">${options(DOW_LONG.map((d, i) => ({ value: i, label: `${d} (${DOW_LONG[(i + 1) % 7]}–${d} weeks)` })), set.weekEndDow)}</select><span class="hint">Your Fieldglass weeks run Saturday–Friday, so this should be Friday. This week ends ${weekEnding(todayISO(), set.weekEndDow)}.</span></label>
          <label class="field">First day of work<input type="date" name="startDate" value="${set.startDate || ''}"><span class="hint">Days before this are never flagged as missing.</span></label>
          <fieldset class="span-all" style="border:0;padding:0;margin:0"><legend class="stat-label" style="margin-bottom:6px">Workdays (flagged when empty)</legend>
            <div class="chips">${DOW_LONG.map((d, i) => html`<label class="check chip"><input type="checkbox" name="wd${i}" ${set.workDays.includes(i) ? 'checked' : ''}> ${d.slice(0, 3)}</label>`)}</div></fieldset>
        </div><div class="form-actions"><button class="btn btn-primary" type="submit">Save preferences</button></div></form>
      </section>

      <section class="card"><div class="card-head"><h2>${icon('download')} Backup & restore</h2></div>
        <p class="small muted">Your data syncs to your account automatically. A backup file is an extra copy you control – handy before big changes like a large import.</p>
        <div class="btn-group"><button class="btn btn-primary" data-action="backup">${icon('download')} Export backup (.json)</button>
          <label class="btn">${icon('upload')} Restore from backup<input type="file" id="restore" accept=".json,application/json" hidden></label>
          <button class="btn" data-action="exportAll">${icon('download')} Export all data to Excel</button></div>
        <p class="small muted" style="margin-top:10px">The Excel export uses the same columns as the importer (Date, WE, Project, Circuit, Circuit Number, DOP, Hours, Tracker Hours…), so it can be re-imported.</p>
        <h3 style="margin:16px 0 8px">Automatic daily snapshots</h3>
        <p class="small muted">A copy of your data is kept in this browser once per day (last 7 days) to recover from mistakes. These are not a substitute for backup files.</p>
        ${snaps.length ? html`<div class="chips">${snaps.map(k => html`<button class="chip" data-action="snap" data-key="${k}">${k.slice(5)}</button>`)}</div>` : html`<p class="muted small">No snapshots yet.</p>`}
        <dl class="dl small" style="margin-top:16px"><dt>Records</dt><dd>${s.entries.length} entries · ${s.circuits.length} circuits · ${s.productivity.length} productivity · ${s.timerSessions.length} timer sessions</dd>
          <dt>Storage used</dt><dd>${usage ? `${(usage.usage / 1024).toFixed(0)} KB of ${(usage.quota / 1048576).toFixed(0)} MB available` : 'Unknown'}</dd>
          <dt>Persistent storage</dt><dd>${persisted === null ? 'Unknown' : persisted ? 'Granted – the browser will not auto-evict' : 'Not granted – browser may clear data under storage pressure'}</dd></dl>
      </section>

      <section class="card"><div class="card-head"><h2>${icon('calendar')} Days off</h2></div>
        <p class="small muted">Holidays, PTO and other days you didn't work. They aren't flagged as missing, and that week's expected hours drop by one standard day. You can also mark them from the timesheet.</p>
        <form id="off-form" class="btn-group" style="margin-bottom:12px" novalidate><input type="date" name="date" aria-label="Date" style="width:auto"><input name="label" placeholder="e.g. Veterans Day" aria-label="Label" style="width:auto;flex:1;min-width:140px"><button class="btn" type="submit">${icon('plus')} Add</button></form>
        ${(set.daysOff || []).length ? html`<div class="table-wrap"><table class="table"><tbody>${[...set.daysOff].sort((a, b) => b.date.localeCompare(a.date)).map(x => html`<tr><td>${fmtDate(x.date, { withDow: true })}, ${x.date.slice(0, 4)}</td><td>${x.label}</td><td class="actions"><button class="icon-btn danger" data-action="delOff" data-date="${x.date}" aria-label="Remove ${x.label}">${icon('trash')}</button></td></tr>`)}</tbody></table></div>` : html`<p class="muted small">No days off recorded.</p>`}
      </section>

      <section class="card"><div class="card-head"><h2>${icon('history')} Edit history</h2></div>
        <p class="small muted">Recent changes (up to 500 kept). Deleted entries can also be undone right after deleting.</p>
        <div class="table-wrap" style="max-height:340px;overflow:auto"><table class="table"><thead><tr><th>When</th><th>Change</th><th></th></tr></thead><tbody>
          ${s.history.slice(0, 100).map(h => html`<tr><td class="small tabnum" style="white-space:nowrap">${new Date(h.ts).toLocaleString()}</td><td>${h.label}${h.changes?.[0]?.kind === 'entry' ? html` <span class="small muted">${describeEntryChange(s, h.changes[0])}</span>` : ''}</td><td class="actions">${canRestore(s, h) ? html`<button class="btn btn-sm" data-action="restore" data-id="${h.id}">Restore</button>` : ''}</td></tr>`)}
        </tbody></table></div>
      </section>

      <section class="card"><div class="card-head"><h2>${icon('warn')} Data management</h2></div>
        ${hasSample ? html`<p><b>Sample data is loaded.</b> It is labelled "Sample" and is not real.</p><button class="btn" data-action="removeSample">Remove sample data</button>` : html`<p class="small muted">Sample data lets you try the app with clearly labelled made-up records.</p><button class="btn" data-action="loadSample">Load sample data</button>`}
        <hr style="border:0;border-top:1px solid var(--c-border);margin:18px 0">
        <p class="small muted">Permanently erase all entries, circuits, productivity and timer records from your account on every device. Export a backup first.</p>
        <button class="btn btn-danger" data-action="erase">${icon('trash')} Erase all data</button>
        <hr style="border:0;border-top:1px solid var(--c-border);margin:18px 0">
        <p class="small muted">CircuitTrack v1.0 · all calculations use exact hundredths of an hour. Press <span class="kbd">?</span> for keyboard shortcuts.</p>
      </section>
    </div>`);

    el.querySelector('#prefs').addEventListener('submit', ev => {
      ev.preventDefault();
      const f = ev.target; const d = formData(f);
      const day = toCH(d.day); const week = toCH(d.week);
      const errs = [];
      if (!(day > 0 && day <= 2400)) errs.push('Standard workday must be between 0 and 24 hours.');
      if (!(week > 0 && week <= 16800)) errs.push('Standard workweek must be a positive number of hours.');
      if (errs.length) return showErrors(f, errs);
      store.updateSettings({ theme: d.theme, defaultPlatform: d.defaultPlatform, standardDayCH: day, standardWeekCH: week, weekEndDow: Number(d.weekEndDow), startDate: d.startDate || '', workDays: [0, 1, 2, 3, 4, 5, 6].filter(i => d[`wd${i}`]) });
      toast('Preferences saved.');
    });
    el.querySelector('#off-form').addEventListener('submit', ev => {
      ev.preventDefault();
      const f = ev.target; const date = f.elements.date.value; const label = f.elements.label.value.trim() || 'Day off';
      if (!isISODate(date)) return toast('Pick a date.', { type: 'error' });
      const list = (store.state.settings.daysOff || []).filter(x => x.date !== date);
      store.updateSettings({ daysOff: [...list, { date, label }] });
      toast(`${fmtDate(date, { withDow: true })} added as ${label}.`); draw();
    });
    el.querySelector('#restore').addEventListener('change', async e => {
      const file = e.target.files[0]; if (!file) return;
      try {
        const obj = JSON.parse(await file.text());
        const n = obj?.data?.entries?.length ?? 0;
        if (!await confirmDialog({ title: 'Replace all data in your account?', message: `Restore "${file.name}" (${n} entries, exported ${obj?.exportedAt ? new Date(obj.exportedAt).toLocaleString() : 'unknown date'})?\n\nThis REPLACES everything in your CircuitTrack account, on all your devices. Today's automatic snapshot lets you go back if needed.`, confirmLabel: 'Replace data', danger: true })) return;
        await store.snapshotIfNeeded();
        store.importBackup(obj);
        toast('Backup restored.');
        ctx.refresh();
      } catch (err) { toast(`Could not restore: ${err.message}`, { type: 'error', timeout: 9000 }); }
      e.target.value = '';
    });
  };

  onActions(el, {
    backup: async () => {
      await store.flush();
      downloadBlob(new Blob([JSON.stringify(store.exportBackup(), null, 1)], { type: 'application/json' }), `CircuitTrack backup ${todayISO()}.json`);
      toast('Backup file downloaded.');
    },
    exportAll: async () => {
      if (!window.ExcelJS) return toast('Excel library not loaded.', { type: 'error' });
      const buf = await buildWorkbook(window.ExcelJS, allDataSpecs(store.state));
      downloadBlob(new Blob([buf], { type: XLSX_MIME }), `CircuitTrack all data ${todayISO()}.xlsx`);
      toast('Excel export downloaded.');
    },
    snap: async b => {
      if (!await confirmDialog({ title: `Restore snapshot from ${b.dataset.key.slice(5)}?`, message: 'This replaces your current data with the copy saved on that day. Export a backup first if unsure.', confirmLabel: 'Restore snapshot', danger: true })) return;
      await store.restoreSnapshot(b.dataset.key); toast('Snapshot restored.'); ctx.refresh();
    },
    restore: b => {
      const h = store.state.history.find(x => x.id === b.dataset.id);
      const ch = h.changes[0];
      if (ch.before && !store.get('entries', ch.id)) { store.restoreEntry(ch.before); toast('Entry restored.'); }
      else if (ch.before && store.get('entries', ch.id)) { store.saveEntry({ ...ch.before }, { allowDuplicate: true }); toast('Previous values restored.'); }
      draw();
    },
    delOff: b => { store.updateSettings({ daysOff: (store.state.settings.daysOff || []).filter(x => x.date !== b.dataset.date) }); toast('Day off removed.'); draw(); },
    syncNow: async () => { await ctx.sync.sync(); toast(ctx.sync.status === 'synced' ? 'Synced.' : 'Could not sync right now – changes are kept on this device.', { type: ctx.sync.status === 'synced' ? 'success' : 'warn' }); draw(); },
    mergeLegacy: async () => {
      const legacy = await ctx.base.get('state');
      ctx.mergeLegacyNow({ ...legacy, circuits: legacy.circuits.filter(c => !c.sample), entries: legacy.entries.filter(e => !e.sample), productivity: (legacy.productivity || []).filter(x => !x.sample) });
      await ctx.base.set(`legacy-merged:${ctx.user.id}`, true); draw();
    },
    changePw: () => changePassword(ctx),
    signOut: () => {
      const pending = ctx.sync.pending();
      modal({
        title: 'Sign out?',
        content: html`<form>${pending ? html`<div class="banner warn">${icon('warn')}<div>${pending} change(s) haven't synced yet. CircuitTrack will try to sync them first – stay online until it finishes.</div></div>` : ''}
          <label class="check"><input type="checkbox" name="remove" checked> Remove my data from this device (recommended on shared devices)</label>
          <p class="small muted" style="margin-top:10px">Your data stays in your account. Sign in again to get it back.</p>
          <div class="form-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn-primary" type="submit">Sign out</button></div></form>`,
        onMount: (mel) => mel.querySelector('form').addEventListener('submit', ev => {
          ev.preventDefault();
          const b = ev.target.querySelector('button[type=submit]'); b.disabled = true; b.textContent = 'Signing out…';
          ctx.signOut({ removeLocal: ev.target.elements.remove.checked });
        }),
      });
    },
    loadSample: () => { loadSampleData(store); draw(); },
    removeSample: async () => { if (await confirmDialog({ title: 'Remove sample data?', message: 'All records marked Sample will be removed. Your real data is not affected.', confirmLabel: 'Remove' })) { store.removeSampleData(); toast('Sample data removed.'); draw(); } },
    erase: async () => {
      if (!await confirmDialog({ title: 'Erase ALL data?', message: 'Every entry, circuit, productivity record and timer session in your account will be deleted, on all devices. This cannot be undone except from a backup file or snapshot.', confirmLabel: 'Continue', danger: true })) return;
      modal({
        title: 'Type ERASE to confirm',
        content: html`<form><label class="field">Confirmation<input name="c" autocomplete="off" autofocus></label><div class="form-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn-danger" type="submit">Erase everything</button></div></form>`,
        onMount: (mel, close) => mel.querySelector('form').addEventListener('submit', async ev => {
          ev.preventDefault();
          if (ev.target.elements.c.value.trim() !== 'ERASE') return showErrors(ev.target, ['Type ERASE in capitals.']);
          await store.snapshotIfNeeded();
          store.clearAll(); close(); toast('All data erased.'); ctx.refresh();
        }),
      });
    },
  });

  draw();
}

function changePassword(ctx) {
  modal({
    title: 'Change password',
    content: html`<form novalidate>
      <input type="email" name="username" value="${ctx.user.email}" autocomplete="username" hidden>
      <label class="field">New password (at least ${MIN_PASSWORD} characters)<input type="password" name="pw" autocomplete="new-password" autofocus></label>
      <label class="field" style="margin-top:12px">Confirm new password<input type="password" name="pw2" autocomplete="new-password"></label>
      <div class="form-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn-primary" type="submit">Save password</button></div></form>`,
    onMount: (mel, close) => mel.querySelector('form').addEventListener('submit', async ev => {
      ev.preventDefault();
      const f = ev.target.elements;
      if (f.pw.value.length < MIN_PASSWORD) return showErrors(ev.target, [`Password must be at least ${MIN_PASSWORD} characters.`]);
      if (f.pw.value !== f.pw2.value) return showErrors(ev.target, ["The two passwords don't match."]);
      const { error } = await ctx.client.auth.updateUser({ password: f.pw.value });
      f.pw.value = ''; f.pw2.value = '';
      if (error) return showErrors(ev.target, [friendlyError(error)]);
      close(); toast('Password changed.');
    }),
  });
}

function describeEntryChange(s, ch) {
  const e = ch.after || ch.before; if (!e) return '';
  return `${e.date} · ${circuitById(s, e.circuitId)?.name || '?'} · ${fmtH(e.hoursCH)} h`;
}
function canRestore(s, h) {
  const ch = h.changes?.[0];
  return h.changes?.length === 1 && ch.kind === 'entry' && ch.before && circuitById(s, ch.before.circuitId);
}

export function allDataSpecs(s) {
  const we = d => weekEnding(d, s.settings.weekEndDow);
  const entries = [...s.entries].sort((a, b) => a.date.localeCompare(b.date)).map(e => {
    const c = circuitById(s, e.circuitId);
    return { date: e.date, we: we(e.date), project: c?.project, circuit: c?.name, number: c?.number, dop: c?.dop, hours: e.hoursCH, tracker: e.trackerCH, trackerStatus: e.trackerCH != null ? '' : e.trackerStatus === 'missing' ? '' : e.trackerStatus, platform: e.platform || c?.platform, status: e.projectStatus, source: e.source, notes: e.notes, sample: e.sample ? 'SAMPLE' : '' };
  });
  const circuits = s.circuits.map(c => ({ iph: c.iph, inspectionId: c.inspectionId, images: c.imagesTotal, findings: c.findings, tier1: c.tier1, name: c.name, number: c.number, dop: c.dop, project: c.project, platform: c.platform, status: c.status, start: c.startDate, done: c.completionDate, cum: c.trackerCumCH, cumStatus: c.trackerCumCH != null ? '' : c.trackerCumStatus, cumAsOf: c.trackerCumAsOf, archived: c.archived ? 'Yes' : '', notes: c.notes, sample: c.sample ? 'SAMPLE' : '' }));
  const prod = s.productivity.map(p => ({ date: p.date, circuit: circuitById(s, p.circuitId)?.name, platform: p.platform, images: p.images, review: p.reviewCH, notes: p.notes, sample: p.sample ? 'SAMPLE' : '' }));
  return [
    { name: 'Entries', columns: [{ header: 'Date', key: 'date', type: 'date', width: 12 }, { header: 'WE', key: 'we', type: 'date', width: 12 }, { header: 'Project', key: 'project', width: 16 }, { header: 'Circuit', key: 'circuit', width: 20 }, { header: 'Circuit Number', key: 'number', type: 'text', width: 14 }, { header: 'DOP', key: 'dop', type: 'text' }, { header: 'Hours', key: 'hours', type: 'hours' }, { header: 'Tracker Hours', key: 'tracker', type: 'hours' }, { header: 'Tracker Status', key: 'trackerStatus' }, { header: 'Platform', key: 'platform' }, { header: 'Status', key: 'status' }, { header: 'Source', key: 'source' }, { header: 'Notes', key: 'notes', width: 30 }, { header: 'Sample', key: 'sample' }], rows: entries },
    { name: 'Circuits', columns: [{ header: 'Circuit', key: 'name', width: 20 }, { header: 'Circuit Number', key: 'number', type: 'text', width: 14 }, { header: 'DOP', key: 'dop', type: 'text' }, { header: 'Project', key: 'project', width: 16 }, { header: 'Platform', key: 'platform' }, { header: 'Status', key: 'status' }, { header: 'Start', key: 'start', type: 'date' }, { header: 'Completed', key: 'done', type: 'date' }, { header: 'Cumulative Tracker', key: 'cum', type: 'hours' }, { header: 'Cumulative Status', key: 'cumStatus' }, { header: 'Cumulative As Of', key: 'cumAsOf', type: 'date' }, { header: 'Inspection ID', key: 'inspectionId', type: 'text', width: 15 }, { header: 'Images', key: 'images' }, { header: 'Img/h', key: 'iph' }, { header: 'Findings', key: 'findings' }, { header: 'Tier 1', key: 'tier1' }, { header: 'Archived', key: 'archived' }, { header: 'Notes', key: 'notes', width: 30 }, { header: 'Sample', key: 'sample' }], rows: circuits },
    { name: 'Productivity', columns: [{ header: 'Date', key: 'date', type: 'date' }, { header: 'Circuit', key: 'circuit', width: 20 }, { header: 'Platform', key: 'platform' }, { header: 'Images', key: 'images' }, { header: 'Review Hours', key: 'review', type: 'hours' }, { header: 'Notes', key: 'notes', width: 30 }, { header: 'Sample', key: 'sample' }], rows: prod },
  ];
}
