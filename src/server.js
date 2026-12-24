'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { Sheet } = require('./sheet');
const { sheetFromCSV, sheetToCSV, sheetToMarkdown } = require('./csv');

const PUBLIC = path.join(__dirname, '..', 'public');

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => { data += chunk; if (data.length > 2_000_000) reject(new Error('body too large')); });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function createServer() {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
        return send(res, 200, fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8'), 'text/html; charset=utf-8');
      }
      if (req.method === 'POST' && url.pathname === '/api/compute') {
        const { cells } = JSON.parse(await readBody(req) || '{}');
        const sheet = Sheet.fromJSON({ cells: cells || {} });
        const { cols, rows } = sheet.dimensions();
        const display = {};
        const { refName } = require('./sheet');
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
          const ref = refName(c, r);
          if (sheet.has(ref)) display[ref] = sheet.display(ref);
        }
        return send(res, 200, JSON.stringify({ display, stats: sheet.stats() }));
      }
      if (req.method === 'POST' && url.pathname === '/api/convert') {
        const { csv, format } = JSON.parse(await readBody(req) || '{}');
        const sheet = sheetFromCSV(csv || '');
        const out = format === 'markdown' ? sheetToMarkdown(sheet)
          : format === 'json' ? JSON.stringify(sheet.toJSON(), null, 2)
          : sheetToCSV(sheet);
        return send(res, 200, JSON.stringify({ output: out, stats: sheet.stats() }));
      }
      return send(res, 404, JSON.stringify({ error: 'not found' }));
    } catch (e) {
      return send(res, 400, JSON.stringify({ error: String(e.message || e) }));
    }
  });
}

function serve(port = 4174) {
  const server = createServer();
  return new Promise(resolve => {
    server.listen(port, '127.0.0.1', () => {
      console.log(`GR-4 studio: http://127.0.0.1:${port}/`);
      resolve(server);
    });
  });
}

module.exports = { createServer, serve };
