// Spreadsheet import: header detection, column mapping, row interpretation,
// duplicate detection and change-set building. Works on a neutral "grid":
//   grid = rows[] of cells { v: raw value (number | string | Date | null), t: displayed text }
// so it can be tested without a browser or spreadsheet library.
import { toCH } from './hours.js';
import { parseDateValue, weekEnding, isISODate } from './dates.js';
import { cleanCode, findCircuit, makeCircuit, makeEntry, normName, CIRCUIT_STATUSES } from './model.js';

export const FIELDS = [
  { key: 'date', label: 'Date', required: true, aliases: ['date', 'work date', 'day', 'date worked'] },
  { key: 'we', label: 'WE (week ending)', aliases: ['we', 'w/e', 'w.e.', 'week ending', 'week end', 'workweek', 'week ending date', 'wk ending'] },
  { key: 'project', label: 'Project', aliases: ['project', 'project name', 'job'] },
  { key: 'circuit', label: 'Circuit name', required: true, aliases: ['circuit', 'circuit name', 'ckt', 'feeder'] },
  { key: 'circuitNumber', label: 'Circuit number', aliases: ['circuit number', 'circuit #', 'circuit no', 'circuit no.', 'circuit num', 'ckt #', 'ckt number', 'circuit id'] },
  { key: 'dop', label: 'DOP', aliases: ['dop', 'dop #', 'dop number', 'dop no', 'dop no.'] },
  { key: 'hours', label: 'Hours', required: true, aliases: ['hours', 'hrs', 'actual hours', 'hours worked', 'time'] },
  { key: 'tracker', label: 'Tracker hours', aliases: ['tracker hours', 'tracker', 'tracker hrs', 'tracked hours', 'platform hours'] },
  { key: 'platform', label: 'Platform', aliases: ['platform', 'inspection platform', 'tool'] },
  { key: 'status', label: 'Status', aliases: ['status', 'project status', 'circuit status'] },
  { key: 'notes', label: 'Notes', aliases: ['notes', 'note', 'comments', 'comment', 'remarks'] },
];

const norm = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Week given as a range, e.g. "10/31-11/06", "10/31/2026 – 11/06/2026" or
 * "10/31 to 11/6". Returns the END date (week ending). Without a year, the year
 * is taken from the row's own date (moving to next/previous year across New Year).
 */
export function parseWeekRange(text, rowDate) {
  const m = /^\s*(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s*(?:-|–|—|to)\s*(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s*$/i.exec(String(text ?? ''));
  if (!m) return null;
  const mo = +m[4]; const d = +m[5];
  let y = m[6] ? +m[6] : null;
  if (y !== null && y < 100) y += 2000;
  if (y === null) {
    if (!rowDate) return null;
    y = +rowDate.slice(0, 4);
    const rowMo = +rowDate.slice(5, 7);
    if (rowMo === 12 && mo === 1) y += 1;
    else if (rowMo === 1 && mo === 12) y -= 1;
  }
  return parseDateValue(`${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
}

/**
 * Look at the data under the mapped columns and correct common layouts:
 * if the "Circuit" column holds only number codes (e.g. 0002914) and the
 * "Project" column holds names, then Circuit = circuit number and
 * Project = circuit name. Returns { map, notes }.
 */
export function refineMap(grid, headerRow, map) {
  const notes = [];
  const next = { ...map };
  const values = col => grid.slice(headerRow + 1).map(r => String(r?.[col]?.t ?? '').trim()).filter(v => v && !/total/i.test(v));
  const isCodes = col => { const v = values(col); return v.length > 0 && v.filter(x => /^\d{3,}$/.test(x)).length / v.length >= 0.9; };
  if (next.circuit >= 0 && next.circuitNumber < 0 && isCodes(next.circuit)) {
    const codeCol = next.circuit;
    if (next.project >= 0 && !isCodes(next.project)) {
      next.circuitNumber = codeCol;
      next.circuit = next.project;
      next.project = -1;
      notes.push('The Circuit column holds circuit numbers and the Project column holds circuit names, so they have been mapped that way. Change the mapping below if that is wrong.');
    } else {
      next.circuitNumber = codeCol;
      notes.push('The Circuit column holds number codes, so it is used as the circuit number (and as the name until you rename the circuit).');
    }
  }
  return { map: next, notes };
}

/**
 * Decide whether a tracker column holds daily values or a circuit total that
 * is repeated on every row. If every circuit with several numeric values shows
 * the same value on each row, the value is treated as a circuit total, so it
 * is stored once rather than added once per day.
 */
export function detectTrackerMode(rows) {
  const byCircuit = new Map();
  for (const r of rows) {
    if (r.action === 'skip' || r.trackerCH === null) continue;
    const k = r.circuitNumber ? `n:${r.circuitNumber}` : `name:${normName(r.circuitName)}|${r.dop}`;
    if (!byCircuit.has(k)) byCircuit.set(k, []);
    byCircuit.get(k).push(r.trackerCH);
  }
  const multi = [...byCircuit.values()].filter(v => v.length > 1);
  if (!multi.length) return { mode: 'daily', reason: null };
  const repeated = multi.filter(v => v.every(x => x === v[0])).length;
  if (repeated / multi.length >= 0.8) {
    return { mode: 'cumulative', reason: `Tracker Hours repeats the same value on every row for ${repeated} of ${multi.length} circuits (e.g. one total copied onto each day), so it is treated as one total per circuit and not added day by day.` };
  }
  return { mode: 'daily', reason: null };
}

/** Find the header row within the first 15 rows. Returns index or -1. */
export function detectHeaderRow(grid) {
  let best = -1; let bestScore = 0;
  for (let r = 0; r < Math.min(15, grid.length); r++) {
    const texts = (grid[r] || []).map(c => norm(c?.t));
    const score = FIELDS.filter(f => texts.some(t => f.aliases.includes(t))).length;
    if (score > bestScore) { best = r; bestScore = score; }
  }
  return bestScore >= 2 ? best : -1;
}

/** Map field -> column index by header text. Unmatched fields map to -1. */
export function autoMap(headerCells) {
  const texts = headerCells.map(c => norm(c?.t));
  const used = new Set();
  const map = {};
  for (const f of FIELDS) {
    let idx = texts.findIndex((t, i) => !used.has(i) && f.aliases.includes(t));
    map[f.key] = idx;
    if (idx >= 0) used.add(idx);
  }
  return map;
}

/**
 * Classify a non-numeric text in a tracker/hours cell.
 * "No tracker hours", "N/A" -> unavailable; "Pending" -> pending;
 * "Started", "Completed", "Paused" -> circuit status; anything else -> note.
 */
export function classifyText(text) {
  const t = norm(text);
  if (!t) return { kind: 'empty' };
  if (/^(no tracker( hours| hrs)?|no tracker data|n\/?a|none|not available|unavailable|no hours)$/.test(t)) return { kind: 'tracker', status: 'unavailable' };
  if (/^(pending|tbd|waiting|awaiting( tracker)?)$/.test(t)) return { kind: 'tracker', status: 'pending' };
  if (/^(started|start|in progress|working)$/.test(t)) return { kind: 'status', status: 'In Progress' };
  if (/^(completed?|done|finished)$/.test(t)) return { kind: 'status', status: 'Completed' };
  if (/^(paused|on hold|hold)$/.test(t)) return { kind: 'status', status: 'Paused' };
  if (/^not started$/.test(t)) return { kind: 'status', status: 'Not Started' };
  return { kind: 'note' };
}

function cellAt(row, idx) {
  if (idx === undefined || idx < 0 || !row) return { v: null, t: '' };
  return row[idx] || { v: null, t: '' };
}

function numericCH(cell) {
  if (cell.v === null || cell.v === undefined || cell.v === '') return { ch: null, text: '' };
  if (typeof cell.v === 'number') return { ch: toCH(cell.v), text: cell.t };
  const ch = toCH(cell.t);
  if (ch === null) return { ch: null, text: '' };
  if (Number.isNaN(ch)) return { ch: null, text: String(cell.t).trim() };
  return { ch, text: cell.t };
}

/**
 * Interpret data rows. Never invents values: anything not understood is kept
 * as text and flagged.
 * options: { trackerMode: 'daily' | 'cumulative', endDow, defaultPlatform }
 */
export function interpretRows(grid, headerRow, map, state, options = {}) {
  const { trackerMode = 'daily', endDow = 5 } = options;
  const rows = [];
  const seenKeys = new Map();
  for (let r = headerRow + 1; r < grid.length; r++) {
    const row = grid[r] || [];
    if (!row.some(c => c && String(c.t ?? '').trim() !== '')) continue; // blank
    const get = k => cellAt(row, map[k]);
    const dateCell = get('date');
    const raw = {};
    for (const f of FIELDS) if (map[f.key] >= 0) raw[f.key] = String(get(f.key).t ?? '').trim();

    const out = {
      rowNum: r + 1, raw, issues: [], action: 'import',
      date: parseDateValue(dateCell.v ?? dateCell.t) || parseDateValue(dateCell.t),
      weOriginal: null, weComputed: null,
      project: raw.project || '',
      circuitName: raw.circuit || '',
      circuitNumber: cleanCode(raw.circuitNumber),
      dop: cleanCode(raw.dop),
      platform: raw.platform || options.defaultPlatform || '',
      hoursCH: null, trackerCH: null, trackerStatus: 'missing', status: '', notes: raw.notes ? [raw.notes] : [],
    };

    // Summary / total rows
    const rowText = row.map(c => norm(c?.t)).join(' ');
    if (!out.date && /\btotal\b/.test(rowText)) { out.action = 'skip'; out.issues.push({ level: 'info', msg: 'Looks like a total/summary row – skipped' }); rows.push(out); continue; }

    if (!out.date) {
      if (raw.date) out.issues.push({ level: 'error', msg: `Date "${raw.date}" not recognised` });
      else out.issues.push({ level: 'error', msg: 'Missing date' });
    }
    if (out.date) out.weComputed = weekEnding(out.date, endDow);
    if (map.we >= 0 && raw.we) {
      const weCell = get('we');
      out.weOriginal = parseDateValue(weCell.v ?? weCell.t) || parseDateValue(weCell.t) || parseWeekRange(raw.we, out.date);
      if (!out.weOriginal) out.issues.push({ level: 'warn', msg: `WE value "${raw.we}" is not a date (kept as note)` });
      else if (out.weComputed && out.weOriginal !== out.weComputed) out.issues.push({ level: 'warn', msg: `WE in file is ${out.weOriginal}; date falls in week ending ${out.weComputed}. Grouped by date.` });
    }
    if (!out.circuitName && !out.circuitNumber) out.issues.push({ level: 'error', msg: 'Missing circuit' });

    // Hours
    const h = numericCH(get('hours'));
    if (h.ch !== null) {
      out.hoursCH = h.ch;
      if (h.ch < 0 || h.ch > 2400) out.issues.push({ level: 'error', msg: `Hours ${raw.hours} out of range` });
    } else if (h.text) {
      const c = classifyText(h.text);
      if (c.kind === 'status') out.status = c.status;
      else if (c.kind === 'tracker') out.trackerStatus = c.status;
      out.notes.push(`Hours cell: "${h.text}"`);
      out.action = 'note-only';
      out.issues.push({ level: 'info', msg: `Hours cell has text "${h.text}" – recorded as ${c.kind === 'status' ? 'status ' + c.status : 'a note'}, not hours` });
    } else {
      out.action = 'note-only';
      out.issues.push({ level: 'warn', msg: 'No hours – circuit info/notes only, no time entry' });
    }

    // Tracker
    const t = numericCH(get('tracker'));
    if (t.ch !== null) {
      out.trackerCH = t.ch; out.trackerStatus = 'recorded';
      if (t.ch < 0) out.issues.push({ level: 'error', msg: 'Negative tracker hours' });
    } else if (t.text) {
      const c = classifyText(t.text);
      if (c.kind === 'tracker') out.trackerStatus = c.status;
      else if (c.kind === 'status') out.status = out.status || c.status;
      out.notes.push(`Tracker cell: "${t.text}"`);
      out.issues.push({ level: 'info', msg: `Tracker text "${t.text}" kept as ${c.kind === 'tracker' ? 'status: ' + c.status : c.kind === 'status' ? 'circuit status' : 'note'}` });
    }

    if (raw.status) {
      const c = classifyText(raw.status);
      if (c.kind === 'status') out.status = c.status;
      else if (CIRCUIT_STATUSES.includes(raw.status)) out.status = raw.status;
      else out.notes.push(`Status: ${raw.status}`);
    }

    rows.push(out);
  }
  return finalize(rows, state, { trackerMode });
}

/** Re-run matching and duplicate checks (call after the user edits preview rows). */
export function finalize(rows, state, { trackerMode = 'daily' } = {}) {
  const seen = new Map();
  for (const row of rows) {
    row.issues = row.issues.filter(i => !i.dynamic);
    if (row.action === 'skip' && row.skipReason !== 'duplicate') continue;
    if (row.skipReason === 'duplicate') { row.action = row.hoursCH === null ? 'note-only' : 'import'; row.skipReason = null; }
    const add = (level, msg) => row.issues.push({ level, msg, dynamic: true });
    if (row.date && !isISODate(row.date)) add('error', 'Invalid date');
    const existing = findCircuit(state.circuits, { number: row.circuitNumber, name: row.circuitName, dop: row.dop });
    row.circuitMatch = existing ? existing.id : null;
    if (existing && row.circuitNumber && row.circuitName && normName(existing.name) !== normName(row.circuitName)) {
      add('warn', `Circuit number ${row.circuitNumber} already belongs to "${existing.name}"`);
    }
    row.circuitKey = row.circuitNumber ? `n:${row.circuitNumber}` : `name:${normName(row.circuitName)}|${row.dop}`;
    if (row.action !== 'import' || row.hoursCH === null || !row.date) continue;
    const key = `${row.date}|${row.circuitKey}|${row.hoursCH}`;
    if (existing && state.entries.some(e => e.circuitId === existing.id && e.date === row.date && e.hoursCH === row.hoursCH)) {
      row.action = 'skip'; row.skipReason = 'duplicate';
      add('warn', 'Already in CircuitTrack (same date, circuit and hours) – skipped');
    } else if (seen.has(key)) {
      row.action = 'skip'; row.skipReason = 'duplicate';
      add('warn', `Duplicate of row ${seen.get(key)} in this file – skipped`);
    } else seen.set(key, row.rowNum);
  }
  if (trackerMode === 'cumulative') {
    for (const row of rows) if (row.trackerCH !== null) add2(row, 'info', 'Tracker value treated as circuit cumulative total (latest dated value used)');
  }
  return rows;
}

function add2(row, level, msg) { row.issues.push({ level, msg, dynamic: true }); }

export function rowHasErrors(row) {
  return row.issues.some(i => i.level === 'error');
}

/**
 * Build the change set to apply. Rows with errors are not imported.
 * Returns { newCircuits, circuitUpdates: Map(id -> patch), newEntries, skipped, errors }
 */
export function buildChanges(rows, state, { trackerMode = 'daily', batchId, defaultPlatform = '' } = {}) {
  const newCircuits = [];
  const byKey = new Map();
  const circuitUpdates = new Map();
  const newEntries = [];
  let skipped = 0; let errors = 0;
  const cumulative = new Map(); // circuitId -> {date, ch}

  const resolveCircuit = row => {
    if (row.circuitMatch) return state.circuits.find(c => c.id === row.circuitMatch);
    if (byKey.has(row.circuitKey)) return byKey.get(row.circuitKey);
    const c = makeCircuit({
      name: row.circuitName || `Circuit ${row.circuitNumber}`,
      number: row.circuitNumber, dop: row.dop, project: row.project,
      platform: row.platform || defaultPlatform, status: 'In Progress',
    });
    newCircuits.push(c); byKey.set(row.circuitKey, c);
    return c;
  };
  const patch = (c, p) => {
    if (newCircuits.includes(c)) Object.assign(c, p);
    else circuitUpdates.set(c.id, { ...(circuitUpdates.get(c.id) || {}), ...p });
  };

  for (const row of rows) {
    if (row.action === 'skip') { skipped++; continue; }
    if (rowHasErrors(row)) { errors++; continue; }
    const c = resolveCircuit(row);
    const current = { ...c, ...(circuitUpdates.get(c.id) || {}) };
    if (row.date) {
      if (!current.startDate || row.date < current.startDate) patch(c, { startDate: row.date });
    }
    if (row.status) {
      patch(c, { status: row.status });
      if (row.status === 'Completed' && row.date) patch(c, { completionDate: row.date });
    }
    if (!current.dop && row.dop) patch(c, { dop: row.dop });
    if (!current.project && row.project) patch(c, { project: row.project });

    if (trackerMode === 'cumulative' && row.trackerCH !== null) {
      const prev = cumulative.get(c.id);
      if (!prev || row.date >= prev.date) cumulative.set(c.id, { date: row.date, ch: row.trackerCH });
    }
    if (trackerMode === 'cumulative' && row.trackerCH === null && ['pending', 'unavailable'].includes(row.trackerStatus) && !cumulative.has(c.id)) {
      patch(c, { trackerCumStatus: row.trackerStatus });
    }

    if (row.action === 'note-only') {
      if (row.notes.length) {
        const prevNotes = current.notes ? current.notes + '\n' : '';
        patch(c, { notes: `${prevNotes}${row.date || ''} ${row.notes.join('; ')}`.trim() });
      }
      continue;
    }

    const daily = trackerMode === 'daily';
    newEntries.push(makeEntry({
      date: row.date,
      circuitId: c.id,
      hoursCH: row.hoursCH,
      trackerCH: daily ? row.trackerCH : null,
      trackerStatus: daily ? row.trackerStatus : (row.trackerCH !== null ? 'circuit' : row.trackerStatus),
      projectStatus: row.status,
      platform: row.platform || c.platform || defaultPlatform,
      notes: row.notes.join('; '),
      source: 'import',
      importBatch: batchId,
      importRaw: { ...row.raw, rowNum: row.rowNum },
      flags: row.issues.filter(i => i.level === 'warn').map(i => i.msg),
    }));
  }
  for (const [cid, v] of cumulative) {
    const c = newCircuits.find(x => x.id === cid) || state.circuits.find(x => x.id === cid);
    patch(c, { trackerCumCH: v.ch, trackerCumStatus: 'recorded', trackerCumAsOf: v.date || '' });
  }
  return { newCircuits, circuitUpdates, newEntries, skipped, errors };
}

/** FNV-1a fingerprint of a grid, used to warn about re-importing the same file. */
export function fingerprint(grid) {
  let h = 0x811c9dc5;
  for (const row of grid) {
    const s = (row || []).map(c => c?.t ?? '').join('\u0001') + '\u0002';
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  }
  return h.toString(16);
}

/** Minimal RFC-4180 CSV parser -> grid of {v,t} (all text). */
export function parseCSV(text) {
  const rows = []; let row = []; let field = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.map(r => r.map(t => ({ v: t === '' ? null : t, t })));
}
