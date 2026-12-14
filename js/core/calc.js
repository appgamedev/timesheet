// All totals are derived from saved records on demand. Nothing here is stored.
import { sumCH, pct } from './hours.js';
import { weekEnding, weekDays, dow, addDays } from './dates.js';

export function entriesOn(entries, date) {
  return entries.filter(e => e.date === date);
}

export function entriesBetween(entries, from, to) {
  return entries.filter(e => (!from || e.date >= from) && (!to || e.date <= to));
}

export function dayTotalCH(entries, date) {
  return sumCH(entriesOn(entries, date).map(e => e.hoursCH));
}

/** Map date -> { hoursCH, count, circuits:Set } */
export function dailyIndex(entries) {
  const m = new Map();
  for (const e of entries) {
    let d = m.get(e.date);
    if (!d) { d = { hoursCH: 0, count: 0, circuits: new Set() }; m.set(e.date, d); }
    d.hoursCH += e.hoursCH || 0;
    d.count += 1;
    d.circuits.add(e.circuitId);
  }
  return m;
}

/** Day status against the standard day. */
export function dayStatus(totalCH, count, standardCH = 800) {
  if (!count) return 'none';
  if (totalCH < standardCH) return 'under';
  if (totalCH === standardCH) return 'exact';
  return 'over';
}

/**
 * Daily tracker total for a set of entries. Returns
 * { ch, recorded, pending, unavailable, missing, complete }.
 * ch is null when no entry has a recorded value. Missing is never zero.
 */
export function dailyTrackerTotal(entries) {
  const r = { ch: null, recorded: 0, pending: 0, unavailable: 0, missing: 0, circuit: 0, total: entries.length };
  for (const e of entries) {
    if (e.trackerCH !== null && e.trackerCH !== undefined) {
      r.ch = (r.ch ?? 0) + e.trackerCH;
      r.recorded++;
    } else if (e.trackerStatus === 'pending') r.pending++;
    else if (e.trackerStatus === 'unavailable') r.unavailable++;
    else if (e.trackerStatus === 'circuit') r.circuit++;
    else r.missing++;
  }
  r.complete = r.total > 0 && r.recorded === r.total;
  return r;
}

/**
 * Weekly summary for the Saturday–Friday (configurable) week ending `we`.
 */
export function weekSummary(entries, we, settings) {
  const days = weekDays(we).map(date => {
    const list = entriesOn(entries, date);
    const totalCH = sumCH(list.map(e => e.hoursCH));
    const dayOff = (settings.daysOff || []).find(x => x.date === date) || null;
    const beforeStart = !!settings.startDate && date < settings.startDate;
    const isWorkDay = settings.workDays.includes(dow(date)) && !dayOff && !beforeStart;
    const scheduledOff = settings.workDays.includes(dow(date)) && (!!dayOff || beforeStart);
    const status = dayStatus(totalCH, list.length, settings.standardDayCH);
    const issues = [];
    if (!list.length && isWorkDay) issues.push('missing');
    if (list.length && totalCH < settings.standardDayCH) issues.push('under');
    if (list.length && totalCH > settings.standardDayCH) issues.push('over');
    return { date, entries: list, totalCH, status, isWorkDay, dayOff, beforeStart, scheduledOff, issues, tracker: dailyTrackerTotal(list) };
  });
  const all = days.flatMap(d => d.entries);
  const totalCH = sumCH(days.map(d => d.totalCH));
  // Expected hours drop by one standard day for each day off / day before the start date.
  const offCount = days.filter(d => d.scheduledOff && !d.entries.length).length;
  const expectedCH = Math.max(0, settings.standardWeekCH - offCount * settings.standardDayCH);
  return {
    expectedCH,
    offDays: days.filter(d => d.scheduledOff),
    we,
    days,
    entries: all,
    totalCH,
    remainingCH: Math.max(0, expectedCH - totalCH),
    overCH: Math.max(0, totalCH - expectedCH),
    circuitIds: [...new Set(all.map(e => e.circuitId))],
    tracker: dailyTrackerTotal(all),
    missingDays: days.filter(d => d.issues.includes('missing')).map(d => d.date),
    offStandardDays: days.filter(d => d.issues.includes('under') || d.issues.includes('over')).map(d => d.date),
  };
}

/** All week-ending dates that have entries, newest first. */
export function weeksWithEntries(entries, endDow = 5) {
  return [...new Set(entries.map(e => weekEnding(e.date, endDow)))].sort().reverse();
}

/**
 * Tracker comparison for one circuit.
 *
 * Two kinds of tracker data exist and are never mixed:
 *  - cumulative: one platform total for the whole circuit (stored on the circuit)
 *  - daily: per-date values on entries
 * If a cumulative value is recorded it is used as the circuit's tracker total and
 * daily values are reported separately for information only. A cumulative value
 * is never added once per day.
 */
export function circuitTracker(circuit, entries) {
  const list = entries.filter(e => e.circuitId === circuit.id);
  const actualCH = sumCH(list.map(e => e.hoursCH));
  const daily = dailyTrackerTotal(list);
  let kind = null; let trackerCH = null; let compareActualCH = actualCH; let note = '';

  if (circuit.trackerCumCH !== null && circuit.trackerCumCH !== undefined) {
    kind = 'cumulative';
    trackerCH = circuit.trackerCumCH;
    note = circuit.trackerCumAsOf ? `Cumulative as of ${circuit.trackerCumAsOf}` : 'Cumulative circuit total';
  } else if (daily.recorded > 0) {
    kind = daily.complete ? 'daily' : 'daily-partial';
    trackerCH = daily.ch;
    if (!daily.complete) {
      // Compare only days that actually have a tracker value.
      compareActualCH = sumCH(list.filter(e => e.trackerCH !== null && e.trackerCH !== undefined).map(e => e.hoursCH));
      note = `Daily values on ${daily.recorded} of ${daily.total} entries; comparison uses those entries only`;
    } else note = 'Sum of daily tracker values';
  } else {
    const st = circuit.trackerCumStatus && circuit.trackerCumStatus !== 'missing' ? circuit.trackerCumStatus
      : daily.pending ? 'pending' : daily.unavailable ? 'unavailable' : 'missing';
    note = st === 'pending' ? 'Tracker hours pending' : st === 'unavailable' ? 'No tracker hours available' : 'Tracker hours not recorded';
    kind = null;
  }
  const diffCH = trackerCH === null ? null : trackerCH - compareActualCH;
  return {
    circuitId: circuit.id,
    actualCH,
    compareActualCH,
    trackerCH,
    kind,
    diffCH,
    diffPct: diffCH === null ? null : pct(diffCH, compareActualCH),
    daily,
    note,
  };
}

/** Per-circuit rollup used by the circuits table and reports. */
export function circuitStats(circuit, entries, productivity) {
  const list = entries.filter(e => e.circuitId === circuit.id);
  const prod = productivity.filter(p => p.circuitId === circuit.id);
  const images = prod.reduce((a, p) => a + (p.images || 0), 0);
  const reviewCH = sumCH(prod.map(p => p.reviewCH));
  const dates = list.map(e => e.date).sort();
  return {
    actualCH: sumCH(list.map(e => e.hoursCH)),
    entryCount: list.length,
    daysWorked: new Set(dates).size,
    firstDate: dates[0] || '',
    lastDate: dates[dates.length - 1] || '',
    images: prod.length ? images : (circuit.imagesTotal ?? null),
    reviewCH,
    iph: prod.length ? imagesPerHour(images, reviewCH) : null,
    // Without review-time records, images per hour WORKED (timesheet hours) – a different measure, labelled as such.
    iphWorked: circuit.imagesTotal != null ? imagesPerHour(circuit.imagesTotal, sumCH(list.map(e => e.hoursCH))) : null,
    tracker: circuitTracker(circuit, entries),
  };
}

/** Images per hour = images / review hours. null if no review time. */
export function imagesPerHour(images, reviewCH) {
  if (!reviewCH || reviewCH <= 0 || images === null || images === undefined) return null;
  return (images * 100) / reviewCH;
}

/** Group productivity records by a key function. */
export function productivityBy(records, keyFn) {
  const m = new Map();
  for (const r of records) {
    const k = keyFn(r);
    let g = m.get(k);
    if (!g) { g = { key: k, images: 0, reviewCH: 0, count: 0 }; m.set(k, g); }
    g.images += r.images || 0;
    g.reviewCH += r.reviewCH || 0;
    g.count++;
  }
  for (const g of m.values()) g.iph = imagesPerHour(g.images, g.reviewCH);
  return [...m.values()];
}

/** Hours grouped by a key over a set of entries. */
export function hoursBy(entries, keyFn) {
  const m = new Map();
  for (const e of entries) {
    const k = keyFn(e);
    m.set(k, (m.get(k) || 0) + (e.hoursCH || 0));
  }
  return m;
}

/** Last n dates ending at `end`. */
export function lastNDates(end, n) {
  return Array.from({ length: n }, (_, i) => addDays(end, i - n + 1));
}

/** Last n week-ending dates ending with the week containing `date`. */
export function lastNWeeks(date, n, endDow = 5) {
  const we = weekEnding(date, endDow);
  return Array.from({ length: n }, (_, i) => addDays(we, (i - n + 1) * 7));
}

/** Project rollups derived from circuit statuses. */
export function projectOverview(circuits) {
  const live = circuits.filter(c => !c.archived);
  const byProject = new Map();
  for (const c of live) {
    const p = c.project || '(No project)';
    if (!byProject.has(p)) byProject.set(p, []);
    byProject.get(p).push(c);
  }
  const projects = [...byProject.entries()].map(([name, cs]) => ({
    name,
    circuits: cs.length,
    completed: cs.every(c => c.status === 'Completed'),
  }));
  return {
    activeProjects: projects.filter(p => !p.completed).length,
    completedProjects: projects.filter(p => p.completed).length,
    awaiting: live.filter(c => c.status === 'Not Started').length,
    inProgress: live.filter(c => c.status === 'In Progress').length,
    reviewed: live.filter(c => c.status === 'Completed').length,
    projects,
  };
}
