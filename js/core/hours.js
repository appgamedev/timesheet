// Decimal-safe hour arithmetic.
//
// Every hour value in CircuitTrack is stored as an INTEGER number of
// hundredths of an hour ("ch"). 1.59 h is stored as 159. Sums are integer
// sums, so 1.59 + 3.21 + 3.20 is exactly 800, never 7.999999.
//
// null means "no value" (missing / pending / unavailable) and is never
// treated as zero by any calculation.

const DEC_RE = /^\s*(-?)(\d*)(?:\.(\d*))?\s*$/;
const HMM_RE = /^\s*(\d+):([0-5]?\d)\s*$/;

/**
 * Parse user / spreadsheet input into hundredths of an hour.
 * Accepts numbers (1.59), decimal strings ("1.59", ".5"), and h:mm ("1:35").
 * Returns null for empty input and NaN for anything that is not a number of hours.
 */
export function toCH(input) {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return NaN;
    // Round via string to avoid binary float artefacts (e.g. 1.005).
    return toCH(numberToPlainString(input));
  }
  const s = String(input).trim();
  if (s === '') return null;
  const hm = HMM_RE.exec(s);
  if (hm) return Math.round((Number(hm[1]) * 60 + Number(hm[2])) * 100 / 60);
  const m = DEC_RE.exec(s);
  if (!m || (m[2] === '' && (m[3] === undefined || m[3] === ''))) return NaN;
  const neg = m[1] === '-';
  const whole = Number(m[2] || '0');
  const frac = (m[3] || '').padEnd(3, '0');
  let ch = whole * 100 + Number(frac.slice(0, 2));
  // Round half up on the third decimal; ignore further digits beyond rounding.
  if (Number(frac[2]) >= 5) ch += 1;
  return neg ? -ch : ch;
}

function numberToPlainString(n) {
  // toPrecision(15) strips float noise (0.1+0.2 -> 0.3) while keeping real precision.
  let s = Number(n.toPrecision(15)).toString();
  if (/e/i.test(s)) s = n.toFixed(6);
  return s;
}

/** Format hundredths as a fixed 2-decimal string. null -> fallback. */
export function fmtH(ch, fallback = '—') {
  if (ch === null || ch === undefined || Number.isNaN(ch)) return fallback;
  const neg = ch < 0;
  const a = Math.abs(ch);
  const s = `${Math.floor(a / 100)}.${String(a % 100).padStart(2, '0')}`;
  return neg ? `-${s}` : s;
}

/** Hundredths -> JS number (for charts / spreadsheets only, never for sums). */
export function chToNumber(ch) {
  return ch === null || ch === undefined ? null : ch / 100;
}

/** Milliseconds -> hundredths (1 ch = 36 seconds). Rounded once. */
export function msToCH(ms) {
  return Math.round(ms / 36000);
}

/** Sum a list of hundredths, ignoring null. Returns integer. */
export function sumCH(values) {
  let t = 0;
  for (const v of values) if (v !== null && v !== undefined && !Number.isNaN(v)) t += v;
  return t;
}

/** Format milliseconds as H:MM:SS for the timer display. */
export function fmtDuration(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Percentage helper; returns null when the base is zero or missing. */
export function pct(part, whole) {
  if (part === null || whole === null || whole === undefined || whole === 0) return null;
  return (part / whole) * 100;
}
