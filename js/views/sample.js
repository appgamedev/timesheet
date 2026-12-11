// Demonstration data. Every record is flagged sample:true, names are prefixed
// "SAMPLE", and the app shows a banner while any sample data exists. None of
// this represents real work records.
import { makeCircuit, makeEntry, makeProductivity } from '../core/model.js';
import { todayISO, weekEnding, addDays } from '../core/dates.js';
import { toast } from '../ui/dom.js';

export function loadSampleData(store) {
  const s = store.state;
  const we = weekEnding(todayISO(), s.settings.weekEndDow);
  const mon = addDays(we, -4);
  const c1 = makeCircuit({ name: 'SAMPLE Alpha', number: '0000101', dop: 'S-01', project: 'Sample Project', platform: 'Limitless', status: 'In Progress', startDate: addDays(mon, -7), sample: true });
  const c2 = makeCircuit({ name: 'SAMPLE Bravo', number: '0000102', dop: 'S-02', project: 'Sample Project', platform: 'Gridzly', status: 'Completed', startDate: addDays(mon, -7), completionDate: mon, trackerCumCH: 950, trackerCumStatus: 'recorded', trackerCumAsOf: mon, sample: true });
  const c3 = makeCircuit({ name: 'SAMPLE Charlie', number: '0000103', dop: 'S-03', project: 'Sample Project 2', platform: 'Limitless', status: 'Not Started', sample: true });
  const E = (date, c, h, t, st) => makeEntry({ date, circuitId: c.id, hoursCH: h, trackerCH: t, trackerStatus: st, platform: c.platform, sample: true, notes: 'Sample data' });
  const entries = [
    E(addDays(mon, -7), c2, 500, null, 'missing'), E(addDays(mon, -7), c1, 300, 280, 'recorded'),
    E(addDays(mon, -6), c2, 500, null, 'missing'), E(addDays(mon, -6), c1, 300, null, 'pending'),
    E(mon, c1, 450, 410, 'recorded'), E(mon, c2, 350, null, 'missing'),
    E(addDays(mon, 1), c1, 725, 690, 'recorded'),
  ];
  const P = (date, c, images, reviewCH) => makeProductivity({ date, circuitId: c.id, platform: c.platform, images, reviewCH, sample: true, notes: 'Sample data' });
  const prod = [P(addDays(mon, -7), c2, 900, 450), P(addDays(mon, -6), c2, 980, 480), P(mon, c1, 1200, 420), P(addDays(mon, 1), c1, 1700, 690)];
  store.commit('Loaded sample data', st => ({ ...st, circuits: [...st.circuits, c1, c2, c3], entries: [...st.entries, ...entries], productivity: [...st.productivity, ...prod] }));
  toast('Sample data loaded. It is labelled "Sample" everywhere – remove it in Settings.', { type: 'info' });
}
