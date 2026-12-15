import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';

import { toCH, fmtH, sumCH, msToCH } from '../js/core/hours.js';
import { weekEnding, weekDays, parseDateValue, addDays, monthGrid } from '../js/core/dates.js';
import { weekSummary, circuitTracker, imagesPerHour, dayTotalCH } from '../js/core/calc.js';
import { findCircuit, makeCircuit, DEFAULT_SETTINGS } from '../js/core/model.js';
import { detectHeaderRow, autoMap, interpretRows, buildChanges, classifyText, parseCSV } from '../js/core/importer.js';
import { readWorkbook, buildWorkbook, buildCSV } from '../js/core/excel.js';
import { Store, memoryPersistence } from '../js/core/store.js';
import { msByDate } from '../js/core/timer.js';

const S = DEFAULT_SETTINGS;

test('decimal-safe hours', () => {
  assert.equal(toCH('1.59'), 159);
  assert.equal(toCH(3.21), 321);
  assert.equal(toCH('3.2'), 320);
  assert.equal(toCH('.5'), 50);
  assert.equal(toCH('1:30'), 150);
  assert.equal(toCH(1.005), 101);
  assert.equal(toCH(''), null);
  assert.ok(Number.isNaN(toCH('Started')));
  assert.equal(sumCH([159, 321, 320]), 800);
  assert.equal(fmtH(800), '8.00');
  assert.equal(fmtH(null), '—');
  assert.equal(fmtH(-25), '-0.25');
  // 0.1 + 0.2 style drift cannot happen
  assert.equal(sumCH(Array(10).fill(toCH(0.1))), 100);
  assert.equal(msToCH(3600000), 100);
});

test('Saturday–Friday workweeks', () => {
  assert.equal(weekEnding('2026-12-05'), '2026-12-11'); // Saturday
  assert.equal(weekEnding('2026-12-07'), '2026-12-11'); // Monday
  assert.equal(weekEnding('2026-12-11'), '2026-12-11'); // Friday
  assert.equal(weekEnding('2026-12-12'), '2026-12-18'); // next Saturday
  assert.deepEqual(weekDays('2026-12-11')[0], '2026-12-05');
  assert.equal(addDays('2026-11-28', 7), '2026-12-05');
  assert.equal(monthGrid(2026, 12).length, 5);
});

test('date parsing', () => {
  assert.equal(parseDateValue('12/7/2026'), '2026-12-07');
  assert.equal(parseDateValue('2026-12-07'), '2026-12-07');
  assert.equal(parseDateValue('Dec 7, 2026'), '2026-12-07');
  assert.equal(parseDateValue('December 7 2026'), '2026-12-07');
  assert.equal(parseDateValue('7-Dec-26'), '2026-12-07');
  assert.equal(parseDateValue(46363), '2026-12-07'); // Excel serial
  assert.equal(parseDateValue(new Date(Date.UTC(2026, 11, 7))), '2026-12-07');
  assert.equal(parseDateValue('2/30/2026'), null);
  assert.equal(parseDateValue('Started'), null);
});

function setup() {
  const rock = makeCircuit({ name: 'Rockbridge', number: '1000001' });
  const kenny = makeCircuit({ name: 'Kenny', number: '0000309' });
  const kennyRoad = makeCircuit({ name: 'Kenny Road', number: '0000305' });
  const glen = makeCircuit({ name: 'Glenmoor', number: '2000002' });
  return { rock, kenny, kennyRoad, glen, circuits: [rock, kenny, kennyRoad, glen] };
}

test('multiple circuits on one day total exactly 8.00', () => {
  const { rock, kenny, glen } = setup();
  const entries = [
    { date: '2026-12-07', circuitId: rock.id, hoursCH: 159, trackerCH: null },
    { date: '2026-12-07', circuitId: kenny.id, hoursCH: 321, trackerCH: null },
    { date: '2026-12-07', circuitId: glen.id, hoursCH: 320, trackerCH: null },
  ];
  assert.equal(dayTotalCH(entries, '2026-12-07'), 800);
  const w = weekSummary(entries, '2026-12-11', S);
  assert.equal(w.totalCH, 800);
  assert.equal(w.remainingCH, 3200);
  assert.deepEqual(w.missingDays, ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11']);
  assert.equal(w.days.find(d => d.date === '2026-12-07').status, 'exact');
  assert.equal(w.circuitIds.length, 3);
});

test('leading zeros: Kenny and Kenny Road never combine', () => {
  const { kenny, kennyRoad, circuits } = setup();
  assert.equal(findCircuit(circuits, { number: '0000309' }), kenny);
  assert.equal(findCircuit(circuits, { number: '0000305' }), kennyRoad);
  assert.equal(findCircuit(circuits, { number: '309' }), null);
  assert.equal(findCircuit(circuits, { name: 'Kenny' }), kenny);
  assert.equal(findCircuit(circuits, { name: 'kenny road' }), kennyRoad);
  const eln = makeCircuit({ name: 'East Logan North', number: '7432903' });
  const el = makeCircuit({ name: 'East Logan', number: '7432902' });
  assert.equal(findCircuit([eln, el], { name: 'East Logan' }), el);
});

test('missing tracker hours are not zero; cumulative not repeated', () => {
  const c = makeCircuit({ name: 'A', number: '1' });
  const entries = [
    { circuitId: c.id, date: '2026-12-01', hoursCH: 400, trackerCH: 350, trackerStatus: 'recorded' },
    { circuitId: c.id, date: '2026-12-02', hoursCH: 400, trackerCH: null, trackerStatus: 'pending' },
  ];
  const t = circuitTracker(c, entries);
  assert.equal(t.kind, 'daily-partial');
  assert.equal(t.trackerCH, 350);
  assert.equal(t.compareActualCH, 400); // only the day with a tracker value
  assert.equal(t.diffCH, -50);
  assert.equal(t.actualCH, 800);

  const none = circuitTracker(c, entries.map(e => ({ ...e, trackerCH: null, trackerStatus: 'missing' })));
  assert.equal(none.trackerCH, null);
  assert.equal(none.diffCH, null);

  const cum = circuitTracker({ ...c, trackerCumCH: 700 }, entries);
  assert.equal(cum.kind, 'cumulative');
  assert.equal(cum.trackerCH, 700); // not 700 per day
  assert.equal(cum.diffCH, -100);

  const w = weekSummary(entries, '2026-12-04', S);
  assert.equal(w.tracker.ch, 350);
  assert.equal(w.tracker.pending, 1);
});

test('productivity', () => {
  assert.equal(imagesPerHour(300, 150), 200);
  assert.equal(imagesPerHour(300, 0), null);
});

test('text classification', () => {
  assert.equal(classifyText('No tracker hours').status, 'unavailable');
  assert.equal(classifyText('Started').status, 'In Progress');
  assert.equal(classifyText('pending').status, 'pending');
  assert.equal(classifyText('called supervisor').kind, 'note');
});

function g(rows) { return rows.map(r => r.map(v => ({ v, t: v === null ? '' : (v instanceof Date ? v.toISOString().slice(0, 10) : String(v)) }))); }

test('import: mapping, text values, duplicates, WE mismatch', () => {
  const store = new Store(memoryPersistence());
  const grid = g([
    ['My timesheet', null, null, null, null, null, null],
    ['Date', 'WE', 'Project', 'Circuit', 'DOP', 'Hours', 'Tracker Hours'],
    ['12/7/2026', '12/11/2026', 'AEP', 'Rockbridge', '0012', 1.59, 1.2],
    ['12/7/2026', '12/11/2026', 'AEP', 'Kenny', '0034', 3.21, 'No tracker hours'],
    ['12/7/2026', '12/11/2026', 'AEP', 'Glenmoor', '0056', 3.2, null],
    ['12/7/2026', '12/11/2026', 'AEP', 'Glenmoor', '0056', 3.2, null], // dup in file
    ['12/8/2026', '12/4/2026', 'AEP', 'Kenny Road', '0078', 'Started', null],
    [null, null, null, 'Total', null, 8, null],
    ['13/45/2026', null, 'AEP', 'Glenmoor', '0056', 2, null],
  ]);
  const hr = detectHeaderRow(grid);
  assert.equal(hr, 1);
  const map = autoMap(grid[hr]);
  assert.equal(map.tracker, 6);
  const rows = interpretRows(grid, hr, map, store.state, {});
  assert.equal(rows.length, 7);
  assert.equal(rows[0].dop, '0012');
  assert.equal(rows[1].trackerStatus, 'unavailable');
  assert.equal(rows[1].trackerCH, null);
  assert.equal(rows[3].action, 'skip');
  assert.equal(rows[4].action, 'note-only');
  assert.equal(rows[4].status, 'In Progress');
  assert.ok(rows[4].issues.some(i => /WE in file/.test(i.msg)));
  assert.equal(rows[5].action, 'skip'); // total row
  assert.ok(rows[6].issues.some(i => i.level === 'error'));

  const changes = buildChanges(rows, store.state, { batchId: 'b1' });
  assert.equal(changes.newEntries.length, 3);
  assert.equal(changes.newCircuits.length, 4);
  assert.equal(changes.errors, 1);
  store.applyImport(changes, { id: 'b1', fileName: 'test.xlsx' });
  assert.equal(dayTotalCH(store.state.entries, '2026-12-07'), 800);
  const kr = store.state.circuits.find(c => c.name === 'Kenny Road');
  assert.equal(kr.status, 'In Progress');
  assert.equal(store.state.entries.filter(e => e.circuitId === kr.id).length, 0);

  // Re-import the same rows: all flagged as duplicates.
  const again = interpretRows(grid, hr, map, store.state, {});
  assert.equal(buildChanges(again, store.state, { batchId: 'b2' }).newEntries.length, 0);
});

test('import cumulative tracker mode keeps one value per circuit', () => {
  const store = new Store(memoryPersistence());
  const grid = g([
    ['Date', 'Circuit', 'Circuit Number', 'Hours', 'Tracker Hours'],
    ['12/1/2026', 'East Logan', '7432902', 4, 3],
    ['12/2/2026', 'East Logan', '7432902', 4, 7.5],
    ['12/2/2026', 'East Logan North', '7432903', 2, null],
  ]);
  const map = autoMap(grid[0]);
  const rows = interpretRows(grid, 0, map, store.state, { trackerMode: 'cumulative' });
  const ch = buildChanges(rows, store.state, { trackerMode: 'cumulative', batchId: 'x' });
  store.applyImport(ch, { id: 'x', fileName: 'f' });
  const el = store.state.circuits.find(c => c.number === '7432902');
  assert.equal(el.trackerCumCH, 750);
  assert.equal(store.state.entries.every(e => e.trackerCH === null), true);
  assert.equal(circuitTracker(el, store.state.entries).trackerCH, 750);
  assert.equal(store.state.circuits.length, 2);
});

test('xlsx round trip keeps leading zeros and dates', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');
  ws.addRow(['Date', 'WE', 'Project', 'Circuit', 'DOP', 'Hours', 'Tracker Hours']);
  const r = ws.addRow([new Date(Date.UTC(2026, 11, 7)), new Date(Date.UTC(2026, 11, 11)), 'AEP', 'Kenny', 309, 3.21, 'Started']);
  r.getCell(5).numFmt = '0000000';
  ws.addRow([new Date(Date.UTC(2026, 11, 7)), null, 'AEP', 'Kenny Road', '0000305', 1.5, 1.25]);
  const buf = await wb.xlsx.writeBuffer();
  const [sheet] = await readWorkbook(ExcelJS, buf);
  assert.equal(sheet.grid[1][4].t, '0000309');
  assert.equal(sheet.grid[2][4].t, '0000305');
  const store = new Store(memoryPersistence());
  const rows = interpretRows(sheet.grid, 0, autoMap(sheet.grid[0]), store.state, {});
  assert.equal(rows[0].date, '2026-12-07');
  assert.equal(rows[0].dop, '0000309');
  assert.equal(rows[0].hoursCH, 321);
  assert.equal(rows[0].status, 'In Progress');

  const out = await buildWorkbook(ExcelJS, [{ name: 'T', columns: [{ header: 'DOP', key: 'dop', type: 'text' }, { header: 'Hours', key: 'h', type: 'hours' }], rows: [{ dop: '0000305', h: 159 }] }]);
  const [back] = await readWorkbook(ExcelJS, out);
  assert.equal(back.grid[1][0].t, '0000305');
  assert.equal(back.grid[1][1].v, 1.59);
  assert.match(buildCSV({ columns: [{ header: 'DOP', key: 'dop' }, { header: 'H', key: 'h', type: 'hours' }], rows: [{ dop: '0000305', h: 800 }] }), /0000305,8\.00/);
});

test('csv parse', () => {
  const grid = parseCSV('Date,Circuit\r\n12/7/2026,"Kenny, Road"\n');
  assert.equal(grid[1][1].t, 'Kenny, Road');
});

test('store: add, duplicate guard, edit, delete/restore, backup', async () => {
  const p = memoryPersistence();
  const store = new Store(p);
  await store.load();
  const c = store.saveCircuit({ name: 'Kenny', number: '0000309' }).circuit;
  assert.equal(store.saveCircuit({ name: 'Other', number: '0000309' }).ok, false);
  const r1 = store.saveEntry({ date: '2026-12-07', circuitId: c.id, hoursCH: 321, trackerCH: null });
  assert.ok(r1.ok);
  const dup = store.saveEntry({ date: '2026-12-07', circuitId: c.id, hoursCH: 321, trackerCH: null });
  assert.equal(dup.ok, false);
  assert.equal(dup.duplicates.length, 1);
  assert.ok(store.saveEntry({ date: '2026-12-07', circuitId: c.id, hoursCH: 321 }, { allowDuplicate: true }).ok);
  store.saveEntry({ id: r1.entry.id, hoursCH: 300 });
  assert.equal(store.get('entries', r1.entry.id).hoursCH, 300);
  const removed = store.deleteEntry(r1.entry.id);
  store.restoreEntry(removed);
  assert.equal(store.state.entries.length, 2);
  await store.flush();
  const reloaded = new Store(p);
  await reloaded.load();
  assert.equal(reloaded.state.entries.length, 2);
  assert.equal(reloaded.state.circuits[0].number, '0000309');
  const backup = JSON.parse(JSON.stringify(store.exportBackup()));
  const fresh = new Store(memoryPersistence());
  fresh.importBackup(backup);
  assert.equal(fresh.state.entries.length, 2);
  assert.ok(store.state.history.length >= 5);
});

test('timer: switching circuits stops previous; no double counting', () => {
  const store = new Store(memoryPersistence());
  const a = store.saveCircuit({ name: 'A', number: '1' }).circuit;
  const b = store.saveCircuit({ name: 'B', number: '2' }).circuit;
  const t0 = new Date(2026, 11, 7, 8, 0, 0).getTime();
  store.timerStart(a.id, t0);
  store.timerPause(t0 + 30 * 60000);
  store.timerResume(t0 + 40 * 60000);
  store.timerStart(b.id, t0 + 70 * 60000); // switch: A gets 60 min
  store.timerStop(t0 + 100 * 60000);       // B gets 30 min
  const ea = store.state.entries.find(e => e.circuitId === a.id);
  const eb = store.state.entries.find(e => e.circuitId === b.id);
  assert.equal(ea.hoursCH, 100);
  assert.equal(eb.hoursCH, 50);
  assert.equal(store.state.timer, null);
  // Second A session the same day accumulates on the same entry
  store.timerStart(a.id, t0 + 200 * 60000);
  store.timerStop(t0 + 245 * 60000);
  assert.equal(store.state.entries.filter(e => e.circuitId === a.id).length, 1);
  assert.equal(store.state.entries.find(e => e.circuitId === a.id).hoursCH, 175);
  // Overlapping manual edit is rejected
  const [s1, , s3] = store.state.timerSessions;
  const bad = store.updateSession(s3.id, [{ start: s1.segments[0].start, end: s1.segments[0].start + 600000 }]);
  assert.equal(bad.ok, false);
  // Deleting a session removes its time
  store.deleteSession(s3.id);
  assert.equal(store.state.entries.find(e => e.circuitId === a.id).hoursCH, 100);
  // manual edit of timer entry is kept as adjustment
  store.saveEntry({ id: ea.id, hoursCH: 110 });
  assert.equal(store.get('entries', ea.id).adjustCH, 10);
});

test('timer splits across midnight', () => {
  const start = new Date(2026, 11, 7, 23, 30).getTime();
  const by = msByDate([{ start, end: start + 60 * 60000 }]);
  assert.equal(by['2026-12-07'], 30 * 60000);
  assert.equal(by['2026-12-08'], 30 * 60000);
});

// Fieldglass "Daily Allocations" layout: Project = circuit name, Circuit = circuit
// number, WE = "MM/DD-MM/DD" range, Tracker Hours = circuit total repeated per row.
// (Synthetic values in the same format – no real records in the repo.)
import { refineMap, detectTrackerMode, parseWeekRange } from '../js/core/importer.js';
test('Fieldglass daily-allocation layout', () => {
  const csv = [
    'Date,WE,Project,Circuit,DOP,Hours,Tracker Hours',
    '11/30/2026,11/28-12/04,Alpha Road,0000305,DOP0000001,0.97,1.63',
    '11/30/2026,11/28-12/04,Alpha,0000309,DOP0000002,7.03,No tracker hours',
    '12/01/2026,11/28-12/04,Alpha Road,0000305,DOP0000001,0.97,1.63',
    '12/01/2026,11/28-12/04,Alpha,0000309,DOP0000002,7.03,No tracker hours',
    '12/02/2026,11/28-12/04,Beta,7432903,DOP0000003,8,Started',
    '12/03/2026,11/28-12/04,Gamma,7432902,DOP0000004,4,2.5',
    '12/04/2026,11/28-12/04,Gamma,7432902,DOP0000004,4,2.5',
  ].join('\n');
  const grid = parseCSV(csv);
  const { map, notes } = refineMap(grid, 0, autoMap(grid[0]));
  assert.equal(map.circuitNumber, 3);
  assert.equal(map.circuit, 2);
  assert.equal(map.project, -1);
  assert.equal(notes.length, 1);
  const store = new Store(memoryPersistence());
  let rows = interpretRows(grid, 0, map, store.state, {});
  assert.ok(!rows.some(r => r.issues.some(i => /WE/.test(i.msg))), 'WE ranges understood');
  const t = detectTrackerMode(rows);
  assert.equal(t.mode, 'cumulative');
  rows = interpretRows(grid, 0, map, store.state, { trackerMode: 'cumulative' });
  const ch = buildChanges(rows, store.state, { trackerMode: 'cumulative', batchId: 'f' });
  store.applyImport(ch, { id: 'f', fileName: 'fg.csv' });
  const s = store.state;
  const by = n => s.circuits.find(c => c.number === n);
  assert.equal(s.circuits.length, 4);
  assert.equal(by('0000305').name, 'Alpha Road');
  assert.equal(by('0000309').name, 'Alpha');
  assert.equal(by('0000305').trackerCumCH, 163);           // once, not 1.63 x 2
  assert.equal(circuitTracker(by('0000305'), s.entries).trackerCH, 163);
  assert.equal(by('0000309').trackerCumCH, null);
  assert.equal(by('0000309').trackerCumStatus, 'unavailable');
  assert.equal(by('7432903').status, 'In Progress');
  assert.equal(weekSummary(s.entries, '2026-12-04', S).totalCH, 3200);
  assert.equal(parseWeekRange('12/26-01/01', '2026-12-30'), '2027-01-01');
});

test('start date and days off are not flagged and lower expected hours', () => {
  const set = { ...S, startDate: '2026-11-03', daysOff: [{ date: '2026-11-11', label: 'Veterans Day' }] };
  const mk = (date) => ({ date, circuitId: 'c', hoursCH: 800, trackerCH: null });
  const w1 = weekSummary(['2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06'].map(mk), '2026-11-06', set);
  assert.deepEqual(w1.missingDays, []);
  assert.equal(w1.expectedCH, 3200);
  assert.equal(w1.remainingCH, 0);
  const w2 = weekSummary(['2026-11-09', '2026-11-10', '2026-11-12', '2026-11-13'].map(mk), '2026-11-13', set);
  assert.deepEqual(w2.missingDays, []);
  assert.equal(w2.expectedCH, 3200);
  assert.equal(w2.days.find(d => d.date === '2026-11-11').dayOff.label, 'Veterans Day');
  // Without the settings the same weeks are flagged
  assert.deepEqual(weekSummary(['2026-11-09'].map(mk), '2026-11-13', S).missingDays.length, 4);
});

import { readCircuitForm, normalizeDop } from '../js/views/shared.js';
test('circuit form accepts only the table fields, validated', () => {
  const ok = readCircuitForm({ name: ' Beatty  Road ', number: '0007404', dop: '0432783', platform: 'Limitless', status: 'Completed', startDate: '2026-12-14', completionDate: '', trackerCum: '3.60', findings: '298', tier1: '', imagesTotal: '1743', iph: '378.5' });
  assert.equal(readCircuitForm({ name: 'A', number: '1', platform: 'Limitless', status: 'Completed', iph: 'fast' }).errors.length, 1);
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.fields.name, 'Beatty Road');
  assert.equal(ok.fields.number, '0007404');
  assert.equal(ok.fields.dop, 'DOP0432783');
  assert.equal(ok.fields.trackerCumCH, 360);
  assert.equal(ok.fields.trackerCumStatus, 'recorded');
  assert.equal(ok.fields.tier1, null);
  assert.equal(ok.fields.imagesTotal, 1743);
  assert.equal(ok.fields.iph, 378.5);
  assert.deepEqual(Object.keys(ok.fields).sort(), ['completionDate', 'dop', 'findings', 'imagesTotal', 'iph', 'name', 'number', 'platform', 'startDate', 'status', 'tier1', 'trackerCumCH', 'trackerCumStatus'].sort());
  const bad = readCircuitForm({ name: '', number: '74O4', dop: 'abc', platform: 'X', status: 'Done', startDate: '2026-12-14', completionDate: '2026-12-01', trackerCum: 'lots', findings: '2.5', tier1: '-1', imagesTotal: 'x' });
  assert.equal(bad.errors.length, 10);
  assert.equal(normalizeDop('dop0432783'), 'DOP0432783');
  assert.equal(normalizeDop('—'), '');
});
