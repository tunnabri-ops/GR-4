'use strict';

const fs = require('node:fs');
const { Sheet } = require('./sheet');
const { sheetFromCSV, sheetToCSV, sheetToMarkdown } = require('./csv');

const HELP = `GR-4 — a minimal spreadsheet that lives in one folder

Usage:
  gr4 eval --set A1=2 --set A2='=A1*3' [--get A2]   Evaluate cells (prints JSON)
  gr4 calc <file.csv>                               Print the sheet with formulas computed (CSV)
  gr4 md <file.csv>                                 Print the sheet as a Markdown table
  gr4 stats <file.csv>                              Print sheet statistics (JSON)
  gr4 sort <file.csv> --by B [--desc] [--no-header] Sort rows by a column, print CSV
  gr4 serve [--port 4174]                           Start the local web studio (127.0.0.1)
  gr4 mcp                                           Start the MCP stdio server
  gr4 --help                                        This help
`;

function parseArgs(argv) {
  const out = { _: [], set: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--set') out.set.push(argv[++i]);
    else if (a === '--get') out.get = argv[++i];
    else if (a === '--by') out.by = argv[++i];
    else if (a === '--port') out.port = parseInt(argv[++i], 10);
    else if (a === '--desc') out.desc = true;
    else if (a === '--no-header') out.noHeader = true;
    else out._.push(a);
  }
  return out;
}

function loadSheet(file) {
  if (!file) throw new Error('missing CSV file argument');
  return sheetFromCSV(fs.readFileSync(file, 'utf8'));
}

async function main(argv) {
  const args = parseArgs(argv);
  const cmd = args._[0];
  if (!cmd || cmd === '--help' || cmd === '-h') { process.stdout.write(HELP); return 0; }

  if (cmd === 'eval') {
    const sheet = new Sheet();
    for (const pair of args.set) {
      const eq = pair.indexOf('=');
      if (eq < 1) throw new Error(`--set expects REF=value, got: ${pair}`);
      sheet.set(pair.slice(0, eq), pair.slice(eq + 1));
    }
    if (args.get) { console.log(sheet.display(args.get)); return 0; }
    const display = {};
    for (const pair of args.set) {
      const ref = pair.slice(0, pair.indexOf('=')).toUpperCase();
      display[ref] = sheet.display(ref);
    }
    console.log(JSON.stringify({ display, stats: sheet.stats() }, null, 2));
    return 0;
  }
  if (cmd === 'calc') { process.stdout.write(sheetToCSV(loadSheet(args._[1]))); return 0; }
  if (cmd === 'md') { process.stdout.write(sheetToMarkdown(loadSheet(args._[1]))); return 0; }
  if (cmd === 'stats') { console.log(JSON.stringify(loadSheet(args._[1]).stats(), null, 2)); return 0; }
  if (cmd === 'sort') {
    if (!args.by) throw new Error('sort needs --by <column letter>');
    const sheet = loadSheet(args._[1]);
    sheet.sortByColumn(args.by, { header: !args.noHeader, descending: !!args.desc });
    process.stdout.write(sheetToCSV(sheet));
    return 0;
  }
  if (cmd === 'serve') { await require('./server').serve(args.port || 4174); return 0; }
  if (cmd === 'mcp') throw new Error('run the MCP server via: node bin/gr4.js mcp');
  throw new Error(`unknown command: ${cmd}\n\n${HELP}`);
}

module.exports = { main, parseArgs, HELP };
