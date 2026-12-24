'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { Sheet, parseRef, refName } = require('../src/sheet');
const { parseCSV, toCSV, toMarkdown, sheetFromCSV, sheetToCSV, sheetToMarkdown } = require('../src/csv');
const { callTool, handle } = require('../src/mcp');
const { createServer } = require('../src/server');

function sheet(cells) { return Sheet.fromJSON({ cells }); }

test('cell references round-trip, including AA', () => {
  assert.deepStrictEqual(parseRef('B3'), { col: 1, row: 2 });
  assert.strictEqual(refName(26, 0), 'AA1');
  assert.deepStrictEqual(parseRef('$AA$10'), { col: 26, row: 9 });
});

test('plain values: numbers stay numeric, text stays text', () => {
  const s = sheet({ A1: '42', A2: 'hello', A3: '3.5' });
  assert.strictEqual(s.value('A1'), 42);
  assert.strictEqual(s.value('A2'), 'hello');
  assert.strictEqual(s.display('A3'), '3.5');
  assert.strictEqual(s.display('Z9'), '');
});

test('arithmetic with precedence and parentheses', () => {
  const s = sheet({ A1: '=2+3*4', A2: '=(2+3)*4', A3: '=2^10', A4: '=10%3', A5: '=-5+2' });
  assert.strictEqual(s.value('A1'), 14);
  assert.strictEqual(s.value('A2'), 20);
  assert.strictEqual(s.value('A3'), 1024);
  assert.strictEqual(s.value('A4'), 1);
  assert.strictEqual(s.value('A5'), -3);
});

test('cell references chain', () => {
  const s = sheet({ A1: '2', A2: '=A1*3', A3: '=A2+A1' });
  assert.strictEqual(s.value('A3'), 8);
});

test('SUM / AVERAGE / MIN / MAX / COUNT over a range', () => {
  const s = sheet({ A1: '10', A2: '20', A3: '30', B1: '=SUM(A1:A3)', B2: '=AVERAGE(A1:A3)', B3: '=MIN(A1:A3)', B4: '=MAX(A1:A3)', B5: '=COUNT(A1:A3)' });
  assert.strictEqual(s.value('B1'), 60);
  assert.strictEqual(s.value('B2'), 20);
  assert.strictEqual(s.value('B3'), 10);
  assert.strictEqual(s.value('B4'), 30);
  assert.strictEqual(s.value('B5'), 3);
});

test('two-dimensional ranges and mixed arguments', () => {
  const s = sheet({ A1: '1', B1: '2', A2: '3', B2: '4', C1: '=SUM(A1:B2, 100)' });
  assert.strictEqual(s.value('C1'), 110);
});

test('text in a range is ignored by SUM but counted by COUNTA', () => {
  const s = sheet({ A1: 'x', A2: '5', B1: '=SUM(A1:A2)', B2: '=COUNTA(A1:A2)', B3: '=COUNT(A1:A2)' });
  assert.strictEqual(s.value('B1'), 5);
  assert.strictEqual(s.value('B2'), 2);
  assert.strictEqual(s.value('B3'), 1);
});

test('IF with comparisons and text results', () => {
  const s = sheet({ A1: '15', B1: '=IF(A1>10,"big","small")', B2: '=IF(A1<=10,"big","small")', B3: '=A1=15', B4: '=A1<>15' });
  assert.strictEqual(s.value('B1'), 'big');
  assert.strictEqual(s.value('B2'), 'small');
  assert.strictEqual(s.display('B3'), 'TRUE');
  assert.strictEqual(s.display('B4'), 'FALSE');
});

test('ROUND, ABS, SQRT, MEDIAN', () => {
  const s = sheet({ A1: '=ROUND(3.14159,2)', A2: '=ABS(-7)', A3: '=SQRT(81)', A4: '=MEDIAN(1,9,5)' });
  assert.strictEqual(s.value('A1'), 3.14);
  assert.strictEqual(s.value('A2'), 7);
  assert.strictEqual(s.value('A3'), 9);
  assert.strictEqual(s.value('A4'), 5);
});

test('CONCAT, LEN, UPPER, LOWER', () => {
  const s = sheet({ A1: 'Ada', B1: '=CONCAT("Hi ",A1,"!")', B2: '=LEN(A1)', B3: '=UPPER(A1)', B4: '=LOWER("ABC")' });
  assert.strictEqual(s.value('B1'), 'Hi Ada!');
  assert.strictEqual(s.value('B2'), 3);
  assert.strictEqual(s.value('B3'), 'ADA');
  assert.strictEqual(s.value('B4'), 'abc');
});

test('AND / OR / NOT', () => {
  const s = sheet({ A1: '=AND(TRUE,1=1)', A2: '=OR(FALSE,1=2)', A3: '=NOT(FALSE)' });
  assert.strictEqual(s.display('A1'), 'TRUE');
  assert.strictEqual(s.display('A2'), 'FALSE');
  assert.strictEqual(s.display('A3'), 'TRUE');
});

test('errors: division by zero, unknown function, bad value', () => {
  const s = sheet({ A1: '=1/0', A2: '=NOPE(1)', A3: '="x"+1', A4: '=AVERAGE(B1:B2)' });
  assert.strictEqual(s.display('A1'), '#DIV/0!');
  assert.strictEqual(s.display('A2'), '#NAME?');
  assert.strictEqual(s.display('A3'), '#VALUE!');
  assert.strictEqual(s.display('A4'), '#DIV/0!');
});

test('circular references report #CYCLE! instead of hanging', () => {
  const s = sheet({ A1: '=B1+1', B1: '=A1+1' });
  assert.strictEqual(s.display('A1'), '#CYCLE!');
  assert.strictEqual(s.display('B1'), '#CYCLE!');
});

test('empty cells count as 0 in arithmetic', () => {
  const s = sheet({ A1: '=B9+5' });
  assert.strictEqual(s.value('A1'), 5);
});

test('CSV parsing handles quotes, commas and CRLF', () => {
  const rows = parseCSV('name,note\r\n"Ada, A.","said ""hi"""\r\nBob,plain\n');
  assert.deepStrictEqual(rows, [['name', 'note'], ['Ada, A.', 'said "hi"'], ['Bob', 'plain']]);
});

test('CSV round-trip preserves tricky fields', () => {
  const rows = [['a,b', 'c"d'], ['line\nbreak', 'plain']];
  assert.deepStrictEqual(parseCSV(toCSV(rows)), rows);
});

test('CSV sheet computes formulas on export', () => {
  const s = sheetFromCSV('Item,Qty,Price,Total\nPen,10,1.2,=B2*C2\nBag,1,25,=B3*C3\n');
  assert.strictEqual(s.display('D2'), '12');
  assert.ok(sheetToCSV(s).includes('Pen,10,1.2,12'));
});

test('Markdown export escapes pipes and pads rows', () => {
  const md = toMarkdown([['A', 'B'], ['x|y']]);
  assert.ok(md.includes('| A | B |'));
  assert.ok(md.includes('x\\|y'));
  assert.ok(sheetToMarkdown(sheetFromCSV('A,B\n1,=A2*2\n')).includes('| 1 | 2 |'));
});

test('sortByColumn sorts numerically and keeps the header', () => {
  const s = sheetFromCSV('Name,Score\nAda,30\nBob,5\nCid,12\n');
  s.sortByColumn('B');
  assert.deepStrictEqual(s.grid().map(r => r[0]), ['Name', 'Bob', 'Cid', 'Ada']);
  s.sortByColumn('B', { descending: true });
  assert.deepStrictEqual(s.grid().map(r => r[0]), ['Name', 'Ada', 'Cid', 'Bob']);
});

test('stats counts formulas, numbers, errors and sum', () => {
  const s = sheet({ A1: '10', A2: '=A1*2', A3: '=1/0', B1: 'text' });
  const st = s.stats();
  assert.strictEqual(st.filled, 4);
  assert.strictEqual(st.formulas, 2);
  assert.strictEqual(st.errors, 1);
  assert.strictEqual(st.sum, 30);
});

test('JSON save/load round-trips raw formulas', () => {
  const s = sheet({ A1: '2', B1: '=A1*7' });
  const back = Sheet.fromJSON(JSON.parse(JSON.stringify(s.toJSON())));
  assert.strictEqual(back.raw('B1'), '=A1*7');
  assert.strictEqual(back.value('B1'), 14);
});

test('MCP tools evaluate and convert', () => {
  const out = callTool('evaluate_sheet', { cells: { A1: '3', A2: '=A1*A1' } });
  assert.strictEqual(out.display.A2, '9');
  assert.ok(callTool('csv_convert', { csv: 'A,B\n1,2\n', format: 'markdown' }).output.includes('| A | B |'));
  assert.strictEqual(callTool('sheet_stats', { csv: 'A\n5\n' }).sum, 5);
  const list = handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.strictEqual(list.result.tools.length, 3);
});

test('CLI eval and calc work end to end', () => {
  const bin = path.join(__dirname, '..', 'bin', 'gr4.js');
  const out = execFileSync(process.execPath, [bin, 'eval', '--set', 'A1=6', '--set', 'A2==A1*7', '--get', 'A2'], { encoding: 'utf8' });
  assert.strictEqual(out.trim(), '42');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gr4-'));
  const file = path.join(tmp, 'sheet.csv');
  fs.writeFileSync(file, 'Item,Total\nPen,=2*3\n');
  const csv = execFileSync(process.execPath, [bin, 'calc', file], { encoding: 'utf8' });
  assert.ok(csv.includes('Pen,6'));
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('web studio server serves the page and computes', async () => {
  const server = createServer();
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const page = await (await fetch(base + '/')).text();
    assert.ok(page.includes('GR-4'));
    const res = await fetch(base + '/api/compute', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cells: { A1: '4', A2: '=SUM(A1:A1)+1' } }),
    });
    const data = await res.json();
    assert.strictEqual(data.display.A2, '5');
  } finally {
    await new Promise(r => server.close(r));
  }
});
