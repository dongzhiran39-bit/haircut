// Zero-dependency HTTP server: static UI + JSON/SSE API.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { app } from './src/config.js';
import { scanWallet, analyzeToken } from './src/analyze.js';
import { isAddress } from './src/solana.js';
import { sourceLabel, mode } from './src/coingecko.js';

const PUBLIC = path.join(app.root, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const big = (k, v) => (typeof v === 'bigint' ? v.toString() : v === Infinity ? 'Infinity' : v);

function sendJSON(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body, big));
}

async function serveStatic(res, pathname) {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC)) return sendJSON(res, 403, { error: 'forbidden' });
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    sendJSON(res, 404, { error: 'not found' });
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname === '/api/health') return sendJSON(res, 200, { ok: true, coingeckoMode: mode(), dataSource: sourceLabel() });

    if (url.pathname === '/api/scan') {
      const wallet = (url.searchParams.get('wallet') || '').trim();
      if (!isAddress(wallet)) return sendJSON(res, 400, { error: 'Enter a valid Solana wallet address' });
      // Server-sent events so the UI can show progress while quotes come in.
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data, big)}\n\n`);
      try {
        const report = await scanWallet(wallet, { onProgress: (message, pct) => send('progress', { message, pct }) });
        send('result', report);
      } catch (e) {
        send('fail', { error: e.message });
      }
      return res.end();
    }

    if (url.pathname === '/api/token') {
      const mint = (url.searchParams.get('mint') || '').trim();
      if (!isAddress(mint)) return sendJSON(res, 400, { error: 'Enter a valid Solana mint address' });
      const sizes = (url.searchParams.get('sizes') || '').split(',').map(Number).filter((x) => x > 0 && x < 1e9);
      return sendJSON(res, 200, await analyzeToken(mint, { sizesUsd: sizes }));
    }

    if (req.method === 'GET') return serveStatic(res, url.pathname);
    sendJSON(res, 405, { error: 'method not allowed' });
  } catch (e) {
    sendJSON(res, 502, { error: e.message });
  }
});

server.listen(app.port, () => {
  console.log(`Haircut running on http://localhost:${app.port}  (${sourceLabel()})`);
});
