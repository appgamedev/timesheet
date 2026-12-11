// Work timer logic (pure functions). Only ONE timer can be active at a time,
// so sessions cannot overlap by construction. Manual edits are checked with
// findOverlaps() before saving.
import { msToCH } from './hours.js';
import { localDateOf, todayISO } from './dates.js';
import { newId, makeEntry } from './model.js';

/** Active timer shape: { circuitId, startedAt, segments:[{start,end|null}] } */
export function isRunning(timer) {
  return !!timer && timer.segments.length > 0 && timer.segments[timer.segments.length - 1].end === null;
}

export function elapsedMs(timerOrSession, now = Date.now()) {
  if (!timerOrSession) return 0;
  return timerOrSession.segments.reduce((a, s) => a + ((s.end ?? now) - s.start), 0);
}

export function startTimer(timer, circuitId, now = Date.now()) {
  let finished = null;
  if (timer && timer.circuitId !== circuitId) finished = stopTimer(timer, now);
  else if (timer && timer.circuitId === circuitId) {
    return { timer: isRunning(timer) ? timer : resumeTimer(timer, now), finished: null };
  }
  return { timer: { circuitId, startedAt: now, segments: [{ start: now, end: null }] }, finished };
}

export function pauseTimer(timer, now = Date.now()) {
  if (!isRunning(timer)) return timer;
  const segments = timer.segments.slice();
  segments[segments.length - 1] = { ...segments[segments.length - 1], end: now };
  return { ...timer, segments };
}

export function resumeTimer(timer, now = Date.now()) {
  if (!timer || isRunning(timer)) return timer;
  return { ...timer, segments: [...timer.segments, { start: now, end: null }] };
}

/** Stop and return a finished session record (not yet saved). */
export function stopTimer(timer, now = Date.now()) {
  if (!timer) return null;
  const closed = isRunning(timer) ? pauseTimer(timer, now) : timer;
  const segments = closed.segments.filter(s => s.end > s.start);
  if (!segments.length) return null;
  return {
    id: newId('t'),
    circuitId: timer.circuitId,
    segments,
    totalMs: elapsedMs({ segments }),
    entryIds: [],
    createdAt: new Date(now).toISOString(),
  };
}

/** Split a session's time by local calendar date (handles sessions past midnight). */
export function msByDate(segments) {
  const out = {};
  for (const seg of segments) {
    let s = seg.start;
    const end = seg.end;
    while (s < end) {
      const d = new Date(s);
      const nextMidnight = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
      const chunkEnd = Math.min(end, nextMidnight);
      const date = localDateOf(s);
      out[date] = (out[date] || 0) + (chunkEnd - s);
      s = chunkEnd;
    }
  }
  return out;
}

/** Return sessions whose segments overlap any of `segments`. */
export function findOverlaps(sessions, segments, ignoreId = null) {
  const hits = [];
  for (const sess of sessions) {
    if (sess.id === ignoreId) continue;
    for (const a of sess.segments) {
      for (const b of segments) {
        if (a.start < b.end && b.start < a.end) { hits.push(sess); break; }
      }
      if (hits[hits.length - 1] === sess) break;
    }
  }
  return hits;
}

/** Hours for a timer-sourced entry: timer time rounded once, plus manual adjustment. */
export function timerEntryHours(entry) {
  return msToCH(entry.timerMs || 0) + (entry.adjustCH || 0);
}

/**
 * Apply a time delta (ms per date) for a circuit to entries. Timer time for a
 * date/circuit accumulates on a single timer-sourced entry, so the same minutes
 * are never stored twice. Returns { entries, touchedIds, manualConflicts }.
 */
export function applyTimerDelta(entries, circuitId, deltaByDate, circuit) {
  const next = entries.slice();
  const touchedIds = [];
  const manualConflicts = [];
  for (const [date, delta] of Object.entries(deltaByDate)) {
    if (!delta) continue;
    let idx = next.findIndex(e => e.date === date && e.circuitId === circuitId && e.source === 'timer');
    if (idx === -1) {
      if (delta < 0) continue;
      const e = makeEntry({ date, circuitId, hoursCH: 0, source: 'timer', platform: circuit?.platform || '' });
      next.push(e);
      idx = next.length - 1;
    }
    const e = { ...next[idx], timerMs: Math.max(0, (next[idx].timerMs || 0) + delta), updatedAt: new Date().toISOString() };
    e.hoursCH = Math.max(0, timerEntryHours(e));
    next[idx] = e;
    touchedIds.push(e.id);
    if (next.some(o => o.date === date && o.circuitId === circuitId && o.source !== 'timer')) manualConflicts.push(date);
  }
  return { entries: next, touchedIds, manualConflicts };
}

export function sessionsOn(sessions, date = todayISO()) {
  return sessions.filter(s => Object.keys(msByDate(s.segments)).includes(date));
}
