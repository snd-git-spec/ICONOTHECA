#!/usr/bin/env node
'use strict';

/**
 * Iconothica backend server
 *
 * Routes:
 *   GET  /                     → serves public/index.html
 *   GET  /api/search           → runs doSearch server-side, returns JSON
 *   GET  /api/search/stream    → SSE; `done` includes clientDisconnected (true if client closed before completion)
 *                                Deploy behind nginx: set proxy_read_timeout above the longest search (this server uses requestTimeout=0).
 *   GET  /api/mosaic/next?exclude=fp1,fp2,... → random image; optional URL fingerprints to skip repeats
 *   GET  /api/mosaic/batch?n=40&exclude=...&fresh=1&slot=0 → many random images (parallel server-side)
 *   GET  /api/mosaic/stream?n=24&exclude=...&fresh=1&slot=0 → SSE; emits {kind:'work', work} then {kind:'done'}
 *   GET  /api/mosaic/random-term → { themeKey, term, label } from full merged theme pools (browser helpers)
 *   GET  /api/slideshow/next   → same as /api/mosaic/next (legacy alias)
 *   GET  /api/themes           → returns theme catalogue for UI dropdowns
 *   GET  /proxy?url=<encoded>  → CORS proxy for image URLs (optional ICONOTHECA_PROXY_ALLOWLIST host allowlist)
 *   GET  /health               → { status, uptimeSec } liveness
 *   GET  /health/ready         → { status, ready, uptimeSec } (same process check; extend for deps if needed)
 *   GET  /api/shop             → Etsy shop listings (cached JSON)
 *   GET  /*                    → serves static files from public/
 *
 * Usage: node server.js
 *        then open http://localhost:8000
 */

const http   = require('http');
const https  = require('https');
const zlib   = require('zlib');
const urlMod = require('url');
const fs     = require('fs');
const path   = require('path');

const PORT   = Number(process.env.PORT || 8000);
const PUBLIC = path.join(__dirname, 'public');

const log = require('./src/server-log');
const {
  parseProxyAllowlistFromEnv,
  maxProxyBytesFromEnv,
  isHostnameAllowedByProxyAllowlist,
} = require('./src/proxy-policy');

/** Normalised image URL fingerprints from the client session (cross-search dedup). */
/** Discover infinite scroll sends many prior-image keys; keep above max grid cap (888). */
const MAX_EXCLUDE_FINGERPRINTS = 960;
function parseExcludeFingerprints(qs) {
  const ex = qs.exclude;
  if (ex == null || ex === '') return new Set();
  const raw = Array.isArray(ex) ? ex.join(',') : String(ex);
  let parts = raw.split(',').map((p) => String(p).trim()).filter(Boolean);
  if (parts.length > MAX_EXCLUDE_FINGERPRINTS) {
    parts = parts.slice(parts.length - MAX_EXCLUDE_FINGERPRINTS);
  }
  const out = new Set();
  for (let i = 0; i < parts.length && out.size < MAX_EXCLUDE_FINGERPRINTS; i++) {
    let t = parts[i];
    try {
      t = decodeURIComponent(t.replace(/\+/g, ' '));
    } catch (e) {
      /* keep t */
    }
    if (t.length > 0 && t.length <= 130) out.add(t);
  }
  return out;
}

// Load repo-root .env into process.env (no extra dependency; does not override existing env)
(function loadDotEnv() {
  try {
    const p = path.join(__dirname, '.env');
    if (!fs.existsSync(p)) return;
    const text = fs.readFileSync(p, 'utf8');
    for (const line of text.split('\n')) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const eq = t.indexOf('=');
      if (eq < 1) continue;
      const key = t.slice(0, eq).trim();
      let val = t.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'")))
        val = val.slice(1, -1);
      if (key && process.env[key] === undefined) process.env[key] = val;
    }
  } catch (e) {
    console.warn('[env] could not load .env:', e.message);
  }
})();

// ── Lazy-load search module (allows themes/sources to load once) ──────────────
let _search = null;
function getSearch() {
  if (!_search) _search = require('./src/search');
  return _search;
}

const { THEMES } = require('./src/config/themes');

// ── MIME map ──────────────────────────────────────────────────────────────────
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

// ── Per-host concurrency gate ─────────────────────────────────────────────────
const HOST_CONCURRENCY = { 'upload.wikimedia.org': 10, 'api.europeana.eu': 8 };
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

// ── Response helpers ──────────────────────────────────────────────────────────
function cors(res) {
  res.setHeader('Access-Control-Allow-Origin',  '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function jsonOk(res, data) {
  cors(res);
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(typeof data === 'string' ? data : JSON.stringify(data));
}

function jsonErr(res, code, msg) {
  cors(res);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ error: msg }));
}

function handleHealth(res, readyProbe) {
  cors(res);
  const payload = {
    status: 'ok',
    uptimeSec: Math.floor(process.uptime()),
  };
  if (readyProbe) payload.ready = true;
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache, no-store' });
  res.end(JSON.stringify(payload));
}

// ── Static file serving ───────────────────────────────────────────────────────
function serveStatic(req, res) {
  let reqPath = urlMod.parse(req.url).pathname || '/';
  if (reqPath === '/') reqPath = '/index.html';

  if (reqPath === '/favicon.ico') {
    const favPng = path.join(PUBLIC, 'logo.png');
    fs.readFile(favPng, (err, data) => {
      cors(res);
      if (err) {
        res.writeHead(204, { 'Cache-Control': 'public, max-age=3600' });
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
      res.end(data);
    });
    return;
  }

  const filePath = path.join(PUBLIC, reqPath.replace(/^\/+/, ''));
  if (!filePath.startsWith(PUBLIC)) { res.writeHead(403); res.end(); return; }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found: ' + reqPath);
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    cors(res);
    const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream' };
    // Avoid stale Discover UI after deploy (index.html is fully inlined).
    if (ext === '.html' || ext === '.htm') {
      headers['Cache-Control'] = 'no-store, no-cache, must-revalidate';
      headers['Pragma'] = 'no-cache';
    }
    res.writeHead(200, headers);
    res.end(data);
  });
}

// ── /proxy route ──────────────────────────────────────────────────────────────
/** Walk Europeana thumbnail JSON for any https URL that looks like an image or CDN. */
function pickImageUrlFromEuropeanaJson(obj, depth) {
  if (depth > 14) return null;
  if (typeof obj === 'string') {
    if (/^https?:\/\//i.test(obj) && (/\.(jpe?g|png|gif|webp|tif|svg)(\?|$)/i.test(obj) || /europeana\.eu|amazonaws\.com|cloudfront/i.test(obj)))
      return obj;
    return null;
  }
  if (obj && typeof obj === 'object') {
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) {
        const r = pickImageUrlFromEuropeanaJson(obj[i], depth + 1);
        if (r) return r;
      }
      return null;
    }
    const keys = ['url', 'URL', 'thumbnail', 'imageUrl', 'src', 'href', 'location', 'value'];
    for (let k = 0; k < keys.length; k++) {
      if (typeof obj[keys[k]] === 'string') {
        const r = pickImageUrlFromEuropeanaJson(obj[keys[k]], depth + 1);
        if (r) return r;
      }
    }
    for (const v of Object.values(obj)) {
      const r = pickImageUrlFromEuropeanaJson(v, depth + 1);
      if (r) return r;
    }
  }
  return null;
}

function handleProxy(req, res) {
  const parsed = urlMod.parse(req.url, true);
  const target = parsed.query.url;
  if (!target) return jsonOk(res, '{}');

  let targetUrl;
  try { targetUrl = new URL(target); } catch { return jsonOk(res, '{}'); }

  const BLOCKED = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1']);
  if (BLOCKED.has(targetUrl.hostname)) return jsonOk(res, '{}');

  const allowlist = parseProxyAllowlistFromEnv();
  if (!isHostnameAllowedByProxyAllowlist(targetUrl.hostname, allowlist)) {
    log.warn('proxy_host_denied', { hostname: targetUrl.hostname });
    return jsonErr(res, 403, 'forbidden');
  }

  const maxProxyBytes = maxProxyBytesFromEnv();

  // Keep the original URL so we can redirect to it if we can't serve an image
  const originalTarget = target;

  let responded = false;
  function onceRedirect() {
    // Non-image content: redirect to the original URL so the browser can handle it
    // (takes user to the museum page rather than showing empty JSON)
    if (responded) return; responded = true;
    cors(res);
    res.writeHead(302, { 'Location': originalTarget, 'Cache-Control': 'no-store' });
    res.end();
  }
  function onceImage(ct, body) {
    if (responded) return; responded = true;
    cors(res);
    res.writeHead(200, { 'Content-Type': ct, 'Cache-Control': 'public, max-age=3600' });
    res.end(body);
  }

  function fetchUrl(url, redirectsLeft, retryOnce) {
    if (BLOCKED.has(url.hostname)) {
      if (!responded) { responded = true; jsonOk(res, '{}'); }
      return;
    }
    if (!isHostnameAllowedByProxyAllowlist(url.hostname, allowlist)) {
      log.warn('proxy_redirect_host_denied', { hostname: url.hostname });
      if (!responded) { responded = true; jsonErr(res, 403, 'forbidden'); }
      return;
    }

    const lib = url.protocol === 'https:' ? https : http;
    const isEuThumb = url.hostname === 'api.europeana.eu' && /thumbnail/i.test(url.pathname + (url.search || ''));
    const browserLikeUa = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0';
    const isWmfImage =
      url.hostname === 'upload.wikimedia.org'
      || (url.hostname === 'commons.wikimedia.org' && /special:filepath/i.test(url.pathname));
    const isNgLondonIiif = url.hostname === 'media.ng-london.org.uk';
    const useBrowserFetch = isEuThumb || isWmfImage || isNgLondonIiif;
    const options = {
      hostname: url.hostname,
      port:     url.port || (url.protocol === 'https:' ? 443 : 80),
      path:     url.pathname + (url.search || ''),
      method:   'GET',
      rejectUnauthorized: false,
      headers: {
        'User-Agent': useBrowserFetch ? browserLikeUa : 'Mozilla/5.0 (compatible; IconoticaProxy/1.0)',
        'Accept': useBrowserFetch
          ? 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
          : 'application/json, image/*, */*;q=0.8',
        'Accept-Encoding': 'gzip, deflate, br',
        'Referer': isWmfImage ? 'https://commons.wikimedia.org/' : (isNgLondonIiif ? 'https://www.nationalgallery.org.uk/' : (url.origin + '/')),
      },
      timeout: 20000,
    };

    withHostGate(url.hostname, (release) => {
      const upstream = lib.request(options, (upRes) => {
        // Follow redirects (301/302/303/307/308)
        if ([301,302,303,307,308].includes(upRes.statusCode) && upRes.headers.location && redirectsLeft > 0) {
          upRes.resume();
          release();
          let nextUrl;
          try { nextUrl = new URL(upRes.headers.location, url.href); } catch { return onceRedirect(); }
          if (!isHostnameAllowedByProxyAllowlist(nextUrl.hostname, allowlist)) {
            log.warn('proxy_redirect_host_denied', { hostname: nextUrl.hostname });
            release();
            if (!responded) { responded = true; jsonErr(res, 403, 'forbidden'); }
            return;
          }
          return fetchUrl(nextUrl, redirectsLeft - 1, retryOnce);
        }
        if (upRes.statusCode === 429 && retryOnce) {
          upRes.resume();
          release();
          const wait = Math.min(Math.max(parseInt(upRes.headers['retry-after'] || '3', 10), 3), 10) * 1000;
          log.warn('proxy_429_retry', { hostname: url.hostname, waitSec: wait / 1000 });
          setTimeout(() => fetchUrl(url, redirectsLeft, false), wait);
          return;
        }
        const encoding = upRes.headers['content-encoding'] || '';
        const chunks = [];
        let stream = upRes;
        if (encoding === 'gzip')    stream = upRes.pipe(zlib.createGunzip());
        else if (encoding === 'deflate') stream = upRes.pipe(zlib.createInflate());
        else if (encoding === 'br') stream = upRes.pipe(zlib.createBrotliDecompress());
        let received = 0;
        stream.on('data', (c) => {
          received += c.length;
          if (received > maxProxyBytes) {
            log.warn('proxy_response_too_large', { hostname: url.hostname, maxBytes: maxProxyBytes });
            try { stream.destroy(); } catch (e) {}
            try { upRes.destroy(); } catch (e2) {}
            release();
            if (!responded) { responded = true; jsonErr(res, 413, 'payload too large'); }
            return;
          }
          chunks.push(c);
        });
        stream.on('end', () => {
          release();
          const body = Buffer.concat(chunks);
          const ct = (upRes.headers['content-type'] || '').toLowerCase();
          if (ct.startsWith('image/') || ct.startsWith('video/') || ct.startsWith('font/')) {
            onceImage(ct, body); return;
          }
          // Europeana thumbnail-by-url.json often returns JSON with a nested image URL (or 200 JSON when Accept was wrong).
          if (upRes.statusCode === 200 && body.length && body.length < 65536 && (ct.includes('json') || body[0] === 0x7b)) {
            try {
              const json = JSON.parse(body.toString('utf8'));
              let next = json.url || json.URL || (json.thumbnail && typeof json.thumbnail === 'string' ? json.thumbnail : null);
              if (!next) next = pickImageUrlFromEuropeanaJson(json);
              if (typeof next === 'string' && /^https?:\/\//i.test(next) && redirectsLeft > 0) {
                return fetchUrl(new URL(next), redirectsLeft - 1, retryOnce);
              }
            } catch (e) { /* fall through */ }
          }
          // Non-image response: redirect the browser to the original URL
          // (user lands on the museum page rather than seeing empty JSON)
          onceRedirect();
        });
        stream.on('error', () => { release(); onceRedirect(); });
      });
      upstream.on('timeout', () => { upstream.destroy(); release(); onceRedirect(); });
      upstream.on('error', (e) => { log.warn('proxy_upstream_error', { hostname: url.hostname, err: String(e && e.message) }); release(); onceRedirect(); });
      upstream.end();
    });
  }

  fetchUrl(targetUrl, 5, true);
}

// ── /api/shop — Etsy listings (cached) ────────────────────────────────────────
async function handleShopApi(res) {
  const { getShopListings } = require('./src/etsy-shop');
  const data = await getShopListings();
  cors(res);
  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'public, max-age=60',
  });
  res.end(JSON.stringify(data));
}

// ── /api/themes route ─────────────────────────────────────────────────────────
function handleThemes(res) {
  const out = Object.entries(THEMES).map(([key, val]) => ({
    key,
    label: val.label,
    group: val.group || null,
  }));
  jsonOk(res, out);
}

/** Coerce `source` query param to a single comma-separated string (handles duplicate keys → array). */
function normalizeSourceQuery(qs) {
  let raw = qs.source;
  if (raw == null || raw === '') return 'all';
  if (Array.isArray(raw)) {
    raw = raw.map((s) => (s == null ? '' : String(s).trim())).filter(Boolean).join(',');
  } else {
    raw = String(raw).trim();
  }
  return raw || 'all';
}

// ── /api/search route ─────────────────────────────────────────────────────────
async function handleSearch(req, res) {
  if (req.socket && typeof req.socket.setTimeout === 'function') req.socket.setTimeout(0);
  if (typeof req.setTimeout === 'function') req.setTimeout(0);

  const parsed = urlMod.parse(req.url, true);
  const qs     = parsed.query;

  const rawThemes = qs.themes || '';
  const themes    = rawThemes.split(',').map(s => s.trim()).filter(Boolean);
  const count     = Math.min(Math.max(parseInt(qs.count || '24', 10), 1), 96);
  const source    = normalizeSourceQuery(qs);

  if (!themes.length) return jsonErr(res, 400, 'themes parameter required');

  // Validate theme keys
  const invalid = themes.filter(t => !THEMES[t]);
  if (invalid.length) return jsonErr(res, 400, 'unknown themes: ' + invalid.join(', '));

  try {
    const { doSearch } = getSearch();
    const recentUrlKeys = parseExcludeFingerprints(qs);
    const result = await doSearch({ themes, count, source, recentUrlKeys, searchSeq: qs.seq });
    return jsonOk(res, result);
  } catch (e) {
    log.error('api_search', { err: String(e && e.message) });
    jsonErr(res, 500, 'search failed: ' + (e.message || String(e)));
  }
}

// ── /api/mosaic/next — one random work from APIs (mosaic / legacy slideshow) ─
async function handleMosaicNext(req, res) {
  if (req.method !== 'GET') return jsonErr(res, 405, 'method not allowed');
  if (req.socket && typeof req.socket.setTimeout === 'function') req.socket.setTimeout(0);
  if (typeof req.setTimeout === 'function') req.setTimeout(0);
  try {
    const parsed = urlMod.parse(req.url, true);
    const qs = parsed.query || {};
    let excludeSet = null;
    const rawEx = qs.exclude;
    if (rawEx != null && rawEx !== '') {
      const joined = Array.isArray(rawEx) ? rawEx.join(',') : String(rawEx);
      const parts = joined.split(',').map((s) => {
        try { return decodeURIComponent(String(s).trim()); } catch (e) { return String(s).trim(); }
      }).filter(Boolean).slice(0, 1200);
      if (parts.length) excludeSet = new Set(parts);
    }
    const slideshow = require('./src/slideshow-random');
    const work = await slideshow.fetchRandomSlideshowWork({ exclude: excludeSet });
    if (!work) return jsonOk(res, { ok: false, error: 'no_image_after_retries' });
    return jsonOk(res, { ok: true, work });
  } catch (e) {
    log.error('api_mosaic_next', { err: String(e && e.message) });
    jsonErr(res, 500, e.message || 'mosaic failed');
  }
}

// ── /api/mosaic/batch — many random works in one round-trip (parallel fetches server-side) ─
async function handleMosaicBatch(req, res) {
  if (req.method !== 'GET') return jsonErr(res, 405, 'method not allowed');
  if (req.socket && typeof req.socket.setTimeout === 'function') req.socket.setTimeout(0);
  if (typeof req.setTimeout === 'function') req.setTimeout(0);
  try {
    const parsed = urlMod.parse(req.url, true);
    const qs = parsed.query || {};
    let n = parseInt(qs.n, 10);
    if (!Number.isFinite(n) || n < 1) n = 36;
    if (n > 64) n = 64;
    const fresh = qs.fresh === '1' || qs.fresh === 'true';
    const mosaicClear = qs.clear === '1' || qs.clear === 'true';
    const debug = qs.debug === '1' || qs.debug === 'true';
    let excludeSet = null;
    const rawEx = qs.exclude;
    if (rawEx != null && rawEx !== '') {
      const joined = Array.isArray(rawEx) ? rawEx.join(',') : String(rawEx);
      const parts = joined.split(',').map((s) => {
        try { return decodeURIComponent(String(s).trim()); } catch (e) { return String(s).trim(); }
      }).filter(Boolean).slice(0, 1200);
      if (parts.length) excludeSet = new Set(parts);
    }
    let slot = parseInt(qs.slot, 10);
    if (!Number.isFinite(slot)) slot = 0;
    slot = Math.max(0, Math.min(7, slot));
    const themeSession =
      qs.themeSession != null && String(qs.themeSession).trim()
        ? String(qs.themeSession).trim().slice(0, 128)
        : '';
    const themeProgress = {};
    const slideshow = require('./src/slideshow-random');
    const works = await slideshow.fetchRandomSlideshowWorksBatch({
      n,
      exclude: excludeSet,
      fresh,
      mosaicClear,
      debug,
      slot,
      themeSession,
      themeProgressOut: themeProgress,
    });
    return jsonOk(res, Object.assign({ ok: true, works }, themeProgress));
  } catch (e) {
    log.error('api_mosaic_batch_fn', { err: String(e && e.message) });
    jsonErr(res, 500, e.message || 'mosaic batch failed');
  }
}

// ── /api/mosaic/random-term — one random (themeKey, term, label) from merged pools (same as mosaic picks) ─
function handleMosaicRandomTerm(req, res) {
  if (req.method !== 'GET') return jsonErr(res, 405, 'method not allowed');
  try {
    const { randomMosaicContext } = require('./src/slideshow-random');
    const ctx = randomMosaicContext();
    return jsonOk(res, Object.assign({ ok: true }, ctx));
  } catch (e) {
    log.error('api_mosaic_random_term', { err: String(e && e.message) });
    jsonErr(res, 500, e.message || 'random-term failed');
  }
}

/** Plain JSON-safe work row for mosaic SSE (matches lightbox needs). */
function pickWorkForMosaicStream(w) {
  if (!w || typeof w !== 'object') return {};
  return {
    downloadUrl: w.downloadUrl || w.imageUrl || w.imgUrl || w.url || w.previewUrl || w.representativeImageUrl || w.edmPreview,
    thumbnailUrl: w.thumbnailUrl || w.thumbnail || w.thumbUrl || w.smallUrl || w.mediumUrl,
    sourceUrl: w.sourceUrl || w.objectUrl || w.link,
    source: w.source,
    title: w.title == null ? '' : String(w.title).slice(0, 2000),
    artist: w.artist == null ? '' : String(w.artist).slice(0, 800),
    date: w.date == null ? '' : String(w.date),
    description: w.description == null ? '' : String(w.description).slice(0, 480),
    _themeLabel: w._themeLabel,
    _theme: w._theme,
    _slideshowTerm: w._slideshowTerm,
    _slideshowFetcher: w._slideshowFetcher,
  };
}

async function handleMosaicStream(req, res) {
  if (req.method !== 'GET') return jsonErr(res, 405, 'method not allowed');
  if (req.socket && typeof req.socket.setTimeout === 'function') req.socket.setTimeout(0);
  if (typeof req.setTimeout === 'function') req.setTimeout(0);

  const parsed = urlMod.parse(req.url, true);
  const qs = parsed.query || {};
  let n = parseInt(qs.n, 10);
  if (!Number.isFinite(n) || n < 1) n = 24;
  if (n > 64) n = 64;
  const fresh = qs.fresh === '1' || qs.fresh === 'true';
  const mosaicClear = qs.clear === '1' || qs.clear === 'true';
  const debug = qs.debug === '1' || qs.debug === 'true';
  let slot = parseInt(qs.slot, 10);
  if (!Number.isFinite(slot)) slot = 0;
  slot = Math.max(0, Math.min(7, slot));
  const excludeSet = parseExcludeFingerprints(qs);
  const themeSession =
    qs.themeSession != null && String(qs.themeSession).trim()
      ? String(qs.themeSession).trim().slice(0, 128)
      : '';
  const themeProgress = {};

  cors(res);
  res.writeHead(200, {
    'Content-Type':    'text/event-stream; charset=utf-8',
    'Cache-Control':   'no-cache',
    'Connection':      'keep-alive',
    'X-Accel-Buffering':'no',
  });
  if (typeof res.flushHeaders === 'function') res.flushHeaders();
  res.write('retry: 15000\n\n');
  if (req.socket && typeof req.socket.setNoDelay === 'function') {
    req.socket.setNoDelay(true);
  }

  let closed = false;
  req.on('close', () => { closed = true; });

  const heartbeat = setInterval(() => { if (!closed) res.write(':ping\n\n'); }, 5000);

  function sseData(obj) {
    if (closed) return false;
    try {
      const line = JSON.stringify(obj);
      res.write('data: ' + line + '\n\n');
      if (typeof res.flush === 'function') res.flush();
      return true;
    } catch (e) {
      return false;
    }
  }

  const sapi = require('./src/sources');
  const sentFp = new Set();
  function emitWork(w) {
    if (!w || closed) return;
    try {
      const slideshow = require('./src/slideshow-random');
      if (slideshow.mosaicRowLikelyDocumentScan && slideshow.mosaicRowLikelyDocumentScan(w)) return;
      if (slideshow.mosaicRowLikelyMap && slideshow.mosaicRowLikelyMap(w)) return;
    } catch (eDoc) {}
    const a = sapi.imageUrlFingerprint(w.downloadUrl || '');
    const b = sapi.imageUrlFingerprint(w.thumbnailUrl || '');
    const key = a || b || '';
    if (key && sentFp.has(key)) return;
    if (key) sentFp.add(key);
    sseData({ kind: 'work', work: pickWorkForMosaicStream(w) });
  }

  try {
    sseData({ kind: 'progress', phase: 'mosaic' });
    const slideshow = require('./src/slideshow-random');
    const works = await slideshow.fetchRandomSlideshowWorksBatch({
      n,
      exclude: excludeSet,
      fresh,
      mosaicClear,
      debug,
      slot,
      themeSession,
      themeProgressOut: themeProgress,
      onStreamWork: emitWork,
    });
    const dist = {};
    let wi;
    for (wi = 0; wi < works.length; wi++) {
      const df = works[wi]._slideshowFetcher || '?';
      dist[df] = (dist[df] || 0) + 1;
    }
    clearInterval(heartbeat);
    sseData(Object.assign(
      { kind: 'done', count: works.length, distinctSources: Object.keys(dist).length, sourceCounts: dist, clientDisconnected: closed },
      themeProgress
    ));
    res.end();
  } catch (e) {
    clearInterval(heartbeat);
    log.error('mosaic_stream_error', { err: String(e && e.message) });
    sseData({ kind: 'error', message: e.message || 'mosaic stream failed' });
    res.end();
  }
}

// ── /api/search/stream — SSE endpoint for live progress ──────────────────────
async function handleSearchStream(req, res) {
  if (req.socket && typeof req.socket.setTimeout === 'function') req.socket.setTimeout(0);
  if (typeof req.setTimeout === 'function') req.setTimeout(0);

  const parsed = urlMod.parse(req.url, true);
  const qs     = parsed.query;

  const themes = (qs.themes || '').split(',').map(s => s.trim()).filter(Boolean);
  /** Discover chains batches up to 888; single stream run can fill up to this (orchestration wall budgets still apply). */
  const count  = Math.min(Math.max(parseInt(qs.count  || '24', 10), 1), 888);
  const source = normalizeSourceQuery(qs);
  const traceApi = qs.trace === '1' || qs.trace === 'true';

  if (!themes.length) { res.writeHead(400); res.end(); return; }

  cors(res);
  res.writeHead(200, {
    'Content-Type':    'text/event-stream; charset=utf-8',
    'Cache-Control':   'no-cache',
    'Connection':      'keep-alive',
    'X-Accel-Buffering':'no',
  });
  if (typeof res.flushHeaders === 'function') res.flushHeaders();
  // Hint reconnection delay if the browser must reopen EventSource (nginx/proxy idle timeouts).
  res.write('retry: 15000\n\n');
  if (req.socket && typeof req.socket.setNoDelay === 'function') {
    req.socket.setNoDelay(true);
  }

  let closed = false;
  // Per-request AbortController so doSearch can immediately kill in-flight API fetches
  // when the client disconnects (SSE close) or clicks the Stop button.
  const reqAbort = new AbortController();
  req.on('close', () => {
    closed = true;
    try { reqAbort.abort(); } catch (e) {}
  });

  // Keep connection alive
  const heartbeat = setInterval(() => { if (!closed) res.write(':ping\n\n'); }, 4000);

  // Default SSE `data:` only (no custom `event:` names) — some browsers/proxies never deliver
  // named events to EventSource.addEventListener('searchprogress'), so the UI stuck on "Connecting…".
  /** @returns {boolean} false when closed or JSON/write failed — callers must not advance partial cursor on false. */
  function sseData(obj) {
    if (closed) return false;
    try {
      const line = JSON.stringify(obj, function(_k, v) {
        return typeof v === 'bigint' ? v.toString() : v;
      });
      res.write('data: ' + line + '\n\n');
      if (typeof res.flush === 'function') res.flush();
      return true;
    } catch (e) {
      log.error('sse_data_stringify_failed', { err: String(e && e.message) });
      return false;
    }
  }

  function truncateForStream(s, maxLen) {
    if (s == null) return s;
    var t = String(s);
    return t.length > maxLen ? t.slice(0, maxLen) : t;
  }

  /** Plain JSON-safe rows for SSE — API rows may carry non-enumerable or circular junk. */
  function pickWorkForStream(w) {
    if (!w || typeof w !== 'object') return {};
    return {
      downloadUrl: w.downloadUrl || w.imageUrl || w.imgUrl || w.url || w.previewUrl || w.representativeImageUrl || w.edmPreview,
      thumbnailUrl: w.thumbnailUrl || w.thumbnail || w.thumbUrl || w.smallUrl || w.mediumUrl,
      sourceUrl: w.sourceUrl || w.objectUrl || w.link,
      source: w.source,
      title: truncateForStream(w.title == null ? '' : String(w.title), 2000),
      artist: truncateForStream(w.artist == null ? '' : String(w.artist), 800),
      date: w.date == null ? '' : String(w.date),
      description: truncateForStream(w.description == null ? '' : String(w.description), 480),
      _themeLabel: w._themeLabel,
      _theme: w._theme,
      _searchTerm: w._searchTerm,
    };
  }
  /** Progress `streamPeek` only — omit description so each progress line stays small (was stalling SSE/thumbnail paint). */
  function pickStreamPeekRow(w) {
    const o = pickWorkForStream(w);
    o.description = '';
    if (o.title && o.title.length > 400) o.title = o.title.slice(0, 400);
    if (o.artist && o.artist.length > 200) o.artist = o.artist.slice(0, 200);
    return o;
  }

  const streamT0 = Date.now();
  const tickEveryMs = 1500;
  const tickIv = setInterval(() => {
    if (closed) return;
    sseData({ kind: 'tick', elapsedMs: Date.now() - streamT0, note: 'search in progress' });
  }, tickEveryMs);

  /** Rows successfully written via `onPartial` SSE for this stream (matches doSearch `lastPartialLen`). Peek-only partials do not advance this. */
  let lastPartialSentLen = 0;

  function onProgress(info) {
    if (closed || !info || typeof info !== 'object') return;
    const peek = info.streamPeek;
    const lean = Object.assign({}, info);
    if (peek) delete lean.streamPeek;
    /** Lite thumbnails on every `query/done` so Discover paints immediately (client reads `d.streamPeek`). */
    const progressPayload = Object.assign({ kind: 'progress' }, lean);
    if (peek && Array.isArray(peek) && peek.length > 0) {
      const maxPeek = 16;
      progressPayload.streamPeek = peek.slice(0, maxPeek).map(pickStreamPeekRow);
    }
    sseData(progressPayload);
    /** Thumbnails: `streamPeek` on this same `progress` line + doSearch `onPartial` batches (no duplicate peek flood). */
  }
  /** Batch rows per SSE line so large pools do not sync-write hundreds of tiny chunks (blocks the event loop). */
  /** Smaller chunks = first partial line reaches the browser sooner on large pool bursts (coalesced flushes). */
  const PARTIAL_SSE_CHUNK = 8;
  /**
   * @param {object[]} delta — NEW pool rows only (not a prefix). doSearch sends slice(lastAck, cap) per flush.
   * @returns {number} cumulative rows successfully written; doSearch must set lastPartialLen to this.
   */
  function onPartial(delta) {
    if (closed || !delta || !Array.isArray(delta) || delta.length === 0) return lastPartialSentLen;
    const picked = delta.map(pickWorkForStream);
    let pos = 0;
    while (pos < picked.length) {
      const hi = Math.min(pos + PARTIAL_SSE_CHUNK, picked.length);
      const chunk = picked.slice(pos, hi);
      const ok = sseData({
        kind: 'partial',
        results: chunk,
        totalSoFar: lastPartialSentLen + chunk.length,
        requestedCount: count,
      });
      if (!ok) return lastPartialSentLen;
      lastPartialSentLen += chunk.length;
      pos = hi;
    }
    return lastPartialSentLen;
  }

  /** Explicit copy for first SSE line — avoids spread/omit quirks and keeps diagnostics tiny vs `results`. */
  function pickDoneMetaPayload(result, clientDisconnected) {
    const o = {
      kind: 'doneMeta',
      clientDisconnected,
      requestedCount: result.requestedCount,
      complete: result.complete,
      assembledCount: result.assembledCount,
      elapsedMs: result.elapsedMs,
      themeCount: result.themeCount,
      archivesQueried: result.archivesQueried,
      sourceParam: result.sourceParam,
      sources: result.sources,
      totalBuckets: result.totalBuckets,
      distinctSourcesInBuckets: result.distinctSourcesInBuckets,
      distinctSourcesInAssembly: result.distinctSourcesInAssembly,
      minDistinctSourcesRequired: result.minDistinctSourcesRequired,
      fetchersNeverAttempted: result.fetchersNeverAttempted,
      timedQueryCalls: result.timedQueryCalls,
      timedQueryNonEmpty: result.timedQueryNonEmpty,
      timedQueryEmpty: result.timedQueryEmpty,
      timedQueryTimeouts: result.timedQueryTimeouts,
      timedQueryErrors: result.timedQueryErrors,
      timeCapHit: result.timeCapHit,
      poolStats: result.poolStats,
      duplicateRejectApprox: result.duplicateRejectApprox,
      fetcherStats: result.fetcherStats,
      perThemeBulkPoolDedup: result.perThemeBulkPoolDedup,
      completionFuseEarlyEndMs: result.completionFuseEarlyEndMs,
      completionFuseLateEndMs: result.completionFuseLateEndMs,
      searchProfile: result.searchProfile,
      incompleteReason: result.incompleteReason,
      usedFrozenGrid: result.usedFrozenGrid,
      uniqueUrlsInPool: result.uniqueUrlsInPool,
      bucketSizesBySource: result.bucketSizesBySource,
      themeRowsInPool: result.themeRowsInPool,
      themesWithZeroHits: result.themesWithZeroHits,
      themesWithZeroHitsCount: result.themesWithZeroHitsCount,
      seenKeysCount: result.seenKeysCount,
      mandatoryStragglerWavesRun: result.mandatoryStragglerWavesRun,
      mandatoryStragglerWavesCap: result.mandatoryStragglerWavesCap,
      apiHttpTrace: result.apiHttpTrace,
      queryTermAudit: result.queryTermAudit,
      sourceCountsByFetcher: result.sourceCountsByFetcher,
    };
    return o;
  }

  try {
    if (!closed) res.write(': stream open\n\n');
    sseData({ kind: 'progress', phase: 'connect' });
    // Immediate data event so the UI leaves "Reading stream…" before sync require() or first API work.
    sseData({ kind: 'tick', elapsedMs: 0, note: 'search in progress' });
    const { doSearch } = getSearch();
    const recentUrlKeys = parseExcludeFingerprints(qs);
    const continuation = qs.continuation === '1' || qs.continuation === 'true' || recentUrlKeys.size >= 8;
    const result = await doSearch({
      themes,
      count,
      source,
      onProgress,
      onPartial,
      traceApi,
      recentUrlKeys,
      continuation,
      searchSeq: qs.seq,
      signal: reqAbort.signal,
    });
    clearInterval(heartbeat);
    clearInterval(tickIv);
    sseData(pickDoneMetaPayload(result, closed));
    sseData(Object.assign({ kind: 'done', clientDisconnected: closed }, result));
    res.end();
  } catch (e) {
    clearInterval(heartbeat);
    clearInterval(tickIv);
    log.error('search_stream_error', { err: String(e && e.message) });
    sseData({ kind: 'error', message: e.message || 'search failed' });
    res.end();
  }
}

// ── Main HTTP server ──────────────────────────────────────────────────────────
// Default maxHeaderSize is 16KB; Discover sends long GET /api/search/stream?...&exclude=... (fingerprints)
// and can hit HTTP 431 without a larger limit (or use POST for stream — not yet).
const server = http.createServer({ maxHeaderSize: 262144 }, (req, res) => {
  if (req.method === 'OPTIONS') {
    cors(res);
    res.writeHead(204);
    return res.end();
  }

  const pathname = urlMod.parse(req.url).pathname;

  if (pathname === '/health' || pathname === '/health/ready') {
    if (req.method !== 'GET') return jsonErr(res, 405, 'method not allowed');
    return handleHealth(res, pathname === '/health/ready');
  }
  if (pathname === '/proxy')              return handleProxy(req, res);
  if (pathname === '/api/themes')         return handleThemes(res);
  if (pathname === '/api/shop')           return handleShopApi(res).catch((e) => {
    log.error('api_shop', { err: String(e && e.message) });
    jsonErr(res, 500, e.message || 'shop api failed');
  });
  if (pathname === '/api/search/stream')  return handleSearchStream(req, res).catch(e => {
    log.error('unhandled_search_stream', { err: String(e && e.message) });
  });
  if (pathname === '/api/search')         return handleSearch(req, res).catch(e => {
    log.error('unhandled_search_json', { err: String(e && e.message) });
    jsonErr(res, 500, 'internal error');
  });
  if (pathname === '/api/mosaic/random-term') {
    return handleMosaicRandomTerm(req, res);
  }
  if (pathname === '/api/mosaic/stream') {
    return handleMosaicStream(req, res).catch((e) => {
      log.error('api_mosaic_stream_route', { err: String(e && e.message) });
    });
  }
  if (pathname === '/api/mosaic/batch') {
    return handleMosaicBatch(req, res).catch((e) => {
      log.error('api_mosaic_batch_route', { err: String(e && e.message) });
      jsonErr(res, 500, e.message || 'mosaic batch failed');
    });
  }
  if (pathname === '/api/mosaic/next' || pathname === '/api/slideshow/next') {
    return handleMosaicNext(req, res).catch(e => {
      log.error('api_mosaic_next_route', { err: String(e && e.message) });
      jsonErr(res, 500, e.message || 'mosaic failed');
    });
  }

  serveStatic(req, res);
});

// Multi-minute doSearch() does not write bytes on this socket until completion — Node's default
// requestTimeout (often 5 min) can abort "stuck" requests and makes searches look like they "gave up early".
server.requestTimeout = 0;
server.headersTimeout = 0;

server.listen(PORT, '0.0.0.0', () => {
  console.log('');
  console.log('  ╔══════════════════════════════════════════╗');
  console.log('  ║   Iconothica is running!                 ║');
  console.log('  ║   http://localhost:' + PORT + '                  ║');
  console.log('  ╚══════════════════════════════════════════╝');
  console.log('');
  console.log('  Press Ctrl+C to stop.');
  console.log('');
  log.info('server_listen', { port: PORT });
  try {
    getSearch();
    console.log('  Search module preloaded (first /stream request will not block on require).');
  } catch (e) {
    log.error('search_preload_failed', { err: String(e && e.message) });
  }
});

function shutdown(signal) {
  log.info('server_shutdown', { signal });
  server.close((err) => {
    if (err) log.error('server_close', { err: String(err && err.message) });
    process.exit(err ? 1 : 0);
  });
  setTimeout(() => {
    log.warn('server_shutdown_timeout', {});
    process.exit(1);
  }, 8000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
