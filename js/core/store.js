// Application store: one state object, explicit actions, automatic saving,
// edit history, daily safety snapshots, backup export/import.
import { emptyState, DEFAULT_SETTINGS, SCHEMA_VERSION, makeCircuit, makeEntry, makeProductivity,
  validateEntry, validateCircuit, findDuplicateEntries, newId } from './model.js';
import { startTimer, pauseTimer, resumeTimer, stopTimer, msByDate, applyTimerDelta, findOverlaps, timerEntryHours } from './timer.js';
import { msToCH } from './hours.js';
import { todayISO } from './dates.js';

const HISTORY_LIMIT = 500;
const SNAPSHOT_KEEP = 7;

export class Store {
  constructor(persistence) {
    this.p = persistence;
    this.state = emptyState();
    this.listeners = new Set();
    this.saveTimer = null;
    this.status = 'idle'; // idle | saving | saved | error
    this.lastError = null;
  }

  async load() {
    const saved = await this.p.get('state');
    if (saved) this.state = migrate(saved);
    await this.snapshotIfNeeded();
    this.emit('load');
    return this.state;
  }

  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(reason) { for (const fn of this.listeners) fn(reason, this.state); }

  // ---- persistence -------------------------------------------------------
  scheduleSave() {
    this.status = 'saving';
    this.emit('status');
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), 250);
  }

  async flush() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    try {
      await this.p.set('state', this.state);
      this.status = 'saved'; this.lastError = null;
    } catch (err) {
      this.status = 'error'; this.lastError = err;
    }
    this.emit('status');
  }

  async snapshotIfNeeded() {
    if (!this.state.entries.length && !this.state.circuits.length) return;
    const key = `snap-${todayISO()}`;
    const keys = (await this.p.keys()).filter(k => k.startsWith('snap-')).sort();
    if (!keys.includes(key)) {
      await this.p.set(key, this.state);
      keys.push(key);
    }
    while (keys.length > SNAPSHOT_KEEP) await this.p.del(keys.shift());
  }

  async listSnapshots() {
    return (await this.p.keys()).filter(k => k.startsWith('snap-')).sort().reverse();
  }

  async restoreSnapshot(key) {
    const snap = await this.p.get(key);
    if (!snap) throw new Error('Snapshot not found');
    this.commit(`Restored snapshot ${key.slice(5)}`, () => migrate(snap), { replace: true });
  }

  // ---- core mutation -----------------------------------------------------
  /**
   * Apply a change. `fn` receives the current state and returns the next state
   * (immutably). History records { label, kind, id, before, after }.
   */
  commit(label, fn, opts = {}) {
    const prev = this.state;
    const next = fn(prev);
    if (!next || next === prev) return;
    if (!opts.replace) {
      const rec = { id: newId('h'), ts: new Date().toISOString(), label, changes: opts.changes || [] };
      next.history = [rec, ...(prev.history || [])].slice(0, HISTORY_LIMIT);
    } else {
      next.history = [{ id: newId('h'), ts: new Date().toISOString(), label, changes: [] }, ...(next.history || [])].slice(0, HISTORY_LIMIT);
    }
    this.state = next;
    this.scheduleSave();
    this.emit(opts.reason || 'change');
  }

  get(collection, id) { return this.state[collection].find(x => x.id === id) || null; }

  // ---- circuits ----------------------------------------------------------
  saveCircuit(fields) {
    const existing = fields.id ? this.get('circuits', fields.id) : null;
    const c = existing ? { ...existing, ...fields, updatedAt: new Date().toISOString() } : makeCircuit(fields);
    c.number = String(c.number ?? '').trim();
    c.dop = String(c.dop ?? '').trim();
    const errors = validateCircuit(c, this.state.circuits);
    if (errors.length) return { ok: false, errors };
    this.commit(existing ? `Edited circuit ${c.name}` : `Added circuit ${c.name}`, s => ({
      ...s, circuits: existing ? s.circuits.map(x => x.id === c.id ? c : x) : [...s.circuits, c],
    }), { changes: [{ kind: 'circuit', id: c.id, before: existing, after: c }] });
    return { ok: true, circuit: c };
  }

  deleteCircuit(id) {
    const c = this.get('circuits', id);
    const used = this.state.entries.some(e => e.circuitId === id) || this.state.productivity.some(p => p.circuitId === id);
    if (used) return { ok: false, errors: ['This circuit has time or productivity records. Archive it instead, or delete those records first.'] };
    this.commit(`Deleted circuit ${c.name}`, s => ({ ...s, circuits: s.circuits.filter(x => x.id !== id) }),
      { changes: [{ kind: 'circuit', id, before: c, after: null }] });
    return { ok: true };
  }

  // ---- entries -----------------------------------------------------------
  /** Validate without saving. Returns { errors, duplicates } */
  checkEntry(fields) {
    const e = { ...fields };
    const errors = validateEntry(e, this.state.circuits);
    const duplicates = errors.length ? [] : findDuplicateEntries(this.state.entries, e);
    return { errors, duplicates };
  }

  saveEntry(fields, { allowDuplicate = false } = {}) {
    const existing = fields.id ? this.get('entries', fields.id) : null;
    let e = existing ? { ...existing, ...fields, updatedAt: new Date().toISOString() } : makeEntry(fields);
    if (e.trackerCH !== null && e.trackerCH !== undefined && !Number.isNaN(e.trackerCH)) e.trackerStatus = 'recorded';
    else if (e.trackerStatus === 'recorded') e.trackerStatus = 'missing';
    if (existing && existing.source === 'timer' && fields.hoursCH !== undefined && fields.hoursCH !== existing.hoursCH) {
      // Keep timer time intact; record the manual difference as an adjustment.
      e.adjustCH = fields.hoursCH - msToCH(existing.timerMs || 0);
      e.hoursCH = timerEntryHours(e);
    }
    const { errors, duplicates } = this.checkEntry(e);
    if (errors.length) return { ok: false, errors };
    if (duplicates.length && !allowDuplicate) return { ok: false, duplicates };
    this.commit(existing ? 'Edited time entry' : 'Added time entry', s => ({
      ...s, entries: existing ? s.entries.map(x => x.id === e.id ? e : x) : [...s.entries, e],
    }), { changes: [{ kind: 'entry', id: e.id, before: existing, after: e }] });
    return { ok: true, entry: e };
  }

  addEntries(list, label) {
    if (!list.length) return;
    this.commit(label, s => ({ ...s, entries: [...s.entries, ...list] }),
      { changes: list.map(e => ({ kind: 'entry', id: e.id, before: null, after: e })) });
  }

  deleteEntry(id) {
    const e = this.get('entries', id);
    if (!e) return null;
    this.commit('Deleted time entry', s => ({
      ...s,
      entries: s.entries.filter(x => x.id !== id),
      timerSessions: s.timerSessions.map(t => t.entryIds?.includes(id) ? { ...t, entryIds: t.entryIds.filter(x => x !== id) } : t),
    }), { changes: [{ kind: 'entry', id, before: e, after: null }] });
    return e;
  }

  restoreEntry(e) {
    if (this.get('entries', e.id)) return;
    this.commit('Restored time entry', s => ({ ...s, entries: [...s.entries, e] }),
      { changes: [{ kind: 'entry', id: e.id, before: null, after: e }] });
  }

  // ---- productivity ------------------------------------------------------
  saveProductivity(fields) {
    const existing = fields.id ? this.get('productivity', fields.id) : null;
    const p = existing ? { ...existing, ...fields, updatedAt: new Date().toISOString() } : makeProductivity(fields);
    const errors = [];
    if (!p.date) errors.push('Enter a date.');
    if (!Number.isInteger(p.images) || p.images < 0) errors.push('Images reviewed must be a whole number.');
    if (p.reviewCH === null || Number.isNaN(p.reviewCH) || p.reviewCH <= 0) errors.push('Enter review time greater than zero.');
    if (errors.length) return { ok: false, errors };
    this.commit(existing ? 'Edited productivity record' : 'Added productivity record', s => ({
      ...s, productivity: existing ? s.productivity.map(x => x.id === p.id ? p : x) : [...s.productivity, p],
    }), { changes: [{ kind: 'productivity', id: p.id, before: existing, after: p }] });
    return { ok: true, record: p };
  }

  deleteProductivity(id) {
    const p = this.get('productivity', id);
    this.commit('Deleted productivity record', s => ({ ...s, productivity: s.productivity.filter(x => x.id !== id) }),
      { changes: [{ kind: 'productivity', id, before: p, after: null }] });
  }

  // ---- timer -------------------------------------------------------------
  timerStart(circuitId, now = Date.now()) {
    const { timer, finished } = startTimer(this.state.timer, circuitId, now);
    let result = null;
    this.commit(finished ? 'Switched timer circuit' : 'Started timer', s => {
      let next = { ...s, timer };
      if (finished) { const r = this._logSession(next, finished); next = r.state; result = r; }
      return next;
    }, { reason: 'timer' });
    return result;
  }
  timerPause(now = Date.now()) { this.commit('Paused timer', s => ({ ...s, timer: pauseTimer(s.timer, now) }), { reason: 'timer' }); }
  timerResume(now = Date.now()) { this.commit('Resumed timer', s => ({ ...s, timer: resumeTimer(s.timer, now) }), { reason: 'timer' }); }
  timerStop(now = Date.now()) {
    const session = stopTimer(this.state.timer, now);
    let result = null;
    this.commit('Stopped timer', s => {
      let next = { ...s, timer: null };
      if (session) { const r = this._logSession(next, session); next = r.state; result = r; }
      return next;
    }, { reason: 'timer' });
    return result;
  }
  timerDiscard() { this.commit('Discarded running timer', s => ({ ...s, timer: null }), { reason: 'timer' }); }

  _logSession(state, session) {
    const circuit = state.circuits.find(c => c.id === session.circuitId);
    const delta = msByDate(session.segments);
    const r = applyTimerDelta(state.entries, session.circuitId, delta, circuit);
    const sess = { ...session, entryIds: [...new Set(r.touchedIds)] };
    return { state: { ...state, entries: r.entries, timerSessions: [...state.timerSessions, sess] }, session: sess, manualConflicts: r.manualConflicts };
  }

  /** Edit a saved session's segments; re-applies the time difference to entries. */
  updateSession(id, segments) {
    const sess = this.get('timerSessions', id);
    if (!sess) return { ok: false, errors: ['Session not found'] };
    if (segments.some(s => !(s.end > s.start))) return { ok: false, errors: ['Each segment must end after it starts.'] };
    const overlaps = findOverlaps(this.state.timerSessions, segments, id);
    if (overlaps.length) return { ok: false, errors: ['These times overlap another timer session. Overlapping time would be counted twice.'] };
    const oldBy = msByDate(sess.segments); const newBy = msByDate(segments);
    const delta = {};
    for (const d of new Set([...Object.keys(oldBy), ...Object.keys(newBy)])) delta[d] = (newBy[d] || 0) - (oldBy[d] || 0);
    this.commit('Edited timer session', s => {
      const circuit = s.circuits.find(c => c.id === sess.circuitId);
      const r = applyTimerDelta(s.entries, sess.circuitId, delta, circuit);
      const entries = pruneEmptyTimerEntries(r.entries);
      return { ...s, entries, timerSessions: s.timerSessions.map(t => t.id === id ? { ...t, segments, totalMs: segments.reduce((a, x) => a + x.end - x.start, 0), entryIds: [...new Set([...(t.entryIds || []), ...r.touchedIds])] } : t) };
    });
    return { ok: true };
  }

  deleteSession(id) {
    const sess = this.get('timerSessions', id);
    if (!sess) return;
    const delta = Object.fromEntries(Object.entries(msByDate(sess.segments)).map(([d, ms]) => [d, -ms]));
    this.commit('Deleted timer session', s => {
      const r = applyTimerDelta(s.entries, sess.circuitId, delta, null);
      return { ...s, entries: pruneEmptyTimerEntries(r.entries), timerSessions: s.timerSessions.filter(t => t.id !== id) };
    });
  }

  // ---- import ------------------------------------------------------------
  applyImport(changes, batch) {
    const { newCircuits, circuitUpdates, newEntries } = changes;
    this.commit(`Imported ${newEntries.length} entries from ${batch.fileName}`, s => ({
      ...s,
      circuits: [...s.circuits.map(c => circuitUpdates.has(c.id) ? { ...c, ...circuitUpdates.get(c.id), updatedAt: new Date().toISOString() } : c), ...newCircuits],
      entries: [...s.entries, ...newEntries],
      importBatches: [...s.importBatches, { ...batch, entries: newEntries.length, circuits: newCircuits.length }],
    }), { changes: [{ kind: 'import', id: batch.id, before: null, after: { entries: newEntries.length, circuits: newCircuits.length } }] });
  }

  undoImport(batchId) {
    const b = this.state.importBatches.find(x => x.id === batchId);
    this.commit(`Removed import ${b?.fileName || batchId}`, s => ({
      ...s,
      entries: s.entries.filter(e => e.importBatch !== batchId),
      importBatches: s.importBatches.map(x => x.id === batchId ? { ...x, removed: true } : x),
    }));
  }

  // ---- settings / data ---------------------------------------------------
  updateSettings(patch) {
    this.commit('Changed settings', s => ({ ...s, settings: { ...s.settings, ...patch } }), { reason: 'settings' });
  }

  exportBackup() {
    return { app: 'CircuitTrack', schema: SCHEMA_VERSION, exportedAt: new Date().toISOString(), data: this.state };
  }

  /** Replace all data with a backup (after the caller confirmed). */
  importBackup(obj) {
    const data = obj && obj.app === 'CircuitTrack' ? obj.data : null;
    if (!data || !Array.isArray(data.entries) || !Array.isArray(data.circuits)) throw new Error('This file is not a CircuitTrack backup.');
    this.commit('Restored from backup file', () => migrate(data), { replace: true });
  }

  removeSampleData() {
    this.commit('Removed sample data', s => {
      const sampleCircuits = new Set(s.circuits.filter(c => c.sample).map(c => c.id));
      return {
        ...s,
        circuits: s.circuits.filter(c => !c.sample),
        entries: s.entries.filter(e => !e.sample && !sampleCircuits.has(e.circuitId)),
        productivity: s.productivity.filter(p => !p.sample && !sampleCircuits.has(p.circuitId)),
        timerSessions: s.timerSessions.filter(t => !sampleCircuits.has(t.circuitId)),
        timer: s.timer && sampleCircuits.has(s.timer.circuitId) ? null : s.timer,
      };
    });
  }

  clearAll() {
    this.commit('Erased all data', () => ({ ...emptyState(), settings: this.state.settings }), { replace: true });
  }
}

function pruneEmptyTimerEntries(entries) {
  return entries.filter(e => !(e.source === 'timer' && !e.timerMs && !e.adjustCH));
}

export function migrate(data) {
  const base = emptyState();
  const s = { ...base, ...data };
  s.settings = { ...DEFAULT_SETTINGS, ...(data.settings || {}) };
  for (const k of ['circuits', 'entries', 'timerSessions', 'productivity', 'importBatches', 'history']) if (!Array.isArray(s[k])) s[k] = [];
  // Circuit numbers / DOP are always text.
  s.circuits = s.circuits.map(c => ({ ...c, number: c.number == null ? '' : String(c.number), dop: c.dop == null ? '' : String(c.dop) }));
  s.schema = SCHEMA_VERSION;
  return s;
}

// ---- persistence adapters --------------------------------------------------

export function memoryPersistence() {
  const m = new Map();
  return {
    kind: 'memory',
    async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; },
    async set(k, v) { m.set(k, structuredClone(v)); },
    async del(k) { m.delete(k); },
    async keys() { return [...m.keys()]; },
  };
}

/** IndexedDB persistence (browser). Falls back to localStorage if IDB fails. */
export async function browserPersistence(dbName = 'circuittrack') {
  try {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open(dbName, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('IndexedDB blocked'));
    });
    const tx = (mode, fn) => new Promise((resolve, reject) => {
      const t = db.transaction('kv', mode);
      const st = t.objectStore('kv');
      const req = fn(st);
      t.oncomplete = () => resolve(req?.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('Transaction aborted'));
    });
    return {
      kind: 'indexeddb',
      get: k => tx('readonly', st => st.get(k)).then(v => v ?? null),
      set: (k, v) => tx('readwrite', st => st.put(v, k)),
      del: k => tx('readwrite', st => st.delete(k)),
      keys: () => tx('readonly', st => st.getAllKeys()).then(ks => ks.map(String)),
    };
  } catch (err) {
    const prefix = `${dbName}:`;
    return {
      kind: 'localstorage',
      async get(k) { const v = localStorage.getItem(prefix + k); return v ? JSON.parse(v) : null; },
      async set(k, v) { localStorage.setItem(prefix + k, JSON.stringify(v)); },
      async del(k) { localStorage.removeItem(prefix + k); },
      async keys() { return Object.keys(localStorage).filter(k => k.startsWith(prefix)).map(k => k.slice(prefix.length)); },
    };
  }
}
