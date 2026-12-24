'use strict';

const { Sheet } = require('./sheet');

// RFC 4180-style CSV parsing: quoted fields, "" escapes, CRLF or LF.
function parseCSV(text) {
  const rows = [];
  let row = [], field = '', inQuotes = false;
  const s = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field); field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(field); field = '';
      rows.push(row); row = [];
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  // Drop trailing fully-empty rows from a final newline.
  while (rows.length && rows[rows.length - 1].every(v => v === '')) rows.pop();
  return rows;
}

function escapeCSV(v) {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function toCSV(rows) {
  return rows.map(r => r.map(escapeCSV).join(',')).join('\n') + (rows.length ? '\n' : '');
}

function toMarkdown(rows) {
  if (!rows.length) return '';
  const width = Math.max(...rows.map(r => r.length));
  const pad = r => Array.from({ length: width }, (_, i) => String(r[i] ?? '').replace(/\|/g, '\\|'));
  const lines = [
    '| ' + pad(rows[0]).join(' | ') + ' |',
    '| ' + Array(width).fill('---').join(' | ') + ' |',
    ...rows.slice(1).map(r => '| ' + pad(r).join(' | ') + ' |'),
  ];
  return lines.join('\n') + '\n';
}

function sheetFromCSV(text) { return Sheet.fromRows(parseCSV(text)); }
function sheetToCSV(sheet) { return toCSV(sheet.grid()); }
function sheetToMarkdown(sheet) { return toMarkdown(sheet.grid()); }

module.exports = { parseCSV, toCSV, toMarkdown, sheetFromCSV, sheetToCSV, sheetToMarkdown };
