import test from 'node:test';
import assert from 'node:assert/strict';
import { Store, memoryPersistence } from '../js/core/store.js';
import { Sync, mergeLocalIntoAccount, stateToRecords } from '../js/core/sync.js';
import { emptyState, makeCircuit, makeEntry } from '../js/core/model.js';

// In-memory stand-in for the Supabase `records` table, with a server clock.
function fakeServer() {
  const rows = new Map(); let clock = Date.UTC(2026, 11, 14);
  return {
    rows,
    backend: () => ({
      async push(list) { for (const r of list) rows.set(`${r.kind}:${r.id}`, { ...structuredClone(r), updated_at: new Date(++clock).toISOString() }); },
      async pull(since) { return [...rows.values()].filter(r => !since || r.updated_at > since).sort((a, b) => a.updated_at.localeCompare(b.updated_at)).map(r => structuredClone(r)); },
    }),
  };
}
const device = server => { const st = new Store(memoryPersistence()); return { st, sync: new Sync(st, server.backend(), null) }; };

test('two devices stay in sync: add, edit, delete', async () => {
  const server = fakeServer();
  const phone = device(server); const pc = device(server);
  const c = phone.st.saveCircuit({ name: 'Kenny', number: '0000309' }).circuit;
  const e = phone.st.saveEntry({ date: '2026-12-14', circuitId: c.id, hoursCH: 321 }).entry;
  await phone.sync.sync();
  assert.equal(phone.sync.status, 'synced');
  await pc.sync.sync();
  assert.equal(pc.st.state.entries.length, 1);
  assert.equal(pc.st.state.circuits[0].number, '0000309');
  // edit on pc, appears on phone
  pc.st.saveEntry({ id: e.id, hoursCH: 400 });
  await pc.sync.sync(); await phone.sync.sync();
  assert.equal(phone.st.get('entries', e.id).hoursCH, 400);
  // delete on phone, disappears on pc
  phone.st.deleteEntry(e.id);
  await phone.sync.sync(); await pc.sync.sync();
  assert.equal(pc.st.state.entries.length, 0);
  assert.equal(server.rows.get(`entry:${e.id}`).deleted, true);
  // settings sync
  pc.st.updateSettings({ startDate: '2026-11-03' });
  await pc.sync.sync(); await phone.sync.sync();
  assert.equal(phone.st.state.settings.startDate, '2026-11-03');
  assert.equal(phone.sync.pending(), 0);
});

test('local edit made during a sync is not overwritten', async () => {
  const server = fakeServer();
  const a = device(server); const b = device(server);
  const c = a.st.saveCircuit({ name: 'A', number: '1' }).circuit;
  await a.sync.sync(); await b.sync.sync();
  a.st.saveCircuit({ id: c.id, notes: 'from A' }); await a.sync.sync();
  b.st.saveCircuit({ id: c.id, notes: 'from B' });   // b edited too, not yet pushed
  await b.sync.sync();                                // b pushes its version (last write wins)
  assert.equal(b.st.get('circuits', c.id).notes, 'from B');
  await a.sync.sync();
  assert.equal(a.st.get('circuits', c.id).notes, 'from B');
});

test('merging pre-sign-in data avoids duplicates', () => {
  const acct = emptyState();
  const c1 = makeCircuit({ name: 'Kenny', number: '0000309' });
  acct.circuits.push(c1);
  acct.entries.push(makeEntry({ date: '2026-12-07', circuitId: c1.id, hoursCH: 321 }));
  const local = emptyState();
  const l1 = makeCircuit({ name: 'Kenny', number: '0000309' });   // same circuit, other id
  const l2 = makeCircuit({ name: 'Kenny Road', number: '0000305' });
  local.circuits.push(l1, l2);
  local.entries.push(makeEntry({ date: '2026-12-07', circuitId: l1.id, hoursCH: 321 }), makeEntry({ date: '2026-12-07', circuitId: l2.id, hoursCH: 100 }));
  local.settings.daysOff = [{ date: '2026-11-11', label: 'Veterans Day' }];
  const { state, added } = mergeLocalIntoAccount(acct, local);
  assert.equal(state.circuits.length, 2);
  assert.equal(state.entries.length, 2);
  assert.deepEqual(added, { circuits: 1, entries: 1, productivity: 0 });
  assert.equal(state.entries.find(e => e.hoursCH === 100).circuitId, l2.id);
  assert.equal(state.settings.daysOff.length, 1);
  assert.ok(stateToRecords(state).size >= 5);
});

test('a new device does not overwrite account settings with its defaults', async () => {
  const server = fakeServer();
  const a = device(server);
  a.st.updateSettings({ startDate: '2026-11-03', daysOff: [{ date: '2026-11-11', label: 'Veterans Day' }] });
  await a.sync.sync();
  const b = device(server);
  await b.sync.sync();
  assert.equal(b.st.state.settings.daysOff.length, 1);
  assert.equal(b.st.state.settings.startDate, '2026-11-03');
  await a.sync.sync();
  assert.equal(a.st.state.settings.daysOff.length, 1);
});

// Postgres jsonb returns object keys re-ordered (shorter keys first, then alphabetical).
const jsonbOrder = v => Array.isArray(v) ? v.map(jsonbOrder) : v && typeof v === 'object'
  ? Object.fromEntries(Object.keys(v).sort((a, b) => a.length - b.length || (a < b ? -1 : 1)).map(k => [k, jsonbOrder(v[k])])) : v;
test('repeated syncs settle even though the database reorders keys', async () => {
  const rows = new Map(); let clock = Date.UTC(2026, 11, 21); let pushes = 0;
  const backend = { async push(list) { pushes += list.length; for (const r of list) rows.set(r.kind + ':' + r.id, { ...r, data: jsonbOrder(structuredClone(r.data)), updated_at: new Date(++clock).toISOString() }); },
    async pull(since) { return [...rows.values()].filter(r => !since || r.updated_at > since).map(r => structuredClone(r)); } };
  const st = new Store(memoryPersistence()); const s = new Sync(st, backend, null);
  st.saveCircuit({ name: 'Kenny', number: '0000309' });
  let syncCommits = 0; st.subscribe(r => { if (r === 'sync') syncCommits++; });
  await s.sync(); const p1 = pushes; const c1 = syncCommits;
  for (let i = 0; i < 5; i++) await s.sync();
  
  assert.equal(pushes, p1, 'no re-uploads');
  assert.equal(syncCommits, c1, 'no repeated redraws');
});
