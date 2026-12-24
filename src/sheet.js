'use strict';

// A small, dependency-free spreadsheet engine.
// Cells hold raw input (number, text, or a formula starting with "=").
// Formulas support arithmetic, comparisons, cell references, ranges and a
// practical set of functions. Errors use the familiar #DIV/0! style codes.

class SheetError extends Error {
  constructor(code) { super(code); this.code = code; }
}

function colToIndex(col) {
  let n = 0;
  for (const ch of col.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1; // zero-based
}
function indexToCol(i) {
  let s = '';
  i += 1;
  while (i > 0) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); }
  return s;
}
function parseRef(ref) {
  const m = /^\$?([A-Za-z]+)\$?([1-9]\d*)$/.exec(String(ref).trim());
  if (!m) throw new SheetError('#REF!');
  return { col: colToIndex(m[1]), row: parseInt(m[2], 10) - 1 };
}
function refName(col, row) { return indexToCol(col) + (row + 1); }

// ---------- tokenizer ----------
function tokenize(src) {
  const tokens = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      const m = /^\d*\.?\d+(?:[eE][+-]?\d+)?/.exec(src.slice(i));
      tokens.push({ t: 'num', v: parseFloat(m[0]) }); i += m[0].length; continue;
    }
    if (ch === '"') {
      let j = i + 1, out = '';
      while (j < src.length && src[j] !== '"') { if (src[j] === '\\' && src[j + 1]) j++; out += src[j]; j++; }
      if (j >= src.length) throw new SheetError('#VALUE!');
      tokens.push({ t: 'str', v: out }); i = j + 1; continue;
    }
    const two = src.slice(i, i + 2);
    if (['<=', '>=', '<>'].includes(two)) { tokens.push({ t: 'op', v: two }); i += 2; continue; }
    if ('+-*/%^(),:=<>'.includes(ch)) { tokens.push({ t: 'op', v: ch }); i++; continue; }
    if (/[A-Za-z_$]/.test(ch)) {
      const m = /^[A-Za-z_$][A-Za-z0-9_.$]*/.exec(src.slice(i));
      tokens.push({ t: 'word', v: m[0].toUpperCase() }); i += m[0].length; continue;
    }
    throw new SheetError('#VALUE!');
  }
  tokens.push({ t: 'end', v: null });
  return tokens;
}

// ---------- parser (recursive descent) ----------
class Parser {
  constructor(tokens, sheet, visiting) { this.toks = tokens; this.pos = 0; this.sheet = sheet; this.visiting = visiting; }
  peek() { return this.toks[this.pos]; }
  next() { return this.toks[this.pos++]; }
  expect(v) { const t = this.next(); if (t.v !== v) throw new SheetError('#VALUE!'); }

  parse() { const v = this.comparison(); if (this.peek().t !== 'end') throw new SheetError('#VALUE!'); return v; }

  comparison() {
    let left = this.additive();
    while (['=', '<>', '<', '>', '<=', '>='].includes(this.peek().v) && this.peek().t === 'op') {
      const op = this.next().v;
      const right = this.additive();
      left = compare(op, left, right);
    }
    return left;
  }
  additive() {
    let left = this.multiplicative();
    while (this.peek().v === '+' || this.peek().v === '-') {
      const op = this.next().v;
      const right = this.multiplicative();
      left = arith(op, left, right);
    }
    return left;
  }
  multiplicative() {
    let left = this.power();
    while (['*', '/', '%'].includes(this.peek().v)) {
      const op = this.next().v;
      const right = this.power();
      left = arith(op, left, right);
    }
    return left;
  }
  power() {
    let base = this.unary();
    if (this.peek().v === '^') { this.next(); base = arith('^', base, this.power()); }
    return base;
  }
  unary() {
    if (this.peek().v === '-') { this.next(); return -toNumber(this.unary()); }
    if (this.peek().v === '+') { this.next(); return toNumber(this.unary()); }
    return this.atom();
  }
  atom() {
    const t = this.next();
    if (t.t === 'num' || t.t === 'str') return t.v;
    if (t.v === '(') { const v = this.comparison(); this.expect(')'); return v; }
    if (t.t === 'word') {
      if (t.v === 'TRUE') return true;
      if (t.v === 'FALSE') return false;
      if (this.peek().v === '(') { // function call
        this.next();
        const args = [];
        if (this.peek().v !== ')') {
          args.push(this.argument());
          while (this.peek().v === ',') { this.next(); args.push(this.argument()); }
        }
        this.expect(')');
        return callFunction(t.v, args);
      }
      // cell reference, possibly a range
      if (!/^\$?[A-Z]+\$?\d+$/.test(t.v)) throw new SheetError('#NAME?');
      if (this.peek().v === ':') {
        this.next();
        const end = this.next();
        if (end.t !== 'word' || !/^\$?[A-Z]+\$?\d+$/.test(end.v)) throw new SheetError('#REF!');
        return this.sheet.rangeValues(t.v, end.v, this.visiting);
      }
      return this.sheet.cellValue(t.v, this.visiting);
    }
    throw new SheetError('#VALUE!');
  }
  argument() {
    // A range is only meaningful as a function argument.
    const save = this.pos;
    const t = this.peek();
    if (t.t === 'word' && /^\$?[A-Z]+\$?\d+$/.test(t.v) && this.toks[this.pos + 1].v === ':') {
      return this.atom();
    }
    this.pos = save;
    return this.comparison();
  }
}

function toNumber(v) {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v === null || v === undefined || v === '') return 0;
  const n = Number(v);
  if (Number.isNaN(n)) throw new SheetError('#VALUE!');
  return n;
}
function arith(op, a, b) {
  const x = toNumber(a), y = toNumber(b);
  switch (op) {
    case '+': return x + y;
    case '-': return x - y;
    case '*': return x * y;
    case '/': if (y === 0) throw new SheetError('#DIV/0!'); return x / y;
    case '%': if (y === 0) throw new SheetError('#DIV/0!'); return x % y;
    case '^': return Math.pow(x, y);
    default: throw new SheetError('#VALUE!');
  }
}
function compare(op, a, b) {
  const bothNum = typeof a === 'number' && typeof b === 'number';
  const x = bothNum ? a : String(a ?? ''), y = bothNum ? b : String(b ?? '');
  switch (op) {
    case '=': return x === y;
    case '<>': return x !== y;
    case '<': return x < y;
    case '>': return x > y;
    case '<=': return x <= y;
    case '>=': return x >= y;
    default: throw new SheetError('#VALUE!');
  }
}
function flatten(args) {
  const out = [];
  for (const a of args) { if (Array.isArray(a)) out.push(...a); else out.push(a); }
  return out;
}
function numbers(args) {
  return flatten(args).filter(v => typeof v === 'number' && Number.isFinite(v));
}
function callFunction(name, args) {
  const nums = () => numbers(args);
  switch (name) {
    case 'SUM': return nums().reduce((s, n) => s + n, 0);
    case 'AVERAGE': case 'AVG': {
      const n = nums(); if (!n.length) throw new SheetError('#DIV/0!');
      return n.reduce((s, v) => s + v, 0) / n.length;
    }
    case 'MIN': { const n = nums(); return n.length ? Math.min(...n) : 0; }
    case 'MAX': { const n = nums(); return n.length ? Math.max(...n) : 0; }
    case 'COUNT': return nums().length;
    case 'COUNTA': return flatten(args).filter(v => v !== null && v !== undefined && v !== '').length;
    case 'ROUND': {
      const d = args.length > 1 ? toNumber(args[1]) : 0;
      const f = Math.pow(10, d);
      return Math.round(toNumber(args[0]) * f) / f;
    }
    case 'ABS': return Math.abs(toNumber(args[0]));
    case 'SQRT': { const n = toNumber(args[0]); if (n < 0) throw new SheetError('#VALUE!'); return Math.sqrt(n); }
    case 'IF': return args[0] ? (args[1] ?? true) : (args[2] ?? false);
    case 'AND': return flatten(args).every(Boolean);
    case 'OR': return flatten(args).some(Boolean);
    case 'NOT': return !args[0];
    case 'CONCAT': return flatten(args).map(v => v ?? '').join('');
    case 'LEN': return String(args[0] ?? '').length;
    case 'UPPER': return String(args[0] ?? '').toUpperCase();
    case 'LOWER': return String(args[0] ?? '').toLowerCase();
    case 'MEDIAN': {
      const n = nums().sort((a, b) => a - b);
      if (!n.length) throw new SheetError('#DIV/0!');
      const mid = Math.floor(n.length / 2);
      return n.length % 2 ? n[mid] : (n[mid - 1] + n[mid]) / 2;
    }
    default: throw new SheetError('#NAME?');
  }
}

// ---------- sheet ----------
class Sheet {
  constructor() { this.cells = new Map(); } // "A1" -> raw string

  set(ref, raw) {
    const { col, row } = parseRef(ref);
    const key = refName(col, row);
    if (raw === null || raw === undefined || raw === '') this.cells.delete(key);
    else this.cells.set(key, String(raw));
    return this;
  }
  raw(ref) { const { col, row } = parseRef(ref); return this.cells.get(refName(col, row)) ?? ''; }
  has(ref) { return this.raw(ref) !== ''; }

  cellValue(ref, visiting = new Set()) {
    const { col, row } = parseRef(ref);
    const key = refName(col, row);
    const raw = this.cells.get(key);
    if (raw === undefined) return null;
    if (!raw.startsWith('=')) {
      const n = Number(raw);
      return raw.trim() !== '' && !Number.isNaN(n) ? n : raw;
    }
    if (visiting.has(key)) throw new SheetError('#CYCLE!');
    visiting.add(key);
    try {
      return new Parser(tokenize(raw.slice(1)), this, visiting).parse();
    } finally { visiting.delete(key); }
  }

  // Computed value, with errors returned as their code string.
  value(ref) {
    try { return this.cellValue(ref); }
    catch (e) { if (e instanceof SheetError) return e.code; throw e; }
  }
  display(ref) {
    const v = this.value(ref);
    if (v === null) return '';
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    if (typeof v === 'number') return formatNumber(v);
    return String(v);
  }
  rangeValues(fromRef, toRef, visiting) {
    const a = parseRef(fromRef), b = parseRef(toRef);
    const out = [];
    for (let r = Math.min(a.row, b.row); r <= Math.max(a.row, b.row); r++) {
      for (let c = Math.min(a.col, b.col); c <= Math.max(a.col, b.col); c++) {
        out.push(this.cellValue(refName(c, r), visiting));
      }
    }
    return out;
  }

  dimensions() {
    let maxCol = -1, maxRow = -1;
    for (const key of this.cells.keys()) {
      const { col, row } = parseRef(key);
      if (col > maxCol) maxCol = col;
      if (row > maxRow) maxRow = row;
    }
    return { cols: maxCol + 1, rows: maxRow + 1 };
  }

  // Rows of computed display strings, sized to the used area.
  grid() {
    const { cols, rows } = this.dimensions();
    const out = [];
    for (let r = 0; r < rows; r++) {
      const row = [];
      for (let c = 0; c < cols; c++) row.push(this.display(refName(c, r)));
      out.push(row);
    }
    return out;
  }

  sortByColumn(colLetter, { header = true, descending = false } = {}) {
    const col = colToIndex(colLetter);
    const { cols, rows } = this.dimensions();
    const start = header ? 1 : 0;
    const data = [];
    for (let r = start; r < rows; r++) {
      const row = [];
      for (let c = 0; c < cols; c++) row.push(this.raw(refName(c, r)));
      data.push(row);
    }
    const keyOf = row => {
      const probe = new Sheet();
      row.forEach((v, c) => probe.set(refName(c, 0), v));
      const v = probe.value(refName(col, 0));
      return typeof v === 'number' ? v : String(v ?? '').toLowerCase();
    };
    data.sort((a, b) => {
      const ka = keyOf(a), kb = keyOf(b);
      const cmp = typeof ka === 'number' && typeof kb === 'number' ? ka - kb : String(ka).localeCompare(String(kb));
      return descending ? -cmp : cmp;
    });
    data.forEach((row, i) => row.forEach((v, c) => this.set(refName(c, start + i), v)));
    return this;
  }

  stats() {
    const { cols, rows } = this.dimensions();
    let filled = 0, formulas = 0, numbersCount = 0, errors = 0, sum = 0;
    for (const [key, raw] of this.cells) {
      filled++;
      if (raw.startsWith('=')) formulas++;
      const v = this.value(key);
      if (typeof v === 'number') { numbersCount++; sum += v; }
      if (typeof v === 'string' && v.startsWith('#')) errors++;
    }
    return { rows, cols, filled, formulas, numbers: numbersCount, errors, sum };
  }

  toJSON() { return { cells: Object.fromEntries([...this.cells.entries()].sort()) }; }
  static fromJSON(obj) {
    const sheet = new Sheet();
    for (const [ref, raw] of Object.entries(obj.cells || {})) sheet.set(ref, raw);
    return sheet;
  }
  static fromRows(rows) {
    const sheet = new Sheet();
    rows.forEach((row, r) => row.forEach((v, c) => { if (v !== '') sheet.set(refName(c, r), v); }));
    return sheet;
  }
}

function formatNumber(n) {
  if (!Number.isFinite(n)) return '#VALUE!';
  if (Number.isInteger(n)) return String(n);
  return String(Math.round(n * 1e10) / 1e10);
}

module.exports = { Sheet, SheetError, parseRef, refName, colToIndex, indexToCol, formatNumber };
