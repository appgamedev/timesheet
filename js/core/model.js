// Data model: record shapes, defaults, validation and identity rules.
import { toCH } from './hours.js';
import { isISODate } from './dates.js';

export const SCHEMA_VERSION = 1;

export const CIRCUIT_STATUSES = ['Not Started', 'In Progress', 'Paused', 'Completed'];
export const PLATFORMS = ['Limitless', 'Gridzly', 'Other'];

/**
 * Tracker status for a value that may not be known.
 *  recorded    – a number was entered
 *  pending     – will be available later
 *  unavailable – the platform has no tracker hours for this work
 *  missing     – nothing recorded (default)
 *  circuit     – tracker hours are kept as one total on the circuit, not per day
 */
export const TRACKER_STATUSES = ['recorded', 'pending', 'unavailable', 'missing', 'circuit'];

export const DEFAULT_SETTINGS = {
  theme: 'system',            // 'light' | 'dark' | 'system'
  standardDayCH: 800,         // 8.00 h
  standardWeekCH: 4000,       // 40.00 h
  weekEndDow: 5,              // Friday -> Saturday–Friday workweeks
  workDays: [1, 2, 3, 4, 5],  // days that count as "missing" when empty
  startDate: '',              // first day of work; earlier days are never flagged
  daysOff: [],                // [{ date, label }] holidays / PTO – not flagged, lower the expected week
  benchmarkIPH: null,         // personal images-per-hour benchmark
  defaultPlatform: 'Limitless',
};

export function emptyState() {
  return {
    schema: SCHEMA_VERSION,
    circuits: [],
    entries: [],
    timerSessions: [],
    productivity: [],
    importBatches: [],
    history: [],
    timer: null,
    settings: { ...DEFAULT_SETTINGS },
  };
}

let idCounter = 0;
export function newId(prefix) {
  idCounter = (idCounter + 1) % 1e6;
  const rnd = (globalThis.crypto && crypto.randomUUID) ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}${idCounter.toString(36)}${rnd}`;
}

/** Circuit numbers and DOP numbers are text. Never convert to a number. */
export function cleanCode(v) {
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

export function normName(s) {
  return String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Find an existing circuit for an identity. Circuit number is authoritative
 * when present (exact text match, leading zeros significant). Names are only
 * compared exactly (case-insensitive) — "Kenny" never matches "Kenny Road".
 */
export function findCircuit(circuits, { number, name, dop }) {
  const num = cleanCode(number);
  if (num) return circuits.find(c => c.number === num) || null;
  const n = normName(name);
  if (!n) return null;
  const sameName = circuits.filter(c => normName(c.name) === n);
  if (sameName.length === 0) return null;
  const d = cleanCode(dop);
  if (d) {
    const exact = sameName.filter(c => c.dop === d);
    if (exact.length === 1) return exact[0];
    if (exact.length > 1) return null;
    // A name with a different DOP is treated as a different assignment.
    const noDop = sameName.filter(c => !c.dop);
    return noDop.length === 1 ? noDop[0] : null;
  }
  return sameName.length === 1 ? sameName[0] : null;
}

export function circuitLabel(c) {
  if (!c) return '(deleted circuit)';
  return c.number ? `${c.name} · ${c.number}` : c.name;
}

export function makeCircuit(fields = {}) {
  const now = new Date().toISOString();
  return {
    id: newId('c'),
    name: String(fields.name ?? '').trim(),
    number: cleanCode(fields.number),
    dop: cleanCode(fields.dop),
    project: String(fields.project ?? '').trim(),
    platform: fields.platform || '',
    startDate: fields.startDate || '',
    completionDate: fields.completionDate || '',
    status: fields.status || 'Not Started',
    notes: fields.notes || '',
    archived: !!fields.archived,
    // Circuit-level cumulative tracker hours (platform total for the whole
    // circuit). Kept separate from daily tracker values on entries.
    trackerCumCH: fields.trackerCumCH ?? null,
    trackerCumStatus: fields.trackerCumStatus || 'missing',
    trackerCumAsOf: fields.trackerCumAsOf || '',
    imagesTotal: fields.imagesTotal ?? null, // images on the circuit (from the platform)
    inspectionId: String(fields.inspectionId ?? '').trim(), // platform inspection ID, e.g. ECC-00000542
    findings: fields.findings ?? null,     // findings count from the platform
    tier1: fields.tier1 ?? null,           // Tier 1 findings count
    iph: fields.iph ?? null,               // images per hour as entered (e.g. from the platform)
    sample: !!fields.sample,
    createdAt: now,
    updatedAt: now,
  };
}

export function makeEntry(fields = {}) {
  const now = new Date().toISOString();
  return {
    id: newId('e'),
    date: fields.date,
    circuitId: fields.circuitId,
    hoursCH: fields.hoursCH,
    // Daily tracker hours for this date/circuit only.
    trackerCH: fields.trackerCH ?? null,
    trackerStatus: fields.trackerStatus || (fields.trackerCH != null ? 'recorded' : 'missing'),
    projectStatus: fields.projectStatus || '',
    platform: fields.platform || '',
    notes: fields.notes || '',
    source: fields.source || 'manual', // manual | import | timer | copy
    timerMs: fields.timerMs ?? 0,      // timer-sourced time (ms)
    adjustCH: fields.adjustCH ?? 0,    // manual adjustment on top of timer time
    importBatch: fields.importBatch || null,
    importRaw: fields.importRaw || null, // original spreadsheet values
    flags: fields.flags || [],
    sample: !!fields.sample,
    createdAt: now,
    updatedAt: now,
  };
}

export function makeProductivity(fields = {}) {
  const now = new Date().toISOString();
  return {
    id: newId('p'),
    date: fields.date,
    circuitId: fields.circuitId || '',
    platform: fields.platform || '',
    images: fields.images,
    reviewCH: fields.reviewCH, // review time, independent of timesheet hours
    notes: fields.notes || '',
    sample: !!fields.sample,
    createdAt: now,
    updatedAt: now,
  };
}

/** Validate an entry; returns a list of human-readable errors. */
export function validateEntry(e, circuits) {
  const errs = [];
  if (!isISODate(e.date)) errs.push('Enter a valid date.');
  if (!e.circuitId || !circuits.some(c => c.id === e.circuitId)) errs.push('Select a circuit.');
  if (e.hoursCH === null || e.hoursCH === undefined || Number.isNaN(e.hoursCH)) errs.push('Enter hours worked (e.g. 1.59).');
  else if (e.hoursCH < 0) errs.push('Hours cannot be negative.');
  else if (e.hoursCH > 2400) errs.push('Hours cannot exceed 24 in one day.');
  if (Number.isNaN(e.trackerCH)) errs.push('Tracker hours must be a number, or leave blank and choose a status.');
  else if (e.trackerCH !== null && e.trackerCH < 0) errs.push('Tracker hours cannot be negative.');
  return errs;
}

export function validateCircuit(c, circuits) {
  const errs = [];
  if (!c.name) errs.push('Circuit name is required.');
  if (c.number) {
    const clash = circuits.find(o => o.id !== c.id && o.number === c.number);
    if (clash) errs.push(`Circuit number ${c.number} is already used by "${clash.name}".`);
  } else {
    const clash = circuits.find(o => o.id !== c.id && !o.number && normName(o.name) === normName(c.name) && (o.dop || '') === (c.dop || ''));
    if (clash) errs.push(`A circuit named "${c.name}" with the same DOP already exists. Add a circuit number to tell them apart.`);
  }
  if (c.startDate && !isISODate(c.startDate)) errs.push('Start date is invalid.');
  if (c.completionDate && !isISODate(c.completionDate)) errs.push('Completion date is invalid.');
  if (c.startDate && c.completionDate && c.completionDate < c.startDate) errs.push('Completion date is before start date.');
  if (Number.isNaN(c.trackerCumCH)) errs.push('Cumulative tracker hours must be a number.');
  return errs;
}

/** Duplicate key: same date, same circuit, same hours. */
export function entryDupKey(e) {
  return `${e.date}|${e.circuitId}|${e.hoursCH}`;
}

export function findDuplicateEntries(entries, candidate) {
  return entries.filter(e => e.id !== candidate.id && entryDupKey(e) === entryDupKey(candidate));
}

/** Parse hours input coming from forms. */
export function parseHoursInput(v) {
  return toCH(v);
}
