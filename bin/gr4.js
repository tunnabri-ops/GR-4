#!/usr/bin/env node
'use strict';
const { main } = require('../src/cli');
if (process.argv[2] === 'mcp') {
  // Run the MCP stdio server directly so stdin stays attached to it.
  require('../src/mcp');
  const readline = require('node:readline');
  const { handle } = require('../src/mcp');
  const rl = readline.createInterface({ input: process.stdin });
  rl.on('line', line => {
    if (!line.trim()) return;
    let msg; try { msg = JSON.parse(line); } catch { return; }
    const reply = handle(msg);
    if (reply) process.stdout.write(JSON.stringify(reply) + '\n');
  });
} else {
  main(process.argv.slice(2)).then(
    code => { if (code) process.exitCode = code; },
    err => { console.error(String(err.message || err)); process.exitCode = 1; }
  );
}
