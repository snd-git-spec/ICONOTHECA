#!/usr/bin/env node
/**
 * LEGACY standalone proxy + arcane-image-agent.html only.
 *
 * For the current Iconotheca (public/, shop, /api/search, themes from
 * src/config/themes.js), run:  node server.js
 *
 * This file remains for the old single-page agent if you need it.
 *
 * - Serves arcane-image-agent.html at / and assets from repo root
 * - GET /proxy?url=<encoded> — CORS proxy (JSON for APIs; see server.js for redirects)
 */

const http  = require('http');
const https = require('https');
const zlib  = require('zlib');
const urlMod = require('url');
const fs    = require('fs');
const path  = require('path');

const PORT = Number(process.env.PORT || 8000);
const ROOT = __dirname;

// All external http/https requests are proxied — this ensures CORS headers
// are always present even when upstream returns 4xx/5xx (which often strip them).

// ── MIME types ─────────────────────────────────────────────────────────
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'text/javascript; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif':  'image/gif',
  '.ico':  'image/x-icon',
  '.svg':  'image/svg+xml',
  '.woff2':'font/woff2',
  '.woff': 'font/woff',
};

// ── Per-host concurrency gate ──────────────────────────────────────────
// Caps simultaneous upstream connections to rate-sensitive hosts so we
// never fire 20+ parallel requests at upload.wikimedia.org and trigger 429s.
const HOST_CONCURRENCY = { 'upload.wikimedia.org': 4 };
const hostActive = {};
const hostQueue  = {};

function withHostGate(hostname, work) {
  const limit = HOST_CONCURRENCY[hostname];
  if (!limit) { work(function(){}); return; }
  if (hostActive[hostname] == null) hostActive[hostname] = 0;
  if (!hostQueue[hostname])  hostQueue[hostname]  = [];

  function tryRun() {
    if (hostActive[hostname] < limit) {
      hostActive[hostname]++;
      work(function release() {
        hostActive[hostname]--;
        if (hostQueue[hostname].length) hostQueue[hostname].shift()();
      });
    } else {
      hostQueue[hostname].push(tryRun);
    }
  }
  tryRun();
}

// ── Helpers ────────────────────────────────────────────────────────────
function jsonResponse(res, body) {
  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function serveStatic(req, res) {
  let reqPath = urlMod.parse(req.url).pathname || '/';
  if (reqPath === '/') reqPath = '/arcane-image-agent.html';

  const filePath = path.join(ROOT, reqPath.replace(/^\/+/, ''));
  // Simple path-traversal guard
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403); res.end(); return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found: ' + reqPath);
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

function proxyRequest(req, res) {
  const parsed = urlMod.parse(req.url, true);
  const target = parsed.query.url;

  if (!target) return jsonResponse(res, '{}');

  let targetUrl;
  try { targetUrl = new URL(target); } catch { return jsonResponse(res, '{}'); }

  // Block requests back to localhost (SSRF guard)
  const host = targetUrl.hostname;
  if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host === '::1') {
    return jsonResponse(res, '{}');
  }

  const lib = targetUrl.protocol === 'https:' ? https : http;

  const options = {
    hostname: targetUrl.hostname,
    port:     targetUrl.port || (targetUrl.protocol === 'https:' ? 443 : 80),
    path:     targetUrl.pathname + (targetUrl.search || ''),
    method:   'GET',
    rejectUnauthorized: false,
    headers: {
      'User-Agent':      'Mozilla/5.0 (compatible; IconothecaProxy/1.0)',
      'Accept':          'application/json, image/*, */*;q=0.8',
      'Accept-Encoding': 'gzip, deflate, br',
      'Referer':         targetUrl.origin + '/',
    },
    timeout: 20000,
  };

  let responded = false;
  function once(body) {
    if (responded) return;
    responded = true;
    jsonResponse(res, body);
  }
  function onceImage(ct, body) {
    if (responded) return;
    responded = true;
    res.writeHead(200, {
      'Content-Type': ct,
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=3600',
    });
    res.end(body);
  }

  // Fire a single upstream attempt; calls release() when done (gate accounting).
  // retryOnce=true means a 429 will wait 3s then retry with retryOnce=false.
  function attempt(release, retryOnce) {
    const upstream = lib.request(options, (upRes) => {
      // On 429: release the gate slot, wait, then re-enter the gate for one retry
      if (upRes.statusCode === 429 && retryOnce) {
        upRes.resume(); // drain body so socket is freed
        release();
        const retryAfter = parseInt(upRes.headers['retry-after'] || '3', 10);
        const wait = Math.min(Math.max(retryAfter, 3), 10) * 1000;
        console.warn('[proxy] 429 from', host, '— retrying in', wait / 1000, 's');
        setTimeout(() => {
          withHostGate(host, (rel2) => attempt(rel2, false));
        }, wait);
        return;
      }

      const encoding = upRes.headers['content-encoding'] || '';
      const chunks = [];
      let stream = upRes;
      if (encoding === 'gzip')    stream = upRes.pipe(zlib.createGunzip());
      else if (encoding === 'deflate') stream = upRes.pipe(zlib.createInflate());
      else if (encoding === 'br') stream = upRes.pipe(zlib.createBrotliDecompress());

      stream.on('data', (c) => chunks.push(c));
      stream.on('end', () => {
        release();
        const body = Buffer.concat(chunks);
        const ct = (upRes.headers['content-type'] || '').toLowerCase();
        if (ct.startsWith('image/') || ct.startsWith('video/') || ct.startsWith('font/')) {
          onceImage(ct, body); return;
        }
        const raw = body.toString('utf-8');
        let out = '{}';
        try { JSON.parse(raw); out = raw; } catch {}
        once(out);
      });
      stream.on('error', () => { release(); once('{}'); });
    });

    upstream.on('timeout', () => { upstream.destroy(); release(); once('{}'); });
    upstream.on('error', (e) => {
      console.warn('[proxy] upstream error:', host, e.message);
      release(); once('{}');
    });
    upstream.end();
  }

  withHostGate(host, (release) => attempt(release, true));
}

// ── Server ─────────────────────────────────────────────────────────────
const server = http.createServer((req, res) => {
  // CORS preflight
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin':  '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    return res.end();
  }

  const pathname = urlMod.parse(req.url).pathname;

  if (pathname === '/proxy') {
    return proxyRequest(req, res);
  }

  serveStatic(req, res);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('');
  console.log('  ╔══════════════════════════════════════════╗');
  console.log('  ║   Iconotheca is running!                 ║');
  console.log('  ║   http://localhost:' + PORT + '                  ║');
  console.log('  ╚══════════════════════════════════════════╝');
  console.log('');
  console.log('  Press Ctrl+C to stop.');
  console.log('');
});
