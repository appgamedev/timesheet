// Spreadsheet read/write via ExcelJS (passed in, so tests can use the npm copy
// and the browser uses the vendored global).
import { parseCSV } from './importer.js';

/** Convert an ExcelJS cell value to {v, t}, preserving leading zeros. */
export function cellToGrid(cell) {
  let v = cell.value;
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('result' in v) v = v.result ?? null;              // formula
    else if (Array.isArray(v.richText)) v = v.richText.map(r => r.text).join('');
    else if ('text' in v) v = v.text;                     // hyperlink
    else if ('error' in v) v = null;
  }
  if (v === undefined) v = null;
  let t;
  if (v === null) t = '';
  else if (v instanceof Date) t = v.toISOString().slice(0, 10);
  else if (typeof v === 'number') {
    const fmt = cell.numFmt || '';
    // A number shown with a zero-padding format (e.g. 0000000) is a code with
    // leading zeros: rebuild the displayed text.
    if (/^0+$/.test(fmt) && Number.isInteger(v)) t = String(v).padStart(fmt.length, '0');
    else t = String(v);
  } else t = String(v);
  return { v, t };
}

/** Read an .xlsx ArrayBuffer -> [{ name, grid }] */
export async function readWorkbook(ExcelJS, buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const sheets = [];
  wb.eachSheet(ws => {
    const grid = [];
    const maxCol = ws.columnCount;
    ws.eachRow({ includeEmpty: true }, (row, rowNumber) => {
      const cells = [];
      for (let c = 1; c <= maxCol; c++) cells.push(cellToGrid(row.getCell(c)));
      grid[rowNumber - 1] = cells;
    });
    for (let i = 0; i < grid.length; i++) if (!grid[i]) grid[i] = [];
    sheets.push({ name: ws.name, grid });
  });
  return sheets;
}

export function readCSVText(text) {
  return [{ name: 'CSV', grid: parseCSV(text.replace(/^﻿/, '')) }];
}

/**
 * Build an .xlsx from sheet specs:
 * [{ name, columns:[{header, key, width, type:'text'|'hours'|'date'|'number'}], rows:[{...}], totals?:{} }]
 * Hours are passed as hundredths and written as numbers with 2 decimals.
 * Text columns (circuit numbers, DOP) are written as text so leading zeros survive.
 */
export async function buildWorkbook(ExcelJS, specs) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'CircuitTrack';
  wb.created = new Date();
  for (const spec of specs) {
    const ws = wb.addWorksheet(spec.name.slice(0, 31));
    if (spec.title) {
      ws.addRow([spec.title]).font = { bold: true, size: 14 };
      if (spec.subtitle) ws.addRow([spec.subtitle]).font = { italic: true, color: { argb: 'FF555555' } };
      ws.addRow([]);
    }
    const header = ws.addRow(spec.columns.map(c => c.header));
    header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    header.eachCell(cell => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F6CBD' } }; });
    spec.columns.forEach((c, i) => { ws.getColumn(i + 1).width = c.width || 14; });
    const addDataRow = (r, bold) => {
      const row = ws.addRow(spec.columns.map(c => toCellValue(r[c.key], c.type)));
      spec.columns.forEach((c, i) => {
        const cell = row.getCell(i + 1);
        if (c.type === 'hours') cell.numFmt = '0.00';
        if (c.type === 'text') cell.numFmt = '@';
        if (c.type === 'date') cell.numFmt = 'm/d/yyyy';
        if (c.type === 'percent') cell.numFmt = '0.0%';
      });
      if (bold) row.font = { bold: true };
    };
    for (const r of spec.rows) addDataRow(r, r.__bold);
    if (spec.totals) addDataRow(spec.totals, true);
  }
  return wb.xlsx.writeBuffer();
}

function toCellValue(v, type) {
  if (v === null || v === undefined || v === '') return null;
  if (type === 'hours') return typeof v === 'number' ? v / 100 : v;
  if (type === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const [y, m, d] = v.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  }
  if (type === 'percent' && typeof v === 'number') return v / 100;
  if (type === 'text') return String(v);
  return v;
}

/** CSV text from the same spec format (one sheet). */
export function buildCSV(spec) {
  const esc = s => {
    const str = s === null || s === undefined ? '' : String(s);
    return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const fmt = (v, type) => {
    if (v === null || v === undefined) return '';
    if (type === 'hours' && typeof v === 'number') {
      const neg = v < 0; const a = Math.abs(v);
      return `${neg ? '-' : ''}${Math.floor(a / 100)}.${String(a % 100).padStart(2, '0')}`;
    }
    // Prefix with ="..." is Excel-specific; plain text keeps leading zeros in the
    // file itself. Excel users should use the .xlsx export for zero-safe opening.
    return v;
  };
  const lines = [spec.columns.map(c => esc(c.header)).join(',')];
  for (const r of [...spec.rows, ...(spec.totals ? [spec.totals] : [])]) {
    lines.push(spec.columns.map(c => esc(fmt(r[c.key], c.type))).join(','));
  }
  return '﻿' + lines.join('\r\n') + '\r\n';
}
