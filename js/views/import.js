import { html, icon, setHTML, onActions, toast, options, confirmDialog, esc } from '../ui/dom.js';
import { fmtH } from '../core/hours.js';
import { fmtUS, fmtDate, weekEnding, fmtWeek } from '../core/dates.js';
import { FIELDS, detectHeaderRow, autoMap, refineMap, detectTrackerMode, interpretRows, buildChanges, fingerprint, rowHasErrors } from '../core/importer.js';
import { readWorkbook, readCSVText } from '../core/excel.js';
import { PLATFORMS, newId, circuitLabel } from '../core/model.js';

export default function importView(el, ctx) {
  const { store } = ctx;
  const st = { file: null, sheets: [], sheetIdx: 0, headerRow: 0, map: {}, trackerMode: 'daily', platform: store.state.settings.defaultPlatform, overrides: new Map(), rows: [], fp: null, result: null, autoNotes: [] };

  const grid = () => st.sheets[st.sheetIdx]?.grid || [];

  const analyse = () => {
    st.rows = interpretRows(grid(), st.headerRow, st.map, store.state, { trackerMode: st.trackerMode, endDow: store.state.settings.weekEndDow, defaultPlatform: st.platform });
    for (const r of st.rows) {
      const o = st.overrides.get(r.rowNum);
      if (o === 'skip' && r.action !== 'skip') { r.action = 'skip'; r.skipReason = 'user'; r.issues.push({ level: 'info', msg: 'Skipped by you' }); }
      if (o === 'import' && r.skipReason === 'duplicate') { r.action = 'import'; r.skipReason = null; r.issues.push({ level: 'warn', msg: 'Duplicate – importing anyway (your choice)' }); }
    }
  };

  const selectSheet = i => {
    st.sheetIdx = i; st.overrides = new Map();
    const hr = detectHeaderRow(grid());
    st.headerRow = hr >= 0 ? hr : 0;
    st.fp = `${st.file.name}|${st.sheets[i].name}|${fingerprint(grid())}`;
    autoSetup();
  };

  // Map columns from headers, then check the data for known layouts and repeated tracker totals.
  const autoSetup = () => {
    const r = refineMap(grid(), st.headerRow, autoMap(grid()[st.headerRow] || []));
    st.map = r.map; st.autoNotes = [...r.notes];
    st.trackerMode = 'daily';
    analyse();
    const t = detectTrackerMode(st.rows);
    if (t.mode === 'cumulative') { st.trackerMode = 'cumulative'; st.autoNotes.push(t.reason); analyse(); }
  };

  const draw = () => {
    const s = store.state;
    const batches = s.importBatches.filter(b => !b.removed).slice().reverse();
    if (!st.file) {
      setHTML(el, html`<section class="card">
        <div class="card-head"><h2>${icon('upload')} Import timesheet spreadsheet</h2></div>
        <div class="dropzone" id="drop"><div>${icon('upload')}</div><p><b>Drop an Excel (.xlsx) or CSV file here</b></p><p class="muted">or</p>
          <label class="btn btn-primary">Choose file<input type="file" id="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" hidden></label>
          <p class="small muted" style="margin-top:12px">Recognised columns: <b>Date · WE · Project · Circuit · DOP · Hours · Tracker Hours</b> (plus optional Circuit Number, Platform, Status, Notes). You can map columns yourself on the next step. Nothing is saved until you press Import.</p></div>
        <div class="banner" style="margin-top:16px">${icon('info')}<div class="small"><b>How values are handled.</b> Circuit numbers and DOP are kept as text, so leading zeros survive. Text such as "Started" or "No tracker hours" becomes a status or note – never a number. Blank tracker hours stay blank (not zero). Hours are recorded on the date in each row; a circuit's completion date never moves hours. Rows that already exist (same date, circuit and hours) are skipped. Older <b>.xls</b> files: open in Excel and Save As .xlsx first.</div></div>
      </section>
      ${batches.length ? html`<section class="card" style="margin-top:16px"><div class="card-head"><h3>Previous imports</h3></div><div class="table-wrap"><table class="table"><thead><tr><th>File</th><th>Imported</th><th class="num">Entries</th><th class="num">New circuits</th><th></th></tr></thead><tbody>
        ${batches.map(b => html`<tr><td>${b.fileName}${b.sheet ? html` <span class="muted">· ${b.sheet}</span>` : ''}</td><td>${new Date(b.importedAt).toLocaleString()}</td><td class="num">${b.entries}</td><td class="num">${b.circuits}</td><td class="actions"><button class="btn btn-sm" data-action="undo" data-id="${b.id}">Remove these entries</button></td></tr>`)}
      </tbody></table></div></section>` : ''}`);
      const input = el.querySelector('#file');
      input.addEventListener('change', () => input.files[0] && load(input.files[0]));
      const drop = el.querySelector('#drop');
      ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('drag'); }));
      ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('drag'); }));
      drop.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) load(f); });
      return;
    }

    const g = grid();
    const header = g[st.headerRow] || [];
    const colOpts = header.map((c, i) => ({ value: i, label: `${colName(i)}: ${c?.t || '(blank)'}` }));
    const counts = { import: 0, note: 0, skip: 0, err: 0 };
    for (const r of st.rows) { if (rowHasErrors(r) && r.action !== 'skip') counts.err++; else if (r.action === 'import') counts.import++; else if (r.action === 'note-only') counts.note++; else counts.skip++; }
    const changes = buildChanges(st.rows, store.state, { trackerMode: st.trackerMode, batchId: 'preview', defaultPlatform: st.platform });
    const seenBefore = s.importBatches.find(b => !b.removed && b.fingerprint === st.fp);
    const missingRequired = FIELDS.filter(f => f.required && !(st.map[f.key] >= 0));

    setHTML(el, html`
      ${st.result ? html`<div class="banner">${icon('check')}<div><b>Imported ${st.result.entries} entries and ${st.result.circuits} new circuits from ${st.result.sheet}.</b> ${st.result.weeks.length ? html`Weeks updated: ${st.result.weeks.map(w => html`<a href="#/timesheet?we=${w}">${fmtWeek(w)}</a>`).reduce((a, b) => html`${a}, ${b}`)}.` : ''} You can import another sheet below, or <button class="btn btn-sm" data-action="undo" data-id="${st.result.batchId}">Undo this import</button></div></div>` : ''}
      ${seenBefore ? html`<div class="banner warn">${icon('warn')}<div><b>This sheet was already imported</b> on ${new Date(seenBefore.importedAt).toLocaleString()}. Rows already in CircuitTrack are marked as duplicates and skipped.</div></div>` : ''}
      ${st.autoNotes.length ? html`<div class="banner">${icon('info')}<div><b>Adjusted automatically for this file</b><ul style="margin:6px 0 0;padding-left:18px">${st.autoNotes.map(n => html`<li>${n}</li>`)}</ul></div></div>` : ''}
      <section class="card" style="margin-bottom:16px">
        <div class="card-head"><h2>${icon('table')} ${st.file.name}</h2><button class="btn btn-subtle" data-action="reset">${icon('x')} Choose another file</button></div>
        <div class="form-grid">
          ${st.sheets.length > 1 ? html`<label class="field">Sheet<select id="sheet">${options(st.sheets.map((x, i) => ({ value: i, label: `${x.name} (${x.grid.length} rows)` })), st.sheetIdx)}</select></label>` : ''}
          <label class="field">Header row<input type="number" id="hdr" min="1" max="${g.length}" value="${st.headerRow + 1}"></label>
          <label class="field">Tracker column contains<select id="tmode">${options([{ value: 'daily', label: 'Daily tracker hours (per row)' }, { value: 'cumulative', label: 'Circuit cumulative totals' }], st.trackerMode)}</select><span class="hint">${st.trackerMode === 'daily' ? 'Each row\'s value is that day\'s tracker hours.' : 'Latest value per circuit is stored once as its total – never added per day.'}</span></label>
          <label class="field">Platform for new circuits<select id="plat">${options(PLATFORMS, st.platform, { placeholder: '—' })}</select></label>
        </div>
        <h3 style="margin:16px 0 8px">Column mapping</h3>
        <div class="map-grid">${FIELDS.map(f => html`<label class="field">${f.label}${f.required ? ' *' : ''}<select data-map="${f.key}">${options(colOpts, st.map[f.key] >= 0 ? st.map[f.key] : '', { placeholder: '— not in file —' })}</select></label>`)}</div>
        ${missingRequired.length ? html`<div class="banner bad" style="margin-top:12px">${icon('warn')}<div>Map these required columns: ${missingRequired.map(f => f.label).join(', ')}</div></div>` : ''}
      </section>

      <section class="card">
        <div class="card-head"><h2>Preview</h2>
          <div class="btn-group"><span class="badge green">${counts.import} to import</span><span class="badge blue">${counts.note} notes/status only</span><span class="badge">${counts.skip} skipped</span><span class="badge red">${counts.err} need fixing</span><span class="badge">${changes.newCircuits.length} new circuits</span></div></div>
        ${changes.newCircuits.length ? html`<p class="small muted">New circuits: ${changes.newCircuits.map(c => circuitLabel(c)).join(' · ')}</p>` : ''}
        <p class="small muted">Edit a cell to correct it (the original file is not changed). Rows with errors are not imported until fixed or skipped.</p>
        <div class="table-wrap" style="max-height:60vh;overflow:auto"><table class="table preview-table"><thead><tr><th>Row</th><th>Action</th><th>Date</th><th>Circuit</th><th>Circuit #</th><th>DOP</th><th class="num">Hours</th><th class="num">Tracker</th><th>Notes / issues</th></tr></thead><tbody>
          ${st.rows.map(r => { const err = rowHasErrors(r); return html`<tr class="${err && r.action !== 'skip' ? 'row-error' : r.action === 'skip' ? 'row-skip' : ''}">
            <td class="muted">${r.rowNum}</td>
            <td><select data-act="${r.rowNum}" aria-label="Action for row ${r.rowNum}" style="width:auto">${options([{ value: 'auto', label: r.action === 'note-only' ? 'Notes only' : r.action === 'skip' ? 'Skip' : 'Import' }, { value: 'skip', label: 'Skip' }, ...(r.skipReason === 'duplicate' ? [{ value: 'import', label: 'Import anyway' }] : [])], st.overrides.get(r.rowNum) || 'auto')}</select></td>
            <td>${cellEdit(r, 'date', st.map, r.date ? fmtUS(r.date) : r.raw.date)}</td>
            <td>${cellEdit(r, 'circuit', st.map, r.circuitName)}</td>
            <td>${cellEdit(r, 'circuitNumber', st.map, r.circuitNumber)}</td>
            <td>${cellEdit(r, 'dop', st.map, r.dop)}</td>
            <td class="num">${cellEdit(r, 'hours', st.map, r.hoursCH !== null ? fmtH(r.hoursCH) : r.raw.hours)}</td>
            <td class="num">${r.trackerCH !== null ? fmtH(r.trackerCH) : r.trackerStatus !== 'missing' ? html`<span class="badge">${r.trackerStatus}</span>` : html`<span class="muted">—</span>`}</td>
            <td>${r.status ? html`<span class="badge blue">${r.status}</span> ` : ''}${r.issues.map(i => html`<span class="issue ${i.level}">${i.msg}</span>`)}</td></tr>`; })}
        </tbody></table></div>
        <div class="form-actions"><button class="btn" data-action="reset">Cancel</button><button class="btn btn-primary btn-lg" data-action="import" ${missingRequired.length || !(counts.import + counts.note) ? 'disabled' : ''}>${icon('upload')} Import ${counts.import} entries</button></div>
      </section>`);

    const sheetSel = el.querySelector('#sheet');
    if (sheetSel) sheetSel.onchange = e => { selectSheet(Number(e.target.value)); st.result = null; draw(); };
    el.querySelector('#hdr').onchange = e => { const n = Number(e.target.value) - 1; if (n >= 0 && n < g.length) { st.headerRow = n; autoSetup(); draw(); } };
    el.querySelector('#tmode').onchange = e => { st.trackerMode = e.target.value; analyse(); draw(); };
    el.querySelector('#plat').onchange = e => { st.platform = e.target.value; analyse(); draw(); };
    el.querySelectorAll('[data-map]').forEach(sel => { sel.onchange = () => { st.map[sel.dataset.map] = sel.value === '' ? -1 : Number(sel.value); analyse(); draw(); }; });
    el.querySelectorAll('[data-act]').forEach(sel => { sel.onchange = () => { const n = Number(sel.dataset.act); if (sel.value === 'auto') st.overrides.delete(n); else st.overrides.set(n, sel.value); analyse(); draw(); }; });
    el.querySelectorAll('[data-edit]').forEach(inp => {
      inp.onchange = () => {
        const [rowNum, field] = inp.dataset.edit.split(':');
        const col = st.map[field];
        const row = g[Number(rowNum) - 1];
        while (row.length <= col) row.push({ v: null, t: '' });
        row[col] = { v: inp.value.trim() === '' ? null : inp.value.trim(), t: inp.value.trim() };
        analyse(); draw();
      };
    });
  };

  async function load(file) {
    try {
      if (/\.xls$/i.test(file.name)) throw new Error('Old .xls format is not supported. Open the file in Excel and use Save As → Excel Workbook (.xlsx).');
      let sheets;
      if (/\.csv$/i.test(file.name) || file.type === 'text/csv') sheets = readCSVText(await file.text());
      else {
        if (!window.ExcelJS) throw new Error('Excel library did not load.');
        sheets = await readWorkbook(window.ExcelJS, await file.arrayBuffer());
      }
      sheets = sheets.filter(x => x.grid.some(r => r.some(c => c.t !== '')));
      if (!sheets.length) throw new Error('The file has no data.');
      st.file = file; st.sheets = sheets; st.result = null;
      // Pick the first sheet with a recognisable header.
      const best = sheets.findIndex(x => detectHeaderRow(x.grid) >= 0);
      selectSheet(best >= 0 ? best : 0);
      draw();
    } catch (err) {
      console.error(err);
      toast(`Could not read ${file.name}: ${err.message}`, { type: 'error', timeout: 10000 });
    }
  }

  onActions(el, {
    reset: () => { st.file = null; st.sheets = []; st.result = null; draw(); },
    import: async () => {
      const errs = st.rows.filter(r => rowHasErrors(r) && r.action !== 'skip').length;
      if (errs && !await confirmDialog({ title: 'Some rows need fixing', message: `${errs} row(s) have errors and will NOT be imported. Import the rest now?`, confirmLabel: 'Import the rest' })) return;
      const batchId = newId('b');
      const changes = buildChanges(st.rows, store.state, { trackerMode: st.trackerMode, batchId, defaultPlatform: st.platform });
      if (!changes.newEntries.length && !changes.newCircuits.length && !changes.circuitUpdates.size) return toast('Nothing new to import.', { type: 'info' });
      store.applyImport(changes, { id: batchId, fileName: st.file.name, sheet: st.sheets[st.sheetIdx].name, importedAt: new Date().toISOString(), fingerprint: st.fp, trackerMode: st.trackerMode });
      const weeks = [...new Set(changes.newEntries.map(e => weekEnding(e.date, store.state.settings.weekEndDow)))].sort();
      st.result = { batchId, entries: changes.newEntries.length, circuits: changes.newCircuits.length, sheet: st.sheets[st.sheetIdx].name, weeks };
      toast(`Imported ${changes.newEntries.length} entries.`);
      analyse(); draw(); window.scrollTo(0, 0);
    },
    undo: async b => {
      const batch = store.state.importBatches.find(x => x.id === b.dataset.id);
      if (!await confirmDialog({ title: 'Remove imported entries?', message: `This removes the ${batch?.entries ?? ''} time entries added by "${batch?.fileName}". Circuits created by the import are kept (delete or archive them on the Circuits page).`, confirmLabel: 'Remove entries', danger: true })) return;
      store.undoImport(b.dataset.id);
      if (st.result?.batchId === b.dataset.id) st.result = null;
      toast('Imported entries removed.');
      if (st.file) analyse();
      draw();
    },
  });

  draw();
}

function colName(i) { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }

function cellEdit(r, field, map, value) {
  if (!(map[field] >= 0)) return html`<span>${value || ''}</span>`;
  const hasErr = r.issues.some(i => i.level === 'error' && ((field === 'date' && /date/i.test(i.msg)) || (field === 'hours' && /hours/i.test(i.msg)) || (field === 'circuit' && /circuit/i.test(i.msg))));
  return html`<input data-edit="${r.rowNum}:${field}" value="${value ?? ''}" aria-label="${field} for row ${r.rowNum}" style="min-width:${field === 'circuit' ? 120 : 80}px;${hasErr ? 'border-color:var(--c-bad)' : ''}">`;
}
