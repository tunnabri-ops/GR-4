'use strict';

// Minimal MCP stdio server (newline-delimited JSON-RPC 2.0), zero dependencies.
const readline = require('node:readline');
const { Sheet } = require('./sheet');
const { sheetFromCSV, sheetToCSV, sheetToMarkdown } = require('./csv');

const TOOLS = [
  {
    name: 'evaluate_sheet',
    description: 'Evaluate a sheet given as a map of cell references to raw values or formulas (e.g. {"A1":"2","A2":"=A1*3"}). Returns computed display values and stats.',
    inputSchema: { type: 'object', properties: { cells: { type: 'object' } }, required: ['cells'] },
  },
  {
    name: 'csv_convert',
    description: 'Parse CSV text (formulas in cells are evaluated) and return it as computed CSV, a Markdown table, or JSON.',
    inputSchema: {
      type: 'object',
      properties: { csv: { type: 'string' }, format: { type: 'string', enum: ['csv', 'markdown', 'json'] } },
      required: ['csv'],
    },
  },
  {
    name: 'sheet_stats',
    description: 'Return row/column counts, filled cells, formula count, numeric count, error count and numeric sum for a CSV sheet.',
    inputSchema: { type: 'object', properties: { csv: { type: 'string' } }, required: ['csv'] },
  },
];

function callTool(name, args = {}) {
  if (name === 'evaluate_sheet') {
    const sheet = Sheet.fromJSON({ cells: args.cells || {} });
    const display = {};
    for (const ref of Object.keys(args.cells || {})) display[ref.toUpperCase()] = sheet.display(ref);
    return { display, stats: sheet.stats() };
  }
  if (name === 'csv_convert') {
    const sheet = sheetFromCSV(args.csv || '');
    const format = args.format || 'markdown';
    return { output: format === 'json' ? JSON.stringify(sheet.toJSON()) : format === 'csv' ? sheetToCSV(sheet) : sheetToMarkdown(sheet) };
  }
  if (name === 'sheet_stats') return sheetFromCSV(args.csv || '').stats();
  throw new Error(`unknown tool: ${name}`);
}

function handle(msg) {
  const { id, method, params } = msg;
  if (method === 'initialize') {
    return { jsonrpc: '2.0', id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'gr-4', version: '1.0.0' } } };
  }
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
  if (method === 'tools/call') {
    try {
      const result = callTool(params.name, params.arguments);
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] } };
    } catch (e) {
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: String(e.message || e) }], isError: true } };
    }
  }
  if (id === undefined) return null; // notification
  return { jsonrpc: '2.0', id, error: { code: -32601, message: `method not found: ${method}` } };
}

function main() {
  const rl = readline.createInterface({ input: process.stdin });
  rl.on('line', line => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    const reply = handle(msg);
    if (reply) process.stdout.write(JSON.stringify(reply) + '\n');
  });
}

if (require.main === module) main();
module.exports = { handle, callTool, TOOLS };
