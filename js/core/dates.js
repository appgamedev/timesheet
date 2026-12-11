// Calendar-date helpers. Dates are ISO strings "YYYY-MM-DD" with no time zone,
// so a date entered as December 7 is always December 7 regardless of where the
// browser is. All arithmetic is done in UTC to avoid DST shifts.

export const DOW_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const DOW_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isISODate(s) {
  if (typeof s !== 'string') return false;
  const m = ISO_RE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

export function iso(y, m1, d) {
  return `${String(y).padStart(4, '0')}-${String(m1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function toUTC(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function fromUTC(ms) {
  const d = new Date(ms);
  return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export function addDays(isoDate, n) {
  return fromUTC(toUTC(isoDate) + n * 86400000);
}

export function dow(isoDate) {
  return new Date(toUTC(isoDate)).getUTCDay();
}

export function diffDays(a, b) {
  return Math.round((toUTC(b) - toUTC(a)) / 86400000);
}

/** Local "today" in the browser's time zone. */
export function todayISO(now = new Date()) {
  return iso(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/** Local calendar date of a timestamp (ms). */
export function localDateOf(ms) {
  return todayISO(new Date(ms));
}

/**
 * Week-ending date for a given date. Default week ends Friday (5), giving
 * Saturday-through-Friday workweeks: Dec 5 – Dec 11, 2026 -> WE 2026-12-11.
 */
export function weekEnding(isoDate, endDow = 5) {
  const delta = (endDow - dow(isoDate) + 7) % 7;
  return addDays(isoDate, delta);
}

export function weekStart(weISO) {
  return addDays(weISO, -6);
}

export function weekDays(weISO) {
  return Array.from({ length: 7 }, (_, i) => addDays(weISO, i - 6));
}

export function fmtDate(isoDate, opts = {}) {
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  const mon = MONTHS[m - 1].slice(0, 3);
  if (opts.long) return `${DOW_LONG[dow(isoDate)]}, ${MONTHS[m - 1]} ${d}, ${y}`;
  if (opts.withDow) return `${DOW_SHORT[dow(isoDate)]}, ${mon} ${d}`;
  if (opts.short) return `${mon} ${d}`;
  return `${mon} ${d}, ${y}`;
}

export function fmtUS(isoDate) {
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  return `${m}/${d}/${y}`;
}

export function fmtWeek(weISO) {
  const s = weekStart(weISO);
  return `${fmtDate(s, { short: true })} – ${fmtDate(weISO)}`;
}

/** Excel 1900 date system serial -> ISO date (time portion ignored). */
export function excelSerialToISO(serial) {
  if (typeof serial !== 'number' || !Number.isFinite(serial) || serial < 1 || serial > 2958465) return null;
  // Excel serial 25569 = 1970-01-01. Serials below 61 are affected by Excel's
  // fictional 1900-02-29; such dates are not relevant here.
  const days = Math.floor(serial) - 25569;
  return fromUTC(days * 86400000);
}

const MONTH_LOOKUP = Object.fromEntries(MONTHS.flatMap((m, i) => [[m.toLowerCase(), i + 1], [m.slice(0, 3).toLowerCase(), i + 1], ...(m.length > 4 ? [[m.slice(0, 4).toLowerCase(), i + 1]] : [])]));

/**
 * Turn a spreadsheet / user value into an ISO date, or null if it is not a
 * recognisable date. Accepts Date objects (read with UTC parts, as spreadsheet
 * libraries produce them), Excel serial numbers, and common text formats.
 */
export function parseDateValue(v) {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return null;
    return iso(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate());
  }
  if (typeof v === 'number') return excelSerialToISO(v);
  const s = String(v).trim();
  let m;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(s))) return valid(+m[1], +m[2], +m[3]);
  if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(s))) {
    let y = +m[3];
    if (y < 100) y += 2000;
    return valid(y, +m[1], +m[2]); // US month/day/year
  }
  if ((m = /^(?:[A-Za-z]+,?\s+)?([A-Za-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/.exec(s))) {
    const mo = MONTH_LOOKUP[m[1].toLowerCase()];
    return mo ? valid(+m[3], mo, +m[2]) : null;
  }
  if ((m = /^(\d{1,2})[\s-]([A-Za-z]+)[\s-](\d{2}|\d{4})$/.exec(s))) {
    const mo = MONTH_LOOKUP[m[2].toLowerCase()];
    let y = +m[3];
    if (y < 100) y += 2000;
    return mo ? valid(y, mo, +m[1]) : null;
  }
  if (/^\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    if (n > 20000 && n < 80000) return excelSerialToISO(n);
  }
  return null;
}

function valid(y, m, d) {
  const s = iso(y, m, d);
  return isISODate(s) ? s : null;
}

/** Grid of weeks (Sun–Sat rows) covering a month; cells outside the month included. */
export function monthGrid(year, month1) {
  const first = iso(year, month1, 1);
  const start = addDays(first, -dow(first));
  const weeks = [];
  let cur = start;
  do {
    const row = [];
    for (let i = 0; i < 7; i++) { row.push(cur); cur = addDays(cur, 1); }
    weeks.push(row);
  } while (Number(cur.slice(5, 7)) === month1);
  return weeks;
}

export function monthKey(isoDate) {
  return isoDate.slice(0, 7);
}
