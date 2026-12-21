// Cloud sync. Every record (circuit, entry, productivity record, timer
// session, import batch, settings, running timer) is one row in the
// `records` table, keyed by (kind, id). Sync is:
//   1. push rows that changed locally since the last sync (diff against the
//      last synced copy, so no action needs special hooks),
//   2. pull rows changed on the server since the last pull and apply them,
//      unless the same record was edited locally in the meantime.
// Last write wins per record. The backend is injected so this is testable.
import { DEFAULT_SETTINGS } from './model.js';

const COLLECTIONS = [
  ['circuits', 'circuit'],
  ['entries', 'entry'],
  ['productivity', 'productivity'],
  ['timerSessions', 'timer_session'],
  ['importBatches', 'import_batch'],
];
const PULL_OVERLAP_MS = 10000; // re-read a little before the cursor; applying twice is harmless

export const recKey = (kind, id) => `${kind}:${id}`;

/**
 * JSON with object keys sorted at every level. The database (jsonb) returns keys
 * in its own order, so records are always compared in this canonical form –
 * otherwise an unchanged record looks "changed" after every round trip.
 */
export function stable(v) {
  return JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x))
    ? Object.fromEntries(Object.keys(x).sort().map(k => [k, x[k]])) : x);
}

/** Flatten app state into Map(key -> JSON string of data). */
export function stateToRecords(state) {
  const m = new Map();
  for (const [coll, kind] of COLLECTIONS) for (const r of state[coll] || []) m.set(recKey(kind, r.id), stable(r));
  m.set(recKey('settings', 'settings'), stable(state.settings || {}));
  if (state.timer) m.set(recKey('timer', 'timer'), stable(state.timer));
  return m;
}

/** Apply server rows to state (immutably). Rows: { kind, id, data, deleted } */
export function applyRows(state, rows) {
  if (!rows.length) return state;
  const next = { ...state };
  const touched = new Set();
  for (const row of rows) {
    if (row.kind === 'settings') { if (!row.deleted && row.data) next.settings = { ...DEFAULT_SETTINGS, ...row.data }; continue; }
    if (row.kind === 'timer') { next.timer = row.deleted ? null : row.data; continue; }
    const coll = COLLECTIONS.find(([, k]) => k === row.kind)?.[0];
    if (!coll) continue;
    if (!touched.has(coll)) { next[coll] = [...(next[coll] || [])]; touched.add(coll); }
    const idx = next[coll].findIndex(x => x.id === row.id);
    if (row.deleted) { if (idx >= 0) next[coll].splice(idx, 1); }
    else if (idx >= 0) next[coll][idx] = row.data;
    else next[coll].push(row.data);
  }
  return next;
}

export class Sync {
  /**
   * backend: { push(rows) -> Promise, pull(sinceISO|null) -> Promise<rows with updated_at> }
   * meta: { synced: {key: json}, cursor: iso|null } (persisted by the caller via saveMeta)
   */
  constructor(store, backend, meta, saveMeta) {
    this.store = store;
    this.backend = backend;
    // Older versions stored non-canonical JSON; normalise it so nothing is re-sent needlessly.
    this.synced = new Map(Object.entries(meta?.synced || {}).map(([k, v]) => { try { return [k, stable(JSON.parse(v))]; } catch { return [k, v]; } }));
    this.cursor = meta?.cursor || null;
    this.saveMeta = saveMeta || (async () => {});
    this.running = null;
    this.again = false;
    this.status = 'idle'; // idle | syncing | synced | offline | error
    this.lastError = null;
    this.lastSyncedAt = null;
    this.listeners = new Set();
  }

  onStatus(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  setStatus(s, err = null) { this.status = s; this.lastError = err; for (const fn of this.listeners) fn(s, err); }

  /** Local changes not yet on the server. */
  pending() {
    const cur = stateToRecords(this.store.state);
    let n = 0;
    for (const [k, v] of cur) if (this.synced.get(k) !== v) n++;
    for (const k of this.synced.keys()) if (!cur.has(k)) n++;
    return n;
  }

  /** Run a sync; concurrent calls are coalesced. */
  sync() {
    if (this.running) { this.again = true; return this.running; }
    this.running = (async () => {
      try {
        do { this.again = false; await this.once(); } while (this.again);
        this.lastSyncedAt = new Date();
        this.setStatus('synced');
      } catch (err) {
        const offline = (typeof navigator !== 'undefined' && navigator.onLine === false) || /fetch|network|Failed to fetch|Load failed/i.test(String(err?.message || err));
        this.setStatus(offline ? 'offline' : 'error', err);
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  async once() {
    this.setStatus('syncing');
    if (!this.cursor && this.synced.size === 0) await this.firstPull();
    // 1. push local changes
    const cur = stateToRecords(this.store.state);
    const rows = [];
    for (const [k, v] of cur) if (this.synced.get(k) !== v) rows.push(toRow(k, v, false));
    for (const k of this.synced.keys()) if (!cur.has(k)) rows.push(toRow(k, null, true));
    for (let i = 0; i < rows.length; i += 500) await this.backend.push(rows.slice(i, i + 500));
    for (const r of rows) {
      const k = recKey(r.kind, r.id);
      if (r.deleted) this.synced.delete(k); else this.synced.set(k, cur.get(k));
    }

    // 2. pull remote changes
    const since = this.cursor ? new Date(new Date(this.cursor).getTime() - PULL_OVERLAP_MS).toISOString() : null;
    const remote = await this.backend.pull(since);
    const now = stateToRecords(this.store.state);
    const apply = [];
    let maxTs = this.cursor;
    for (const r of remote) {
      if (!maxTs || r.updated_at > maxTs) maxTs = r.updated_at;
      const k = recKey(r.kind, r.id);
      // Edited here since our last sync? Keep the local version; it is pushed next round.
      if (now.get(k) !== this.synced.get(k)) { this.again = true; continue; }
      const json = r.deleted ? undefined : stable(r.data);
      if (json === now.get(k)) { if (json === undefined) this.synced.delete(k); else this.synced.set(k, json); continue; }
      apply.push(r);
      if (r.deleted) this.synced.delete(k); else this.synced.set(k, json);
    }
    if (apply.length) this.store.commit(`Synced ${apply.length} change${apply.length === 1 ? '' : 's'} from your other devices`, s => applyRows(s, apply), { reason: 'sync' });
    this.cursor = maxTs;
    await this.saveMeta({ synced: Object.fromEntries(this.synced), cursor: this.cursor });
  }
}

/**
 * First sync on a device: the account's data wins. Download everything first so
 * this device's defaults (e.g. empty settings) never overwrite the account.
 * Records that exist only on this device are uploaded afterwards as usual.
 */
Sync.prototype.firstPull = async function firstPull() {
  const remote = await this.backend.pull(null);
  if (!remote.length) return;
  const live = remote.filter(r => !r.deleted);
  this.store.commit('Downloaded your account data', s => applyRows(s, live), { reason: 'sync' });
  let maxTs = null;
  for (const r of remote) {
    if (!maxTs || r.updated_at > maxTs) maxTs = r.updated_at;
    if (!r.deleted) this.synced.set(recKey(r.kind, r.id), stable(r.data));
  }
  this.cursor = maxTs;
  await this.saveMeta({ synced: Object.fromEntries(this.synced), cursor: this.cursor });
};

function toRow(key, json, deleted) {
  const i = key.indexOf(':');
  return { kind: key.slice(0, i), id: key.slice(i + 1), data: deleted ? null : JSON.parse(json), deleted };
}

/**
 * Merge records that were saved on this device before signing in into the
 * account's data. Circuits with the same circuit number are treated as the same
 * circuit, and time entries already in the account (same date, circuit, hours)
 * are skipped, so importing the same spreadsheet on two devices does not
 * create duplicates. Returns { state, added: {circuits, entries, productivity} }.
 */
export function mergeLocalIntoAccount(account, local) {
  const next = { ...account, circuits: [...account.circuits], entries: [...account.entries], productivity: [...account.productivity], timerSessions: [...account.timerSessions], importBatches: [...account.importBatches] };
  const idMap = new Map();
  const added = { circuits: 0, entries: 0, productivity: 0 };
  for (const c of local.circuits) {
    const same = next.circuits.find(x => x.id === c.id) ||
      (c.number ? next.circuits.find(x => x.number === c.number) : next.circuits.find(x => !x.number && x.name.trim().toLowerCase() === c.name.trim().toLowerCase() && (x.dop || '') === (c.dop || '')));
    if (same) idMap.set(c.id, same.id);
    else { next.circuits.push(c); idMap.set(c.id, c.id); added.circuits++; }
  }
  const map = id => idMap.get(id) || id;
  const entryKey = e => `${e.date}|${e.circuitId}|${e.hoursCH}`;
  const have = new Set(next.entries.map(entryKey));
  const haveIds = new Set(next.entries.map(e => e.id));
  for (const e of local.entries) {
    const m = { ...e, circuitId: map(e.circuitId) };
    if (haveIds.has(m.id) || have.has(entryKey(m))) continue;
    next.entries.push(m); have.add(entryKey(m)); haveIds.add(m.id); added.entries++;
  }
  const pKey = p => `${p.date}|${p.circuitId}|${p.images}|${p.reviewCH}`;
  const haveP = new Set(next.productivity.map(pKey));
  for (const p of local.productivity) {
    const m = { ...p, circuitId: map(p.circuitId) };
    if (next.productivity.some(x => x.id === m.id) || haveP.has(pKey(m))) continue;
    next.productivity.push(m); added.productivity++;
  }
  for (const t of local.timerSessions) if (!next.timerSessions.some(x => x.id === t.id)) next.timerSessions.push({ ...t, circuitId: map(t.circuitId) });
  for (const b of local.importBatches) if (!next.importBatches.some(x => x.id === b.id)) next.importBatches.push(b);
  // Days off / start date from this device are added if the account has none.
  const s = { ...next.settings };
  if (!s.startDate && local.settings?.startDate) s.startDate = local.settings.startDate;
  const offs = new Map((s.daysOff || []).map(x => [x.date, x]));
  for (const x of local.settings?.daysOff || []) if (!offs.has(x.date)) offs.set(x.date, x);
  s.daysOff = [...offs.values()].sort((a, b) => a.date.localeCompare(b.date));
  next.settings = s;
  return { state: next, added };
}

/** Prefix every key, so each signed-in user has a separate copy on this device. */
export function namespaced(persistence, prefix) {
  return {
    kind: persistence.kind,
    get: k => persistence.get(prefix + k),
    set: (k, v) => persistence.set(prefix + k, v),
    del: k => persistence.del(prefix + k),
    keys: async () => (await persistence.keys()).filter(k => k.startsWith(prefix)).map(k => k.slice(prefix.length)),
  };
}

/** Supabase backend for Sync. */
export function supabaseBackend(client, userId) {
  return {
    async push(rows) {
      const { error } = await client.from('records').upsert(rows.map(r => ({ ...r, user_id: userId })), { onConflict: 'user_id,kind,id' });
      if (error) throw new Error(error.message);
    },
    async pull(since) {
      const out = [];
      const page = 1000;
      for (let from = 0; ; from += page) {
        let q = client.from('records').select('kind,id,data,deleted,updated_at').order('updated_at', { ascending: true }).range(from, from + page - 1);
        if (since) q = q.gt('updated_at', since);
        const { data, error } = await q;
        if (error) throw new Error(error.message);
        out.push(...data);
        if (data.length < page) break;
      }
      return out;
    },
  };
}
